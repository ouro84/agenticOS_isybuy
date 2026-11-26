// Index mémoire des runs : reconstruit depuis runs/ au démarrage, tenu à jour par watch et balayage (ADR-0002, ADR-0003).
// L'index ne garde rien qu'il ne puisse relire ; sa seule écriture dans runs/ passe par markOrphan (ADR-0010).

import { EventEmitter } from 'node:events';
import { mkdirSync, readdirSync, readFileSync, statSync, watch } from 'node:fs';
import type { FSWatcher } from 'node:fs';
import { parse as parseYaml } from 'yaml';
import { hostname } from 'node:os';
import { looksQueued, queuePosition } from '../runs/queue.ts';
import { isFinal } from '../runs/status.ts';
import { locateTranscript, readRetention, RETENTION_FILE, TRANSCRIPT_GZ_FILE } from '../runs/transcript.ts';
import { stripBom } from '../providers/agentpo-journal.ts';
import {
  isAlive, isForeignHost, isOrphaned, isRunIdShape, markOrphan, normalizeMeta, parseMarks, readStopRequest, runPath, runsDir, STOP_FILE,
} from '../runs/store.ts';
import type { RunMarks, RunMeta } from '../runs/store.ts';

export const TICK_MS = 2_000;
export const RESCAN_MS = 60_000;
export const DEBOUNCE_MS = 150;
export const REARM_MS = 1_000;
const MAX_ERRORS = 50;
/** Throttle du signal transcript (02-03) : premier changement sous 100 ms, puis au plus un signal par 250 ms. */
export const TRANSCRIPT_FIRST_MS = 50;
export const TRANSCRIPT_SPACING_MS = 250;
const TRANSCRIPT_FILE = 'transcript.jsonl';

/**
 * Fichiers d'un run dont un changement doit relancer la lecture ; transcript.jsonl a son propre signal (02-03).
 * stop.request (ADR-0011) : son apparition rafraîchit le run, qui part en `updated` avec `stopRequestedAt`.
 */
const WATCHED_FILES = new Set(['meta.json', 'marks.json', 'report.md', STOP_FILE, TRANSCRIPT_GZ_FILE, RETENTION_FILE]);

/** Ids d'erreur qui ne désignent pas un dossier de run. */
const SYSTEM_ERROR_IDS = new Set(['runs', 'watch', 'tick', 'rescan']);

interface FileStat {
  mtimeMs: number;
  size: number;
}

export interface ParsedReport {
  frontmatter: Record<string, unknown>;
  body: string;
}

/**
 * État « décidé » d'un run A_VALIDER (ADR-0015), forme unique pour le client : refus (marque `decision` de marks.json,
 * réversible ; sur un A_REPONDRE, la même marque vaut classement sans réponse, #29) ou autorisation (fait porté par une suite dont le meta.json a `authorization`, lu sur cette suite).
 */
export type RunDecision =
  | { outcome: 'refused'; at: string }
  | { outcome: 'authorized'; at: string; runId: string; allowed: number[]; refused: number[]; tools: string[] };

export interface IndexedRun {
  /** Nom du dossier dans runs/ : clé de l'index, égale à meta.id. */
  folder: string;
  meta: RunMeta;
  marks: RunMarks;
  hasTranscript: boolean;
  /** Journal détaillé purgé par la rétention (ADR-0028) : date de `retention.json` ; null tant qu'un transcript existe. */
  transcriptPurgedAt?: string | null;
  /** Taille de transcript.jsonl vue au dernier signal ou tick (runs EN_COURS) ; null tant qu'elle n'a pas été lue. */
  transcriptSize: number | null;
  metaStat: FileStat;
  marksStat: FileStat | null;
  reportCache: { stat: FileStat; value: ParsedReport } | null;
  /** Demande d'arrêt lue dans stop.request (runs non finaux seulement, lecture sans écriture) ; null sans demande. */
  stopRequestedAt?: string | null;
  stopStat?: FileStat | null;
  /** Position dans la file (1 = tête), calculée par `queuePosition` de queue.ts sur les runs non finaux ; null hors file. */
  queuePosition?: number | null;
  /** Nombre de suites (runs dont `parentRunId` vaut ce run), tenu par l'index (ADR-0012). */
  childrenCount?: number;
  /** Décision dérivée (marque de refus ou suite autorisée) ; recalculée quand les marques ou les liens changent. */
  decision?: RunDecision | null;
}

/** Remontée vers la racine d'une chaîne : bornée, quel que soit le contenu des meta.json. */
const MAX_CHAIN_STEPS = 1_000;

/** L'instantané d'action déclare-t-il un paramètre `questions` ? Relu avec méfiance : un meta.json est une donnée modifiable. */
export function declaresQuestions(action: unknown): boolean {
  const params = (action as { params?: unknown } | null | undefined)?.params;
  return Array.isArray(params) && params.some((param) => (param as { type?: unknown } | null)?.type === 'questions');
}

