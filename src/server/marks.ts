// Marques de lecture posées par le serveur (ADR-0010) : runs/<id>/marks.json pour un run AgenticOS,
// state/legacy-marks.json pour les entrées héritées, state/server.json pour la date du premier démarrage.
// Chaque marque suit lire → décider → écrire → mémoriser dans un seul tour de boucle : aucune opération
// asynchrone ici, deux requêtes concurrentes sont sérialisées par la boucle d'événements.

import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { stripBom } from '../providers/agentpo-journal.ts';
import type { LegacyEntry } from '../providers/agentpo-journal.ts';
import { loadMarks, runPath, stateDir, writeJsonAtomic, writeMarks } from '../runs/store.ts';
import type { RunMarks } from '../runs/store.ts';
import { clearsOnUndo } from '../quality/verdicts.ts';
import type { QualityGesture, QualityMark } from '../quality/mark.ts';
import type { IndexError, RunIndex } from './index.ts';

const LEGACY_PREFIX = 'legacy:';
const LEGACY_FILE = 'legacy-marks.json';
const SERVER_FILE = 'server.json';
const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/;

export type MarksIndex = Pick<RunIndex, 'get' | 'list' | 'setMarks' | 'errors'>;

export interface MarksStoreOptions {
  index: MarksIndex;
  now?: () => number;
  /** Dossier d'état ; par défaut `stateDir()`, lu au démarrage. */
  dir?: string;
}

export type MarkResult = { ok: true; readAt: string | null } | { ok: false; error: string };

/** Refus d'un run A_VALIDER (ADR-0015) : marque réversible du parent ; l'autorisation, elle, est un fait porté par la suite. */
export interface RefusedDecision {
  outcome: 'refused';
  at: string;
}

/** Validation de la révision d'une cible d'envoi (ADR-0031) : marque réversible de la racine de la chaîne, jamais lue comme une décision d'autorisation. */
export interface AcceptedDecision {
  outcome: 'accepted';
  at: string;
}

export type DecideResult = { ok: true; decision: RefusedDecision | null } | { ok: false; error: string };
export type AcceptResult = { ok: true; decision: AcceptedDecision } | { ok: false; error: string };

/** Marque `recette` (ADR-0038, D191, D216) : « Recette faite » (`doneAt`) ou « Classer » (`classedAt`), jamais un refus. */
export type RecetteMark = { doneAt: string } | { classedAt: string };
export type RecetteResult = { ok: true; recette: RecetteMark | null } | { ok: false; error: string };

/** Marque `qualite` (ADR-0039) : la mesure du dernier geste d'Arnaud sur le run, posée par le serveur seul. */
export type QualityResult = { ok: true; quality: QualityMark | null } | { ok: false; error: string };

/**
 * Écriture de marks.json en UNE tentative, sans attente : la mesure de qualité s'écrit après la réponse du geste (ADR-0039,
 * D220), jamais en bloquant la boucle d'événements sur les nouvelles tentatives d'OneDrive (EPERM, EBUSY). Un échec se signale.
 */
function writeMarksOnce(id: string, marks: RunMarks): void {
  const file = runPath(id, 'marks.json');
  const temp = `${file}.${process.pid}.qualite.tmp`;
  try {
    writeFileSync(temp, JSON.stringify(marks, null, 2) + '\n', 'utf8');
    renameSync(temp, file);
  } catch (error) {
    try {
      rmSync(temp, { force: true });
    } catch {
      // Le nettoyage ne masque pas l'erreur d'origine.
    }
    throw error;
  }
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));
/** Code système d'une erreur (ENOENT, EPERM…), « contenu invalide » sinon : seul ce qui sort d'une route, jamais le message qui porte un chemin. */
const systemCode = (error: unknown) => (error as NodeJS.ErrnoException | null)?.code ?? 'contenu invalide';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const isIso = (value: unknown): value is string =>
  typeof value === 'string' && ISO_INSTANT.test(value) && !Number.isNaN(Date.parse(value));

