// Ligne de commande et périmètre d'une tâche planifiée (#75, ADR-0051, ADR-0015) : pur.
//
// Ce que l'OS écrit dans le Planificateur est entièrement construit ici, à partir de données validées : l'identifiant
// de l'action vient du registre, les chemins de la configuration et de `process.execPath`, une valeur de paramètre
// d'un jeu fermé de caractères et du motif du manifeste. Rien de ce qui a été lu, saisi ou reçu n'entre tel quel.

import { paramPatternRegExp } from '../registry/schema.ts';
import type { Action, ActionParam } from '../registry/schema.ts';
import type { ScheduledTask } from '../server/schedule.ts';
import { recognizeTriggers } from './models.ts';
import type { Frequency } from './models.ts';

/** Valeur de paramètre écrite dans une tâche : ni espace, ni guillemet, ni tiret en tête, ni `& % ^ |` ; 64 caractères au plus. */
export const SAFE_PARAM_VALUE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/;

export const TASK_DESCRIPTION = 'Créée par iZy OS (agenticos schedule)';
/** Durée limite de la tâche : délai de l'action plus 15 minutes. */
export const TIME_LIMIT_MARGIN_MS = 15 * 60_000;

export interface ChoosableParam {
  name: string;
  /** Motif du manifeste. */
  pattern: string;
  default: string | null;
}

export type Planifiable = { ok: true; choosable: ChoosableParam[] } | { ok: false; reason: string };

/**
 * Une action se planifie si son runner n'est pas `cloud-trigger` et si chacun de ses paramètres est facultatif. Le
 * formulaire ne peut choisir qu'un paramètre `string` qui déclare un `pattern` ; les autres (sans motif, `text`, `path`,
 * `questions`) prennent toujours leur défaut.
 */
export function planifiability(action: Pick<Action, 'runner' | 'params'> & { id?: string }): Planifiable {
  if (action.runner === 'cloud-trigger') return { ok: false, reason: 'une action cloud-trigger se déclenche à distance, pas par le Planificateur' };
  const required = action.params.find((param) => param.required);
  if (required) return { ok: false, reason: `le paramètre ${required.name} est obligatoire : une tâche n’a personne pour le remplir` };
  const choosable = action.params
    .filter((param): param is ActionParam & { pattern: string } => param.type === 'string' && typeof param.pattern === 'string')
    .map((param) => ({ name: param.name, pattern: param.pattern, default: param.default ?? null }));
  return { ok: true, choosable };
}

/** Valeur admissible pour un paramètre choisi : motif du manifeste en entier ET jeu fermé de caractères. */
export function paramValueProblem(param: ChoosableParam, value: string): string | null {
  if (!SAFE_PARAM_VALUE.test(value)) return `valeur de ${param.name} refusée : lettres, chiffres, point, deux-points, tiret et souligné seulement, sans tiret en tête, 64 caractères au plus`;
  let matches = false;
  try {
    matches = paramPatternRegExp(param.pattern).test(value);
  } catch {
    return `motif de ${param.name} illisible`;
  }
  return matches ? null : `valeur de ${param.name} hors du motif du manifeste`;
}

/**
 * Paramètres à écrire. `values` : valeurs choisies par nom. Un nom qui n'est pas un paramètre choisissable est refusé ;
 * une valeur vide ou égale au défaut ne s'écrit pas (l'action prendra son défaut à chaque passage).
 */
export function checkParamValues(
  planifiable: Extract<Planifiable, { ok: true }>, values: unknown,
): { ok: true; params: Array<[string, string]> } | { ok: false; reason: string } {
  if (values === undefined || values === null) return { ok: true, params: [] };
  if (typeof values !== 'object' || Array.isArray(values)) return { ok: false, reason: 'paramètres : un objet nom → valeur attendu' };
  const params: Array<[string, string]> = [];
  for (const [name, value] of Object.entries(values as Record<string, unknown>)) {
    const param = planifiable.choosable.find((candidate) => candidate.name === name);
    if (!param) return { ok: false, reason: `paramètre ${name.slice(0, 40)} : pas modifiable dans une tâche (facultatif, de type string, avec un motif)` };
    if (typeof value !== 'string') return { ok: false, reason: `valeur de ${name} : texte attendu` };
    if (value === '' || value === param.default) continue;
    const problem = paramValueProblem(param, value);
    if (problem !== null) return { ok: false, reason: problem };
    params.push([name, value]);
  }
  // Ordre du manifeste, stable d'une écriture à l'autre.
  params.sort((a, b) => planifiable.choosable.findIndex((p) => p.name === a[0]) - planifiable.choosable.findIndex((p) => p.name === b[0]));
  return { ok: true, params };
}

// --- Construction ---------------------------------------------------------------------------------------------------

export interface CommandContext {
  /** `%SystemRoot%` (ex. `C:\WINDOWS`). */
  systemRoot: string;
  /** `process.execPath` du CLI. */
  nodePath: string;
  /** Racine du code d'AgenticOS (`AGENTICOS_ROOT`). */
  root: string;
}

