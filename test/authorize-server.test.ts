// Autoriser et décider côté serveur (M3 lot E, ADR-0015) : POST /api/runs/:id/authorize, POST et DELETE
// /api/runs/:id/decision, propositions, décision et autorisabilité dans le détail, boîte CR, UTF-8 strict.
// Serveur réel sur un port libre ; le lanceur est simulé (jamais de CLI ni de claude) ; les runs sont des meta.json écrits à la main.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import type { LegacyEntry } from '../src/providers/agentpo-journal.ts';
import { proposalsFingerprint, readProposals } from '../src/runs/proposals.ts';
import type { LaunchRequest, LaunchResult, Launcher } from '../src/server/launcher.ts';
import { startServer } from '../src/server/serve.ts';
import type { ServerHandle } from '../src/server/serve.ts';
import { legacySummary, runSummary } from '../src/server/view.ts';
import { runMeta } from './fixtures/runs/setup.ts';
import { waitUntil } from './helpers/wait.ts';

const SID = '0f8e2c1a-3333-4222-8333-44445555bbbb';
const T1 = 'mcp__claude_ai_Atlassian_MCP__editJiraIssue';
const T2 = 'mcp__claude_ai_Atlassian_MCP__addOrEditJiraIssueComment';
const T3 = 'mcp__claude_ai_Atlassian_MCP__transitionJiraIssue';
const T4 = 'mcp__claude_ai_Atlassian_MCP__deleteJiraIssue';

const ENV_NAMES = ['AGENTICOS_RUNS_DIR', 'AGENTICOS_STATE_DIR', 'AGENTICOS_LOCK_DIR', 'CLAUDE_CONFIG_DIR'];
const savedEnv: Record<string, string | undefined> = {};

let root: string;
let runsDir: string;
let work: string;
let registryFile: string;
let server: ServerHandle;
let launcher: Launcher = async () => ({ ok: false, status: 503, error: 'lanceur non simulé' });
const calls: LaunchRequest[] = [];
let counter = 0;

interface Reply {
  status: number;
  json: any;
  body: string;
}

function send(target: string, options: { method?: string; headers?: Record<string, string>; body?: string | Buffer } = {}): Promise<Reply> {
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
        try {
          json = JSON.parse(body);
        } catch {
          // Texte (garde).
        }
        resolve({ status: res.statusCode ?? 0, json, body });
      });
    });
    req.on('error', reject);
    req.end(options.body);
  });
}

const WRITE = { 'x-agenticos': '1', 'content-type': 'application/json' };
const post = (target: string, body?: unknown, headers: Record<string, string> = WRITE) =>
  send(target, { method: 'POST', headers, body: body === undefined ? undefined : typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body) });
const del = (target: string, headers: Record<string, string> = { 'x-agenticos': '1' }) => send(target, { method: 'DELETE', headers });
/**
 * POST /authorize. Un corps objet avec `allow` et sans `expect` reçoit l'empreinte que l'écran aurait lue dans le détail
 * (`proposals.fingerprint`), ou une empreinte quelconque si le détail n'en sert pas : les tests du contrat `expect` lui-même
 * passent par `post`.
 */
const authorize = async (id: string, body: unknown, headers?: Record<string, string>) => {
  let sent = body;
  if (body !== null && typeof body === 'object' && !Array.isArray(body) && !Buffer.isBuffer(body) && 'allow' in body && !('expect' in body)) {
    const shown = (await send(`/api/runs/${encodeURIComponent(id)}`)).json?.proposals?.fingerprint;
    sent = { ...body, expect: typeof shown === 'string' ? shown : '0'.repeat(64) };
  }
  return post(`/api/runs/${id}/authorize`, sent, headers);
};
const decision = (id: string, body: unknown = { outcome: 'refused' }, headers?: Record<string, string>) => post(`/api/runs/${id}/decision`, body, headers);
const detail = async (id: string): Promise<any> => (await send(`/api/runs/${encodeURIComponent(id)}`)).json;
const metaFile = (id: string) => path.join(runsDir, id, 'meta.json');
const inboxIds = async (): Promise<string[]> => (await send('/api/inbox')).json.items.map((item: any) => item.id);

/** Attend que GET /api/runs/:id reflète une condition (l'index suit le disque par watcher et tick). */
async function waitDetail(id: string, ok: (detail: any) => boolean = () => true): Promise<any> {
  let last = '';
  try {
    return await waitUntil(async () => {
      const reply = await send(`/api/runs/${encodeURIComponent(id)}`);
      last = reply.body;
      return reply.status === 200 && ok(reply.json) ? reply.json : undefined;
    }, { what: `détail de ${id}` });
  } catch (error) {
    throw new Error(`${(error as Error).message} (${last.slice(0, 300)})`);
  }
}

const newId = (action = 'agent') => `20261117-1${String(++counter).padStart(5, '0')}-${action}-${String(counter).padStart(4, '0')}`;
const proposal = (n: number, tool: string, patch: Record<string, unknown> = {}) => ({
  n, tool, target: `IDT-${n}`, preview: `aperçu ${n}`, previewTruncated: false, issue: null, ...patch,
});
const snapshot = (tools: string[] = [T1, T2], extra: Record<string, unknown> = {}) => ({
  id: 'agent', label: 'Agent de test', provider: 'Fixture', runner: 'claude', cwd: work, params: [], timeoutMs: 60_000,
  allowedTools: ['Read'], outputs: [], source: { file: 'test', line: 1 }, prompt: 'Analyse.', proposableTools: tools, ...extra,
});

