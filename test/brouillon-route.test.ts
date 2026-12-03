// POST et DELETE /api/runs/:id/brouillon (#46, ADR-0052, D293), groupe `brouillon` de la file « À décider » et détail d'un run
// de sonde : marque `brouillon` posée par le serveur seul. Serveur réel sur un port libre ; runs écrits à la main, jamais de claude.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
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

const post = (id: string, body: unknown) => send(`/api/runs/${id}/brouillon`, { method: 'POST', headers: WRITE, body: typeof body === 'string' ? body : JSON.stringify(body) });
const del = (id: string) => send(`/api/runs/${id}/brouillon`, { method: 'DELETE', headers: { 'x-agenticos': '1' } });
const get = (target: string) => send(target);
const marksFile = (id: string) => path.join(runsDir, id, 'marks.json');
const marksOf = (id: string) => JSON.parse(readFileSync(marksFile(id), 'utf8'));
/** Marque `brouillon` écrite, ou null (fichier absent compris). */
const brouillonOf = (id: string): unknown => {
  try { return marksOf(id).brouillon ?? null; } catch { return null; }
};
const newId = (action: string) => `20261203-1${String(++counter).padStart(5, '0')}-${action}-${String(counter).padStart(4, '0')}`;

const snapshot = (actionId: string, provides?: string) => ({
  id: actionId, label: actionId, provider: 'Fixture', runner: 'claude', cwd: tmpdir(), params: [], timeoutMs: 60_000,
  allowedTools: ['Read'], outputs: [], source: { file: 'test', line: 1 }, prompt: 'Brouillon.', ...(provides && { provides }),
});

async function writeRun(actionId: string, patch: Record<string, unknown> = {}, provides?: string): Promise<string> {
  const id = newId(actionId);
  mkdirSync(path.join(runsDir, id));
  const stamp = new Date(Date.UTC(2026, 11, 3, 10, 0, counter)).toISOString();
  writeFileSync(path.join(runsDir, id, 'meta.json'), JSON.stringify(runMeta(id, {
    runner: 'claude', status: 'OK', cause: null, createdAt: stamp, startedAt: stamp, endedAt: stamp, durationMs: 1_000,
    pid: null, action: snapshot(actionId, provides), ...patch,
  })));
  await waitUntil(async () => ((await send(`/api/runs/${id}`)).status === 200 ? true : undefined), { what: `détail de ${id}` });
  return id;
}

const queue = async () => (await get('/api/decide')).json as { items: any[]; total: number; byKind: Record<string, number> };
const find = (list: { items: any[] }, id: string) => list.items.find((item) => item.run.id === id);
const until = <T>(read: () => Promise<T>, ok: (value: T) => boolean, what: string): Promise<T> =>
  waitUntil(async () => { const value = await read(); return ok(value) ? value : undefined; }, { what });

