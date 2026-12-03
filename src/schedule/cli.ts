// `agenticos schedule set|enable|disable|delete|reprendre <action>` (#75, ADR-0051) : seul écrivain des tâches.
//
// Toute écriture suit le même chemin : relecture du Planificateur, jugement du périmètre (`judgeTask`, jamais celui du
// serveur), écriture par la fonction injectée, relecture de contrôle. Une tâche hors de `scheduleFolder`, hors modèles,
// ou dont le nom n'est pas celui d'une action planifiable du registre n'est jamais touchée ; la seule écriture permise
// hors de `scheduleFolder` est, par `reprendre`, la désactivation de la tâche héritée reprise (et sa réactivation si la reprise échoue).
// Une tâche est celle d'une action par son nom OU par sa commande (`run <action>`) ; une tâche de scheduleFolder d'un autre nom reste en lecture seule.
// Échéance globale de 100 s (sous le délai du launcher) : jamais deux tâches actives, même interrompue.
// Codes : 0 fait (ou déjà dans cet état), 2 refus motivé, 1 échec technique (lecture, écriture, relecture différente).

import { scheduleFolderProblem } from '../config.ts';
import type { Action } from '../registry/schema.ts';
import type { ScheduledTask } from '../server/schedule.ts';
import { buildTaskCommand, checkParamValues, judgeTask, planifiability, reprisable, TASK_DESCRIPTION, tasksOfAction, timeLimitOf } from './command.ts';
import type { CommandContext } from './command.ts';
import { describeFrequency, MODEL_TYPES, startDateOf, toNativeTrigger, validateFrequency } from './models.ts';
import type { Frequency } from './models.ts';
import type { TaskWriter, WriteRequest } from './writer.ts';

/** Préfixe d'un refus ou d'un échec : le launcher le traduit (409 pour un refus, code 2). */
export const SCHEDULE_PREFIX = 'Planification impossible : ';

export type ScheduleOp =
  | { op: 'set'; frequency: Frequency; params: Record<string, string> }
  | { op: 'enable' | 'disable' | 'delete' | 'reprendre' };

export const SCHEDULE_OPS = ['set', 'enable', 'disable', 'delete', 'reprendre'] as const;

/** Options déjà séparées par `parseArgs`. */
export interface ScheduleArgs {
  positionals: string[];
  modele?: string;
  heure?: string;
  jours?: string;
  semaines?: string;
  heures?: string;
  debut?: string;
  fin?: string;
  param?: string[];
}

const intOf = (text: string | undefined): number | undefined => (text !== undefined && /^\d{1,3}$/.test(text) ? Number(text) : undefined);

/**
 * Lecture des arguments ; renvoie l'opération et l'action, ou un message d'usage. Le modèle est construit puis passé à
 * `validateFrequency`, qui fait foi ; ici on ne refuse que les options qui n'appartiennent pas au modèle choisi.
 */
export function parseScheduleArgs(args: ScheduleArgs): { op: ScheduleOp; actionId: string } | { error: string } {
  const [sub, actionId, ...extra] = args.positionals;
  if (!sub || !(SCHEDULE_OPS as readonly string[]).includes(sub)) return { error: `opération attendue : ${SCHEDULE_OPS.join(', ')}` };
  if (!actionId) return { error: `action manquante : agenticos schedule ${sub} <action>` };
  if (extra.length > 0) return { error: `argument en trop : ${extra[0]!.slice(0, 40)}` };
  const given = ['modele', 'heure', 'jours', 'semaines', 'heures', 'debut', 'fin', 'param'].filter((key) => args[key as keyof ScheduleArgs] !== undefined);
  if (sub !== 'set') {
    if (given.length > 0) return { error: `--${given[0]} ne s’emploie qu’avec set` };
    return { op: { op: sub as 'enable' | 'disable' | 'delete' | 'reprendre' }, actionId };
  }
  const model = args.modele;
  if (model === undefined || !(MODEL_TYPES as readonly string[]).includes(model)) return { error: `--modele attend ${MODEL_TYPES.join(', ')}` };
  const allowed: Record<string, string[]> = {
    quotidien: ['modele', 'heure', 'param'],
    'jours-ouvres': ['modele', 'heure', 'param'],
    hebdomadaire: ['modele', 'heure', 'jours', 'semaines', 'param'],
    'toutes-les-n-heures': ['modele', 'heures', 'debut', 'fin', 'jours', 'param'],
  };
  const stray = given.find((key) => !allowed[model]!.includes(key));
  if (stray) return { error: `--${stray} n’existe pas pour le modèle ${model}` };
  let candidate: Record<string, unknown>;
  if (model === 'quotidien' || model === 'jours-ouvres') candidate = { type: model, heure: args.heure };
  else if (model === 'hebdomadaire') {
    candidate = { type: model, heure: args.heure, semaines: args.semaines === undefined ? 1 : intOf(args.semaines), jours: args.jours === undefined ? [] : args.jours.split(',') };
  } else {
    candidate = { type: model, heures: intOf(args.heures), debut: args.debut, fin: args.fin, jours: args.jours ?? 'tous' };
  }
  const frequency = validateFrequency(candidate);
  if (!frequency.ok) return { error: frequency.reason };
  const params: Record<string, string> = {};
  for (const entry of args.param ?? []) {
    const at = entry.indexOf('=');
    if (at < 1) return { error: '--param attend nom=valeur' };
    const name = entry.slice(0, at);
    if (Object.hasOwn(params, name)) return { error: `--param ${name.slice(0, 40)} donné deux fois` };
    params[name] = entry.slice(at + 1);
  }
  return { op: { op: 'set', frequency: frequency.value, params }, actionId };
}

