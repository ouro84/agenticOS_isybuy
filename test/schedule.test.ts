// Tâches du Planificateur (R24, ADR-0018) : lecture, cache, rapprochement tâche → action, lancement raté, API.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { powerShellWriter } from '../src/schedule/writer.ts';
import { createApp } from '../src/server/app.ts';
import type { IndexReader } from '../src/server/app.ts';
import { MarksStore } from '../src/server/marks.ts';
import {
  assertSchedulerAllowed, foldersFromEnv, parseTasks, plannedView, powerShellReader, readWithPowerShell, resultCode, sanitizeStderr, SCHEDULE_STDERR_MAX,
  ScheduleReader, taskFor, validFolders,
} from '../src/server/schedule.ts';
import type { ScheduledTask, TaskRead } from '../src/server/schedule.ts';
import { SearchIndex } from '../src/server/search.ts';
import type { RunSummary } from '../src/server/view.ts';
import { healthMessage, healthSource } from '../web/src/health.ts';
import { formatWhen } from '../web/src/format.ts';

const task = (patch: Partial<ScheduledTask> = {}): ScheduledTask => ({
  folder: '\\AgentPO\\', name: 'audit-hygiene', state: 'Ready',
  nextRunAt: '2026-11-24T11:45:00.000Z', lastRunAt: '2026-11-17T11:45:00.000Z', lastResult: 0, triggers: [], actions: [], ...patch,
});

const summary = (patch: Partial<RunSummary>): RunSummary => ({
  id: 'r', actionId: 'audit-hygiene', label: 'Audit', provider: 'AgentPO', runner: 'script', status: 'OK',
  cause: null, createdAt: '2026-11-17T11:45:03.000Z', startedAt: '2026-11-17T11:45:03.000Z', endedAt: null, durationMs: null,
  costUsd: null, sessionId: null, parentRunId: null, readAt: null, hasTranscript: false, outputsCount: 0, ...patch,
});

/** Lecture simulée : chaque appel rend une promesse que le test résout ou rejette à la main. */
function fakeRead() {
  const calls: { folders: readonly string[]; resolve: (out: string) => void; reject: (e: unknown) => void; cancelled: boolean }[] = [];
  const read: TaskRead = (folders) => {
    let resolve!: (out: string) => void;
    let reject!: (e: unknown) => void;
    const output = new Promise<string>((res, rej) => { resolve = res; reject = rej; });
    const call = { folders, resolve, reject, cancelled: false };
    calls.push(call);
    return { output, cancel: () => { call.cancelled = true; reject(Object.assign(new Error('tué'), { killed: true })); } };
  };
  return { read, calls };
}

const RAW = JSON.stringify([
  { folder: '\\AgenticOS\\', name: 'serveur', state: 'Running', nextRunAt: null, lastRunAt: '2026-11-17T15:23:48.0000000Z', lastResult: 267009 },
  { folder: '\\AgentPO\\', name: 'audit-hygiene', state: 'Ready', nextRunAt: '2026-11-24T11:45:00.0000000Z', lastRunAt: '2026-11-17T11:45:00.0000000Z', lastResult: 1 },
]);