before(async () => {
  for (const name of ENV_NAMES) savedEnv[name] = process.env[name];
  root = mkdtempSync(path.join(tmpdir(), 'agenticos-brouillon-route-'));
  runsDir = path.join(root, 'runs');
  const site = path.join(root, 'site');
  for (const dir of [runsDir, path.join(root, 'state'), site, path.join(root, 'config')]) mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(site, 'index.html'), '<!doctype html><title>test</title>');
  const registryFile = path.join(root, 'actions.yaml');
  writeFileSync(registryFile, [
    'actions:', '  - id: reponse', '    label: Réponse', '    runner: claude', `    cwd: ${JSON.stringify(root)}`,
    '    prompt: "Brouillon."', '    fournit: brouillon', '    allowedTools: [Read]',
    '  - id: rituel', '    label: Rituel', '    runner: claude', `    cwd: ${JSON.stringify(root)}`,
    '    prompt: "Rituel {{date}}."', '    fournit: brouillon', '    allowedTools: [Read]', '    echeance: date',
    '    params:', '      - { name: date, type: string }', '',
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

describe('POST /api/runs/:id/brouillon', () => {
  it('200 { id, brouillon } : marque { outcome, at } écrite, meta.json intact', async () => {
    const id = await writeRun('reponse', {}, 'brouillon');
    const meta = readFileSync(path.join(runsDir, id, 'meta.json'), 'utf8');
    const reply = await post(id, { outcome: 'relu' });
    assert.equal(reply.status, 200);
    assert.equal(reply.json.id, id);
    assert.equal(reply.json.brouillon.outcome, 'relu');
    assert.match(reply.json.brouillon.at, /^\d{4}-\d\d-\d\dT/);
    assert.deepEqual(marksOf(id).brouillon, reply.json.brouillon);
    assert.equal(readFileSync(path.join(runsDir, id, 'meta.json'), 'utf8'), meta);
  });

  it('PARTIEL accepté ; « Classer » remplace « Relu » et l’inverse', async () => {
    const id = await writeRun('reponse', { status: 'PARTIEL' }, 'brouillon');
    assert.equal((await post(id, { outcome: 'relu' })).status, 200);
    assert.equal((await post(id, { outcome: 'classe' })).status, 200);
    assert.equal((brouillonOf(id) as { outcome: string }).outcome, 'classe');
    assert.equal((await post(id, { outcome: 'relu' })).status, 200);
    assert.equal((brouillonOf(id) as { outcome: string }).outcome, 'relu');
  });

  it('200 sur une suite sans provides dont la racine est un brouillon de même action', async () => {
    const first = await writeRun('reponse', {}, 'brouillon');
    const child = await writeRun('reponse', { parentRunId: first, rootRunId: first });
    assert.equal((await post(child, { outcome: 'relu' })).status, 200);
  });

  it('409 not-a-brouillon : action sans rôle, suite d’une autre action, rôle recette', async () => {
    const plain = await writeRun('autre');
    const reply = await post(plain, { outcome: 'relu' });
    assert.equal(reply.status, 409);
    assert.equal(reply.json.code, 'not-a-brouillon');
    assert.equal(typeof reply.json.reason, 'string');
    const first = await writeRun('reponse', {}, 'brouillon');
    const other = await writeRun('autre', { parentRunId: first, rootRunId: first });
    assert.equal((await post(other, { outcome: 'relu' })).json.code, 'not-a-brouillon');
    const recette = await writeRun('recette', {}, 'recette');
    assert.equal((await post(recette, { outcome: 'relu' })).json.code, 'not-a-brouillon');
    assert.equal(brouillonOf(plain), null);
    assert.equal(brouillonOf(recette), null);
  });

  it('409 not-final sur EN_COURS et ECHEC, rien écrit', async () => {
    for (const status of ['EN_COURS', 'ECHEC']) {
      const id = await writeRun('reponse', { status, ...(status === 'EN_COURS' && { pid: process.pid, endedAt: null }) }, 'brouillon');
      const reply = await post(id, { outcome: 'relu' });
      assert.equal(reply.status, 409, status);
      assert.equal(reply.json.code, 'not-final', status);
      assert.equal(brouillonOf(id), null, status);
    }
  });

  it('400 sur un outcome inconnu, un champ en plus, un corps qui n’est pas un objet', async () => {
    const id = await writeRun('reponse', {}, 'brouillon');
    assert.equal((await post(id, { outcome: 'x' })).status, 400);
    assert.equal((await post(id, { outcome: 'done' })).status, 400);
    assert.equal((await post(id, { outcome: 'relu', extra: 1 })).status, 400);
    assert.equal((await post(id, '[]')).status, 400);
    assert.equal((await post(id, '{ pas du json')).status, 400);
    assert.equal(brouillonOf(id), null);
  });

  it('415 hors application/json, 413 au-delà de 1 Ko, 403 sans X-AgenticOS', async () => {
    const id = await writeRun('reponse', {}, 'brouillon');
    const text = { method: 'POST', headers: { 'x-agenticos': '1', 'content-type': 'text/plain' }, body: '{"outcome":"relu"}' };
    assert.equal((await send(`/api/runs/${id}/brouillon`, text)).status, 415);
    assert.equal((await post(id, { outcome: 'relu', pad: 'x'.repeat(2000) })).status, 413);
    assert.equal((await send(`/api/runs/${id}/brouillon`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"outcome":"relu"}' })).status, 403);
    assert.equal((await send(`/api/runs/${id}/brouillon`, { method: 'DELETE' })).status, 403);
    assert.equal(brouillonOf(id), null);
  });

  it('404 : id hérité, hors forme, absent', async () => {
    assert.equal((await post('legacy:abc', { outcome: 'relu' })).status, 404);
    assert.equal((await post('pas-un-id', { outcome: 'relu' })).status, 404);
    assert.equal((await post('20261203-999999-reponse-0000', { outcome: 'relu' })).status, 404);
    assert.equal((await del('legacy:abc')).status, 404);
    assert.equal((await del('20261203-999999-reponse-0000')).status, 404);
  });
});

describe('DELETE /api/runs/:id/brouillon', () => {
  it('retire la marque (200 { id, brouillon: null }), idempotent, autres champs gardés', async () => {
    const id = await writeRun('reponse', {}, 'brouillon');
    await post(id, { outcome: 'classe' });
    const reply = await del(id);
    assert.equal(reply.status, 200);
    assert.deepEqual(reply.json, { id, brouillon: null });
    assert.equal('brouillon' in marksOf(id), false);
    assert.equal(marksOf(id).readAt, null);
    assert.equal((await del(id)).status, 200);
  });

  it('409 not-a-brouillon sur un run sans le rôle', async () => {
    const reply = await del(await writeRun('autre'));
    assert.equal(reply.status, 409);
    assert.equal(reply.json.code, 'not-a-brouillon');
  });
});

describe('GET /api/decide : groupe brouillon', () => {
  it('un brouillon OK ou PARTIEL sans marque entre dans le groupe, après la recette ; marqué, il en sort ; « Lancé par » porté par le résumé', async () => {
    const recette = await writeRun('recette', { createdAt: new Date(Date.UTC(2026, 11, 3, 12, 0, 0)).toISOString() }, 'recette');
    const draft = await writeRun('reponse', {
      declencheur: { source: 'sonde-jira', cle: 'question-po:IDT-7:c1', at: new Date(Date.UTC(2026, 11, 3, 8, 0, 0)).toISOString(), rang: 1 },
    }, 'brouillon');
    const partial = await writeRun('reponse', { status: 'PARTIEL' }, 'brouillon');
    const failed = await writeRun('reponse', { status: 'ECHEC' }, 'brouillon');
    const running = await writeRun('reponse', { status: 'EN_COURS', pid: process.pid, endedAt: null }, 'brouillon');
    const plain = await writeRun('autre');
    const marked = await writeRun('reponse', {}, 'brouillon');
    await post(marked, { outcome: 'relu' });
    const withChild = await writeRun('reponse', {}, 'brouillon');
    await writeRun('reponse', { parentRunId: withChild, rootRunId: withChild, status: 'ECHEC' });

    const list = await until(queue, (value) => [recette, draft, partial].every((id) => find(value, id) !== undefined), 'brouillons dans la file');
    assert.equal(find(list, draft).kind, 'brouillon');
    assert.equal(find(list, partial).kind, 'brouillon');
    assert.equal(find(list, recette).kind, 'recette');
    for (const absent of [failed, running, plain, marked, withChild]) assert.equal(find(list, absent), undefined, absent);
    const kinds = list.items.map((item) => item.kind);
    assert.ok(kinds.lastIndexOf('recette') < kinds.indexOf('brouillon'), 'la recette passe avant les brouillons');
    assert.equal(list.byKind.brouillon, kinds.filter((kind) => kind === 'brouillon').length);
    assert.equal(find(list, draft).run.automatic, 'declencheur');
    assert.equal(find(list, draft).run.automaticSource, 'sonde-jira');
    assert.equal(find(list, partial).run.automatic, null);
    assert.equal(JSON.stringify(list).includes('question-po:IDT-7'), false, 'la clé d’événement ne sort pas de la file');

    // « Classer » sort aussi le brouillon de la file ; annuler le remet.
    await post(draft, { outcome: 'classe' });
    await until(queue, (value) => find(value, draft) === undefined, 'brouillon classé sorti');
    await del(draft);
    await until(queue, (value) => find(value, draft) !== undefined, 'brouillon revenu');
  });

  it('un brouillon dont la marque est de forme invalide reste dans la file', async () => {
    const id = await writeRun('reponse', {}, 'brouillon');
    writeFileSync(marksFile(id), JSON.stringify({ readAt: null, brouillon: { outcome: 'relu' } }));
    await until(queue, (value) => find(value, id) !== undefined, 'brouillon à marque invalide');
  });

  it('une suite sans provides dont la racine est un brouillon de même action entre dans la file à la place de sa racine', async () => {
    const first = await writeRun('reponse', {}, 'brouillon');
    const child = await writeRun('reponse', { parentRunId: first, rootRunId: first });
    const list = await until(queue, (value) => find(value, child) !== undefined, 'suite dans la file');
    assert.equal(find(list, child).kind, 'brouillon');
    assert.equal(find(list, first), undefined);
  });
});

describe('GET /api/runs/:id : declenchements', () => {
  it('exposés tels que relus ; null sans le champ ; null si mal formé', async () => {
    const entry = { evenement: 'question-po', ref: 'IDT-7:c1', cle: 'question-po:IDT-7:c1', issue: 'lance', runId: '20261203-100000-reponse-aaaa' };
    const skipped = { evenement: 'x', ref: 'r', cle: null, issue: 'invalide', raison: 'type absent de la table' };
    const probe = await writeRun('sonde-jira', { declenchements: [entry, skipped] });
    const plain = await writeRun('autre');
    const bad = await writeRun('sonde-jira', { declenchements: [{ ...entry, issue: 'autre' }] });
    assert.deepEqual((await get(`/api/runs/${probe}`)).json.declenchements, [entry, skipped]);
    assert.equal((await get(`/api/runs/${plain}`)).json.declenchements, null);
    assert.equal((await get(`/api/runs/${bad}`)).json.declenchements, null);
  });
});

describe('échéance d\'un item (#47, D323)', () => {
  it('lue du paramètre que l\'action déclare ; null sans clé, sans date réelle ou hors registre', async () => {
    const avec = await writeRun('rituel', { params: { date: '2099-12-08' } }, 'brouillon');
    const fausse = await writeRun('rituel', { params: { date: '2026-02-30' } }, 'brouillon');
    const sansClef = await writeRun('reponse', { params: { date: '2099-12-08' } }, 'brouillon');
    const horsRegistre = await writeRun('disparue', { params: { date: '2099-12-08' } }, 'brouillon');
    const list = await until(queue, (value) => [avec, fausse, sansClef, horsRegistre].every((id) => find(value, id)), 'les quatre brouillons');
    assert.equal(find(list, avec).echeance, '2099-12-08');
    assert.equal(find(list, fausse).echeance, null);
    assert.equal(find(list, sansClef).echeance, null);
    assert.equal(find(list, horsRegistre).echeance, null);
    const rank = (id: string) => list.items.findIndex((item) => item.run.id === id);
    assert.ok(rank(avec) < rank(fausse), 'l\'échéance à venir passe avant le sans-échéance');
  });
});
