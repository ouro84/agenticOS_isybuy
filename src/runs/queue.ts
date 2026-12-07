// File d'attente et limite de runs simultanés, anti-doublon (ADR-0011).
// Fonctions pures pour le décompte, l'ordre et la clé de doublon ; une seule fonction d'E/S, le balayage de runs/.
// Le worker (prise de place), le CLI (doublon, ligne « En file ») et le serveur (affichage) n'en ont pas d'autre définition.

import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { cloudKey } from '../cloud/run-cloud.ts';
import { PREPARE_MAX_TIMEOUT_MS, questionsParamOf } from '../registry/schema.ts';
import type { Action } from '../registry/schema.ts';
import type { ParamValues } from './params.ts';
import { isFinal } from './status.ts';
// Import circulaire avec store.ts (qui lit LIVENESS_MARGIN_MS et queueMaxWaitMs) : aucun des deux modules n'utilise
// l'autre à l'évaluation, seulement à l'appel.
import { isForeignHost, normalizeMeta, runsDir } from './store.ts';
import type { RunMeta } from './store.ts';
import { stripBom } from '../util/guards.ts';

/** Marge ajoutée au délai d'un run (actif : timeoutMs ; en file : attente maximale) avant de le juger sans nouvelles. */
export const LIVENESS_MARGIN_MS = 120_000;

/** Fenêtre de balayage : seuls les runs dont l'id (horodaté en heure locale) a moins de 48 h sont lus. */
export const SCAN_WINDOW_MS = 48 * 3_600_000;

/** Lecture d'un meta.json momentanément tenu (OneDrive, antivirus) : 3 nouvelles tentatives espacées de 50 ms. */
export const SCAN_BUSY_RETRIES = 3;
export const SCAN_BUSY_RETRY_MS = 50;

export const DEFAULT_MAX_RUNS = 3;
export const DEFAULT_QUEUE_POLL_MS = 1_000;
export const DEFAULT_STOP_POLL_MS = 500;
export const DEFAULT_QUEUE_MAX_WAIT_MS = 2 * 3_600_000;

/** Entier ≥ 1 lu dans l'environnement à chaque appel ; toute autre valeur (vide, 0, négatif, texte) donne le défaut. */
export function readPositiveInt(name: string, fallback: number, env: NodeJS.ProcessEnv = process.env): number {
  const raw = env[name]?.trim();
  if (raw === undefined || !/^\d+$/.test(raw)) return fallback;
  const value = Number(raw);
  return Number.isSafeInteger(value) && value >= 1 ? value : fallback;
}

export const maxRuns = (env: NodeJS.ProcessEnv = process.env) => readPositiveInt('AGENTICOS_MAX_RUNS', DEFAULT_MAX_RUNS, env);
export const queuePollMs = (env: NodeJS.ProcessEnv = process.env) => readPositiveInt('AGENTICOS_QUEUE_POLL_MS', DEFAULT_QUEUE_POLL_MS, env);
export const stopPollMs = (env: NodeJS.ProcessEnv = process.env) => readPositiveInt('AGENTICOS_STOP_POLL_MS', DEFAULT_STOP_POLL_MS, env);
export const queueMaxWaitMs = (env: NodeJS.ProcessEnv = process.env) =>
  readPositiveInt('AGENTICOS_QUEUE_MAX_WAIT_MS', DEFAULT_QUEUE_MAX_WAIT_MS, env);

/** Ce que les fonctions de décompte ne lisent jamais elles-mêmes : l'heure, la vivacité d'un pid, la machine. */
export interface QueueContext {
  now: number;
  isAlive: (pid: number) => boolean;
  host: string;
  /** Attente maximale en file ; défaut : AGENTICOS_QUEUE_MAX_WAIT_MS. */
  queueMaxWaitMs?: number;
}

/** Champs lus par le décompte : un meta complet (normalizeMeta) les a tous. */
export type QueueMeta = Pick<RunMeta, 'id' | 'status' | 'createdAt' | 'startedAt' | 'pid'> & {
  host?: string | null;
  action?: (Pick<Action, 'timeoutMs'> & { prepare?: unknown }) | null;
};

/**
 * Délai total d'un run démarré, lu dans son instantané : `timeoutMs`, plus le délai de l'étape de préparation s'il y en
 * a une (ADR-0019 : `startedAt` est posé avant la préparation). Le délai de préparation relu est borné aux limites du
 * schéma (1 h) ; illisible, il compte pour le maximum. null si `timeoutMs` est illisible (pas de borne).
 */
