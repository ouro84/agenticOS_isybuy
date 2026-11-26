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
import { LOGIN_DEBUG_MAX_BYTES, LOGIN_FIX, LOGIN_TTL_MS, LoginProbe, loginHealthErrors, parseAuthStatus, runAuthStatus } from '../src/server/login.ts';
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
      ['sonde en échec', { kind: 'failed', reason: 'pas de réponse en 15 s' }, /sonde du login claude\.ai en échec \(pas de réponse en 15 s\)/, 'warning'],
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

describe('login — process réel contre le faux claude', () => {
  const sandbox = () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'agenticos-login-'));
    roots.push(dir);
    return { log: path.join(dir, 'auth.log') };
  };
  const env = (extra: Record<string, string>) => ({ ...process.env, AGENTICOS_CLAUDE: FAKE, CLAUDE_CODE_OAUTH_TOKEN: 'jeton-de-test', ...extra });

  it('lit le login du faux claude, sans CLAUDE_CODE_OAUTH_TOKEN, avec auth status --json', async () => {
    const { log } = sandbox();
    const outcome = await runAuthStatus({ env: env({ FAKE_CLAUDE_AUTH_LOG: log }) });
    assert.deepEqual(outcome, { kind: 'status', status: { loggedIn: true, authMethod: 'claude.ai', loginExpiresAt: '2099-01-01T00:00:00.000Z' } });
    assert.match(readFileSync(log, 'utf8'), /^pid=\d+ token=non args=auth status --json$/m);
  });

  it('rend chacun des états : déconnecté (code 1), autre méthode, réponse illisible', async () => {
    const logged = await runAuthStatus({ env: env({ FAKE_CLAUDE_AUTH: '{"loggedIn":false,"authMethod":"none"}', FAKE_CLAUDE_AUTH_EXIT: '1' }) });
    assert.deepEqual(logged, { kind: 'status', status: { loggedIn: false, authMethod: 'none', loginExpiresAt: null } });
    const apiKey = await runAuthStatus({ env: env({ FAKE_CLAUDE_AUTH: '{"loggedIn":true,"authMethod":"api_key"}' }) });
    assert.equal(apiKey.kind === 'status' && apiKey.status.authMethod, 'api_key');
    const garbage = await runAuthStatus({ env: env({ FAKE_CLAUDE_AUTH: 'Error: boum', FAKE_CLAUDE_AUTH_EXIT: '2' }) });
    assert.deepEqual(garbage, { kind: 'failed', reason: 'réponse illisible, code 2' });
  });

  it('délai dépassé : process tué, sonde en échec', async () => {
    const { log } = sandbox();
    const outcome = await runAuthStatus({ env: env({ FAKE_CLAUDE_AUTH: 'hang', FAKE_CLAUDE_AUTH_LOG: log }), timeoutMs: 300 });
    assert.equal(outcome.kind, 'failed');
    assert.match((outcome as { reason: string }).reason, /pas de réponse/);
    const pid = Number(/pid=(\d+)/.exec(readFileSync(log, 'utf8'))![1]);
    await waitUntil(() => !isAlive(pid), { what: `faux claude ${pid} arrêté` });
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
    const dir = mkdtempSync(path.join(tmpdir(), 'agenticos-login-config-'));
    roots.push(dir);
    const config = path.join(dir, 'config.yaml');
    writeFileSync(config, 'claudeDebugLog: true\n');
    const saved = { AGENTICOS_CONFIG: process.env.AGENTICOS_CONFIG, AGENTICOS_STATE_DIR: process.env.AGENTICOS_STATE_DIR, AGENTICOS_CLAUDE: process.env.AGENTICOS_CLAUDE };
    Object.assign(process.env, { AGENTICOS_CONFIG: config, AGENTICOS_STATE_DIR: dir, AGENTICOS_CLAUDE: FAKE });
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
    assert.deepEqual(await runAuthStatus({ env: env({ AGENTICOS_CLAUDE: path.join(tmpdir(), 'absent', 'claude.exe') }) }), { kind: 'missing' });
  });

  it('coupée sans faux claude dans un dossier de test, ou par AGENTICOS_NO_LOGIN_PROBE', () => {
    assert.match(loginProbeDisabled({ AGENTICOS_RUNS_DIR: 'x' })!, /AGENTICOS_RUNS_DIR/);
    assert.equal(loginProbeDisabled({ AGENTICOS_RUNS_DIR: 'x', AGENTICOS_CLAUDE: FAKE }), null);
    assert.equal(loginProbeDisabled({ AGENTICOS_NO_LOGIN_PROBE: '1', AGENTICOS_CLAUDE: FAKE }), 'AGENTICOS_NO_LOGIN_PROBE=1');
    assert.equal(loginProbeDisabled({}), null);
    assert.match(loginProbeDisabled({ NODE_TEST_CONTEXT: 'child-v8' })!, /NODE_TEST_CONTEXT/);
    assert.equal(loginProbeDisabled({ NODE_TEST_CONTEXT: 'child-v8', AGENTICOS_CLAUDE: FAKE }), null);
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
    calls[0](status({ loggedIn: false }));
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

describe('login — /api/health', () => {
  const empty: IndexReader = { epoch: 0, startedAt: '', list: () => [], get: () => undefined, report: () => null, errors: () => [] };
  const make = (login: LoginProbe, found: boolean) => {
    const app = createApp({
      index: empty, marks: new MarksStore({ index: { ...empty, setMarks: () => {} } }), search: new SearchIndex(), distDir: '.',
      getPort: () => 1, login,
      claude: { find: () => (found ? { path: 'C:\\x\\claude.exe', via: 'npm', tried: ['npm'] } : { path: null, via: null, tried: ['npm'] }) },
    });
    return async () => (await app.request('/api/health', { headers: { host: '127.0.0.1:1' } })).json() as Promise<{ errors: { id: string; fix?: string }[] }>;
  };

  it('erreur login avec son fix, sans email ni organisation ; rien quand claude est introuvable', async () => {
    const real = new LoginProbe({ run: () => runAuthStatus({ env: { ...process.env, AGENTICOS_CLAUDE: FAKE, FAKE_CLAUDE_AUTH: JSON.stringify({ ...REAL, loggedIn: false }) } }) });
    await real.refresh();
    const body = await make(real, true)();
    const login = body.errors.find((error) => error.id === 'login');
    assert.ok(login, JSON.stringify(body));
    assert.equal(login.fix, 'claude auth login');
    assert.doesNotMatch(JSON.stringify(body), /example\.test|org-factice|orgName|email/);
    assert.equal((await make(real, false)()).errors.some((error) => error.id === 'login'), false, 'pas de doublon avec l’erreur claude');
  });
});
