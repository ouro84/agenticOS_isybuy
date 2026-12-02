// `agenticos schedule` (#75, ADR-0051) : logique d'écriture contre un FAUX Planificateur. Aucun test n'appelle le vrai
// Planificateur en écriture : la fonction d'écriture est injectée, et le script réel n'est ici que analysé (jamais exécuté).

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { parseScheduleArgs, runScheduleOp, SCHEDULE_PREFIX } from '../src/schedule/cli.ts';
import type { ScheduleDeps, ScheduleOp } from '../src/schedule/cli.ts';
import type { CommandContext } from '../src/schedule/command.ts';
import type { RawTrigger } from '../src/schedule/models.ts';
import { asciiJson, WRITE_SCRIPT } from '../src/schedule/writer.ts';
import type { WriteRequest } from '../src/schedule/writer.ts';
import { parseTasks } from '../src/server/schedule.ts';
import type { ScheduledTask } from '../src/server/schedule.ts';
import type { Action } from '../src/registry/schema.ts';

const context: CommandContext = { systemRoot: 'C:\\WINDOWS', nodePath: 'C:\\Program Files\\nodejs\\node.exe', root: 'C:\\Poste\\AgenticOS' };
const REAL = parseTasks(readFileSync(new URL('./fixtures/schedule/real-tasks.json', import.meta.url), 'utf8'));

const action = (id: string, patch: Partial<Action> = {}): Action => ({
  id, label: id, provider: 'test', cwd: 'C:\\x', params: [], timeoutMs: 75 * 60_000, allowedTools: [], outputs: [], source: { file: 'x.yaml', line: 1 },
  runner: 'script', command: 'x.ps1', args: [], ...patch,
} as Action);

const registry: Action[] = [
  action('sante-connecteurs'),
  action('prune-runs'),
  action('fin-de-sprint', { runner: 'claude' } as Partial<Action>),
  action('veille', { runner: 'claude' } as Partial<Action>),
  action('audit-hygiene', { runner: 'claude' } as Partial<Action>),
  action('rituel-sprint-planning', {
    runner: 'claude',
    params: [
      { name: 'equipe', type: 'string', required: false, default: 'OT', pattern: 'OT|RAS' },
      { name: 'date', type: 'string', required: false, pattern: '\\d{4}-\\d{2}-\\d{2}' },
      { name: 'note', type: 'text', required: false },
    ],
  } as Partial<Action>),
  action('product-spec', { runner: 'claude', params: [{ name: 'besoin', type: 'text', required: true }] } as Partial<Action>),
  action('declencheur-cloud', { runner: 'cloud-trigger', triggerId: 'trig_1' } as Partial<Action>),
];

/** Faux Planificateur : état en mémoire, écritures enregistrées, pannes injectables. */
function fakePlanner(initial: ScheduledTask[] = REAL.map((task) => structuredClone(task))) {
  const tasks = new Map(initial.map((task) => [`${task.folder}${task.name}`.toLowerCase(), task]));
  const writes: WriteRequest[] = [];
  const log: string[] = [];
  const errors: string[] = [];
  const plan = { readFails: false, failWrite: (_request: WriteRequest): string | null => null, afterWrite: (_request: WriteRequest): void => undefined, readHook: (_n: number): void => undefined };
  let reads = 0;
  const deps: ScheduleDeps = {
    actions: registry, scheduleFolder: '\\AgenticOS\\', taskFolders: ['\\AgentPO\\', '\\AgenticOS\\'], context,
    read: async () => {
      plan.readHook(++reads);
      if (plan.readFails) throw new Error('lecture KO');
      return [...tasks.values()].map((task) => structuredClone(task));
    },
    write: async (request) => {
      writes.push(structuredClone(request));
      const refusal = plan.failWrite(request);
      if (refusal !== null) throw new Error(refusal);
      const key = `${request.folder}${request.name}`.toLowerCase();
      if (request.op === 'create') {
        const trigger = request.trigger;
        const raw: RawTrigger = {
          type: trigger.kind === 'daily' ? 'Daily' : 'Weekly', startBoundary: trigger.startBoundary, endBoundary: '', enabled: true, randomDelay: '',
          repetitionInterval: trigger.repetition?.interval ?? '', repetitionDuration: trigger.repetition?.duration ?? '',
          daysInterval: trigger.daysInterval ?? null, weeksInterval: trigger.weeksInterval ?? null, daysOfWeek: trigger.daysOfWeek ?? null,
        };
        tasks.set(key, {
          folder: request.folder, name: request.name, state: request.enabled ? 'Ready' : 'Disabled', nextRunAt: null, lastRunAt: null, lastResult: null,
          triggers: [raw], actions: [{ execute: request.execute, arguments: request.arguments }],
        });
      } else if (request.op === 'delete') {
        tasks.delete(key);
      } else {
        const task = tasks.get(key);
        if (task) task.state = request.op === 'enable' ? 'Ready' : 'Disabled';
      }
      plan.afterWrite(request);
    },
    today: () => '2026-12-02',
    log: (line) => log.push(line),
    error: (line) => errors.push(line),
  };
  return { deps, tasks, writes, log, errors, plan, get: (folder: string, name: string) => tasks.get(`${folder}${name}`.toLowerCase()) };
}

