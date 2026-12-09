// Tâches du Planificateur de tâches Windows (R24, ADR-0004, ADR-0018) : lecture seule, asynchrone, en cache.
//
// Le Planificateur reste l'ordonnanceur ; le serveur lit seulement l'état de ses tâches pour afficher, sur l'écran
// Actions, le prochain passage d'une action planifiée et le résultat du dernier. Rien n'est écrit, rien n'est gardé
// qu'une nouvelle lecture ne redonne : le cache se perd au redémarrage et se refait à la première requête.
//
// La commande est fixe (ADR-0015) : un script PowerShell constant passé par -EncodedCommand. Les dossiers à lire
// arrivent par l'entrée standard, en JSON, après validation ; aucune donnée lue ou configurée n'entre dans la ligne
// de commande. Une lecture ne bloque jamais une requête : la route sert le dernier instantané et relance la lecture
// en arrière-plan quand il a plus d'une minute. Un échec devient une erreur de /api/health, jamais un plantage.

import { execFile } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import path from 'node:path';
import { currentConfig, MAX_TASK_FOLDERS, TASK_FOLDER_PATTERN } from '../config.ts';
import { commandLocations, commandTarget, judgeTask, planifiability, reprisable, tasksOfAction } from '../schedule/command.ts';
import type { ChoosableParam, ReadOnlyReason } from '../schedule/command.ts';
import { describeFrequency, recognizeTriggers } from '../schedule/models.ts';
import type { Frequency, RawTrigger } from '../schedule/models.ts';
import type { Action } from '../registry/schema.ts';
import type { IndexError } from './index.ts';
import type { HealthEntry } from './health.ts';
import type { ProviderStatus } from '../contract/providers.ts';
import type { RunSummary } from './view.ts';
import { stripBom } from '../util/guards.ts';

/** Âge au-delà duquel une requête relance la lecture en arrière-plan. */
export const SCHEDULE_TTL_MS = 60_000;
/** Une lecture qui dépasse ce délai est abandonnée (premier lancement de PowerShell : 5 s environ). */
export const SCHEDULE_TIMEOUT_MS = 30_000;
const MAX_TASKS = 200;
const MAX_OUTPUT = 512 * 1024;

/** Codes du Planificateur qui ne disent pas un lancement raté : en cours, jamais lancée, en file, arrêtée par l'utilisateur. */
const NEUTRAL_RESULTS = new Set([0, 0x41301, 0x41303, 0x41325, 0x41306]);
/** Fenêtre où un run répond à un passage de la tâche. */
const MATCH_BEFORE_MS = 2 * 60_000;
const MATCH_AFTER_MS = 10 * 60_000;

export interface ScheduledTask {
  /** Dossier du Planificateur, ex. `\AgentPO\`. */
  folder: string;
  name: string;
  /** État du Planificateur : Ready, Running, Disabled, Queued, Unknown. */
  state: string;
  nextRunAt: string | null;
  lastRunAt: string | null;
  /** Dernier code de résultat (entier non signé : 0xC000013A se lit 3221225786) ; null s'il manque. */
  lastResult: number | null;
  /** Déclencheurs tels que le Planificateur les rend (#75) ; `recognizeTriggers` les juge, jamais ce champ. */
  triggers: RawTrigger[];
  /** Actions de la tâche (#75) : exécutable et arguments, lus tels quels. */
  actions: RawTaskAction[];
}

export interface RawTaskAction {
  execute: string;
  arguments: string;
}

export interface ScheduleSnapshot {
  tasks: ScheduledTask[];
  /** Fin de la dernière lecture réussie ; null avant la première. */
  readAt: string | null;
  /** Une lecture est en cours (la première, ou un rafraîchissement). */
  pending: boolean;
  error: { message: string; at: string } | null;
}

/** Lecture brute : rend la sortie standard du script (JSON). Injectable pour les tests. */
export type TaskRead = (folders: readonly string[]) => { output: Promise<string>; cancel: () => void };

