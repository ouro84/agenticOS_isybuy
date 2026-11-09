// Serveur sur le registre courant (03-04, ADR-0013) : relecture à la demande, erreurs visibles, dérive, cohérence.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { LiveRegistry } from '../src/registry/live.ts';
import { loadRegistry } from '../src/registry/load.ts';
import { createApp } from '../src/server/app.ts';
import type { IndexReader, RegistryView } from '../src/server/app.ts';
import type { LaunchRequest } from '../src/server/launcher.ts';
import { MarksStore } from '../src/server/marks.ts';
import { SearchIndex } from '../src/server/search.ts';
import { startServer } from '../src/server/serve.ts';
import type { ServerHandle } from '../src/server/serve.ts';

let root: string;
let server: ServerHandle;
let registryDir: string;
const calls: LaunchRequest[] = [];
const saved = { runs: process.env.AGENTICOS_RUNS_DIR, state: process.env.AGENTICOS_STATE_DIR };
const OLD = Date.parse('2026-01-01T00:00:00Z');
let tick = 0;

/** Écrit un fichier daté dans le passé (hors règle des 2 s), chaque écriture un peu plus tard que la précédente. */
function write(file: string, content: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content, 'utf8');
  const at = new Date(OLD + ++tick * 1000);
  utimesSync(file, at, at);
}

function get(target: string): Promise<{ status: number; json: any }> {
  return send(target, 'GET');
}
function send(target: string, method: string, body?: unknown): Promise<{ status: number; json: any }> {
  return new Promise((resolve, reject) => {
    const req = request({
      host: '127.0.0.1', port: server.port, path: target, method,
      headers: { host: `127.0.0.1:${server.port}`, 'x-agenticos': '1', 'content-type': 'application/json' },
    }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => (text += chunk));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, json: text ? JSON.parse(text) : null }));
    });
    req.on('error', reject);
    req.end(body === undefined ? undefined : JSON.stringify(body));
  });
}

const ACTION = (id: string, label = id.toUpperCase()) => `  - { id: ${id}, label: ${label}, runner: claude, prompt: Bonjour }`;

before(async () => {
  root = mkdtempSync(path.join(tmpdir(), 'agenticos-registry-server-'));
  registryDir = path.join(root, 'registre');
  const site = path.join(root, 'site');
  mkdirSync(site, { recursive: true });
  writeFileSync(path.join(site, 'index.html'), '<!doctype html><title>t</title>');
  for (const dir of ['runs', 'state']) mkdirSync(path.join(root, dir));
  process.env.AGENTICOS_RUNS_DIR = path.join(root, 'runs');
  process.env.AGENTICOS_STATE_DIR = path.join(root, 'state');
  write(path.join(registryDir, 'actions.yaml'), [
    'include: [inclus.yaml, autre.yaml]',
    'drift:',
    '  - { dir: consignes, glob: "**/*.md", ignore: ["_*.md"] }',
    'actions:',
    '  - { id: decl, label: Déclarée, runner: claude, prompt_file: consignes/declaree.md }',
  ].join('\n'));
  write(path.join(registryDir, 'inclus.yaml'), ['actions:', ACTION('a')].join('\n'));
  write(path.join(registryDir, 'autre.yaml'), ['actions:', ACTION('b')].join('\n'));
  write(path.join(registryDir, 'consignes', 'declaree.md'), 'x');
  write(path.join(registryDir, 'consignes', 'libre.md'), 'x');
  write(path.join(registryDir, 'consignes', '_statut.md'), 'x');
  server = await startServer({
    port: 0, distDir: site, webDir: path.join(root, 'pas-de-web'), registryFile: path.join(registryDir, 'actions.yaml'), watch: false,
    launch: async (req) => {
      calls.push(req);
      return { ok: false, status: 503, error: 'simulé' };
    },
  });
});

after(async () => {
  await server?.close();
  process.env.AGENTICOS_RUNS_DIR = saved.runs;
  process.env.AGENTICOS_STATE_DIR = saved.state;
  if (saved.runs === undefined) delete process.env.AGENTICOS_RUNS_DIR;
  if (saved.state === undefined) delete process.env.AGENTICOS_STATE_DIR;
  rmSync(root, { recursive: true, force: true });
});

const actionIds = async () => ((await get('/api/actions')).json.items as { id: string }[]).map((item) => item.id).sort();