const set = (frequency: object, params: Record<string, string> = {}): ScheduleOp => ({ op: 'set', frequency, params } as ScheduleOp);
const daily = { type: 'quotidien', heure: '08:15' };

describe('schedule set', () => {
  it('crée la tâche sous scheduleFolder : commande construite, déclencheur natif, durée limite, relecture de contrôle', async () => {
    const world = fakePlanner();
    assert.equal(world.get('\\AgenticOS\\', 'rituel-sprint-planning'), undefined);
    const code = await runScheduleOp('rituel-sprint-planning', set({ type: 'hebdomadaire', jours: ['mer'], heure: '07:30', semaines: 1 }, { equipe: 'RAS' }) as never, world.deps);
    assert.equal(code, 0, world.errors.join('|'));
    assert.equal(world.writes.length, 1);
    const [request] = world.writes;
    assert.equal(request!.op, 'create');
    assert.deepEqual(request, {
      op: 'create', folder: '\\AgenticOS\\', name: 'rituel-sprint-planning', execute: 'C:\\WINDOWS\\System32\\conhost.exe',
      arguments: '--headless "C:\\Program Files\\nodejs\\node.exe" "C:\\Poste\\AgenticOS\\src\\cli.ts" run rituel-sprint-planning --equipe=RAS',
      workingDirectory: 'C:\\Poste\\AgenticOS',
      trigger: { kind: 'weekly', startBoundary: '2026-12-02T07:30:00', weeksInterval: 1, daysOfWeek: 8 },
      timeLimit: 'PT1H30M', enabled: true, description: 'Créée par iZy OS (agenticos schedule)',
    });
    assert.match(world.log[0]!, /\\AgenticOS\\rituel-sprint-planning : Hebdomadaire, mercredi à 07:30/);
  });

  it('modifie une tâche existante reconnue ; garde l’état désactivé ; garde la semaine d’ancrage d’un même intervalle', async () => {
    const world = fakePlanner();
    assert.equal(await runScheduleOp('sante-connecteurs', set({ type: 'quotidien', heure: '09:00' }), world.deps), 0);
    assert.equal(world.writes.length, 1);
    assert.equal(world.get('\\AgenticOS\\', 'sante-connecteurs')!.triggers[0]!.startBoundary, '2026-12-02T09:00:00');
    world.get('\\AgenticOS\\', 'sante-connecteurs')!.state = 'Disabled';
    assert.equal(await runScheduleOp('sante-connecteurs', set({ type: 'quotidien', heure: '10:00' }), world.deps), 0);
    assert.equal(world.writes[1]!.op === 'create' && world.writes[1]!.enabled, false);
    assert.match(world.log[1]!, /désactivée/);
    // Une semaine sur deux : la phase (5 octobre) survit au changement d'heure.
    const biweekly = fakePlanner();
    biweekly.get('\\AgentPO\\', 'fin-de-sprint')!.state = 'Disabled';
    biweekly.tasks.set('\\agenticos\\fin-de-sprint', { ...structuredClone(REAL.find((task) => task.name === 'fin-de-sprint')!), folder: '\\AgenticOS\\' });
    assert.equal(await runScheduleOp('fin-de-sprint', set({ type: 'hebdomadaire', jours: ['lun'], heure: '13:00', semaines: 2 }), biweekly.deps), 0, biweekly.errors.join('|'));
    const rewritten = biweekly.writes.at(-1)!;
    assert.equal(rewritten.op === 'create' && rewritten.trigger.startBoundary, '2026-10-05T13:00:00');
    // Intervalle changé : nouvelle ancre.
    assert.equal(await runScheduleOp('fin-de-sprint', set({ type: 'hebdomadaire', jours: ['lun'], heure: '13:00', semaines: 3 }), biweekly.deps), 0);
    const third = biweekly.writes.at(-1)!;
    assert.equal(third.op === 'create' && third.trigger.startBoundary, '2026-12-02T13:00:00');
  });

  it('refuse (code 2) : action inconnue, non planifiable, cloud-trigger, serveur, prune, modèle ou paramètre invalide', async () => {
    const world = fakePlanner();
    const cases: Array<[string, ScheduleOp, RegExp]> = [
      ['inconnue', set(daily), /action inconnue/],
      ['serveur', set(daily), /action inconnue/],
      ['prune', set(daily), /action inconnue/],
      ['product-spec', set(daily), /besoin.*obligatoire/],
      ['declencheur-cloud', set(daily), /cloud-trigger/],
      ['sante-connecteurs', set({ type: 'quotidien', heure: '25:00' }), /HH:MM/],
      ['sante-connecteurs', set(daily, { x: 'y' }), /pas modifiable/],
      ['rituel-sprint-planning', set(daily, { equipe: 'RAS & calc' }), /refusée/],
      ['rituel-sprint-planning', set(daily, { equipe: 'XYZ' }), /motif/],
      ['rituel-sprint-planning', set(daily, { note: 'RAS' }), /pas modifiable/],
    ];
    for (const [id, change, pattern] of cases) {
      world.errors.length = 0;
      assert.equal(await runScheduleOp(id, change, world.deps), 2, id);
      assert.match(world.errors[0]!, new RegExp(`^${SCHEDULE_PREFIX}`));
      assert.match(world.errors[0]!, pattern, id);
    }
    assert.equal(world.writes.length, 0);
  });

  it('refuse si une tâche active du même nom existe dans un autre dossier ; une désactivée ne gêne pas', async () => {
    const world = fakePlanner();
    assert.equal(await runScheduleOp('veille', set(daily), world.deps), 2);
    assert.match(world.errors[0]!, /\\AgentPO\\.*deux fois/);
    assert.equal(world.writes.length, 0);
    world.get('\\AgentPO\\', 'veille')!.state = 'Disabled';
    assert.equal(await runScheduleOp('veille', set(daily), world.deps), 0, world.errors.join('|'));
  });

  it('refuse quand scheduleFolder ne figure pas dans taskFolders', async () => {
    const world = fakePlanner();
    assert.equal(await runScheduleOp('sante-connecteurs', set(daily), { ...world.deps, taskFolders: ['\\AgentPO\\'] }), 2);
    assert.match(world.errors[0]!, /taskFolders/);
  });

  it('une tâche hors modèles ou de commande étrangère sous scheduleFolder reste en lecture seule', async () => {
    const world = fakePlanner();
    const task = world.get('\\AgenticOS\\', 'sante-connecteurs')!;
    task.triggers = [...task.triggers, ...REAL.find((t) => t.name === 'serveur')!.triggers];
    assert.equal(await runScheduleOp('sante-connecteurs', set(daily), world.deps), 2);
    assert.match(world.errors[0]!, /hors-modeles/);
    task.triggers = [task.triggers[0]!];
    task.actions = [{ execute: 'C:\\Windows\\System32\\cmd.exe', arguments: '/c calc' }];
    world.errors.length = 0;
    assert.equal(await runScheduleOp('sante-connecteurs', set(daily), world.deps), 2);
    assert.match(world.errors[0]!, /commande/);
    for (const op of ['enable', 'disable', 'delete'] as const) {
      assert.equal(await runScheduleOp('sante-connecteurs', { op }, world.deps), 2, op);
    }
    assert.equal(world.writes.length, 0);
  });

  it('échec technique (code 1) : lecture impossible, écriture refusée, relecture différente', async () => {
    const unreadable = fakePlanner();
    unreadable.plan.readFails = true;
    assert.equal(await runScheduleOp('sante-connecteurs', set(daily), unreadable.deps), 1);
    assert.match(unreadable.errors[0]!, /lecture du Planificateur impossible/);
    assert.equal(unreadable.writes.length, 0);

    const refused = fakePlanner();
    refused.plan.failWrite = () => 'Accès refusé';
    assert.equal(await runScheduleOp('sante-connecteurs', set(daily), refused.deps), 1);
    assert.match(refused.errors[0]!, /Accès refusé/);

    const drift = fakePlanner();
    drift.plan.afterWrite = () => { drift.get('\\AgenticOS\\', 'sante-connecteurs')!.triggers[0]!.startBoundary = '2026-12-02T23:00:00'; };
    assert.equal(await runScheduleOp('sante-connecteurs', set(daily), drift.deps), 1);
    assert.match(drift.errors[0]!, /relecture ne retrouve pas/);
  });
});

