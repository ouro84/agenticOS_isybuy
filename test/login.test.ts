// Sonde du login claude.ai (#34, D6) : lecture de `claude auth status --json`, erreurs de santé, process réel contre le
// faux claude (états, délai, jeton retiré), cache de 5 minutes sur horloge injectée, une seule sonde en vol, et
// branchement dans /api/health sans aucune donnée d'identité.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { createApp } from '../src/server/app.ts';
import type { IndexReader } from '../src/server/app.ts';
import { resetConfigCache } from '../src/config.ts';
import {
  LOGIN_DEBUG_MAX_BYTES, LOGIN_FIX, LOGIN_RETRY_MS, LOGIN_RETRY_WINDOW_MS, LOGIN_SLOW_MS, LOGIN_TIMEOUT_MS, LOGIN_TTL_MS, LoginProbe, loginHealthErrors, parseAuthStatus, runAuthStatus,
} from '../src/server/login.ts';
import type { LoginOutcome } from '../src/server/login.ts';
import { MarksStore } from '../src/server/marks.ts';
import { SearchIndex } from '../src/server/search.ts';
import { loginProbeDisabled } from '../src/server/serve.ts';
import { isAlive } from '../src/runs/store.ts';
import { waitUntil } from './helpers/wait.ts';

const FAKE = path.join(import.meta.dirname, 'fixtures', 'fake-claude.mjs');
const roots: string[] = [];
after(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

/** Forme réelle relevée le 24 novembre 2026, identités remplacées. */
const REAL = {
  loggedIn: true, authMethod: 'claude.ai', apiProvider: 'firstParty', analyticsDisabled: false,
  projectsDirectory: 'C:\\Users\\u\\.claude\\projects', configDirectory: 'C:\\Users\\u\\.claude',
  loginExpiresAt: '2026-12-17T14:45:55.739Z', email: 'personne@example.test', orgId: 'org-factice', orgName: 'Org', subscriptionType: 'team',
};
const NOW = Date.parse('2026-11-24T12:00:00.000Z');
const DAY = 24 * 60 * 60_000;
const status = (patch: Record<string, unknown>): LoginOutcome => ({ kind: 'status', status: parseAuthStatus(JSON.stringify({ ...REAL, ...patch }))! });

describe('login — lecture de claude auth status --json', () => {
  it('garde loggedIn, authMethod et loginExpiresAt, rien d’autre', () => {
    assert.deepEqual(parseAuthStatus(`\uFEFF${JSON.stringify(REAL, null, 2)}`), {
      loggedIn: true, authMethod: 'claude.ai', loginExpiresAt: '2026-12-17T14:45:55.739Z',
    });
    assert.deepEqual(parseAuthStatus('{"loggedIn":false}'), { loggedIn: false, authMethod: null, loginExpiresAt: null });
    assert.equal(parseAuthStatus('{"loggedIn":false,"authMethod":"a b; rm"}')!.authMethod, 'inconnue');
    assert.equal(parseAuthStatus('{"loggedIn":true,"loginExpiresAt":"demain"}')!.loginExpiresAt, null);
    for (const bad of ['', 'texte', '[]', 'null', '{"loggedIn":"oui"}', '{}']) assert.equal(parseAuthStatus(bad), null, bad);
  });

  it('une erreur par état, un avertissement sous 3 jours, rien pour un login sain ou claude introuvable', () => {
    assert.deepEqual(loginHealthErrors(status({}), NOW, NOW), []);
    assert.deepEqual(loginHealthErrors(status({ loginExpiresAt: undefined }), NOW, NOW), []);
    assert.deepEqual(loginHealthErrors({ kind: 'missing' }, NOW, NOW), [], 'déjà dit par l’erreur claude');

    const cases: [string, LoginOutcome, RegExp, 'warning' | undefined][] = [
      ['déconnecté', status({ loggedIn: false }), /connecté à aucun compte claude\.ai/, undefined],
      ['autre méthode', status({ authMethod: 'oauth_token' }), /« oauth_token » et non par claude\.ai/, undefined],
      ['expiré', status({ loginExpiresAt: new Date(NOW - 1).toISOString() }), /expiré depuis le/, undefined],
      ['expire bientôt', status({ loginExpiresAt: new Date(NOW + 2 * DAY).toISOString() }), /expirant le/, 'warning'],
      ['sonde en échec', { kind: 'failed', reason: 'réponse illisible, code 2' }, /sonde du login claude\.ai en échec \(réponse illisible, code 2\)/, 'warning'],
    ];
    for (const [name, outcome, pattern, level] of cases) {
      const errors = loginHealthErrors(outcome, NOW - 1_000, NOW);
      assert.equal(errors.length, 1, name);
      const [error] = errors;
      assert.equal(error.id, 'login', name);
      assert.match(error.message, pattern, name);
      assert.match(error.message, /hors de l’app desktop Claude/, name);
      assert.ok(error.message.endsWith(`Pour réparer : ${LOGIN_FIX}`), name);
      assert.equal(error.fix, 'claude auth login', name);
      assert.equal(error.at, new Date(NOW - 1_000).toISOString(), name);
      assert.equal(error.level, level, name);
    }
    assert.deepEqual(loginHealthErrors(status({ loginExpiresAt: new Date(NOW + 3 * DAY).toISOString() }), NOW, NOW), [], '3 jours pile : rien');
  });
});

describe('login — claude lent (#85)', () => {
  const slowCheck = (errors: ReturnType<typeof loginHealthErrors>, pattern: RegExp) => {
    const slow = errors.find((error) => error.id === 'claude-lent');
    assert.ok(slow, 'avertissement claude-lent attendu');
    assert.equal(slow.level, 'warning');
    assert.equal(slow.fix, undefined, 'aucune commande de réparation : ce n’est pas le login');
    assert.match(slow.message, pattern);
    assert.match(slow.message, /\.claude\.json/);
    assert.doesNotMatch(slow.message, /claude auth login/);
    return slow;
  };

  it('délai dépassé : avertissement claude-lent, jamais une erreur de login, même après plusieurs échecs d’affilée', () => {
    const timedOut: LoginOutcome = { kind: 'failed', reason: 'pas de réponse en 60 s', timedOut: true };
    for (const failures of [1, 2, 5]) {
      const errors = loginHealthErrors(timedOut, NOW - 1_000, NOW, failures);
      assert.equal(errors.length, 1);
      const slow = slowCheck(errors, /n’a pas répondu à « claude auth status » en 60 s/);
      assert.match(slow.message, /pas le signe d’un login perdu/);
      assert.equal(slow.at, new Date(NOW - 1_000).toISOString());
    }
  });

  it('réponse lue mais lente : avertissement claude-lent en plus du verdict du login ; rapide : rien', () => {
    const timed = (patch: Record<string, unknown>, durationMs: number): LoginOutcome => ({ kind: 'status', status: parseAuthStatus(JSON.stringify({ ...REAL, ...patch }))!, durationMs });
    assert.deepEqual(loginHealthErrors(timed({}, LOGIN_SLOW_MS), NOW, NOW), [], '15 s pile : rien');
    const healthy = loginHealthErrors(timed({}, 21_400), NOW, NOW);
    assert.equal(healthy.length, 1);
    slowCheck(healthy, /a mis 21 s à répondre à « claude auth status »/);
    const loggedOut = loginHealthErrors(timed({ loggedIn: false }, 21_400), NOW, NOW);
    assert.deepEqual(loggedOut.map((error) => error.id).sort(), ['claude-lent', 'login']);
  });

  it('la sonde : délais dépassés d’affilée restent des avertissements ; un autre échec garde l’escalade', async () => {
    const timedOut: LoginOutcome = { kind: 'failed', reason: 'pas de réponse en 60 s', timedOut: true };
    const outcomes: LoginOutcome[] = [timedOut, timedOut, timedOut];
    const probe = new LoginProbe({ run: async () => outcomes.shift()!, now: () => NOW });
    for (let i = 0; i < 3; i += 1) {
      await probe.refresh();
      assert.deepEqual(probe.healthErrors().map((error) => `${error.id}:${error.level}`), ['claude-lent:warning']);
    }
  });
});

describe('login — process réel contre le faux claude', () => {
  const sandbox = () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'izy-os-login-'));
    roots.push(dir);
    return { log: path.join(dir, 'auth.log') };
  };
  const env = (extra: Record<string, string>) => ({ ...process.env, IZY_OS_CLAUDE: FAKE, CLAUDE_CODE_OAUTH_TOKEN: 'jeton-de-test', ...extra });

  it('lit le login du faux claude, sans CLAUDE_CODE_OAUTH_TOKEN, avec auth status --json', async () => {
    const { log } = sandbox();
    const outcome = await runAuthStatus({ env: env({ FAKE_CLAUDE_AUTH_LOG: log }) });
    assert.equal(outcome.kind, 'status');
    const { durationMs, ...rest } = outcome as Extract<LoginOutcome, { kind: 'status' }>;
    assert.deepEqual(rest, { kind: 'status', status: { loggedIn: true, authMethod: 'claude.ai', loginExpiresAt: '2099-01-01T00:00:00.000Z' } });
    assert.ok(typeof durationMs === 'number' && durationMs >= 0 && durationMs < LOGIN_TIMEOUT_MS, `durée mesurée : ${durationMs}`);
    assert.match(readFileSync(log, 'utf8'), /^pid=\d+ token=non args=auth status --json$/m);
  });

  it('rend chacun des états : déconnecté (code 1), autre méthode, réponse illisible', async () => {
    const logged = await runAuthStatus({ env: env({ FAKE_CLAUDE_AUTH: '{"loggedIn":false,"authMethod":"none"}', FAKE_CLAUDE_AUTH_EXIT: '1' }) });
    assert.deepEqual(logged.kind === 'status' && logged.status, { loggedIn: false, authMethod: 'none', loginExpiresAt: null });
    const apiKey = await runAuthStatus({ env: env({ FAKE_CLAUDE_AUTH: '{"loggedIn":true,"authMethod":"api_key"}' }) });
    assert.equal(apiKey.kind === 'status' && apiKey.status.authMethod, 'api_key');
    const garbage = await runAuthStatus({ env: env({ FAKE_CLAUDE_AUTH: 'Error: boum', FAKE_CLAUDE_AUTH_EXIT: '2' }) });
    assert.deepEqual(garbage, { kind: 'failed', reason: 'réponse illisible, code 2' });
  });

  it('délai dépassé : process tué, sonde en échec marquée « délai » ; 60 s par défaut', async () => {
    assert.equal(LOGIN_TIMEOUT_MS, 60_000);
    const { log } = sandbox();
    // 3 s et non 300 ms : sur un poste chargé (suite de 18 min le 26 novembre), le faux claude était tué avant d'avoir
    // écrit son journal. S'il l'est encore, le pid manque : l'arrêt du process est alors vérifié par le test d'abandon.
    const outcome = await runAuthStatus({ env: env({ FAKE_CLAUDE_AUTH: 'hang', FAKE_CLAUDE_AUTH_LOG: log }), timeoutMs: 3_000 });
    assert.equal(outcome.kind, 'failed');
    assert.match((outcome as { reason: string }).reason, /pas de réponse/);
    assert.equal((outcome as { timedOut?: boolean }).timedOut, true);
    if (existsSync(log)) {
      const pid = Number(/pid=(\d+)/.exec(readFileSync(log, 'utf8'))![1]);
      await waitUntil(() => !isAlive(pid), { what: `faux claude ${pid} arrêté` });
    }
  });

  it('abandon (arrêt du serveur) : process tué', async () => {
    const { log } = sandbox();
    const controller = new AbortController();
    const pending = runAuthStatus({ env: env({ FAKE_CLAUDE_AUTH: 'hang', FAKE_CLAUDE_AUTH_LOG: log }), signal: controller.signal });
    await waitUntil(() => existsSync(log) && /pid=\d+/.test(readFileSync(log, 'utf8')), { what: 'faux claude démarré' });
    controller.abort();
    assert.deepEqual(await pending, { kind: 'failed', reason: 'sonde abandonnée' });
    const pid = Number(/pid=(\d+)/.exec(readFileSync(log, 'utf8'))![1]);
    await waitUntil(() => !isAlive(pid), { what: `faux claude ${pid} arrêté` });
  });

  it('journal de débogage (#85) : --debug-file avant auth status ; au-delà de 1 Mo, l’ancien journal passe en .old', async () => {
    const { log } = sandbox();
    const debugFile = path.join(path.dirname(log), 'claude-auth-debug.log');
    const first = await runAuthStatus({ env: env({ FAKE_CLAUDE_AUTH_LOG: log }), debugFile });
    assert.equal(first.kind, 'status');
    assert.ok(readFileSync(log, 'utf8').includes(`args=--debug-file ${debugFile} auth status --json`));
    await runAuthStatus({ env: env({}), debugFile });
    assert.equal(readFileSync(debugFile, 'utf8').match(/\[DEBUG\] faux claude/g)?.length, 2, 'les sondes s’ajoutent au journal');
    writeFileSync(debugFile, 'x'.repeat(LOGIN_DEBUG_MAX_BYTES + 1));
    await runAuthStatus({ env: env({}), debugFile });
    assert.equal(statSync(`${debugFile}.old`).size, LOGIN_DEBUG_MAX_BYTES + 1);
    assert.match(readFileSync(debugFile, 'utf8'), /^\S+ \[DEBUG\] faux claude/);
    assert.deepEqual(await runAuthStatus({ env: env({}), debugFile: 'relatif.log' }), { kind: 'failed', reason: 'journal de débogage invalide' });
  });

  it('sonde par défaut : journal dans le dossier d’état quand claudeDebugLog est vrai', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'izy-os-login-config-'));
    roots.push(dir);
    const config = path.join(dir, 'config.yaml');
    writeFileSync(config, 'claudeDebugLog: true\n');
    const saved = { IZY_OS_CONFIG: process.env.IZY_OS_CONFIG, IZY_OS_STATE_DIR: process.env.IZY_OS_STATE_DIR, IZY_OS_CLAUDE: process.env.IZY_OS_CLAUDE };
    Object.assign(process.env, { IZY_OS_CONFIG: config, IZY_OS_STATE_DIR: dir, IZY_OS_CLAUDE: FAKE });
    resetConfigCache();
    try {
      await new LoginProbe().refresh();
      assert.match(readFileSync(path.join(dir, 'claude-auth-debug.log'), 'utf8'), /\[DEBUG\] faux claude/);
    } finally {
      for (const [key, value] of Object.entries(saved)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
      resetConfigCache();
    }
  });

  it('claude introuvable : missing, aucun process', async () => {
    assert.deepEqual(await runAuthStatus({ env: env({ IZY_OS_CLAUDE: path.join(tmpdir(), 'absent', 'claude.exe') }) }), { kind: 'missing' });
  });

  it('coupée sans faux claude dans un dossier de test, ou par IZY_OS_NO_LOGIN_PROBE', () => {
    assert.match(loginProbeDisabled({ IZY_OS_RUNS_DIR: 'x' })!, /IZY_OS_RUNS_DIR/);
    assert.equal(loginProbeDisabled({ IZY_OS_RUNS_DIR: 'x', IZY_OS_CLAUDE: FAKE }), null);
    assert.equal(loginProbeDisabled({ IZY_OS_NO_LOGIN_PROBE: '1', IZY_OS_CLAUDE: FAKE }), 'IZY_OS_NO_LOGIN_PROBE=1');
    assert.equal(loginProbeDisabled({}), null);
    assert.match(loginProbeDisabled({ NODE_TEST_CONTEXT: 'child-v8' })!, /NODE_TEST_CONTEXT/);
    assert.equal(loginProbeDisabled({ NODE_TEST_CONTEXT: 'child-v8', IZY_OS_CLAUDE: FAKE }), null);
  });
});

