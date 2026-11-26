// To-do Notion côté serveur (#37, ADR-0030) : le serveur lit le cache `todo.json` du dernier run valide de l'action qui
// fournit la to-do (`fournit: todo`), lance une lecture par le launcher (ADR-0002, ADR-0009) et crée un sujet par
// `agenticos sujet new`. Il n'écrit aucun fichier : le worker écrit `todo.json`, le CLI écrit `sujets/` (ADR-0010).
// `todo.json` est une donnée synchronisée, donc revalidée à chaque lecture (ADR-0015) ; « Suivre » ne prend que des
// valeurs du cache courant, jamais celles du corps de la requête.

import { readFileSync, statSync } from 'node:fs';
import type { Action, ClaudeAction, Registry } from '../registry/schema.ts';
import { MAX_TODO_BLOCK_BYTES, notionPageId, parseTodoFile, TODO_FILE } from '../runs/todo.ts';
import type { TodoItem } from '../runs/todo.ts';
import { isFinal } from '../runs/status.ts';
import { runPath } from '../runs/store.ts';
import type { IndexedRun } from './index.ts';
import { LaunchGate } from './launch-gate.ts';
import type { Launcher } from './launcher.ts';
import type { RunIndex } from './index.ts';
import type { ScheduledTask, ScheduleReader } from './schedule.ts';
import { notionLookup } from './subjects.ts';
import type { SubjectIndex } from './subjects.ts';
import { pendingNotionPages } from './subject-service.ts';
import { slugify } from '../subjects/store.ts';

/** Âge du cache au-delà duquel le démarrage du serveur relance une lecture. */
export const TODO_FRESH_MS = 30 * 60_000;
/** Une tâche planifiée qui part dans ce délai (ou qui tourne) fait reporter la lecture du démarrage. */
export const TODO_SLOT_MS = 15 * 60_000;
/** Un départ planifié passé de moins de ce délai compte comme en cours (le Planificateur met l'état à jour avec retard). */
export const TODO_STARTING_MS = 60_000;
/** Suffixes essayés quand le slug d'un titre est déjà pris : `-2` à `-9` (ADR-0030). */
export const MAX_SLUG_SUFFIX = 9;
/** Runs de l'action examinés pour trouver un cache valide. */
const MAX_CANDIDATES = 50;
/** Taille maximale lue d'un todo.json (le bloc de l'agent plafonne à 256 Ko ; le fichier est plus petit). */
const MAX_TODO_FILE_BYTES = 2 * MAX_TODO_BLOCK_BYTES;
const CACHE_STATUSES = new Set(['OK', 'PARTIEL']);

export interface TodoReply {
  status: 200 | 201 | 202 | 400 | 404 | 409 | 422 | 429 | 500 | 503;
  body: Record<string, unknown>;
}

export type TodoView =
  | { available: false }
  | {
    available: true;
    actionId: string;
    items: (TodoItem & { subjectId: string | null })[];
    truncated: boolean;
    readAt: string | null;
    cacheRunId: string | null;
    runningRunId: string | null;
    /** Début du run de lecture en cours (ISO) ; null sans lecture en cours. */
    runningSince: string | null;
    lastFailure: { runId: string; at: string; status: string } | null;
    /** Parcours déclarés ; `first` et `last` : libellés de la première et de la dernière étape (null sans étape). */
    journeys: { id: string; label: string; stepCount: number; first: string | null; last: string | null }[];
  };