describe('schedule enable, disable, delete', () => {
  it('désactive, active, supprime la tâche de scheduleFolder, avec relecture ; idempotent sans écriture', async () => {
    const world = fakePlanner();
    assert.equal(await runScheduleOp('sante-connecteurs', { op: 'disable' }, world.deps), 0);
    assert.equal(world.get('\\AgenticOS\\', 'sante-connecteurs')!.state, 'Disabled');
    assert.equal(await runScheduleOp('sante-connecteurs', { op: 'disable' }, world.deps), 0);
    assert.equal(world.writes.length, 1);
    assert.equal(await runScheduleOp('sante-connecteurs', { op: 'enable' }, world.deps), 0);
    assert.equal(world.get('\\AgenticOS\\', 'sante-connecteurs')!.state, 'Ready');
    assert.equal(await runScheduleOp('sante-connecteurs', { op: 'enable' }, world.deps), 0);
    assert.equal(world.writes.length, 2);
    assert.equal(await runScheduleOp('sante-connecteurs', { op: 'delete' }, world.deps), 0);
    assert.equal(world.get('\\AgenticOS\\', 'sante-connecteurs'), undefined);
    assert.deepEqual(world.writes.map((w) => `${w.op} ${w.folder}${w.name}`), ['disable \\AgenticOS\\sante-connecteurs', 'enable \\AgenticOS\\sante-connecteurs', 'delete \\AgenticOS\\sante-connecteurs']);
  });

  it('tâche absente : refus ; tâche \\AgentPO\\ : refus pour enable, disable, delete, set (lecture seule)', async () => {
    const world = fakePlanner();
    assert.equal(await runScheduleOp('rituel-sprint-planning', { op: 'delete' }, world.deps), 2);
    assert.match(world.errors[0]!, /aucune tâche/);
    for (const op of ['enable', 'disable', 'delete'] as const) {
      assert.equal(await runScheduleOp('fin-de-sprint', { op }, world.deps), 2, op);
    }
    assert.equal(await runScheduleOp('fin-de-sprint', set(daily), world.deps), 2);
    assert.equal(world.writes.length, 0);
    for (const task of REAL.filter((t) => t.folder === '\\AgentPO\\')) assert.equal(world.get(task.folder, task.name)!.state, 'Ready');
  });

  it('serveur et prune : jamais touchés, quoi qu’on demande', async () => {
    const world = fakePlanner();
    for (const id of ['serveur', 'prune']) {
      for (const op of ['enable', 'disable', 'delete', 'reprendre'] as const) assert.equal(await runScheduleOp(id, { op }, world.deps), 2, `${id} ${op}`);
      assert.equal(await runScheduleOp(id, set(daily), world.deps), 2);
    }
    assert.equal(world.writes.length, 0);
    assert.equal(world.get('\\AgenticOS\\', 'serveur')!.state, 'Running');
  });

  it('activer refuse si une tâche active du même nom existe ailleurs', async () => {
    const world = fakePlanner();
    world.tasks.set('\\agenticos\\veille', { ...structuredClone(REAL.find((task) => task.name === 'veille')!), folder: '\\AgenticOS\\', state: 'Disabled' });
    assert.equal(await runScheduleOp('veille', { op: 'enable' }, world.deps), 2);
    assert.equal(world.writes.length, 0);
  });

  it('relecture qui ne confirme pas : code 1', async () => {
    const world = fakePlanner();
    world.plan.afterWrite = () => { world.get('\\AgenticOS\\', 'sante-connecteurs')!.state = 'Ready'; };
    assert.equal(await runScheduleOp('sante-connecteurs', { op: 'disable' }, world.deps), 1);
    assert.match(world.errors[0]!, /ne confirme pas/);
  });
});