/** Sonde simulée : chaque appel rend une promesse que le test résout à la main. */
function deferredRuns() {
  const calls: ((outcome: LoginOutcome) => void)[] = [];
  const run = () => new Promise<LoginOutcome>((resolve) => calls.push(resolve));
  return { run, calls };
}

describe('login — échecs techniques', () => {
  const failed: LoginOutcome = { kind: 'failed', reason: 'pas de réponse en 15 s' };

  it('premier échec technique : avertissement ; deuxième d’affilée : erreur ; un résultat explicite reste une erreur', () => {
    assert.equal(loginHealthErrors(failed, NOW, NOW, 1)[0].level, 'warning');
    assert.equal(loginHealthErrors(failed, NOW, NOW, 2)[0].level, undefined);
    assert.equal(loginHealthErrors(status({ loggedIn: false }), NOW, NOW, 1)[0].level, undefined);
    assert.equal(loginHealthErrors(status({ loginExpiresAt: new Date(NOW - 1).toISOString() }), NOW, NOW, 1)[0].level, undefined);
  });

  it('la sonde compte les échecs d’affilée ; un résultat lisible remet à zéro', async () => {
    const outcomes: LoginOutcome[] = [failed, failed, status({}), failed];
    const levels: Array<string | undefined> = [];
    const probe = new LoginProbe({ run: async () => outcomes.shift()!, now: () => NOW });
    for (let i = 0; i < 4; i += 1) {
      await probe.refresh();
      levels.push(probe.healthErrors()[0]?.level ?? (probe.healthErrors().length ? 'error' : 'none'));
    }
    assert.deepEqual(levels, ['warning', 'error', 'none', 'warning']);
  });
});