export interface TodoOptions {
  /** Registre courant (`LiveRegistry.current` en production) : l'action est retrouvée par son rôle, jamais par son id. */
  registry: () => { registry: Pick<Registry, 'actions' | 'journeys'> };
  /** `report` : CR d'un run final, pour la page Notion créée mais pas encore rattachée à un sujet (D162). */
  index: Pick<RunIndex, 'list'> & Partial<Pick<RunIndex, 'get' | 'ingest' | 'report'>>;
  subjects: Pick<SubjectIndex, 'current'>;
  launch: Launcher;
  /** Plafond de lancements en vol partagé avec les routes (MAX_IN_FLIGHT, 429) ; un plafond propre par défaut. */
  gate?: LaunchGate;
  /** Registre transmis au CLI : celui du serveur, jamais choisi par une requête. */
  registryFile: string;
  /** Planificateur (ADR-0018) : lu au démarrage pour reporter la lecture hors d'un créneau de routine. */
  schedule?: Pick<ScheduleReader, 'refresh' | 'current'>;
  now?: () => number;
  /** Arme un minuteur et rend sa fonction d'annulation ; `setTimeout` (sans retenir le process) par défaut. */
  setTimer?: (callback: () => void, ms: number) => () => void;
  /**
   * Lecture de `todo.json` d'un run : `sig` change quand le fichier change ; null si absent. Le fichier n'est lu que si
   * `sig` diffère de `knownSig` (sinon `raw` est omis). Injectable (tests).
   */
  readTodo?: (folder: string, knownSig?: string) => { sig: string; raw?: unknown } | null;
  log?: (line: string) => void;
}

const realTimer = (callback: () => void, ms: number) => {
  const handle = setTimeout(callback, ms);
  handle.unref();
  return () => clearTimeout(handle);
};

/** Lecture réelle : `stat` d'abord, lecture seulement si la signature change ; taille bornée, JSON illisible = absent (le run n'est plus candidat). */
export function readTodoFile(folder: string, knownSig?: string): { sig: string; raw?: unknown } | null {
  try {
    const file = runPath(folder, TODO_FILE);
    const stats = statSync(file);
    if (!stats.isFile() || stats.size > MAX_TODO_FILE_BYTES) return null;
    const sig = `${stats.mtimeMs}:${stats.size}`;
    if (sig === knownSig) return { sig };
    return { sig, raw: JSON.parse(readFileSync(file, 'utf8')) };
  } catch {
    return null;
  }
}

const timeOf = (entry: IndexedRun): number => {
  const value = Date.parse(entry.meta.endedAt ?? entry.meta.startedAt ?? entry.meta.createdAt);
  return Number.isNaN(value) ? 0 : value;
};
const byEndDesc = (a: IndexedRun, b: IndexedRun) => timeOf(b) - timeOf(a) || (a.folder < b.folder ? 1 : a.folder > b.folder ? -1 : 0);

const isTodoAction = (action: Action): action is ClaudeAction => action.runner === 'claude' && action.provides === 'todo';

interface Cache { entry: IndexedRun; items: TodoItem[]; truncated: boolean }

export class TodoService {
  private readonly options: TodoOptions;
  private readonly now: () => number;
  private readonly setTimer: (callback: () => void, ms: number) => () => void;
  private readonly readTodo: (folder: string, knownSig?: string) => { sig: string; raw?: unknown } | null;
  private readonly gate: LaunchGate;
  private readonly memo = new Map<string, { sig: string; value: { items: TodoItem[]; truncated: boolean } | null }>();
  private pendingRefresh: Promise<TodoReply> | null = null;
  private readonly following = new Set<string>();
  private cancelDeferred: (() => void) | null = null;
  private deferred = false;
  private stopped = false;

  constructor(options: TodoOptions) {
    this.options = options;
    this.now = options.now ?? Date.now;
    this.setTimer = options.setTimer ?? realTimer;
    this.readTodo = options.readTodo ?? readTodoFile;
    this.gate = options.gate ?? new LaunchGate();
  }

  private log(line: string): void {
    (this.options.log ?? ((text) => console.error(text)))(line);
  }

  /** Action qui fournit la to-do, trouvée par son rôle ; null sans elle (aucun écran, aucune route en erreur). */
  action(): ClaudeAction | null {
    return this.options.registry().registry.actions.find(isTodoAction) ?? null;
  }

  private runsOf(actionId: string): IndexedRun[] {
    return this.options.index.list().filter((entry) => entry.meta.actionId === actionId && !entry.meta.parentRunId);
  }

  private running(actionId: string): IndexedRun | null {
    return this.runsOf(actionId).filter((entry) => !isFinal(entry.meta.status)).sort(byEndDesc)[0] ?? null;
  }

