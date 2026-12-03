// Échelle d'autonomie côté serveur (#44, ADR-0047) : état calculé à la lecture (`buildAutonomyView`), routes
// GET /api/autonomy et POST /api/autonomy/..., arguments du CLI, erreur de santé, et un passage par le vrai CLI.

import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import { loadRegistry } from '../src/registry/load.ts';
import { buildAutonomyView, streakOf } from '../src/server/autonomy.ts';
import type { AutonomyRunInput } from '../src/server/autonomy.ts';
import { createApp } from '../src/server/app.ts';
import type { IndexReader } from '../src/server/app.ts';
import { cliArgs, launchByCli, translateCliExit } from '../src/server/launcher.ts';
import type { LaunchRequest, LaunchResult, Launcher } from '../src/server/launcher.ts';
import { MarksStore } from '../src/server/marks.ts';
import { SearchIndex } from '../src/server/search.ts';
import type { AutonomyRead } from '../src/autonomy/file.ts';
import type { QualityMark } from '../src/quality/mark.ts';

const TOOL = 'mcp__srv__createJiraIssue';
const TOOL2 = 'mcp__srv__editJiraIssue';
const NOW = Date.parse('2026-12-02T12:00:00.000Z');

const mark = (verdict: QualityMark['verdict'], at: string): QualityMark => ({ verdict, geste: 'repondre', at });
const run = (id: string, over: Partial<AutonomyRunInput> = {}): AutonomyRunInput => ({
  id, actionId: 'spec', createdAt: '2026-12-01T10:00:00.000Z', quality: null, auto: false, ...over,
});
const fileRead = (actions: Record<string, unknown>, pause: unknown = null): AutonomyRead =>
  ({ state: 'ok', file: { schemaVersion: 1, pause, actions }, warnings: [] }) as AutonomyRead;

describe('buildAutonomyView (pur)', () => {
  const actions = [{ id: 'spec', proposableTools: [TOOL, TOOL2] }, { id: 'autre', proposableTools: [] }];

  it('action absente du fichier : après 5, aucun accord, série calculée comme /api/quality', () => {
    const runs = [
      run('r1', { quality: mark('retouche', '2026-11-28T10:00:00.000Z') }),
      run('r2', { quality: mark('tel-quel', '2026-11-29T10:00:00.000Z') }),
      run('r3', { quality: mark('tel-quel', '2026-11-30T10:00:00.000Z') }),
    ];
    const view = buildAutonomyView({ read: { state: 'absent', file: { schemaVersion: 1, pause: null, actions: {} }, warnings: [] }, actions, runs, now: NOW });
    assert.equal(view.readable, true);
    assert.equal(view.actions.spec!.niveau, 'apres-5');
    assert.equal(view.actions.spec!.effectif, false);
    assert.equal(view.actions.spec!.streak, 2);
    assert.deepEqual(view.actions.spec!.accords.map((g) => [g.outil, g.accorde, g.proposable]), [[TOOL, false, true], [TOOL2, false, true]]);
    assert.equal(view.activeCount, 0);
  });

  it('automatique effectif, accord sur un outil retiré du manifeste signalé non proposable', () => {
    const read = fileRead({ spec: { niveau: 'automatique', depuis: '2026-12-01T00:00:00.000Z', accords: [{ outil: 'mcp__srv__gone', at: '2026-12-01T01:00:00.000Z' }] } });
    const view = buildAutonomyView({ read, actions, runs: [], now: NOW });
    const spec = view.actions.spec!;
    assert.equal(spec.effectif, true);
    assert.equal(view.activeCount, 1);
    const gone = spec.accords.find((g) => g.outil === 'mcp__srv__gone')!;
    assert.deepEqual([gone.accorde, gone.proposable], [true, false]);
  });

  it('deux écarts d’affilée après le passage en automatique : suspendue, pas effective', () => {
    const read = fileRead({ spec: { niveau: 'automatique', depuis: '2026-12-01T00:00:00.000Z', accords: [] } });
    const runs = [
      run('r1', { quality: mark('rejete', '2026-12-01T10:00:00.000Z') }),
      run('r2', { quality: mark('retouche', '2026-12-01T11:00:00.000Z') }),
    ];
    const spec = buildAutonomyView({ read, actions, runs, now: NOW }).actions.spec!;
    assert.equal(spec.effectif, false);
    assert.deepEqual(spec.suspendue, { at: '2026-12-01T11:00:00.000Z', runIds: ['r1', 'r2'] });
  });

  it('gestes automatiques : 30 jours par action, aujourd’hui pour toutes ; pause relayée, rien d’actif', () => {
    const read = fileRead({ spec: { niveau: 'automatique', depuis: '2026-11-01T00:00:00.000Z', accords: [] } }, { active: true, at: '2026-12-02T09:00:00.000Z' });
    const runs = [
      run('a1', { auto: true, createdAt: new Date(NOW - 3600_000).toISOString() }),
      run('a2', { auto: true, createdAt: '2026-11-20T10:00:00.000Z' }),
      run('a3', { auto: true, createdAt: '2026-10-01T10:00:00.000Z' }),
    ];
    const view = buildAutonomyView({ read, actions, runs, now: NOW });
    assert.equal(view.actions.spec!.gestes30, 2);
    assert.equal(view.gestesToday, 1);
    assert.deepEqual(view.pause, { active: true, at: '2026-12-02T09:00:00.000Z' });
    assert.equal(view.actions.spec!.effectif, false);
    assert.equal(view.activeCount, 0);
  });

  it('fichier illisible : rien d’automatique, erreur rendue', () => {
    const view = buildAutonomyView({ read: { state: 'invalid', error: 'JSON illisible' }, actions, runs: [], now: NOW });
    assert.equal(view.readable, false);
    assert.equal(view.error, 'JSON illisible');
    assert.equal(view.actions.spec!.effectif, false);
  });

  it('streakOf trie par date de marque, pas par ordre d’arrivée', () => {
    assert.equal(streakOf([
      { runId: 'b', mark: mark('tel-quel', '2026-12-01T12:00:00.000Z') },
      { runId: 'a', mark: mark('rejete', '2026-12-01T13:00:00.000Z') },
    ]), 0);
  });
});