/** Marque `recette` relue (donnée modifiable) : exactement une des deux clés, date ISO valide ; null sinon (la recette reste dans la file). */
export function recetteMarkOf(value: unknown): RecetteMark | null {
  if (!isRecord(value)) return null;
  const keys = Object.keys(value);
  if (keys.length !== 1) return null;
  if (keys[0] === 'doneAt' && isIso(value.doneAt)) return { doneAt: value.doneAt };
  if (keys[0] === 'classedAt' && isIso(value.classedAt)) return { classedAt: value.classedAt };
  return null;
}

const QUALITY_KEYS = ['verdict', 'geste', 'motif', 'texte', 'at'] as const;

/** Marque déjà posée identique (verdict, geste, motif, texte, at) : aucune écriture. */
function sameQuality(existing: Record<string, unknown>, mark: QualityMark): boolean {
  return QUALITY_KEYS.every((key) => existing[key] === (mark as unknown as Record<string, unknown>)[key]) && Object.keys(existing).every((key) => (QUALITY_KEYS as readonly string[]).includes(key));
}

/** Clé stable d'une entrée héritée : son id privé de `legacy:` (ADR-0010). */
export function legacyKey(entry: Pick<LegacyEntry, 'id'>): string {
  return entry.id.startsWith(LEGACY_PREFIX) ? entry.id.slice(LEGACY_PREFIX.length) : entry.id;
}

export class MarksStore {
  private readonly index: MarksIndex;
  private readonly now: () => number;
  private dir: string | undefined;
  /** Seule mémoire des marques héritées ; les valeurs sont gardées telles quelles (champs inconnus compris). */
  private legacy = new Map<string, unknown>();
  /** Levé quand legacy-marks.json existe mais ne se relit pas : aucune écriture tant qu'il n'est pas relu. */
  private legacyUnwritable = false;
  private serverLoaded = false;
  private first: string | null = null;
  private readonly errorMap = new Map<string, { message: string; at: string }>();
  private readonly warningList: string[] = [];

  constructor(options: MarksStoreOptions) {
    this.index = options.index;
    this.now = options.now ?? Date.now;
    this.dir = options.dir;
  }

  /** À appeler après `index.start()` : la recréation de server.json consulte les marks.json déjà indexés. */
  start(): void {
    this.dir ??= stateDir();
    try {
      mkdirSync(this.dir, { recursive: true });
    } catch (error) {
      this.setError('state:server', `création de ${this.dir} impossible : ${messageOf(error)}`);
    }
    this.reloadLegacy();
    this.loadServer();
  }

  /** Rescan de 60 s : relit legacy-marks.json s'il était illisible, server.json s'il n'a pas été lu. */
  rescan(): void {
    if (this.dir === undefined) return;
    if (this.legacyUnwritable) this.reloadLegacy();
    if (!this.serverLoaded) this.loadServer();
  }

  get firstStartedAt(): string | null {
    return this.first;
  }

  get readOnlyLegacy(): boolean {
    return this.legacyUnwritable;
  }

  errors(): IndexError[] {
    for (const id of [...this.errorMap.keys()]) {
      // Erreur d'un run disparu : plus courante.
      if (id.startsWith('marks:') && !this.index.get(id.slice('marks:'.length))) this.errorMap.delete(id);
      if (id.startsWith('qualite:') && !this.index.get(id.slice('qualite:'.length))) this.errorMap.delete(id);
    }
    return [...this.errorMap.entries()].map(([id, error]) => ({ id, ...error }));
  }

  warnings(): string[] {
    return [...this.warningList];
  }

  // --- entrées héritées ---

  /** Marque explicite (y compris `{ readAt: null }`) > règle implicite du premier démarrage > null. */
  legacyMarks(entry: Pick<LegacyEntry, 'id' | 'startedAt' | 'endedAt'>): RunMarks {
    const mark = this.legacy.get(legacyKey(entry));
    if (isRecord(mark)) return { ...mark, readAt: typeof mark.readAt === 'string' ? mark.readAt : null };
    return { readAt: this.implicitReadAt(entry) };
  }