describe('lecture des tâches', () => {
  it('parseTasks : dates normalisées, objet seul accepté, entrée de mauvaise forme ignorée, non-tableau refusé', () => {
    const tasks = parseTasks(`\uFEFF${RAW}\r\n`);
    assert.equal(tasks.length, 2);
    assert.deepEqual(tasks[1], task({ lastResult: 1 }));
    assert.equal(tasks[0].nextRunAt, null);
    assert.equal(parseTasks(JSON.stringify({ folder: '\\X\\', name: 'seul', state: 'Ready' })).length, 1);
    assert.equal(parseTasks(JSON.stringify([{ name: 3 }, null, { folder: '\\X\\', name: 'ok', lastRunAt: 'pas une date' }]))[0].lastRunAt, null);
    assert.deepEqual(parseTasks(''), []);
    assert.throws(() => parseTasks('42'));
    assert.throws(() => parseTasks('{pas du json'));
  });

  it('validFolders et AGENTICOS_TASK_FOLDERS : forme \\Nom\\ seulement, rien qui puisse sortir du JSON', () => {
    assert.deepEqual(validFolders(['\\AgentPO\\', '\\A\\B\\', '\\']).rejected, []);
    assert.deepEqual(validFolders(['AgentPO', '\\a"b\\', '\\x\\\n', 'C:\\x\\']).folders, []);
    assert.deepEqual(validFolders(['\\AgentPO\\', '\\AgentPO\\']), { folders: ['\\AgentPO\\'], rejected: [] }, 'doublon ignoré');
    // Sans variable : taskFolders de la configuration (ADR-0026) ; sans configuration (tests), \AgenticOS\ seul.
    assert.deepEqual(foldersFromEnv({}), ['\\AgenticOS\\']);
    assert.deepEqual(foldersFromEnv({}, ['\\AgentPO\\', '\\AgenticOS\\']), ['\\AgentPO\\', '\\AgenticOS\\']);
    assert.deepEqual(foldersFromEnv({ AGENTICOS_TASK_FOLDERS: '\\X\\' }, ['\\AgentPO\\']), ['\\X\\'], 'la variable l’emporte sur la configuration');
    assert.deepEqual(foldersFromEnv({ AGENTICOS_TASK_FOLDERS: ' \\X\\ ; ;\\Y\\' }), ['\\X\\', '\\Y\\']);
    assert.deepEqual(foldersFromEnv({ AGENTICOS_TASK_FOLDERS: '' }), []);
  });

  it('garde de test : la vraie lecture et la vraie écriture du Planificateur refusent de s’exécuter sous node --test', async () => {
    // NODE_TEST_CONTEXT est posé par `node --test` ; rien ne pose AGENTICOS_SCHEDULER_REAL.
    assert.notEqual(process.env.NODE_TEST_CONTEXT, undefined);
    assert.equal(process.env.AGENTICOS_SCHEDULER_REAL, undefined);
    assert.throws(() => readWithPowerShell(['\\Zz-test-absent\\']), /refusée sous node --test/);
    assert.throws(() => powerShellReader()(['\\Zz-test-absent\\']), /refusée sous node --test/);
    await assert.rejects(() => powerShellWriter()({ op: 'disable', folder: '\\Zz-test-absent\\', name: 'garde-de-test' }), /refusée sous node --test/);
    assert.doesNotThrow(() => assertSchedulerAllowed('Lecture', {}));
    assert.doesNotThrow(() => assertSchedulerAllowed('Lecture', { NODE_TEST_CONTEXT: 'child-v8', AGENTICOS_SCHEDULER_REAL: '1' }));
    assert.throws(() => assertSchedulerAllowed('Écriture', { NODE_TEST_CONTEXT: 'child-v8' }), /Écriture du vrai Planificateur/);
  });

  it('un ScheduleReader sans lecteur injecté ne lit pas le vrai Planificateur sous test : erreur explicite, pas de lecture', async () => {
    const reader = new ScheduleReader({ folders: ['\\Zz-test-absent\\'] });
    await reader.refresh();
    assert.ok(reader.healthErrors().some((error) => error.id === 'planificateur'));
    assert.deepEqual(reader.current().tasks, []);
    assert.equal(await reader.refreshFresh(), false);
  });

  it('refreshFresh : vrai quand la relecture aboutit, faux quand elle échoue', async () => {
    let fail = false;
    const reader = new ScheduleReader({ folders: ['\\X\\'], read: () => (fail ? { output: Promise.reject(new Error('KO')), cancel: () => {} } : { output: Promise.resolve('[]'), cancel: () => {} }) });
    assert.equal(await reader.refreshFresh(), true);
    fail = true;
    assert.equal(await reader.refreshFresh(), false);
  });


  it('sanitizeStderr : une ligne, sans contrôle ni chemin absolu, bornée ; vide → null', () => {
    assert.equal(
      sanitizeStderr('tache illisible \\AgentPO\\audit : Accès refusé.\r\nAu caractère C:\\Users\\Arnaud\\x.ps1:3\n\\\\serveur\\partage\\y\u0007'),
      'tache illisible \\AgentPO\\audit : Accès refusé. | Au caractère <chemin> | <chemin>',
    );
    assert.equal(sanitizeStderr(' \r\n '), null);
    assert.equal(sanitizeStderr('x'.repeat(2000))!.length, SCHEDULE_STDERR_MAX);
  });

  it('resultCode : décimal pour un code de script, hexadécimal pour un NTSTATUS', () => {
    assert.equal(resultCode(1), '1');
    assert.equal(resultCode(3221225786), '0xC000013A');
  });
});