/**
 * Script constant : lit les dossiers reçus sur l'entrée standard, rend un tableau JSON compact sur la sortie.
 * LastRunTime d'une tâche jamais lancée vaut 1999-11-30 : toute date avant 2000 devient null.
 */
const SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  "$ProgressPreference = 'SilentlyContinue'",
  '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
  // Pas de pipeline : PowerShell 5.1 y passe un tableau JSON comme un seul objet, que [string] joindrait par des espaces.
  '$folders = ConvertFrom-Json ([Console]::In.ReadToEnd())',
  '$iso = { param($d) if ($d -and $d.Year -ge 2000) { $d.ToUniversalTime().ToString(\'o\') } else { $null } }',
  '$out = New-Object System.Collections.ArrayList',
  'foreach ($folder in $folders) {',
  '  foreach ($task in @(Get-ScheduledTask -TaskPath ([string]$folder) -ErrorAction SilentlyContinue)) {',
  // Une tâche illisible (accès refusé) est sautée et signalée sur l'erreur standard : elle ne fait pas échouer les autres.
  '    try {',
  '      $info = $task | Get-ScheduledTaskInfo',
  // Déclencheurs et actions (#75) : chaînes brutes, jugées côté Node. [string] sur une durée vide rend ''.
  '      $triggers = New-Object System.Collections.ArrayList',
  '      foreach ($t in @($task.Triggers)) {',
  '        [void]$triggers.Add([ordered]@{',
  '          type = (([string]$t.CimClass.CimClassName).Replace(\'MSFT_Task\', \'\').Replace(\'Trigger\', \'\'))',
  '          startBoundary = [string]$t.StartBoundary; endBoundary = [string]$t.EndBoundary; enabled = [bool]$t.Enabled',
  '          randomDelay = [string]$t.RandomDelay; repetitionInterval = [string]$t.Repetition.Interval; repetitionDuration = [string]$t.Repetition.Duration',
  '          daysInterval = $t.DaysInterval; weeksInterval = $t.WeeksInterval; daysOfWeek = $t.DaysOfWeek',
  '        })',
  '      }',
  '      $actions = New-Object System.Collections.ArrayList',
  '      foreach ($a in @($task.Actions)) { [void]$actions.Add([ordered]@{ execute = [string]$a.Execute; arguments = [string]$a.Arguments }) }',
  '      [void]$out.Add([ordered]@{',
  '        folder = $task.TaskPath; name = $task.TaskName; state = [string]$task.State',
  '        nextRunAt = & $iso $info.NextRunTime; lastRunAt = & $iso $info.LastRunTime',
  '        lastResult = [int64]$info.LastTaskResult',
  '        triggers = $triggers.ToArray(); actions = $actions.ToArray()',
  '      })',
  '    } catch {',
  "      [Console]::Error.WriteLine('tache illisible ' + $task.TaskPath + $task.TaskName + ' : ' + $_.Exception.Message)",
  '    }',
  '  }',
  '}',
  'ConvertTo-Json -InputObject @($out) -Compress -Depth 5',
].join('\n');

const ENCODED = Buffer.from(SCRIPT, 'utf16le').toString('base64');