  legacyReadAt(entry: Pick<LegacyEntry, 'id' | 'startedAt' | 'endedAt'>): string | null {
    return this.legacyMarks(entry).readAt;
  }

  /** POST (read = true) ou DELETE (read = false) sur une entrée héritée finale, visible après dédoublonnage. */
  markLegacy(entry: Pick<LegacyEntry, 'id' | 'startedAt' | 'endedAt'>, read: boolean): MarkResult {
    // Relue avant toute écriture : un fichier restauré par OneDrive n'est pas écrasé par la mémoire.
    this.reloadLegacy();
    if (this.legacyUnwritable) return { ok: false, error: `${LEGACY_FILE} illisible : marques héritées en lecture seule` };
    const key = legacyKey(entry);
    const current = this.legacyReadAt(entry);
    // Idempotence sans écriture : déjà lue (explicitement ou implicitement), ou déjà non lue.
    if (read ? current !== null : current === null) return { ok: true, readAt: current };
    const previous = this.legacy.get(key);
    const readAt = read ? new Date(this.now()).toISOString() : null;
    const next = new Map(this.legacy);
    next.set(key, { ...(isRecord(previous) ? previous : {}), readAt });
    try {
      mkdirSync(this.stateDirectory(), { recursive: true });
      // Réécrit en entier depuis la Map : deux entrées marquées coup sur coup restent toutes les deux.
      writeJsonAtomic(this.file(LEGACY_FILE), Object.fromEntries(next));
    } catch (error) {
      this.setError('state:legacy-marks', `écriture de ${LEGACY_FILE} impossible : ${messageOf(error)}`);
      return { ok: false, error: `écriture de la marque impossible : ${messageOf(error)}` };
    }
    this.legacy = next;
    this.clearError('state:legacy-marks');
    return { ok: true, readAt };
  }

  // --- runs AgenticOS ---

  /** POST (read = true) ou DELETE (read = false) sur un run final de l'index. */
  markRun(id: string, read: boolean): MarkResult {
    let current: RunMarks | null;
    try {
      current = loadMarks(id);
    } catch (error) {
      // Illisible : l'écraser perdrait ses autres champs (notifiedAt, décision).
      this.setError(`marks:${id}`, `marks.json illisible : ${messageOf(error)}`);
      return { ok: false, error: `marks.json illisible : ${messageOf(error)}` };
    }
    const currentReadAt = current?.readAt ?? null;
    if (read ? currentReadAt !== null : currentReadAt === null) {
      // Rien à écrire ; la mémoire s'aligne sur le disque, source de vérité.
      this.index.setMarks(id, current ?? { readAt: null });
      return { ok: true, readAt: currentReadAt };
    }
    const next: RunMarks = { ...(current ?? {}), readAt: read ? new Date(this.now()).toISOString() : null };
    try {
      writeMarks(id, next);
    } catch (error) {
      this.setError(`marks:${id}`, `écriture de marks.json impossible : ${messageOf(error)}`);
      return { ok: false, error: `écriture de la marque impossible : ${messageOf(error)}` };
    }
    this.clearError(`marks:${id}`);
    this.index.setMarks(id, next);
    return { ok: true, readAt: next.readAt };
  }