/** Chemin Windows absolu à lettre de lecteur, sans guillemet, `%` ni caractère de contrôle (le Planificateur développe `%VAR%`). */
export function isSafeTaskPath(value: string): boolean {
  return /^[A-Za-z]:\\/.test(value) && value.length <= 400 && !/["%\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(value) && !value.endsWith('\\');
}

export interface TaskCommand {
  execute: string;
  arguments: string;
  workingDirectory: string;
}

const win = (...parts: string[]): string => parts.join('\\');

/** `<SystemRoot>\System32\conhost.exe --headless "<node>" "<racine>\src\cli.ts" run <action> [--nom=valeur]…`. */
export function buildTaskCommand(
  context: CommandContext, actionId: string, params: ReadonlyArray<readonly [string, string]>,
): { ok: true; command: TaskCommand } | { ok: false; reason: string } {
  if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(actionId)) return { ok: false, reason: 'identifiant d’action invalide' };
  for (const [name, value] of params) {
    if (!/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(name) || !SAFE_PARAM_VALUE.test(value)) return { ok: false, reason: `paramètre ${name.slice(0, 40)} refusé` };
  }
  if (!isSafeTaskPath(context.systemRoot) || !isSafeTaskPath(context.nodePath) || !isSafeTaskPath(context.root)) {
    return { ok: false, reason: 'chemin du poste inutilisable dans une tâche (lettre de lecteur, sans guillemet ni « % »)' };
  }
  const cli = win(context.root, 'src', 'cli.ts');
  return {
    ok: true,
    command: {
      execute: win(context.systemRoot, 'System32', 'conhost.exe'),
      arguments: `--headless "${context.nodePath}" "${cli}" run ${actionId}${params.map(([name, value]) => ` --${name}=${value}`).join('')}`,
      workingDirectory: context.root,
    },
  };
}

/** Durée limite ISO 8601 : délai de l'action plus 15 minutes, arrondi à la minute, 72 h au plus. */
export function timeLimitOf(timeoutMs: number): string {
  const minutes = Math.min(72 * 60, Math.max(1, Math.ceil((timeoutMs + TIME_LIMIT_MARGIN_MS) / 60_000)));
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return `PT${hours > 0 ? `${hours}H` : ''}${rest > 0 || hours === 0 ? `${rest}M` : ''}`;
}

// --- Lecture d'une commande ------------------------------------------------------------------------------------------