describe('cliArgs et traduction de `agenticos autonomie`', () => {
  it('niveau, accord, retrait : option collée, registre, puis `--` et l’id', () => {
    assert.deepEqual(cliArgs({ command: 'autonomy', actionId: 'spec', niveau: 'automatique', registryFile: 'r.yaml' }, 'cli.ts'),
      ['cli.ts', 'autonomie', '--niveau=automatique', '--registry', 'r.yaml', '--', 'spec']);
    assert.deepEqual(cliArgs({ command: 'autonomy', actionId: 'spec', accorder: TOOL, registryFile: 'r.yaml' }, 'cli.ts'),
      ['cli.ts', 'autonomie', `--accorder=${TOOL}`, '--registry', 'r.yaml', '--', 'spec']);
    assert.deepEqual(cliArgs({ command: 'autonomy', pause: false, registryFile: 'r.yaml' }, 'cli.ts'),
      ['cli.ts', 'autonomie', '--pause=off', '--registry', 'r.yaml']);
  });
  it('code 2 « Autonomie impossible : » → 409 cli-refused avec la raison ; autre code 2 → 400', () => {
    const base = { signal: null, stdout: '', timedOut: false, spawnError: null };
    assert.deepEqual(translateCliExit({ ...base, code: 2, stderr: 'Autonomie impossible : outil absent\n' }, 'autonomy'),
      { ok: false, status: 409, error: 'réglage refusé', code: 'cli-refused', reason: 'outil absent' });
    assert.equal((translateCliExit({ ...base, code: 2, stderr: 'option inconnue' }, 'autonomy') as { status: number }).status, 400);
    assert.deepEqual(translateCliExit({ ...base, code: 0, stderr: '' }, 'autonomy'), { ok: true, id: 'autonomie' });
  });
});