describe('ScheduleReader', () => {
  it('ne bloque jamais : premier appel vide et en cours, puis instantané ; relecture après le délai seulement', async () => {
    const { read, calls } = fakeRead();
    let clock = 1_000;
    let changes = 0;
    const reader = new ScheduleReader({ folders: ['\\AgentPO\\'], read, ttlMs: 60_000, now: () => clock, onChange: () => changes++ });
    const first = reader.current();
    assert.deepEqual([first.tasks, first.pending, first.readAt], [[], true, null]);
    reader.current();
    assert.equal(calls.length, 1, 'jamais deux lectures à la fois');
    assert.deepEqual(calls[0].folders, ['\\AgentPO\\']);
    calls[0].resolve(RAW);
    await reader.refresh();
    const done = reader.current();
    assert.equal(done.tasks.length, 2);
    assert.equal(done.pending, false);
    assert.equal(changes, 1);
    clock += 59_999;
    reader.current();
    assert.equal(calls.length, 1, 'cache encore valide');
    clock += 1;
    reader.current();
    assert.equal(calls.length, 2);
    calls[1].resolve(RAW);
    await reader.refresh();
    assert.equal(changes, 1, 'même liste : pas de rescan');
  });

  it('un échec devient une erreur de health, garde la dernière liste, et ne relance pas à chaque requête', async () => {
    const { read, calls } = fakeRead();
    let clock = 0;
    const reader = new ScheduleReader({ folders: ['\\AgentPO\\', 'mauvais'], read, now: () => clock });
    reader.current();
    calls[0].resolve(RAW);
    await reader.refresh();
    clock += 60_000;
    reader.current();
    calls[1].reject(Object.assign(new Error('spawn C:\\Windows\\x.exe ENOENT'), { code: 'ENOENT' }));
    await reader.refresh();
    const snapshot = reader.current();
    assert.equal(snapshot.tasks.length, 2, 'dernière lecture gardée');
    const errors = reader.healthErrors();
    assert.deepEqual(errors.map((e) => e.id).sort(), ['planificateur', 'planificateur:dossier:mauvais']);
    assert.match(errors.find((e) => e.id === 'planificateur')!.message, /illisible : ENOENT/);
    assert.doesNotMatch(JSON.stringify(errors), /[A-Za-z]:\\/);
    assert.equal(calls.length, 2, 'pas de nouvelle tentative avant le délai');
  });

  it('une lecture qui lève tout de suite ou rend du JSON invalide ne lève jamais', async () => {
    const reader = new ScheduleReader({ folders: ['\\X\\'], read: () => { throw new Error('boum'); } });
    assert.doesNotThrow(() => reader.current());
    assert.equal(reader.healthErrors().length, 1);
    const bad = new ScheduleReader({ folders: ['\\X\\'], read: () => ({ output: Promise.resolve('<html>'), cancel: () => {} }) });
    bad.current();
    await bad.refresh();
    assert.match(bad.healthErrors()[0].message, /sortie JSON illisible/);
  });

  it('stop() tue la lecture en cours et n’en lance plus ; aucun dossier : aucune lecture', async () => {
    const { read, calls } = fakeRead();
    const reader = new ScheduleReader({ folders: ['\\X\\'], read });
    reader.current();
    reader.stop();
    assert.equal(calls[0].cancelled, true);
    await new Promise((r) => setImmediate(r));
    assert.deepEqual(reader.healthErrors(), [], 'une lecture tuée à l’arrêt n’est pas une panne');
    reader.current();
    assert.equal(calls.length, 1);
    const none = fakeRead();
    new ScheduleReader({ folders: [], read: none.read }).current();
    assert.equal(none.calls.length, 0);
  });
});