describe('schedule reprendre', () => {
  it('crée sous scheduleFolder le même réglage, relit, puis désactive l’ancienne sans la supprimer ni la modifier', async () => {
    const world = fakePlanner();
    const before = structuredClone(world.get('\\AgentPO\\', 'fin-de-sprint')!);
    assert.equal(await runScheduleOp('fin-de-sprint', { op: 'reprendre' }, world.deps), 0, world.errors.join('|'));
    assert.deepEqual(world.writes.map((w) => `${w.op} ${w.folder}${w.name}`), ['create \\AgenticOS\\fin-de-sprint', 'disable \\AgentPO\\fin-de-sprint']);
    const created = world.writes[0]!;
    assert.equal(created.op === 'create' && created.trigger.startBoundary, '2026-10-05T12:45:00');
    assert.equal(created.op === 'create' && created.trigger.weeksInterval, 2);
    assert.equal(world.get('\\AgenticOS\\', 'fin-de-sprint')!.state, 'Ready');
    const old = world.get('\\AgentPO\\', 'fin-de-sprint')!;
    assert.equal(old.state, 'Disabled');
    assert.deepEqual({ ...old, state: 'Ready' }, before);
    assert.match(world.log[0]!, /désactivée, pas supprimée/);
  });

  it('reprend les paramètres permis d’une tâche héritée', async () => {
    const world = fakePlanner();
    const legacy: ScheduledTask = {
      ...structuredClone(REAL.find((task) => task.name === 'audit-hygiene')!), name: 'rituel-sprint-planning',
      actions: [{ execute: 'C:\\WINDOWS\\System32\\conhost.exe', arguments: '--headless "C:\\Program Files\\nodejs\\node.exe" "C:\\Poste\\AgenticOS\\src\\cli.ts" run rituel-sprint-planning --equipe=RAS' }],
    };
    world.tasks.set('\\agentpo\\rituel-sprint-planning', legacy);
    assert.equal(await runScheduleOp('rituel-sprint-planning', { op: 'reprendre' }, world.deps), 0, world.errors.join('|'));
    const created = world.writes[0]!;
    assert.ok(created.op === 'create' && created.arguments.endsWith('run rituel-sprint-planning --equipe=RAS'));
  });

  it('une héritée déjà désactivée se reprend désactivée, sans écriture sur l’ancienne', async () => {
    const world = fakePlanner();
    world.get('\\AgentPO\\', 'veille')!.state = 'Disabled';
    assert.equal(await runScheduleOp('veille', { op: 'reprendre' }, world.deps), 0);
    assert.deepEqual(world.writes.map((w) => `${w.op} ${w.folder}${w.name}`), ['create \\AgenticOS\\veille']);
    assert.equal(world.get('\\AgenticOS\\', 'veille')!.state, 'Disabled');
  });

  it('création ratée : rien n’est désactivé ; relecture différente : l’ancienne reste active, la nouvelle est désactivée (jamais deux actives)', async () => {
    const failing = fakePlanner();
    failing.plan.failWrite = (request) => (request.op === 'create' ? 'refus' : null);
    assert.equal(await runScheduleOp('fin-de-sprint', { op: 'reprendre' }, failing.deps), 1);
    assert.equal(failing.get('\\AgentPO\\', 'fin-de-sprint')!.state, 'Ready');
    assert.ok(failing.writes.every((w) => w.op !== 'disable' || w.folder === '\\AgenticOS\\'));
    assert.equal(failing.get('\\AgentPO\\', 'fin-de-sprint')!.state, 'Ready');

    const drift = fakePlanner();
    drift.plan.afterWrite = (request) => { if (request.op === 'create') drift.get('\\AgenticOS\\', 'fin-de-sprint')!.triggers[0]!.weeksInterval = 3; };
    assert.equal(await runScheduleOp('fin-de-sprint', { op: 'reprendre' }, drift.deps), 1);
    assert.equal(drift.get('\\AgentPO\\', 'fin-de-sprint')!.state, 'Ready');
    assert.equal(drift.get('\\AgenticOS\\', 'fin-de-sprint')!.state, 'Disabled');
    assert.ok(!drift.writes.some((w) => w.folder === '\\AgentPO\\'));
  });

  it('désactivation de l’ancienne ratée : la nouvelle est désactivée aussi, et l’erreur le dit', async () => {
    const world = fakePlanner();
    world.plan.failWrite = (request) => (request.op === 'disable' && request.folder === '\\AgentPO\\' ? 'Accès refusé' : null);
    assert.equal(await runScheduleOp('fin-de-sprint', { op: 'reprendre' }, world.deps), 1);
    assert.match(world.errors[0]!, /désactivée aussi/);
    assert.equal(world.get('\\AgenticOS\\', 'fin-de-sprint')!.state, 'Disabled');
    assert.equal(world.get('\\AgentPO\\', 'fin-de-sprint')!.state, 'Ready');
  });

  it('refus : déjà reprise, aucune héritée, ambiguë, déclencheur hors modèles, commande étrangère', async () => {
    const world = fakePlanner();
    world.tasks.set('\\agenticos\\veille', { ...structuredClone(REAL.find((task) => task.name === 'veille')!), folder: '\\AgenticOS\\' });
    assert.equal(await runScheduleOp('veille', { op: 'reprendre' }, world.deps), 2);
    assert.match(world.errors[0]!, /existe déjà/);
    assert.equal(await runScheduleOp('rituel-sprint-planning', { op: 'reprendre' }, world.deps), 2);
    assert.match(world.errors[1]!, /aucune tâche héritée/);

    const ambiguous = fakePlanner();
    ambiguous.deps.taskFolders = ['\\AgentPO\\', '\\AgenticOS\\', '\\Autre\\'];
    ambiguous.tasks.set('\\autre\\veille', { ...structuredClone(REAL.find((task) => task.name === 'veille')!), folder: '\\Autre\\' });
    assert.equal(await runScheduleOp('veille', { op: 'reprendre' }, ambiguous.deps), 2);
    assert.match(ambiguous.errors[0]!, /ambiguë/);

    const odd = fakePlanner();
    odd.get('\\AgentPO\\', 'veille')!.triggers.push(REAL.find((t) => t.name === 'serveur')!.triggers[0]!);
    assert.equal(await runScheduleOp('veille', { op: 'reprendre' }, odd.deps), 2);
    assert.match(odd.errors[0]!, /sort des modèles/);
    odd.get('\\AgentPO\\', 'veille')!.triggers.pop();
    odd.get('\\AgentPO\\', 'veille')!.actions = [{ execute: 'C:\\Windows\\System32\\cmd.exe', arguments: '/c calc' }];
    assert.equal(await runScheduleOp('veille', { op: 'reprendre' }, odd.deps), 2);
    assert.equal(odd.writes.length, 0);
  });

  it('garde de dernier recours : une écriture hors périmètre est refusée par la commande elle-même', async () => {
    const world = fakePlanner();
    // Hors reprise, désactiver une tâche d'un autre dossier n'est jamais permis, même si la logique se trompait.
    const direct = await runScheduleOp('fin-de-sprint', { op: 'disable' }, world.deps);
    assert.equal(direct, 2);
    assert.equal(world.writes.length, 0);
  });
});

