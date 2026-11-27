// POST et DELETE /api/runs/:id/recette (#41, ADR-0038, D191, D216, D217) : marque `recette` posée par le serveur.
// Serveur réel sur un port libre ; runs écrits à la main (meta.json), jamais de claude.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../src/server/app.ts';
import type { IndexReader } from '../src/server/app.ts';
import { RunIndex } from '../src/server/index.ts';
import { MarksStore } from '../src/server/marks.ts';
import { SearchIndex } from '../src/server/search.ts';
import { startServer } from '../src/server/serve.ts';
import type { ServerHandle } from '../src/server/serve.ts';
import { runMeta } from './fixtures/runs/setup.ts';
import { waitUntil } from './helpers/wait.ts';

const ENV_NAMES = ['AGENTICOS_RUNS_DIR', 'AGENTICOS_STATE_DIR', 'AGENTICOS_LOCK_DIR', 'CLAUDE_CONFIG_DIR'];
const savedEnv: Record<string, string | undefined> = {};
const WRITE = { 'x-agenticos': '1', 'content-type': 'application/json' };

let root: string;
let runsDir: string;
let server: ServerHandle;
let counter = 0;

interface Reply { status: number; json: any; body: string }

function send(target: string, options: { method?: string; headers?: Record<string, string>; body?: string } = {}): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const req = request({
      host: '127.0.0.1', port: server.port, path: target, method: options.method ?? 'GET',
      headers: { host: `127.0.0.1:${server.port}`, ...options.headers }, setHost: false,
    }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => (body += chunk));
      res.on('end', () => {
        let json: unknown = null;
        try { json = JSON.parse(body); } catch { /* texte */ }
        resolve({ status: res.statusCode ?? 0, json, body });
      });
    });
    req.on('error', reject);
    req.end(options.body);
  });
}

const post = (id: string, body: unknown) => send(`/api/runs/${id}/recette`, { method: 'POST', headers: WRITE, body: typeof body === 'string' ? body : JSON.stringify(body) });
const del = (id: string) => send(`/api/runs/${id}/recette`, { method: 'DELETE', headers: { 'x-agenticos': '1' } });
const marksFile = (id: string) => path.join(runsDir, id, 'marks.json');
const marksOf = (id: string) => JSON.parse(readFileSync(marksFile(id), 'utf8'));
/** Marque `recette` écrite, ou null (fichier absent compris). */
const recetteOf = (id: string): unknown => {
  try { return marksOf(id).recette ?? null; } catch { return null; }
};
const newId = (action: string) => `20261127-1${String(++counter).padStart(5, '0')}-${action}-${String(counter).padStart(4, '0')}`;

const snapshot = (actionId: string, provides?: string) => ({
  id: actionId, label: actionId, provider: 'Fixture', runner: 'claude', cwd: tmpdir(), params: [], timeoutMs: 60_000,
  allowedTools: ['Read'], outputs: [], source: { file: 'test', line: 1 }, prompt: 'Recette.', ...(provides && { provides }),
});

async function writeRun(actionId: string, patch: Record<string, unknown> = {}, provides?: string): Promise<string> {
  const id = newId(actionId);
  mkdirSync(path.join(runsDir, id));
  const stamp = new Date(Date.UTC(2026, 10, 27, 10, 0, counter)).toISOString();
  writeFileSync(path.join(runsDir, id, 'meta.json'), JSON.stringify(runMeta(id, {
    runner: 'claude', status: 'OK', cause: null, createdAt: stamp, startedAt: stamp, endedAt: stamp, durationMs: 1_000,
    pid: null, action: snapshot(actionId, provides), ...patch,
  })));
  await waitUntil(async () => ((await send(`/api/runs/${id}`)).status === 200 ? true : undefined), { what: `détail de ${id}` });
  return id;
}