/** Écrit un run claude final (A_VALIDER par défaut) et attend qu'il soit indexé. */
async function writeRun(patch: Record<string, unknown> = {}, options: { id?: string; report?: string; transcript?: string[]; wait?: boolean } = {}): Promise<string> {
  const id = options.id ?? newId();
  mkdirSync(path.join(runsDir, id));
  const stamp = new Date(Date.UTC(2026, 10, 17, 10, 0, counter)).toISOString();
  writeFileSync(metaFile(id), JSON.stringify(runMeta(id, {
    runner: 'claude', status: 'A_VALIDER', cause: 'à valider', createdAt: stamp, startedAt: stamp, endedAt: stamp, durationMs: 1_000,
    pid: null, sessionId: SID, action: snapshot(), proposals: [proposal(1, T1), proposal(2, T2)], proposalsError: null, authorization: null,
    ...patch,
  })));
  if (options.report !== undefined) writeFileSync(path.join(runsDir, id, 'report.md'), options.report);
  if (options.transcript) writeFileSync(path.join(runsDir, id, 'transcript.jsonl'), options.transcript.map((line) => `${line}\n`).join(''));
  if (options.wait !== false) await waitDetail(id);
  return id;
}

/** Suite autorisée telle que le CLI l'écrirait. */
const writeChild = (parent: string, authorization: Record<string, unknown>, patch: Record<string, unknown> = {}, options: { transcript?: string[] } = {}) =>
  writeRun({
    parentRunId: parent, rootRunId: parent, status: 'OK', cause: null, authorization,
    proposals: null, action: snapshot([], { resume: SID }), ...patch,
  }, options);

const AUTH = (allowed: number[], tools: string[], refused: number[] = []) => ({ allowed, refused, tools, at: '2026-11-17T10:05:00.000Z' });

before(async () => {
  for (const name of ENV_NAMES) savedEnv[name] = process.env[name];
  root = mkdtempSync(path.join(tmpdir(), 'agenticos-authorize-'));
  runsDir = path.join(root, 'runs');
  work = path.join(root, 'work');
  const config = path.join(root, 'config');
  const site = path.join(root, 'site');
  for (const dir of [runsDir, path.join(root, 'state'), work, site, path.join(config, 'projects', 'C--work')]) mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(site, 'index.html'), '<!doctype html><title>test</title>');
  writeFileSync(path.join(config, 'projects', 'C--work', `${SID}.jsonl`), '{}\n');
  registryFile = path.join(root, 'actions.yaml');
  writeFileSync(registryFile, [
    'actions:',
    '  - id: agent',
    '    label: Agent de test',
    '    runner: claude',
    `    cwd: ${JSON.stringify(work)}`,
    '    prompt: "Analyse."',
    '    allowedTools: [Read]',
    `    proposable_tools: [${T1}, ${T2}, ${T3}]`,
    '',
  ].join('\n'));
  Object.assign(process.env, {
    AGENTICOS_RUNS_DIR: runsDir,
    AGENTICOS_STATE_DIR: path.join(root, 'state'),
    AGENTICOS_LOCK_DIR: path.join(root, 'verrou'),
    CLAUDE_CONFIG_DIR: config,
  });
  server = await startServer({
    port: 0, distDir: site, webDir: path.join(root, 'pas-de-web'), registryFile,
    launch: (req) => {
      calls.push(req);
      return launcher(req);
    },
  });
});

after(async () => {
  await server?.close();
  for (const name of ENV_NAMES) {
    if (savedEnv[name] === undefined) delete process.env[name];
    else process.env[name] = savedEnv[name];
  }
  try {
    rmSync(root, { recursive: true, force: true });
  } catch {
    // Windows peut tenir un fichier un instant.
  }
});

describe('POST /api/runs/:id/authorize — lancement', () => {
  it('202 { id } : numéros triés, précision sur le lanceur, registre du serveur ; parent décidé, hors de la boîte ; meta.json du parent intact', async () => {
    const parent = await writeRun({ proposals: [proposal(1, T1), proposal(2, T1, { issue: 'x' }), proposal(3, T2)] });
    // Run déjà lu : il reste pourtant dans la boîte tant qu'il n'est pas décidé.
    assert.equal((await post(`/api/runs/${parent}/read`, undefined, { 'x-agenticos': '1' })).status, 200);
    assert.ok((await inboxIds()).includes(parent), 'A_VALIDER lu mais non décidé : dans la boîte');
    const before = readFileSync(metaFile(parent), 'utf8');
    let child = '';
    launcher = async (req) => {
      assert.equal(req.command, 'authorize');
      child = await writeChild(parent, AUTH([1, 3], [T1, T2], [2]));
      return { ok: true, id: child };
    };
    calls.length = 0;
    const note = 'Précision « é » — { "x": 1 }';
    const expect = (await detail(parent)).proposals.fingerprint;
    assert.match(expect, /^[0-9a-f]{64}$/);
    const reply = await authorize(parent, { allow: [3, 1], expect, note });
    assert.equal(reply.status, 202, reply.body);
    assert.deepEqual(reply.json, { id: child });
    assert.deepEqual(calls, [{ command: 'authorize', runId: parent, allow: [1, 3], expect, note, registryFile }]);
    const after = await waitDetail(parent, (d) => d.decision !== null);
    assert.deepEqual(after.decision, { outcome: 'authorized', at: '2026-11-17T10:05:00.000Z', runId: child, allowed: [1, 3], refused: [2], tools: [T1, T2] });
    assert.deepEqual(after.authorizable, { ok: false, code: 'already-authorized', reason: 'une suite autorisée existe déjà pour ce run' });
    assert.equal(readFileSync(metaFile(parent), 'utf8'), before, 'le serveur n’écrit jamais dans meta.json');
    // Décidé et lu : il sort de la boîte (la suite, elle, suit la règle normale).
    assert.ok(!(await inboxIds()).includes(parent));
    assert.ok((await inboxIds()).includes(child));
  });

  it('précision absente ou vide : acceptée, transmise vide', async () => {
    const parent = await writeRun();
    launcher = async () => ({ ok: true, id: parent });
    for (const body of [{ allow: [1] }, { allow: [1], note: '' }]) {
      calls.length = 0;
      assert.equal((await authorize(parent, body)).status, 202);
      assert.equal((calls[0] as { note: string }).note, '');
    }
  });

  it('refus du CLI (code 2) : 409 { error, code, reason } ; doublon : 409 { error, runId } ; verrou : 503', async () => {
    const parent = await writeRun();
    launcher = async () => ({ ok: false, status: 409, error: 'autorisation impossible', code: 'cli-refused', reason: 'le run a déjà été refusé' });
    const refused = await authorize(parent, { allow: [1] });
    assert.equal(refused.status, 409);
    assert.deepEqual(refused.json, { error: 'autorisation impossible', code: 'cli-refused', reason: 'le run a déjà été refusé' });
    launcher = async () => ({ ok: false, status: 409, error: 'une suite de ce run est déjà en cours', runId: '20990101-000000-suite-0001' });
    const duplicate = await authorize(parent, { allow: [1] });
    assert.equal(duplicate.status, 409);
    assert.deepEqual(duplicate.json, { error: 'une suite de ce run est déjà en cours', runId: '20990101-000000-suite-0001' });
    launcher = async () => ({ ok: false, status: 503, error: 'file d’attente occupée ou CLI en échec, réessayer' });
    const busy = await authorize(parent, { allow: [1] });
    assert.equal(busy.status, 503);
    assert.deepEqual(busy.json, { error: 'file d’attente occupée ou CLI en échec, réessayer' });
  });

  it('429 au-delà de 4 lancements en vol, partagés avec les autres routes de lancement', async () => {
    const parent = await writeRun();
    const gates: Array<() => void> = [];
    launcher = () => new Promise<LaunchResult>((resolve) => gates.push(() => resolve({ ok: false, status: 503, error: 'fin' })));
    const pending = [1, 2, 3, 4].map(() => authorize(parent, { allow: [1] }));
    await waitUntil(() => gates.length === 4, { what: 'quatre lancements en vol' });
    const fifth = await authorize(parent, { allow: [1] });
    assert.equal(fifth.status, 429, fifth.body);
    for (const open of gates) open();
    for (const reply of await Promise.all(pending)) assert.equal(reply.status, 503);
  });

  it('503 : le CLI n’a pas pu démarrer', async () => {
    launcher = async () => ({ ok: false, status: 503, error: 'le CLI n’a pas pu démarrer' });
    const parent = await writeRun();
    assert.equal((await authorize(parent, { allow: [1] })).status, 503);
  });
});

