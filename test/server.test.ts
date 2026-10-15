import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { CONTENT_SECURITY_POLICY, createApp } from '../src/server/app.ts';
import type { IndexReader } from '../src/server/app.ts';
import { isDashboardStale, ServeError, startServer } from '../src/server/serve.ts';
import type { ServerHandle } from '../src/server/serve.ts';
import { copyRunsFixture, waitFor } from './fixtures/runs/setup.ts';
import type { RunsFixture } from './fixtures/runs/setup.ts';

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
const extraHandles: ServerHandle[] = [];

interface Reply {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}

/** Requête HTTP brute : chemin non normalisé, Host forgé ou absent. */
function send(target: string, options: { method?: string; headers?: Record<string, string>; noHost?: boolean; on?: ServerHandle } = {}): Promise<Reply> {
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
    req.end();
  });
}

const json = async (target: string, on?: ServerHandle) => JSON.parse((await send(target, { on })).body);

function cliEnv(extra: Record<string, string> = {}) {
  return { ...process.env, AGENTICOS_RUNS_DIR: fixture.runs, AGENTICOS_DIST_DIR: fixture.site, ...extra };
}

before(async () => {
  fixture = copyRunsFixture();
  handle = await startServer({ port: 0, distDir: fixture.site, registryFile: registry });
  host = `127.0.0.1:${handle.port}`;
});

after(async () => {
  await handle.close();
  for (const extra of extraHandles) await extra.close();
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
async function startLegacyServer(options: { extraLines?: string[]; withJournal?: boolean } = {}): Promise<{ server: ServerHandle; dir: string }> {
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
  const server = await startServer({ port: 0, distDir: fixture.site, registryFile: path.join(root, 'actions.yaml') });
  extraHandles.push(server);
  return { server, dir };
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
    // La garde passe ; aucune route POST n'existe en 02-01.
    const passed = await send('/api/runs', { method: 'POST', headers: { 'x-agenticos': '1', origin: `http://${host}` } });
    assert.equal(passed.status, 404);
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
    assert.ok(result.stderr.includes(`port ${handle.port} déjà utilisé : un serveur AgenticOS tourne peut-être déjà`), result.stderr);
    assert.ok(!/\n\s+at /.test(result.stderr), result.stderr);
  });
});

describe('serveur — agenticos serve (AC-8)', () => {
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
      await waitFor(() => /http:\/\/127\.0\.0\.1:\d+/.test(output), 5_000, 'URL affichée');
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
    const runs = await json('/api/runs') as { id: string; status: string; legacy: boolean }[];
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
    const runs = await json('/api/runs') as { startedAt: string | null; createdAt: string }[];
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
    assert.equal(m0.meta.outputs, null);
    assert.equal(m0.hasTranscript, false);
    assert.deepEqual(m0.report.frontmatter, {});
  });

  it('chaque id de la liste se résout par encodeURIComponent', async () => {
    const runs = await json('/api/runs') as { id: string }[];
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
    for (const n of ['1', '3', '999', '01a', '-1', '1000', '%2e%2e']) {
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

  it('liste les 18 entrées du journal, sans ligne ignorée, et chaque id se résout', async () => {
    const { server } = await startLegacyServer();
    const health = await json('/api/health', server);
    assert.equal(health.legacy, 18);
    assert.equal(health.skipped, 0);
    assert.ok(!health.errors.some((error: { id: string }) => error.id === 'journal'));
    const runs = await json('/api/runs', server) as Summary[];
    assert.equal(runs.filter((run) => run.legacy).length, 18);
    assert.equal(runs.length, 18 + 3, 'les 3 runs AgenticOS de la fixture restent listés');
    for (const { id } of runs) {
      const reply = await send(`/api/runs/${encodeURIComponent(id)}`, { on: server });
      assert.equal(reply.status, 200, id);
      assert.equal(JSON.parse(reply.body).id, id);
    }
  });

  it('rend le rapport lu, et reportError null', async () => {
    const { server } = await startLegacyServer();
    const id = 'legacy:2026-10-13T14:31:13|hygiene|OK';
    const detail = await json(`/api/runs/${encodeURIComponent(id)}`, server);
    assert.equal(detail.legacy, true);
    assert.equal(detail.reportError, null);
    assert.ok(detail.report.body.length > 0);
    const own = await json(`/api/runs/${OK_RUN}`, server);
    assert.equal(own.reportError, null);
  });

  it('rapport absent ou hors du dossier du journal : 200, report null et reportError explicite', async () => {
    const { server } = await startLegacyServer({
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

  it('une routine accentuée se liste et se résout', async () => {
    const { server } = await startLegacyServer({ extraLines: ['2026-10-01T08:00:00 hygiène OK 10s'] });
    const runs = await json('/api/runs', server) as Summary[];
    const accented = runs.find((run) => run.id === 'legacy:2026-10-01T08:00:00|hygiène|OK');
    assert.ok(accented, 'entrée accentuée listée');
    const reply = await send(`/api/runs/${encodeURIComponent(accented.id)}`, { on: server });
    assert.equal(reply.status, 200);
    assert.equal(JSON.parse(reply.body).label, 'hygiène');
  });

  it('un id avec caractère de contrôle ou .. reste refusé', async () => {
    const { server } = await startLegacyServer();
    for (const id of ['legacy:2026\u0001', 'legacy:..|x|OK']) {
      assert.equal((await send(`/api/runs/${encodeURIComponent(id)}`, { on: server })).status, 404, id);
    }
  });

  it('journal absent : health.errors porte journal, /api/runs répond 200', async () => {
    const { server } = await startLegacyServer({ withJournal: false });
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
    const app = createApp({ index: broken, distDir: fixture.site, getPort: () => 1 });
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
});

describe('serveur — suivi d’un run lancé à côté (AC-3)', () => {
  it('voit un run --detach lancé par un autre process jusqu’à son statut final', async () => {
    const result = spawnSync(process.execPath, [cli, 'run', 'ok', '--detach', '--registry', scriptsRegistry], {
      cwd: tmpdir(), encoding: 'utf8', env: cliEnv(),
    });
    assert.equal(result.status, 0, result.stderr);
    const id = /^Run (\S+)/m.exec(result.stdout)![1];
    await waitFor(async () => (await json('/api/runs') as { id: string }[]).some((run) => run.id === id), 3_000, 'run listé');
    await waitFor(async () => (await json(`/api/runs/${id}`)).status === 'OK', 8_000, 'statut final');
    assert.equal((await json('/api/health')).runs, 4);
  });
});