/** Nom du paramètre `questions` d'un instantané d'action ; null sans lui. */
export function questionsParamName(action: unknown): string | null {
  const params = (action as { params?: unknown } | null | undefined)?.params;
  if (!Array.isArray(params)) return null;
  const found = params.find((param) => (param as { type?: unknown } | null)?.type === 'questions') as { name?: unknown } | undefined;
  return typeof found?.name === 'string' ? found.name : null;
}

/**
 * Run d'origine dont ce run est la cible d'un envoi (ADR-0031) : racine de chaîne, `questionsFrom` bien formé, action qui
 * déclare un paramètre `questions`. Un run ordinaire dont le meta.json porte un `questionsFrom` ajouté à la main n'est pas une cible.
 */
export function sendOriginOf(meta: RunMeta): string | null {
  // Un envoi qui désigne le run lui-même est une donnée incohérente : ignoré.
  if (meta.parentRunId || !meta.questionsFrom || meta.questionsFrom.runId === meta.id || !declaresQuestions(meta.action)) return null;
  return meta.questionsFrom.runId;
}

export interface IndexError {
  id: string;
  message: string;
  at: string;
}

/**
 * Horloge de l'index (issue #32) : heure et minuteurs. Par défaut l'horloge réelle, minuteurs en `unref` ; les tests
 * passent une fausse horloge qu'ils avancent, pour ne jamais attendre le tick, le debounce ou le throttle réels.
 */