before(async () => {
  for (const name of ENV_NAMES) savedEnv[name] = process.env[name];
  root = mkdtempSync(path.join(tmpdir(), 'agenticos-recette-route-'));
  runsDir = path.join(root, 'runs');
  const site = path.join(root, 'site');
  for (const dir of [runsDir, path.join(root, 'state'), site, path.join(root, 'config')]) mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(site, 'index.html'), '<!doctype html><title>test</title>');
  const registryFile = path.join(root, 'actions.yaml');
  writeFileSync(registryFile, [
    'actions:', '  - id: recette', '    label: Recette', '    runner: claude', `    cwd: ${JSON.stringify(root)}`,
    '    prompt: "Recette."', '    allowedTools: [Read]', '',
  ].join('\n'));
  Object.assign(process.env, {
    AGENTICOS_RUNS_DIR: runsDir, AGENTICOS_STATE_DIR: path.join(root, 'state'),
    AGENTICOS_LOCK_DIR: path.join(root, 'verrou'), CLAUDE_CONFIG_DIR: path.join(root, 'config'),
  });
  server = await startServer({
    port: 0, distDir: site, webDir: path.join(root, 'pas-de-web'), registryFile,
    launch: async () => ({ ok: false, status: 503, error: 'non simulé' }),
  });
});

after(async () => {
  await server?.close();
  for (const name of ENV_NAMES) {
    if (savedEnv[name] === undefined) delete process.env[name];
    else process.env[name] = savedEnv[name];
  }
  try { rmSync(root, { recursive: true, force: true }); } catch { /* Windows */ }
});

