// `agenticos schedule set|enable|disable|delete|reprendre <action>` (#75, ADR-0051) : seul écrivain des tâches.
//
// Toute écriture suit le même chemin : relecture du Planificateur, jugement du périmètre (`judgeTask`, jamais celui du
// serveur), écriture par la fonction injectée, relecture de contrôle. Une tâche hors de `scheduleFolder`, hors modèles,
// ou dont le nom n'est pas celui d'une action planifiable du registre n'est jamais touchée ; la seule écriture permise
// hors de `scheduleFolder` est la désactivation, par `reprendre`, de la tâche héritée reprise.
// Codes : 0 fait (ou déjà dans cet état), 2 refus motivé, 1 échec technique (lecture, écriture, relecture différente).

import { scheduleFolderProblem } from '../config.ts';
import type { Action } from '../registry/schema.ts';
import type { ScheduledTask } from '../server/schedule.ts';
import { buildTaskCommand, checkParamValues, judgeTask, planifiability, reprisable, TASK_DESCRIPTION, timeLimitOf } from './command.ts';
import type { CommandContext } from './command.ts';
import { describeFrequency, MODEL_TYPES, toNativeTrigger, validateFrequency } from './models.ts';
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
  /** Jour local `YYYY-MM-DD`, ancrage d'un nouveau déclencheur. */
  today: () => string;
  log: (line: string) => void;
  error: (line: string) => void;
}

const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();
const path = (task: Pick<ScheduledTask, 'folder' | 'name'>): string => `${task.folder}${task.name}`;
const messageOf = (error: unknown): string => (error instanceof Error && error.message.length <= 300 ? error.message : 'erreur inconnue');