describe('arguments de la commande', () => {
  const parse = (positionals: string[], rest: Partial<Parameters<typeof parseScheduleArgs>[0]> = {}) => parseScheduleArgs({ positionals, ...rest });

  it('opérations sans option', () => {
    assert.deepEqual(parse(['enable', 'x']), { op: { op: 'enable' }, actionId: 'x' });
    assert.deepEqual(parse(['reprendre', 'x']), { op: { op: 'reprendre' }, actionId: 'x' });
    assert.ok('error' in parse(['enable', 'x'], { heure: '07:30' }));
    assert.ok('error' in parse(['purge', 'x']));
    assert.ok('error' in parse(['enable']));
    assert.ok('error' in parse(['enable', 'x', 'y']));
    assert.ok('error' in parse([]));
  });

  it('set : un modèle par option, validé', () => {
    assert.deepEqual(parse(['set', 'x'], { modele: 'quotidien', heure: '07:30' }), { op: { op: 'set', frequency: { type: 'quotidien', heure: '07:30' }, params: {} }, actionId: 'x' });
    assert.deepEqual(parse(['set', 'x'], { modele: 'hebdomadaire', heure: '12:45', jours: 'mar,lun', semaines: '2', param: ['equipe=RAS'] }), {
      op: { op: 'set', frequency: { type: 'hebdomadaire', jours: ['lun', 'mar'], heure: '12:45', semaines: 2 }, params: { equipe: 'RAS' } }, actionId: 'x',
    });
    assert.deepEqual(parse(['set', 'x'], { modele: 'toutes-les-n-heures', heures: '2', debut: '09:00', fin: '18:00', jours: 'ouvres' }), {
      op: { op: 'set', frequency: { type: 'toutes-les-n-heures', heures: 2, debut: '09:00', fin: '18:00', jours: 'ouvres' }, params: {} }, actionId: 'x',
    });
    // `jours` absent d'un modèle toutes-les-n-heures : tous les jours.
    assert.ok(!('error' in parse(['set', 'x'], { modele: 'toutes-les-n-heures', heures: '2', debut: '09:00', fin: '18:00' })));
  });

  it('set : option étrangère au modèle, valeur invalide, doublon ou forme de --param refusés', () => {
    const bad: Array<Partial<Parameters<typeof parseScheduleArgs>[0]>> = [
      {}, { modele: 'mensuel', heure: '07:30' }, { modele: 'quotidien' }, { modele: 'quotidien', heure: '7h30' },
      { modele: 'quotidien', heure: '07:30', semaines: '2' }, { modele: 'quotidien', heure: '07:30', jours: 'lun' },
      { modele: 'hebdomadaire', heure: '07:30' }, { modele: 'hebdomadaire', heure: '07:30', jours: 'lun', semaines: '5' },
      { modele: 'hebdomadaire', heure: '07:30', jours: 'lundi' }, { modele: 'hebdomadaire', heure: '07:30', jours: 'lun', semaines: 'x' },
      { modele: 'toutes-les-n-heures', heures: '0', debut: '09:00', fin: '18:00' }, { modele: 'toutes-les-n-heures', heures: '2', debut: '18:00', fin: '09:00' },
      { modele: 'toutes-les-n-heures', heures: '2', debut: '09:00', fin: '18:00', jours: 'lun' },
      { modele: 'toutes-les-n-heures', heures: '2', debut: '09:00', fin: '18:00', heure: '07:30' },
      { modele: 'quotidien', heure: '07:30', param: ['pasdegal'] }, { modele: 'quotidien', heure: '07:30', param: ['=v'] },
      { modele: 'quotidien', heure: '07:30', param: ['a=1', 'a=2'] },
    ];
    for (const rest of bad) assert.ok('error' in parse(['set', 'x'], rest), JSON.stringify(rest));
  });
});

