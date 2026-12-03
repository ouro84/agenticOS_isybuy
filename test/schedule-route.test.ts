// Planification côté serveur (#75, ADR-0051) : vue `planningView` (pure), arguments du CLI, traduction des sorties,
// route POST /api/schedule/:actionId et `planning` dans /api/actions. Aucun test n'écrit dans le Planificateur :
// le lanceur est un double, le lecteur un double.

import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, beforeEach, describe, it } from 'node:test';
import { loadRegistry } from '../src/registry/load.ts';
import { createApp } from '../src/server/app.ts';
import type { IndexReader } from '../src/server/app.ts';
import { cliArgs, translateCliExit } from '../src/server/launcher.ts';
import type { LaunchRequest, LaunchResult, Launcher } from '../src/server/launcher.ts';
import { MarksStore } from '../src/server/marks.ts';
import { SearchIndex } from '../src/server/search.ts';
import { parseTasks, planningView, taskFor } from '../src/server/schedule.ts';
import type { PlanningContext, ScheduledTask, ScheduleSnapshot } from '../src/server/schedule.ts';
import { buildTaskCommand } from '../src/schedule/command.ts';

const FOLDER = '\\AgenticOS\\';
const CTX: PlanningContext = { scheduleFolder: FOLDER, systemRoot: 'C:\\Windows', unavailable: null };
const NODE = 'C:\\Node\\node.exe';
const ROOT = 'C:\\Poste\\AgenticOS';

const task = (over: Partial<ScheduledTask> = {}): ScheduledTask => ({
  folder: FOLDER, name: 'simple', state: 'Ready', nextRunAt: null, lastRunAt: null, lastResult: 0, triggers: [], actions: [], ...over,
});

describe('planningView (pur)', () => {
  const simple = { id: 'simple', runner: 'claude' as const, params: [] };

  it('action cloud-trigger ou à paramètre obligatoire : non planifiable, raison, pas de tâche', () => {
    const cloud = planningView({ id: 'c', runner: 'cloud-trigger', params: [] }, [], CTX);
    assert.equal(cloud.planifiable, false);
    assert.ok(cloud.reason);
    assert.equal(cloud.task, null);
    const needs = planningView({ id: 'n', runner: 'claude', params: [{ name: 'texte', type: 'text', required: true }] } as never, [], CTX);
    assert.equal(needs.planifiable, false);
    assert.match(needs.reason!, /texte/);
  });

  it('aucune tâche : planifiable, pas de tâche, dossier d’écriture relayé', () => {
    const view = planningView(simple as never, [task({ name: 'autre' })], CTX);
    assert.equal(view.planifiable, true);
    assert.equal(view.task, null);
    assert.equal(view.scheduleFolder, FOLDER);
    assert.deepEqual(view.others, []);
  });

  const DAILY = { type: 'Daily', startBoundary: '2026-12-01T07:30:00', endBoundary: null, enabled: true, randomDelay: null, repetitionInterval: null, repetitionDuration: null, daysInterval: 1, weeksInterval: null, daysOfWeek: null };
  const command = (id: string) => {
    const built = buildTaskCommand({ systemRoot: 'C:\\Windows', nodePath: NODE, root: ROOT }, id, []);
    assert.ok(built.ok);
    return [{ execute: built.command.execute, arguments: built.command.arguments }];
  };

  it('tâche d’un autre dossier : lecture seule (héritée), reprenable quand sa commande a la forme `run <action>`', () => {
    const legacy = task({ folder: '\\AgentPO\\', triggers: [DAILY], actions: command('simple') });
    const view = planningView(simple as never, [legacy], CTX);
    assert.equal(view.task!.modifiable, false);
    assert.equal(view.task!.reason, 'heritee');
    assert.equal(view.task!.path, '\\AgentPO\\simple');
    assert.equal(view.task!.reprisable, true);
    const odd = planningView(simple as never, [task({ folder: '\\AgentPO\\', triggers: [DAILY], actions: [{ execute: 'x.exe', arguments: 'y' }] })], CTX);
    assert.equal(odd.task!.reprisable, false);
  });

  it('tâche écrite par l’OS dans scheduleFolder : modifiable, réglage reconnu', () => {
    const view = planningView(simple as never, [task({ triggers: [DAILY], actions: command('simple') })], CTX);
    assert.equal(view.task!.modifiable, true);
    assert.equal(view.task!.reason, null);
    assert.equal(view.task!.path, '\\AgenticOS\\simple');
    assert.equal(view.task!.enabled, true);
    assert.deepEqual(view.task!.frequency, { type: 'quotidien', heure: '07:30' });
  });

  it('déclencheur hors modèles dans scheduleFolder : lecture seule `hors-modeles`', () => {
    const view = planningView(simple as never, [task({ triggers: [{ ...DAILY, type: 'Logon' }], actions: command('simple') })], CTX);
    assert.equal(view.task!.modifiable, false);
    assert.equal(view.task!.reason, 'hors-modeles');
  });

  it('dossier de planification absent de taskFolders : message d’indisponibilité relayé', () => {
    const view = planningView(simple as never, [], { ...CTX, unavailable: 'scheduleFolder absent' });
    assert.equal(view.unavailable, 'scheduleFolder absent');
  });

  it('tâche désactivée : enabled faux', () => {
    const view = planningView(simple as never, [task({ state: 'Disabled' })], CTX);
    assert.equal(view.task!.enabled, false);
  });

  it('même nom dans un autre dossier : listé dans `others`', () => {
    const view = planningView(simple as never, [task(), task({ folder: '\\AgentPO\\' })], CTX);
    assert.deepEqual(view.others, ['\\AgentPO\\simple']);
  });
});

