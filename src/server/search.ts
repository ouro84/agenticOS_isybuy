// Recherche plein texte et filtres de l'historique (R31) : index mémoire des corps de CR, chargés en tâche de fond.
// Les corps se lisent de façon asynchrone, un fichier à la fois : un report.md déshydraté par OneDrive se télécharge
// à la lecture sans geler le serveur. La requête reste synchrone : balayage des textes en mémoire par `includes`,
// jamais d'expression régulière construite depuis la saisie.

import { realpathSync, statSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { resolveLegacyReport, stripBom } from '../providers/agentpo-journal.ts';
import type { LegacyEntry } from '../providers/agentpo-journal.ts';
import { TECHNICAL_STATES, VERDICTS, isFinal } from '../runs/status.ts';
import type { RunStatus } from '../runs/status.ts';
import { runPath } from '../runs/store.ts';
import { parseReport } from './index.ts';
import type { IndexError, RunIndex } from './index.ts';
import type { RunSummary } from './view.ts';

/** Plafond d'un corps indexé, appliqué avant normalisation. */
export const MAX_BODY_BYTES = 512 * 1024;
/** Borne du corps indexé, en octets UTF-8. */
const bodyBytes = (text: string) => Buffer.byteLength(text, 'utf8');
export const MAX_QUERY_LENGTH = 200;
export const DEFAULT_LIMIT = 200;
export const MAX_LIMIT = 1000;

const RUN_STATUSES: readonly string[] = [...VERDICTS, ...TECHNICAL_STATES];
const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;
const DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:\d{2})?$/;
const LIMIT = /^\d{1,4}$/;
const MARKS = /\p{M}+/gu;

/** Source du corps d'un CR : report.md d'un run, ou rapport hérité confiné au dossier du journal. */
export type BodySource =
  | { kind: 'run'; id: string; file: string }
  | { kind: 'legacy'; id: string; entry: LegacyEntry; journalDir: string };

export interface SearchCandidate {
  summary: RunSummary;
  /** null : pas de corps à chercher (run EN_COURS, entrée héritée sans rapport). */
  source: BodySource | null;
}

/** Lit le texte brut d'un corps ; injectable pour les tests (lecture tenue en suspens). */
export type BodyReader = (source: BodySource) => Promise<string>;

export interface RunFilters {
  q: string | null;
  action: string | null;
  status: RunStatus[] | null;
  /** Bornes inclusives en ms epoch sur `startedAt ?? createdAt`. */
  from: number | null;
  to: number | null;
  limit: number;
}

export type ParsedRunQuery = { ok: true; filters: RunFilters } | { ok: false; error: string };

export interface IndexedCount {
  reports: number;
  pending: number;
}

/** Minuscules puis décomposition NFD sans marques diacritiques : « Hygiène » et « hygiene » se trouvent l'un l'autre. */
export function normalizeText(text: string): string {
  return text.toLowerCase().normalize('NFD').replace(MARKS, '');
}

// --- paramètres ---

function daysIn(year: number, month: number): number {
  const date = new Date(0);
  date.setUTCFullYear(year, month, 0);
  return date.getUTCDate();
}

function validDay(year: number, month: number, day: number): boolean {
  return month >= 1 && month <= 12 && day >= 1 && day <= daysIn(year, month);
}

/**
 * `AAAA-MM-JJ` en heure locale (début ou fin de journée), ou ISO complet avec heure (local sans fuseau).
 * Regex stricte puis contrôle des composantes : `2026-02-30` et `1` sont refusés. null si invalide.
 */
function parseDateBound(value: string, endOfDay: boolean): number | null {
  const day = DATE_ONLY.exec(value);
  if (day) {
    const [year, month, date] = [Number(day[1]), Number(day[2]), Number(day[3])];
    if (!validDay(year, month, date)) return null;
    const local = new Date(0);
    local.setFullYear(year, month - 1, date);
    if (endOfDay) local.setHours(23, 59, 59, 999);
    else local.setHours(0, 0, 0, 0);
    if (local.getFullYear() !== year || local.getMonth() !== month - 1 || local.getDate() !== date) return null;
    return local.getTime();
  }
  const time = DATE_TIME.exec(value);
  if (!time) return null;
  const [year, month, date, hours, minutes] = [1, 2, 3, 4, 5].map((n) => Number(time[n]));
  const seconds = time[6] === undefined ? 0 : Number(time[6]);
  const millis = time[7] === undefined ? 0 : Number(time[7].padEnd(3, '0'));
  const zone = time[8];
  if (!validDay(year, month, date) || hours > 23 || minutes > 59 || seconds > 59) return null;
  const instant = new Date(0);
  if (zone === undefined) {
    instant.setFullYear(year, month - 1, date);
    instant.setHours(hours, minutes, seconds, millis);
    return instant.getTime();
  }
  instant.setUTCFullYear(year, month - 1, date);
  instant.setUTCHours(hours, minutes, seconds, millis);
  if (zone === 'Z') return instant.getTime();
  const [offsetHours, offsetMinutes] = [Number(zone.slice(1, 3)), Number(zone.slice(4, 6))];
  // Décalage borné à ±14:00 (UTC−12 à UTC+14).
  if (offsetHours > 14 || offsetMinutes > 59 || (offsetHours === 14 && offsetMinutes > 0)) return null;
  const offset = (offsetHours * 60 + offsetMinutes) * 60_000 * (zone[0] === '-' ? -1 : 1);
  return instant.getTime() - offset;
}