describe('script d’écriture et sérialisation', () => {
  it('le script est constant et n’interpole aucune donnée', () => {
    assert.ok(!/\$\{|`/.test(WRITE_SCRIPT), 'pas d’interpolation JavaScript');
    for (const verb of ['Register-ScheduledTask', 'Enable-ScheduledTask', 'Disable-ScheduledTask', 'Unregister-ScheduledTask']) assert.ok(WRITE_SCRIPT.includes(verb), verb);
    assert.ok(!/Invoke-Expression|\biex\b|Start-Process|-Command|cmd\.exe/i.test(WRITE_SCRIPT));
    assert.ok(WRITE_SCRIPT.includes('[Console]::In.ReadToEnd()'));
  });

  it('JSON en ASCII pur : les accents passent en \\uXXXX et se relisent à l’identique', () => {
    const request = { op: 'create', description: 'Créée par iZy OS' };
    const text = asciiJson(request);
    assert.ok(/^[\x20-\x7e]*$/.test(text));
    assert.deepEqual(JSON.parse(text), request);
    assert.ok(text.includes('Cr\\u00e9\\u00e9e'));
  });
});

describe('script d’écriture : analyse de syntaxe seulement', () => {
  it('PowerShell 5.1 analyse le script sans erreur (jamais exécuté)', { skip: process.platform !== 'win32' }, () => {
    const parser = '$tokens = $null; $errors = $null; [void][System.Management.Automation.Language.Parser]::ParseInput([Console]::In.ReadToEnd(), [ref]$tokens, [ref]$errors); '
      + 'if ($errors.Count -gt 0) { $errors | ForEach-Object { [Console]::Error.WriteLine($_.Message) }; exit 3 }';
    const run = spawnSync(
      join(process.env.SystemRoot ?? 'C:\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
      ['-NoProfile', '-NonInteractive', '-Command', parser], { input: WRITE_SCRIPT, encoding: 'utf8', timeout: 30_000 },
    );
    assert.equal(run.status, 0, `${run.stderr}`);
  });
});
