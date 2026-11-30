import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import type { TestContext } from 'node:test';
import type { ClaudeLookup } from '../src/runners/claude.ts';
import { CONTENT_SECURITY_POLICY, createApp } from '../src/server/app.ts';
import type { IndexReader } from '../src/server/app.ts';
import { RunIndex } from '../src/server/index.ts';
import { extractQuestions } from '../src/runs/questions.ts';
import { runSummary } from '../src/server/view.ts';
import { MarksStore } from '../src/server/marks.ts';
import { SearchIndex } from '../src/server/search.ts';
import { isDashboardStale, ServeError, startServer, untilSignal } from '../src/server/serve.ts';
import type { ServerHandle } from '../src/server/serve.ts';
import { copyRunsFixture, runMeta } from './fixtures/runs/setup.ts';
import type { RunsFixture } from './fixtures/runs/setup.ts';
import { waitUntil } from './helpers/wait.ts';

const cli = path.join(import.meta.dirname, '..', 'src', 'cli.ts');
const registry = path.join(import.meta.dirname, 'fixtures', 'registry', 'serve', 'actions.yaml');
const scriptsRegistry = path.join(import.meta.dirname, 'fixtures', 'scripts', 'actions.yaml');

const OK_RUN = '20261014-100000-essai-a1b2';
const M0_RUN = '20261013-161741-ancien-m0a0';

const journalFixtures = path.join(import.meta.dirname, 'fixtures', 'journal');
const REAL_JOURNAL_DIR = 'C:\\Users\\Arnaud\\OneDrive - iSYBUY\\Documents\\Claude\\Projets\\AgentPO\\journal\\routines';

let fixture: RunsFixture;
let handle: ServerHandle;
let host: string;
const tempRoots: string[] = [];

interface Reply {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}

/** Requête HTTP brute : chemin non normalisé, Host forgé ou absent. */
function send(target: string, options: { method?: string; headers?: Record<string, string>; noHost?: boolean; on?: ServerHandle; body?: string } = {}): Promise<Reply> {
  const server = options.on ?? handle;
  return new Promise((resolve, reject) => {
    const req = request({
      host: '127.0.0.1', port: server.port, path: target, method: options.method ?? 'GET',
      headers: { host: `127.0.0.1:${server.port}`, ...options.headers }, setHost: false,
    }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => (body += chunk));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
    });
    if (options.noHost) req.removeHeader('host');
    req.on('error', reject);
    req.end(options.body);
  });
}

const json = async (target: string, on?: ServerHandle) => JSON.parse((await send(target, { on })).body);

function cliEnv(extra: Record<string, string> = {}) {
  return { ...process.env, AGENTICOS_RUNS_DIR: fixture.runs, AGENTICOS_DIST_DIR: fixture.site, ...extra };
}

before(async () => {
  const state = mkdtempSync(path.join(tmpdir(), 'agenticos-state-'));
  tempRoots.push(state);
  process.env.AGENTICOS_STATE_DIR = state;
  // Verrou de la file des CLI et workers lancés par ces tests : jamais dans le vrai %LOCALAPPDATA%.
  const lock = mkdtempSync(path.join(tmpdir(), 'agenticos-server-lock-'));
  tempRoots.push(lock);
  process.env.AGENTICOS_LOCK_DIR = lock;
  fixture = copyRunsFixture();
  // Le registre de l'action `essai` déclare le dossier de travail du run (#98) : la route outputs/:n revalide contre lui.
  const serveRegistry = path.join(fixture.root, 'actions.yaml');
  writeFileSync(serveRegistry, readFileSync(registry, 'utf8').replace('runner: claude, prompt: "Bonjour"', `runner: claude, prompt: "Bonjour", cwd: '${fixture.work.replaceAll("'", "''")}'`));
  handle = await startServer({ port: 0, distDir: fixture.site, registryFile: serveRegistry });
  host = `127.0.0.1:${handle.port}`;
});

after(async () => {
  await handle.close();
  // Windows (OneDrive, antivirus) peut tenir un fichier : un dossier temporaire resté n'est pas un échec.
  for (const root of [...tempRoots, fixture.root]) {
    try {
      rmSync(root, { recursive: true, force: true });
    } catch {
      // EBUSY et consorts ignorés.
    }
  }
});

/**
 * Serveur sur un registre généré dans un dossier temporaire : le manifeste résout `file` par rapport à lui-même,
 * et le journal de la fixture a son préfixe de rapports réécrit vers ce dossier.
 */
async function startLegacyServer(t: TestContext, options: { extraLines?: string[]; withJournal?: boolean; state?: (state: string) => void } = {}): Promise<{ server: ServerHandle; dir: string; state: string }> {
  const root = mkdtempSync(path.join(tmpdir(), 'agenticos-legacy-'));
  tempRoots.push(root);
  const dir = path.join(root, 'routines');
  mkdirSync(dir);
  mkdirSync(path.join(root, 'routines-evil'));
  writeFileSync(path.join(root, 'routines-evil', 'x.md'), 'contenu hors dossier');
  for (const name of ['hygiene-2026-10-13-1419.md', 'graphe-2026-10-13-1617.log']) copyFileSync(path.join(journalFixtures, name), path.join(dir, name));
  let text = readFileSync(path.join(journalFixtures, '_execution.log'), 'utf8').replaceAll(REAL_JOURNAL_DIR, dir);
  if (!text.endsWith('\n')) text += '\n';
  text += (options.extraLines ?? []).map((line) => line.replaceAll('__DIR__', dir).replaceAll('__ROOT__', root) + '\n').join('');
  if (options.withJournal !== false) writeFileSync(path.join(dir, '_execution.log'), text);
  writeFileSync(path.join(root, 'actions.yaml'), [
    'actions:',
    '  - { id: essai, label: Essai du serveur, runner: claude, prompt: "Bonjour" }',
    'legacy_journal:',
    '  provider: AgentPO',
    '  file: routines/_execution.log',
    '  format: agentpo-execution-log',
    '  actions: { hygiene: audit-hygiene, reporting: collecte-reporting, sprint: fin-de-sprint, graphe: rafraichissement-graphe }',
    '  statuses: { OK: OK, PARTIEL: PARTIEL, PANNE: PANNE, PANNE-MOTCLE: PANNE, INCONNU: INCONNU, ECHEC: ECHEC, A-COMPLETER: PARTIEL }',
    '',
  ].join('\n'));
  // Dossier d'état propre à ce serveur (MarksStore le fige au démarrage) ; `state` le prépare avant.
  const state = path.join(root, 'state');
  mkdirSync(state);
  options.state?.(state);
  // MarksStore fige le dossier au démarrage : la variable est restaurée dès que le serveur est lancé.
  const previousState = process.env.AGENTICOS_STATE_DIR;
  process.env.AGENTICOS_STATE_DIR = state;
  let server: ServerHandle;
  try {
    server = await startServer({ port: 0, distDir: fixture.site, registryFile: path.join(root, 'actions.yaml') });
  } finally {
    if (previousState === undefined) delete process.env.AGENTICOS_STATE_DIR;
    else process.env.AGENTICOS_STATE_DIR = previousState;
  }
  t.after(() => server.close());
  return { server, dir, state };
}

describe('serveur — local seulement (AC-1)', () => {
  it('écoute sur 127.0.0.1 et sur le port réellement ouvert', () => {
    const address = handle.server.address() as AddressInfo;
    assert.equal(address.address, '127.0.0.1');
    assert.notEqual(handle.port, 0);
  });

  it('refuse un Host forgé, absent, ou sur le port 0 ; accepte localhost en majuscules', async () => {
    assert.equal((await send('/api/runs', { headers: { host: `evil:${handle.port}` } })).status, 403);
    assert.equal((await send('/api/runs', { noHost: true })).status, 403);
    assert.equal((await send('/api/runs', { headers: { host: '127.0.0.1:0' } })).status, 403);
    assert.equal((await send('/api/runs', { headers: { host: `LOCALHOST:${handle.port}` } })).status, 200);
    const refused = await send('/api/runs', { headers: { host: `evil:${handle.port}` } });
    assert.equal(refused.headers['x-content-type-options'], 'nosniff');
  });

  it('refuse une écriture sans X-AgenticOS: 1 ou depuis une autre origine', async () => {
    assert.equal((await send('/api/runs', { method: 'POST' })).status, 403);
    assert.equal((await send('/api/runs', { method: 'POST', headers: { 'x-agenticos': 'oui' } })).status, 403);
    assert.equal((await send('/api/runs', { method: 'POST', headers: { 'x-agenticos': '1', origin: 'http://evil.example' } })).status, 403);
    // La garde passe ; POST /api/runs (03-01) exige ensuite un corps JSON.
    const passed = await send('/api/runs', { method: 'POST', headers: { 'x-agenticos': '1', origin: `http://${host}` } });
    assert.equal(passed.status, 415);
  });

  it('un second serveur sur le même port sort en code 1, message clair, sans pile', async () => {
    await assert.rejects(
      startServer({ port: handle.port, distDir: fixture.site, registryFile: registry }),
      (error: unknown) => error instanceof ServeError && error.exitCode === 1,
    );
    const result = spawnSync(process.execPath, [cli, 'serve', '--port', String(handle.port), '--registry', registry], {
      cwd: tmpdir(), encoding: 'utf8', env: cliEnv(),
    });
    assert.equal(result.status, 1, result.stderr);
    assert.ok(result.stderr.includes(`port ${handle.port} déjà utilisé : un serveur iZy OS tourne peut-être déjà`), result.stderr);
    assert.ok(!/\n\s+at /.test(result.stderr), result.stderr);
  });
});