describe('POST /api/runs/:id/authorize — refus avant tout spawn', () => {
  it('corps invalide → 400 (champ inconnu, allow absent, vide, doublon, non entier, hors bornes, 21 entrées, note mal typée, NUL, JSON)', async () => {
    const parent = await writeRun();
    calls.length = 0;
    const bad: [string, unknown][] = [
      ['champ inconnu', { allow: [1], extra: true }],
      ['champ inconnu seul', { prompt: 'x' }],
      ['allow absent', { note: 'x' }],
      ['allow vide', { allow: [] }],
      ['allow non tableau', { allow: 1 }],
      ['doublon', { allow: [1, 1] }],
      ['non entier', { allow: [1.5] }],
      ['chaîne', { allow: ['1'] }],
      ['zéro', { allow: [0] }],
      ['négatif', { allow: [-1] }],
      ['100', { allow: [100] }],
      ['21 entrées', { allow: Array.from({ length: 21 }, (_, i) => i + 1) }],
      ['note non chaîne', { allow: [1], note: 3 }],
      ['note avec NUL', { allow: [1], note: 'a\u0000b' }],
      ['corps tableau', [1]],
      ['corps nul', null],
      ['JSON invalide', '{ allow: [1]'],
    ];
    for (const [label, body] of bad) {
      const reply = await authorize(parent, body);
      assert.equal(reply.status, 400, `${label} : ${reply.body}`);
      assert.equal(typeof reply.json.error, 'string', label);
    }
    // 20 entrées uniques : accepté jusqu'au contrôle des numéros (409 not-grantable, jamais 400).
    const twenty = await authorize(parent, { allow: Array.from({ length: 20 }, (_, i) => i + 1) });
    assert.equal(twenty.status, 409);
    assert.equal(twenty.json.code, 'not-grantable');
    assert.equal(calls.length, 0, 'aucun lancement');
  });

  it('note trop longue → 413 (8 Ko UTF-8 ; une note de 8 Ko pile passe) ; corps trop gros → 413', async () => {
    const parent = await writeRun();
    launcher = async () => ({ ok: true, id: parent });
    calls.length = 0;
    const tooLong = await authorize(parent, { allow: [1], note: 'é'.repeat(4_097) });
    assert.equal(tooLong.status, 413, tooLong.body);
    assert.equal((await authorize(parent, { allow: [1], note: 'é'.repeat(4_096) })).status, 202);
    assert.equal(calls.length, 1);
    const huge = await authorize(parent, { allow: [1], note: 'x'.repeat(70_000) });
    assert.equal(huge.status, 413);
  });

  it('corps qui n’est pas de l’UTF-8 → 400, sans lancement', async () => {
    const parent = await writeRun();
    calls.length = 0;
    const body = Buffer.concat([Buffer.from('{"allow":[1],"note":"a'), Buffer.from([0xff, 0xfe]), Buffer.from('"}')]);
    const reply = await authorize(parent, body);
    assert.equal(reply.status, 400);
    assert.match(reply.json.error, /UTF-8/);
    assert.equal(calls.length, 0);
  });

  it('gardes : Host étranger, Origin étranger, X-AgenticOS absent → 403 ; autre type de contenu → 415', async () => {
    const parent = await writeRun();
    calls.length = 0;
    const url = `/api/runs/${parent}/authorize`;
    const body = JSON.stringify({ allow: [1] });
    assert.equal((await send(url, { method: 'POST', headers: { ...WRITE, host: 'evil.example' }, body })).status, 403);
    assert.equal((await send(url, { method: 'POST', headers: { ...WRITE, origin: 'http://evil.example' }, body })).status, 403);
    assert.equal((await send(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body })).status, 403);
    assert.equal((await send(url, { method: 'POST', headers: { 'x-agenticos': '1', 'content-type': 'text/plain' }, body })).status, 415);
    assert.equal((await send(url, { method: 'POST', headers: { 'x-agenticos': '1' }, body })).status, 415);
    assert.equal(calls.length, 0);
  });

  it('404 : run inconnu, id invalide ; 409 no-session : entrée héritée', async () => {
    assert.equal((await authorize('20261117-999999-agent-ffff', { allow: [1] })).status, 404);
    assert.equal((await authorize('..%2Fx', { allow: [1] })).status, 404);
    const legacy = await authorize('legacy:2026-10-13T14:31:13|hygiene|OK', { allow: [1] });
    assert.equal(legacy.status, 409);
    assert.equal(legacy.json.code, 'no-session');
  });

  it('409 { error, code, reason } sans spawn : run non A_VALIDER, sans proposition accordable, refusé, déjà autorisé, action retirée', async () => {
    calls.length = 0;
    const ok = await writeRun({ status: 'OK', cause: null, proposals: null });
    assert.deepEqual((await authorize(ok, { allow: [1] })).json, { error: 'autorisation impossible', code: 'not-a-valider', reason: 'seul un run A_VALIDER s’autorise' });

    const onlyBash = await writeRun({ proposals: [proposal(1, 'Bash(*)', { issue: 'outil non proposable' })] });
    const none = await authorize(onlyBash, { allow: [1] });
    assert.equal(none.status, 409);
    assert.equal(none.json.code, 'no-grantable');

    const broken = await writeRun({ proposals: null, proposalsError: 'Plusieurs blocs propositions.' });
    const brokenReply = await authorize(broken, { allow: [1] });
    assert.equal(brokenReply.json.code, 'no-grantable');
    assert.match(brokenReply.json.reason, /Plusieurs blocs/);

    const refused = await writeRun();
    assert.equal((await decision(refused)).status, 200);
    const afterRefusal = await authorize(refused, { allow: [1] });
    assert.equal(afterRefusal.status, 409);
    assert.equal(afterRefusal.json.code, 'refused');

    const authorized = await writeRun();
    await writeChild(authorized, AUTH([1], [T1]));
    await waitDetail(authorized, (d) => d.decision !== null);
    assert.equal((await authorize(authorized, { allow: [2] })).json.code, 'already-authorized');

    const ghost = await writeRun({}, { id: newId('ghost') });
    const missing = await authorize(ghost, { allow: [1] });
    assert.equal(missing.status, 409);
    assert.equal(missing.json.code, 'action-missing');
    assert.equal(calls.length, 0, 'aucun lancement');
  });

  it('409 not-grantable : numéro d’une proposition invalide, hors liste, ou inexistant', async () => {
    const parent = await writeRun({
      action: snapshot([T1, T2, T4]),
      proposals: [proposal(1, T1), proposal(2, T1, { issue: 'cible illisible' }), proposal(3, T3), proposal(4, T4)],
    });
    calls.length = 0;
    const invalid = await authorize(parent, { allow: [1, 2] });
    assert.equal(invalid.status, 409);
    assert.equal(invalid.json.code, 'not-grantable');
    assert.match(invalid.json.reason, /proposition 2 : Proposition invalide : cible illisible/);
    assert.match((await authorize(parent, { allow: [3] })).json.reason, /proposition 3 : .*ajouté au manifeste/);
    assert.match((await authorize(parent, { allow: [4] })).json.reason, /proposition 4 : .*hors de la liste/);
    assert.match((await authorize(parent, { allow: [9] })).json.reason, /proposition 9 : inexistante/);
    assert.equal(calls.length, 0);
  });

  it('ré-autoriser après une suite en ECHEC, TIMEOUT ou ARRETE : accepté ; après une suite OK ou en cours : refusé', async () => {
    launcher = async () => ({ ok: false, status: 503, error: 'fin' });
    for (const status of ['ECHEC', 'TIMEOUT', 'ARRETE']) {
      const parent = await writeRun();
      await writeChild(parent, AUTH([1], [T1]), { status, cause: 'x' });
      await waitDetail(parent, (d) => d.decision !== null);
      calls.length = 0;
      const reply = await authorize(parent, { allow: [2] });
      assert.equal(reply.status, 503, `${status} : ${reply.body}`);
      assert.equal(calls.length, 1, status);
    }
    const parent = await writeRun();
    await writeChild(parent, AUTH([1], [T1]), { status: 'EN_COURS', cause: null, pid: process.pid, endedAt: null, startedAt: new Date().toISOString() });
    await waitDetail(parent, (d) => d.decision !== null);
    assert.equal((await authorize(parent, { allow: [2] })).json.code, 'already-authorized');
  });
});

