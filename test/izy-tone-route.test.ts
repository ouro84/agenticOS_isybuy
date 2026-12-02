// GET /api/izy/ton (ADR-0048, D257) : ton de la semaine et des actions, calculé à la lecture depuis l'index en mémoire.
// Serveur réel sur un port libre ; runs et marques écrits à la main, jamais de claude. Aucune écriture.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { startServer } from '../src/server/serve.ts';
import type { ServerHandle } from '../src/server/serve.ts';
import { isToneView } from '../web/src/izy/toneApi.ts';
import { runMeta } from './fixtures/runs/setup.ts';
import { waitUntil } from './helpers/wait.ts';

const ENV_NAMES = ['AGENTICOS_RUNS_DIR', 'AGENTICOS_STATE_DIR', 'AGENTICOS_LOCK_DIR', 'CLAUDE_CONFIG_DIR'];
const savedEnv: Record<string, string | undefined> = {};

let root: string;
let runsDir: string;
let work: string;
let server: ServerHandle;
let counter = 0;

interface Reply { status: number; json: any; body: string }

function send(target: string, method = 'GET'): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port: server.port, path: target, method, headers: { host: `127.0.0.1:${server.port}` }, setHost: false }, (res) => {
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
    req.end();
  });
}

const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();

async function writeRun(action: string, status: string, hoursAgo: number, verdict?: 'tel-quel' | 'rejete'): Promise<string> {
  counter += 1;
  const id = `20261202-1${String(counter).padStart(5, '0')}-${action}-${String(counter).padStart(4, '0')}`;
  mkdirSync(path.join(runsDir, id));
  if (verdict) {
    writeFileSync(path.join(runsDir, id, 'marks.json'), JSON.stringify({
      readAt: null, qualite: { verdict, geste: verdict === 'rejete' ? 'refuser' : 'autoriser', at: ago(hoursAgo - 0.5) },
    }));
  }
  writeFileSync(path.join(runsDir, id, 'meta.json'), JSON.stringify(runMeta(id, {
    runner: 'claude', actionId: action, status, cause: status === 'OK' ? null : 'cause', createdAt: ago(hoursAgo + 1),
    startedAt: ago(hoursAgo + 1), endedAt: ago(hoursAgo), durationMs: 60_000, pid: null, host: undefined,
    action: {
      id: action, label: action, provider: 'Fixture', runner: 'claude', cwd: work, params: [], timeoutMs: 60_000,
      allowedTools: ['Read'], outputs: [], source: { file: 'test', line: 1 }, prompt: 'Analyse.',
    },
  })));
  await waitUntil(async () => ((await send(`/api/runs/${id}`)).status === 200 ? true : undefined), { what: `détail de ${id}` });
  return id;
}

before(async () => {
  for (const name of ENV_NAMES) savedEnv[name] = process.env[name];
  root = mkdtempSync(path.join(tmpdir(), 'agenticos-izy-ton-'));
  runsDir = path.join(root, 'runs');
  work = path.join(root, 'work');
  const config = path.join(root, 'config');
  const site = path.join(root, 'site');
  for (const dir of [runsDir, path.join(root, 'state'), work, site, config]) mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(site, 'index.html'), '<!doctype html><title>test</title>');
  const registryFile = path.join(root, 'actions.yaml');
  writeFileSync(registryFile, 'actions: []\n');
  Object.assign(process.env, {
    AGENTICOS_RUNS_DIR: runsDir, AGENTICOS_STATE_DIR: path.join(root, 'state'),
    AGENTICOS_LOCK_DIR: path.join(root, 'verrou'), CLAUDE_CONFIG_DIR: config,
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

describe('GET /api/izy/ton', () => {
  it('sans run : semaine neutre, aucune action', async () => {
    const reply = await send('/api/izy/ton');
    assert.equal(reply.status, 200, reply.body);
    assert.deepEqual(reply.json, { semaine: 'neutre', actions: {} });
    assert.equal(isToneView(reply.json), true);
  });

  it('ton par action qui a assez d’historique, marques qualite relues', async () => {
    for (let i = 1; i <= 3; i++) await writeRun('sure', 'OK', i, 'tel-quel');
    await writeRun('fragile', 'PANNE', 2);
    await writeRun('fragile', 'OK', 3);
    await writeRun('fragile', 'OK', 4);
    await writeRun('neuve', 'OK', 2);
    const reply = await send('/api/izy/ton');
    assert.equal(reply.status, 200, reply.body);
    assert.deepEqual(reply.json.actions, { sure: 'confiant', fragile: 'prudent' });
    assert.equal(reply.json.semaine, 'neutre');
    assert.equal(isToneView(reply.json), true);
  });

  it('?avant=<id> : la vue d’avant la fin de ce run (page du run) ; run inconnu : 404', async () => {
    for (let i = 30; i <= 32; i++) await writeRun('stable', 'OK', i, 'tel-quel');
    const panne = await writeRun('stable', 'PANNE', 20);
    assert.equal((await send('/api/izy/ton')).json.actions.stable, 'prudent');
    const reply = await send(`/api/izy/ton?avant=${panne}`);
    assert.equal(reply.status, 200, reply.body);
    assert.equal(reply.json.actions.stable, 'confiant');
    assert.equal(isToneView(reply.json), true);
    assert.equal((await send('/api/izy/ton?avant=20261202-100000-absent-0000')).status, 404);
    assert.equal((await send(`/api/izy/ton?avant=${panne}&jours=7`)).status, 400);
    assert.equal((await send('/api/izy/ton?avant=')).status, 400);
  });

  it('un paramètre est refusé ; une autre méthode n’est pas servie', async () => {
    assert.equal((await send('/api/izy/ton?jours=7')).status, 400);
    assert.notEqual((await send('/api/izy/ton', 'POST')).status, 200);
  });
});

describe('isToneView', () => {
  it('refuse une forme inattendue', () => {
    assert.equal(isToneView({ semaine: 'joyeux', actions: {} }), false);
    assert.equal(isToneView({ semaine: 'neutre', actions: { a: 'joyeux' } }), false);
    assert.equal(isToneView({ semaine: 'neutre', actions: [] }), false);
    assert.equal(isToneView(null), false);
    assert.equal(isToneView({ semaine: 'prudent', actions: { a: 'confiant' } }), true);
  });
});