describe('routes /api/autonomy', () => {
  let root: string;
  let registryFile: string;
  let calls: LaunchRequest[];
  let launcher: Launcher;
  let savedState: string | undefined;
  const HOST = { host: '127.0.0.1:1' };
  const POST_HEADERS = { ...HOST, 'content-type': 'application/json', 'x-agenticos': '1' };

  before(() => {
    root = mkdtempSync(path.join(tmpdir(), 'agenticos-autonomy-route-'));
    registryFile = path.join(root, 'actions.yaml');
    writeFileSync(registryFile, [
      'provider: Test',
      'actions:',
      `  - { id: spec, label: Spec, runner: claude, prompt: "x", proposable_tools: [${TOOL}] }`,
      `  - { id: script-a, label: Script, runner: script, command: ${JSON.stringify(process.execPath)}, args: ["-v"] }`,
    ].join('\n'), 'utf8');
    writeFileSync(path.join(root, 'x.ps1'), 'Write-Output ok', 'utf8');
    savedState = process.env.AGENTICOS_STATE_DIR;
    process.env.AGENTICOS_STATE_DIR = root;
  });
  after(() => {
    if (savedState === undefined) delete process.env.AGENTICOS_STATE_DIR; else process.env.AGENTICOS_STATE_DIR = savedState;
    rmSync(root, { recursive: true, force: true });
  });
  beforeEach(() => {
    calls = [];
    launcher = async (request) => { calls.push(request); return { ok: true, id: 'autonomie' } as LaunchResult; };
    rmSync(path.join(root, 'autonomie.json'), { force: true });
  });
  afterEach(() => rmSync(path.join(root, 'autonomie.json'), { force: true }));

  const makeApp = (launch: Launcher = (request) => launcher(request)) => {
    const registry = loadRegistry(registryFile);
    const index = { list: () => [], get: () => undefined, report: () => null, errors: () => [], epoch: 1, startedAt: 0 } as unknown as IndexReader;
    return createApp({
      index, marks: new MarksStore({ index: { get: () => undefined, setMarks: () => {} } }), search: new SearchIndex(), distDir: root, getPort: () => 1,
      registry: { actions: registry.actions, journeys: [] }, registryFile, launch,
    });
  };
  const post = async (app: ReturnType<typeof makeApp>, url: string, body: unknown) => {
    const res = await app.request(url, { method: 'POST', headers: POST_HEADERS, body: typeof body === 'string' ? body : JSON.stringify(body) });
    return { status: res.status, json: (await res.json()) as any };
  };

  it('GET : état de chaque action claude, rien pour une action script', async () => {
    const res = await makeApp().request('/api/autonomy', { headers: HOST });
    assert.equal(res.status, 200);
    const body = (await res.json()) as any;
    assert.equal(body.readable, true);
    assert.deepEqual(Object.keys(body.actions), ['spec']);
    assert.equal(body.actions.spec.niveau, 'apres-5');
    // Départs de déclencheur du jour et plafond (#45, ADR-0050) ; plafond par défaut de la configuration : 10.
    assert.deepEqual(body.declenches, { today: 0, cap: 10 });
  });

  it('POST niveau : lance `autonomie` avec le niveau et le registre du serveur, rend l’état relu', async () => {
    const res = await post(makeApp(), '/api/autonomy/spec', { niveau: 'automatique' });
    assert.equal(res.status, 200, JSON.stringify(res.json));
    assert.deepEqual(calls, [{ command: 'autonomy', actionId: 'spec', niveau: 'automatique', registryFile }]);
    assert.equal(res.json.actions.spec.niveau, 'apres-5', 'le double du CLI n’écrit rien : l’état relu est celui du fichier');
  });

  it('POST accorder et retirer : outil au format MCP seulement', async () => {
    assert.equal((await post(makeApp(), '/api/autonomy/spec', { accorder: TOOL })).status, 200);
    assert.deepEqual(calls[0], { command: 'autonomy', actionId: 'spec', accorder: TOOL, registryFile });
    assert.equal((await post(makeApp(), '/api/autonomy/spec', { retirer: TOOL })).status, 200);
    assert.deepEqual(calls[1], { command: 'autonomy', actionId: 'spec', retirer: TOOL, registryFile });
    assert.equal((await post(makeApp(), '/api/autonomy/spec', { accorder: 'Bash(*)' })).status, 400);
    assert.equal((await post(makeApp(), '/api/autonomy/spec', { accorder: '--registry=x' })).status, 400);
    assert.equal(calls.length, 2);
  });

  it('refus du serveur sans lancer : niveau inconnu, deux clés, action inconnue, action script, id mal formé', async () => {
    assert.equal((await post(makeApp(), '/api/autonomy/spec', { niveau: 'toujours' })).status, 400);
    assert.equal((await post(makeApp(), '/api/autonomy/spec', { niveau: 'demander', accorder: TOOL })).status, 400);
    assert.equal((await post(makeApp(), '/api/autonomy/inconnue', { niveau: 'demander' })).status, 404);
    assert.equal((await post(makeApp(), '/api/autonomy/script-a', { niveau: 'demander' })).status, 409);
    assert.equal((await post(makeApp(), '/api/autonomy/Spec_X', { niveau: 'demander' })).status, 400);
    assert.equal(calls.length, 0);
  });

  it('pause : { active } seul, route prioritaire sur un id d’action', async () => {
    assert.equal((await post(makeApp(), '/api/autonomy/pause', { active: true })).status, 200);
    assert.deepEqual(calls, [{ command: 'autonomy', pause: true, registryFile }]);
    assert.equal((await post(makeApp(), '/api/autonomy/pause', { active: 'oui' })).status, 400);
  });

  it('un réglage réussi diffuse `autonomy` sur le flux SSE ; un refus ne diffuse rien', async () => {
    let notified = 0;
    const hub = { notifyAutonomy: () => { notified += 1; } };
    const registry = loadRegistry(registryFile);
    const index = { list: () => [], get: () => undefined, report: () => null, errors: () => [], epoch: 1, startedAt: 0 } as unknown as IndexReader;
    const app = createApp({
      index, marks: new MarksStore({ index: { get: () => undefined, setMarks: () => {} } }), search: new SearchIndex(), distDir: root, getPort: () => 1,
      registry: { actions: registry.actions, journeys: [] }, registryFile, launch: (request) => launcher(request),
      events: () => hub as unknown as import('../src/server/events.ts').EventHub,
    });
    assert.equal((await post(app, '/api/autonomy/pause', { active: true })).status, 200);
    assert.equal(notified, 1, 'pause');
    assert.equal((await post(app, '/api/autonomy/spec', { niveau: 'automatique' })).status, 200);
    assert.equal(notified, 2, 'niveau');
    launcher = async () => ({ ok: false, status: 409, error: 'refusé' });
    assert.equal((await post(app, '/api/autonomy/pause', { active: false })).status, 409);
    assert.equal((await post(app, '/api/autonomy/pause', { active: 'oui' })).status, 400);
    assert.equal(notified, 2, 'refus : rien diffusé');
  });

  it('refus motivé du CLI relayé en 409 avec sa raison', async () => {
    launcher = async () => ({ ok: false, status: 409, error: 'réglage refusé', code: 'cli-refused', reason: 'outil absent' });
    const res = await post(makeApp(), '/api/autonomy/spec', { accorder: TOOL });
    assert.equal(res.status, 409);
    assert.equal(res.json.reason, 'outil absent');
  });

  it('écriture sans en-tête du dashboard refusée (garde du serveur)', async () => {
    const res = await makeApp().request('/api/autonomy/spec', { method: 'POST', headers: { ...HOST, 'content-type': 'application/json' }, body: '{"niveau":"automatique"}' });
    assert.notEqual(res.status, 200);
    assert.equal(calls.length, 0);
  });

  it('autonomie.json illisible : erreur `autonomie` dans /api/health, readable false', async () => {
    writeFileSync(path.join(root, 'autonomie.json'), '{ pas du json', 'utf8');
    const app = makeApp();
    const health = (await (await app.request('/api/health', { headers: HOST })).json()) as any;
    assert.ok(health.errors.some((e: { id: string }) => e.id === 'autonomie'), JSON.stringify(health.errors));
    const state = (await (await app.request('/api/autonomy', { headers: HOST })).json()) as any;
    assert.equal(state.readable, false);
  });

  it('entrée mal formée : avertissement dans la santé ; le vrai CLI refuse d’écrire, fichier intact', async () => {
    const config = path.join(root, 'config.yaml');
    writeFileSync(config, '', 'utf8');
    const savedConfig = process.env.AGENTICOS_CONFIG;
    process.env.AGENTICOS_CONFIG = config;
    const text = JSON.stringify({ schemaVersion: 1, pause: null, actions: { spec: { niveau: 'toujours' } } });
    writeFileSync(path.join(root, 'autonomie.json'), text, 'utf8');
    try {
      const app = makeApp((request) => launchByCli(request));
      const health = (await (await app.request('/api/health', { headers: HOST })).json()) as any;
      assert.ok(health.errors.some((e: { id: string; level?: string }) => e.id.startsWith('autonomie:') && e.level === 'warning'), JSON.stringify(health.errors));
      const res = await post(app, '/api/autonomy/spec', { niveau: 'automatique' });
      assert.equal(res.status, 409, JSON.stringify(res.json));
      assert.match(res.json.reason, /entrée de spec ignorée/);
      assert.equal(readFileSync(path.join(root, 'autonomie.json'), 'utf8'), text);
    } finally {
      if (savedConfig === undefined) delete process.env.AGENTICOS_CONFIG; else process.env.AGENTICOS_CONFIG = savedConfig;
    }
  });

  it('bout en bout par le vrai CLI : le niveau s’écrit dans autonomie.json', async () => {
    const config = path.join(root, 'config.yaml');
    writeFileSync(config, '', 'utf8');
    const savedConfig = process.env.AGENTICOS_CONFIG;
    process.env.AGENTICOS_CONFIG = config;
    try {
      const res = await post(makeApp((request) => launchByCli(request)), '/api/autonomy/spec', { niveau: 'automatique' });
      assert.equal(res.status, 200, JSON.stringify(res.json));
      assert.equal(res.json.actions.spec.niveau, 'automatique');
      assert.equal(res.json.actions.spec.effectif, true);
      const written = JSON.parse(readFileSync(path.join(root, 'autonomie.json'), 'utf8'));
      assert.equal(written.actions.spec.niveau, 'automatique');
    } finally {
      if (savedConfig === undefined) delete process.env.AGENTICOS_CONFIG; else process.env.AGENTICOS_CONFIG = savedConfig;
    }
  });
});