/** Valide les paramètres de `GET /api/runs` ; fonction pure. Un paramètre vide vaut absent. */
export function parseRunQuery(url: URL): ParsedRunQuery {
  const params = url.searchParams;
  const single = (name: string): string | null => {
    const value = params.get(name);
    return value === null || value === '' ? null : value;
  };

  const rawQ = params.get('q');
  const q = rawQ === null ? null : rawQ.trim() === '' ? null : rawQ.trim();
  if (q !== null && q.length > MAX_QUERY_LENGTH) return { ok: false, error: `paramètre q trop long : ${MAX_QUERY_LENGTH} caractères au plus` };

  const action = single('action');

  // Paramètre répété (`status=A&status=B`) ou liste (`status=A,B`) : mêmes valeurs.
  const statuses = params.getAll('status').flatMap((value) => value.split(',')).map((value) => value.trim()).filter((value) => value !== '');
  for (const status of statuses) {
    if (!RUN_STATUSES.includes(status)) return { ok: false, error: `paramètre status invalide : « ${status} » n'est pas un statut (${RUN_STATUSES.join(', ')})` };
  }

  const bounds: { from: number | null; to: number | null } = { from: null, to: null };
  for (const name of ['from', 'to'] as const) {
    const value = single(name);
    if (value === null) continue;
    const parsed = parseDateBound(value, name === 'to');
    if (parsed === null) return { ok: false, error: `paramètre ${name} invalide : AAAA-MM-JJ ou date ISO avec heure attendue` };
    bounds[name] = parsed;
  }
  if (bounds.from !== null && bounds.to !== null && bounds.from > bounds.to) return { ok: false, error: 'paramètres from et to invalides : from est postérieur à to' };

  let limit = DEFAULT_LIMIT;
  const rawLimit = single('limit');
  if (rawLimit !== null) {
    const value = LIMIT.test(rawLimit) ? Number(rawLimit) : Number.NaN;
    if (!(value >= 1 && value <= MAX_LIMIT)) return { ok: false, error: `paramètre limit invalide : entier de 1 à ${MAX_LIMIT} attendu` };
    limit = value;
  }

  return {
    ok: true,
    filters: { q, action, status: statuses.length > 0 ? [...new Set(statuses)] as RunStatus[] : null, from: bounds.from, to: bounds.to, limit },
  };
}

// --- lecture des corps ---

/** Lecteur par défaut : asynchrone (pool de libuv), borné à 512 Ko, rapports hérités confinés au dossier du journal. */
export const readBody: BodyReader = async (source) => {
  let file: string;
  if (source.kind === 'run') {
    file = source.file;
  } else {
    // Relu au moment de la lecture : un lien posé depuis la mise en file ne fait pas sortir du dossier.
    const resolved = resolveLegacyReport(source.entry, source.journalDir);
    if ('error' in resolved) throw new Error(`rapport hérité ${resolved.error}`);
    file = resolved.file;
  }
  const handle = await open(file, 'r');
  try {
    const { size } = await handle.stat();
    const buffer = Buffer.alloc(Math.min(size, MAX_BODY_BYTES));
    let filled = 0;
    while (filled < buffer.length) {
      const { bytesRead } = await handle.read(buffer, filled, buffer.length - filled, filled);
      if (bytesRead === 0) break;
      filled += bytesRead;
    }
    return buffer.toString('utf8', 0, filled);
  } finally {
    await handle.close();
  }
};

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Version courante d'une source (lecture synchrone du stat seulement) ; `failure` quand aucune lecture n'a de sens. */
function versionOf(source: BodySource, realDirs?: Map<string, string | null>): { version: string; failure: string | null } {
  if (source.kind === 'run') {
    try {
      const stats = statSync(source.file);
      return { version: `${stats.mtimeMs}:${stats.size}`, failure: null };
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code ?? 'ERREUR';
      return { version: `error:${code}`, failure: code === 'ENOENT' ? 'report.md absent' : `report.md illisible : ${messageOf(error)}` };
    }
  }
  let realDir: string | undefined;
  if (realDirs) {
    if (!realDirs.has(source.journalDir)) {
      try {
        realDirs.set(source.journalDir, realpathSync(source.journalDir));
      } catch {
        realDirs.set(source.journalDir, null);
      }
    }
    realDir = realDirs.get(source.journalDir) ?? undefined;
  }
  const resolved = resolveLegacyReport(source.entry, source.journalDir, realDir);
  if ('error' in resolved) return { version: `error:${resolved.error}`, failure: `rapport hérité ${resolved.error}` };
  return { version: `${resolved.file}:${resolved.mtimeMs}:${resolved.size}`, failure: null };
}