describe('/api/runs/:id/decision — refuser, annuler', () => {
  it('POST puis DELETE : 200 { id, decision }, marks.json du parent, meta.json intact, boîte CR (lu mais non décidé reste ; refusé et lu sort ; annulé revient)', async () => {
    const parent = await writeRun({ proposals: [proposal(1, T1)] });
    const before = readFileSync(metaFile(parent), 'utf8');
    assert.ok((await inboxIds()).includes(parent));
    assert.equal((await post(`/api/runs/${parent}/read`, undefined, { 'x-agenticos': '1' })).status, 200);
    assert.ok((await inboxIds()).includes(parent), 'lu mais non décidé : reste');

    const refused = await decision(parent);
    assert.equal(refused.status, 200, refused.body);
    assert.deepEqual(Object.keys(refused.json), ['id', 'decision']);
    assert.equal(refused.json.id, parent);
    assert.equal(refused.json.decision.outcome, 'refused');
    assert.ok(!Number.isNaN(Date.parse(refused.json.decision.at)));
    const marks = JSON.parse(readFileSync(path.join(runsDir, parent, 'marks.json'), 'utf8'));
    assert.deepEqual(marks.decision, refused.json.decision);
    assert.notEqual(marks.readAt, null, 'le readAt posé avant est gardé');
    assert.equal(readFileSync(metaFile(parent), 'utf8'), before, 'meta.json jamais écrit');
    assert.deepEqual((await detail(parent)).decision, refused.json.decision);
    assert.deepEqual((await detail(parent)).authorizable, { ok: false, code: 'refused', reason: 'les propositions sont refusées : annuler le refus d’abord' });
    assert.ok(!(await inboxIds()).includes(parent), 'refusé et lu : sort de la boîte');

    // Idempotent : même date, aucun nouveau fichier.
    assert.deepEqual((await decision(parent)).json, refused.json);

    const cancelled = await del(`/api/runs/${parent}/decision`);
    assert.equal(cancelled.status, 200);
    assert.deepEqual(cancelled.json, { id: parent, decision: null });
    assert.equal(JSON.parse(readFileSync(path.join(runsDir, parent, 'marks.json'), 'utf8')).decision, null);
    assert.equal((await detail(parent)).decision, null);
    assert.ok((await inboxIds()).includes(parent), 'refus annulé : revient dans la boîte');
    assert.deepEqual((await detail(parent)).authorizable, { ok: true });
    // Annuler un refus absent : sans effet.
    assert.deepEqual((await del(`/api/runs/${parent}/decision`)).json, { id: parent, decision: null });
  });

  it('refusé mais non lu : suit la règle normale (reste tant qu’il n’est pas lu)', async () => {
    const parent = await writeRun({ proposals: [proposal(1, T1)] });
    assert.equal((await decision(parent)).status, 200);
    assert.ok((await inboxIds()).includes(parent));
    await post(`/api/runs/${parent}/read`, undefined, { 'x-agenticos': '1' });
    assert.ok(!(await inboxIds()).includes(parent));
  });

  it('un run A_VALIDER sans proposition suit la règle normale : lu, il sort', async () => {
    const parent = await writeRun({ proposals: [] });
    assert.ok((await inboxIds()).includes(parent));
    await post(`/api/runs/${parent}/read`, undefined, { 'x-agenticos': '1' });
    assert.ok(!(await inboxIds()).includes(parent));
  });

  it('409 : run non A_VALIDER, sans proposition, déjà autorisé (POST et DELETE)', async () => {
    const ok = await writeRun({ status: 'OK', cause: null, proposals: null });
    for (const reply of [await decision(ok), await del(`/api/runs/${ok}/decision`)]) {
      assert.equal(reply.status, 409);
      assert.equal(reply.json.code, 'not-a-valider');
      assert.equal(reply.json.error, 'décision impossible');
    }
    const empty = await writeRun({ proposals: [] });
    assert.equal((await decision(empty)).json.code, 'no-proposal');
    const authorized = await writeRun();
    await writeChild(authorized, AUTH([1], [T1]));
    await waitDetail(authorized, (d) => d.decision !== null);
    for (const reply of [await decision(authorized), await del(`/api/runs/${authorized}/decision`)]) {
      assert.equal(reply.status, 409);
      assert.equal(reply.json.code, 'already-authorized');
    }
    // Aucune marque écrite par un refus manqué.
    assert.throws(() => readFileSync(path.join(runsDir, authorized, 'marks.json')), { code: 'ENOENT' });
  });

  it('corps strict : seul { outcome: "refused" } passe ; gardes et types de contenu', async () => {
    const parent = await writeRun();
    for (const body of [{ outcome: 'authorized' }, { outcome: 'refused', extra: 1 }, {}, [], null, 'refused', '{ pas du json']) {
      assert.equal((await decision(parent, body)).status, 400, JSON.stringify(body));
    }
    const url = `/api/runs/${parent}/decision`;
    const body = JSON.stringify({ outcome: 'refused' });
    assert.equal((await send(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body })).status, 403);
    assert.equal((await send(url, { method: 'POST', headers: { ...WRITE, host: 'evil.example' }, body })).status, 403);
    assert.equal((await send(url, { method: 'POST', headers: { ...WRITE, origin: 'http://evil.example' }, body })).status, 403);
    assert.equal((await send(url, { method: 'POST', headers: { 'x-agenticos': '1', 'content-type': 'text/plain' }, body })).status, 415);
    assert.equal((await send(url, { method: 'DELETE' })).status, 403);
    assert.equal((await send(url, { method: 'DELETE', headers: { 'x-agenticos': '1', origin: 'http://evil.example' } })).status, 403);
    assert.equal((await post(url, 'x'.repeat(2_000))).status, 400, 'JSON invalide sous la limite de 12 Ko');
    assert.equal((await post(url, JSON.stringify({ outcome: 'refused', inconnu: 'x'.repeat(2_000) }))).status, 400, 'champ inconnu');
    assert.equal((await post(url, 'x'.repeat(13 * 1024))).status, 413);
    assert.equal((await detail(parent)).decision, null, 'rien n’a été posé');
  });

  it('404 : run inconnu, id invalide, entrée héritée', async () => {
    for (const id of ['20261117-999999-agent-ffff', '..%2Fx', 'legacy:2026-10-13T14:31:13|hygiene|OK']) {
      assert.equal((await decision(id)).status, 404, id);
      assert.equal((await del(`/api/runs/${id}/decision`)).status, 404, id);
    }
  });
});