describe('serveur — agenticos serve (AC-8)', () => {
  it('untilSignal s’arrête quand le process parent a disparu, et retire AGENTICOS_PARENT_PID de l’environnement', async () => {
    const child = spawn(process.execPath, ['-e', 'setTimeout(()=>{},60000)'], { stdio: 'ignore' });
    const pid = child.pid!;
    const exited = new Promise((resolve) => child.once('exit', resolve));
    child.kill();
    await exited;
    const server = await startServer({ port: 0, distDir: fixture.site, registryFile: registry });
    const env: NodeJS.ProcessEnv = { AGENTICOS_PARENT_PID: String(pid) };
    const originalError = console.error;
    console.error = () => {};
    try {
      let stopped = false;
      const done = untilSignal(server, env).then(() => (stopped = true));
      assert.equal(env.AGENTICOS_PARENT_PID, undefined, 'lu puis retiré dès l’appel');
      // Attente du fait (arrêt), sans borne sur sa durée : le plafond de waitUntil n'est qu'un anti-blocage.
      await waitUntil(() => stopped, { what: 'arrêt du serveur après la disparition du parent' });
      await done;
    } finally {
      console.error = originalError;
    }
    assert.equal(server.server.listening, false, 'serveur fermé');
  });

  it('sort en code 2 sans dist/index.html', () => {
    const empty = mkdtempSync(path.join(tmpdir(), 'agenticos-dist-'));
    const result = spawnSync(process.execPath, [cli, 'serve', '--port', '0', '--registry', registry], {
      cwd: tmpdir(), encoding: 'utf8', env: cliEnv({ AGENTICOS_DIST_DIR: empty }),
    });
    assert.equal(result.status, 2);
    assert.ok(result.stderr.includes('dashboard non construit : npm run build'), result.stderr);
  });

  it('sort en code 2 sur un port invalide', () => {
    const result = spawnSync(process.execPath, [cli, 'serve', '--port', 'abc'], { cwd: tmpdir(), encoding: 'utf8', env: cliEnv() });
    assert.equal(result.status, 2);
  });

  it('démarre depuis un autre dossier courant, affiche l’URL et répond sur /api/health', async () => {
    const child = spawn(process.execPath, [cli, 'serve', '--port', '0', '--registry', registry], {
      cwd: tmpdir(), env: cliEnv(), stdio: ['ignore', 'pipe', 'pipe'],
    });
    try {
      let output = '';
      child.stdout.on('data', (chunk) => (output += chunk));
      await waitUntil(() => /http:\/\/127\.0\.0\.1:\d+/.test(output), { what: 'URL affichée' });
      const port = /http:\/\/127\.0\.0\.1:(\d+)/.exec(output)![1];
      const health = await fetch(`http://127.0.0.1:${port}/api/health`);
      assert.equal(health.status, 200);
      const body = await health.json() as { runs: number };
      assert.equal(body.runs, 3);
    } finally {
      child.kill();
    }
  });

  it('signale un dashboard plus ancien que web/src, rien sans web/', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'agenticos-stale-'));
    const dist = path.join(root, 'dist');
    const web = path.join(root, 'web');
    mkdirSync(dist);
    writeFileSync(path.join(dist, 'index.html'), '<!doctype html>');
    assert.equal(isDashboardStale(dist, web), false, 'sans web/');
    mkdirSync(path.join(web, 'src', 'components'), { recursive: true });
    const source = path.join(web, 'src', 'components', 'App.tsx');
    writeFileSync(source, 'export {}');
    const old = new Date(Date.now() - 60_000);
    utimesSync(source, old, old);
    assert.equal(isDashboardStale(dist, web), false, 'sources plus anciennes');
    const recent = new Date(Date.now() + 60_000);
    utimesSync(source, recent, recent);
    assert.equal(isDashboardStale(dist, web), true, 'source plus récente');
  });
});