interface Body {
  version: string;
  /** Corps normalisé ; null si la lecture a échoué (compte comme traitée). */
  haystack: string | null;
}

interface Wanted {
  version: string;
  source: BodySource;
}

export type SearchEvents = Pick<RunIndex, 'on' | 'off' | 'get'>;

export interface SearchIndexOptions {
  reader?: BodyReader;
}

export class SearchIndex {
  private readonly reader: BodyReader;
  /** Version attendue de chaque corps, d'après la dernière réconciliation ou le dernier événement. */
  private readonly wanted = new Map<string, Wanted>();
  private readonly bodies = new Map<string, Body>();
  private readonly errorMap = new Map<string, { message: string; at: string }>();
  private readonly queue: string[] = [];
  private readonly queued = new Set<string>();
  private provider: (() => SearchCandidate[]) | null = null;
  private events: SearchEvents | null = null;
  private running = false;
  private stopped = false;

  constructor(options: SearchIndexOptions = {}) {
    this.reader = options.reader ?? readBody;
  }

  /** Liste fusionnée courante (source de vérité), fournie par l'API. */
  setProvider(provider: () => SearchCandidate[]): void {
    this.provider = provider;
  }

  /** Les événements de l'index ne servent qu'à charger plus tôt ; la réconciliation à chaque requête fait foi. */
  start(events?: SearchEvents): void {
    this.stopped = false;
    if (events && this.events === null) {
      this.events = events;
      events.on('created', this.onChanged);
      events.on('updated', this.onChanged);
      events.on('removed', this.onRemoved);
      events.on('rescan', this.onRescan);
    }
    this.sync();
  }

  stop(): void {
    this.stopped = true;
    if (this.events) {
      this.events.off('created', this.onChanged);
      this.events.off('updated', this.onChanged);
      this.events.off('removed', this.onRemoved);
      this.events.off('rescan', this.onRescan);
      this.events = null;
    }
    this.queue.length = 0;
    this.queued.clear();
  }

  /** Erreurs de lecture courantes, `search:<id>`. */
  errors(): IndexError[] {
    return [...this.errorMap.entries()].map(([id, error]) => ({ id: `search:${id}`, ...error }));
  }

  /**
   * Aligne l'index sur la liste courante : met en file tout corps absent ou périmé, purge ce qui a disparu.
   * Rend les versions courantes et le compte des corps chargés et en attente.
   */
  reconcile(candidates: SearchCandidate[]): { versions: Map<string, string>; indexed: IndexedCount } {
    const versions = new Map<string, string>();
    const present = new Set<string>();
    let reports = 0;
    let pending = 0;
    const realDirs = new Map<string, string | null>();
    for (const { summary, source } of candidates) {
      present.add(summary.id);
      if (source === null || !isFinal(summary.status)) continue;
      const { version, failure } = versionOf(source, realDirs);
      versions.set(summary.id, version);
      this.wanted.set(summary.id, { version, source });
      const body = this.bodies.get(summary.id);
      if (body?.version === version) {
        if (body.haystack !== null) reports += 1;
        continue;
      }
      if (failure !== null) {
        this.fail(summary.id, version, failure);
        continue;
      }
      pending += 1;
      this.enqueue(summary.id);
    }
    for (const id of [...this.wanted.keys()]) if (!present.has(id)) this.wanted.delete(id);
    for (const id of [...this.bodies.keys()]) if (!present.has(id)) this.bodies.delete(id);
    for (const id of [...this.errorMap.keys()]) if (!present.has(id)) this.errorMap.delete(id);
    return { versions, indexed: { reports, pending } };
  }