describe('rapprochement tâche → action', () => {
  it('par le nom de la tâche, quel que soit le dossier ; active avant désactivée, puis la plus proche', () => {
    const tasks = [
      task({ folder: '\\AgenticOS\\', name: 'serveur' }),
      task({ folder: '\\AgentPO\\', state: 'Disabled', nextRunAt: '2026-11-18T00:00:00.000Z' }),
      task({ folder: '\\AgenticOS\\', nextRunAt: '2026-11-20T00:00:00.000Z' }),
    ];
    assert.equal(taskFor('audit-hygiene', tasks)?.folder, '\\AgenticOS\\', 'après la bascule');
    assert.equal(taskFor('audit-hygiene', [tasks[1]])?.folder, '\\AgentPO\\', 'avant la bascule');
    assert.equal(taskFor('serveur-absent', tasks), null);
  });

  it('dernier résultat : dernier run de l’action, suites exclues', () => {
    const view = plannedView('audit-hygiene', task(), [
      summary({ id: 'run-1', status: 'PANNE', startedAt: '2026-11-10T11:45:02.000Z' }),
      summary({ id: 'run-2', status: 'OK', startedAt: '2026-11-17T11:45:03.000Z' }),
      summary({ id: 'suite', status: 'A_VALIDER', parentRunId: 'run-2', startedAt: '2026-11-17T12:00:00.000Z' }),
      summary({ id: 'autre', actionId: 'fin-de-sprint', startedAt: '2026-11-17T13:00:00.000Z' }),
    ]);
    assert.deepEqual(view, {
      task: '\\AgentPO\\audit-hygiene', state: 'Ready', nextRunAt: '2026-11-24T11:45:00.000Z', lastTaskRunAt: '2026-11-17T11:45:00.000Z',
      lastRun: { id: 'run-2', status: 'OK', at: '2026-11-17T11:45:03.000Z' }, missed: null,
    });
  });

  it('lancement raté : code non nul sans run dans la fenêtre ; code neutre ou run qui répond : rien', () => {
    const failed = task({ lastResult: 3221225786 });
    const old = summary({ id: 'ancien', startedAt: '2026-11-10T11:45:02.000Z' });
    assert.deepEqual(plannedView('audit-hygiene', failed, [old]).missed, { at: '2026-11-17T11:45:00.000Z', code: '0xC000013A' });
    assert.equal(plannedView('audit-hygiene', failed, [old, summary({ status: 'PANNE', startedAt: '2026-11-17T11:46:00.000Z' })]).missed, null);
    assert.equal(plannedView('audit-hygiene', task({ lastResult: 0x41301 }), []).missed, null, 'en cours');
    assert.equal(plannedView('audit-hygiene', task({ lastResult: 0x41303, lastRunAt: null }), []).missed, null, 'jamais lancée');
    assert.equal(plannedView('audit-hygiene', task({ lastResult: 0 }), []).lastRun, null);
  });
});