export interface IndexClock {
  now(): number;
  setTimeout(callback: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
  setInterval(callback: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
}

export const realIndexClock: IndexClock = {
  now: () => Date.now(),
  setTimeout: (callback, ms) => {
    const handle = setTimeout(callback, ms);
    handle.unref();
    return handle;
  },
  clearTimeout: (handle) => clearTimeout(handle as NodeJS.Timeout),
  setInterval: (callback, ms) => {
    const handle = setInterval(callback, ms);
    handle.unref();
    return handle;
  },
  clearInterval: (handle) => clearInterval(handle as NodeJS.Timeout),
};

export interface RunIndexOptions {
  /** Horloge injectée (tests) ; l'horloge réelle par défaut. Règle aussi `epoch` et l'heure passée à markOrphan. */
  clock?: IndexClock;
  /** Heure de boot injectée (tests) ; par défaut, celle de markOrphan. */
  boot?: number;
  /** false : pas de watcher, le balayage de 2 s suffit (repli testé). */
  watch?: boolean;
  /**
   * Appelé une fois quand l'index voit un run passer d'un statut non final à ECHEC orphelin (markOrphan, par ce serveur
   * ou par le CLI ; #34, D7). Le serveur y branche le toast Windows (`notifyRunEnd`). Un run déjà clos quand l'index le
   * découvre n'est pas signalé, ni un run fini par son worker (sa cause n'est jamais celle d'un orphelin).
   */
  onOrphan?: (id: string) => void;
}

type IndexEvents = {
  created: [id: string];
  updated: [id: string];
  removed: [id: string];
  rescan: [];
  /** transcript.jsonl d'un run EN_COURS a changé ; jamais accompagné d'un `updated`. */
  transcript: [id: string];
};

interface TranscriptThrottle {
  timer: unknown;
  last: number;
}

const sameStat = (a: FileStat | null, b: FileStat | null) =>
  a !== null && b !== null && a.mtimeMs === b.mtimeMs && a.size === b.size;

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

const FRONTMATTER = /^﻿?---\r?\n([\s\S]*?)\r?\n---\r?\n?/;

/** Sépare le frontmatter YAML du corps ; un frontmatter illisible laisse le texte entier en corps. */
export function parseReport(text: string): ParsedReport {
  const match = text.match(FRONTMATTER);
  if (!match) return { frontmatter: {}, body: text.replace(/^﻿/, '') };
  try {
    const parsed: unknown = parseYaml(match[1]);
    const frontmatter = typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
    return { frontmatter, body: text.slice(match[0].length).replace(/^\r?\n/, '') };
  } catch {
    return { frontmatter: {}, body: text.replace(/^﻿/, '') };
  }
}

export class RunIndex extends EventEmitter<IndexEvents> {
  readonly epoch: number;
  readonly startedAt: string;

  private readonly clock: IndexClock;
  private readonly boot: number | undefined;
  private readonly watchEnabled: boolean;
  private readonly onOrphan: ((id: string) => void) | undefined;
  private readonly runs = new Map<string, IndexedRun>();
  private readonly errorMap = new Map<string, { message: string; at: string }>();
  private readonly debounces = new Map<string, unknown>();
  private readonly throttles = new Map<string, TranscriptThrottle>();
  /** Liens de chaîne (ADR-0012) : parent → suites, original → relances. Les champs de lien ne changent jamais. */
  private readonly childIds = new Map<string, Set<string>>();
  private readonly replayIds = new Map<string, Set<string>>();
  /** Envois de questions (ADR-0031) : run d'origine → racines des cibles. Reconstruit au démarrage comme les suites. */
  private readonly sendIds = new Map<string, Set<string>>();
  private watcher: FSWatcher | null = null;
  private rearmTimer: unknown = null;
  private tickTimer: unknown = null;
  private rescanTimer: unknown = null;
  private stopped = false;

  constructor(options: RunIndexOptions = {}) {
    super();
    this.clock = options.clock ?? realIndexClock;
    this.epoch = this.clock.now();
    this.startedAt = new Date(this.epoch).toISOString();
    this.boot = options.boot;
    this.watchEnabled = options.watch ?? true;
    this.onOrphan = options.onOrphan;
  }

  start(): void {
    this.stopped = false;
    this.safe('runs', () => mkdirSync(runsDir(), { recursive: true }));
    this.rescan();
    if (this.watchEnabled) this.arm();
    this.tickTimer = this.clock.setInterval(() => this.safe('tick', () => this.tick()), TICK_MS);
    this.rescanTimer = this.clock.setInterval(() => this.safe('rescan', () => this.rescan()), RESCAN_MS);
  }

  stop(): void {
    this.stopped = true;
    for (const timer of [this.tickTimer, this.rescanTimer]) if (timer !== null) this.clock.clearInterval(timer);
    this.tickTimer = null;
    this.rescanTimer = null;
    if (this.rearmTimer !== null) this.clock.clearTimeout(this.rearmTimer);
    this.rearmTimer = null;
    for (const timer of this.debounces.values()) this.clock.clearTimeout(timer);
    this.debounces.clear();
    for (const throttle of this.throttles.values()) if (throttle.timer !== null) this.clock.clearTimeout(throttle.timer);
    this.throttles.clear();
    const watcher = this.watcher;
    this.watcher = null;
    watcher?.close();
  }

  /** État des timers et du watcher, pour vérifier qu'un `stop()` ne laisse rien derrière lui. */
  activity(): { watcher: boolean; timers: number } {
    const timers = [this.tickTimer, this.rescanTimer, this.rearmTimer].filter((timer) => timer !== null).length
      + this.debounces.size
      + [...this.throttles.values()].filter((throttle) => throttle.timer !== null).length;
    return { watcher: this.watcher !== null, timers };
  }

  list(): IndexedRun[] {
    return [...this.runs.values()].sort((a, b) => (b.meta.createdAt < a.meta.createdAt ? -1 : b.meta.createdAt > a.meta.createdAt ? 1 : 0));
  }

  get(id: string): IndexedRun | undefined {
    return this.runs.get(id);
  }

  get size(): number {
    return this.runs.size;
  }

  /** Suites d'un run (ids), dans l'ordre de création. */
  childrenOf(id: string): IndexedRun[] {
    return this.linked(this.childIds.get(id));
  }

  /** Relances d'un run ou d'une entrée héritée (ids), dans l'ordre de création. */
  replaysOf(id: string): IndexedRun[] {
    return this.linked(this.replayIds.get(id));
  }

  /** Racines des cibles créées après ce run d'origine et dont `questionsFrom.runId` le désigne, dans l'ordre de création (ADR-0031). */
  targetsOf(originId: string): IndexedRun[] {
    // Une cible créée avant son origine (ou à la même date) n'en est pas une : même règle que le CLI (`readSendViewsFromFiles`).
    const originAt = Date.parse(this.runs.get(originId)?.meta.createdAt ?? '');
    return this.linked(this.sendIds.get(originId)).filter((target) => Number.isNaN(originAt) || Date.parse(target.meta.createdAt) > originAt);
  }

  /** Racine et suites d'une chaîne (parcours par `parentRunId`, 1 000 runs au plus), la racine d'abord. */
  chainOf(rootId: string): IndexedRun[] {
    const root = this.runs.get(rootId);
    if (!root) return [];
    const result: IndexedRun[] = [root];
    const seen = new Set<string>([rootId]);
    for (let position = 0; position < result.length && result.length < MAX_CHAIN_STEPS; position++) {
      for (const child of this.childrenOf(result[position]!.folder)) {
        if (seen.has(child.folder)) continue;
        seen.add(child.folder);
        result.push(child);
      }
    }
    return result;
  }

  /** Origine à prévenir quand ce run (racine ou suite d'une cible) change : son verrou et ses états en dépendent. */
  private originOf(folder: string): string | null {
    const entry = this.runs.get(folder);
    if (!entry) return null;
    const rootId = entry.meta.parentRunId ? this.rootOf(folder) : folder;
    const root = rootId === null ? undefined : this.runs.get(rootId);
    const origin = root ? sendOriginOf(root.meta) : null;
    return origin !== null && origin !== folder && this.runs.has(origin) ? origin : null;
  }

  private notifyOrigin(folder: string): void {
    const origin = this.originOf(folder);
    if (origin !== null) this.emit('updated', origin);
  }

  private linked(ids: Set<string> | undefined): IndexedRun[] {
    if (!ids) return [];
    return [...ids]
      .map((id) => this.runs.get(id))
      .filter((entry): entry is IndexedRun => entry !== undefined)
      .sort((a, b) => (a.meta.createdAt < b.meta.createdAt ? -1 : a.meta.createdAt > b.meta.createdAt ? 1 : 0));
  }

  /**
   * Racine d'une chaîne : `rootRunId` du meta s'il est écrit, sinon remontée par `parentRunId` (ensemble des runs
   * visités, 1 000 pas au plus : aucun cycle ne boucle). Null pour un run sans parent.
   */
  rootOf(id: string): string | null {
    const start = this.runs.get(id);
    if (!start?.meta.parentRunId) return null;
    if (start.meta.rootRunId) return start.meta.rootRunId;
    const visited = new Set<string>([id]);
    let current = start.meta.parentRunId;
    for (let step = 0; step < MAX_CHAIN_STEPS; step++) {
      const entry = this.runs.get(current);
      if (!entry || visited.has(current)) return current;
      visited.add(current);
      if (entry.meta.rootRunId) return entry.meta.rootRunId;
      if (!entry.meta.parentRunId) return current;
      current = entry.meta.parentRunId;
    }
    return current;
  }

  /** Inscrit les liens d'un run nouvellement indexé ; rend le parent présent dont le compteur a changé. */
  private link(entry: IndexedRun): string | null {
    const { folder, meta } = entry;
    entry.childrenCount = this.childIds.get(folder)?.size ?? 0;
    this.syncDecision(entry);
    if (meta.replayOf) addTo(this.replayIds, meta.replayOf, folder);
    const origin = sendOriginOf(meta);
    if (origin !== null) addTo(this.sendIds, origin, folder);
    if (!meta.parentRunId || meta.parentRunId === folder) return null;
    addTo(this.childIds, meta.parentRunId, folder);
    const parent = this.runs.get(meta.parentRunId);
    if (!parent) return null;
    parent.childrenCount = this.childIds.get(meta.parentRunId)?.size ?? 0;
    this.syncDecision(parent);
    return parent.folder;
  }

  /**
   * Décision d'un run : une suite qui porte `authorization` l'emporte (c'est un fait, la plus récente si plusieurs) ;
   * sinon la marque de refus de marks.json ; sinon null. Le serveur ne la tient que dans cette dérivation.
   */
  private decisionOf(entry: IndexedRun): RunDecision | null {
    let latest: IndexedRun | null = null;
    for (const id of this.childIds.get(entry.folder) ?? []) {
      const child = this.runs.get(id);
      if (child?.meta.authorization && (latest === null || child.meta.createdAt > latest.meta.createdAt)) latest = child;
    }
    if (latest?.meta.authorization) {
      const { at, allowed, refused, tools } = latest.meta.authorization;
      return { outcome: 'authorized', at, runId: latest.folder, allowed: [...allowed], refused: [...refused], tools: [...tools] };
    }
    const mark = entry.marks.decision;
    if (typeof mark === 'object' && mark !== null && (mark as { outcome?: unknown }).outcome === 'refused' && typeof (mark as { at?: unknown }).at === 'string') {
      return { outcome: 'refused', at: (mark as { at: string }).at };
    }
    return null;
  }

  /** Recalcule `decision` ; vrai si elle a changé. */
  private syncDecision(entry: IndexedRun): boolean {
    const next = this.decisionOf(entry);
    const changed = JSON.stringify(next) !== JSON.stringify(entry.decision ?? null);
    entry.decision = next;
    return changed;
  }

  /** Retire les liens d'un run disparu ; rend le parent présent dont le compteur a changé. */
  private unlink(entry: IndexedRun): string | null {
    const { folder, meta } = entry;
    if (meta.replayOf) removeFrom(this.replayIds, meta.replayOf, folder);
    const origin = sendOriginOf(meta);
    if (origin !== null) removeFrom(this.sendIds, origin, folder);
    if (!meta.parentRunId) return null;
    removeFrom(this.childIds, meta.parentRunId, folder);
    const parent = this.runs.get(meta.parentRunId);
    if (!parent) return null;
    parent.childrenCount = this.childIds.get(meta.parentRunId)?.size ?? 0;
    this.syncDecision(parent);
    return parent.folder;
  }

  /**
   * Marques d'un run tout juste écrites par MarksStore : mémoire mise à jour dans le même tour de boucle,
   * sans attendre le watcher, avec le stat de marks.json pour que le prochain refresh ne relise rien.
   */
  setMarks(id: string, marks: RunMarks): void {
    const entry = this.runs.get(id);
    if (!entry) return;
    let stat: FileStat | null = null;
    try {
      const stats = statSync(runPath(entry.folder, 'marks.json'));
      stat = { mtimeMs: stats.mtimeMs, size: stats.size };
    } catch {
      // Absent : run sans marque.
    }
    entry.marks = marks;
    entry.marksStat = stat;
    this.syncDecision(entry);
    this.clearError(`${entry.folder}/marks`);
    this.emit('updated', id);
    this.notifyOrigin(id);
  }

  /** Erreurs courantes, une par id, la plus récente d'abord, 50 au plus. */
  errors(): IndexError[] {
    return [...this.errorMap.entries()]
      .map(([id, error]) => ({ id, ...error }))
      .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0))
      .slice(0, MAX_ERRORS);
  }