describe('cliArgs et traduction de `agenticos schedule`', () => {
  const base = { signal: null, stdout: '', timedOut: false, spawnError: null };

  it('set : modèle, options, paramètres, puis `--` et l’id', () => {
    assert.deepEqual(cliArgs({ command: 'schedule', actionId: 'a', op: 'set', frequency: { type: 'quotidien', heure: '07:30' }, params: [['dossier', 'x1']], registryFile: 'r.yaml' }, 'cli.ts'),
      ['cli.ts', 'schedule', 'set', '--modele=quotidien', '--heure=07:30', '--param=dossier=x1', '--registry', 'r.yaml', '--', 'a']);
    assert.deepEqual(cliArgs({ command: 'schedule', actionId: 'a', op: 'set', frequency: { type: 'hebdomadaire', heure: '09:00', jours: ['lun', 'jeu'], semaines: 2 }, params: [], registryFile: 'r.yaml' }, 'cli.ts'),
      ['cli.ts', 'schedule', 'set', '--modele=hebdomadaire', '--heure=09:00', '--jours=lun,jeu', '--semaines=2', '--registry', 'r.yaml', '--', 'a']);
    assert.deepEqual(cliArgs({ command: 'schedule', actionId: 'a', op: 'set', frequency: { type: 'toutes-les-n-heures', heures: 2, debut: '08:00', fin: '18:00', jours: 'ouvres' }, params: [], registryFile: 'r.yaml' }, 'cli.ts'),
      ['cli.ts', 'schedule', 'set', '--modele=toutes-les-n-heures', '--heures=2', '--debut=08:00', '--fin=18:00', '--jours=ouvres', '--registry', 'r.yaml', '--', 'a']);
  });

  it('enable, disable, delete, reprendre : sans option', () => {
    for (const op of ['enable', 'disable', 'delete', 'reprendre'] as const) {
      assert.deepEqual(cliArgs({ command: 'schedule', actionId: 'a', op, registryFile: 'r.yaml' }, 'cli.ts'), ['cli.ts', 'schedule', op, '--registry', 'r.yaml', '--', 'a']);
    }
  });

  it('code 0 → ok ; 2 + préfixe → 409 avec raison ; autre 2 → 400 ; 1 + préfixe → 503 avec raison ; reste → 503', () => {
    assert.deepEqual(translateCliExit({ ...base, code: 0, stderr: '' }, 'schedule'), { ok: true, id: 'planification' });
    assert.deepEqual(translateCliExit({ ...base, code: 2, stderr: 'Planification impossible : tâche héritée\n' }, 'schedule'),
      { ok: false, status: 409, error: 'planification refusée', code: 'cli-refused', reason: 'tâche héritée' });
    assert.equal((translateCliExit({ ...base, code: 2, stderr: 'option inconnue' }, 'schedule') as { status: number }).status, 400);
    const failed = translateCliExit({ ...base, code: 1, stderr: 'Planification impossible : écriture refusée\n' }, 'schedule') as { status: number; reason?: string };
    assert.equal(failed.status, 503);
    assert.equal(failed.reason, 'écriture refusée');
    assert.equal((translateCliExit({ ...base, code: 1, stderr: 'boum' }, 'schedule') as { status: number; reason?: string }).reason, undefined);
    assert.equal((translateCliExit({ ...base, code: 0, stderr: '', timedOut: true }, 'schedule') as { status: number }).status, 503);
  });
});