describe('login — cache et sonde unique', () => {
  it('une seule sonde en vol ; résultat gardé 5 minutes sur l’horloge injectée, puis relancé', async () => {
    let clock = NOW;
    const { run, calls } = deferredRuns();
    const probe = new LoginProbe({ run, now: () => clock });
    assert.deepEqual(probe.healthErrors(), [], 'rien avant la première réponse');
    probe.healthErrors();
    const refreshing = probe.refresh();
    assert.equal(calls.length, 1, 'une seule sonde malgré trois demandes');
    // Connecté, login qui expire bientôt : un verdict avec alerte, gardé 5 minutes (non connecté : voir LOGIN_RETRY_MS).
    calls[0](status({ loginExpiresAt: new Date(NOW + 2 * DAY).toISOString() }));
    await refreshing;
    assert.equal(probe.healthErrors()[0]?.id, 'login');
    assert.equal(calls.length, 1, 'résultat frais : pas de nouvelle sonde');

    clock += LOGIN_TTL_MS - 1;
    probe.healthErrors();
    assert.equal(calls.length, 1, 'cache encore valide');
    clock += 1;
    const stale = probe.healthErrors();
    assert.equal(stale[0]?.id, 'login', 'l’ancien résultat reste servi pendant la sonde');
    assert.equal(calls.length, 2, 'cache expiré : nouvelle sonde');
    calls[1](status({}));
    await probe.refresh();
    assert.deepEqual(probe.healthErrors(), []);
  });

  it('un lanceur qui lève compte comme une sonde en échec ; arrêtée, plus aucune sonde', async () => {
    let calls = 0;
    const probe = new LoginProbe({ run: async () => { calls += 1; throw new Error('boum'); }, now: () => NOW });
    await probe.refresh();
    assert.match(probe.healthErrors()[0]!.message, /erreur interne de la sonde/);
    probe.stop();
    await probe.refresh();
    assert.equal(calls, 1);
  });
});