/** Échéance globale de la commande, sous le délai du launcher (120 s, `SCHEDULE_LAUNCH_TIMEOUT_MS`) : elle coupe proprement, code 1, avant le kill. */
export const SCHEDULE_DEADLINE_MS = 100_000;

export interface ScheduleDeps {
  /** Actions valides du registre. */
  actions: readonly Action[];
  /** `scheduleFolder` de la configuration. */
  scheduleFolder: string;
  /** Dossiers lus du Planificateur. */
  taskFolders: readonly string[];
  context: CommandContext;
  /** Lecture du Planificateur (tous les `taskFolders`). */
  read: () => Promise<ScheduledTask[]>;
  write: TaskWriter;
  /** Heure locale : le StartBoundary d'un nouveau déclencheur est le prochain passage strictement futur. */
  now: () => Date;
  /** Échéance globale en ms (défaut `SCHEDULE_DEADLINE_MS`) ; injectable pour les tests. */
  deadlineMs?: number;
  log: (line: string) => void;
  error: (line: string) => void;
}

const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();
const path = (task: Pick<ScheduledTask, 'folder' | 'name'>): string => `${task.folder}${task.name}`;
const messageOf = (error: unknown): string => (error instanceof Error && error.message.length <= 300 ? error.message : 'erreur inconnue');

class DeadlineError extends Error {
  constructor() {
    super('échéance dépassée');
  }
}

/** Applique une opération ; rend le code de sortie. Ne lève jamais. */
export async function runScheduleOp(actionId: string, change: ScheduleOp, deps: ScheduleDeps): Promise<number> {
  const startedAt = Date.now();
  const deadlineMs = deps.deadlineMs ?? SCHEDULE_DEADLINE_MS;
  let timedOut = false;
  /** Chaque lecture et chaque écriture passe par là : passée l'échéance, plus rien ne part, et l'attente en cours est abandonnée. */
  const within = <T>(work: () => Promise<T>): Promise<T> => {
    const left = startedAt + deadlineMs - Date.now();
    if (timedOut || left <= 0) {
      timedOut = true;
      return Promise.reject(new DeadlineError());
    }
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        timedOut = true;
        reject(new DeadlineError());
      }, left);
      Promise.resolve().then(work).then(
        (value) => { clearTimeout(timer); resolve(value); },
        (error: unknown) => { clearTimeout(timer); reject(error); },
      );
    });
  };
  const action = deps.actions.find((candidate) => candidate.id === actionId);
  const targetPath = `${deps.scheduleFolder}${actionId}`;
  const refuse = (reason: string): number => {
    deps.error(`${SCHEDULE_PREFIX}${reason}`);
    return 2;
  };
  const fail = (reason: string): number => {
    deps.error(`${SCHEDULE_PREFIX}${timedOut ? `délai de ${Math.round(deadlineMs / 1000)} s dépassé : l’état du Planificateur est à vérifier à la main (${targetPath})` : reason}`);
    return 1;
  };
  try {
    return await perform(actionId, action, change, deps, { within, refuse, fail, targetPath, isTimedOut: () => timedOut });
  } catch (error) {
    return fail(`échec inattendu (${messageOf(error)})`);
  }
}