  /** Cache courant : `todo.json` valide du dernier run OK ou PARTIEL ; un run dont le fichier manque ou est invalide est sauté. */
  private cache(actionId: string): Cache | null {
    const runs = this.runsOf(actionId);
    // Les runs disparus (rétention, dossier effacé) ne gardent pas leur entrée en mémoire.
    const present = new Set(runs.map((entry) => entry.folder));
    for (const folder of this.memo.keys()) if (!present.has(folder)) this.memo.delete(folder);
    const candidates = runs.filter((entry) => CACHE_STATUSES.has(entry.meta.status)).sort(byEndDesc).slice(0, MAX_CANDIDATES);
    for (const entry of candidates) {
      const known = this.memo.get(entry.folder);
      const read = this.readTodo(entry.folder, known?.sig);
      if (read === null) {
        this.memo.delete(entry.folder);
        continue;
      }
      let value = known?.sig === read.sig ? known.value : undefined;
      if (value === undefined) {
        const parsed = parseTodoFile(read.raw);
        value = parsed.list ? { items: parsed.list.items, truncated: parsed.list.truncated } : null;
        this.memo.set(entry.folder, { sig: read.sig, value });
      }
      if (value !== null) return { entry, ...value };
    }
    return null;
  }

  /** Dernier run final de l'action s'il est plus récent que le cache (ou s'il n'y a pas de cache) ; null sinon. */
  private failure(actionId: string, cache: Cache | null): { runId: string; at: string; status: string } | null {
    const last = this.runsOf(actionId).filter((entry) => isFinal(entry.meta.status)).sort(byEndDesc)[0];
    if (!last || last.folder === cache?.entry.folder) return null;
    return { runId: last.folder, at: new Date(timeOf(last)).toISOString(), status: last.meta.status };
  }

  /**
   * Sujet qui suit une page : par le champ `notion` (ADR-0030), sinon (D162) par la page Notion qu'un sujet à l'état
   * `a-rattacher` attend : « Suivre » mène alors à ce sujet et ne crée rien.
   */
  private subjectLookup(): (url: string) => string | null {
    const snapshot = this.options.subjects.current();
    const byNotion = notionLookup(snapshot);
    const pending = pendingNotionPages(this.options.registry().registry.actions, { index: this.options.index, subjects: this.options.subjects });
    return (url) => {
      const found = byNotion(url)?.id;
      if (found !== undefined) return found;
      const page = notionPageId(url);
      return page === null ? null : pending.get(page) ?? null;
    };
  }

  /** Ce que GET /api/todo rend ; jamais d'exception. */
  view(): TodoView {
    const action = this.action();
    if (!action) return { available: false };
    const cache = this.cache(action.id);
    const subjectOf = this.subjectLookup();
    const running = this.running(action.id);
    return {
      available: true,
      actionId: action.id,
      items: (cache?.items ?? []).map((item) => ({ ...item, subjectId: subjectOf(item.url) })),
      truncated: cache?.truncated ?? false,
      readAt: cache ? new Date(timeOf(cache.entry)).toISOString() : null,
      cacheRunId: cache?.entry.folder ?? null,
      runningRunId: running?.folder ?? null,
      runningSince: running ? new Date(Date.parse(running.meta.startedAt ?? running.meta.createdAt) || timeOf(running)).toISOString() : null,
      lastFailure: this.failure(action.id, cache),
      journeys: (this.options.registry().registry.journeys ?? []).map((journey) => ({
        id: journey.id, label: journey.label, stepCount: journey.steps.length,
        first: journey.steps[0]?.label ?? null, last: journey.steps[journey.steps.length - 1]?.label ?? null,
      })),
    };
  }

  // --- Lecture -------------------------------------------------------------------------------------------------

  /** « Rafraîchir » : lance l'action sans paramètre ; un run déjà en cours n'en crée pas un second. */
  refresh(): Promise<TodoReply> {
    const action = this.action();
    if (!action) return Promise.resolve({ status: 404, body: { error: 'aucune action ne fournit la to-do' } });
    const running = this.running(action.id);
    if (running) return Promise.resolve({ status: 200, body: { runId: running.folder } });
    if (this.pendingRefresh) return this.pendingRefresh.then((reply) => (reply.status === 202 ? { ...reply, status: 200 } : reply));
    const pending = this.launchRun(action).finally(() => {
      this.pendingRefresh = null;
    });
    this.pendingRefresh = pending;
    return pending;
  }

