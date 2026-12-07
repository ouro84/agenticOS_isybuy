// Lecture d'un rôle fourni à cache (#48, ADR-0055, #194) : l'agenda, les attentes et la to-do (ADR-0030). Le serveur relit
// le cache du dernier run OK ou PARTIEL de l'action qui fournit le rôle, le revalide à chaque lecture (ADR-0015), lance
// une lecture par le launcher (ADR-0002, ADR-0009) et n'écrit rien. La to-do ne garde à elle que « Suivre »
// (src/server/todo.ts).

import { closeSync, fstatSync, openSync, readSync } from 'node:fs';
import type { Action, ClaudeAction, ProvidesKind, Registry } from '../registry/schema.ts';
import { isFinal } from '../runs/status.ts';
import { runPath } from '../runs/store.ts';
import type { IndexedRun, RunIndex } from './index.ts';
import { LaunchGate } from './launch-gate.ts';
import type { Launcher } from './launcher.ts';
import type { ScheduledTask, ScheduleReader } from './schedule.ts';

/** Âge du cache au-delà duquel le démarrage du serveur relance une lecture. */
export const TODO_FRESH_MS = 30 * 60_000;
/** Une tâche planifiée qui part dans ce délai (ou qui tourne) fait reporter la lecture du démarrage. */
export const TODO_SLOT_MS = 15 * 60_000;
/** Un départ planifié passé de moins de ce délai compte comme en cours (le Planificateur met l'état à jour avec retard). */
export const TODO_STARTING_MS = 60_000;

/** Runs de l'action examinés pour trouver un cache valide. */
const MAX_CANDIDATES = 50;
const CACHE_STATUSES = new Set(['OK', 'PARTIEL']);

export interface FeedReply {
  status: 200 | 202 | 400 | 404 | 409 | 422 | 429 | 500 | 503;
  body: Record<string, unknown>;
}

/** État de lecture commun : ce que rend la route, sans les données propres au rôle. */
export interface FeedState {
  actionId: string;
  /** Fin du run du cache (ISO) ; null sans cache. */
  readAt: string | null;
  cacheRunId: string | null;
  runningRunId: string | null;
  /** Début du run de lecture en cours (ISO) ; null sans lecture en cours. */
  runningSince: string | null;
  /** Dernier run final plus récent que le cache (lecture échouée) ; null sinon. */
  lastFailure: { runId: string; at: string; status: string } | null;
}

export interface FeedOptions<T> {
  /** Rôle lu (`fournit`) : l'action est retrouvée par son rôle, jamais par son id. */
  role: Extract<ProvidesKind, 'agenda' | 'attentes' | 'todo'>;
  /** Message du 404 de « Rafraîchir » sans action du rôle ; « aucune action ne fournit le rôle <rôle> » par défaut. */
  noActionError?: string;
  /** Fichier du cache dans le dossier du run. */
  file: string;
  /** Plafond de taille du fichier lu. */
  maxBytes: number;
  /** Revalidation du fichier relu (donnée synchronisée) ; null = inexploitable, le run n'est plus candidat. */
  parse: (raw: unknown) => T | null;
  /** Libellé des lignes de journal (« agenda », « attentes »). */
  label: string;
  registry: () => { registry: Pick<Registry, 'actions'> };
  index: Pick<RunIndex, 'list'> & Partial<Pick<RunIndex, 'get' | 'ingest'>>;
  launch: Launcher;
  gate?: LaunchGate;
  registryFile: string;
  schedule?: Pick<ScheduleReader, 'refresh' | 'current'>;
  now?: () => number;
  setTimer?: (callback: () => void, ms: number) => () => void;
  /** Lecture du cache d'un run : `sig` change quand le fichier change ; null si absent. Injectable (tests). */
  read?: (folder: string, knownSig?: string) => { sig: string; raw?: unknown } | null;
  log?: (line: string) => void;
}

const realTimer = (callback: () => void, ms: number) => {
  const handle = setTimeout(callback, ms);
  handle.unref();
  return () => clearTimeout(handle);
};

/**
 * Lecture réelle : `stat` d'abord, lecture seulement si la signature change ; JSON illisible = absent. Taille bornée sur
 * le descripteur ouvert : au plus `maxBytes + 1` octets lus, un fichier qui grossit entre `stat` et lecture est refusé.
 */