describe('serveur sur le registre courant (03-04)', () => {
  it('AC-1 : action ajoutée à un inclus visible sans redémarrage, et lancée', async () => {
    assert.deepEqual(await actionIds(), ['a', 'b', 'decl']);
    write(path.join(registryDir, 'inclus.yaml'), ['actions:', ACTION('a'), ACTION('nouvelle')].join('\n'));
    assert.deepEqual(await actionIds(), ['a', 'b', 'decl', 'nouvelle']);
    calls.length = 0;
    const reply = await send('/api/runs', 'POST', { actionId: 'nouvelle' });
    assert.equal(reply.status, 503, 'passé au lanceur simulé');
    assert.equal(calls[0]?.command ?? 'run', 'run');
  });

  it('AC-2 : inclus en YAML cassé → ses actions disparaissent, erreur visible (health et actions) avec since stable ; réparé → effacée', async () => {
    write(path.join(registryDir, 'autre.yaml'), 'actions: [\n');
    const actions = (await get('/api/actions')).json;
    // Liste blanche de 02-04 : aucun chemin absolu ne sort par l'API des actions, erreurs et dérive comprises.
    assert.doesNotMatch(JSON.stringify(actions), /[A-Za-z]:\\\\/);
    assert.ok(actions.registryErrors.every((entry: { file: string }) => !/^[A-Za-z]:|^\//.test(entry.file)));
    assert.ok(!actions.items.some((item: { id: string }) => item.id === 'b'));
    const issue = actions.registryErrors.find((entry: { file: string }) => entry.file.endsWith('autre.yaml'));
    assert.ok(issue, 'erreur du fichier cassé');
    assert.ok(typeof issue.line === 'number' && typeof issue.since === 'string');
    assert.equal(actions.driftIncomplete, true);
    const health = (await get('/api/health')).json;
    assert.ok(health.registryErrors.some((entry: { file: string }) => entry.file.endsWith('autre.yaml')));
    assert.ok(!health.errors.some((entry: { id: string }) => /registre/.test(entry.id)), 'pas une panne du serveur');
    // Même contenu, mtime avancé : rechargé, l'erreur reste la même, son since aussi.
    write(path.join(registryDir, 'autre.yaml'), 'actions: [\n');
    const again = (await get('/api/actions')).json.registryErrors.find((entry: { file: string }) => entry.file.endsWith('autre.yaml'));
    assert.equal(again.since, issue.since, 'since stable');
    write(path.join(registryDir, 'autre.yaml'), ['actions:', ACTION('b')].join('\n'));
    const repaired = (await get('/api/actions')).json;
    assert.deepEqual(repaired.registryErrors, []);
    assert.ok(repaired.items.some((item: { id: string }) => item.id === 'b'));
  });

  it('aucun chemin absolu dans /api/actions ni /api/health, messages compris (include, prompt_file absents, id en double)', async () => {
    const file = path.join(registryDir, 'autre.yaml');
    write(file, [
      'include: [absent.yaml]',
      'actions:',
      ACTION('b'),
      '  - { id: c, label: C, runner: claude, prompt_file: consignes/absente.md }',
      ACTION('a'),
    ].join('\n'));
    try {
      const actions = await get('/api/actions');
      const messages = actions.json.registryErrors.map((entry: { message: string }) => entry.message).join(' | ');
      assert.match(messages, /manifeste introuvable : absent\.yaml/);
      assert.match(messages, /fichier introuvable : consignes\/absente\.md/);
      assert.match(messages, /déjà déclaré en inclus\.yaml:2/);
      for (const target of ['/api/actions', '/api/health']) {
        assert.doesNotMatch(JSON.stringify((await get(target)).json), /[A-Za-z]:\\\\|[A-Za-z]:\//, target);
      }
    } finally {
      write(file, ['actions:', ACTION('b')].join('\n'));
    }
  });

  it('AC-3 : consignes non déclarées dans /api/actions, jamais lançables par leur nom', async () => {
    const actions = (await get('/api/actions')).json;
    assert.deepEqual(actions.undeclared.map((entry: { relative: string }) => entry.relative), ['libre.md']);
    assert.equal(actions.undeclared[0].state, 'non-declaree');
    assert.equal(actions.driftIncomplete, false);
    assert.equal((await send('/api/runs', 'POST', { actionId: 'libre' })).status, 404);
  });

  it('AC-2 : racine cassée → aucune action, POST 404, pas de faux « redémarrage nécessaire »', async () => {
    const file = path.join(registryDir, 'actions.yaml');
    const content = (await import('node:fs')).readFileSync(file, 'utf8');
    write(file, 'include: [\n');
    try {
      const actions = (await get('/api/actions')).json;
      assert.deepEqual(actions.items, []);
      assert.ok(actions.registryErrors.some((entry: { message: string }) => /YAML invalide/.test(entry.message)));
      assert.ok(!actions.registryErrors.some((entry: { message: string }) => /redémarrage nécessaire/.test(entry.message)));
      assert.equal((await send('/api/runs', 'POST', { actionId: 'a' })).status, 404);
    } finally {
      write(file, content);
    }
    assert.deepEqual(await actionIds(), ['a', 'b', 'decl', 'nouvelle']);
  });
});

describe('createApp et registre courant (03-04, AC-4)', () => {
  const empty: IndexReader = { epoch: 0, startedAt: '', list: () => [], get: () => undefined, report: () => null, errors: () => [] };

  it('une lecture du registre par requête, libellés hérités du registre courant ; 500 entrées héritées : un stat par fichier surveillé', async () => {
    const dir = mkdtempSync(path.join(root, 'compte-'));
    write(path.join(dir, 'actions.yaml'), ['actions:', ACTION('hygiene', 'Audit d’hygiène')].join('\n'));
    const journal = path.join(dir, '_execution.log');
    const lines: string[] = [];
    for (let i = 0; i < 500; i++) lines.push(`2026-10-${String(1 + (i % 28)).padStart(2, '0')}T10:${String(i % 60).padStart(2, '0')}:00 hygiene OK 4s`);
    writeFileSync(journal, lines.join('\n') + '\n');
    let stats = 0;
    const live = new LiveRegistry(path.join(dir, 'actions.yaml'), {
      stat: (file) => {
        stats++;
        return statSync(file, { bigint: true });
      },
    });
    live.current();
    const watched = live.current().registry.files!.length;
    stats = 0;
    let reads = 0;
    const registry = (): RegistryView => {
      reads++;
      return live.current();
    };
    const marks = new MarksStore({ index: { ...empty, setMarks: () => {} } });
    const app = createApp({
      index: empty, marks, search: new SearchIndex(), distDir: root, getPort: () => 1, registry,
      journal: { config: { provider: 'AgentPO', file: journal, format: 'agentpo-execution-log', actions: { hygiene: 'hygiene' }, statuses: { OK: 'OK' } }, dir },
    });
    const response = await app.request('/api/runs?limit=600', { headers: { host: '127.0.0.1:1' } });
    assert.equal(response.status, 200);
    const body = await response.json() as { items: { label: string }[] };
    assert.equal(body.items.length, 500);
    assert.ok(body.items.every((item) => item.label === 'Audit d’hygiène'), 'libellé du registre courant');
    assert.equal(reads, 1, 'une lecture du registre par requête');
    assert.ok(stats <= watched, `${stats} stat pour ${watched} fichier(s) surveillé(s)`);
  });

  it('EBUSY persistant au stat d’un inclus : aucune route ne répond 500', async () => {
    const dir = mkdtempSync(path.join(root, 'busy-'));
    write(path.join(dir, 'actions.yaml'), ['include: [tenu.yaml]', 'actions:', ACTION('a')].join('\n'));
    write(path.join(dir, 'tenu.yaml'), 'actions: []\n');
    const live = new LiveRegistry(path.join(dir, 'actions.yaml'), {
      stat: (file) => {
        if (file.endsWith('tenu.yaml')) throw Object.assign(new Error('EBUSY'), { code: 'EBUSY' });
        return statSync(file, { bigint: true });
      },
    });
    const marks = new MarksStore({ index: { ...empty, setMarks: () => {} } });
    const app = createApp({ index: empty, marks, search: new SearchIndex(), distDir: root, getPort: () => 1, registry: () => live.current() });
    for (const target of ['/api/actions', '/api/runs', '/api/health', '/api/inbox']) {
      const response = await app.request(target, { headers: { host: '127.0.0.1:1' } });
      assert.equal(response.status, 200, target);
    }
    const actions = await (await app.request('/api/actions', { headers: { host: '127.0.0.1:1' } })).json() as { registryErrors: { message: string }[] };
    assert.ok(actions.registryErrors.some((issue) => /EBUSY/.test(issue.message)));
  });

  it('legacy_journal modifié après le démarrage → « redémarrage nécessaire »', () => {
    const dir = mkdtempSync(path.join(root, 'journal-'));
    const manifest = (provider: string) => `legacy_journal:\n  provider: ${provider}\n  file: j.log\n  format: agentpo-execution-log\n  actions: { r: a }\n  statuses: { OK: OK }\nactions:\n${ACTION('a')}\n`;
    write(path.join(dir, 'actions.yaml'), manifest('AgentPO'));
    const live = new LiveRegistry(path.join(dir, 'actions.yaml'), { legacyBaseline: loadRegistry(path.join(dir, 'actions.yaml')).legacyJournals[0] });
    assert.deepEqual(live.current().errors, []);
    write(path.join(dir, 'actions.yaml'), manifest('Autre'));
    assert.ok(live.current().errors.some((issue) => /redémarrage nécessaire/.test(issue.message)));
  });
});