  private async launchRun(action: ClaudeAction): Promise<TodoReply> {
    // Même plafond et même ingestion que POST /api/runs : un échec qui porte un run est ingéré pour se voir tout de suite.
    const gated = await this.gate.launch(this.options.launch, { actionId: action.id, params: {}, registryFile: this.options.registryFile }, this.options.index);
    if (gated.busy) return { status: 429, body: { error: 'trop de lancements en cours, réessayer dans un instant' } };
    const result = gated.result;
    if (result.ok) return { status: 202, body: { runId: result.id } };
    // Doublon vu par le CLI (ADR-0011) : le run existe déjà, c'est le même cas qu'un run en cours.
    if (result.status === 409 && result.runId) return { status: 200, body: { runId: result.runId } };
    return {
      status: result.status,
      body: {
        error: result.error,
        ...(result.runId !== undefined && { runId: result.runId }),
        ...(result.code !== undefined && { code: result.code }),
        ...(result.reason !== undefined && { reason: result.reason }),
      },
    };
  }

  /**
   * Lecture du démarrage (ADR-0030) : seulement si le cache a plus de 30 minutes ou n'existe pas, et si aucun run de
   * l'action n'est en cours. Une tâche des `taskFolders` en cours ou qui part dans 15 minutes fait reporter la lecture
   * une seule fois, à la fin du créneau ; à l'échéance, fraîcheur et run en cours sont revérifiés. Planificateur
   * illisible : la lecture part. Ne lève jamais.
   */
  async startupRefresh(): Promise<void> {
    try {
      await this.attempt(false);
    } catch (error) {
      this.log(`to-do Notion : lecture du démarrage impossible : ${(error as Error).message}`);
    }
  }

  private async attempt(afterDeferral: boolean): Promise<void> {
    // Un report est déjà armé : il décidera seul (un seul report par démarrage).
    if (this.stopped || this.cancelDeferred) return;
    const action = this.action();
    if (!action) return;
    const cache = this.cache(action.id);
    if (cache && this.now() - timeOf(cache.entry) <= TODO_FRESH_MS) return;
    if (this.running(action.id)) return;
    // Dernière tentative échouée depuis moins de 30 minutes : pas de nouvelle lecture au démarrage (« Rafraîchir » reste permis).
    const failure = this.failure(action.id, cache);
    if (failure && this.now() - Date.parse(failure.at) < TODO_FRESH_MS) return;
    if (!afterDeferral) {
      const delay = await this.slotDelay();
      if (this.stopped) return;
      if (delay > 0 && !this.deferred) {
        this.deferred = true;
        this.cancelDeferred = this.setTimer(() => {
          this.cancelDeferred = null;
          this.attempt(true).catch((error) => this.log(`to-do Notion : lecture reportée impossible : ${(error as Error).message}`));
        }, delay);
        return;
      }
    }
    await this.refresh();
  }