describe('dates des passages (dashboard)', () => {
  const NBSP = ' ';
  const local = (d: number, h: number, m = 0) => new Date(2026, 10, d, h, m).toISOString();
  const now = new Date(2026, 10, 17, 10, 0).getTime(); // mardi 17 novembre 2026, 10 h 00

  it('formatWhen : relatif quand c’est proche, absolu sinon', () => {
    const say = (iso: string) => formatWhen(iso, now).replaceAll(NBSP, ' ');
    assert.equal(say(local(17, 10, 20)), 'dans 20 min');
    assert.equal(say(local(17, 9, 55)), 'il y a 5 min');
    assert.equal(say(local(17, 12, 45)), 'aujourd’hui 12 h 45');
    assert.equal(say(local(18, 12, 45)), 'demain 12 h 45');
    assert.equal(say(local(16, 12, 45)), 'hier 12 h 45');
    assert.equal(say(local(19, 12, 45)), 'jeudi 12 h 45');
    assert.equal(say(local(24, 12, 45)), 'mar. 24 nov. 12 h 45');
    assert.equal(say(local(10, 8, 5)), 'mar. 10 nov. 8 h 05');
    assert.equal(formatWhen(null, now), '—');
  });

  it('healthMessage et healthSource : commande de réparation à part, source lisible', () => {
    const claude = { id: 'claude', message: 'claude introuvable (cherché : x). Pour réparer : npm install -g @anthropic-ai/claude-code', fix: 'npm install -g @anthropic-ai/claude-code', at: '' };
    assert.equal(healthMessage(claude), 'claude introuvable (cherché : x).');
    assert.equal(healthMessage({ id: 'runs', message: 'm', at: '' }), 'm');
    assert.deepEqual(
      ['claude', 'planificateur', 'persona:12', 'launch:x', 'marks:x', 'search:sync', 'events:persona', 'config', 'config:port', 'runs'].map(healthSource),
      ['Claude Code', 'Planificateur', 'iZy · persona.yaml', 'Lancement', 'Marques de lecture', 'Recherche', 'Flux en direct', 'Configuration', 'Configuration', 'Index des runs'],
    );
  });
});

describe('GET /api/actions et /api/health avec un lecteur', () => {
  const empty: IndexReader = { epoch: 0, startedAt: '', list: () => [], get: () => undefined, report: () => null, errors: () => [] };
  const registry = {
    actions: [
      { id: 'audit-hygiene', label: 'Audit', provider: 'AgentPO', runner: 'script', params: [] },
      { id: 'page', label: 'Page', provider: 'Web', runner: 'cloud-trigger', params: [] },
    ],
  } as never;
  const make = (schedule: ConstructorParameters<typeof ScheduleReader>[0]) => {
    const reader = new ScheduleReader(schedule);
    const app = createApp({
      index: empty, marks: new MarksStore({ index: { ...empty, setMarks: () => {} } }), search: new SearchIndex(),
      distDir: '.', getPort: () => 1, registry, schedule: reader, claude: { find: () => ({ path: 'x', via: 'npm', tried: [] }) },
    });
    const get = async (target: string) => (await app.request(target, { headers: { host: '127.0.0.1:1' } })).json() as Promise<any>;
    return { reader, get };
  };

  it('planned par action, scheduler en tête ; la tâche serveur est ignorée', async () => {
    const { reader, get } = make({ folders: ['\\AgentPO\\'], read: () => ({ output: Promise.resolve(RAW), cancel: () => {} }) });
    const before = await get('/api/actions');
    assert.equal(before.scheduler.pending, true);
    assert.equal(before.items[0].planned, null);
    await reader.refresh();
    const after = await get('/api/actions');
    assert.equal(after.scheduler.error, null);
    assert.equal(after.items[0].planned.task, '\\AgentPO\\audit-hygiene');
    assert.deepEqual(after.items[0].planned.missed, { at: '2026-11-17T11:45:00.000Z', code: '1' });
    assert.equal(after.items[1].planned, null, 'cloud-trigger');
  });

  it('échec de lecture : erreur dans /api/health, /api/actions répond quand même', async () => {
    const { reader, get } = make({ folders: ['\\AgentPO\\'], read: () => ({ output: Promise.reject(new Error('boum')), cancel: () => {} }) });
    await get('/api/actions');
    await reader.refresh();
    const actions = await get('/api/actions');
    assert.match(actions.scheduler.error, /illisible/);
    const health = await get('/api/health');
    assert.ok(health.errors.some((error: { id: string }) => error.id === 'planificateur'));
  });
});