  /**
   * POST (refused = true) ou DELETE (refused = false) sur la décision d'un run A_VALIDER (refus) ou A_REPONDRE
   * (classement sans réponse, #29) : écrit `decision` dans
   * marks.json du parent en gardant ses autres champs. Idempotent : un refus déjà posé (ou déjà absent) n'écrit rien.
   * Les préconditions (décidable, pas déjà autorisé) sont jugées par l'appelant, dans le même tour de boucle.
   */
  decide(id: string, refused: boolean): DecideResult {
    let current: RunMarks | null;
    try {
      current = loadMarks(id);
    } catch (error) {
      this.setError(`marks:${id}`, `marks.json illisible : ${messageOf(error)}`);
      return { ok: false, error: `marks.json illisible : ${messageOf(error)}` };
    }
    const existing = isRecord(current?.decision) && current.decision.outcome === 'refused' && isIso(current.decision.at)
      ? { outcome: 'refused' as const, at: current.decision.at }
      : null;
    // Une validation de révision posée n'est jamais écrasée par un refus : l'annuler d'abord (ADR-0031).
    if (refused && isRecord(current?.decision) && current.decision.outcome === 'accepted') {
      return { ok: false, error: 'la révision est validée : annuler la validation d’abord' };
    }
    if (refused ? existing !== null : current?.decision === undefined || current.decision === null) {
      this.index.setMarks(id, current ?? { readAt: null });
      return { ok: true, decision: existing };
    }
    const decision: RefusedDecision | null = refused ? { outcome: 'refused', at: new Date(this.now()).toISOString() } : null;
    const next: RunMarks = { ...(current ?? { readAt: null }), decision };
    try {
      writeMarks(id, next);
    } catch (error) {
      this.setError(`marks:${id}`, `écriture de marks.json impossible : ${messageOf(error)}`);
      return { ok: false, error: `écriture de la décision impossible : ${messageOf(error)}` };
    }
    this.clearError(`marks:${id}`);
    this.index.setMarks(id, next);
    return { ok: true, decision };
  }

  /**
   * « Valider la révision » (ADR-0031) : écrit `decision: { outcome: 'accepted', at }` dans marks.json de la racine d'une
   * chaîne cible en gardant ses autres champs. Idempotent : une validation déjà posée n'écrit rien ; un refus posé est
   * refusé (l'annuler d'abord). Les préconditions de la chaîne sont jugées par l'appelant, dans le même tour de boucle.
   * L'annulation passe par `decide(id, false)`, qui retire toute marque.
   */
  accept(id: string): AcceptResult {
    let current: RunMarks | null;
    try {
      current = loadMarks(id);
    } catch (error) {
      this.setError(`marks:${id}`, `marks.json illisible : ${messageOf(error)}`);
      return { ok: false, error: `marks.json illisible : ${messageOf(error)}` };
    }
    const mark = current?.decision;
    if (isRecord(mark) && mark.outcome === 'accepted' && isIso(mark.at)) {
      this.index.setMarks(id, current ?? { readAt: null });
      return { ok: true, decision: { outcome: 'accepted', at: mark.at } };
    }
    if (isRecord(mark) && mark.outcome === 'refused') return { ok: false, error: 'la révision est classée : annuler le classement d’abord' };
    const decision: AcceptedDecision = { outcome: 'accepted', at: new Date(this.now()).toISOString() };
    const next: RunMarks = { ...(current ?? { readAt: null }), decision };
    try {
      writeMarks(id, next);
    } catch (error) {
      this.setError(`marks:${id}`, `écriture de marks.json impossible : ${messageOf(error)}`);
      return { ok: false, error: `écriture de la validation impossible : ${messageOf(error)}` };
    }
    this.clearError(`marks:${id}`);
    this.index.setMarks(id, next);
    return { ok: true, decision };
  }

  /**
   * Marque `recette` (ADR-0038) : pose `recette: { doneAt }` (`done`) ou `{ classedAt }` (`classed`), ou retire la clé (`null`),
   * en gardant les autres champs. Une issue posée remplace l'autre. Idempotent : même issue déjà posée, ou rien à retirer,
   * n'écrit rien. marks.json illisible : aucune écriture. Les préconditions du run sont jugées par l'appelant.
   */
  recette(id: string, outcome: 'done' | 'classed' | null): RecetteResult {
    let current: RunMarks | null;
    try {
      current = loadMarks(id);
    } catch (error) {
      this.setError(`marks:${id}`, `marks.json illisible : ${messageOf(error)}`);
      return { ok: false, error: `marks.json illisible (${systemCode(error)})` };
    }
    const existing = recetteMarkOf(current?.recette);
    const key = outcome === 'done' ? 'doneAt' : 'classedAt';
    if (outcome === null ? current?.recette === undefined : existing !== null && key in existing) {
      this.index.setMarks(id, current ?? { readAt: null });
      return { ok: true, recette: outcome === null ? null : existing };
    }
    const recette: RecetteMark | null = outcome === null ? null : outcome === 'done'
      ? { doneAt: new Date(this.now()).toISOString() }
      : { classedAt: new Date(this.now()).toISOString() };
    const { recette: _old, ...rest } = current ?? { readAt: null };
    const next: RunMarks = recette === null ? (rest as RunMarks) : { ...(rest as RunMarks), recette };
    try {
      writeMarks(id, next);
    } catch (error) {
      this.setError(`marks:${id}`, `écriture de marks.json impossible : ${messageOf(error)}`);
      return { ok: false, error: `écriture de la marque recette impossible (${systemCode(error)})` };
    }
    this.clearError(`marks:${id}`);
    this.index.setMarks(id, next);
    return { ok: true, recette };
  }