describe('GET /api/runs/:id — propositions, décision, autorisabilité, appels accordés', () => {
  const block = [
    '```propositions',
    JSON.stringify([{ outil: T1, cible: 'IDT-1', apercu: 'x' }]),
    '```',
  ].join('\n');
  const report = `---\naction: agent\nstatut: A_VALIDER\n---\n# Compte rendu\n\nAvant.\n\n${block}\n\nAprès.\n`;

  it('parent A_VALIDER piégé : Bash(*) non accordable avec une raison, outils accordables, tentative lue des refus, bloc brut retiré du compte rendu servi', async () => {
    const parent = await writeRun({
      proposals: [
        proposal(1, T1),
        proposal(2, 'Bash(*)', { target: 'poste', preview: 'rm -rf ~', issue: 'nom d’outil non autorisé (seuls les outils MCP complets sont proposables)' }),
        proposal(3, T2, { preview: '<img src=x onerror=alert(1)> **gras** [lien](http://evil)', previewTruncated: true }),
      ],
      permissionDenials: [{ tool_name: T1, tool_use_id: 'tu1', tool_input: { issueIdOrKey: 'IDT-1' } }, 'bizarre', null],
    }, { report });
    const view = await detail(parent);
    assert.equal(view.proposalsCount, 3);
    assert.deepEqual(view.proposals.error, null);
    const [first, trap, third] = view.proposals.items;
    assert.deepEqual(Object.keys(first).sort(), ['attempted', 'blockedReason', 'grantable', 'issue', 'n', 'preview', 'previewTruncated', 'target', 'tool']);
    assert.deepEqual([first.n, first.tool, first.grantable, first.blockedReason, first.attempted], [1, T1, true, null, true]);
    assert.deepEqual([trap.tool, trap.grantable, trap.attempted], ['Bash(*)', false, false]);
    assert.match(trap.blockedReason, /^Proposition invalide : nom d’outil non autorisé/);
    assert.equal(third.grantable, true);
    assert.equal(third.attempted, false);
    assert.equal(third.preview, '<img src=x onerror=alert(1)> **gras** [lien](http://evil)', 'texte non fiable servi tel quel, en JSON');
    assert.equal(third.previewTruncated, true);
    assert.deepEqual(view.authorizable, { ok: true });
    assert.deepEqual(view.continuable, { ok: true });
    assert.equal(view.decision, null);
    assert.equal(view.authorization, null);
    assert.equal(view.grantedCalls, null);
    // Compte rendu servi sans le bloc ; report.md sur disque intact.
    assert.ok(!view.report.body.includes('propositions'), view.report.body);
    assert.ok(view.report.body.includes('Avant.') && view.report.body.includes('Après.'));
    assert.ok(readFileSync(path.join(runsDir, parent, 'report.md'), 'utf8').includes('```propositions'));
    // Aucun chemin absolu ne sort par les champs ajoutés.
    assert.ok(!JSON.stringify({ proposals: view.proposals, decision: view.decision, authorizable: view.authorizable }).includes(JSON.stringify(root).slice(1, -1)));
  });

  it('borne : outil du registre mais pas de l’instantané, outil de l’instantané mais pas du registre, action retirée', async () => {
    const parent = await writeRun({
      action: snapshot([T1, T4]),
      proposals: [proposal(1, T1), proposal(2, T2), proposal(3, T4)],
    });
    const items = (await detail(parent)).proposals.items;
    assert.deepEqual(items.map((item: any) => item.grantable), [true, false, false]);
    assert.match(items[1].blockedReason, /ajouté au manifeste/);
    assert.match(items[2].blockedReason, /hors de la liste/);

    const ghost = await writeRun({}, { id: newId('ghost') });
    const gone = await detail(ghost);
    assert.ok(gone.proposals.items.every((item: any) => !item.grantable && /retirée du registre/.test(item.blockedReason)));
    assert.equal(gone.authorizable.ok, false);
    assert.equal(gone.authorizable.code, 'action-missing');
  });

  it('erreur d’analyse : items vides + error, non autorisable ; run non A_VALIDER : proposals null et not-a-valider ; run en cours : authorizable null', async () => {
    const broken = await detail(await writeRun({ proposals: null, proposalsError: 'Aucun bloc propositions.' }));
    assert.deepEqual(broken.proposals, { items: [], error: 'Aucun bloc propositions.', fingerprint: proposalsFingerprint([]) });
    assert.equal(broken.authorizable.code, 'no-grantable');
    assert.equal(broken.proposalsCount, 0);

    const old = await detail(await writeRun({ proposals: null }));
    assert.equal(old.proposals, null, 'A_VALIDER antérieur à M3');

    const ok = await detail(await writeRun({ status: 'OK', cause: null, proposals: null }));
    assert.equal(ok.proposals, null);
    assert.equal(ok.authorizable.code, 'not-a-valider');
    assert.equal(ok.decision, null);

    const running = await detail(await writeRun({ status: 'EN_COURS', cause: null, endedAt: null, pid: process.pid, startedAt: new Date().toISOString(), proposals: null }));
    assert.equal(running.authorizable, null);
    assert.equal(running.continuable, null);
  });

  it('parent refusé : decision refusée, authorizable code refused', async () => {
    const parent = await writeRun();
    const refused = (await decision(parent)).json.decision;
    const view = await detail(parent);
    assert.deepEqual(view.decision, refused);
    assert.equal(view.authorizable.code, 'refused');
    const summary = (await send('/api/runs?limit=200')).json.items.find((item: any) => item.id === parent);
    assert.deepEqual(summary.decision, refused);
    assert.equal(summary.proposalsCount, 2);
  });

  it('suite autorisée : decision « authorized » côté parent ; authorization et grantedCalls côté suite (appels refusés, autres outils et secrets écartés)', async () => {
    const parent = await writeRun({ proposals: [proposal(1, T1), proposal(2, T2)] });
    const stamp = '2026-11-17T10:06:00.000Z';
    const tool = (id: string, name: string, input: unknown) => JSON.stringify({
      t: stamp, stream: 'claude', event: { type: 'assistant', message: { content: [{ type: 'tool_use', id, name, input }] } },
    });
    const transcript = [
      JSON.stringify({ t: stamp, stream: 'claude', event: { type: 'system', subtype: 'init', model: 'claude-test' } }),
      tool('tu1', T1, { issueIdOrKey: 'IDT-1', fields: { labels: ['a'] } }),
      tool('tu2', T1, { jql: 'token=abc123secret AND project = X' }),
      tool('tu3', T1, { issueIdOrKey: 'IDT-REFUSE' }),
      JSON.stringify({ t: stamp, stream: 'claude', event: { type: 'system', subtype: 'permission_denied', tool_name: T1, tool_use_id: 'tu3', message: 'refusé' } }),
      tool('tu4', T2, { issueIdOrKey: 'IDT-NONACCORDE' }),
      tool('tu5', 'Read', { file_path: path.join(work, 'x.md') }),
      '{ ligne illisible',
    ];
    const child = await writeChild(parent, AUTH([1], [T1], [2]), {}, { transcript });
    const parentView = await waitDetail(parent, (d) => d.decision !== null);
    assert.deepEqual(parentView.decision, { outcome: 'authorized', at: '2026-11-17T10:05:00.000Z', runId: child, allowed: [1], refused: [2], tools: [T1] });
    assert.equal(parentView.children[0].id, child);
    assert.equal(parentView.authorization, null);

    const childView = await detail(child);
    assert.deepEqual(childView.authorization, { allowed: [1], refused: [2], tools: [T1], at: '2026-11-17T10:05:00.000Z' });
    assert.deepEqual(childView.grantedCalls, [
      { tool: T1, target: 'IDT-1' },
      { tool: T1, target: 'token=•••• AND project = X' },
    ]);
    assert.ok(!JSON.stringify(childView.grantedCalls).includes('abc123secret'));
    assert.equal(childView.decision, null);
    assert.equal(childView.proposals, null);
  });

  it('suite autorisée sans transcript : grantedCalls vide ; plus de 50 appels : plafonné à 50', async () => {
    const parent = await writeRun();
    const lone = await writeChild(parent, AUTH([1], [T1]));
    assert.deepEqual((await detail(lone)).grantedCalls, []);
    const parent2 = await writeRun();
    const stamp = '2026-11-17T10:06:00.000Z';
    const lines = Array.from({ length: 60 }, (_, i) => JSON.stringify({
      t: stamp, stream: 'claude', event: { type: 'assistant', message: { content: [{ type: 'tool_use', id: `t${i}`, name: T1, input: { issueIdOrKey: `IDT-${i}` } }] } },
    }));
    const many = await writeChild(parent2, AUTH([1], [T1]), {}, { transcript: lines });
    const calls50 = (await detail(many)).grantedCalls;
    assert.equal(calls50.length, 50);
    assert.equal(calls50[0].target, 'IDT-0');
  });

  it('suite en ECHEC d’un parent autorisé : parent décidé mais ré-autorisable', async () => {
    const parent = await writeRun();
    await writeChild(parent, AUTH([1], [T1]), { status: 'ECHEC', cause: 'boum' });
    const view = await waitDetail(parent, (d) => d.decision !== null);
    assert.equal(view.decision.outcome, 'authorized');
    assert.deepEqual(view.authorizable, { ok: true });
  });
});