describe('POST /api/runs/:id/recette', () => {
  it('200 { id, recette } : marque doneAt écrite, meta.json intact', async () => {
    const id = await writeRun('recette', {}, 'recette');
    const meta = readFileSync(path.join(runsDir, id, 'meta.json'), 'utf8');
    const reply = await post(id, { outcome: 'done' });
    assert.equal(reply.status, 200);
    assert.equal(reply.json.id, id);
    assert.match(reply.json.recette.doneAt, /^\d{4}-\d\d-\d\dT/);
    assert.deepEqual(marksOf(id).recette, reply.json.recette);
    assert.equal(readFileSync(path.join(runsDir, id, 'meta.json'), 'utf8'), meta);
  });

  it('PARTIEL accepté ; « Classer » remplace « Recette faite » et l’inverse', async () => {
    const id = await writeRun('recette', { status: 'PARTIEL' }, 'recette');
    assert.equal((await post(id, { outcome: 'done' })).status, 200);
    assert.equal((await post(id, { outcome: 'classed' })).status, 200);
    assert.deepEqual(Object.keys(marksOf(id).recette as object), ['classedAt']);
    assert.equal((await post(id, { outcome: 'done' })).status, 200);
    assert.deepEqual(Object.keys(marksOf(id).recette as object), ['doneAt']);
  });

  it('200 sur une suite sans provides dont la racine est une recette de même action (D217)', async () => {
    const first = await writeRun('recette', {}, 'recette');
    const child = await writeRun('recette', { parentRunId: first, rootRunId: first });
    assert.equal((await post(child, { outcome: 'done' })).status, 200);
    assert.ok((marksOf(child).recette as { doneAt: string }).doneAt);
  });

  it('409 not-a-recette : action sans rôle, suite d’une autre action, suite dont la racine n’est pas une recette', async () => {
    const plain = await writeRun('autre');
    const reply = await post(plain, { outcome: 'done' });
    assert.equal(reply.status, 409);
    assert.equal(reply.json.code, 'not-a-recette');
    assert.equal(typeof reply.json.error, 'string');
    assert.equal(typeof reply.json.reason, 'string');
    const first = await writeRun('recette', {}, 'recette');
    const other = await writeRun('autre', { parentRunId: first, rootRunId: first });
    assert.equal((await post(other, { outcome: 'done' })).json.code, 'not-a-recette');
    const childOfPlain = await writeRun('autre', { parentRunId: plain, rootRunId: plain });
    assert.equal((await post(childOfPlain, { outcome: 'done' })).json.code, 'not-a-recette');
    assert.equal(recetteOf(plain), null);
    assert.equal(recetteOf(other), null);
  });

  it('409 not-final sur EN_COURS et ECHEC, rien écrit', async () => {
    for (const status of ['EN_COURS', 'ECHEC']) {
      const id = await writeRun('recette', { status, ...(status === 'EN_COURS' && { pid: process.pid, endedAt: null }) }, 'recette');
      const reply = await post(id, { outcome: 'done' });
      assert.equal(reply.status, 409, status);
      assert.equal(reply.json.code, 'not-final', status);
      assert.equal(recetteOf(id), null, status);
    }
  });

  it('400 sur un outcome inconnu, un champ en plus, un corps qui n’est pas un objet', async () => {
    const id = await writeRun('recette', {}, 'recette');
    assert.equal((await post(id, { outcome: 'x' })).status, 400);
    assert.equal((await post(id, { outcome: 'refused' })).status, 400);
    assert.equal((await post(id, { outcome: 'done', extra: 1 })).status, 400);
    assert.equal((await post(id, '[]')).status, 400);
    assert.equal((await post(id, '{ pas du json')).status, 400);
    assert.equal(recetteOf(id), null);
  });

  it('415 hors application/json, 413 au-delà de 1 Ko, 403 sans X-AgenticOS', async () => {
    const id = await writeRun('recette', {}, 'recette');
    const text = { method: 'POST', headers: { 'x-agenticos': '1', 'content-type': 'text/plain' }, body: '{"outcome":"done"}' };
    assert.equal((await send(`/api/runs/${id}/recette`, text)).status, 415);
    assert.equal((await post(id, { outcome: 'done', pad: 'x'.repeat(2000) })).status, 413);
    assert.equal((await send(`/api/runs/${id}/recette`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"outcome":"done"}' })).status, 403);
    assert.equal((await send(`/api/runs/${id}/recette`, { method: 'DELETE' })).status, 403);
    assert.equal(recetteOf(id), null);
  });

  it('404 : id hérité, hors forme, absent', async () => {
    assert.equal((await post('legacy:abc', { outcome: 'done' })).status, 404);
    assert.equal((await post('pas-un-id', { outcome: 'done' })).status, 404);
    assert.equal((await post('20261127-999999-recette-0000', { outcome: 'done' })).status, 404);
    assert.equal((await del('legacy:abc')).status, 404);
    assert.equal((await del('20261127-999999-recette-0000')).status, 404);
  });
});

describe('DELETE /api/runs/:id/recette', () => {
  it('retire la marque (200 { id, recette: null }), idempotent, autres champs gardés', async () => {
    const id = await writeRun('recette', {}, 'recette');
    await post(id, { outcome: 'classed' });
    const reply = await del(id);
    assert.equal(reply.status, 200);
    assert.deepEqual(reply.json, { id, recette: null });
    assert.equal('recette' in marksOf(id), false);
    assert.equal(marksOf(id).readAt, null);
    assert.equal((await del(id)).status, 200);
  });

  it('409 not-a-recette sur un run sans le rôle', async () => {
    const id = await writeRun('autre');
    const reply = await del(id);
    assert.equal(reply.status, 409);
    assert.equal(reply.json.code, 'not-a-recette');
  });
});

describe('GET /api/inbox', () => {
  it('identique avant et après la marque (la boîte CR ne lit pas la marque recette)', async () => {
    const id = await writeRun('recette', {}, 'recette');
    const before = (await send('/api/inbox')).body;
    await post(id, { outcome: 'done' });
    assert.equal((await send('/api/inbox')).body, before);
    await del(id);
    assert.equal((await send('/api/inbox')).body, before);
  });
});

describe('index sans rootOf (#41, revue finale)', () => {
  it('un run qui porte provides: recette se marque quand même (plus de 409 not-a-recette)', async () => {
    const id = await writeRun('recette', {}, 'recette');
    const real = new RunIndex({ watch: false });
    real.start();
    try {
      // Même index, sans `rootOf` : la garde ne doit refuser que ce qui n'est pas une recette.
      const index = new Proxy(real, { get: (target, key) => (key === 'rootOf' ? undefined : (target as any)[key]?.bind?.(target) ?? (target as any)[key]) }) as unknown as IndexReader;
      const app = createApp({ index, marks: new MarksStore({ index: real, dir: path.join(root, 'state') }), search: new SearchIndex(), distDir: root, getPort: () => 1 });
      const reply = await app.request(`/api/runs/${id}/recette`, { method: 'POST', headers: { host: '127.0.0.1:1', 'x-agenticos': '1', 'content-type': 'application/json' }, body: '{"outcome":"done"}' });
      assert.equal(reply.status, 200);
    } finally {
      real.stop();
    }
  });
});