  /** Délai jusqu'à la fin du créneau d'une tâche en cours ou proche ; 0 sans tâche concernée ou Planificateur illisible. */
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
    // Seules comptent les tâches rattachées à une action par leur nom (ADR-0018) : `\AgenticOS\serveur`, qui porte
    // le serveur lui-même, est toujours « Running » et reporterait chaque lecture du démarrage.
    const actionIds = new Set(this.options.registry().registry.actions.map((action) => action.id));
    let delay = 0;
    for (const task of snapshot.tasks) if (actionIds.has(task.name)) delay = Math.max(delay, this.taskDelay(task, now));
    return delay;
  }

  private taskDelay(task: ScheduledTask, now: number): number {
    // En file (Queued) = en cours ; un départ prévu depuis moins d'une minute est en cours de démarrage.
    if (task.state === 'Running' || task.state === 'Queued') return TODO_SLOT_MS;
    const next = task.nextRunAt === null ? Number.NaN : Date.parse(task.nextRunAt);
    if (Number.isNaN(next) || task.state === 'Disabled' || next < now - TODO_STARTING_MS || next - now > TODO_SLOT_MS) return 0;
    return Math.max(0, next - now) + TODO_SLOT_MS;
  }

  /** Fermeture du serveur : plus de lecture, minuteur arrêté. */
  stop(): void {
    this.stopped = true;
    this.cancelDeferred?.();
    this.cancelDeferred = null;
  }

  // --- Suivre --------------------------------------------------------------------------------------------------

  /**
   * « Suivre » : l'item est retrouvé par son URL exacte dans le cache courant ; titre, URL et clé Jira viennent de là,
   * jamais du corps. Déjà suivi → l'id du sujet existant. Création par `agenticos sujet new` (le CLI revalide tout) ;
   * slug pris → `--id=<slug>-2` à `-9`, puis 409.
   */
  async follow(url: string, journeyId?: string): Promise<TodoReply> {
    const action = this.action();
    if (!action) return { status: 404, body: { error: 'aucune action ne fournit la to-do' } };
    const item = this.cache(action.id)?.items.find((candidate) => candidate.url === url);
    if (!item) return { status: 404, body: { error: 'item absent de la to-do courante' } };
    const existing = this.subjectLookup()(item.url);
    if (existing !== null) return { status: 200, body: { subjectId: existing, existing: true } };

    const journeys = this.options.registry().registry.journeys ?? [];
    if (journeys.length === 0) return { status: 409, body: { error: 'aucun parcours déclaré au registre : un sujet ne peut pas être créé' } };
    let chosen: string;
    if (journeys.length === 1) {
      chosen = journeys[0]!.id;
      if (journeyId !== undefined && journeyId !== chosen) return { status: 400, body: { error: 'parcours inconnu' } };
    } else {
      if (journeyId === undefined) return { status: 400, body: { error: 'parcours attendu : plusieurs parcours sont déclarés' } };
      if (!journeys.some((journey) => journey.id === journeyId)) return { status: 400, body: { error: 'parcours inconnu' } };
      chosen = journeyId;
    }

    // Deux clics sur la même ligne : le second ne crée pas un doublon `-2`.
    // Verrou par page (deux URL d'une même page Notion se verrouillent mutuellement), sinon par URL.
    const lock = notionPageId(item.url) ?? item.url;
    if (this.following.has(lock)) return { status: 409, body: { error: 'création déjà en cours pour cet item' } };
    this.following.add(lock);
    try {
      return await this.create(item, chosen);
    } finally {
      this.following.delete(lock);
    }
  }

  private async create(item: TodoItem, journeyId: string): Promise<TodoReply> {
    const derived = slugify(item.title);
    // Titre sans slug possible (emoji, CJK, cyrillique) : repli sur `notion-<8 premiers hexadécimaux de la page>`, imposé au CLI.
    const page = notionPageId(item.url);
    const base = derived ?? (page === null ? null : `notion-${page.slice(0, 8)}`);
    // Sans aucun slug possible, le CLI refuse (code 2) : aucun suffixe à essayer.
    const attempts: (string | undefined)[] = [derived !== null ? undefined : base ?? undefined];
    if (base !== null) for (let n = 2; n <= MAX_SLUG_SUFFIX; n++) attempts.push(`${base.slice(0, 64 - `-${n}`.length).replace(/-+$/, '')}-${n}`);
    let last = '';
    for (const id of attempts) {
      const gated = await this.gate.launch(this.options.launch, {
        command: 'subject-new', title: item.title, journeyId, notion: item.url, jiraKey: item.jiraKey,
        ...(id !== undefined && { id }), registryFile: this.options.registryFile,
      }, this.options.index);
      if (gated.busy) return { status: 429, body: { error: 'trop de lancements en cours, réessayer dans un instant' } };
      const result = gated.result;
      if (result.ok) return { status: 201, body: { subjectId: result.id } };
      if (result.code !== 'taken') {
        return { status: result.status, body: { error: result.error, ...(result.reason !== undefined && { reason: result.reason }) } };
      }
      last = result.error;
    }
    return { status: 409, body: { error: last || 'sujet de même id déjà existant' } };
  }
}