const ARGS_PATTERN = /^--headless "([^"]+)" "([^"]+)" run ([a-z0-9][a-z0-9-]{0,63})((?: --[A-Za-z_][A-Za-z0-9_]{0,63}=[^\s"]+)*)$/;

/** Forme stricte d'une commande de tâche : conhost du système, `node.exe`, `src\cli.ts`, `run <action>`, jetons de paramètres à valeur sûre. */
function commandShape(context: Pick<CommandContext, 'systemRoot'>, execute: string, args: string): { node: string; cli: string; id: string; rest: string } | null {
  if (execute.toLowerCase() !== win(context.systemRoot, 'System32', 'conhost.exe').toLowerCase()) return null;
  const match = ARGS_PATTERN.exec(args);
  if (!match) return null;
  const [, node, cli, id, rest] = match as unknown as [string, string, string, string, string];
  if (!/\\node\.exe$/i.test(node) || !/\\src\\cli\.ts$/i.test(cli) || !isSafeTaskPath(node) || !isSafeTaskPath(cli)) return null;
  return { node, cli, id, rest };
}

/** Action que lance une tâche (identifiant de `run <action>`, paramètres non jugés) ; null si la commande n'a pas la forme écrite. */
export function commandTarget(task: Pick<ScheduledTask, 'actions'>, systemRoot: string): string | null {
  if (task.actions.length !== 1) return null;
  return commandShape({ systemRoot }, task.actions[0]!.execute, task.actions[0]!.arguments)?.id ?? null;
}

/** Emplacements de `node` et de `cli.ts` lus dans la commande d'une tâche (forme écrite) ; null sinon. */
export function commandLocations(task: Pick<ScheduledTask, 'actions'>, systemRoot: string): { node: string; cli: string } | null {
  if (task.actions.length !== 1) return null;
  const shape = commandShape({ systemRoot }, task.actions[0]!.execute, task.actions[0]!.arguments);
  return shape ? { node: shape.node, cli: shape.cli } : null;
}

/**
 * Reconnaît la forme écrite par `buildTaskCommand` : conhost du système, un `node.exe`, un `src\cli.ts`, `run <action>`,
 * des paramètres choisissables à valeur sûre. L'emplacement de node et du code peut différer de ceux du poste actuel
 * (mise à jour de node, autre copie du code) : la prochaine écriture les remet à jour. Toute autre forme : `null`.
 */
export function parseTaskCommand(
  planifiable: Extract<Planifiable, { ok: true }>, actionId: string, context: Pick<CommandContext, 'systemRoot'>,
  execute: string, args: string,
): { params: Record<string, string> } | null {
  const shape = commandShape(context, execute, args);
  if (shape === null || shape.id !== actionId) return null;
  const rest = shape.rest;
  const params: Record<string, string> = {};
  for (const token of rest.split(' ').filter((part) => part !== '')) {
    const separator = token.indexOf('=');
    const name = token.slice(2, separator);
    const value = token.slice(separator + 1);
    const param = planifiable.choosable.find((candidate) => candidate.name === name);
    if (!param || Object.hasOwn(params, name) || paramValueProblem(param, value) !== null) return null;
    params[name] = value;
  }
  return { params };
}

// --- Périmètre ------------------------------------------------------------------------------------------------------

export type ReadOnlyReason = 'heritee' | 'hors-modeles' | 'commande' | 'non-planifiable' | 'autre-nom';

export type TaskVerdict =
  | { modifiable: true; frequency: Frequency; params: Record<string, string>; startDate: string | null }
  | { modifiable: false; reason: ReadOnlyReason; detail: string; frequency: Frequency | null; params: Record<string, string> | null; startDate: string | null };

export interface ScopeContext {
  /** Dossier écrit (`scheduleFolder`). */
  scheduleFolder: string;
  systemRoot: string;
}

const sameFolder = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

/**
 * Jugement d'une tâche lue. Modifiable seulement si l'action est planifiable, si la tâche vit dans `scheduleFolder` sous
 * le nom de l'action, si son déclencheur est dans les modèles et si sa commande a la forme écrite. Sinon la raison :
 * `non-planifiable`, `heritee` (autre dossier), `hors-modeles` (avec le libellé lu), `commande`. Le CLI refait ce
 * jugement sur sa propre relecture : celui du serveur ne fait pas foi.
 */
export function judgeTask(action: Pick<Action, 'id' | 'runner' | 'params'> | null, task: ScheduledTask, context: ScopeContext): TaskVerdict {
  const recognized = recognizeTriggers(task.triggers);
  const readOnly = (reason: ReadOnlyReason, detail: string, params: Record<string, string> | null = null): TaskVerdict => ({
    modifiable: false, reason, detail, frequency: recognized.frequency, params, startDate: recognized.startDate,
  });
  const named = action !== null && task.name.toLowerCase() === action.id.toLowerCase();
  if (action === null || (!named && commandTarget(task, context.systemRoot) !== action.id)) return readOnly('non-planifiable', 'aucune action du registre ne porte ce nom');
  const planifiable = planifiability(action);
  if (!planifiable.ok) return readOnly('non-planifiable', planifiable.reason);
  const command = task.actions.length === 1 ? parseTaskCommand(planifiable, action.id, context, task.actions[0]!.execute, task.actions[0]!.arguments) : null;
  if (!sameFolder(task.folder, context.scheduleFolder)) {
    return readOnly('heritee', `la tâche vit dans ${task.folder}, hors de ${context.scheduleFolder}`, command?.params ?? null);
  }
  // Même dossier, autre nom (ex. AgenticOSprune lance `run prune-runs`) : elle planifie l'action, mais se gère hors de la fiche.
  if (!named) return readOnly('autre-nom', `Planifiée par la tâche ${task.folder}${task.name}, gérée hors de la fiche.`, command?.params ?? null);
  if (recognized.frequency === null) return readOnly('hors-modeles', recognized.label);
  if (command === null) return readOnly('commande', 'la ligne de commande n’a pas la forme écrite par iZy OS');
  return { modifiable: true, frequency: recognized.frequency, params: command.params, startDate: recognized.startDate };
}

/**
 * Une tâche héritée se reprend si son déclencheur est dans les modèles et si sa commande lance `run <action>` avec des
 * paramètres permis. Rend ce qu'il faut recréer, ou la raison du refus.
 */
export function reprisable(
  action: Pick<Action, 'id' | 'runner' | 'params'>, task: ScheduledTask, context: Pick<ScopeContext, 'systemRoot'>,
): { ok: true; frequency: Frequency; params: Record<string, string>; startDate: string | null } | { ok: false; reason: string } {
  const planifiable = planifiability(action);
  if (!planifiable.ok) return { ok: false, reason: planifiable.reason };
  const recognized = recognizeTriggers(task.triggers);
  if (recognized.frequency === null) return { ok: false, reason: `son déclencheur sort des modèles (${recognized.label})` };
  const command = task.actions.length === 1 ? parseTaskCommand(planifiable, action.id, context, task.actions[0]!.execute, task.actions[0]!.arguments) : null;
  if (command === null) return { ok: false, reason: 'sa ligne de commande n’a pas la forme `agenticos run <action>`' };
  return { ok: true, frequency: recognized.frequency, params: command.params, startDate: recognized.startDate };
}

/**
 * Tâches qui planifient une action : celles qui portent son nom, quel que soit leur dossier, et celles dont la commande lance
 * `run <action>` sous un autre nom (ex. `\AgenticOS\prune` lance `run prune-runs`). Une action ne doit partir qu'une fois par passage.
 */
export function tasksOfAction(actionId: string, tasks: readonly ScheduledTask[], systemRoot: string): ScheduledTask[] {
  const id = actionId.toLowerCase();
  return tasks.filter((task) => task.name.toLowerCase() === id || commandTarget(task, systemRoot)?.toLowerCase() === id);
}