  /** CR d'un run terminé, mis en cache tant que report.md ne change pas ; null si EN_COURS ou absent. */
  report(id: string): ParsedReport | null {
    const entry = this.runs.get(id);
    if (!entry || !isFinal(entry.meta.status)) return null;
    const file = runPath(entry.folder, 'report.md');
    let stat: FileStat;
    try {
      const stats = statSync(file);
      stat = { mtimeMs: stats.mtimeMs, size: stats.size };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      this.setError(`${id}/report`, messageOf(error));
      return entry.reportCache?.value ?? null;
    }
    if (entry.reportCache && sameStat(entry.reportCache.stat, stat)) return entry.reportCache.value;
    try {
      const value = parseReport(readFileSync(file, 'utf8'));
      entry.reportCache = { stat, value };
      this.clearError(`${id}/report`);
      return value;
    } catch (error) {
      this.setError(`${id}/report`, messageOf(error));
      return entry.reportCache?.value ?? null;
    }
  }

  /**
   * Lecture immédiate d'un run tout juste lancé (03-01), sans attendre le watcher ni le tick : `created` part
   * dans le même tour de boucle (le hub le diffuse en `run`). Rend l'entrée, ou undefined si runs/<id>/ n'est
   * pas encore lisible. L'id vient de la sortie du CLI : un nom de dossier seul, jamais un chemin.
   */
  ingest(id: string): IndexedRun | undefined {
    if (this.stopped || !isRunIdShape(id)) return undefined;
    this.safe(id, () => this.refresh(id));
    return this.runs.get(id);
  }