describe('login — sonde sans verdict (#227, passe 1)', () => {
  it('claude introuvable ou non connecté : nouvelle sonde après 30 s, pas 5 min ; verdict daté seulement pour un état lu', async () => {
    let clock = NOW;
    const outcomes: LoginOutcome[] = [{ kind: 'missing' }, status({ loggedIn: false }), status({})];
    let calls = 0;
    const probe = new LoginProbe({ run: async () => { calls += 1; return outcomes.shift()!; }, now: () => clock });
    assert.equal(probe.checkedAt(), null, 'aucune sonde encore');
    await probe.refresh();
    assert.equal(probe.checkedAt(), null, 'claude introuvable : aucun verdict sur le login');
    clock += LOGIN_RETRY_MS;
    probe.healthErrors();
    await probe.refresh();
    assert.equal(calls, 2, 'claude installé après le démarrage : relu au bout de 30 s');
    assert.equal(probe.checkedAt(), clock);
    assert.equal(probe.healthErrors()[0]?.id, 'login');
    clock += LOGIN_RETRY_MS;
    probe.healthErrors();
    await probe.refresh();
    assert.equal(calls, 3, 'non connecté : le login fait dans un terminal est vu au bout de 30 s');
    assert.deepEqual(probe.healthErrors(), []);
    clock += LOGIN_RETRY_MS;
    probe.healthErrors();
    assert.equal(calls, 3, 'connecté : cache de 5 minutes');
  });

  it('poste laissé sans login : relecture rapide bornée à 15 min, puis cache de 5 min', async () => {
    let clock = NOW;
    let calls = 0;
    const probe = new LoginProbe({ run: async () => { calls += 1; return status({ loggedIn: false }); }, now: () => clock });
    await probe.refresh();
    while (clock + LOGIN_RETRY_MS < NOW + LOGIN_RETRY_WINDOW_MS) {
      clock += LOGIN_RETRY_MS;
      probe.healthErrors();
      await probe.refresh();
    }
    const fastCalls = calls;
    clock = NOW + LOGIN_RETRY_WINDOW_MS + LOGIN_RETRY_MS;
    probe.healthErrors();
    await probe.refresh();
    assert.equal(calls, fastCalls + 1, 'dernière sonde : la fenêtre est passée');
    clock += LOGIN_RETRY_MS;
    probe.healthErrors();
    assert.equal(calls, fastCalls + 1, 'hors fenêtre : plus de relecture à 30 s');
  });
});