export function readCacheFile(folder: string, file: string, maxBytes: number, knownSig?: string): { sig: string; raw?: unknown } | null {
  let fd: number | undefined;
  try {
    fd = openSync(runPath(folder, file), 'r');
    const stats = fstatSync(fd);
    if (!stats.isFile() || stats.size > maxBytes) return null;
    const sig = `${stats.mtimeMs}:${stats.size}`;
    if (sig === knownSig) return { sig };
    const buffer = Buffer.alloc(maxBytes + 1);
    let filled = 0;
    while (filled < buffer.length) {
      const read = readSync(fd, buffer, filled, buffer.length - filled, filled);
      if (read === 0) break;
      filled += read;
    }
    if (filled > maxBytes) return null;
    return { sig, raw: JSON.parse(buffer.subarray(0, filled).toString('utf8')) };
  } catch {
    return null;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

export const runTimeOf = (entry: IndexedRun): number => {
  const value = Date.parse(entry.meta.endedAt ?? entry.meta.startedAt ?? entry.meta.createdAt);
  return Number.isNaN(value) ? 0 : value;
};
const byEndDesc = (a: IndexedRun, b: IndexedRun) => runTimeOf(b) - runTimeOf(a) || (a.folder < b.folder ? 1 : a.folder > b.folder ? -1 : 0);

export class ProvidedFeed<T> {
  private readonly options: FeedOptions<T>;
  private readonly now: () => number;
  private readonly setTimer: (callback: () => void, ms: number) => () => void;
  private readonly read: (folder: string, knownSig?: string) => { sig: string; raw?: unknown } | null;
  private readonly gate: LaunchGate;
  /** Contenu revalidé par run, relu seulement quand la signature du fichier change. Public pour les tests (lu par le getter `memo` de `TodoService`) : ne jamais le modifier hors de la classe. */
  readonly memo = new Map<string, { sig: string; value: T | null }>();
  private pendingRefresh: Promise<FeedReply> | null = null;
  private cancelDeferred: (() => void) | null = null;
  private deferred = false;
  private stopped = false;

  constructor(options: FeedOptions<T>) {
    this.options = options;
    this.now = options.now ?? Date.now;
    this.setTimer = options.setTimer ?? realTimer;
    this.read = options.read ?? ((folder, knownSig) => readCacheFile(folder, options.file, options.maxBytes, knownSig));
    this.gate = options.gate ?? new LaunchGate();
  }

  private log(line: string): void {
    (this.options.log ?? ((text) => console.error(text)))(line);
  }

  private isProvider = (action: Action): action is ClaudeAction => action.runner === 'claude' && action.provides === this.options.role;

  /** Action qui fournit le rôle ; null sans elle (aucune route en erreur). */
  action(): ClaudeAction | null {
    return this.options.registry().registry.actions.find(this.isProvider) ?? null;
  }

  private runsOf(actionId: string): IndexedRun[] {
    return this.options.index.list().filter((entry) => entry.meta.actionId === actionId && !entry.meta.parentRunId);
  }

  private running(actionId: string): IndexedRun | null {
    return this.runsOf(actionId).filter((entry) => !isFinal(entry.meta.status)).sort(byEndDesc)[0] ?? null;
  }

  /** Cache courant : fichier valide du dernier run OK ou PARTIEL ; un run dont le fichier manque ou est invalide est sauté. */
  private cache(actionId: string): { entry: IndexedRun; value: T } | null {
    const runs = this.runsOf(actionId);
    const present = new Set(runs.map((entry) => entry.folder));
    for (const folder of this.memo.keys()) if (!present.has(folder)) this.memo.delete(folder);
    const candidates = runs.filter((entry) => CACHE_STATUSES.has(entry.meta.status)).sort(byEndDesc).slice(0, MAX_CANDIDATES);
    for (const entry of candidates) {
      const known = this.memo.get(entry.folder);
      const read = this.read(entry.folder, known?.sig);
      if (read === null) {
        this.memo.delete(entry.folder);
        continue;
      }
      let value = known?.sig === read.sig ? known.value : undefined;
      if (value === undefined) {
        value = this.options.parse(read.raw);
        this.memo.set(entry.folder, { sig: read.sig, value });
      }
      if (value !== null) return { entry, value };
    }
    return null;
  }

  private failure(actionId: string, cache: { entry: IndexedRun } | null): FeedState['lastFailure'] {
    const last = this.runsOf(actionId).filter((entry) => isFinal(entry.meta.status)).sort(byEndDesc)[0];
    if (!last || last.folder === cache?.entry.folder) return null;
    return { runId: last.folder, at: new Date(runTimeOf(last)).toISOString(), status: last.meta.status };
  }

  /** État et données courants ; null sans action du rôle. Jamais d'exception sur un cache fautif. */
  current(): { state: FeedState; data: T | null } | null {
    const action = this.action();
    if (!action) return null;
    const cache = this.cache(action.id);
    const running = this.running(action.id);
    return {
      state: {
        actionId: action.id,
        readAt: cache ? new Date(runTimeOf(cache.entry)).toISOString() : null,
        cacheRunId: cache?.entry.folder ?? null,
        runningRunId: running?.folder ?? null,
        runningSince: running ? new Date(Date.parse(running.meta.startedAt ?? running.meta.createdAt) || runTimeOf(running)).toISOString() : null,
        lastFailure: this.failure(action.id, cache),
      },
      data: cache?.value ?? null,
    };
  }

  /** « Rafraîchir » : lance l'action sans paramètre ; un run déjà en cours n'en crée pas un second. */
  refresh(): Promise<FeedReply> {
    const action = this.action();
    if (!action) return Promise.resolve({ status: 404, body: { error: this.options.noActionError ?? `aucune action ne fournit le rôle ${this.options.role}` } });
    const running = this.running(action.id);
    if (running) return Promise.resolve({ status: 200, body: { runId: running.folder } });
    if (this.pendingRefresh) return this.pendingRefresh.then((reply) => (reply.status === 202 ? { ...reply, status: 200 as const } : reply));
    const pending = this.launchRun(action).finally(() => {
      this.pendingRefresh = null;
    });
    this.pendingRefresh = pending;
    return pending;
  }

  private async launchRun(action: ClaudeAction): Promise<FeedReply> {
    const gated = await this.gate.launch(this.options.launch, { actionId: action.id, params: {}, registryFile: this.options.registryFile }, this.options.index);
    if (gated.busy) return { status: 429, body: { error: 'trop de lancements en cours, réessayer dans un instant' } };
    const result = gated.result;
    if (result.ok) return { status: 202, body: { runId: result.id } };
    if (result.status === 409 && result.runId) return { status: 200, body: { runId: result.runId } };
    return {
      status: result.status as FeedReply['status'],
      body: {
        error: result.error,
        ...(result.runId !== undefined && { runId: result.runId }),
        ...(result.code !== undefined && { code: result.code }),
        ...(result.reason !== undefined && { reason: result.reason }),
      },
    };
  }

  /**
   * Lecture du démarrage (D339) : seulement si le cache a plus de 30 minutes ou n'existe pas, sans run en cours ni échec
   * de moins de 30 minutes ; report unique hors d'un créneau planifié, comme la to-do (R41, R42). Ne lève jamais.
   */
  async startupRefresh(): Promise<void> {
    try {
      await this.attempt(false);
    } catch (error) {
      this.log(`${this.options.label} : lecture du démarrage impossible : ${(error as Error).message}`);
    }
  }

  private async attempt(afterDeferral: boolean): Promise<void> {
    if (this.stopped || this.cancelDeferred) return;
    const action = this.action();
    if (!action) return;
    const cache = this.cache(action.id);
    if (cache && this.now() - runTimeOf(cache.entry) <= TODO_FRESH_MS) return;
    if (this.running(action.id)) return;
    const failure = this.failure(action.id, cache);
    if (failure && this.now() - Date.parse(failure.at) < TODO_FRESH_MS) return;
    if (!afterDeferral) {
      const delay = await this.slotDelay();
      if (this.stopped) return;
      if (delay > 0 && !this.deferred) {
        this.deferred = true;
        this.cancelDeferred = this.setTimer(() => {
          this.cancelDeferred = null;
          this.attempt(true).catch((error) => this.log(`${this.options.label} : lecture reportée impossible : ${(error as Error).message}`));
        }, delay);
        return;
      }
    }
    await this.refresh();
  }

  private async slotDelay(): Promise<number> {
    const schedule = this.options.schedule;
    if (!schedule) return 0;
    try {
      await schedule.refresh();
    } catch {
      return 0;
    }
    const snapshot = schedule.current();
    if (snapshot.error !== null) return 0;
    const now = this.now();
    const actionIds = new Set(this.options.registry().registry.actions.map((action) => action.id));
    let delay = 0;
    for (const task of snapshot.tasks) if (actionIds.has(task.name)) delay = Math.max(delay, taskDelay(task, now));
    return delay;
  }

  /** Fermeture du serveur : plus de lecture, minuteur arrêté. */
  stop(): void {
    this.stopped = true;
    this.cancelDeferred?.();
    this.cancelDeferred = null;
  }
}

/** Même règle que la to-do : en cours ou en file = un créneau entier ; départ proche = jusqu'à sa fin. */
function taskDelay(task: ScheduledTask, now: number): number {
  if (task.state === 'Running' || task.state === 'Queued') return TODO_SLOT_MS;
  const next = task.nextRunAt === null ? Number.NaN : Date.parse(task.nextRunAt);
  if (Number.isNaN(next) || task.state === 'Disabled' || next < now - TODO_STARTING_MS || next - now > TODO_SLOT_MS) return 0;
  return Math.max(0, next - now) + TODO_SLOT_MS;
}
