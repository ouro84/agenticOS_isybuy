// Rejouer, Continuer et chaîne de runs côté serveur (03-03, ADR-0012) : routes, vue, boîte, carte d'état, garde.
// Serveur réel sur un port libre, CLI réel, faux claude (AGENTICOS_CLAUDE), CLAUDE_CONFIG_DIR temporaire.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import type { RunMeta } from '../src/runs/store.ts';
import { cliArgs, launchByCli, translateCliExit } from '../src/server/launcher.ts';
import type { LaunchRequest, Launcher } from '../src/server/launcher.ts';
import { startServer } from '../src/server/serve.ts';
import type { ServerHandle } from '../src/server/serve.ts';

const fixtures = path.join(import.meta.dirname, 'fixtures');
const fakeClaude = path.join(fixtures, 'fake-claude.mjs');
const PARENT_SID = '0f8e2c1a-2222-4222-8333-44445555aaaa';

const savedEnv: Record<string, string | undefined> = {};
const ENV_NAMES = [
  'AGENTICOS_RUNS_DIR', 'AGENTICOS_STATE_DIR', 'AGENTICOS_LOCK_DIR', 'AGENTICOS_CLAUDE', 'CLAUDE_CONFIG_DIR',
  'FAKE_CLAUDE_SESSION_ID', 'FAKE_CLAUDE_COST', 'FAKE_CLAUDE_STDIN', 'FAKE_CLAUDE_ARGS', 'FAKE_CLAUDE_SCENARIO',
];

let root: string;
let runsDir: string;
let config: string;
let registryFile: string;
let journalFile: string;
let server: ServerHandle;
/** Lanceur du serveur : réel par défaut, remplaçable test par test. */
let launcher: Launcher = (req) => launchByCli(req);
const calls: LaunchRequest[] = [];

interface Reply {
  status: number;
  json: any;
  body: string;
}

function send(target: string, options: { method?: string; headers?: Record<string, string>; body?: string } = {}): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const req = request({
      host: '127.0.0.1', port: server.port, path: target, method: options.method ?? 'GET',
      headers: { host: `127.0.0.1:${server.port}`, ...options.headers },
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
  send(target, { method: 'POST', headers, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
const metaOf = (id: string): RunMeta => JSON.parse(readFileSync(path.join(runsDir, id, 'meta.json'), 'utf8'));

async function waitFinal(id: string, timeoutMs = 30_000): Promise<RunMeta> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const meta = metaOf(id);
    if (meta.status !== 'EN_COURS') return meta;
    if (Date.now() > deadline) throw new Error(`run ${id} toujours EN_COURS`);
    await sleep(100);
  }
}

/** Attend que GET /api/runs/:id reflète une condition (l'index suit le disque par watcher et tick). */
async function waitDetail(id: string, ok: (detail: any) => boolean, timeoutMs = 10_000): Promise<any> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const reply = await send(`/api/runs/${encodeURIComponent(id)}`);
    if (reply.status === 200 && ok(reply.json)) return reply.json;
    if (Date.now() > deadline) throw new Error(`détail de ${id} : condition non atteinte (${reply.body.slice(0, 300)})`);
    await sleep(100);
  }
}

const addSession = (sid: string) => writeFileSync(path.join(config, 'projects', 'C--work', `${sid}.jsonl`), '{}\n');

