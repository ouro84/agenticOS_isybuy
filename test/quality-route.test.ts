/// <reference lib="dom" />
// GET /api/quality (#42, ADR-0039) : rapport de qualité par action, lecture seule depuis l'index en mémoire.
// Serveur réel sur un port libre ; runs et marques écrits à la main, jamais de claude.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { startServer } from '../src/server/serve.ts';
import type { ServerHandle } from '../src/server/serve.ts';
import { isQualityReport } from '../web/src/qualityApi.ts';
import { runMeta } from './fixtures/runs/setup.ts';
import { waitUntil } from './helpers/wait.ts';

const SID = '0f8e2c1a-3333-4222-8333-44445555ffff';
const ENV_NAMES = ['AGENTICOS_RUNS_DIR', 'AGENTICOS_STATE_DIR', 'AGENTICOS_LOCK_DIR', 'CLAUDE_CONFIG_DIR'];
const savedEnv: Record<string, string | undefined> = {};

let root: string;
let runsDir: string;
let work: string;
let server: ServerHandle;
let counter = 0;

interface Reply { status: number; json: any; body: string }

function send(target: string): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port: server.port, path: target, method: 'GET', headers: { host: `127.0.0.1:${server.port}` }, setHost: false }, (res) => {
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

const quality = (query = '') => send(`/api/quality${query}`);
const iso = (ms: number) => new Date(ms).toISOString();
const ago = (seconds: number) => iso(Date.now() - seconds * 1000);
const newId = (action: string) => `20261127-3${String(++counter).padStart(5, '0')}-${action}-${String(counter).padStart(4, '0')}`;
const snapshot = (id: string, extra: Record<string, unknown> = {}) => ({
  id, label: id, provider: 'Fixture', runner: 'claude', cwd: work, params: [], timeoutMs: 60_000,
  allowedTools: ['Read'], outputs: [], source: { file: 'test', line: 1 }, prompt: 'Analyse.', ...extra,
});

/** Run final écrit à la main, marques avant le meta pour que l'index les lise ensemble. */
async function writeRun(action: string, patch: Record<string, unknown> = {}, marks?: Record<string, unknown>): Promise<string> {
  const id = newId(action);
  mkdirSync(path.join(runsDir, id));
  if (marks) writeFileSync(path.join(runsDir, id, 'marks.json'), JSON.stringify({ readAt: null, ...marks }));
  writeFileSync(path.join(runsDir, id, 'meta.json'), JSON.stringify(runMeta(id, {
    runner: 'claude', actionId: action, status: 'OK', cause: null, createdAt: ago(900), startedAt: ago(800), endedAt: ago(700), durationMs: 100_000,
    pid: null, sessionId: SID, action: snapshot(action), costUsd: 0.5, host: undefined, ...patch,
  })));
  await waitUntil(async () => ((await send(`/api/runs/${id}`)).status === 200 ? true : undefined), { what: `détail de ${id}` });
  return id;
}

const actionRow = (report: any, id: string) => report.actions.find((row: any) => row.actionId === id);

function listing(dir: string): Array<[string, number]> {
  const out: Array<[string, number]> = [];
  const walk = (current: string) => {
    for (const name of readdirSync(current)) {
      const full = path.join(current, name);
      const stat = statSync(full);
      if (stat.isDirectory()) walk(full);
      else out.push([path.relative(dir, full), stat.mtimeMs]);
    }
  };
  walk(dir);
  return out.sort((a, b) => (a[0] < b[0] ? -1 : 1));
}

before(async () => {
  for (const name of ENV_NAMES) savedEnv[name] = process.env[name];
  root = mkdtempSync(path.join(tmpdir(), 'agenticos-quality-route-'));
  runsDir = path.join(root, 'runs');
  work = path.join(root, 'work');
  const config = path.join(root, 'config');
  const site = path.join(root, 'site');
  for (const dir of [runsDir, path.join(root, 'state'), work, site, config]) mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(site, 'index.html'), '<!doctype html><title>test</title>');
  const journalFile = path.join(root, '_execution.log');
  const stamp = new Date(Date.now() - 3_600_000);
  const pad = (value: number) => String(value).padStart(2, '0');
  writeFileSync(journalFile, `${stamp.getFullYear()}-${pad(stamp.getMonth() + 1)}-${pad(stamp.getDate())}T${pad(stamp.getHours())}:${pad(stamp.getMinutes())}:${pad(stamp.getSeconds())} hygiene OK 4s\n`);
  const registryFile = path.join(root, 'actions.yaml');
  writeFileSync(registryFile, [
    'actions:',
    '  - id: agent', '    label: Agent de test', '    runner: claude', `    cwd: ${JSON.stringify(work)}`, '    prompt: "Analyse."', '    allowedTools: [Read]',
    '  - id: audit', '    label: Audit hérité', '    runner: claude', `    cwd: ${JSON.stringify(work)}`, '    prompt: "Audit."', '    allowedTools: [Read]',
    'legacy_journal:', '  provider: AgentPO', `  file: ${JSON.stringify(journalFile)}`, '  format: agentpo-execution-log',
    '  actions: { hygiene: audit }', '  statuses: { OK: OK, ECHEC: ECHEC }', '',
  ].join('\n'));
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

describe('GET /api/quality — paramètres', () => {
  it('days absent vaut 30 ; 1, 7 et 30 sont rendus tels quels ; la forme du contrat est respectée', async () => {
    const absent = await quality();
    assert.equal(absent.status, 200, absent.body);
    assert.equal(absent.json.days, 30);
    assert.equal(isQualityReport(absent.json), true);
    for (const days of [1, 7, 30]) {
      const reply = await quality(`?days=${days}`);
      assert.equal(reply.status, 200, reply.body);
      assert.equal(reply.json.days, days);
      assert.equal(isQualityReport(reply.json), true, `forme de days=${days}`);
    }
  });

  it('2, abc, vide, 07, days répété, autre paramètre : 400 { error }', async () => {
    for (const query of ['?days=2', '?days=abc', '?days=', '?days=07', '?days=7&days=30', '?days=7&x=1', '?x=1']) {
      const reply = await quality(query);
      assert.equal(reply.status, 400, query);
      assert.equal(typeof reply.json.error, 'string', query);
    }
  });
});

describe('GET /api/quality — contenu', () => {
  // Premier test du bloc : la médiane du jour ne doit contenir que cette décision.
  it('temps de décision d’une révision : depuis la fin du dernier run de la chaîne qui précède le geste', async () => {
    const origin = await writeRun('origine', { status: 'A_REPONDRE' });
    const target = await writeRun('revise', {
      endedAt: ago(600), actionId: 'revise', action: snapshot('revise', { params: [{ name: 'retours', type: 'questions', required: true }] }),
      params: { retours: 'texte' }, questionsFrom: { runId: origin, fingerprint: 'a'.repeat(64), ids: ['q1'] },
    }, { qualite: { verdict: 'tel-quel', geste: 'valider-revision', at: ago(10) } });
    await writeRun('revise', { parentRunId: target, rootRunId: target, endedAt: ago(70), action: snapshot('revise') });
    // Une suite qui finit après le geste n'est pas le point de départ.
    await writeRun('revise', { parentRunId: target, rootRunId: target, endedAt: ago(5), action: snapshot('revise') });
    const reply = await quality('?days=1');
    const median = reply.json.today.decisionMedianMs;
    assert.ok(median !== null && Math.abs(median - 60_000) < 2_000, `médiane ${median} ms attendue autour de 60 000 ms (fin de la suite à -70 s, geste à -10 s)`);
  });

  it('une décision relue : comptée sur l’action avec son libellé ; l’entrée héritée du journal est absente', async () => {
    await writeRun('agent', {}, { qualite: { verdict: 'tel-quel', geste: 'autoriser', at: ago(30) } });
    await writeRun('agent', {}, { qualite: { verdict: 'rejete', geste: 'refuser', motif: 'inexact', texte: 'faux', at: ago(20) } });
    const reply = await quality('?days=30');
    const row = actionRow(reply.json, 'agent');
    assert.equal(row.label, 'Agent de test');
    assert.equal(row.runs, 2);
    assert.equal(row.decisions, 2);
    assert.equal(row.telQuel, 1);
    assert.equal(row.rejete, 1);
    assert.deepEqual(row.motifs, { inexact: 1 });
    assert.equal(actionRow(reply.json, 'audit'), undefined, 'l’entrée héritée du journal (hygiene → audit) ne compte pas');
    assert.equal(reply.json.measuredDecisions >= 2, true);
  });

  it('un run d’un autre host est compté', async () => {
    const id = await writeRun('autrehost', { host: 'AUTRE-PC-XYZ' });
    const reply = await quality('?days=30');
    assert.equal(actionRow(reply.json, 'autrehost').runs, 1, id);
  });

  it('une marque forgée est ignorée : verdict et geste incompatibles, geste inconnu, date future', async () => {
    const forged = [
      { verdict: 'tel-quel', geste: 'refuser', at: ago(10) },
      { verdict: 'rejete', geste: 'inconnu', at: ago(10) },
      { verdict: 'tel-quel', geste: 'autoriser', at: iso(Date.now() + 3_600_000) },
      { verdict: 'tel-quel', geste: 'autoriser', at: 'pas une date' },
      'texte',
    ];
    for (const mark of forged) await writeRun('forge', {}, { qualite: mark });
    const row = actionRow((await quality('?days=30')).json, 'forge');
    assert.equal(row.runs, forged.length);
    assert.equal(row.decisions, 0);
    assert.equal(row.recent.length, 0);
  });

  it('le dernier run en attente de décision est signalé pending', async () => {
    const id = await writeRun('attente', { status: 'A_VALIDER', cause: 'à valider', proposals: [{ n: 1, tool: 'Edit', target: 'IDT-1', preview: 'x', previewTruncated: false, issue: null }], proposalsError: null, authorization: null });
    const row = actionRow((await quality('?days=30')).json, 'attente');
    assert.equal(row.lastRun.id, id);
    assert.equal(row.lastRun.pending, true);
  });

  it('aucune écriture : le dossier des runs est identique avant et après', async () => {
    const before = listing(runsDir);
    for (const query of ['', '?days=1', '?days=7', '?days=30']) assert.equal((await quality(query)).status, 200);
    assert.deepEqual(listing(runsDir), before);
  });
});