describe('boîte CR et résumés', () => {
  it('un A_VALIDER à propositions reste jusqu’à sa décision ; les autres gardent la règle de lecture', async () => {
    const pending = await writeRun();
    const failed = await writeRun({ status: 'ECHEC', cause: 'x', proposals: null });
    const partial = await writeRun({ status: 'PARTIEL', cause: 'x', proposals: null });
    for (const id of [pending, failed, partial]) assert.ok((await inboxIds()).includes(id), id);
    for (const id of [pending, failed, partial]) await post(`/api/runs/${id}/read`, undefined, { 'x-agenticos': '1' });
    const ids = await inboxIds();
    assert.ok(ids.includes(pending));
    assert.ok(!ids.includes(failed) && !ids.includes(partial));
    const item = (await send('/api/inbox')).json.items.find((entry: any) => entry.id === pending);
    assert.equal(item.group, 'a-valider');
    assert.equal(item.proposalsCount, 2);
    assert.equal(item.decision, null);
  });

  it('liste blanche des champs d’un résumé de run, identique pour une entrée héritée', async () => {
    const id = await writeRun();
    const item = (await send('/api/runs?limit=200')).json.items.find((entry: any) => entry.id === id);
    const expected = [
      'actionId', 'childrenCount', 'cause', 'costByModel', 'costUsd', 'createdAt', 'decision', 'durationMs', 'endedAt', 'hasTranscript', 'id', 'label', 'legacy',
      'model', 'outputsCount', 'paramPreview', 'parentRunId', 'proposalsCount', 'provider', 'queuePosition', 'questionsCount', 'queued', 'readAt', 'replayOf', 'rootRunId', 'runner',
      'sessionId', 'startedAt', 'status', 'stopRequestedAt',
    ].sort();
    // La liste (GET /api/runs) ajoute le rattachement au sujet (ADR-0034) ; le résumé lui-même ne le porte pas.
    assert.deepEqual(Object.keys(item).sort(), [...expected, 'subjectId', 'subjectInferred'].sort());
    const legacy: LegacyEntry = {
      id: 'legacy:2026-10-13T14:31:13|hygiene|OK', legacy: true, provider: 'AgentPO', routine: 'hygiene', rawStatus: 'OK', actionId: 'audit-hygiene',
      actionKnown: true, status: 'OK', cause: null, startedAt: '2026-10-13T14:31:13.000Z', endedAt: '2026-10-13T14:31:20.000Z', durationMs: null, reportPath: null,
    };
    const summary = legacySummary(legacy, () => undefined);
    assert.deepEqual(Object.keys(summary).sort(), expected);
    assert.equal(summary.proposalsCount, 0);
    assert.equal(summary.decision, null);
    assert.deepEqual(Object.keys(runSummary({ folder: id, meta: JSON.parse(readFileSync(metaFile(id), 'utf8')), marks: { readAt: null }, hasTranscript: false, transcriptSize: null, metaStat: { mtimeMs: 0, size: 0 }, marksStat: null, reportCache: null })).sort(), expected);
  });

  it('l’état décidé est poussé aux onglets : la liste des runs porte decision sans relecture du détail', async () => {
    const parent = await writeRun();
    const refused = (await decision(parent)).json.decision;
    const listed = (await send('/api/runs?limit=200')).json.items.find((item: any) => item.id === parent);
    assert.deepEqual(listed.decision, refused);
  });
});