/** Heure locale sans fuseau, au format du journal AgentPO. */
function localStamp(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

before(async () => {
  for (const name of ENV_NAMES) savedEnv[name] = process.env[name];
  root = mkdtempSync(path.join(tmpdir(), 'agenticos-chain-'));
  runsDir = path.join(root, 'runs');
  config = path.join(root, 'config');
  const work = path.join(root, 'work');
  const site = path.join(root, 'site');
  for (const dir of [runsDir, path.join(root, 'state'), work, site, path.join(config, 'projects', 'C--work')]) mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(site, 'index.html'), '<!doctype html><title>test</title>');
  const script = path.join(root, 'echo.mjs');
  writeFileSync(script, "console.log(`STATUT: OK — ${process.argv.slice(2).join(' ')}`);\n");
  journalFile = path.join(root, '_execution.log');
  const yesterday = new Date(Date.now() - 3_600_000);
  writeFileSync(journalFile, [
    `${localStamp(new Date(yesterday.getTime() - 3_600_000))} hygiene OK 4s`,
    `${localStamp(new Date(yesterday.getTime() - 1_800_000))} graphe OK 5s`,
    `${localStamp(new Date(Date.now() - 60_000))} graphe DEBUT`,
    '',
  ].join('\n'));
  registryFile = path.join(root, 'actions.yaml');
  const node = JSON.stringify(process.execPath);
  writeFileSync(registryFile, [
    'actions:',
    '  - id: agent',
    '    label: Agent de test',
    '    runner: claude',
    `    cwd: ${JSON.stringify(work)}`,
    '    prompt: "Analyse {{ticket}}."',
    '    allowedTools: [Read]',
    '    state_of: brief',
    '    params: [{ name: ticket, required: true }]',
    '  - { id: brief, label: Brief, runner: cloud-trigger, trigger_id: trig_test }',
    `  - { id: echo, label: Echo, runner: script, command: ${node}, args: [${JSON.stringify(script)}, "{{mot}}"], params: [{ name: mot, required: true }] }`,
    `  - { id: audit, label: Audit, runner: script, command: ${node}, args: [${JSON.stringify(script)}, audit] }`,
    `  - { id: graphe, label: Graphe, runner: script, command: ${node}, args: [${JSON.stringify(script)}, graphe] }`,
    'legacy_journal:',
    '  provider: AgentPO',
    `  file: ${JSON.stringify(journalFile)}`,
    '  format: agentpo-execution-log',
    '  actions: { hygiene: audit, graphe: graphe }',
    '  statuses: { OK: OK, ECHEC: ECHEC }',
    '',
  ].join('\n'));
  Object.assign(process.env, {
    AGENTICOS_RUNS_DIR: runsDir,
    AGENTICOS_STATE_DIR: path.join(root, 'state'),
    AGENTICOS_LOCK_DIR: path.join(root, 'verrou'),
    AGENTICOS_CLAUDE: fakeClaude,
    CLAUDE_CONFIG_DIR: config,
    FAKE_CLAUDE_STDIN: path.join(root, 'stdin.txt'),
    FAKE_CLAUDE_ARGS: path.join(root, 'args.json'),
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

/** Parent claude lancé par l'API, fini OK, session PARENT_SID (fichier présent), coût 0,1. */
async function parentRun(ticket: string): Promise<RunMeta> {
  addSession(PARENT_SID);
  process.env.FAKE_CLAUDE_SESSION_ID = PARENT_SID;
  process.env.FAKE_CLAUDE_COST = '0.1';
  try {
    const reply = await post('/api/runs', { actionId: 'agent', params: { ticket } });
    assert.equal(reply.status, 202, reply.body);
    return await waitFinal(reply.json.id);
  } finally {
    delete process.env.FAKE_CLAUDE_SESSION_ID;
    delete process.env.FAKE_CLAUDE_COST;
  }
}

describe('POST /api/runs/:id/continue (AC-4)', () => {
  it('consigne par stdin du CLI, jamais en argument ; 202 ; chaîne visible ; parent hors de la boîte ; carte du brief inchangée', async () => {
    const parent = await parentRun('IDT-10');
    const detailBefore = await waitDetail(parent.id, (detail) => detail.continuable !== null);
    const inboxBefore = await send('/api/inbox');
    assert.ok(inboxBefore.json.items.some((item: any) => item.id === parent.id), 'parent dans la boîte avant la suite');
    assert.deepEqual(detailBefore.continuable, { ok: true });

    const prompt = 'Recopie ta ligne STATUT. {{now}} « été »';
    calls.length = 0;
    const reply = await post(`/api/runs/${parent.id}/continue`, { prompt });
    assert.equal(reply.status, 202, reply.body);
    assert.equal(calls.length, 1);
    assert.equal(calls[0]!.command, 'continue');
    const suite = await waitFinal(reply.json.id);
    assert.equal(suite.parentRunId, parent.id);
    assert.equal(suite.rootRunId, parent.id);
    assert.ok(readFileSync(path.join(root, 'stdin.txt'), 'utf8').endsWith(`\n\n${prompt}`), 'consigne intacte sur stdin');
    const args = JSON.parse(readFileSync(path.join(root, 'args.json'), 'utf8')) as string[];
    assert.ok(!args.some((arg) => arg.includes('Recopie')), 'consigne jamais en argument de claude');

    const suiteDetail = await waitDetail(suite.id, (detail) => detail.status !== 'EN_COURS');
    assert.equal(suiteDetail.parent.id, parent.id);
    assert.equal(suiteDetail.rootRunId, parent.id);
    assert.equal(suiteDetail.parentMissing, false);
    const parentDetail = await waitDetail(parent.id, (detail) => detail.children.length === 1);
    assert.equal(parentDetail.children[0].id, suite.id);
    assert.equal(parentDetail.childrenCount, 1);

    const inbox = await send('/api/inbox');
    assert.ok(!inbox.json.items.some((item: any) => item.id === parent.id), 'un run qui a une suite sort de la boîte');
    const runs = await send('/api/runs');
    const summary = runs.json.items.find((item: any) => item.id === suite.id);
    assert.equal(summary.rootRunId, parent.id);
    assert.equal('continuable' in summary, false, 'continuable seulement dans le détail');

    const actions = await send('/api/actions');
    const brief = actions.json.items.find((item: any) => item.id === 'brief');
    assert.equal(brief.stateRun.id, parent.id, 'une suite n’est jamais une lecture d’état');
  });

  it('préconditions → 409 { error, code, reason } sans spawn ; entrée héritée → 409 ; id inconnu → 404', async () => {
    const parent = await parentRun('IDT-11');
    await waitDetail(parent.id, (value) => value.continuable !== null);
    rmSync(path.join(config, 'projects', 'C--work', `${PARENT_SID}.jsonl`));
    calls.length = 0;
    const missing = await post(`/api/runs/${parent.id}/continue`, { prompt: 'x' });
    assert.equal(missing.status, 409);
    assert.equal(missing.json.code, 'session-missing');
    assert.match(missing.json.reason, /session claude introuvable/);
    const detail = (await send(`/api/runs/${parent.id}`)).json;
    assert.equal(detail.continuable.ok, false);
    assert.equal(detail.continuable.code, 'session-missing');
    const legacyId = (await send('/api/runs')).json.items.find((item: any) => item.legacy)?.id;
    assert.ok(legacyId);
    const legacy = await post(`/api/runs/${encodeURIComponent(legacyId)}/continue`, { prompt: 'x' });
    assert.equal(legacy.status, 409);
    assert.match(legacy.json.reason, /entrée héritée/);
    assert.equal((await post('/api/runs/20261109-000000-agent-0000/continue', { prompt: 'x' })).status, 404);
    assert.equal(calls.length, 0);
    addSession(PARENT_SID);
  });

  it('corps : 415, 400 (champ inconnu, vide, espaces, NUL, mal formé), 413 au-delà de 64 Ko ; 64 Ko échappés passent la limite du corps', async () => {
    const parent = await parentRun('IDT-12');
    const target = `/api/runs/${parent.id}/continue`;
    calls.length = 0;
    assert.equal((await post(target, { prompt: 'x' }, { 'x-agenticos': '1', 'content-type': 'text/plain' })).status, 415);
    for (const body of [{ prompt: 'x', extra: 1 }, { prompt: '' }, { prompt: '  \n ' }, { prompt: 'a\u0000b' }, { prompt: 3 }, []]) {
      assert.equal((await post(target, body)).status, 400, JSON.stringify(body));
    }
    assert.equal((await post(target, '{"prompt":"\\ud800"}')).status, 400);
    // Corps en Windows-1252 (« é » = 0xE9) : refusé, jamais transformé en U+FFFD.
    const latin1 = await new Promise<Reply>((resolve, reject) => {
      const req = request({
        host: '127.0.0.1', port: server.port, path: target, method: 'POST',
        headers: { host: `127.0.0.1:${server.port}`, ...WRITE },
      }, (res) => {
        let text = '';
        res.on('data', (chunk) => (text += chunk));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body: text, json: JSON.parse(text) }));
      });
      req.on('error', reject);
      req.end(Buffer.from([...Buffer.from('{"prompt":"pr'), 0xe9, ...Buffer.from('c"}')]));
    });
    assert.equal(latin1.status, 400);
    assert.match(latin1.json.error, /UTF-8 invalide/);
    assert.equal((await post(target, { prompt: 'é'.repeat(32 * 1024 + 1) })).status, 413);
    assert.equal(calls.length, 0);
    // 64 Ko pile de guillemets échappés (≈ 128 Ko de JSON) : sous la limite du corps et de la consigne.
    launcher = async () => ({ ok: false, status: 503, error: 'simulé' });
    try {
      const big = await post(target, { prompt: '"'.repeat(64 * 1024) });
      assert.equal(big.status, 503);
      assert.equal(calls.length, 1);
    } finally {
      launcher = (req) => launchByCli(req);
    }
  });

  it('garde : sans X-AgenticOS ou avec une Origin étrangère → 403 sur continue et replay', async () => {
    const parent = await parentRun('IDT-13');
    for (const route of ['continue', 'replay']) {
      const target = `/api/runs/${parent.id}/${route}`;
      assert.equal((await post(target, { prompt: 'x' }, { 'content-type': 'application/json' })).status, 403);
      assert.equal((await post(target, { prompt: 'x' }, { ...WRITE, origin: 'http://evil.example' })).status, 403);
    }
  });

  it('arguments du CLI continue : id après `--`, consigne absente', () => {
    const args = cliArgs({ command: 'continue', runId: '-x', prompt: 'secret', registryFile: 'r.yaml' }, 'cli.ts');
    assert.deepEqual(args, ['cli.ts', 'continue', '--detach', '--registry', 'r.yaml', '--', '-x']);
  });

  it('code 2 du CLI continue → 409 { error, reason } ; code 4 → 409 { runId }', () => {
    const refused = translateCliExit({ code: 2, signal: null, stdout: '', stderr: 'Continuer impossible : session claude introuvable\n', timedOut: false, spawnError: null }, 'continue');
    assert.deepEqual(refused, { ok: false, status: 409, error: 'continuation impossible', reason: 'session claude introuvable' });
    const duplicate = translateCliExit({ code: 4, signal: null, stdout: 'Doublon 20261109-x\n', stderr: '', timedOut: false, spawnError: null }, 'continue');
    assert.equal(duplicate.ok, false);
    assert.equal(!duplicate.ok && duplicate.runId, '20261109-x');
  });

  it('CLI qui sort sans lire son stdin : EPIPE ignoré, le serveur reste debout', async () => {
    const cli = path.join(root, 'cli-sort-tot.mjs');
    writeFileSync(cli, "process.stderr.write('Continuer impossible : précondition simulée\\n'); process.exit(2);\n");
    const result = await launchByCli({ command: 'continue', runId: 'x', prompt: 'y'.repeat(1024 * 1024), registryFile }, { cliPath: cli });
    assert.deepEqual(result, { ok: false, status: 409, error: 'continuation impossible', reason: 'précondition simulée' });
    assert.equal((await send('/api/health')).status, 200);
  });
});

describe('RunIndex : liens de chaîne (AC-4)', () => {
  it('ingestion d’une suite → `updated` pour le parent, compteur et racine ; parent arrivé après sa suite compté aussi', async () => {
    const dir = mkdtempSync(path.join(root, 'index-'));
    const saved = process.env.AGENTICOS_RUNS_DIR;
    process.env.AGENTICOS_RUNS_DIR = dir;
    const { RunIndex } = await import('../src/server/index.ts');
    const index = new RunIndex({ watch: false });
    try {
      const base = {
        schemaVersion: 1, actionId: 'agent', provider: 'P', runner: 'claude', params: {}, action: { label: 'A', cwd: root, params: [] },
        invocation: { argv: [], cwd: root, detached: true }, status: 'OK', cause: null, createdAt: new Date().toISOString(),
        startedAt: null, endedAt: null, durationMs: null, exitCode: 0, pid: null, childPid: null, costUsd: null, sessionId: null,
        parentRunId: null, permissionDenials: null, outputs: null,
      };
      const write = (id: string, patch: Record<string, unknown>) => {
        mkdirSync(path.join(dir, id));
        writeFileSync(path.join(dir, id, 'meta.json'), JSON.stringify({ ...base, id, ...patch }));
      };
      write('20261109-100000-agent-0001', {});
      // Petite-fille sans rootRunId : la racine se retrouve par remontée.
      write('20261109-100002-agent-0003', { parentRunId: '20261109-100001-agent-0002' });
      index.start();
      const updated: string[] = [];
      index.on('updated', (id) => updated.push(id));
      write('20261109-100001-agent-0002', { parentRunId: '20261109-100000-agent-0001', rootRunId: '20261109-100000-agent-0001' });
      index.ingest('20261109-100001-agent-0002');
      assert.ok(updated.includes('20261109-100000-agent-0001'), 'updated émis pour le parent');
      assert.equal(index.get('20261109-100000-agent-0001')!.childrenCount, 1);
      assert.equal(index.get('20261109-100001-agent-0002')!.childrenCount, 1, 'parent arrivé après sa suite');
      assert.equal(index.rootOf('20261109-100002-agent-0003'), '20261109-100000-agent-0001');
      assert.deepEqual(index.childrenOf('20261109-100000-agent-0001').map((entry) => entry.folder), ['20261109-100001-agent-0002']);
      // Cycle forgé : la remontée s'arrête.
      write('20261109-100003-agent-0004', { parentRunId: '20261109-100004-agent-0005' });
      write('20261109-100004-agent-0005', { parentRunId: '20261109-100003-agent-0004' });
      index.rescan();
      assert.ok(index.rootOf('20261109-100003-agent-0004'));
    } finally {
      index.stop();
      if (saved === undefined) delete process.env.AGENTICOS_RUNS_DIR;
      else process.env.AGENTICOS_RUNS_DIR = saved;
    }
  });
});

describe('POST /api/runs/:id/replay (AC-3, AC-4)', () => {
  it('run script fini → 202, mêmes params, replayOf ; l’original reste dans la boîte et liste ses relances', async () => {
    const first = await post('/api/runs', { actionId: 'echo', params: { mot: 'un' } });
    assert.equal(first.status, 202, first.body);
    const original = await waitFinal(first.json.id);
    calls.length = 0;
    const reply = await post(`/api/runs/${original.id}/replay`);
    assert.equal(reply.status, 202, reply.body);
    assert.equal(calls[0]!.command, undefined);
    const replay = await waitFinal(reply.json.id);
    assert.equal(replay.replayOf, original.id);
    assert.deepEqual(replay.params, original.params);
    assert.equal(replay.parentRunId, null);
    const detail = await waitDetail(original.id, (value) => value.replays.length === 1);
    assert.equal(detail.replays[0].id, replay.id);
    const replayDetail = await waitDetail(replay.id, (value) => value.replayOfRef !== null);
    assert.equal(replayDetail.replayOfRef.id, original.id);
    const inbox = await send('/api/inbox');
    assert.ok(inbox.json.items.some((item: any) => item.id === original.id), 'une relance ne fait pas sortir l’original');
  });

  it('registre modifié : la relance exécute les nouveaux arguments, l’original garde son instantané', async () => {
    const first = await post('/api/runs', { actionId: 'audit' });
    const original = await waitFinal(first.json.id);
    const before = readFileSync(registryFile, 'utf8');
    // Le serveur garde son registre chargé ; le CLI relit le fichier : l'instantané de la relance porte les nouveaux arguments.
    writeFileSync(registryFile, before.replace('args: [' + JSON.stringify(path.join(root, 'echo.mjs')) + ', audit]', 'args: [' + JSON.stringify(path.join(root, 'echo.mjs')) + ', audit-v2]'));
    try {
      const reply = await post(`/api/runs/${original.id}/replay`);
      assert.equal(reply.status, 202, reply.body);
      const replay = await waitFinal(reply.json.id);
      assert.deepEqual((replay.action as { args: string[] }).args.at(-1), 'audit-v2');
      assert.deepEqual((metaOf(original.id).action as { args: string[] }).args.at(-1), 'audit');
      assert.match(replay.cause ?? '', /audit-v2/);
    } finally {
      writeFileSync(registryFile, before);
    }
  });

  it('entrée héritée finie → rejouée sans paramètre ; routine en cours dans le journal → 409 ; cloud-trigger → 422 ; inconnu → 404', async () => {
    const items = (await send('/api/runs')).json.items as any[];
    const hygiene = items.find((item) => item.legacy && item.actionId === 'audit');
    assert.ok(hygiene, 'entrée héritée hygiene visible');
    const reply = await post(`/api/runs/${encodeURIComponent(hygiene.id)}/replay`);
    assert.equal(reply.status, 202, reply.body);
    const replay = await waitFinal(reply.json.id);
    assert.equal(replay.replayOf, hygiene.id);
    assert.deepEqual(replay.params, {});

    const graphe = items.find((item) => item.legacy && item.actionId === 'graphe' && item.status === 'OK');
    assert.ok(graphe, 'entrée héritée graphe finie visible');
    calls.length = 0;
    const running = await post(`/api/runs/${encodeURIComponent(graphe.id)}/replay`);
    assert.equal(running.status, 409);
    assert.match(running.json.error, /routine en cours dans le journal/);
    const open = items.find((item) => item.legacy && item.actionId === 'graphe' && item.status === 'EN_COURS');
    assert.equal((await post(`/api/runs/${encodeURIComponent(open.id)}/replay`)).status, 409);
    assert.equal((await post('/api/runs/20261109-000000-x-0000/replay')).status, 404);
    assert.equal(calls.length, 0);
  });

  it('paramètre devenu invalide → 400 ; action retirée → 409 ; run en cours → 409', async () => {
    const parent = await parentRun('IDT-14');
    // Faux run fini dont le paramètre n'est plus déclaré, et faux run d'une action absente du registre.
    const fake = (suffix: string, patch: Partial<RunMeta>) => {
      const id = `${parent.id.slice(0, 15)}-fab-${suffix}`;
      mkdirSync(path.join(runsDir, id));
      writeFileSync(path.join(runsDir, id, 'meta.json'), JSON.stringify({ ...parent, id, ...patch }));
      return id;
    };
    const stale = fake('stale', { params: { ticket: 'IDT-14', ancien: 'x' } });
    const gone = fake('gone', { actionId: 'retiree' });
    const now = new Date().toISOString();
    const busy = fake('busy', { status: 'EN_COURS', pid: process.pid, startedAt: now, createdAt: now, endedAt: null });
    for (const id of [stale, gone, busy]) await waitDetail(id, () => true);
    calls.length = 0;
    const invalid = await post(`/api/runs/${stale}/replay`);
    assert.equal(invalid.status, 400);
    assert.match(invalid.json.error, /paramètre inconnu/);
    assert.equal((await post(`/api/runs/${gone}/replay`)).status, 409);
    const running = await post(`/api/runs/${busy}/replay`);
    assert.equal(running.status, 409);
    assert.match(running.json.error, /run en cours/);
    assert.equal(calls.length, 0);
  });
});