  /**
   * Marque `qualite` (ADR-0039) : remplace la marque du run en gardant les autres champs. Idempotent : marque identique,
   * aucune écriture. marks.json illisible : aucune écriture, erreur `qualite:<id>`.
   */
  recordQuality(id: string, mark: QualityMark): QualityResult {
    let current: RunMarks | null;
    try {
      current = loadMarks(id);
    } catch (error) {
      return this.qualityUnreadable(id, error);
    }
    const existing = current?.qualite;
    if (isRecord(existing) && sameQuality(existing, mark)) {
      this.index.setMarks(id, current ?? { readAt: null });
      this.clearError(`qualite:${id}`);
      return { ok: true, quality: mark };
    }
    const next: RunMarks = { ...(current ?? { readAt: null }), qualite: mark };
    try {
      writeMarksOnce(id, next);
    } catch (error) {
      this.setError(`qualite:${id}`, `écriture de marks.json impossible (${systemCode(error)})`);
      return { ok: false, error: `écriture de la marque qualite impossible (${systemCode(error)})` };
    }
    this.clearError(`qualite:${id}`);
    this.index.setMarks(id, next);
    return { ok: true, quality: mark };
  }

  /** Retire la marque `qualite` seulement si elle vient d'un des gestes défaits (`clearsOnUndo`) ; sinon ne touche à rien. */
  clearQuality(id: string, undone: readonly QualityGesture[]): QualityResult {
    let current: RunMarks | null;
    try {
      current = loadMarks(id);
    } catch (error) {
      return this.qualityUnreadable(id, error);
    }
    const raw = current?.qualite;
    const geste = isRecord(raw) ? raw.geste : undefined;
    const known = isRecord(raw) && typeof geste === 'string' ? ({ ...raw } as unknown as QualityMark) : null;
    if (current === null || raw === undefined || !clearsOnUndo(known, undone)) {
      this.index.setMarks(id, current ?? { readAt: null });
      this.clearError(`qualite:${id}`);
      return { ok: true, quality: known };
    }
    const { qualite: _old, ...rest } = current;
    const next = rest as RunMarks;
    try {
      writeMarksOnce(id, next);
    } catch (error) {
      this.setError(`qualite:${id}`, `écriture de marks.json impossible (${systemCode(error)})`);
      return { ok: false, error: `retrait de la marque qualite impossible (${systemCode(error)})` };
    }
    this.clearError(`qualite:${id}`);
    this.index.setMarks(id, next);
    return { ok: true, quality: null };
  }

  /** Une mesure perdue avant l'écriture (calcul impossible, corps relu invalide) : signalée dans /api/health, effacée à la prochaine marque écrite. */
  reportQualityError(id: string, message: string): void {
    this.setError(`qualite:${id}`, message);
  }

  private qualityUnreadable(id: string, error: unknown): QualityResult {
    this.setError(`qualite:${id}`, `marks.json illisible (${systemCode(error)})`);
    return { ok: false, error: `marks.json illisible (${systemCode(error)})` };
  }

  // --- fichiers d'état ---

  private stateDirectory(): string {
    this.dir ??= stateDir();
    return this.dir;
  }

  private file(name: string): string {
    return path.join(this.stateDirectory(), name);
  }