  /** Balayage complet : stat de chaque meta.json, relecture seulement si mtime ou taille ont changé. */
  rescan(): void {
    const folders = this.syncFolders();
    if (folders === null) return;
    for (const folder of folders) this.safe(folder, () => this.refresh(folder));
    this.emit('rescan');
  }

  // --- suivi ---

  /**
   * Tick de 2 s : une liste de dossier (nouveaux et disparus), puis les runs EN_COURS ; la taille de leur
   * transcript est comparée à celle mémorisée (filet quand le watcher est mort).
   */
  private tick(): void {
    this.syncFolders();
    for (const entry of [...this.runs.values()]) {
      if (isFinal(entry.meta.status)) continue;
      this.safe(entry.folder, () => this.refresh(entry.folder));
      this.safe(`${entry.folder}/transcript`, () => {
        const current = this.runs.get(entry.folder);
        if (!current || isFinal(current.meta.status)) return;
        const size = this.transcriptSize(current.folder);
        if (size !== null && size !== current.transcriptSize) this.signalTranscript(current.folder);
        this.clearError(`${entry.folder}/transcript`);
      });
    }
    // Filet : la vivacité des workers et l'heure changent les positions sans que meta.json bouge.
    this.safe('tick', () => this.recomputePositions());
    const now = this.clock.now();
    for (const [id, throttle] of this.throttles) {
      // Throttle au repos depuis plus d'une seconde, ou run disparu : plus rien à espacer.
      if (throttle.timer === null && (now - throttle.last > 1_000 || !this.runs.has(id))) this.throttles.delete(id);
    }
  }

  private transcriptSize(folder: string): number | null {
    try {
      return statSync(runPath(folder, TRANSCRIPT_FILE)).size;
    } catch {
      return null;
    }
  }

  /**
   * Signal `transcript` throttlé par run, pas le debounce : un claude qui écrit toutes les 100 ms affamerait un
   * debounce jusqu'à la fin du run. Un changement arrivé après le dernier signal en programme toujours un autre.
   */
  private signalTranscript(id: string): void {
    if (this.stopped) return;
    let throttle = this.throttles.get(id);
    if (!throttle) {
      throttle = { timer: null, last: -Infinity };
      this.throttles.set(id, throttle);
    }
    if (throttle.timer !== null) return;
    const state = throttle;
    const delay = Math.max(TRANSCRIPT_FIRST_MS, state.last + TRANSCRIPT_SPACING_MS - this.clock.now());
    state.timer = this.clock.setTimeout(() => {
      state.timer = null;
      state.last = this.clock.now();
      this.safe(`${id}/transcript`, () => {
        const entry = this.runs.get(id);
        if (!entry || isFinal(entry.meta.status)) return;
        entry.transcriptSize = this.transcriptSize(id);
        this.emit('transcript', id);
        this.clearError(`${id}/transcript`);
      });
    }, delay);
  }