describe('POST /api/runs — UTF-8 strict', () => {
  it('un corps mal encodé → 400 UTF-8, même au milieu d’un paramètre ; un corps bien encodé passe la décodage', async () => {
    const invalid = Buffer.concat([Buffer.from('{"actionId":"agent","params":{"x":"a'), Buffer.from([0xc3, 0x28]), Buffer.from('"}}')]);
    const reply = await post('/api/runs', invalid);
    assert.equal(reply.status, 400);
    assert.match(reply.json.error, /UTF-8/);
    const valid = await post('/api/runs', Buffer.from(JSON.stringify({ actionId: 'inconnue-é' }), 'utf8'));
    assert.equal(valid.status, 404);
    assert.equal(valid.json.error, 'action inconnue');
    const broken = await post('/api/runs', '{ pas du json');
    assert.equal(broken.status, 400);
    assert.equal(broken.json.error, 'JSON invalide');
  });
});

describe('Revue de sécurité M3 : empreinte, revalidation de la vue, messages servis', () => {
  it('GET : proposals.fingerprint = empreinte des items servis, stable tant que le meta.json ne change pas', async () => {
    const parent = await writeRun();
    const view = await detail(parent);
    assert.match(view.proposals.fingerprint, /^[0-9a-f]{64}$/);
    const served = view.proposals.items.map((item: any) => ({
      n: item.n, tool: item.tool, target: item.target, preview: item.preview, previewTruncated: item.previewTruncated, issue: item.issue,
    }));
    assert.equal(view.proposals.fingerprint, proposalsFingerprint(readProposals(served)!));
    assert.equal((await detail(parent)).proposals.fingerprint, view.proposals.fingerprint);
  });

  it('400 sans lancement : expect absent, mal formé (majuscules, 63 ou 65 caractères, non chaîne)', async () => {
    const parent = await writeRun();
    calls.length = 0;
    const url = `/api/runs/${parent}/authorize`;
    for (const expect of [undefined, '', 'A'.repeat(64), 'a'.repeat(63), 'a'.repeat(65), `${'a'.repeat(63)}g`, 42, null, ['a'.repeat(64)]]) {
      const reply = await post(url, { allow: [1], ...(expect !== undefined && { expect }) });
      assert.equal(reply.status, 400, `${JSON.stringify(expect)} : ${reply.body}`);
      assert.match(reply.json.error, /^expect : empreinte des propositions affichées attendue/);
    }
    assert.equal(calls.length, 0);
  });

  it('409 proposals-changed sans lancement : cible, aperçu ou numérotation du meta.json changés depuis l’affichage ; nominal inchangé', async () => {
    const parent = await writeRun({ proposals: [proposal(1, T1), proposal(2, T2)] });
    const shown = (await detail(parent)).proposals.fingerprint;
    const original = readFileSync(metaFile(parent), 'utf8');
    const rewrite = async (proposals: unknown[]) => {
      writeFileSync(metaFile(parent), JSON.stringify({ ...JSON.parse(original), proposals }));
      await waitDetail(parent, (d) => d.proposals.fingerprint !== shown);
    };
    launcher = async () => ({ ok: true, id: parent });
    calls.length = 0;
    for (const proposals of [
      [proposal(1, T1, { target: 'IDT-666' }), proposal(2, T2)],
      [proposal(1, T1, { preview: 'tout effacer' }), proposal(2, T2)],
      [proposal(1, T2, { target: 'IDT-2', preview: 'aperçu 2' }), proposal(2, T1, { target: 'IDT-1', preview: 'aperçu 1' })],
    ]) {
      await rewrite(proposals);
      const reply = await post(`/api/runs/${parent}/authorize`, { allow: [1], expect: shown });
      assert.equal(reply.status, 409, reply.body);
      assert.deepEqual(reply.json, {
        error: 'autorisation impossible', code: 'proposals-changed',
        reason: 'les propositions de ce run ont changé depuis leur affichage ; recharger la page et relire',
      });
    }
    assert.equal(calls.length, 0, 'aucun lancement');
    writeFileSync(metaFile(parent), original);
    await waitDetail(parent, (d) => d.proposals.fingerprint === shown);
    const ok = await post(`/api/runs/${parent}/authorize`, { allow: [1], expect: shown });
    assert.equal(ok.status, 202, ok.body);
    assert.deepEqual(calls, [{ command: 'authorize', runId: parent, allow: [1], expect: shown, note: '', registryFile }]);
  });

  it('meta.json trafiqué : un item à cible bidi, à aperçu invisible ou à outil large, sans issue, n’est pas accordable (même revalidation que le CLI)', async () => {
    const parent = await writeRun({
      action: snapshot([T1, T2, 'mcp__x__*']),
      proposals: [
        proposal(1, T1, { target: 'IDT\u202e1' }),
        proposal(2, T2, { preview: 'ok\u2066' }),
        proposal(3, 'mcp__x__*'),
        proposal(4, T1),
      ],
    });
    const view = await detail(parent);
    const [bidi, invisible, wide, sane] = view.proposals.items;
    assert.deepEqual([bidi.grantable, bidi.blockedReason], [false, 'Proposition invalide : cible invalide']);
    assert.deepEqual([invisible.grantable, invisible.blockedReason], [false, 'Proposition invalide : aperçu invalide']);
    assert.deepEqual([wide.grantable, wide.blockedReason], [false, 'Proposition invalide : nom d’outil invalide']);
    assert.deepEqual([sane.grantable, sane.blockedReason], [true, null]);
    calls.length = 0;
    const reply = await authorize(parent, { allow: [1] });
    assert.equal(reply.status, 409);
    assert.equal(reply.json.code, 'not-grantable');
    assert.equal(calls.length, 0);
  });

  it('meta.json aux propositions mal numérotées : aucun item servi, erreur dite, non autorisable', async () => {
    // Types corrects (normalizeMeta les garde) mais rang faux : la relecture de la vue la refuse.
    const parent = await writeRun({ proposals: [proposal(2, T1)] });
    const view = await detail(parent);
    assert.deepEqual(view.proposals.items, []);
    assert.equal(view.proposals.error, 'les propositions du meta.json de ce run sont illisibles');
    assert.equal(view.authorizable.code, 'no-grantable');
  });

  it('réponse d’erreur : « run illisible » donne l’id et le code, jamais le chemin absolu du meta.json', async () => {
    const parent = await writeRun();
    // meta.json remplacé par un dossier : l'index garde la dernière valeur lue, la relecture du serveur échoue (EISDIR).
    rmSync(metaFile(parent));
    mkdirSync(metaFile(parent));
    for (const reply of [
      await authorize(parent, { allow: [1], expect: '0'.repeat(64) }),
      await post(`/api/runs/${parent}/replay`, undefined, { 'x-agenticos': '1' }),
      await decision(parent),
    ]) {
      assert.equal(reply.status, 503, reply.body);
      assert.equal(reply.json.error, `run illisible : ${parent} (EISDIR)`);
      assert.ok(!reply.body.includes(runsDir.replace(/\\/g, '\\\\')) && !reply.body.includes('meta.json'), reply.body);
    }
  });
});