describe('login — /api/health', () => {
  const empty: IndexReader = { epoch: 0, startedAt: '', list: () => [], get: () => undefined, report: () => null, errors: () => [] };
  const make = (login: LoginProbe, found: boolean) => {
    const app = createApp({
      index: empty, marks: new MarksStore({ index: { ...empty, setMarks: () => {} } }), search: new SearchIndex(), distDir: '.',
      getPort: () => 1, login,
      claude: { find: () => (found ? { path: 'C:\\x\\claude.exe', via: 'npm', tried: ['npm'] } : { path: null, via: null, tried: ['npm'] }) },
    });
    return async () => (await app.request('/api/health', { headers: { host: '127.0.0.1:1' } })).json() as Promise<{ errors: { id: string; fix?: string }[]; claude: { loginCheckedAt?: string | null } }>;
  };

  it('erreur login avec son fix, sans email ni organisation ; rien quand claude est introuvable', async () => {
    const real = new LoginProbe({ run: () => runAuthStatus({ env: { ...process.env, IZY_OS_CLAUDE: FAKE, FAKE_CLAUDE_AUTH: JSON.stringify({ ...REAL, loggedIn: false }) } }) });
    await real.refresh();
    const body = await make(real, true)();
    const login = body.errors.find((error) => error.id === 'login');
    assert.ok(login, JSON.stringify(body));
    assert.equal(login.fix, 'claude auth login');
    assert.doesNotMatch(JSON.stringify(body), /example\.test|org-factice|orgName|email/);
    assert.equal((await make(real, false)()).errors.some((error) => error.id === 'login'), false, 'pas de doublon avec l’erreur claude');
    assert.match(body.claude.loginCheckedAt ?? '', /^\d{4}-\d{2}-\d{2}T/, 'heure du verdict');
    assert.equal((await make(new LoginProbe({ run: async () => ({ kind: 'missing' }) }), true)()).claude.loginCheckedAt, null, 'aucun verdict');
  });
});