describe('route /api/schedule', () => {
  let root: string;
  let registryFile: string;
  let calls: LaunchRequest[];
  let launcher: Launcher;
  let refreshes: number;
  let tasks: ScheduledTask[];
  const HOST = { host: '127.0.0.1:1' };
  const POST_HEADERS = { ...HOST, 'content-type': 'application/json', 'x-agenticos': '1' };

  before(() => {
    root = mkdtempSync(path.join(tmpdir(), 'agenticos-schedule-route-'));
    registryFile = path.join(root, 'actions.yaml');
    writeFileSync(registryFile, [
      'provider: Test',
      'actions:',
      '  - { id: simple, label: Simple, runner: claude, prompt: x }',
      '  - { id: besoin, label: Besoin, runner: claude, prompt: x, params: [{ name: texte, type: text, required: true }] }',
      '  - { id: choix, label: Choix, runner: claude, prompt: x, params: [{ name: profil, type: string, pattern: "^[a-z]{1,10}$" }] }',
      '  - { id: nuage, label: Nuage, runner: cloud-trigger, trigger_id: trig_1 }',
      '',
    ].join('\n'), 'utf8');
  });
  after(() => rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  beforeEach(() => {
    calls = [];
    refreshes = 0;
    tasks = [];
    launcher = async (request) => { calls.push(request); return { ok: true, id: 'planification' } as LaunchResult; };
  });

  const makeApp = (withSchedule = true) => {
    const registry = loadRegistry(registryFile);
    const index = { list: () => [], get: () => undefined, report: () => null, errors: () => [], epoch: 1, startedAt: 0 } as unknown as IndexReader;
    const schedule = {
      current: (): ScheduleSnapshot => ({ tasks, readAt: Date.now(), error: null } as unknown as ScheduleSnapshot),
      healthErrors: () => [],
      refreshFresh: async () => { refreshes += 1; },
      folderList: [FOLDER] as readonly string[],
    };
    return createApp({
      index, marks: new MarksStore({ index: { get: () => undefined, setMarks: () => {} } }), search: new SearchIndex(), distDir: root, getPort: () => 1,
      registry: { actions: registry.actions, journeys: [] }, registryFile, launch: (request: LaunchRequest) => launcher(request),
      ...(withSchedule ? { schedule } : {}), scheduleFolder: FOLDER,
    } as never);
  };
  const post = async (app: ReturnType<typeof makeApp>, url: string, body: unknown) => {
    const res = await app.request(url, { method: 'POST', headers: POST_HEADERS, body: typeof body === 'string' ? body : JSON.stringify(body) });
    return { status: res.status, json: (await res.json()) as any };
  };
  const QUOTIDIEN = { type: 'quotidien', heure: '07:30' };

  it('set : lance `schedule` avec le modèle validé et le registre du serveur, relit le Planificateur, rend la planification', async () => {
    const res = await post(makeApp(), '/api/schedule/simple', { op: 'set', modele: QUOTIDIEN });
    assert.equal(res.status, 200, JSON.stringify(res.json));
    assert.deepEqual(calls, [{ command: 'schedule', actionId: 'simple', op: 'set', frequency: QUOTIDIEN, params: [], registryFile }]);
    assert.equal(refreshes, 1);
    assert.equal(res.json.planning.planifiable, true);
    assert.equal(res.json.planning.scheduleFolder, FOLDER);
  });

  it('set avec paramètre choisi : valeur validée par le motif du manifeste', async () => {
    const res = await post(makeApp(), '/api/schedule/choix', { op: 'set', modele: QUOTIDIEN, params: { profil: 'abc' } });
    assert.equal(res.status, 200, JSON.stringify(res.json));
    assert.deepEqual((calls[0] as { params: unknown }).params, [['profil', 'abc']]);
    assert.equal((await post(makeApp(), '/api/schedule/choix', { op: 'set', modele: QUOTIDIEN, params: { profil: 'AB C' } })).status, 400);
    assert.equal((await post(makeApp(), '/api/schedule/choix', { op: 'set', modele: QUOTIDIEN, params: { inconnu: 'x' } })).status, 400);
    assert.equal(calls.length, 1);
  });

  it('enable, disable, delete, reprendre : lancés sans option', async () => {
    for (const op of ['enable', 'disable', 'delete', 'reprendre']) {
      assert.equal((await post(makeApp(), '/api/schedule/simple', { op })).status, 200, op);
    }
    assert.deepEqual(calls.map((call) => (call as { op: string }).op), ['enable', 'disable', 'delete', 'reprendre']);
  });

  it('refus du serveur sans lancer : op inconnue, clé en trop, modèle invalide, action inconnue, id mal formé, non planifiable', async () => {
    const app = makeApp();
    assert.equal((await post(app, '/api/schedule/simple', { op: 'purge' })).status, 400);
    assert.equal((await post(app, '/api/schedule/simple', { op: 'enable', modele: QUOTIDIEN })).status, 400);
    assert.equal((await post(app, '/api/schedule/simple', { op: 'set', modele: { type: 'quotidien', heure: '25:99' } })).status, 400);
    assert.equal((await post(app, '/api/schedule/simple', { op: 'set' })).status, 400);
    assert.equal((await post(app, '/api/schedule/simple', { op: 'set', modele: QUOTIDIEN, extra: 1 })).status, 400);
    assert.equal((await post(app, '/api/schedule/inconnue', { op: 'enable' })).status, 404);
    assert.equal((await post(app, '/api/schedule/Simple_X', { op: 'enable' })).status, 400);
    assert.equal((await post(app, '/api/schedule/besoin', { op: 'enable' })).status, 409);
    assert.equal((await post(app, '/api/schedule/nuage', { op: 'enable' })).status, 409);
    assert.equal((await post(app, '/api/schedule/serveur', { op: 'enable' })).status, 404);
    assert.equal((await post(app, '/api/schedule/prune', { op: 'delete' })).status, 404);
    assert.equal((await post(app, '/api/schedule/simple', 'pas du json')).status, 400);
    assert.equal(calls.length, 0);
  });

  it('serveur sans lecteur du Planificateur : 503, rien lancé', async () => {
    assert.equal((await post(makeApp(false), '/api/schedule/simple', { op: 'enable' })).status, 503);
    assert.equal(calls.length, 0);
  });

  it('refus motivé du CLI relayé en 409 avec sa raison, et relecture quand même', async () => {
    launcher = async () => ({ ok: false, status: 409, error: 'planification refusée', code: 'cli-refused', reason: 'tâche héritée' });
    const res = await post(makeApp(), '/api/schedule/simple', { op: 'enable' });
    assert.equal(res.status, 409);
    assert.equal(res.json.reason, 'tâche héritée');
    assert.equal(res.json.code, 'cli-refused');
    assert.equal(refreshes, 1);
  });

  it('écriture sans l’en-tête du dashboard refusée', async () => {
    const res = await makeApp().request('/api/schedule/simple', { method: 'POST', headers: { ...HOST, 'content-type': 'application/json' }, body: '{"op":"enable"}' });
    assert.notEqual(res.status, 200);
    assert.equal(calls.length, 0);
  });

  it('corps trop long : 413', async () => {
    const res = await post(makeApp(), '/api/schedule/simple', JSON.stringify({ op: 'enable', pad: 'x'.repeat(5000) }));
    assert.equal(res.status, 413);
    assert.equal(calls.length, 0);
  });

  it('/api/actions : `planning` par action (null sans lecteur, raison si non planifiable)', async () => {
    const withReader = (await (await makeApp().request('/api/actions', { headers: HOST })).json()) as any;
    const byId = Object.fromEntries(withReader.items.map((item: any) => [item.id, item]));
    assert.equal(byId.simple.planning.planifiable, true);
    assert.equal(byId.besoin.planning.planifiable, false);
    assert.equal(byId.nuage.planning.planifiable, false);
    const without = (await (await makeApp(false).request('/api/actions', { headers: HOST })).json()) as any;
    assert.equal(without.items.find((item: any) => item.id === 'simple').planning, null);
  });
});

describe('planningView : tâche reconnue par sa commande, préférence pour scheduleFolder (sortie réelle capturée)', () => {
  const REAL = parseTasks(readFileSync(new URL('./fixtures/schedule/real-tasks.json', import.meta.url), 'utf8'));
  const REAL_CTX: PlanningContext = { scheduleFolder: FOLDER, systemRoot: 'C:\\WINDOWS', unavailable: null, nodePath: 'C:\\Program Files\\nodejs\\node.exe', root: 'C:\\Poste\\AgenticOS' };
  const pruneRuns = { id: 'prune-runs', runner: 'script' as const, params: [] };

  it('prune-runs : la tâche \\AgenticOS\\prune est la sienne, en lecture seule `autre-nom`, sans reprise', () => {
    const view = planningView(pruneRuns as never, REAL, REAL_CTX);
    assert.equal(view.task!.path, '\\AgenticOS\\prune');
    assert.equal(view.task!.modifiable, false);
    assert.equal(view.task!.reason, 'autre-nom');
    assert.equal(view.task!.detail, 'Planifiée par la tâche \\AgenticOS\\prune, gérée hors de la fiche.');
    assert.equal(view.task!.reprisable, false);
    assert.deepEqual(view.task!.frequency, { type: 'quotidien', heure: '03:00' });
    assert.deepEqual(view.others, []);
  });

  it('taskFor avec systemRoot : prune-runs trouve \\AgenticOS\\prune ; sans systemRoot, par le nom seul', () => {
    assert.equal(taskFor('prune-runs', REAL, 'C:\\WINDOWS')?.name, 'prune');
    assert.equal(taskFor('prune-runs', REAL), null);
  });

  it('tâche d’un autre dossier sous un autre nom : héritée, reprenable', () => {
    const renamed = REAL.map((t) => (t.name === 'veille' ? { ...t, name: 'veille-ancienne' } : t));
    const view = planningView({ id: 'veille', runner: 'claude', params: [] } as never, renamed, REAL_CTX);
    assert.equal(view.task!.path, '\\AgentPO\\veille-ancienne');
    assert.equal(view.task!.reason, 'heritee');
    assert.equal(view.task!.reprisable, true);
  });

  it('une tâche de scheduleFolder au nom de l’action passe avant celle d’un autre dossier, même désactivée (pas de reprise proposée)', () => {
    const mine: ScheduledTask = { ...structuredClone(REAL.find((t) => t.name === 'veille')!), folder: FOLDER, state: 'Disabled' };
    const view = planningView({ id: 'veille', runner: 'claude', params: [] } as never, [...REAL, mine], REAL_CTX);
    assert.equal(view.task!.path, '\\AgenticOS\\veille');
    assert.equal(view.task!.enabled, false);
    assert.equal(view.task!.reprisable, false);
    assert.deepEqual(view.others, ['\\AgentPO\\veille']);
  });

  it('commandForeign : node ou racine lus différents du poste donnent vrai, sans exposer les chemins ; identiques ou contexte inconnu, faux', () => {
    const same = planningView({ id: 'sante-connecteurs', runner: 'script', params: [] } as never, REAL, REAL_CTX);
    assert.equal(same.task!.commandForeign, false);
    const moved = planningView({ id: 'sante-connecteurs', runner: 'script', params: [] } as never, REAL, { ...REAL_CTX, nodePath: 'D:\\Neuf\\node.exe', root: 'D:\\Code' });
    assert.equal(moved.task!.commandForeign, true);
    assert.doesNotMatch(JSON.stringify(moved), /[A-Za-z]:\\/, 'aucun chemin de lecteur dans la vue');
    const unknown = planningView({ id: 'sante-connecteurs', runner: 'script', params: [] } as never, REAL, CTX);
    assert.equal(unknown.task!.commandForeign, false);
  });
});

describe('route /api/schedule : relecture en échec après une écriture réussie', () => {
  const FOLDER2 = '\\AgenticOS\\';
  const build = (refresh: () => Promise<boolean | void>) => {
    const root = mkdtempSync(path.join(tmpdir(), 'agenticos-schedule-stale-'));
    const registryFile = path.join(root, 'actions.yaml');
    writeFileSync(registryFile, 'provider: Test\nactions:\n  - { id: simple, label: Simple, runner: claude, prompt: x }\n', 'utf8');
    const registry = loadRegistry(registryFile);
    const index = { list: () => [], get: () => undefined, report: () => null, errors: () => [], epoch: 1, startedAt: 0 } as unknown as IndexReader;
    const schedule = {
      current: (): ScheduleSnapshot => ({ tasks: [], readAt: null, error: null } as unknown as ScheduleSnapshot),
      healthErrors: () => [], refreshFresh: refresh, folderList: [FOLDER2] as readonly string[],
    };
    const app = createApp({
      index, marks: new MarksStore({ index: { get: () => undefined, setMarks: () => {} } }), search: new SearchIndex(), distDir: root, getPort: () => 1,
      registry: { actions: registry.actions, journeys: [] }, registryFile, launch: async () => ({ ok: true, id: 'planification' }) as LaunchResult,
      schedule, scheduleFolder: FOLDER2,
    } as never);
    return { app, root };
  };
  const post = async (app: ReturnType<typeof build>['app']) => {
    const res = await app.request('/api/schedule/simple', {
      method: 'POST', headers: { host: '127.0.0.1:1', 'content-type': 'application/json', 'x-agenticos': '1' }, body: JSON.stringify({ op: 'enable' }),
    });
    return { status: res.status, json: (await res.json()) as any };
  };

  it('relecture rendue fausse ou qui lève : 200 avec stale: true ; relecture réussie : pas de stale', async () => {
    for (const [refresh, stale] of [[async () => false, true], [async () => { throw new Error('boum'); }, true], [async () => true, false], [async () => undefined, false]] as const) {
      const { app, root } = build(refresh);
      const res = await post(app);
      assert.equal(res.status, 200);
      assert.equal(res.json.stale === true, stale);
      assert.ok(res.json.planning);
      rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
  });
});