/** PowerShell 5.1 par chemin absolu : une tâche planifiée n'a pas le PATH d'une session interactive. */
export function powershellPath(env = process.env): string {
  return path.join(env.SystemRoot ?? env.windir ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
}

/**
 * Garde de test (#75) : sous `node --test` (NODE_TEST_CONTEXT, hérité par les process fils), ni la lecture ni l'écriture réelles du
 * Planificateur ne s'exécutent, sauf `AGENTICOS_SCHEDULER_REAL=1`, que rien ne pose. Un test injecte un lecteur ou un écrivain factice.
 */
export function assertSchedulerAllowed(what: string, env = process.env): void {
  if (env.NODE_TEST_CONTEXT !== undefined && env.AGENTICOS_SCHEDULER_REAL !== '1') {
    throw new Error(`${what} du vrai Planificateur refusée sous node --test : injecter un faux (AGENTICOS_SCHEDULER_REAL=1 pour une preuve réelle)`);
  }
}

/** Longueur maximale de l'erreur standard journalisée. */
export const SCHEDULE_STDERR_MAX = 500;

/**
 * Erreur standard de la lecture, pour le journal du serveur : une ligne, sans caractère de contrôle, chemins absolus
 * (lecteur ou réseau) remplacés par `<chemin>`, 500 caractères au plus ; null si elle est vide.
 */
export function sanitizeStderr(text: string): string | null {
  const line = text
    .replace(/\r?\n/g, ' | ')
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ')
    .replace(/\b[A-Za-z]:[\\/][^\s'"|]*/g, '<chemin>')
    .replace(/\\\\[^\s'"|\\]+\\[^\s'"|]*/g, '<chemin>')
    .replace(/\s+/g, ' ')
    .replace(/^[\s|]+|[\s|]+$/g, '');
  if (line === '') return null;
  return line.length > SCHEDULE_STDERR_MAX ? `${line.slice(0, SCHEDULE_STDERR_MAX - 1)}…` : line;
}

/**
 * Lecture réelle : PowerShell détaché de toute console, dossiers par l'entrée standard. L'erreur standard (tâche
 * illisible sautée, échec du script) part au journal du serveur par `log`, nettoyée ; jamais dans /api/health.
 */
export function powerShellReader(log: (line: string) => void = (line) => console.error(line)): TaskRead {
  return (folders) => {
    assertSchedulerAllowed('Lecture');
    let child: ChildProcess | null = null;
    const output = new Promise<string>((resolve, reject) => {
      child = execFile(
        powershellPath(),
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', ENCODED],
        { timeout: SCHEDULE_TIMEOUT_MS, windowsHide: true, maxBuffer: MAX_OUTPUT, encoding: 'utf8' },
        (error, stdout, stderr) => {
          const detail = sanitizeStderr(String(stderr ?? ''));
          if (detail) log(`Planificateur de tâches : ${error ? 'lecture en échec' : 'lecture partielle'} : ${detail}`);
          if (error) reject(error);
          else resolve(stdout);
        },
      );
      child.stdin?.on('error', () => undefined);
      child.stdin?.end(JSON.stringify(folders));
    });
    return { output, cancel: () => child?.kill() };
  };
}

export const readWithPowerShell: TaskRead = powerShellReader();

/** Garde les dossiers de forme `\`, ou `\Nom\` (`TASK_FOLDER_PATTERN`, config.ts), 8 au plus ; les autres sont rejetés. */
export function validFolders(folders: readonly string[]): { folders: string[]; rejected: string[] } {
  const kept: string[] = [];
  const rejected: string[] = [];
  for (const folder of folders) {
    if (kept.includes(folder)) continue;
    if (TASK_FOLDER_PATTERN.test(folder) && kept.length < MAX_TASK_FOLDERS) kept.push(folder);
    else rejected.push(folder);
  }
  return { folders: kept, rejected };
}

/**
 * Dossiers lus : `AGENTICOS_TASK_FOLDERS` (séparés par `;`), sinon `taskFolders` de la configuration (ADR-0026), sinon
 * `\AgenticOS\` seul ; un dossier de fournisseur (les routines d'AgentPO) se déclare dans la configuration.
 * Liste vide : aucune lecture.
 */
export function foldersFromEnv(env = process.env, configured: readonly string[] = currentConfig().values.taskFolders): string[] {
  const raw = env.AGENTICOS_TASK_FOLDERS;
  if (raw === undefined) return [...configured];
  return raw.split(';').map((folder) => folder.trim()).filter((folder) => folder !== '');
}

const isoOrNull = (value: unknown): string | null =>
  typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? new Date(value).toISOString() : null;

/** Sortie du script → tâches ; une entrée de mauvaise forme est ignorée, une sortie qui n'est pas un tableau lève. */
export function parseTasks(output: string): ScheduledTask[] {
  const trimmed = stripBom(output).trim();
  const parsed: unknown = trimmed === '' ? [] : JSON.parse(trimmed);
  // PowerShell 5.1 rend un objet seul (pas un tableau) quand il n'y a qu'une tâche, malgré @().
  const list = Array.isArray(parsed) ? parsed : parsed !== null && typeof parsed === 'object' ? [parsed] : null;
  if (list === null) throw new Error('sortie inattendue');
  const tasks: ScheduledTask[] = [];
  for (const item of list.slice(0, MAX_TASKS)) {
    const raw = item as Record<string, unknown> | null;
    if (!raw || typeof raw.name !== 'string' || typeof raw.folder !== 'string' || raw.name === '') continue;
    tasks.push({
      folder: raw.folder,
      name: raw.name,
      state: typeof raw.state === 'string' ? raw.state : 'Unknown',
      nextRunAt: isoOrNull(raw.nextRunAt),
      lastRunAt: isoOrNull(raw.lastRunAt),
      lastResult: typeof raw.lastResult === 'number' && Number.isFinite(raw.lastResult) ? raw.lastResult : null,
      triggers: parseTriggers(raw.triggers),
      actions: parseActions(raw.actions),
    });
  }
  return tasks;
}

const text = (value: unknown, max = 600): string | null => (typeof value === 'string' ? value.slice(0, max) : null);
const intOrNull = (value: unknown): number | null => (typeof value === 'number' && Number.isInteger(value) ? value : null);
/** PowerShell 5.1 rend un objet seul, pas un tableau, quand il n'y a qu'un élément. */
const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : value !== null && typeof value === 'object' ? [value] : []);

function parseTriggers(value: unknown): RawTrigger[] {
  const triggers: RawTrigger[] = [];
  for (const item of listOf(value).slice(0, 10)) {
    const raw = item as Record<string, unknown> | null;
    if (!raw || typeof raw.type !== 'string') continue;
    triggers.push({
      type: raw.type.slice(0, 40), startBoundary: text(raw.startBoundary, 64), endBoundary: text(raw.endBoundary, 64), enabled: raw.enabled !== false,
      randomDelay: text(raw.randomDelay, 32), repetitionInterval: text(raw.repetitionInterval, 32), repetitionDuration: text(raw.repetitionDuration, 32),
      daysInterval: intOrNull(raw.daysInterval), weeksInterval: intOrNull(raw.weeksInterval), daysOfWeek: intOrNull(raw.daysOfWeek),
    });
  }
  return triggers;
}

function parseActions(value: unknown): RawTaskAction[] {
  const actions: RawTaskAction[] = [];
  for (const item of listOf(value).slice(0, 10)) {
    const raw = item as Record<string, unknown> | null;
    if (!raw || typeof raw.execute !== 'string') continue;
    actions.push({ execute: raw.execute.slice(0, 400), arguments: text(raw.arguments, 1200) ?? '' });
  }
  return actions;
}

/** Code lisible : décimal tant qu'il est petit (code de sortie d'un script), hexadécimal au-delà (0xC000013A). */
export function resultCode(code: number): string {
  return code >= 0 && code <= 0xffff ? String(code) : `0x${(code >>> 0).toString(16).toUpperCase().padStart(8, '0')}`;
}

const messageOf = (error: unknown): string => {
  const err = error as (NodeJS.ErrnoException & { killed?: boolean; signal?: string }) | null;
  if (err?.killed || err?.signal === 'SIGTERM') return `lecture abandonnée après ${SCHEDULE_TIMEOUT_MS / 1000} s`;
  if (typeof err?.code === 'string') return err.code;
  if (error instanceof SyntaxError) return 'sortie JSON illisible';
  // Jamais le message complet : il peut citer la ligne de commande et des chemins.
  return error instanceof Error && error.message.length <= 120 && !/[A-Za-z]:\\/.test(error.message) ? error.message : 'échec de la lecture';
};

export interface ScheduleReaderOptions {
  folders?: readonly string[];
  read?: TaskRead;
  ttlMs?: number;
  now?: () => number;
  /** Appelé quand une lecture change la liste lue (le serveur émet alors `rescan` sur le flux). */
  onChange?: () => void;
}

/** Cache des tâches planifiées : `current()` ne bloque jamais, il relance une lecture quand l'instantané a vieilli. */
export class ScheduleReader {
  private readonly folders: string[];
  private readonly rejected: string[];
  private readonly read: TaskRead;
  private readonly ttl: number;
  private readonly now: () => number;
  private readonly onChange: (() => void) | undefined;
  private tasks: ScheduledTask[] = [];
  private readAt: number | null = null;
  /** Début de la dernière tentative, réussie ou non : une panne ne relance pas une lecture à chaque requête. */
  private triedAt: number | null = null;
  private error: { message: string; at: string } | null = null;
  private inFlight: { cancel: () => void; done: Promise<void> } | null = null;
  private stopped = false;
  private lastJson = '[]';

  constructor(options: ScheduleReaderOptions = {}) {
    const { folders, rejected } = validFolders(options.folders ?? foldersFromEnv());
    this.folders = folders;
    this.rejected = rejected;
    this.read = options.read ?? readWithPowerShell;
    this.ttl = options.ttlMs ?? SCHEDULE_TTL_MS;
    this.now = options.now ?? Date.now;
    this.onChange = options.onChange;
  }

  /** Dossiers lus (validés) : sert à vérifier que `scheduleFolder` en fait partie. */
  get folderList(): readonly string[] {
    return this.folders;
  }

  /** Dernier instantané ; relance une lecture en arrière-plan s'il a vieilli (jamais deux à la fois). */
  current(): ScheduleSnapshot {
    if (this.folders.length > 0 && !this.stopped && !this.inFlight && (this.triedAt === null || this.now() - this.triedAt >= this.ttl)) {
      void this.refresh();
    }
    return {
      tasks: this.tasks,
      readAt: this.readAt === null ? null : new Date(this.readAt).toISOString(),
      pending: this.inFlight !== null,
      error: this.error,
    };
  }

  /** Lit maintenant (ou attend la lecture en cours). Ne lève jamais. */
  refresh(): Promise<void> {
    if (this.inFlight) return this.inFlight.done;
    if (this.stopped || this.folders.length === 0) return Promise.resolve();
    this.triedAt = this.now();
    let handle: ReturnType<TaskRead>;
    try {
      handle = this.read(this.folders);
    } catch (error) {
      this.fail(error);
      return Promise.resolve();
    }
    const done = handle.output.then(
      (output) => {
        if (this.stopped) return;
        const tasks = parseTasks(output);
        this.tasks = tasks;
        this.readAt = this.now();
        this.error = null;
        const json = JSON.stringify(tasks);
        if (json !== this.lastJson) {
          this.lastJson = json;
          this.onChange?.();
        }
      },
    ).catch((error: unknown) => {
      if (!this.stopped) this.fail(error);
    }).finally(() => {
      this.inFlight = null;
    });
    this.inFlight = { cancel: handle.cancel, done };
    return done;
  }

  private fail(error: unknown): void {
    // Les tâches lues avant restent affichées : une panne de lecture ne vide pas l'écran.
    this.error = { message: `Planificateur de tâches illisible : ${messageOf(error)}`, at: new Date(this.now()).toISOString() };
  }

  /** Erreurs pour /api/health : lecture en échec, dossier configuré refusé. */
  healthErrors(): IndexError[] {
    const errors: IndexError[] = [];
    if (this.error) errors.push({ id: 'planificateur', ...this.error });
    for (const folder of this.rejected) {
      errors.push({ id: `planificateur:dossier:${folder.slice(0, 60)}`, message: `dossier du Planificateur refusé : « ${folder.slice(0, 60)} » (forme attendue \\Nom\\)`, at: new Date(this.now()).toISOString() });
    }
    return errors;
  }

  /**
   * Relit le Planificateur après une écriture : une lecture déjà en vol a commencé avant elle et serait périmée, on l'attend puis on en lance
   * une neuve. Ne lève jamais ; rend faux si la relecture a échoué (la vue du cache est alors périmée).
   */
  async refreshFresh(): Promise<boolean> {
    if (this.inFlight) await this.inFlight.done;
    await this.refresh();
    // Réussie si une lecture neuve a abouti : sinon la vue servie est celle d'avant l'écriture.
    return this.error === null;
  }

  /** Arrête la lecture en cours (fermeture du serveur) ; plus aucune lecture ensuite. */
  stop(): void {
    this.stopped = true;
    this.inFlight?.cancel();
  }
}

// --- Rapprochement tâche → action -------------------------------------------------------------------------------

/**
 * Tâche d'une action : celle dont le nom est l'identifiant de l'action (convention, ADR-0018), quel que soit son
 * dossier. Avant la bascule, `\AgentPO\audit-hygiene` lançait Invoke-Routine.ps1, aujourd'hui retiré ; la même tâche
 * (ou sa remplaçante sous `\AgenticOS\`) lance `agenticos run audit-hygiene` : le nom n'a pas changé, le rapprochement tient.
 * Si deux dossiers portent le même nom, la tâche active passe avant la désactivée, puis la plus proche à venir.
 */
export function taskFor(actionId: string, tasks: readonly ScheduledTask[], systemRoot?: string): ScheduledTask | null {
  const wanted = actionId.toLowerCase();
  // Avec `systemRoot`, une tâche qui lance `run <action>` sous un autre nom compte aussi (#75).
  const candidates = systemRoot === undefined ? tasks.filter((task) => task.name.toLowerCase() === wanted) : tasksOfAction(actionId, tasks, systemRoot);
  if (candidates.length === 0) return null;
  const rank = (task: ScheduledTask): [number, number] => [
    task.state === 'Disabled' ? 1 : 0,
    task.nextRunAt === null ? Number.POSITIVE_INFINITY : Date.parse(task.nextRunAt),
  ];
  return [...candidates].sort((a, b) => {
    const [ra, rb] = [rank(a), rank(b)];
    return ra[0] - rb[0] || ra[1] - rb[1];
  })[0];
}

export interface PlannedRun {
  id: string;
  status: RunSummary['status'];
  at: string;
}

/** Ce que l'écran Actions montre d'une action planifiée. */
export interface PlannedView {
  /** Chemin de la tâche, ex. `\AgentPO\audit-hygiene`. */
  task: string;
  state: string;
  nextRunAt: string | null;
  lastTaskRunAt: string | null;
  /** Dernier run de l'action connu de l'index, suites exclues ; null s'il n'y en a pas. */
  lastRun: PlannedRun | null;
  /** Lancement raté : code non nul du Planificateur sans run qui y réponde ; null sinon. */
  missed: { at: string; code: string } | null;
}

const startOf = (summary: RunSummary): string => summary.startedAt ?? summary.createdAt;

/**
 * Projection d'une tâche pour son action. `summaries` : liste des runs.
 * Le « dernier résultat » est le statut du dernier run ; le code du Planificateur ne sert qu'à révéler un lancement
 * raté : non nul (hors codes neutres) et aucun run de l'action commencé entre 2 min avant et 10 min après ce passage.
 */
export function plannedView(actionId: string, task: ScheduledTask, summaries: readonly RunSummary[]): PlannedView {
  const own = summaries.filter((summary) => summary.actionId === actionId && !summary.parentRunId);
  let latest: RunSummary | null = null;
  for (const summary of own) if (latest === null || startOf(summary) > startOf(latest)) latest = summary;
  let missed: PlannedView['missed'] = null;
  if (task.lastRunAt !== null && task.lastResult !== null && !NEUTRAL_RESULTS.has(task.lastResult)) {
    const at = Date.parse(task.lastRunAt);
    const answered = own.some((summary) => {
      const start = Date.parse(startOf(summary));
      return start >= at - MATCH_BEFORE_MS && start <= at + MATCH_AFTER_MS;
    });
    if (!answered) missed = { at: task.lastRunAt, code: resultCode(task.lastResult) };
  }
  return {
    task: `${task.folder}${task.name}`,
    state: task.state,
    nextRunAt: task.nextRunAt,
    lastTaskRunAt: task.lastRunAt,
    lastRun: latest ? { id: latest.id, status: latest.status, at: startOf(latest) } : null,
    missed,
  };
}

// --- Planification d'une action (#75, ADR-0051) ----------------------------------------------------------------------

export interface PlanningTaskView {
  /** Chemin de la tâche, ex. `\AgenticOS\audit-hygiene`. */
  path: string;
  state: string;
  /** Faux seulement pour une tâche désactivée. */
  enabled: boolean;
  nextRunAt: string | null;
  lastRunAt: string | null;
  /** Modifiable depuis l'écran : dans `scheduleFolder`, modèle reconnu, commande de la forme écrite. */
  modifiable: boolean;
  /** Raison d'une lecture seule ; null si modifiable. */
  reason: ReadOnlyReason | null;
  /** Texte de la raison (libellé du déclencheur lu pour `hors-modeles`) ; null si modifiable. */
  detail: string | null;
  /** Modèle reconnu (même pour une tâche héritée, qui s'affiche) ; null hors modèles. */
  frequency: Frequency | null;
  /** Réglage en une phrase : modèle reconnu, sinon le déclencheur lu. */
  label: string;
  /** Jour d'ancrage du déclencheur reconnu (`YYYY-MM-DD`), pour l'aperçu d'un intervalle de semaines. */
  startDate: string | null;
  /** Paramètres écrits dans la commande (hors défauts), quand elle a la forme écrite ; {} sinon. */
  params: Record<string, string>;
  /** Une tâche héritée se reprend : déclencheur dans les modèles et commande de la forme `run <action>`. */
  reprisable: boolean;
  /** Vrai quand node ou cli.ts lus dans la commande diffèrent de ceux du poste (réécrits à l'enregistrement ou à l'activation). Les chemins eux-mêmes ne sortent pas : /api/actions ne porte aucun chemin. */
  commandForeign: boolean;
}

export interface PlanningView {
  scheduleFolder: string;
  /** Pourquoi la planification est indisponible (dossier hors `taskFolders`), sinon null. */
  unavailable: string | null;
  planifiable: boolean;
  /** Pourquoi l'action ne se planifie pas ; null si elle se planifie. */
  reason: string | null;
  /** Paramètres que le formulaire peut choisir (facultatifs, string à motif). */
  choosable: ChoosableParam[];
  task: PlanningTaskView | null;
  /** Autres tâches du même nom dans d'autres dossiers lus (chemins) : l'action partirait plusieurs fois. */
  others: string[];
}

export interface PlanningContext {
  scheduleFolder: string;
  systemRoot: string;
  /** Message de `scheduleFolderProblem`, ou null. */
  unavailable: string | null;
  /** `process.execPath` et racine du code du poste : sans eux, `commandForeign` reste faux. */
  nodePath?: string;
  root?: string;
}

/** Ce que la fiche d'une action montre de sa planification. Pur : le Planificateur lu et le registre sont injectés. */
export function planningView(
  action: Pick<Action, 'id' | 'runner' | 'params'>, tasks: readonly ScheduledTask[], context: PlanningContext,
): PlanningView {
  const planifiable = planifiability(action);
  const base = { scheduleFolder: context.scheduleFolder, unavailable: context.unavailable };
  if (!planifiable.ok) return { ...base, planifiable: false, reason: planifiable.reason, choosable: [], task: null, others: [] };
  const candidates = tasksOfAction(action.id, tasks, context.systemRoot);
  const inFolder = (candidate: ScheduledTask): boolean => candidate.folder.toLowerCase() === context.scheduleFolder.toLowerCase();
  const named = (candidate: ScheduledTask): boolean => candidate.name.toLowerCase() === action.id.toLowerCase();
  // La tâche de scheduleFolder au nom de l'action passe avant tout (même désactivée), puis une autre de scheduleFolder, puis les autres
  // dossiers (active avant désactivée) : sinon la fiche proposerait une reprise que le CLI refuse.
  const task = candidates.length === 0 ? null
    : candidates.find((candidate) => inFolder(candidate) && named(candidate))
    ?? candidates.find((candidate) => inFolder(candidate))
    ?? taskFor(action.id, candidates, context.systemRoot);
  const others = candidates.filter((other) => other !== task);
  if (task === null) return { ...base, planifiable: true, reason: null, choosable: planifiable.choosable, task: null, others: [] };
  const verdict = judgeTask(action, task, context);
  const recognized = recognizeTriggers(task.triggers);
  const taken = verdict.modifiable ? null : reprisable(action, task, context);
  const read = commandLocations(task, context.systemRoot);
  const differs = read !== null && context.nodePath !== undefined && context.root !== undefined
    && (read.node.toLowerCase() !== context.nodePath.toLowerCase() || read.cli.toLowerCase() !== `${context.root}\\src\\cli.ts`.toLowerCase());
  return {
    ...base, planifiable: true, reason: null, choosable: planifiable.choosable,
    task: {
      path: `${task.folder}${task.name}`, state: task.state, enabled: task.state !== 'Disabled', nextRunAt: task.nextRunAt, lastRunAt: task.lastRunAt,
      modifiable: verdict.modifiable, reason: verdict.modifiable ? null : verdict.reason, detail: verdict.modifiable ? null : verdict.detail,
      frequency: recognized.frequency, label: recognized.frequency ? describeFrequency(recognized.frequency) : recognized.label,
      startDate: recognized.startDate, params: verdict.params ?? {},
      reprisable: taken !== null && taken.ok && task.folder.toLowerCase() !== context.scheduleFolder.toLowerCase(),
      commandForeign: differs,
    },
    others: others.map((other) => `${other.folder}${other.name}`),
  };
}

/**
 * Tâches lues (tous les `taskFolders`) qui lancent une action absente du registre (#11) : fournisseur pas encore accepté,
 * refusé ou absent du poste. Seule la commande écrite compte (`commandTarget`, forme `cli.ts run <id>`), quel que soit le
 * dossier : une tâche de `\AgentPO\` basculée vers `agenticos run` est vue comme une de `scheduleFolder`, et un nom de
 * tâche ne dit pas une action. Avertissement, pas erreur ; l'id porte le dossier, deux tâches homonymes restent distinctes.
 */
export function unknownActionTasks(
  tasks: readonly ScheduledTask[], actions: ReadonlyArray<Pick<Action, 'id'>>, providers: readonly ProviderStatus[],
  context: { systemRoot: string },
): HealthEntry[] {
  const known = new Set(actions.map((action) => action.id.toLowerCase()));
  const at = new Date().toISOString();
  const entries: HealthEntry[] = [];
  for (const task of tasks) {
    const id = commandTarget(task, context.systemRoot);
    if (id === null || known.has(id.toLowerCase())) continue;
    const owner = providers.find((provider) => (provider.state === 'en-attente' || provider.state === 'refuse')
      && provider.actions.some((action) => action.id.toLowerCase() === id.toLowerCase()));
    const reason = owner ? (owner.state === 'en-attente' ? ` Fournisseur ${owner.name} à accepter.` : ` Fournisseur ${owner.name} refusé.`) : '';
    entries.push({
      id: `planificateur:action-inconnue:${task.folder.slice(0, 60)}${task.name.slice(0, 60)}`,
      message: `La tâche ${task.folder}${task.name} lance « ${id.slice(0, 64)} », action absente du registre.${reason}`,
      at, level: 'warning',
    });
  }
  return entries;
}