  private reloadLegacy(): void {
    let content: string;
    try {
      content = readFileSync(this.file(LEGACY_FILE), 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        this.legacy = new Map();
        this.legacyUnwritable = false;
        this.clearError('state:legacy-marks');
        return;
      }
      this.failLegacy(messageOf(error));
      return;
    }
    let raw: unknown;
    try {
      raw = JSON.parse(stripBom(content));
    } catch (error) {
      this.failLegacy(messageOf(error));
      return;
    }
    if (!isRecord(raw)) {
      this.failLegacy('le contenu n’est pas un objet JSON');
      return;
    }
    this.legacy = new Map(Object.entries(raw));
    this.legacyUnwritable = false;
    this.clearError('state:legacy-marks');
  }

  /** Illisible : jamais écrasé tant qu'il ne se relit pas. Une Map déjà chargée est gardée ; vide si jamais lu. */
  private failLegacy(reason: string): void {
    this.legacyUnwritable = true;
    this.setError('state:legacy-marks', `${LEGACY_FILE} illisible, marques héritées en lecture seule : ${reason}`);
  }

  /** Lit server.json ; seul ENOENT le crée. Illisible : aucune lecture implicite, jamais réécrit. */
  private loadServer(): void {
    const file = this.file(SERVER_FILE);
    let content: string;
    try {
      content = readFileSync(file, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        this.createServer(file);
        return;
      }
      this.failServer(messageOf(error));
      return;
    }
    let raw: unknown;
    try {
      raw = JSON.parse(stripBom(content));
    } catch (error) {
      this.failServer(messageOf(error));
      return;
    }
    if (!isRecord(raw) || !isIso(raw.firstStartedAt)) {
      this.failServer('firstStartedAt absent ou non ISO');
      return;
    }
    this.first = raw.firstStartedAt;
    this.serverLoaded = true;
    this.clearError('state:server');
  }

  private failServer(reason: string): void {
    this.first = null;
    this.serverLoaded = false;
    this.setError('state:server', `${SERVER_FILE} illisible, aucune entrée héritée lue implicitement : ${reason}`);
  }

  /** Premier démarrage, ou fichier perdu alors que des marques existent : alors le plus ancien readAt connu. */
  private createServer(file: string): void {
    // Des marques existent mais ne se lisent pas : la date du plus ancien readAt est inconnue, rien n'est écrit.
    if (this.legacyUnwritable || this.index.errors().some((error) => error.id.endsWith('/marks'))) {
      this.first = null;
      this.serverLoaded = false;
      this.setError('state:server', 'marques existantes illisibles : création différée');
      return;
    }
    let marked = this.legacy.size > 0;
    let oldest: number | null = null;
    const consider = (value: unknown) => {
      if (!isIso(value)) return;
      const time = Date.parse(value);
      if (oldest === null || time < oldest) oldest = time;
    };
    for (const mark of this.legacy.values()) if (isRecord(mark)) consider(mark.readAt);
    for (const run of this.index.list()) {
      if (run.marksStat !== null) marked = true;
      consider(run.marks.readAt);
    }
    const firstStartedAt = new Date(oldest ?? this.now()).toISOString();
    try {
      writeJsonAtomic(file, { firstStartedAt });
    } catch (error) {
      this.failServer(`création impossible : ${messageOf(error)}`);
      return;
    }
    this.first = firstStartedAt;
    this.serverLoaded = true;
    this.clearError('state:server');
    if (marked) this.warningList.push(`state/server.json recréé : des marques existaient déjà, firstStartedAt = ${firstStartedAt} (plus ancien readAt connu)`);
  }

  private implicitReadAt(entry: Pick<LegacyEntry, 'startedAt' | 'endedAt'>): string | null {
    if (this.first === null) return null;
    const at = Date.parse(entry.endedAt ?? entry.startedAt);
    return !Number.isNaN(at) && at < Date.parse(this.first) ? this.first : null;
  }

  private setError(id: string, message: string): void {
    this.errorMap.delete(id);
    this.errorMap.set(id, { message, at: new Date(this.now()).toISOString() });
  }

  private clearError(id: string): void {
    this.errorMap.delete(id);
  }
}