export function runBudgetMs(action: QueueMeta['action']): number | null {
  const timeoutMs = action?.timeoutMs;
  if (typeof timeoutMs !== 'number' || !Number.isFinite(timeoutMs) || timeoutMs <= 0) return null;
  const prepare = action?.prepare;
  if (prepare === undefined || prepare === null) return timeoutMs;
  const raw = (prepare as { timeoutMs?: unknown }).timeoutMs;
  const prepareMs = typeof raw === 'number' && Number.isFinite(raw) && raw > 0 ? Math.min(raw, PREPARE_MAX_TIMEOUT_MS) : PREPARE_MAX_TIMEOUT_MS;
  return timeoutMs + prepareMs;
}

/** Un run sans `host` (antérieur à ADR-0011) est local ; la comparaison ignore la casse. */
export function isLocal(meta: Pick<QueueMeta, 'host'>, host: string): boolean {
  return !isForeignHost(meta, host);
}

const hasPid = (meta: QueueMeta): meta is QueueMeta & { pid: number } => typeof meta.pid === 'number';

/**
 * Run qui occupe une place : local, EN_COURS, runner démarré (`startedAt`), worker vivant, et, si son timeout est
 * lisible (fini, > 0), démarré depuis moins que ce timeout plus 2 min. Sans timeout lisible, pas de borne.
 */
export function isActive(meta: QueueMeta, ctx: QueueContext): boolean {
  if (meta.status !== 'EN_COURS' || !isLocal(meta, ctx.host) || !meta.startedAt || !hasPid(meta)) return false;
  if (!ctx.isAlive(meta.pid)) return false;
  const budget = runBudgetMs(meta.action);
  if (budget !== null) {
    const started = Date.parse(meta.startedAt);
    if (!Number.isNaN(started) && ctx.now > started + budget + LIVENESS_MARGIN_MS) return false;
  }
  return true;
}

/**
 * Run qui attend une place : local, EN_COURS, worker vivant (pid écrit), runner pas encore démarré, et créé depuis
 * moins que l'attente maximale plus 2 min (au-delà, une tête de file fantôme ne bloque plus personne).
 */
export function isQueued(meta: QueueMeta, ctx: QueueContext): boolean {
  if (meta.status !== 'EN_COURS' || !isLocal(meta, ctx.host) || meta.startedAt || !hasPid(meta)) return false;
  if (!ctx.isAlive(meta.pid)) return false;
  const created = Date.parse(meta.createdAt);
  const maxWait = ctx.queueMaxWaitMs ?? queueMaxWaitMs();
  return Number.isNaN(created) || ctx.now <= created + maxWait + LIVENESS_MARGIN_MS;
}

/** Étiquette « En file » seulement : EN_COURS, pid présent, runner pas démarré. Ne sert jamais au décompte. */
export function looksQueued(meta: Pick<QueueMeta, 'status' | 'pid' | 'startedAt'>): boolean {
  return meta.status === 'EN_COURS' && typeof meta.pid === 'number' && !meta.startedAt;
}