interface Helpers {
  within: <T>(work: () => Promise<T>) => Promise<T>;
  refuse: (reason: string) => number;
  fail: (reason: string) => number;
  targetPath: string;
  isTimedOut: () => boolean;
}

async function perform(actionId: string, action: Action | undefined, change: ScheduleOp, deps: ScheduleDeps, helpers: Helpers): Promise<number> {
  const { within, refuse, fail, targetPath } = helpers;
  if (!action) return refuse(`action inconnue ou invalide au registre : ${actionId.slice(0, 64)}`);
  const folderProblem = scheduleFolderProblem(deps.scheduleFolder, deps.taskFolders);
  if (folderProblem !== null) return refuse(folderProblem);
  const planifiable = planifiability(action);
  if (!planifiable.ok) return refuse(planifiable.reason);
  const systemRoot = deps.context.systemRoot;
  const scope = { scheduleFolder: deps.scheduleFolder, systemRoot };

  // Garde de dernier recours : ce que cette commande a le droit d'écrire, quoi que la logique ci-dessous décide. Hors de
  // `scheduleFolder`, seule la tâche héritée reprise, et seulement pour la désactiver (reprise) ou la réactiver (retour arrière).
  let legacy: { folder: string; name: string } | null = null;
  const write = async (request: WriteRequest): Promise<void> => {
    const inScope = same(request.folder, deps.scheduleFolder) && same(request.name, action.id);
    const legacyToggle = (request.op === 'disable' || request.op === 'enable') && legacy !== null && same(request.folder, legacy.folder) && same(request.name, legacy.name);
    if (!inScope && !legacyToggle) throw new Error('écriture hors du périmètre refusée');
    await within(() => deps.write(request));
  };
  const read = async (quiet = false): Promise<ScheduledTask[] | null> => {
    try {
      return await within(() => deps.read());
    } catch (error) {
      if (!quiet) deps.error(`${SCHEDULE_PREFIX}${helpers.isTimedOut() ? `délai dépassé : l’état du Planificateur est à vérifier à la main (${targetPath})` : `lecture du Planificateur impossible (${messageOf(error)})`}`);
      return null;
    }
  };
  const candidatesOf = (tasks: readonly ScheduledTask[]) => tasksOfAction(action.id, tasks, systemRoot);
  const mineOf = (tasks: readonly ScheduledTask[]) => candidatesOf(tasks).find((task) => same(task.folder, deps.scheduleFolder) && same(task.name, action.id)) ?? null;

  // Validation avant toute lecture : une demande invalide ne touche pas au Planificateur, même en lecture.
  let wanted: { frequency: Frequency; params: Array<[string, string]> } | null = null;
  if (change.op === 'set') {
    const frequency = validateFrequency(change.frequency);
    if (!frequency.ok) return refuse(frequency.reason);
    const params = checkParamValues(planifiable, change.params);
    if (!params.ok) return refuse(params.reason);
    wanted = { frequency: frequency.value, params: params.params };
  }

  const tasks = await read();
  if (tasks === null) return 1;
  const mine = mineOf(tasks);
  // Toute autre tâche qui lance l'action : même nom dans un autre dossier (héritée), ou autre nom (dans scheduleFolder ou ailleurs).
  const others = candidatesOf(tasks).filter((task) => task !== mine && !(same(task.folder, deps.scheduleFolder) && same(task.name, action.id)));
  const legacies = others.filter((task) => !same(task.folder, deps.scheduleFolder));
  const sideTasks = others.filter((task) => same(task.folder, deps.scheduleFolder));
  const activeOther = others.find((task) => task.state !== 'Disabled');
  const activeOtherReason = (task: ScheduledTask): string => (same(task.folder, deps.scheduleFolder)
    ? `la tâche active ${path(task)} lance déjà ${action.id} (gérée hors de la fiche) : sans quoi l’action partirait deux fois`
    : `une tâche active du même nom existe déjà dans ${task.folder} : la reprendre ou la désactiver d’abord, sans quoi l’action partirait deux fois`);

  /**
   * Écrit `frequency` avec `params` sous `scheduleFolder`, puis relit pour contrôler. `anchor` : jour d'ancrage lu, qui garde la phase d'un
   * intervalle de semaines. Rend un code, ou null si tout est conforme (relecture comprise, état actif ou non).
   */
  const createAndCheck = async (frequency: Frequency, params: Array<[string, string]>, anchor: string | undefined, enabled: boolean): Promise<number | null> => {
    const built = buildTaskCommand(deps.context, action.id, params);
    if (!built.ok) return refuse(built.reason);
    const request: WriteRequest = {
      op: 'create', folder: deps.scheduleFolder, name: action.id, ...built.command, trigger: toNativeTrigger(frequency, startDateOf(frequency, deps.now(), anchor)),
      timeLimit: timeLimitOf(action.timeoutMs), enabled, description: TASK_DESCRIPTION,
    };
    try {
      await write(request);
    } catch (error) {
      return fail(`le Planificateur a refusé la tâche (${messageOf(error)})`);
    }
    const after = await read();
    if (after === null) return 1;
    const created = mineOf(after);
    const verdict = created ? judgeTask(action, created, scope) : null;
    const expected = Object.fromEntries(params);
    if (
      !created || !verdict?.modifiable || JSON.stringify(verdict.frequency) !== JSON.stringify(frequency) || JSON.stringify(verdict.params) !== JSON.stringify(expected)
      || (created.state === 'Disabled') === enabled
    ) {
      return fail(`la relecture ne retrouve pas le réglage écrit pour ${targetPath}`);
    }
    return null;
  };

  /** Ancre à garder : même intervalle de semaines que le réglage lu, la phase (la semaine d'ancrage) ne change pas. */
  const anchorFor = (next: Frequency, read: { frequency: Frequency; startDate: string | null }): string | undefined => (
    read.frequency.type === 'hebdomadaire' && next.type === 'hebdomadaire' && read.frequency.semaines === next.semaines && read.startDate ? read.startDate : undefined
  );

  if (change.op === 'set') {
    if (wanted === null) return 1;
    if (activeOther) return refuse(activeOtherReason(activeOther));
    let anchor: string | undefined;
    if (mine) {
      const verdict = judgeTask(action, mine, scope);
      if (!verdict.modifiable) return refuse(`${targetPath} est en lecture seule (${verdict.reason} : ${verdict.detail})`);
      anchor = anchorFor(wanted.frequency, verdict);
    }
    const result = await createAndCheck(wanted.frequency, wanted.params, anchor, mine ? mine.state !== 'Disabled' : true);
    if (result !== null) return result;
    deps.log(`${targetPath} : ${describeFrequency(wanted.frequency)}${mine && mine.state === 'Disabled' ? ' (désactivée)' : ''}`);
    return 0;
  }

  if (change.op === 'reprendre') {
    if (mine) return refuse(`${targetPath} existe déjà : rien à reprendre`);
    if (legacies.length === 0) {
      if (sideTasks.length > 0) return refuse(`${path(sideTasks[0]!)} lance déjà ${action.id} depuis ${deps.scheduleFolder} : gérée hors de la fiche, rien à reprendre`);
      return refuse(`aucune tâche héritée nommée ${action.id} dans les autres dossiers lus`);
    }
    if (legacies.length > 1) return refuse(`plusieurs tâches nommées ${action.id} dans d’autres dossiers (${legacies.map(path).join(', ')}) : reprise ambiguë`);
    const side = sideTasks.find((task) => task.state !== 'Disabled');
    if (side) return refuse(activeOtherReason(side));
    const old = legacies[0]!;
    const taken = reprisable(action, old, scope);
    if (!taken.ok) return refuse(`${path(old)} ne se reprend pas : ${taken.reason}`);
    const params = checkParamValues(planifiable, taken.params);
    if (!params.ok) return refuse(params.reason);
    const wasActive = old.state !== 'Disabled';
    legacy = { folder: old.folder, name: old.name };
    const anchor = taken.frequency.type === 'hebdomadaire' && taken.startDate ? taken.startDate : undefined;

    // 1. Créer la nouvelle DÉSACTIVÉE : tant qu'elle n'est pas relue conforme, l'ancienne reste seule active.
    const created = await createAndCheck(taken.frequency, params.params, anchor, false);
    if (created !== null) return created;
    if (!wasActive) {
      deps.log(`${targetPath} reprend ${path(old)} : ${describeFrequency(taken.frequency)} ; l’ancienne était déjà désactivée, la nouvelle l’est aussi`);
      return 0;
    }

    /** Retour à l'état de départ : nouvelle désactivée, ancienne réactivée. Jamais deux tâches actives, même à mi-chemin (désactiver l'ancienne précède activer la nouvelle). */
    const rollback = async (reason: string): Promise<number> => {
      let newOff = true;
      let oldOn = true;
      await write({ op: 'disable', folder: deps.scheduleFolder, name: action.id }).catch(() => { newOff = false; });
      await write({ op: 'enable', folder: old.folder, name: old.name }).catch(() => { oldOn = false; });
      const state = newOff && oldOn
        ? `retour à l’état de départ : ${path(old)} reste active, ${targetPath} est désactivée`
        : `retour à l’état de départ incomplet (${[newOff ? null : `${targetPath} peut être active`, oldOn ? null : `${path(old)} peut être désactivée`].filter(Boolean).join(' ; ')}) : à vérifier dans le Planificateur`;
      return fail(`${reason} ; ${state}`);
    };

    // 2. Désactiver l'ancienne.
    try {
      await write({ op: 'disable', folder: old.folder, name: old.name });
    } catch (error) {
      return rollback(`${path(old)} n’a pas pu être désactivée (${messageOf(error)})`);
    }
    // 3. Activer la nouvelle.
    try {
      await write({ op: 'enable', folder: deps.scheduleFolder, name: action.id });
    } catch (error) {
      return rollback(`${targetPath} n’a pas pu être activée (${messageOf(error)})`);
    }
    // 4. Relire : la nouvelle active et conforme, l'ancienne désactivée.
    const final = await read(true);
    const now = final === null ? null : mineOf(final);
    const before = final?.find((task) => same(task.folder, old.folder) && same(task.name, old.name));
    if (final === null) return rollback('relecture du Planificateur impossible après la reprise');
    if (now === null || now.state === 'Disabled' || before === undefined || before.state !== 'Disabled') {
      return rollback('la relecture ne confirme pas la reprise');
    }
    deps.log(`${targetPath} reprend ${path(old)} : ${describeFrequency(taken.frequency)} ; l’ancienne est désactivée, pas supprimée`);
    return 0;
  }

  // enable, disable, delete : la tâche de scheduleFolder, reconnue modifiable.
  if (!mine) return refuse(sideTasks.length > 0 ? `${path(sideTasks[0]!)} lance ${action.id} depuis ${deps.scheduleFolder} : gérée hors de la fiche, aucune tâche ${targetPath} à modifier` : `aucune tâche ${targetPath}`);
  const verdict = judgeTask(action, mine, scope);
  if (!verdict.modifiable) return refuse(`${targetPath} est en lecture seule (${verdict.reason} : ${verdict.detail})`);
  if (change.op === 'enable') {
    if (activeOther) return refuse(activeOtherReason(activeOther));
    if (mine.state !== 'Disabled') {
      deps.log(`${targetPath} est déjà active`);
      return 0;
    }
    // Activer réécrit toute la tâche (commande, principal et réglages remis à ceux du poste), jamais seulement l'état : une commande
    // reconnue d'un autre Node ou d'une autre copie du code ne repart pas telle quelle.
    const params = checkParamValues(planifiable, verdict.params);
    if (!params.ok) return refuse(params.reason);
    const result = await createAndCheck(verdict.frequency, params.params, anchorFor(verdict.frequency, verdict), true);
    if (result !== null) return result;
    deps.log(`${targetPath} activée`);
    return 0;
  }
  if (change.op === 'disable' && mine.state === 'Disabled') {
    deps.log(`${targetPath} est déjà désactivée`);
    return 0;
  }
  const request: WriteRequest = { op: change.op, folder: deps.scheduleFolder, name: action.id };
  try {
    await write(request);
  } catch (error) {
    return fail(`le Planificateur a refusé l’opération (${messageOf(error)})`);
  }
  const after = await read();
  if (after === null) return 1;
  const now = mineOf(after);
  const wrong = change.op === 'delete' ? now !== null : now === null || now.state !== 'Disabled';
  if (wrong) return fail(`la relecture ne confirme pas l’opération sur ${targetPath}`);
  deps.log(change.op === 'delete' ? `${targetPath} supprimée` : `${targetPath} désactivée`);
  return 0;
}