/** Applique une opération ; rend le code de sortie. Ne lève jamais. */
export async function runScheduleOp(actionId: string, change: ScheduleOp, deps: ScheduleDeps): Promise<number> {
  const refuse = (reason: string): number => {
    deps.error(`${SCHEDULE_PREFIX}${reason}`);
    return 2;
  };
  const fail = (reason: string): number => {
    deps.error(`${SCHEDULE_PREFIX}${reason}`);
    return 1;
  };
  const action = deps.actions.find((candidate) => candidate.id === actionId);
  if (!action) return refuse(`action inconnue ou invalide au registre : ${actionId.slice(0, 64)}`);
  const folderProblem = scheduleFolderProblem(deps.scheduleFolder, deps.taskFolders);
  if (folderProblem !== null) return refuse(folderProblem);
  const planifiable = planifiability(action);
  if (!planifiable.ok) return refuse(planifiable.reason);
  const scope = { scheduleFolder: deps.scheduleFolder, systemRoot: deps.context.systemRoot };

  // Garde de dernier recours : ce que cette commande a le droit d'écrire, quoi que la logique ci-dessous décide.
  let legacyFolder: string | null = null;
  const write = async (request: WriteRequest): Promise<void> => {
    const inScope = same(request.folder, deps.scheduleFolder) && same(request.name, action.id);
    const legacyDisable = request.op === 'disable' && legacyFolder !== null && same(request.folder, legacyFolder) && same(request.name, action.id);
    if (!inScope && !legacyDisable) throw new Error('écriture hors du périmètre refusée');
    await deps.write(request);
  };
  const read = async (): Promise<ScheduledTask[] | null> => {
    try {
      return await deps.read();
    } catch (error) {
      deps.error(`${SCHEDULE_PREFIX}lecture du Planificateur impossible (${messageOf(error)})`);
      return null;
    }
  };
  const named = (tasks: readonly ScheduledTask[]) => tasks.filter((task) => same(task.name, action.id));
  const mineOf = (tasks: readonly ScheduledTask[]) => named(tasks).find((task) => same(task.folder, deps.scheduleFolder)) ?? null;
  const targetPath = `${deps.scheduleFolder}${action.id}`;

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
  const others = named(tasks).filter((task) => !same(task.folder, deps.scheduleFolder));
  const activeOther = others.find((task) => task.state !== 'Disabled');

  /** Écrit `frequency` avec `params` sous `scheduleFolder`, puis relit pour contrôler. Rend un code, ou null si tout est conforme. */
  const createAndCheck = async (frequency: Frequency, params: Array<[string, string]>, startDate: string, enabled: boolean): Promise<number | null> => {
    const built = buildTaskCommand(deps.context, action.id, params);
    if (!built.ok) return refuse(built.reason);
    const request: WriteRequest = {
      op: 'create', folder: deps.scheduleFolder, name: action.id, ...built.command, trigger: toNativeTrigger(frequency, startDate),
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
    if (!created || !verdict?.modifiable || JSON.stringify(verdict.frequency) !== JSON.stringify(frequency) || JSON.stringify(verdict.params) !== JSON.stringify(expected)) {
      return fail(`la relecture ne retrouve pas le réglage écrit pour ${targetPath}`);
    }
    return null;
  };

  const today = deps.today();

  if (change.op === 'set') {
    if (wanted === null) return 1;
    if (activeOther) return refuse(`une tâche active du même nom existe déjà dans ${activeOther.folder} : la reprendre ou la désactiver d’abord, sans quoi l’action partirait deux fois`);
    let startDate = today;
    if (mine) {
      const verdict = judgeTask(action, mine, scope);
      if (!verdict.modifiable) return refuse(`${targetPath} est en lecture seule (${verdict.reason} : ${verdict.detail})`);
      // Même intervalle de semaines : la phase (la semaine d'ancrage) ne change pas.
      if (verdict.frequency.type === 'hebdomadaire' && wanted.frequency.type === 'hebdomadaire' && verdict.frequency.semaines === wanted.frequency.semaines && verdict.startDate) {
        startDate = verdict.startDate;
      }
    }
    const result = await createAndCheck(wanted.frequency, wanted.params, startDate, mine ? mine.state !== 'Disabled' : true);
    if (result !== null) return result;
    deps.log(`${targetPath} : ${describeFrequency(wanted.frequency)}${mine && mine.state === 'Disabled' ? ' (désactivée)' : ''}`);
    return 0;
  }

  if (change.op === 'reprendre') {
    if (mine) return refuse(`${targetPath} existe déjà : rien à reprendre`);
    if (others.length === 0) return refuse(`aucune tâche héritée nommée ${action.id} dans les autres dossiers lus`);
    if (others.length > 1) return refuse(`plusieurs tâches nommées ${action.id} dans d’autres dossiers (${others.map(path).join(', ')}) : reprise ambiguë`);
    const legacy = others[0]!;
    const taken = reprisable(action, legacy, scope);
    if (!taken.ok) return refuse(`${path(legacy)} ne se reprend pas : ${taken.reason}`);
    const params = checkParamValues(planifiable, taken.params);
    if (!params.ok) return refuse(params.reason);
    const wasActive = legacy.state !== 'Disabled';
    const created = await createAndCheck(taken.frequency, params.params, taken.startDate ?? today, wasActive);
    if (created !== null) {
      // Jamais deux tâches actives : la nouvelle ne reste pas active à côté de l'ancienne si elle n'a pas été reconnue conforme.
      await write({ op: 'disable', folder: deps.scheduleFolder, name: action.id }).catch(() => undefined);
      return created;
    }
    if (wasActive) {
      legacyFolder = legacy.folder;
      let disabled = true;
      try {
        await write({ op: 'disable', folder: legacy.folder, name: legacy.name });
      } catch {
        disabled = false;
      }
      if (disabled) {
        const final = await read();
        const old = final?.find((task) => same(task.folder, legacy.folder) && same(task.name, legacy.name));
        disabled = old !== undefined && old.state === 'Disabled';
      }
      if (!disabled) {
        let undone = true;
        await write({ op: 'disable', folder: deps.scheduleFolder, name: action.id }).catch(() => { undone = false; });
        return fail(`${path(legacy)} n’a pas pu être désactivée ; ${undone ? `${targetPath} a été désactivée aussi : seule l’ancienne reste active` : `${targetPath} est active aussi : la désactiver à la main`}`);
      }
    }
    deps.log(`${targetPath} reprend ${path(legacy)} : ${describeFrequency(taken.frequency)} ; ${wasActive ? 'l’ancienne est désactivée, pas supprimée' : 'l’ancienne était déjà désactivée'}`);
    return 0;
  }

  // enable, disable, delete : la tâche de scheduleFolder, reconnue modifiable.
  if (!mine) return refuse(`aucune tâche ${targetPath}`);
  const verdict = judgeTask(action, mine, scope);
  if (!verdict.modifiable) return refuse(`${targetPath} est en lecture seule (${verdict.reason} : ${verdict.detail})`);
  const request: WriteRequest = { op: change.op, folder: deps.scheduleFolder, name: action.id };
  if (change.op === 'enable') {
    if (activeOther) return refuse(`une tâche active du même nom existe déjà dans ${activeOther.folder} : la reprendre ou la désactiver d’abord`);
    if (mine.state !== 'Disabled') {
      deps.log(`${targetPath} est déjà active`);
      return 0;
    }
  } else if (change.op === 'disable' && mine.state === 'Disabled') {
    deps.log(`${targetPath} est déjà désactivée`);
    return 0;
  }
  try {
    await write(request);
  } catch (error) {
    return fail(`le Planificateur a refusé l’opération (${messageOf(error)})`);
  }
  const after = await read();
  if (after === null) return 1;
  const now = mineOf(after);
  const wrong = change.op === 'delete' ? now !== null : change.op === 'enable' ? now === null || now.state === 'Disabled' : now === null || now.state !== 'Disabled';
  if (wrong) return fail(`la relecture ne confirme pas l’opération sur ${targetPath}`);
  deps.log(change.op === 'delete' ? `${targetPath} supprimée` : change.op === 'enable' ? `${targetPath} activée` : `${targetPath} désactivée`);
  return 0;
}