describe('serveur — API des runs (AC-2, AC-4)', () => {
  it('liste les runs valides, signale les fautifs dans health, epoch stable', async () => {
    const runs = (await json('/api/runs')).items as { id: string; status: string; legacy: boolean }[];
    assert.deepEqual(runs.map((run) => run.id).sort(), [OK_RUN, M0_RUN, '20200101-000000-avant-boot-0000'].sort());
    assert.equal(runs.find((run) => run.id === '20200101-000000-avant-boot-0000')!.status, 'ECHEC');
    const health = await json('/api/health');
    assert.equal(health.runs, 3);
    assert.equal(health.legacy, 0);
    assert.ok(health.errors.some((error: { id: string }) => error.id === '20261011-080000-casse-0000'));
    assert.ok(health.errors.some((error: { id: string }) => error.id === '20261010-070000-copie-0000'));
    assert.equal((await json('/api/health')).epoch, health.epoch);
  });

  it('trie par début décroissant', async () => {
    const runs = (await json('/api/runs')).items as { startedAt: string | null; createdAt: string }[];
    const keys = runs.map((run) => Date.parse(run.startedAt ?? run.createdAt));
    assert.deepEqual(keys, [...keys].sort((a, b) => b - a));
  });

  it('rend le détail : meta normalisée, marques, CR sans frontmatter, fichiers produits', async () => {
    const detail = await json(`/api/runs/${OK_RUN}`);
    assert.equal(detail.id, OK_RUN);
    assert.equal(detail.label, 'Essai complet');
    assert.equal(detail.meta.schemaVersion, 1);
    assert.deepEqual(detail.marks, { readAt: null });
    assert.equal(detail.report.frontmatter.statut, 'OK');
    assert.match(detail.report.body, /^# Compte rendu d'essai/);
    assert.equal(detail.hasTranscript, true);
    assert.deepEqual(detail.outputs.map((output: { n: number; name: string }) => [output.n, output.name]), [
      [0, 'sortie.md'], [1, 'dehors.txt'], [2, 'rapport final é.txt'],
    ]);
    assert.deepEqual(detail.permissionDenials, []);

    const m0 = await json(`/api/runs/${M0_RUN}`);
    assert.equal(m0.meta.permissionDenials, null);
    assert.ok(!('outputs' in m0.meta), 'meta sans chemins de fichiers produits (#98)');
    assert.equal(m0.hasTranscript, false);
    assert.deepEqual(m0.report.frontmatter, {});
  });

  it('chaque id de la liste se résout par encodeURIComponent', async () => {
    const runs = (await json('/api/runs')).items as { id: string }[];
    for (const { id } of runs) {
      const reply = await send(`/api/runs/${encodeURIComponent(id)}`);
      assert.equal(reply.status, 200, id);
      assert.equal(JSON.parse(reply.body).id, id);
    }
  });

  it('404 sur un id inconnu, avec .. ou /, et sur une route API inconnue', async () => {
    for (const target of ['/api/runs/inconnu', '/api/runs/a..b', '/api/runs/a%2Fb', '/api/runs/..%5C..%5Cpackage.json', `/api/runs/${'x'.repeat(201)}`, '/api/inconnu']) {
      const reply = await send(target);
      assert.equal(reply.status, 404, target);
      assert.match(String(reply.headers['content-type']), /application\/json/, target);
    }
  });

  it('sert un fichier produit par flux, avec filename* encodé', async () => {
    const first = await send(`/api/runs/${OK_RUN}/outputs/0`);
    assert.equal(first.status, 200);
    assert.equal(first.headers['content-type'], 'text/plain; charset=utf-8');
    assert.equal(first.headers['content-disposition'], "inline; filename*=UTF-8''sortie.md");
    assert.match(first.body, /^# Sortie/);
    const accented = await send(`/api/runs/${OK_RUN}/outputs/2`);
    assert.equal(accented.status, 200);
    assert.equal(accented.headers['content-disposition'], "inline; filename*=UTF-8''rapport%20final%20%C3%A9.txt");
  });

  it('refuse un fichier hors du dossier de travail et tout n invalide', async () => {
    const outside = await send(`/api/runs/${OK_RUN}/outputs/1`);
    assert.equal(outside.status, 403);
    assert.equal(JSON.parse(outside.body).reason, 'outside');
    for (const n of ['3', '999', '01a', '-1', '1000', '%2e%2e']) {
      assert.equal((await send(`/api/runs/${OK_RUN}/outputs/${n}`)).status, 404, n);
    }
    assert.equal((await send(`/api/runs/${M0_RUN}/outputs/0`)).status, 404);
  });

  it('sert le transcript s’il existe', async () => {
    const transcript = await send(`/api/runs/${OK_RUN}/transcript`);
    assert.equal(transcript.status, 200);
    assert.equal(transcript.headers['content-type'], 'text/plain; charset=utf-8');
    assert.match(transcript.body, /Bonjour/);
    assert.equal((await send(`/api/runs/${M0_RUN}/transcript`)).status, 404);
  });
});

describe('serveur — entrées héritées (AC-4, AC-5)', () => {
  interface Summary { id: string; legacy: boolean; label: string; status: string }

  it('liste les 18 entrées du journal, sans ligne ignorée, et chaque id se résout', async (t) => {
    const { server } = await startLegacyServer(t);
    const health = await json('/api/health', server);
    assert.equal(health.legacy, 18);
    assert.equal(health.skipped, 0);
    assert.ok(!health.errors.some((error: { id: string }) => error.id === 'journal'));
    const runs = (await json('/api/runs', server)).items as Summary[];
    assert.equal(runs.filter((run) => run.legacy).length, 18);
    assert.equal(runs.length, 18 + 3, 'les 3 runs AgenticOS de la fixture restent listés');
    for (const { id } of runs) {
      const reply = await send(`/api/runs/${encodeURIComponent(id)}`, { on: server });
      assert.equal(reply.status, 200, id);
      assert.equal(JSON.parse(reply.body).id, id);
    }
  });

  it('rend le rapport lu, et reportError null', async (t) => {
    const { server } = await startLegacyServer(t);
    const id = 'legacy:2026-10-13T14:31:13|hygiene|OK';
    const detail = await json(`/api/runs/${encodeURIComponent(id)}`, server);
    assert.equal(detail.legacy, true);
    assert.equal(detail.reportError, null);
    assert.ok(detail.report.body.length > 0);
    const own = await json(`/api/runs/${OK_RUN}`, server);
    assert.equal(own.reportError, null);
  });

  it('rapport absent ou hors du dossier du journal : 200, report null et reportError explicite', async (t) => {
    const { server } = await startLegacyServer(t, {
      extraLines: [
        '2026-10-01T09:00:00 hygiene OK 5s __ROOT__\\routines-evil\\x.md',
        '2026-10-01T10:00:00 hygiene OK 5s __DIR__\\absent.md',
      ],
    });
    const evil = await send(`/api/runs/${encodeURIComponent('legacy:2026-10-01T09:00:00|hygiene|OK')}`, { on: server });
    assert.equal(evil.status, 200);
    assert.deepEqual([JSON.parse(evil.body).report, JSON.parse(evil.body).reportError], [null, 'hors du dossier du journal']);
    assert.doesNotMatch(evil.body, /contenu hors dossier/, 'le fichier hors dossier n’est jamais lu');
    const missing = await send(`/api/runs/${encodeURIComponent('legacy:2026-10-01T10:00:00|hygiene|OK')}`, { on: server });
    assert.equal(missing.status, 200);
    assert.deepEqual([JSON.parse(missing.body).report, JSON.parse(missing.body).reportError], [null, 'absent']);
    assert.equal((await send(`/api/runs/${encodeURIComponent('legacy:2026-10-01T11:00:00|hygiene|OK')}`, { on: server })).status, 404);
  });

  it('une routine accentuée se liste et se résout', async (t) => {
    const { server } = await startLegacyServer(t, { extraLines: ['2026-10-01T08:00:00 hygiène OK 10s'] });
    const runs = (await json('/api/runs', server)).items as Summary[];
    const accented = runs.find((run) => run.id === 'legacy:2026-10-01T08:00:00|hygiène|OK');
    assert.ok(accented, 'entrée accentuée listée');
    const reply = await send(`/api/runs/${encodeURIComponent(accented.id)}`, { on: server });
    assert.equal(reply.status, 200);
    assert.equal(JSON.parse(reply.body).label, 'hygiène');
  });

  it('un id avec caractère de contrôle ou .. reste refusé', async (t) => {
    const { server } = await startLegacyServer(t);
    for (const id of ['legacy:2026\u0001', 'legacy:..|x|OK']) {
      assert.equal((await send(`/api/runs/${encodeURIComponent(id)}`, { on: server })).status, 404, id);
    }
  });

  it('journal absent : health.errors porte journal, /api/runs répond 200', async (t) => {
    const { server } = await startLegacyServer(t, { withJournal: false });
    const health = await json('/api/health', server);
    assert.equal(health.legacy, 0);
    assert.ok(health.errors.some((error: { id: string }) => error.id === 'journal'));
    assert.equal((await send('/api/runs', { on: server })).status, 200);
  });
});

describe('serveur — dashboard statique', () => {
  it('sert les assets, 404 sur un asset absent, repli SPA ailleurs', async () => {
    const asset = await send('/assets/app.js');
    assert.equal(asset.status, 200);
    assert.match(String(asset.headers['content-type']), /javascript/);
    const missing = await send('/assets/absent.js');
    assert.equal(missing.status, 404);
    assert.doesNotMatch(missing.body, /<!doctype html>/i);
    const spa = await send(`/runs/${OK_RUN}`);
    assert.equal(spa.status, 200);
    assert.match(spa.body, /<div id="root">/);
    const legacy = await send(`/runs/${encodeURIComponent('legacy:2026-10-13T16:21:06|x|OK')}`);
    assert.equal(legacy.status, 200);
    assert.match(legacy.body, /<div id="root">/);
  });

  it('sert les polices woff2 du build en font/woff2, sans toucher à la CSP font-src self', async () => {
    // Le build (Vite) copie les polices @fontsource dans dist/assets/ ; la CSP n'autorise que 'self'.
    writeFileSync(path.join(fixture.site, 'assets', 'oxanium-latin-800-normal-test.woff2'), Buffer.from('wOF2fausse-police'));
    const font = await send('/assets/oxanium-latin-800-normal-test.woff2');
    assert.equal(font.status, 200);
    assert.equal(String(font.headers['content-type']), 'font/woff2');
    assert.equal(font.headers['x-content-type-options'], 'nosniff');
    assert.match(CONTENT_SECURITY_POLICY, /font-src 'self'/);
    const missing = await send('/assets/absente.woff2');
    assert.equal(missing.status, 404);
  });

  it('ne rend jamais un fichier hors de dist/', async () => {
    for (const target of ['/..%5c..%5cpackage.json', '/%2e%2e/package.json', '/assets/../../package.json', '/..%2f..%2fpackage.json', '/assets/..%5c..%5cpackage.json']) {
      const reply = await send(target);
      assert.doesNotMatch(reply.body, /"name": "agenticos"/, target);
      assert.doesNotMatch(reply.body, /dehors/, target);
    }
  });
});

describe('serveur — en-têtes de sécurité (AC-9)', () => {
  it('nosniff et no-referrer partout, CSP sur le HTML, no-store sur l’API, jamais de CORS', async () => {
    const targets = ['/', `/runs/${OK_RUN}`, '/api/runs', `/api/runs/${OK_RUN}/outputs/0`, '/assets/app.js', '/api/inconnu'];
    for (const target of targets) {
      const reply = await send(target, { headers: { origin: 'http://evil.example' } });
      assert.equal(reply.headers['x-content-type-options'], 'nosniff', target);
      assert.equal(reply.headers['referrer-policy'], 'no-referrer', target);
      assert.equal(reply.headers['access-control-allow-origin'], undefined, target);
      if (target === '/' || target.startsWith('/runs/')) {
        assert.equal(reply.headers['content-security-policy'], CONTENT_SECURITY_POLICY, target);
        assert.equal(reply.headers['cache-control'], 'no-cache', target);
      }
      if (target.startsWith('/api/')) assert.equal(reply.headers['cache-control'], 'no-store', target);
    }
    const preflight = await send('/api/runs', { method: 'OPTIONS', headers: { origin: 'http://evil.example', 'access-control-request-method': 'POST' } });
    assert.equal(preflight.headers['access-control-allow-origin'], undefined);
    assert.equal(CONTENT_SECURITY_POLICY, "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
  });

  it('une erreur interne rend 500 JSON sans pile', async () => {
    const broken: IndexReader = {
      epoch: 0, startedAt: '',
      list: () => { throw new Error('index cassé'); },
      get: () => undefined, report: () => null, errors: () => [],
    };
    const marks = new MarksStore({ index: { ...broken, setMarks: () => {} } });
    const app = createApp({ index: broken, marks, search: new SearchIndex(), distDir: fixture.site, getPort: () => 1 });
    const original = console.error;
    console.error = () => {};
    try {
      const response = await app.request('/api/runs', { headers: { host: '127.0.0.1:1' } });
      assert.equal(response.status, 500);
      assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
      const body = await response.json() as { error: string };
      assert.deepEqual(Object.keys(body), ['error']);
      assert.equal(body.error, 'erreur interne');
    } finally {
      console.error = original;
    }
  });

  it('/api/health : champ claude, erreur si introuvable sans chemin absolu, cache qui expire', async () => {
    const empty: IndexReader = { epoch: 0, startedAt: '', list: () => [], get: () => undefined, report: () => null, errors: () => [] };
    const marks = new MarksStore({ index: { ...empty, setMarks: () => {} } });
    let lookup: ClaudeLookup = { path: null, via: null, tried: ['npm', 'natif', 'path'] };
    let calls = 0;
    let clock = 1_000;
    const app = createApp({
      index: empty, marks, search: new SearchIndex(), distDir: fixture.site, getPort: () => 1,
      claude: { find: () => { calls += 1; return lookup; }, ttlMs: 5_000, now: () => clock },
    });
    type Health = { claude: unknown; errors: { id: string; message: string; at: string }[] };
    const health = async () => (await app.request('/api/health', { headers: { host: '127.0.0.1:1' } })).json() as Promise<Health>;
    const missing = await health();
    assert.deepEqual(missing.claude, { found: false, via: null });
    const error = missing.errors.find((entry) => entry.id === 'claude');
    assert.ok(error);
    assert.match(error.message, /npm install -g @anthropic-ai\/claude-code/);
    assert.match(error.message, /dossier npm global/);
    assert.doesNotMatch(JSON.stringify(missing), /[A-Za-z]:\\/);
    lookup = { path: 'C:\\Users\\u\\.local\\bin\\claude.exe', via: 'natif', tried: ['npm', 'natif'] };
    clock += 4_999;
    assert.equal((await health()).errors.some((entry) => entry.id === 'claude'), true, 'cache encore valide');
    assert.equal(calls, 1);
    clock += 1;
    const found = await health();
    assert.equal(calls, 2, 'cache expiré : nouvelle recherche');
    assert.deepEqual(found.claude, { found: true, via: 'natif' });
    assert.equal(found.errors.some((entry) => entry.id === 'claude'), false);
    assert.doesNotMatch(JSON.stringify(found), /\.local|[A-Za-z]:\\/);
  });

  it('POST /api/runs sans lanceur ni registryFile : 503 JSON, aucun lancement', async () => {
    const empty: IndexReader = { epoch: 0, startedAt: '', list: () => [], get: () => undefined, report: () => null, errors: () => [] };
    const marks = new MarksStore({ index: { ...empty, setMarks: () => {} } });
    const action = {
      id: 'ok', label: 'OK', provider: 'Test', cwd: tmpdir(), params: [], timeoutMs: 1_000, allowedTools: [], outputs: [],
      source: { file: 'test', line: 1 }, runner: 'script' as const, command: 'ok.ps1', args: [],
    };
    const app = createApp({ index: empty, marks, search: new SearchIndex(), distDir: fixture.site, getPort: () => 1, registry: { actions: [action] } });
    const response = await app.request('/api/runs', {
      method: 'POST', body: JSON.stringify({ actionId: 'ok' }),
      headers: { host: '127.0.0.1:1', 'x-agenticos': '1', 'content-type': 'application/json' },
    });
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { error: 'lancement indisponible sur ce serveur' });
  });
});

describe('serveur — suivi d’un run lancé à côté (AC-3)', () => {
  it('voit un run --detach lancé par un autre process jusqu’à son statut final', async () => {
    const result = spawnSync(process.execPath, [cli, 'run', 'ok', '--detach', '--registry', scriptsRegistry], {
      cwd: tmpdir(), encoding: 'utf8', env: cliEnv(),
    });
    assert.equal(result.status, 0, result.stderr);
    const id = /^Run (\S+)/m.exec(result.stdout)![1];
    await waitUntil(async () => ((await json('/api/runs')).items as { id: string }[]).some((run) => run.id === id), { what: 'run listé' });
    // ok.ps1 par PowerShell 5.1 : environ 3 s seul, bien plus sous la charge de la suite complète (runs parallèles).
    await waitUntil(async () => (await json(`/api/runs/${id}`)).status === 'OK', { what: 'statut final' });
    assert.equal((await json('/api/health')).runs, 4);
  });
});

// --- 02-02 : marques, boîte CR, recherche. Placés en fin de fichier : ils ajoutent des runs à la fixture partagée. ---

const WRITE = { 'x-agenticos': '1' };

interface Item { id: string; status: string; readAt: string | null; legacy: boolean; startedAt: string | null; createdAt: string; group?: string }

const markPath = (id: string) => `/api/runs/${encodeURIComponent(id)}/read`;
const post = (id: string, on?: ServerHandle, headers: Record<string, string> = WRITE) => send(markPath(id), { method: 'POST', headers, on });
const unmark = (id: string, on?: ServerHandle) => send(markPath(id), { method: 'DELETE', headers: WRITE, on });
const detailOf = async (id: string, on?: ServerHandle) => json(`/api/runs/${encodeURIComponent(id)}`, on);
const runFile = (id: string, name: string) => path.join(fixture.runs, id, name);
const sha = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex');

/** Run final avec son CR, écrit dans la fixture partagée ; attend que le serveur principal le voie. */
async function addFinalRun(id: string, patch: Record<string, unknown> = {}, body = `# CR ${id}\n`): Promise<void> {
  mkdirSync(path.join(fixture.runs, id));
  writeFileSync(runFile(id, 'report.md'), `---\nstatut: OK\n---\n\n${body}`);
  writeFileSync(runFile(id, 'meta.json'), JSON.stringify(runMeta(id, { status: 'OK', endedAt: new Date().toISOString(), durationMs: 10, ...patch }), null, 2));
  await waitUntil(async () => (await send(`/api/runs/${id}`)).status === 200, { what: `run ${id} indexé` });
}

/** Heure locale au format du journal hérité. */
function journalTime(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

const FIRST = '2026-10-10T00:00:00.000Z';
const withFirst = (first = FIRST) => (state: string) => writeFileSync(path.join(state, 'server.json'), JSON.stringify({ firstStartedAt: first }));
const OLD_LEGACY = 'legacy:2026-10-02T12:08:35|graphe|OK';
const OLD_DEBUT = 'legacy:2026-10-09T09:22:54|graphe|DEBUT';
const NEW_LEGACY = 'legacy:2026-10-13T14:31:13|hygiene|OK';
const NEW_PANNE = 'legacy:2026-10-13T12:45:39|hygiene|PANNE';
const legacyMarksOf = (state: string) => JSON.parse(readFileSync(path.join(state, 'legacy-marks.json'), 'utf8'));

describe('marques — run AgenticOS (AC-1)', () => {
  it('POST marque lu dans marks.json sans toucher meta.json ; GET immédiat ; idempotent ; DELETE remet non lu', async () => {
    const id = '20261015-120000-marque-1001';
    await addFinalRun(id);
    const meta = runFile(id, 'meta.json');
    const before = { hash: sha(meta), mtime: statSync(meta).mtimeMs };

    const started = Date.now();
    const first = await send(markPath(id), { method: 'POST', headers: WRITE, body: JSON.stringify({ readAt: '1999-01-01T00:00:00.000Z' }) });
    assert.equal(first.status, 200, first.body);
    const { readAt } = JSON.parse(first.body) as { readAt: string };
    assert.deepEqual(Object.keys(JSON.parse(first.body)), ['id', 'readAt']);
    assert.ok(Date.parse(readAt) >= started - 1_000, 'heure du serveur, corps ignoré');
    assert.deepEqual(JSON.parse(readFileSync(runFile(id, 'marks.json'), 'utf8')), { readAt });
    // Sans attendre le watcher.
    const detail = await detailOf(id);
    assert.equal(detail.readAt, readAt);
    assert.equal(detail.marks.readAt, readAt);
    assert.deepEqual({ hash: sha(meta), mtime: statSync(meta).mtimeMs }, before, 'meta.json intact');

    // mtime reculé d'une minute : une réécriture se verrait sans dépendre de la résolution de l'horloge du disque.
    const backdate = (file: string) => {
      const past = new Date(statSync(file).mtimeMs - 60_000);
      utimesSync(file, past, past);
      return statSync(file).mtimeMs;
    };
    const marksMtime = backdate(runFile(id, 'marks.json'));
    const again = await post(id);
    assert.equal(JSON.parse(again.body).readAt, readAt, 'premier readAt gardé');
    assert.equal(statSync(runFile(id, 'marks.json')).mtimeMs, marksMtime, 'aucune écriture sur un run déjà lu');

    const cleared = await unmark(id);
    assert.equal(cleared.status, 200);
    assert.deepEqual(JSON.parse(cleared.body), { id, readAt: null });
    assert.equal((await detailOf(id)).readAt, null);
    const clearedMtime = backdate(runFile(id, 'marks.json'));
    assert.equal((await unmark(id)).status, 200);
    assert.equal(statSync(runFile(id, 'marks.json')).mtimeMs, clearedMtime, 'aucune écriture sur une marque déjà nulle');
    assert.deepEqual({ hash: sha(meta), mtime: statSync(meta).mtimeMs }, before, 'meta.json intact après DELETE');
  });

  it('DELETE sur un run sans marque ne crée aucun marks.json', async () => {
    const id = '20261015-120100-sans-marque-1002';
    await addFinalRun(id);
    const reply = await unmark(id);
    assert.equal(reply.status, 200);
    assert.deepEqual(JSON.parse(reply.body), { id, readAt: null });
    assert.equal(existsSync(runFile(id, 'marks.json')), false);
  });

  it('garde : 403 sans X-AgenticOS ou avec un Origin étranger ; 404 inconnu ; 409 EN_COURS', async () => {
    const id = '20261015-120200-garde-1003';
    await addFinalRun(id);
    assert.equal((await post(id, undefined, {})).status, 403);
    assert.equal((await post(id, undefined, { ...WRITE, origin: 'http://evil.example' })).status, 403);
    assert.equal((await send(markPath(id), { method: 'DELETE' })).status, 403);
    assert.equal(existsSync(runFile(id, 'marks.json')), false);
    assert.equal((await post('20261015-000000-inconnu-0000')).status, 404);
    assert.equal((await post('a..b')).status, 404);

    const running = '20261015-120300-en-cours-1004';
    mkdirSync(path.join(fixture.runs, running));
    writeFileSync(runFile(running, 'meta.json'), JSON.stringify(runMeta(running), null, 2));
    await waitUntil(async () => (await send(`/api/runs/${running}`)).status === 200, { what: 'run EN_COURS indexé' });
    const conflict = await post(running);
    assert.equal(conflict.status, 409);
    assert.ok(JSON.parse(conflict.body).error);
    assert.equal((await unmark(running)).status, 409);
    assert.equal(existsSync(runFile(running, 'marks.json')), false);
  });

  it('conserve un champ inconnu de marks.json après POST puis DELETE', async () => {
    const id = '20261015-120400-inconnu-1005';
    await addFinalRun(id);
    writeFileSync(runFile(id, 'marks.json'), JSON.stringify({ readAt: null, notifiedAt: '2026-10-15T06:00:00.000Z' }));
    assert.equal((await post(id)).status, 200);
    assert.equal(JSON.parse(readFileSync(runFile(id, 'marks.json'), 'utf8')).notifiedAt, '2026-10-15T06:00:00.000Z');
    assert.equal((await unmark(id)).status, 200);
    assert.deepEqual(JSON.parse(readFileSync(runFile(id, 'marks.json'), 'utf8')), { readAt: null, notifiedAt: '2026-10-15T06:00:00.000Z' });
    assert.equal((await detailOf(id)).marks.notifiedAt, '2026-10-15T06:00:00.000Z');
  });

  it('deux POST simultanés rendent le même readAt', async () => {
    const id = '20261015-120500-simultane-1006';
    await addFinalRun(id);
    const replies = await Promise.all([post(id), post(id), post(id)]);
    const values = replies.map((reply) => JSON.parse(reply.body).readAt as string);
    assert.ok(replies.every((reply) => reply.status === 200));
    assert.equal(new Set(values).size, 1, values.join());
    assert.equal(JSON.parse(readFileSync(runFile(id, 'marks.json'), 'utf8')).readAt, values[0]);
  });

  it('écriture impossible : 503 { error }, état servi inchangé, erreur dans health puis effacée', async () => {
    const id = '20261015-120600-echec-1007';
    await addFinalRun(id);
    // Le fichier temporaire de writeJsonAtomic est un dossier : l'écriture échoue sans tentative (EISDIR).
    const temp = runFile(id, `marks.json.${process.pid}.tmp`);
    mkdirSync(temp);
    try {
      const failed = await post(id);
      assert.equal(failed.status, 503);
      assert.deepEqual(Object.keys(JSON.parse(failed.body)), ['error']);
      assert.equal((await detailOf(id)).readAt, null);
      assert.equal(existsSync(runFile(id, 'marks.json')), false);
      assert.ok((await json('/api/health')).errors.some((error: { id: string }) => error.id === `marks:${id}`));
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
    const ok = await post(id);
    assert.equal(ok.status, 200);
    assert.ok(!(await json('/api/health')).errors.some((error: { id: string }) => error.id === `marks:${id}`));
  });

  it('marks.json illisible : 503 sans l’écraser', async () => {
    const id = '20261015-120700-illisible-1008';
    await addFinalRun(id);
    writeFileSync(runFile(id, 'marks.json'), '{ pas du json');
    try {
      assert.equal((await post(id)).status, 503);
      assert.equal(readFileSync(runFile(id, 'marks.json'), 'utf8'), '{ pas du json');
    } finally {
      rmSync(runFile(id, 'marks.json'), { force: true });
    }
  });
});

describe('marques — entrées héritées (AC-2)', () => {
  it('lecture implicite avant firstStartedAt (DEBUT orphelin compris), non lu après ; POST écrit legacy-marks.json', async (t) => {
    const { server, state } = await startLegacyServer(t, { state: withFirst() });
    const items = (await json('/api/runs', server)).items as Item[];
    const byId = (id: string) => items.find((item) => item.id === id)!;
    assert.equal(byId(OLD_LEGACY).readAt, FIRST);
    assert.equal(byId(OLD_DEBUT).readAt, FIRST, 'endedAt null : comparé sur startedAt');
    assert.equal(byId(NEW_LEGACY).readAt, null);
    assert.equal(existsSync(path.join(state, 'legacy-marks.json')), false);

    const reply = await post(NEW_LEGACY, server);
    assert.equal(reply.status, 200);
    const { readAt } = JSON.parse(reply.body) as { readAt: string };
    assert.ok(readAt);
    assert.deepEqual(legacyMarksOf(state), { '2026-10-13T14:31:13|hygiene|OK': { readAt } });
    assert.equal((await detailOf(NEW_LEGACY, server)).readAt, readAt);
    assert.deepEqual((await detailOf(NEW_LEGACY, server)).marks, { readAt });
    // server.json n'est jamais réécrit.
    assert.deepEqual(JSON.parse(readFileSync(path.join(state, 'server.json'), 'utf8')), { firstStartedAt: FIRST });
  });

  it('POST sur une entrée lue implicitement n’écrit rien ; DELETE écrit { readAt: null } et l’entrée revient dans la boîte', async (t) => {
    const { server, state } = await startLegacyServer(t, { state: withFirst() });
    const read = await post(OLD_LEGACY, server);
    assert.deepEqual(JSON.parse(read.body), { id: OLD_LEGACY, readAt: FIRST });
    assert.equal(existsSync(path.join(state, 'legacy-marks.json')), false);
    const inboxBefore = await json('/api/inbox', server);
    assert.ok(!inboxBefore.items.some((item: Item) => item.id === OLD_LEGACY));

    const cleared = await unmark(OLD_LEGACY, server);
    assert.deepEqual(JSON.parse(cleared.body), { id: OLD_LEGACY, readAt: null });
    assert.deepEqual(legacyMarksOf(state), { '2026-10-02T12:08:35|graphe|OK': { readAt: null } });
    assert.equal((await detailOf(OLD_LEGACY, server)).readAt, null, 'la marque explicite null l’emporte');
    assert.ok((await json('/api/inbox', server)).items.some((item: Item) => item.id === OLD_LEGACY));

    // DEBUT orphelin antérieur : même règle.
    assert.equal(JSON.parse((await unmark(OLD_DEBUT, server)).body).readAt, null);
    assert.equal(legacyMarksOf(state)['2026-10-09T09:22:54|graphe|DEBUT'].readAt, null);
  });

  it('deux POST simultanés sur deux entrées héritées laissent les deux marques', async (t) => {
    const { server, state } = await startLegacyServer(t, { state: withFirst() });
    const replies = await Promise.all([post(NEW_LEGACY, server), post(NEW_PANNE, server)]);
    assert.deepEqual(replies.map((reply) => reply.status), [200, 200]);
    assert.deepEqual(Object.keys(legacyMarksOf(state)).sort(), ['2026-10-13T12:45:39|hygiene|PANNE', '2026-10-13T14:31:13|hygiene|OK']);
  });

  it('entrée héritée EN_COURS : 409 ; id hérité inconnu : 404', async (t) => {
    const running = journalTime(new Date(Date.now() - 60_000));
    const { server, state } = await startLegacyServer(t, { state: withFirst(), extraLines: [`${running} sprint DEBUT`] });
    const id = `legacy:${running}|sprint|DEBUT`;
    assert.equal((await detailOf(id, server)).status, 'EN_COURS');
    assert.equal((await post(id, server)).status, 409);
    assert.equal((await unmark(id, server)).status, 409);
    assert.equal((await post('legacy:2026-01-01T00:00:00|x|OK', server)).status, 404);
    assert.equal(existsSync(path.join(state, 'legacy-marks.json')), false);
  });

  it('entrée masquée par le dédoublonnage : 404 au marquage', async (t) => {
    const id = '20261013-141900-rafraichissement-graphe-1101';
    await addFinalRun(id, {
      actionId: 'rafraichissement-graphe',
      createdAt: new Date('2026-10-13T16:17:44').toISOString(),
      startedAt: new Date('2026-10-13T16:17:44').toISOString(),
      endedAt: new Date('2026-10-13T16:21:06').toISOString(),
    });
    try {
      const { server } = await startLegacyServer(t, { state: withFirst() });
      const masked = 'legacy:2026-10-13T16:21:06|graphe|OK';
      assert.ok(!((await json('/api/runs', server)).items as Item[]).some((item) => item.id === masked));
      assert.equal((await post(masked, server)).status, 404);
      // Détail aussi : une entrée masquée n'existe pas.
      assert.equal((await send(`/api/runs/${encodeURIComponent(masked)}`, { on: server })).status, 404);
    } finally {
      // Les tests suivants attendent l'entrée visible : le run masquant quitte la fixture partagée.
      rmSync(path.join(fixture.runs, id), { recursive: true, force: true });
    }
  });

  it('legacy-marks.json illisible : erreur dans health, 503 sans écrire, relu à la tentative suivante', async (t) => {
    const { server, state } = await startLegacyServer(t, {
      state: (dir) => {
        withFirst()(dir);
        writeFileSync(path.join(dir, 'legacy-marks.json'), '{ illisible');
      },
    });
    const health = await json('/api/health', server);
    assert.ok(health.errors.some((error: { id: string }) => error.id === 'state:legacy-marks'));
    const refused = await post(NEW_LEGACY, server);
    assert.equal(refused.status, 503);
    assert.ok(JSON.parse(refused.body).error);
    assert.equal((await unmark(OLD_LEGACY, server)).status, 503);
    assert.equal(readFileSync(path.join(state, 'legacy-marks.json'), 'utf8'), '{ illisible', 'jamais écrasé');

    writeFileSync(path.join(state, 'legacy-marks.json'), JSON.stringify({ '2026-10-13T12:45:39|hygiene|PANNE': { readAt: '2026-10-14T00:00:00.000Z', autre: 1 } }));
    assert.equal((await post(NEW_LEGACY, server)).status, 200);
    const marks = legacyMarksOf(state);
    assert.deepEqual(marks['2026-10-13T12:45:39|hygiene|PANNE'], { readAt: '2026-10-14T00:00:00.000Z', autre: 1 }, 'marques rechargées et conservées');
    assert.ok(marks['2026-10-13T14:31:13|hygiene|OK'].readAt);
    assert.ok(!(await json('/api/health', server)).errors.some((error: { id: string }) => error.id === 'state:legacy-marks'));
  });

  it('server.json créé au premier démarrage, avec firstStartedAt ; les entrées antérieures sont lues', async (t) => {
    // La fixture partagée porte déjà des marks.json (tests AC-1) : firstStartedAt peut être le plus ancien readAt ;
    // le vrai premier démarrage (aucune marque, aucun avertissement) est couvert par test/marks.test.ts.
    const { server, state } = await startLegacyServer(t);
    const { firstStartedAt } = JSON.parse(readFileSync(path.join(state, 'server.json'), 'utf8')) as { firstStartedAt: string };
    assert.ok(Date.parse(firstStartedAt) <= Date.now());
    const items = (await json('/api/runs', server)).items as Item[];
    assert.ok(items.filter((item) => item.legacy && item.status !== 'EN_COURS').every((item) => item.readAt === firstStartedAt));
  });

  it('server.json illisible : jamais réécrit, aucune lecture implicite, erreur dans health', async (t) => {
    const { server, state } = await startLegacyServer(t, {
      state: (dir) => writeFileSync(path.join(dir, 'server.json'), JSON.stringify({ firstStartedAt: 'hier' })),
    });
    const health = await json('/api/health', server);
    assert.ok(health.errors.some((error: { id: string }) => error.id === 'state:server'));
    const items = (await json('/api/runs', server)).items as Item[];
    assert.ok(items.filter((item) => item.legacy).every((item) => item.readAt === null));
    assert.equal(readFileSync(path.join(state, 'server.json'), 'utf8'), JSON.stringify({ firstStartedAt: 'hier' }));
  });

  it('server.json perdu alors que des marques existent : recréé au plus ancien readAt, avec avertissement', async (t) => {
    const { server, state } = await startLegacyServer(t, {
      state: (dir) => writeFileSync(path.join(dir, 'legacy-marks.json'), JSON.stringify({
        '2026-10-13T12:45:39|hygiene|PANNE': { readAt: '2026-10-05T08:00:00.000Z' },
        '2026-10-13T14:31:13|hygiene|OK': { readAt: '2026-10-14T08:00:00.000Z' },
      })),
    });
    assert.deepEqual(JSON.parse(readFileSync(path.join(state, 'server.json'), 'utf8')), { firstStartedAt: '2026-10-05T08:00:00.000Z' });
    const health = await json('/api/health', server);
    assert.equal(health.warnings.length, 1);
    assert.match(health.warnings[0], /state\/server\.json recréé/);
    assert.equal((await detailOf(OLD_LEGACY, server)).readAt, '2026-10-05T08:00:00.000Z');
    assert.equal((await detailOf('legacy:2026-10-13T16:21:06|graphe|OK', server)).readAt, null);
  });
});

describe('boîte CR (AC-3)', () => {
  it('runs finaux non lus, groupes dans l’ordre, du plus récent au plus ancien ; total 0 quand tout est lu', async (t) => {
    const { server } = await startLegacyServer(t, { state: withFirst() });
    const inbox = await json('/api/inbox', server) as { items: Item[]; total: number; byStatus: Record<string, number> };
    const runs = (await json('/api/runs?limit=1000', server)).items as Item[];
    const expected = runs.filter((run) => run.status !== 'EN_COURS' && run.readAt === null).map((run) => run.id).sort();
    assert.deepEqual(inbox.items.map((item) => item.id).sort(), expected, 'même liste fusionnée que /api/runs');
    assert.equal(inbox.total, inbox.items.length);
    assert.ok(inbox.total > 3);
    const groups = ['a-valider', 'echecs', 'partiels', 'ok'];
    const statusGroup: Record<string, string> = {
      A_VALIDER: 'a-valider', PANNE: 'echecs', ECHEC: 'echecs', TIMEOUT: 'echecs', ARRETE: 'echecs', INCONNU: 'echecs', PARTIEL: 'partiels', OK: 'ok',
    };
    for (const item of inbox.items) assert.equal(item.group, statusGroup[item.status], item.id);
    for (let i = 1; i < inbox.items.length; i++) {
      const [a, b] = [inbox.items[i - 1], inbox.items[i]];
      const rank = groups.indexOf(a.group!) - groups.indexOf(b.group!);
      assert.ok(rank <= 0, `${a.id} avant ${b.id}`);
      if (rank === 0) assert.ok(Date.parse(a.startedAt ?? a.createdAt) >= Date.parse(b.startedAt ?? b.createdAt), `${a.id} avant ${b.id}`);
    }
    assert.ok(inbox.items.some((item) => item.group === 'echecs') && inbox.items.some((item) => item.group === 'partiels'));
    assert.equal(Object.values(inbox.byStatus).reduce((sum, count) => sum + count, 0), inbox.total);
    assert.equal(inbox.byStatus.PARTIEL, inbox.items.filter((item) => item.status === 'PARTIEL').length);

    for (const item of inbox.items) assert.equal((await post(item.id, server)).status, 200, item.id);
    const empty = await json('/api/inbox', server);
    assert.deepEqual([empty.total, empty.items.length], [0, 0]);
  });
});

describe('recherche et filtres (AC-4)', () => {
  it('paramètres invalides : 400 JSON', async (t) => {
    const { server } = await startLegacyServer(t, { state: withFirst() });
    for (const query of ['status=FAUX', 'status=OK,faux', 'from=2026-02-30', 'from=1', 'to=2026-13-01', 'from=2026-10-15&to=2026-10-14', 'limit=0', 'limit=-1', 'limit=1e3', 'limit=abc', 'limit=1001', `q=${'x'.repeat(201)}`]) {
      const reply = await send(`/api/runs?${query}`, { on: server });
      assert.equal(reply.status, 400, query);
      assert.match(String(reply.headers['content-type']), /application\/json/, query);
      assert.ok(JSON.parse(reply.body).error, query);
    }
    for (const query of ['status=', 'q=%20%20', 'action=', 'limit=1000', `q=${'x'.repeat(200)}`]) {
      assert.equal((await send(`/api/runs?${query}`, { on: server })).status, 200, query);
    }
  });

  it('filtres action, statut multiple, période inclusive ; total avant limit ; actions sans filtre', async (t) => {
    const { server } = await startLegacyServer(t, { state: withFirst() });
    const all = await json('/api/runs?limit=1000', server);
    assert.equal(all.total, all.items.length);
    const unfiltered = await json('/api/runs', server);
    assert.deepEqual(unfiltered.items, all.items.slice(0, 200));

    const hygiene = await json('/api/runs?action=audit-hygiene', server);
    assert.ok(hygiene.total > 0 && hygiene.items.every((item: { actionId: string }) => item.actionId === 'audit-hygiene'));
    assert.deepEqual(hygiene.actions, all.actions, 'la liste des actions ne rétrécit pas');
    assert.ok(all.actions.some((action: { id: string }) => action.id === 'audit-hygiene'));
    assert.deepEqual((await json('/api/runs?action=inconnue', server)).items, []);

    const statuses = await json('/api/runs?status=PANNE,PARTIEL', server);
    const repeated = await json('/api/runs?status=PANNE&status=PARTIEL', server);
    assert.deepEqual(statuses.items, repeated.items);
    assert.ok(statuses.items.length > 1 && statuses.items.every((item: Item) => ['PANNE', 'PARTIEL'].includes(item.status)));
    assert.equal(statuses.total, all.items.filter((item: Item) => ['PANNE', 'PARTIEL'].includes(item.status)).length);

    const limited = await json('/api/runs?status=PANNE,PARTIEL&limit=1', server);
    assert.deepEqual([limited.items.length, limited.total], [1, statuses.total]);

    // AAAA-MM-JJ en heure locale, `to` inclusif jusqu'à 23:59:59.999.
    const day = await json('/api/runs?from=2026-10-13&to=2026-10-13', server);
    const expected = all.items.filter((item: Item) => {
      const at = new Date(item.startedAt ?? item.createdAt);
      return at.getFullYear() === 2026 && at.getMonth() === 9 && at.getDate() === 13;
    });
    assert.deepEqual(day.items.map((item: Item) => item.id), expected.map((item: Item) => item.id));
    assert.ok(day.total >= 3);
    const iso = await json(`/api/runs?from=${encodeURIComponent('2026-10-13T00:00')}&to=${encodeURIComponent('2026-10-13T23:59:59.999')}`, server);
    assert.deepEqual(iso.items, day.items);
  });

  it('recherche sans casse ni accents, dans le corps une fois indexé ; rapport hors dossier jamais lu', async (t) => {
    const { server } = await startLegacyServer(t, {
      state: withFirst(),
      extraLines: ['2026-10-01T09:00:00 hygiene OK 5s __ROOT__\\routines-evil\\x.md'],
    });
    // Sur les champs, même avant que le corps soit chargé.
    for (const q of ['hygiène', 'HYGIENE', 'Hygiene']) {
      const found = await json(`/api/runs?q=${encodeURIComponent(q)}`, server);
      assert.ok(found.items.some((item: Item) => item.id === NEW_LEGACY), q);
    }
    await waitUntil(async () => (await json('/api/runs', server)).indexed.pending === 0, { what: 'corps indexés' });
    const body = await json('/api/runs?q=titres', server);
    assert.deepEqual(body.items.map((item: Item) => item.id), [NEW_LEGACY], 'mot du corps seulement');
    assert.ok(body.indexed.reports >= 2);
    const log = await json(`/api/runs?q=${encodeURIComponent('bloc de code dans le log')}`, server);
    assert.deepEqual(log.items.map((item: Item) => item.id), ['legacy:2026-10-13T16:21:06|graphe|OK']);
    assert.deepEqual((await json(`/api/runs?q=${encodeURIComponent('contenu hors dossier')}`, server)).items, []);
    const health = await json('/api/health', server);
    assert.ok(health.errors.some((error: { id: string }) => error.id === 'search:legacy:2026-10-01T09:00:00|hygiene|OK'));
    assert.equal(health.search.pending, 0);
    // q n'est jamais une expression régulière.
    assert.equal((await send(`/api/runs?q=${encodeURIComponent('(.*[')}`, { on: server })).status, 200);
  });

  it('un CR modifié n’est plus trouvé sur son ancien corps', async () => {
    const id = '20261015-130000-corps-1201';
    await addFinalRun(id, {}, 'ancienmotunique\n');
    await waitUntil(async () => (await json('/api/runs?q=ancienmotunique')).total === 1, { what: 'ancien corps indexé' });
    writeFileSync(runFile(id, 'report.md'), '---\nstatut: OK\n---\n\nnouveaumotunique et un peu plus long\n');
    assert.equal((await json('/api/runs?q=ancienmotunique')).total, 0, 'jamais sur l’ancien corps');
    await waitUntil(async () => (await json('/api/runs?q=nouveaumotunique')).total === 1, { what: 'nouveau corps indexé' });
  });
});

describe('actions du registre (02-04, AC-1 et AC-3)', () => {
  const WHITELIST = ['agent', 'description', 'details', 'id', 'label', 'modelDefault', 'outputs', 'params', 'planned', 'proposableTools', 'provider', 'runner', 'schedule', 'skill', 'stateOf', 'stateRun', 'url'];
  interface Item { id: string; stateRun: { id: string; status: string; cause: string | null; createdAt: string; queued: boolean; lastFinal?: { id: string; status: string } } | null; [key: string]: unknown }
  const actions = async () => (await json('/api/actions')).items as Item[];

  /** Run de l'action lectrice, avec son instantané déclarant `stateOf` vers l'action cloud-trigger. */
  async function addReaderRun(id: string, patch: Record<string, unknown>): Promise<void> {
    const base = runMeta(id) as { action: Record<string, unknown> };
    mkdirSync(path.join(fixture.runs, id));
    writeFileSync(runFile(id, 'meta.json'), JSON.stringify(runMeta(id, {
      actionId: 'lecteur', provider: 'Fixture', runner: 'claude',
      action: { ...base.action, id: 'lecteur', label: 'Lecteur de la page', runner: 'claude', stateOf: 'page-suivie' },
      ...patch,
    }), null, 2));
    await waitUntil(async () => (await send(`/api/runs/${id}`)).status === 200, { what: `run ${id} indexé` });
  }

  it('liste exactement les clés de la liste blanche, sans chemin ni consigne', async () => {
    const reply = await send('/api/actions');
    assert.equal(reply.status, 200);
    assert.equal(reply.headers['cache-control'], 'no-store');
    assert.doesNotMatch(reply.body, /[A-Za-z]:\\/);
    for (const key of ['cwd', 'prompt', 'promptFile', 'skillFile', 'skillArgs', 'addDirs', 'command', 'args', 'triggerId', 'allowedTools', 'model', 'source']) {
      assert.ok(!reply.body.includes(`"${key}"`), key);
    }
    const items = JSON.parse(reply.body).items as Item[];
    assert.deepEqual(items.map((item) => item.id), ['essai', 'page-suivie', 'lecteur']);
    for (const item of items) assert.deepEqual(Object.keys(item).sort(), WHITELIST, item.id);
    const cloud = items.find((item) => item.id === 'page-suivie')!;
    assert.deepEqual([cloud.runner, cloud.url, cloud.schedule], ['cloud-trigger', 'https://exemple.invalid/page', 'lun 8h']);
    const reader = items.find((item) => item.id === 'lecteur')!;
    assert.equal(reader.stateOf, 'page-suivie');
    assert.deepEqual(reader.params, [{ name: 'objet', type: 'string', required: false, default: 'x' }]);
    assert.equal(reader.stateRun, null, 'seul un cloud-trigger porte un stateRun');
  });

  it('stateRun : null sans run, puis dernier run de la lecture, puis lastFinal quand il est EN_COURS', async () => {
    assert.equal((await actions()).find((item) => item.id === 'page-suivie')!.stateRun, null);

    const first = '20261015-070000-lecteur-aaaa';
    await addReaderRun(first, { status: 'PARTIEL', cause: 'brief : en cours', createdAt: '2026-10-15T07:00:00.000Z', startedAt: '2026-10-15T07:00:00.000Z', endedAt: '2026-10-15T07:00:09.000Z', durationMs: 9000 });
    const done = (await actions()).find((item) => item.id === 'page-suivie')!.stateRun;
    assert.deepEqual(done, { id: first, status: 'PARTIEL', cause: 'brief : en cours', createdAt: '2026-10-15T07:00:00.000Z', queued: false });

    const second = '20261015-073000-lecteur-bbbb';
    // EN_COURS daté de maintenant : un run commencé avant le démarrage du PC serait orphelin (ADR-0010).
    const now = new Date().toISOString();
    await addReaderRun(second, { status: 'EN_COURS', createdAt: now, startedAt: now });
    const running = (await actions()).find((item) => item.id === 'page-suivie')!.stateRun!;
    assert.equal(running.id, second);
    assert.equal(running.status, 'EN_COURS');
    assert.equal(running.lastFinal?.id, first);
    assert.equal(running.lastFinal?.status, 'PARTIEL');
    assert.equal(running.queued, false);

    // Lecture qui attend sa place (worker vivant, runner pas démarré) : la carte affiche « En file ».
    const third = '20261015-080000-lecteur-cccc';
    await addReaderRun(third, { status: 'EN_COURS', createdAt: new Date().toISOString(), startedAt: null });
    const queued = (await actions()).find((item) => item.id === 'page-suivie')!.stateRun!;
    assert.equal(queued.id, third);
    assert.equal(queued.queued, true);
    // Lectures closes : elles ne restent pas EN_COURS dans la fixture partagée.
    for (const id of [second, third]) {
      writeFileSync(runFile(id, 'meta.json'), JSON.stringify(runMeta(id, { actionId: 'lecteur', status: 'OK', endedAt: new Date().toISOString() }), null, 2));
    }
  });
});

// --- 03-02 : Stop depuis le dashboard (ADR-0011) et file dans la vue. En fin de fichier : ils ajoutent des runs. ---

describe('Stop — POST /api/runs/:id/stop (AC-5, serveur)', () => {
  const stopPath = (id: string) => `/api/runs/${encodeURIComponent(id)}/stop`;
  const stopRun = (id: string, headers: Record<string, string> = WRITE, on?: ServerHandle) => send(stopPath(id), { method: 'POST', headers, on });
  const body = (reply: Reply) => JSON.parse(reply.body);

  /** Run EN_COURS tenu par ce process (pid vivant, aucun worker) : il reste non final pendant le test. */
  async function addRunning(id: string, patch: Record<string, unknown> = {}): Promise<void> {
    mkdirSync(path.join(fixture.runs, id));
    writeFileSync(runFile(id, 'meta.json'), JSON.stringify(runMeta(id, patch), null, 2));
    await waitUntil(async () => (await send(`/api/runs/${id}`)).status === 200, { what: `run ${id} indexé` });
  }
  const closeRun = (id: string) => writeFileSync(runFile(id, 'meta.json'), JSON.stringify(runMeta(id, { status: 'OK', endedAt: new Date().toISOString() }), null, 2));

  it('202 requested puis already (fichier inchangé), stopRequestedAt visible aussitôt ; meta.json jamais écrit ; garde', async () => {
    const id = '20261016-090000-arret-2001';
    await addRunning(id);
    const meta = runFile(id, 'meta.json');
    const metaBefore = sha(meta);

    // Garde : en-tête absent, Origin étranger, Host forgé → 403, aucun fichier.
    assert.equal((await stopRun(id, {})).status, 403);
    assert.equal((await stopRun(id, { ...WRITE, origin: 'http://evil.example' })).status, 403);
    assert.equal((await stopRun(id, { ...WRITE, host: 'evil.example' })).status, 403);
    assert.equal(existsSync(runFile(id, 'stop.request')), false);

    const first = await stopRun(id);
    assert.equal(first.status, 202, first.body);
    assert.deepEqual(body(first), { id, status: 'requested' });
    const request = JSON.parse(readFileSync(runFile(id, 'stop.request'), 'utf8')) as { requestedAt: string; by: string };
    assert.equal(request.by, 'dashboard');
    const detail = await detailOf(id);
    assert.equal(detail.stopRequestedAt, request.requestedAt, 'sans attendre le watcher');
    assert.equal(detail.queued, false);
    assert.equal(detail.queuePosition, null);

    const file = runFile(id, 'stop.request');
    const before = { hash: sha(file), mtime: statSync(file).mtimeMs };
    const again = await stopRun(id);
    assert.equal(again.status, 202);
    assert.deepEqual(body(again), { id, status: 'already', message: 'arrêt déjà demandé' });
    assert.deepEqual({ hash: sha(file), mtime: statSync(file).mtimeMs }, before);
    assert.equal(sha(meta), metaBefore, 'le serveur n’écrit jamais meta.json');

    // Run devenu final (le worker aurait écrit ARRETE) : plus d'« arrêt demandé » affiché.
    closeRun(id);
    await waitUntil(async () => (await detailOf(id)).status === 'OK', { what: 'statut final vu' });
    assert.equal((await detailOf(id)).stopRequestedAt, null);
  });

  it('409 run final avec son statut ; worker mort → markOrphan puis 409 ECHEC ; aucune demande écrite', async () => {
    const done = '20261016-090100-arret-fini-2002';
    await addFinalRun(done);
    const final = await stopRun(done);
    assert.equal(final.status, 409);
    assert.deepEqual(body(final), { error: 'run déjà terminé', status: 'OK' });
    assert.equal(existsSync(runFile(done, 'stop.request')), false);

    const dead = '20261016-090200-arret-mort-2003';
    await addRunning(dead, { pid: 999_999 });
    const orphan = await stopRun(dead);
    assert.equal(orphan.status, 409, orphan.body);
    assert.deepEqual(body(orphan), { error: 'run déjà terminé', status: 'ECHEC' });
    assert.equal(JSON.parse(readFileSync(runFile(dead, 'meta.json'), 'utf8')).cause, 'worker disparu sans statut final');
    assert.equal(existsSync(runFile(dead, 'stop.request')), false);
  });

  it('409 run d’une autre machine : aucune demande écrite, meta.json intact', async () => {
    const id = '20261016-090300-arret-ailleurs-2004';
    await addRunning(id, { host: 'AUTRE-PC', pid: 999_999 });
    const metaBefore = sha(runFile(id, 'meta.json'));
    const reply = await stopRun(id);
    assert.equal(reply.status, 409, reply.body);
    assert.deepEqual(body(reply), { error: 'run d’une autre machine', host: 'AUTRE-PC' });
    assert.equal(existsSync(runFile(id, 'stop.request')), false);
    assert.equal(sha(runFile(id, 'meta.json')), metaBefore, 'ni markOrphan ni écriture du serveur');
  });

  it('404 : id inconnu, hors motif, entrée héritée existante ; aucun fichier créé', async (t) => {
    const listing = () => JSON.stringify(readdirSync(fixture.runs).sort());
    const before = listing();
    for (const id of ['20261016-000000-inconnu-0000', 'a..b', '.cache', NEW_LEGACY]) {
      const reply = await stopRun(id);
      assert.equal(reply.status, 404, `${id} : ${reply.body}`);
      assert.deepEqual(body(reply), { error: 'run introuvable' });
    }
    assert.equal(listing(), before);

    // Entrée héritée bien présente dans le journal : elle se lit, elle ne se stoppe pas.
    const { server, dir } = await startLegacyServer(t);
    assert.equal((await send(`/api/runs/${encodeURIComponent(NEW_LEGACY)}`, { on: server })).status, 200);
    const files = JSON.stringify(readdirSync(dir).sort());
    const legacy = await stopRun(NEW_LEGACY, WRITE, server);
    assert.equal(legacy.status, 404);
    assert.equal(JSON.stringify(readdirSync(dir).sort()), files);
  });
});

describe('file dans la vue (AC-6, serveur)', () => {
  it('queued et queuePosition par queue.ts ; la position du suivant change par `updated` quand la tête démarre', async () => {
    const head = '20261016-091000-file-tete-3001';
    const next = '20261016-091001-file-suivant-3002';
    const created = Date.now();
    for (const [id, offset] of [[head, 0], [next, 1_000]] as const) {
      mkdirSync(path.join(fixture.runs, id));
      writeFileSync(runFile(id, 'meta.json'), JSON.stringify(runMeta(id, { createdAt: new Date(created + offset).toISOString(), startedAt: null }), null, 2));
    }
    const index = new RunIndex({ watch: false });
    const updated: string[] = [];
    index.on('updated', (id) => updated.push(id));
    index.start();
    try {
      assert.equal(index.get(head)!.queuePosition, 1);
      assert.equal(index.get(next)!.queuePosition, 2);
      const view = runSummary(index.get(next)!);
      assert.equal(view.queued, true);
      assert.equal(view.queuePosition, 2);
      assert.equal(view.stopRequestedAt, null);

      // La tête obtient sa place (le worker écrit startedAt) : le suivant passe n° 1, annoncé par `updated`.
      writeFileSync(runFile(head, 'meta.json'), JSON.stringify(runMeta(head, { createdAt: new Date(created).toISOString(), startedAt: new Date().toISOString() }), null, 2));
      updated.length = 0;
      index.ingest(head);
      assert.ok(updated.includes(next), `updated : ${updated.join(', ')}`);
      assert.equal(index.get(next)!.queuePosition, 1);
      assert.equal(index.get(head)!.queuePosition, null);
      assert.equal(runSummary(index.get(head)!).queued, false);

      // stop.request apparu : rafraîchi au passage suivant, `updated` émis, demande exposée.
      writeFileSync(runFile(next, 'stop.request'), JSON.stringify({ requestedAt: '2026-10-16T09:10:05.000Z', by: 'terminal' }));
      updated.length = 0;
      index.ingest(next);
      assert.ok(updated.includes(next));
      assert.equal(runSummary(index.get(next)!).stopRequestedAt, '2026-10-16T09:10:05.000Z');
    } finally {
      index.stop();
      for (const id of [head, next]) {
        writeFileSync(runFile(id, 'meta.json'), JSON.stringify(runMeta(id, { status: 'OK', endedAt: new Date().toISOString() }), null, 2));
      }
    }
  });
});

describe('questions dans le détail (#29)', () => {
  const BLOCK = '```questions\n[{"id":"q1","question":"Quel périmètre ?","type":"unique","options":[{"id":"a","libelle":"Tout"},{"id":"b","libelle":"Rien"}]}]\n```';
  const items = () => extractQuestions(BLOCK).questions!;

  it('questions de meta.json : items, empreinte de 64 hexadécimaux, CR sans le bloc', async () => {
    const id = '20261120-100000-questions-2001';
    await addFinalRun(id, { status: 'A_REPONDRE', questions: items(), questionsError: null }, `Avant\n\n${BLOCK}\n\nAprès\n`);
    const detail = await detailOf(id);
    assert.equal(detail.questions.origin, 'meta');
    assert.equal(detail.questions.items.length, 1);
    assert.equal(detail.questions.error, null);
    assert.match(detail.questions.fingerprint, /^[0-9a-f]{64}$/);
    assert.equal(detail.questionsCount, 1);
    assert.ok(!detail.report.body.includes('```questions'));
    assert.match(detail.report.body, /Avant/);
    assert.match(detail.report.body, /Après/);
  });

  it('run sans clé questions et motif > **Q1.** dans le CR : origine report', async () => {
    const id = '20261120-100100-questions-2002';
    await addFinalRun(id, { status: 'A_REPONDRE' }, '> **Q1.** Quel format ?\n> Options : A. CSV ; B. JSON\n> Recommandation : A\n');
    const detail = await detailOf(id);
    assert.equal(detail.questions.origin, 'report');
    assert.equal(detail.questions.items.length, 1);
    assert.equal(detail.questionsCount, 0, 'le compte ne lit que meta.json');
  });

  it('meta.questions réécrit en mauvaise forme : items vides, erreur renseignée', async () => {
    const id = '20261120-100200-questions-2003';
    await addFinalRun(id, { status: 'A_REPONDRE', questions: [{ n: 7, id: 3 }] });
    const detail = await detailOf(id);
    assert.deepEqual(detail.questions.items, []);
    assert.match(detail.questions.error, /illisibles/);
    assert.equal(detail.questions.origin, 'meta');
    assert.equal(detail.questionsCount, 0);
  });

  it('questionsError du worker : items vides et cette erreur', async () => {
    const id = '20261120-100300-questions-2004';
    await addFinalRun(id, { status: 'A_REPONDRE', questions: null, questionsError: 'Le bloc questions est vide.' });
    const detail = await detailOf(id);
    assert.deepEqual(detail.questions.items, []);
    assert.equal(detail.questions.error, 'Le bloc questions est vide.');
  });

  it('aucune question (clé à null) ou aucun motif : questions null ; entrée héritée : null', async (t) => {
    const id = '20261120-100400-questions-2005';
    await addFinalRun(id, { questions: null, questionsError: null });
    assert.equal((await detailOf(id)).questions, null);
    const plain = '20261120-100500-questions-2006';
    await addFinalRun(plain);
    assert.equal((await detailOf(plain)).questions, null);
    const { server } = await startLegacyServer(t);
    const legacy = (await json('/api/runs', server)).items.find((run: { legacy: boolean }) => run.legacy);
    assert.equal((await detailOf(legacy.id, server)).questions, null);
  });
});