  /** Filtres puis recherche, dans l'ordre des candidats ; toutes les correspondances (limit appliqué par l'appelant). */
  query(filters: Omit<RunFilters, 'limit'>, candidates: SearchCandidate[]): { matches: RunSummary[]; indexed: IndexedCount } {
    const { versions, indexed } = this.reconcile(candidates);
    const statuses = filters.status ? new Set<string>(filters.status) : null;
    const needle = filters.q !== null ? normalizeText(filters.q) : null;
    const matches: RunSummary[] = [];
    for (const { summary } of candidates) {
      if (filters.action !== null && summary.actionId !== filters.action) continue;
      if (statuses !== null && !statuses.has(summary.status)) continue;
      if (filters.from !== null || filters.to !== null) {
        const at = Date.parse(summary.startedAt ?? summary.createdAt);
        if (Number.isNaN(at)) continue;
        if (filters.from !== null && at < filters.from) continue;
        if (filters.to !== null && at > filters.to) continue;
      }
      if (needle !== null && !this.matches(summary, needle, versions.get(summary.id))) continue;
      matches.push(summary);
    }
    return { matches, indexed };
  }

  /**
   * Label, actionId, cause et valeur du paramètre principal (ADR-0034 : un run en cours se retrouve par son ticket)
   * normalisés au moment de la requête ; corps seulement s'il est à la version courante.
   */
  private matches(summary: RunSummary, needle: string, version: string | undefined): boolean {
    if (normalizeText(summary.label).includes(needle)) return true;
    if (normalizeText(summary.actionId).includes(needle)) return true;
    if (summary.cause !== null && normalizeText(summary.cause).includes(needle)) return true;
    const param = summary.paramPreview?.value;
    if (typeof param === 'string' && normalizeText(param).includes(needle)) return true;
    const body = this.bodies.get(summary.id);
    return body !== undefined && body.haystack !== null && version !== undefined && body.version === version && body.haystack.includes(needle);
  }

  // --- chargement de fond ---

  private sync(): void {
    if (this.provider === null || this.stopped) return;
    try {
      this.reconcile(this.provider());
    } catch (error) {
      this.errorMap.set('sync', { message: messageOf(error), at: new Date().toISOString() });
    }
  }

  private readonly onChanged = (id: string): void => {
    const entry = this.events?.get(id);
    if (!entry || !isFinal(entry.meta.status)) return;
    const source: BodySource = { kind: 'run', id, file: runPath(entry.folder, 'report.md') };
    const { version, failure } = versionOf(source);
    this.wanted.set(id, { version, source });
    if (this.bodies.get(id)?.version === version) return;
    if (failure !== null) this.fail(id, version, failure);
    else this.enqueue(id);
  };

  private readonly onRemoved = (id: string): void => {
    this.wanted.delete(id);
    this.bodies.delete(id);
    this.errorMap.delete(id);
  };

  /** Rescan de 60 s : les lectures en échec sont retentées. */
  private readonly onRescan = (): void => {
    for (const [id, body] of [...this.bodies]) if (body.haystack === null) this.bodies.delete(id);
    this.sync();
  };

  private fail(id: string, version: string, message: string): void {
    this.bodies.set(id, { version, haystack: null });
    this.errorMap.delete(id);
    this.errorMap.set(id, { message, at: new Date().toISOString() });
  }

  private enqueue(id: string): void {
    if (this.stopped) return;
    if (!this.queued.has(id)) {
      this.queued.add(id);
      this.queue.push(id);
    }
    if (!this.running) {
      this.running = true;
      setImmediate(() => void this.drain());
    }
  }

  /** Un seul fichier en vol ; `setImmediate` entre deux lectures pour laisser passer les requêtes. */
  private async drain(): Promise<void> {
    try {
      while (!this.stopped) {
        const id = this.queue.shift();
        if (id === undefined) break;
        this.queued.delete(id);
        const want = this.wanted.get(id);
        if (!want || this.bodies.get(id)?.version === want.version) continue;
        const { version, source } = want;
        let text: string | null = null;
        let failure: string | null = null;
        try {
          text = await this.reader(source);
        } catch (error) {
          failure = `lecture du CR impossible : ${messageOf(error)}`;
        }
        // Jeton de version : un run retiré pendant la lecture n'est jamais réinséré, une version changée est relue.
        const current = this.wanted.get(id);
        if (!this.stopped && current !== undefined) {
          if (current.version !== version) {
            this.enqueue(id);
          } else if (text !== null) {
            const raw = source.kind === 'run' ? parseReport(text).body : stripBom(text);
            // Borne en octets : un corps multi-octets ne dépasse jamais MAX_BODY_BYTES une fois encodé.
            const bounded = bodyBytes(raw) > MAX_BODY_BYTES ? Buffer.from(raw, 'utf8').subarray(0, MAX_BODY_BYTES).toString('utf8') : raw;
            this.bodies.set(id, { version, haystack: normalizeText(bounded) });
            this.errorMap.delete(id);
          } else {
            this.fail(id, version, failure ?? 'lecture du CR impossible');
          }
        }
        await new Promise((resolve) => setImmediate(resolve));
      }
    } finally {
      this.running = false;
      if (!this.stopped && this.queue.length > 0) {
        this.running = true;
        setImmediate(() => void this.drain());
      }
    }
  }
}