/** Ordre de la file : `createdAt` puis l'id. Rend une copie triée. */
export function queueOrder<T extends Pick<QueueMeta, 'id' | 'createdAt'>>(metas: readonly T[]): T[] {
  const time = (meta: T) => {
    const parsed = Date.parse(meta.createdAt);
    return Number.isNaN(parsed) ? Number.POSITIVE_INFINITY : parsed;
  };
  return [...metas].sort((a, b) => time(a) - time(b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** Rang de `self` dans la file (0 = tête), `self` toujours compté comme en file. */
function queueRank(self: QueueMeta, metas: readonly QueueMeta[], ctx: QueueContext): number {
  const queued = metas.filter((meta) => meta.id !== self.id && isQueued(meta, ctx));
  return queueOrder([...queued, self]).findIndex((meta) => meta.id === self.id);
}

/** Nombre de places occupées, hors `self`. */
export function activeCount(metas: readonly QueueMeta[], ctx: QueueContext, exceptId?: string): number {
  return metas.filter((meta) => meta.id !== exceptId && isActive(meta, ctx)).length;
}

/**
 * `self` peut démarrer si son rang dans la file est sous le nombre de places libres : quand plusieurs places se
 * libèrent ensemble, autant de runs en file démarrent au même tour.
 */
export function canStart(self: QueueMeta, metas: readonly QueueMeta[], ctx: QueueContext & { max?: number }): boolean {
  const max = ctx.max ?? maxRuns();
  return queueRank(self, metas, ctx) < max - activeCount(metas, ctx, self.id);
}

/** Position affichée (1 = tête de file) d'un run en file, ou null s'il n'est pas en file. */
export function queuePosition(self: QueueMeta, metas: readonly QueueMeta[], ctx: QueueContext): number | null {
  if (!isQueued(self, ctx)) return null;
  return queueRank(self, metas, ctx) + 1;
}

/** Options de la clé de doublon (une suite a sa propre clé : `linkDuplicateKey`). */
export interface DuplicateKeyOptions {
  platform?: NodeJS.Platform;
  /**
   * Dossier de l'appelant (`invocation.cwd`) : un chemin encore relatif (défaut d'un paramètre `path`, que
   * resolveParams laisse tel quel) y est résolu comme le CLI résout un chemin donné. Sans lui, laissé tel quel.
   */
  cwd?: string;
}

/** Valeur d'un paramètre `path` dans la clé : "" reste "", un relatif est résolu depuis `cwd`, casse ignorée sous win32. */
function pathKeyValue(value: string, options: DuplicateKeyOptions, platform: NodeJS.Platform): string {
  if (value.trim() === '') return '';
  const resolved = options.cwd && !path.isAbsolute(value) ? path.resolve(options.cwd, value) : value;
  return platform === 'win32' ? resolved.toLowerCase() : resolved;
}

/**
 * Clé de doublon : action et paramètres résolus, paires triées par nom. Un paramètre déclaré absent vaut "" (la
 * substitution rend identiques un facultatif omis et le même donné vide). Les valeurs des paramètres de type `path`
 * (d'après la déclaration de l'instantané) sont normalisées : relatif résolu depuis `cwd`, sans casse sous win32 ;
 * un `text` reste sensible à la casse.
 */
export function duplicateKey(
  snapshot: Pick<Action, 'id' | 'params'>,
  resolvedParams: ParamValues,
  options: DuplicateKeyOptions = {},
): string {
  const platform = options.platform ?? process.platform;
  const declared = new Map((snapshot.params ?? []).map((param) => [param.name, param]));
  const names = new Set([...declared.keys(), ...Object.keys(resolvedParams)]);
  const pairs = [...names].sort().map((name) => {
    let value = Object.hasOwn(resolvedParams, name) ? resolvedParams[name] : '';
    if (declared.get(name)?.type === 'path') value = pathKeyValue(value, options, platform);
    return [name, value];
  });
  return JSON.stringify([snapshot.id, pairs]);
}

/** Champs d'un run qui déterminent sa clé de doublon. */
export type DuplicateKeySource = Pick<RunMeta, 'actionId' | 'params' | 'parentRunId'> & {
  questionsFrom?: RunMeta['questionsFrom'];
  cloud?: RunMeta['cloud'];
  action?: Pick<Action, 'params'> | null;
  invocation?: Pick<RunMeta['invocation'], 'cwd'> | null;
};

/**
 * Clé de doublon d'un run, déduite de son meta : `continue:<parentRunId>` pour une suite (ADR-0012), sinon la clé
 * d'un run simple, relance comprise. Seule définition, appliquée au candidat (admit) comme aux runs existants.
 */
export function linkDuplicateKey(meta: DuplicateKeySource, options: Pick<DuplicateKeyOptions, 'platform'> = {}): string {
  if (meta.parentRunId) return `continue:${meta.parentRunId}`;
  // Run rapatrié du cloud (ADR-0056) : un dépôt ou un passage, jamais les paramètres (un import n'en a pas, et un run local
  // de la même action ne le bloque pas).
  if (meta.cloud) return `cloud:${cloudKey(meta.cloud)}`;
  // Cible d'un envoi de questions (ADR-0031) : le texte composé change à chaque envoi, la clé par paramètres ne servirait à
  // rien. Seule une action à paramètre `questions` est une cible : le champ posé à la main sur un run ordinaire n'y change rien.
  if (meta.questionsFrom && Array.isArray(meta.action?.params) && questionsParamOf(meta.action as Action) !== null) {
    return `questions:${meta.questionsFrom.runId}`;
  }
  return duplicateKey({ id: meta.actionId, params: meta.action?.params ?? [] }, meta.params, {
    platform: options.platform, cwd: meta.invocation?.cwd || undefined,
  });
}

/**
 * Premier run local non final de même clé, ou null. Un run d'une autre machine ou final ne fait jamais doublon. La clé
 * de chaque run est recalculée depuis son meta (`linkDuplicateKey`, avec son propre dossier d'appel).
 */
export function findDuplicate<T extends RunMeta>(
  metas: readonly T[],
  key: string,
  ctx: Pick<QueueContext, 'host'> & Pick<DuplicateKeyOptions, 'platform'>,
): T | null {
  for (const meta of queueOrder(metas)) {
    if (isFinal(meta.status) || !isLocal(meta, ctx.host)) continue;
    if (linkDuplicateKey(meta, { platform: ctx.platform }) === key) return meta;
  }
  return null;
}

/** Date locale codée en tête d'un id de run (AAAAMMJJ-HHmmss-…), ou null. */
export function runIdTime(id: string): number | null {
  const match = /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})-/.exec(id);
  if (!match) return null;
  const [year, month, day, hours, minutes, seconds] = match.slice(1).map(Number);
  const time = new Date(year, month - 1, day, hours, minutes, seconds).getTime();
  return Number.isNaN(time) ? null : time;
}

export interface ScanResult {
  metas: RunMeta[];
  /** corrupt : JSON invalide ou meta incomplet (ignoré) ; busy : lecture refusée après les tentatives (non compté). */
  unreadable: { corrupt: number; busy: number };
  /** Détail des lectures refusées (busy) : id du run et code d'erreur. */
  busyRuns: { id: string; code: string }[];
}

/** Tours consécutifs illisibles au-delà desquels un run est compté comme place occupée (prudent) plutôt qu'attendu. */
export const UNREADABLE_TURNS_AS_OCCUPIED = 10;

/**
 * Suit, d'un tour d'attente à l'autre, les runs dont meta.json reste illisible. `streaks` (propre au worker) compte
 * les tours consécutifs par id ; un id lisible à ce tour en sort. Rend les ids encore en sursis (le worker ne prend
 * pas de place à ce tour) et ceux illisibles depuis 10 tours, comptés comme places occupées : un meta.json illisible
 * en permanence (EACCES durable, dossier à sa place) ne fige plus la file 2 h.
 */
export function judgeUnreadable(
  streaks: Map<string, number>,
  busyIds: readonly string[],
): { pending: string[]; occupied: string[] } {
  const current = new Set(busyIds);
  for (const id of [...streaks.keys()]) if (!current.has(id)) streaks.delete(id);
  const pending: string[] = [];
  const occupied: string[] = [];
  for (const id of current) {
    const turns = (streaks.get(id) ?? 0) + 1;
    streaks.set(id, turns);
    (turns >= UNREADABLE_TURNS_AS_OCCUPIED ? occupied : pending).push(id);
  }
  return { pending, occupied };
}

const BUSY_CODES = new Set(['EBUSY', 'EPERM', 'EACCES']);

function sleepSync(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/**
 * Lit les meta.json des runs dont l'id a moins de 48 h. Synchrone : appelé dans la section critique du verrou.
 * Un meta momentanément illisible n'est jamais compté comme absent : il remonte dans `unreadable.busy`, et le worker
 * ne prend aucune place tant qu'il y en a un.
 */
export function scanRecentRuns(
  now: number = Date.now(),
  options: { read?: (file: string) => string; dir?: string } = {},
): ScanResult {
  const dir = options.dir ?? runsDir();
  const read = options.read ?? ((file: string) => readFileSync(file, 'utf8'));
  const result: ScanResult = { metas: [], unreadable: { corrupt: 0, busy: 0 }, busyRuns: [] };
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return result;
    throw error;
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const time = runIdTime(entry.name);
    if (time === null || now - time > SCAN_WINDOW_MS) continue;
    const file = path.join(dir, entry.name, 'meta.json');
    let content: string | null = null;
    for (let attempt = 0; ; attempt++) {
      try {
        content = read(file);
        break;
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code ?? '';
        if (code === 'ENOENT' || code === 'ENOTDIR') break;
        if (BUSY_CODES.has(code) && attempt < SCAN_BUSY_RETRIES) {
          sleepSync(SCAN_BUSY_RETRY_MS);
          continue;
        }
        // Toujours tenu après les tentatives, ou erreur inattendue (EISDIR…) : jamais compté comme un « run absent ».
        result.unreadable.busy++;
        result.busyRuns.push({ id: entry.name, code: code || (error as Error).message });
        break;
      }
    }
    if (content === null) continue;
    let meta: RunMeta | null = null;
    try {
      meta = normalizeMeta(JSON.parse(stripBom(content)));
    } catch {
      meta = null;
    }
    if (meta) result.metas.push(meta);
    else result.unreadable.corrupt++;
  }
  return result;
}