  /**
   * Compare la liste des dossiers à l'index : lit les nouveaux, retire ceux qui ont disparu.
   * Un readdir qui échoue ne retire rien ; rend la liste, ou null en cas d'échec.
   */
  private syncFolders(): string[] | null {
    let folders: string[];
    try {
      folders = readdirSync(runsDir(), { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
        .map((entry) => entry.name);
      this.clearError('runs');
    } catch (error) {
      this.setError('runs', `lecture de ${runsDir()} impossible : ${messageOf(error)}`);
      return null;
    }
    const present = new Set(folders);
    let removed = false;
    for (const folder of [...this.runs.keys()]) {
      if (!present.has(folder)) {
        const gone = this.runs.get(folder)!;
        // Origine lue avant le retrait du run (elle suit les liens de l'index).
        const origin = this.originOf(folder);
        this.runs.delete(folder);
        removed = true;
        this.emit('removed', folder);
        const parent = this.unlink(gone);
        if (parent) this.emit('updated', parent);
        if (origin !== null && origin !== parent) this.emit('updated', origin);
      }
    }
    if (removed) this.recomputePositions();
    for (const folder of folders) {
      if (!this.runs.has(folder)) this.safe(folder, () => this.refresh(folder));
    }
    for (const id of [...this.errorMap.keys()]) {
      // Erreur d'un dossier disparu : plus courante.
      if (!SYSTEM_ERROR_IDS.has(id) && !present.has(id.split('/')[0])) this.errorMap.delete(id);
    }
    return folders;
  }

  /** Relit un run si son meta.json ou son marks.json a changé ; marque l'orphelin s'il est EN_COURS. */
  private refresh(folder: string, orphanCheck = true): void {
    if (this.stopped) return;
    const metaFile = runPath(folder, 'meta.json');
    let metaStat: FileStat;
    try {
      const stats = statSync(metaFile);
      metaStat = { mtimeMs: stats.mtimeMs, size: stats.size };
    } catch (error) {
      // Dossier sans meta.json : pas un run (ou pas encore). Le retrait passe par syncFolders.
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') this.setError(folder, messageOf(error));
      return;
    }

    let entry = this.runs.get(folder);
    let changed = false;
    let metaChanged = false;
    let orphaned = false;
    if (!entry || !sameStat(entry.metaStat, metaStat)) {
      let meta: RunMeta | null;
      let rawLink: unknown;
      try {
        const raw: unknown = JSON.parse(readFileSync(metaFile, 'utf8'));
        meta = normalizeMeta(raw);
        rawLink = (raw as { questionsFrom?: unknown } | null)?.questionsFrom;
      } catch (error) {
        // Lecture transitoire (EBUSY, synchro OneDrive, JSON tronqué) : la dernière valeur reste, stat non mémorisé.
        this.setError(folder, `meta.json illisible : ${messageOf(error)}`);
        return;
      }
      if (meta === null) {
        this.setError(folder, 'meta.json invalide : id, actionId, status ou createdAt absent ou incorrect');
        return;
      }
      if (meta.id !== folder) {
        // Copie de dossier (OneDrive) : agir sur meta.id toucherait l'original.
        this.setError(folder, `meta.json porte l'id ${meta.id}, différent de son dossier : ignoré`);
        return;
      }
      // `questionsFrom` mal formé (ADR-0031) : le run n'est plus vu comme une cible et ne verrouille rien, l'index le signale.
      if (rawLink !== undefined && rawLink !== null && (!meta.questionsFrom || meta.questionsFrom.runId === meta.id)) {
        this.setError(`${folder}/questionsFrom`, (meta.questionsFrom ? 'questionsFrom désigne le run lui-même' : 'questionsFrom mal formé') + ' : ce run n’est pas vu comme la cible d’un envoi de questions');
      } else {
        this.clearError(`${folder}/questionsFrom`);
      }
      if (entry) {
        // Passage vu par cet index d'un statut non final à ECHEC orphelin : signalé une fois, après l'événement du run.
        orphaned = !isFinal(entry.meta.status) && isOrphaned(meta) && !isForeignHost(meta);
        // Lien d'envoi réécrit hors du serveur (synchro) : le lien de l'index suit le meta relu.
        const before = sendOriginOf(entry.meta);
        const after = sendOriginOf(meta);
        if (before !== after) {
          if (before !== null) removeFrom(this.sendIds, before, folder);
          if (after !== null) addTo(this.sendIds, after, folder);
        }
        entry.meta = meta;
        entry.metaStat = metaStat;
      } else {
        entry = {
          folder, meta, metaStat, marks: { readAt: null }, marksStat: null, hasTranscript: false, transcriptSize: null, reportCache: null,
        };
      }
      changed = true;
      metaChanged = true;
      this.clearError(folder);
    }

    if (this.refreshMarks(entry)) changed = true;
    // Une marque de refus restaurée ou effacée hors du serveur (OneDrive) change la décision ; un nouveau run la calcule dans link().
    if (this.runs.has(folder) && this.syncDecision(entry)) changed = true;
    if (this.refreshStop(entry)) changed = true;
    // Original ou copie compressée par la rétention (ADR-0028) ; aucun des deux après la purge, datée par retention.json.
    const hasTranscript = locateTranscript(folder).kind !== 'none';
    if (hasTranscript !== entry.hasTranscript) {
      entry.hasTranscript = hasTranscript;
      changed = true;
    }
    const purgedAt = hasTranscript ? null : readRetention(folder)?.purgedAt ?? null;
    if (purgedAt !== (entry.transcriptPurgedAt ?? null)) {
      entry.transcriptPurgedAt = purgedAt;
      changed = true;
    }

    const created = !this.runs.has(folder);
    this.runs.set(folder, entry);
    // Suite nouvelle : son parent sort de la boîte et son compteur change, sans attendre le rescan.
    let relinkedParent = created ? this.link(entry) : null;
    // Meta d'une suite relu (son `authorization` a pu apparaître ou disparaître) : la décision du parent suit.
    if (!created && metaChanged && entry.meta.parentRunId) {
      const parent = this.runs.get(entry.meta.parentRunId);
      if (parent && this.syncDecision(parent) && relinkedParent === null) relinkedParent = parent.folder;
    }
    // Statut, startedAt ou pid ont pu changer : les runs en file dont la position bouge partent en `updated` ;
    // celui-ci reçoit sa position avant son propre événement.
    if (created || metaChanged) {
      const own = entry.queuePosition ?? null;
      this.recomputePositions(folder);
      if ((entry.queuePosition ?? null) !== own) changed = true;
    }
    if (created) this.emit('created', folder);
    else if (changed) this.emit('updated', folder);
    if (relinkedParent) this.emit('updated', relinkedParent);
    // Un run d'une chaîne d'envoi a changé : le verrou et les états du run d'origine suivent.
    if (created || changed) {
      const origin = this.originOf(folder);
      if (origin !== null && origin !== relinkedParent) this.emit('updated', origin);
    }
    if (orphaned && this.onOrphan) {
      const notify = this.onOrphan;
      this.safe(`${folder}/orphan`, () => notify(folder));
    }

    if (orphanCheck && !isFinal(entry.meta.status)) {
      const result = markOrphan(folder, this.clock.now(), this.boot);
      // Aboutie : une erreur laissée par une tentative précédente n'a plus lieu d'être.
      this.clearError(folder);
      if (isFinal(result.status)) this.refresh(folder, false);
    }
  }

  /**
   * Relit marks.json si son propre stat a changé (refresh et rescan de 60 s : une restauration OneDrive est vue
   * même watcher mort) ; une lecture ratée garde la dernière valeur et sera retentée.
   */
  private refreshMarks(entry: IndexedRun): boolean {
    const file = runPath(entry.folder, 'marks.json');
    let stat: FileStat;
    try {
      const stats = statSync(file);
      stat = { mtimeMs: stats.mtimeMs, size: stats.size };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        this.setError(`${entry.folder}/marks`, messageOf(error));
        return false;
      }
      const changed = entry.marksStat !== null || entry.marks.readAt !== null;
      entry.marks = { readAt: null };
      entry.marksStat = null;
      return changed;
    }
    if (sameStat(entry.marksStat, stat)) return false;
    try {
      entry.marks = parseMarks(JSON.parse(stripBom(readFileSync(file, 'utf8'))));
      entry.marksStat = stat;
      this.clearError(`${entry.folder}/marks`);
      return true;
    } catch (error) {
      this.setError(`${entry.folder}/marks`, `marks.json illisible : ${messageOf(error)}`);
      return false;
    }
  }

  /**
   * Relit le stat de stop.request d'un run non final ; le contenu seulement s'il a changé (lecture sans écriture,
   * jamais d'exception : readStopRequest). Un run final ne porte plus de demande d'arrêt affichée.
   */
  private refreshStop(entry: IndexedRun): boolean {
    const previous = entry.stopRequestedAt ?? null;
    if (isFinal(entry.meta.status)) {
      entry.stopStat = null;
      entry.stopRequestedAt = null;
      return previous !== null;
    }
    let stat: FileStat | null = null;
    try {
      const stats = statSync(runPath(entry.folder, STOP_FILE));
      stat = { mtimeMs: stats.mtimeMs, size: stats.size };
    } catch {
      // Absent (cas courant) ou tenu un instant : pas de demande lue à ce tour.
    }
    if (stat === null) {
      entry.stopStat = null;
      entry.stopRequestedAt = null;
      return previous !== null;
    }
    if (sameStat(entry.stopStat ?? null, stat)) return false;
    entry.stopStat = stat;
    entry.stopRequestedAt = readStopRequest(entry.folder)?.requestedAt ?? null;
    return entry.stopRequestedAt !== previous;
  }

  /**
   * Positions dans la file des runs non finaux, par la même fonction que le worker (`queuePosition`, même contexte :
   * heure, vivacité, machine). Émet `updated` pour chaque run dont la position change, sauf `skip` (en cours de
   * rafraîchissement : il émet lui-même).
   */
  private recomputePositions(skip?: string): void {
    if (this.stopped) return;
    const live = [...this.runs.values()].filter((entry) => !isFinal(entry.meta.status));
    const metas = live.map((entry) => entry.meta);
    const ctx = { now: this.clock.now(), isAlive, host: hostname() };
    for (const entry of this.runs.values()) {
      const position = !isFinal(entry.meta.status) && looksQueued(entry.meta) ? queuePosition(entry.meta, metas, ctx) : null;
      if ((entry.queuePosition ?? null) === position) continue;
      entry.queuePosition = position;
      if (entry.folder !== skip) this.emit('updated', entry.folder);
    }
  }

  // --- watcher ---

  private arm(): void {
    if (this.stopped || this.watcher) return;
    let watcher: FSWatcher;
    try {
      watcher = watch(runsDir(), { recursive: true, persistent: false }, (_event, filename) => {
        this.safe('watch', () => this.onWatch(filename));
      });
    } catch (error) {
      this.setError('watch', `surveillance de ${runsDir()} impossible : ${messageOf(error)}`);
      this.scheduleRearm();
      return;
    }
    this.watcher = watcher;
    this.clearError('watch');
    watcher.on('error', (error) => {
      this.safe('watch', () => {
        this.setError('watch', messageOf(error));
        watcher.close();
      });
    });
    watcher.on('close', () => {
      this.safe('watch', () => {
        if (this.watcher === watcher) this.watcher = null;
        // stop() ferme le watcher sans réarmement.
        if (!this.stopped) this.scheduleRearm();
      });
    });
  }

  private scheduleRearm(): void {
    if (this.stopped || this.rearmTimer !== null) return;
    this.rearmTimer = this.clock.setTimeout(() => {
      this.rearmTimer = null;
      this.safe('watch', () => this.arm());
    }, REARM_MS);
  }

  private onWatch(filename: string | Buffer | null): void {
    if (this.stopped) return;
    if (filename === null) {
      this.debounce('rescan', 'watch', () => this.rescan());
      return;
    }
    // Windows rend `id\meta.json`.
    const parts = filename.toString().split(/[\\/]/).filter((part) => part !== '');
    if (parts.length === 0 || parts[0].startsWith('.')) return;
    const [folder] = parts;
    if (parts.length === 1) {
      // Création ou suppression d'un dossier.
      this.debounce('sync', 'watch', () => this.syncFolders());
      return;
    }
    if (parts.length !== 2) return;
    if (WATCHED_FILES.has(parts[1])) this.debounce(`refresh:${folder}`, folder, () => this.refresh(folder));
    else if (parts[1] === TRANSCRIPT_FILE) {
      const entry = this.runs.get(folder);
      if (entry && !isFinal(entry.meta.status)) this.signalTranscript(folder);
      // Run fini : l'original disparaît à la compression ou à la purge (ADR-0028), `hasTranscript` est relu.
      else if (entry) this.debounce(`refresh:${folder}`, folder, () => this.refresh(folder));
    }
  }

  /** `key` distingue les actions en attente ; `errorId` est l'id sous lequel une exception est signalée. */
  private debounce(key: string, errorId: string, action: () => void): void {
    const pending = this.debounces.get(key);
    if (pending !== undefined) this.clock.clearTimeout(pending);
    const timer = this.clock.setTimeout(() => {
      this.debounces.delete(key);
      this.safe(errorId, action);
    }, DEBOUNCE_MS);
    this.debounces.set(key, timer);
  }

  // --- erreurs ---

  /** Aucune exception d'un callback (watcher, timer, markOrphan) ne doit faire tomber le serveur. */
  private safe(id: string, action: () => void): void {
    try {
      action();
    } catch (error) {
      this.setError(id, messageOf(error));
    }
  }

  private setError(id: string, message: string): void {
    this.errorMap.delete(id);
    this.errorMap.set(id, { message, at: new Date(this.clock.now()).toISOString() });
    if (this.errorMap.size > MAX_ERRORS * 4) {
      // Borne mémoire : les plus anciennes partent d'abord (ordre d'insertion).
      const [oldest] = this.errorMap.keys();
      this.errorMap.delete(oldest);
    }
  }

  private clearError(id: string): void {
    this.errorMap.delete(id);
  }
}

function addTo(map: Map<string, Set<string>>, key: string, value: string): void {
  let set = map.get(key);
  if (!set) map.set(key, (set = new Set()));
  set.add(value);
}

function removeFrom(map: Map<string, Set<string>>, key: string, value: string): void {
  const set = map.get(key);
  if (!set) return;
  set.delete(value);
  if (set.size === 0) map.delete(key);
}
