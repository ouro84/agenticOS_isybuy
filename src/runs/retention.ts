// Rétention des runs (ADR-0028) : transcript et dossier préparé compressés après `retentionCompressAfterDays` jours,
// supprimés après `retentionDeleteAfterDays` ; report.md, meta.json et marks.json gardés à vie.
//
// Trois temps : inventaire (lecture seule du disque), plan (fonction pure, horloge injectée), exécution. Le plan ne
// touche jamais un run EN_COURS, un run au meta.json illisible, un run d'une autre machine, un run daté dans le futur,
// un run dont le dossier préparé est un lien, ni le parent ou la racine d'une suite non finale (son dossier préparé
// est lu par cette suite).
//
// Écriture sûre d'un fichier compressé : temporaire, vérification par décompression, renommage, puis seulement la
// suppression de l'original ; jamais d'écrasement d'un `.gz` existant. Une erreur à n'importe quelle étape laisse
// l'original intact ; un original verrouillé après le renommage laisse les deux fichiers, et les lecteurs prennent
// l'original. Pour `prepare/`, la lecture, le gzip et le temporaire se font hors du verrou de la file (ADR-0011) ;
// sous le verrou, seulement la revérification, le renommage, la suppression et `retention.json`, avec une pause hors du
// verrou entre deux fichiers : un `agenticos run` qui attend le verrou l'obtient pendant une passe, même lente.
// `retention.json` n'est lu-modifié-écrit que sous ce verrou ; deux passes ne tournent jamais ensemble (verrou `prune`).

import {
  closeSync, lstatSync, openSync, readdirSync, readFileSync, realpathSync, renameSync, rmdirSync, unlinkSync, writeSync,
} from 'node:fs';
import type { Stats } from 'node:fs';
import path from 'node:path';
import { setTimeout as sleepAsync } from 'node:timers/promises';
import { gunzipSync, gzipSync } from 'node:zlib';
import type { Action } from '../registry/schema.ts';
import { PREPARE_DIR_NAME } from '../runners/prepare.ts';
import { acquireQueueLock, LOCK_WAIT_MS, LockTimeoutError, withQueueLock } from './lock.ts';
import { runIdTime, scanRecentRuns } from './queue.ts';
import { isFinal } from './status.ts';
import { isForeignHost, isRunIdShape, normalizeMeta, runPath, runsDir, writeJsonAtomic } from './store.ts';
import type { RunMeta } from './store.ts';
import { isSafeRelPath, isTooLarge, readRetention, RETENTION_FILE, TRANSCRIPT_FILE, TRANSCRIPT_GZ_FILE } from './transcript.ts';
import type { RetentionRecord } from './transcript.ts';

export const DAY_MS = 86_400_000;
export const GZ_SUFFIX = '.gz';
/** Dossier préparé en cours de suppression : renommé d'abord, pour disparaître d'un coup aux yeux des lecteurs. */
export const PREPARE_PURGE_DIR = '.prepare.purge';
/** Profondeur maximale parcourue dans `prepare/`. */
const MAX_PREPARE_DEPTH = 4;
/** Tentatives sur EBUSY, EPERM, EACCES (OneDrive, antivirus) : 8 × 250 ms, sous les 20 s d'attente du verrou. */
export const RETRY_ATTEMPTS = 8;
export const RETRY_DELAY_MS = 250;
const TRANSIENT = new Set(['EBUSY', 'EPERM', 'EACCES']);
/** Pause hors du verrou de la file entre deux sections critiques d'une passe : un CLI qui attend le verrou passe. */
export const LOCK_PAUSE_MS = 100;
/** Au-delà de ce nombre de runs à purger en une passe, aucune suppression (horloge ou seuils suspects). */
export const MAX_DELETES_PER_PASS = 200;
/** Temporaire de la rétention laissé par un process tué : supprimé à partir de cet âge. */
export const STALE_TEMP_MS = DAY_MS;
/** Une date de fin ou de création au-delà de `now` + cette marge écarte le run (horloge). */
const CLOCK_TOLERANCE_MS = 5 * 60_000;
/** Plafond d'un fichier préparé décompressé pour une suite (garde-fou contre une bombe de décompression). */
export const RESTORE_MAX_BYTES = 64 * 1024 * 1024;

/** Temporaire de compression (`<nom>.gz.<pid>.tmp`) et de restauration (`<nom>.<pid>.gunzip.tmp`) : motifs stricts. */
const COMPRESS_TEMP = /^.+\.gz\.\d{1,10}\.tmp$/;
const RESTORE_TEMP = /^.+\.\d{1,10}\.gunzip\.tmp$/;
export const isRetentionTemp = (name: string) => COMPRESS_TEMP.test(name) || RESTORE_TEMP.test(name);

export const PRUNE_BUSY = 'une autre passe de rétention tourne déjà sur ce dossier de runs : aucune action';

export interface RetentionPolicy {
  compressAfterDays: number;
  deleteAfterDays: number;
}

export interface PrepareFileInfo {
  /** Chemin relatif dans `prepare/`, séparateur `/`. */
  rel: string;
  size: number;
}

export interface TempFileInfo {
  /** Chemin relatif dans le dossier du run, séparateur `/` (`transcript.jsonl.gz.123.tmp`, `prepare/a.json.gz.123.tmp`). */
  file: string;
  size: number;
  mtimeMs: number;
}

/** Ce que l'inventaire voit d'un run, sans rien écrire. */
export interface RunInventory {
  id: string;
  /** null : meta.json absent ou illisible. */
  meta: RunMeta | null;
  /** Taille de transcript.jsonl et de transcript.jsonl.gz ; null si absent. */
  transcript: { plain: number | null; gz: number | null };
  /** Fichiers ordinaires de `prepare/` (liens ignorés) ; null sans dossier préparé. */
  prepare: PrepareFileInfo[] | null;
  /** Reste d'une suppression interrompue du dossier préparé. */
  purgeLeftover: boolean;
  retention: RetentionRecord | null;
  /** `prepare/` ou `.prepare.purge` est un lien symbolique ou une jonction : le run n'est pas touché. */
  linked?: boolean;
  /** Temporaires de la rétention présents (process tué). */
  temps?: TempFileInfo[];
}

export type RetentionAction =
  /** `file` : `transcript.jsonl` ou `prepare/<rel>`. */
  | { kind: 'compress'; runId: string; file: string; bytes: number }
  | { kind: 'delete-transcript'; runId: string; files: string[]; bytes: number }
  | { kind: 'delete-prepare'; runId: string; bytes: number }
  /** `file` : temporaire abandonné, relatif au dossier du run. */
  | { kind: 'remove-temp'; runId: string; file: string; bytes: number };

export type SkipReason = 'en-cours' | 'meta-illisible' | 'autre-machine' | 'suite-en-cours' | 'horloge' | 'lien';

export interface RetentionPlan {
  now: string;
  policy: RetentionPolicy;
  examined: number;
  actions: RetentionAction[];
  skipped: Array<{ runId: string; reason: SkipReason }>;
  /** Runs à purger au-delà du plafond par passe : aucune suppression faite. null si sous le plafond. */
  heldDeletes: { runs: number; cap: number } | null;
}

export interface PlanOptions {
  now: number;
  policy: RetentionPolicy;
  host: string;
  /** Le run de la passe elle-même (`AGENTICOS_RUN_ID`) : ni examiné, ni écarté. */
  selfRunId?: string | null;
  /** Plafond de runs purgés par passe (défaut MAX_DELETES_PER_PASS). */
  maxDeletes?: number;
}

const parseTime = (value: string | null | undefined) => (value ? Date.parse(value) : Number.NaN);

/**
 * Âge d'un run en millisecondes, compté depuis la plus récente de ses dates : `endedAt`, `createdAt` et l'horodatage
 * de son identifiant. Une date isolée fausse (meta forgé, reprise) ne vieillit donc jamais un run.
 */
export function runAgeMs(meta: Pick<RunMeta, 'endedAt' | 'createdAt'>, now: number, id?: string): number | null {
  const times = [parseTime(meta.endedAt), parseTime(meta.createdAt), id ? runIdTime(id) ?? Number.NaN : Number.NaN].filter((time) => !Number.isNaN(time));
  return times.length === 0 ? null : now - Math.max(...times);
}

/** `endedAt` ou `createdAt` dans le futur (au-delà d'une marge de 5 min) : horloge déréglée, run écarté. */
export function isFutureDated(meta: Pick<RunMeta, 'endedAt' | 'createdAt'>, now: number): boolean {
  return [parseTime(meta.endedAt), parseTime(meta.createdAt)].some((time) => !Number.isNaN(time) && time > now + CLOCK_TOLERANCE_MS);
}

const isGz = (rel: string) => rel.toLowerCase().endsWith(GZ_SUFFIX);

/**
 * Plan de purge, pur : aucune lecture ni écriture. Âge ≥ suppression : transcript (original ou compressé) et dossier
 * préparé supprimés. Sinon âge ≥ compression : transcript original et fichiers préparés non compressés passent en `.gz`.
 * Les bornes sont incluses : un run fini il y a exactement 7 jours est compressé. Un fichier préparé dont le `.gz`
 * existe sans figurer dans `retention.json` n'est pas compressé (copie d'origine inconnue). Plus de `maxDeletes` runs à
 * purger : aucune suppression cette passe (`heldDeletes`), la compression continue.
 */
export function planRetention(runs: readonly RunInventory[], options: PlanOptions): RetentionPlan {
  const { now, policy, host } = options;
  const compressMs = policy.compressAfterDays * DAY_MS;
  const deleteMs = policy.deleteAfterDays * DAY_MS;
  const candidates = runs.filter((run) => run.id !== options.selfRunId);
  // Parent et racine d'une suite non finale, de quelque machine qu'elle soit : son dossier préparé est en lecture.
  const busy = new Set<string>();
  for (const run of candidates) {
    if (run.meta === null || isFinal(run.meta.status)) continue;
    if (run.meta.parentRunId) busy.add(run.meta.parentRunId);
    if (run.meta.rootRunId) busy.add(run.meta.rootRunId);
  }
  const plan: RetentionPlan = { now: new Date(now).toISOString(), policy, examined: candidates.length, actions: [], skipped: [], heldDeletes: null };
  for (const run of [...candidates].sort((a, b) => a.id.localeCompare(b.id))) {
    const skip = (reason: SkipReason) => plan.skipped.push({ runId: run.id, reason });
    if (run.meta === null) {
      skip('meta-illisible');
      continue;
    }
    if (!isFinal(run.meta.status)) {
      skip('en-cours');
      continue;
    }
    if (isForeignHost(run.meta, host)) {
      skip('autre-machine');
      continue;
    }
    if (isFutureDated(run.meta, now)) {
      skip('horloge');
      continue;
    }
    if (run.linked) {
      skip('lien');
      continue;
    }
    const age = runAgeMs(run.meta, now, run.id);
    if (age === null) {
      skip('meta-illisible');
      continue;
    }
    const temps: RetentionAction[] = (run.temps ?? [])
      .filter((temp) => now - temp.mtimeMs >= STALE_TEMP_MS)
      .map((temp) => ({ kind: 'remove-temp', runId: run.id, file: temp.file, bytes: temp.size }));
    const prepareBytes = (run.prepare ?? []).reduce((sum, file) => sum + file.size, 0);
    if (age >= deleteMs) {
      const files: string[] = [];
      let bytes = 0;
      if (run.transcript.plain !== null) {
        files.push(TRANSCRIPT_FILE);
        bytes += run.transcript.plain;
      }
      if (run.transcript.gz !== null) {
        files.push(TRANSCRIPT_GZ_FILE);
        bytes += run.transcript.gz;
      }
      const wantsPrepare = run.prepare !== null || run.purgeLeftover;
      if ((files.length > 0 || wantsPrepare || temps.length > 0) && busy.has(run.id)) {
        skip('suite-en-cours');
        continue;
      }
      plan.actions.push(...temps);
      if (files.length > 0) plan.actions.push({ kind: 'delete-transcript', runId: run.id, files, bytes });
      if (wantsPrepare) plan.actions.push({ kind: 'delete-prepare', runId: run.id, bytes: prepareBytes });
      continue;
    }
    const compress: RetentionAction[] = [];
    if (age >= compressMs) {
      if (run.transcript.plain !== null) compress.push({ kind: 'compress', runId: run.id, file: TRANSCRIPT_FILE, bytes: run.transcript.plain });
      const present = new Set((run.prepare ?? []).map((file) => file.rel));
      const listed = new Set(run.retention?.preparedGz ?? []);
      for (const file of run.prepare ?? []) {
        if (isGz(file.rel)) continue;
        // `.gz` déjà là sans être de la rétention : on ne sait pas d'où il vient, on ne l'écrase ni ne le complète.
        if (present.has(`${file.rel}${GZ_SUFFIX}`) && !listed.has(file.rel)) continue;
        compress.push({ kind: 'compress', runId: run.id, file: `${PREPARE_DIR_NAME}/${file.rel}`, bytes: file.size });
      }
    }
    if (compress.length === 0 && temps.length === 0) continue;
    if (busy.has(run.id)) {
      skip('suite-en-cours');
      continue;
    }
    plan.actions.push(...temps, ...compress);
  }
  const cap = options.maxDeletes ?? MAX_DELETES_PER_PASS;
  const deleteRuns = new Set(plan.actions.filter(isDeletion).map((action) => action.runId));
  if (deleteRuns.size > cap) {
    plan.actions = plan.actions.filter((action) => !isDeletion(action));
    plan.heldDeletes = { runs: deleteRuns.size, cap };
  }
  return plan;
}

const isDeletion = (action: RetentionAction) => action.kind === 'delete-transcript' || action.kind === 'delete-prepare';

// --- inventaire (lecture seule) ---

function lstatOrNull(file: string): Stats | null {
  try {
    return lstatSync(file);
  } catch {
    return null;
  }
}

/** Taille d'un fichier ordinaire (pas un lien) ; null sinon. */
function sizeOf(file: string): number | null {
  const stats = lstatOrNull(file);
  return stats !== null && stats.isFile() ? stats.size : null;
}

/** Vrai dossier (ni lien symbolique, ni jonction). */
function isRealDir(dir: string): boolean {
  const stats = lstatOrNull(dir);
  return stats !== null && stats.isDirectory() && !stats.isSymbolicLink();
}

const isLink = (file: string) => lstatOrNull(file)?.isSymbolicLink() === true;

/** Parcours de `prepare/` sans suivre aucun lien : fichiers ordinaires (hors temporaires) et temporaires de la rétention. */
function walkPrepare(dir: string): { files: PrepareFileInfo[]; temps: TempFileInfo[] } {
  const files: PrepareFileInfo[] = [];
  const temps: TempFileInfo[] = [];
  const walk = (current: string, prefix: string, depth: number) => {
    if (depth > MAX_PREPARE_DEPTH) return;
    for (const name of readdirSync(current)) {
      const full = path.join(current, name);
      const rel = prefix ? `${prefix}/${name}` : name;
      const stats = lstatOrNull(full);
      // Lien symbolique ou jonction : ni suivi, ni compressé.
      if (stats === null || stats.isSymbolicLink() || !isSafeRelPath(rel)) continue;
      if (stats.isDirectory()) walk(full, rel, depth + 1);
      else if (stats.isFile()) {
        if (isRetentionTemp(name)) temps.push({ file: `${PREPARE_DIR_NAME}/${rel}`, size: stats.size, mtimeMs: stats.mtimeMs });
        else if (!name.endsWith('.tmp')) files.push({ rel, size: stats.size });
      }
    }
  };
  walk(dir, '', 0);
  files.sort((a, b) => a.rel.localeCompare(b.rel));
  return { files, temps };
}

/** Fichiers ordinaires de `prepare/` (relatifs, `/`), temporaires exclus ; profondeur bornée, liens ni suivis ni listés. */
export function listPrepareFiles(dir: string): PrepareFileInfo[] {
  return walkPrepare(dir).files;
}

function readMetaQuietly(id: string): RunMeta | null {
  try {
    const content = readFileSync(runPath(id, 'meta.json'), 'utf8');
    return normalizeMeta(JSON.parse(content.charCodeAt(0) === 0xfeff ? content.slice(1) : content));
  } catch {
    return null;
  }
}

/** Inventaire de `runs/` : lit meta.json, retention.json et la taille des fichiers ; n'écrit rien. */
export function scanRetention(dir: string = runsDir()): RunInventory[] {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
  const runs: RunInventory[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || !isRunIdShape(entry.name)) continue;
    const id = entry.name;
    if (!isRealDir(runPath(id))) continue;
    const prepareDir = runPath(id, PREPARE_DIR_NAME);
    const purgeDir = runPath(id, PREPARE_PURGE_DIR);
    const linked = isLink(prepareDir) || isLink(purgeDir);
    let prepare: PrepareFileInfo[] | null = null;
    const temps: TempFileInfo[] = [];
    if (!linked && isRealDir(prepareDir)) {
      try {
        const walked = walkPrepare(prepareDir);
        prepare = walked.files;
        temps.push(...walked.temps);
      } catch {
        prepare = [];
      }
    }
    try {
      for (const name of readdirSync(runPath(id))) {
        if (!isRetentionTemp(name)) continue;
        const stats = lstatOrNull(runPath(id, name));
        if (stats?.isFile()) temps.push({ file: name, size: stats.size, mtimeMs: stats.mtimeMs });
      }
    } catch {
      // Dossier momentanément illisible : ses temporaires attendront la passe suivante.
    }
    runs.push({
      id,
      meta: readMetaQuietly(id),
      transcript: { plain: sizeOf(runPath(id, TRANSCRIPT_FILE)), gz: sizeOf(runPath(id, TRANSCRIPT_GZ_FILE)) },
      prepare,
      purgeLeftover: !linked && isRealDir(purgeDir),
      retention: readRetention(id),
      linked,
      temps,
    });
  }
  return runs;
}

/**
 * `file` est-il sous `runs/<id>/` sans traverser de lien ? Chaque dossier intermédiaire est un vrai dossier (lstat), et
 * le chemin réel de son parent reste sous le chemin réel du dossier du run. Rend la raison d'un refus, sinon null.
 */
export function checkInsideRun(runId: string, file: string): string | null {
  if (!isRunIdShape(runId)) return 'identifiant de run invalide';
  const root = runPath(runId);
  const rel = path.relative(root, file);
  if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) return 'chemin hors du dossier du run';
  let current = root;
  for (const part of rel.split(path.sep).slice(0, -1)) {
    current = path.join(current, part);
    const stats = lstatOrNull(current);
    if (stats === null) return 'dossier absent';
    if (stats.isSymbolicLink() || !stats.isDirectory()) return 'lien symbolique ou jonction refusé';
  }
  try {
    const real = path.relative(realpathSync.native(root), realpathSync.native(path.dirname(file)));
    if (real.startsWith('..') || path.isAbsolute(real)) return 'chemin hors du dossier du run';
  } catch {
    return 'chemin illisible';
  }
  return null;
}

// --- écriture sûre ---

/** Opérations disque de la rétention ; injectables pour simuler un fichier verrouillé. */
export interface FsOps {
  readFile(file: string): Buffer;
  writeFile(file: string, data: Buffer): void;
  rename(from: string, to: string): void;
  unlink(file: string): void;
  /** Sans suivre les liens (lstat). */
  stat(file: string): { size: number; mtimeMs: number; isFile: boolean };
  /** Supprime une arborescence sans jamais suivre un lien (le lien seul est retiré). */
  removeDir(dir: string): void;
  sleep(ms: number): void;
}

function sleepSync(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/** Écriture en un seul descripteur, créé en exclusif : deux exécutions n'écrivent jamais le même temporaire. */
function writeExclusive(file: string, data: Buffer): void {
  const fd = openSync(file, 'wx');
  try {
    let written = 0;
    while (written < data.length) written += writeSync(fd, data, written, data.length - written);
  } finally {
    closeSync(fd);
  }
}

const codeOf = (error: unknown) => (error as NodeJS.ErrnoException)?.code ?? '';

/** Retire un lien (fichier ou dossier, jonction comprise) sans toucher à sa cible. */
function removeLink(link: string): void {
  try {
    unlinkSync(link);
  } catch (error) {
    if (!['EPERM', 'EISDIR', 'EACCES'].includes(codeOf(error))) throw error;
    rmdirSync(link);
  }
}

/** Supprime une arborescence sans suivre aucun lien : un lien ou une jonction est retiré, sa cible reste intacte. */
export function removeTreeNoFollow(target: string, sleep: (ms: number) => void = sleepSync): void {
  const attempt = (fn: () => void) => {
    for (let tries = 1; ; tries++) {
      try {
        fn();
        return;
      } catch (error) {
        if (codeOf(error) === 'ENOENT') return;
        if (tries < 4 && TRANSIENT.has(codeOf(error))) {
          sleep(200);
          continue;
        }
        throw error;
      }
    }
  };
  const stats = lstatOrNull(target);
  if (stats === null) return;
  if (stats.isSymbolicLink()) attempt(() => removeLink(target));
  else if (stats.isDirectory()) {
    for (const name of readdirSync(target)) removeTreeNoFollow(path.join(target, name), sleep);
    attempt(() => rmdirSync(target));
  } else attempt(() => unlinkSync(target));
}

export const nodeFsOps: FsOps = {
  readFile: (file) => readFileSync(file),
  writeFile: writeExclusive,
  rename: renameSync,
  unlink: unlinkSync,
  stat: (file) => {
    const stats = lstatSync(file);
    return { size: stats.size, mtimeMs: stats.mtimeMs, isFile: stats.isFile() && !stats.isSymbolicLink() };
  },
  removeDir: (dir) => removeTreeNoFollow(dir),
  sleep: sleepSync,
};

/** Réessaie une opération sur EBUSY, EPERM, EACCES, au plus RETRY_ATTEMPTS fois ; relève l'erreur ensuite. */
function retry<T>(ops: FsOps, fn: () => T): T {
  for (let attempt = 1; ; attempt++) {
    try {
      return fn();
    } catch (error) {
      if (attempt < RETRY_ATTEMPTS && TRANSIENT.has(codeOf(error))) {
        ops.sleep(RETRY_DELAY_MS);
        continue;
      }
      throw error;
    }
  }
}

const reasonOf = (error: unknown) => codeOf(error) || (error instanceof Error ? error.message : String(error));

const quietUnlink = (ops: FsOps, file: string) => {
  try {
    ops.unlink(file);
  } catch {
    // Temporaire déjà absent ou verrouillé : il ne gêne aucun lecteur, une passe le retire au bout d'un jour.
  }
};

/** Stat sans suivre les liens ; null si absent (ENOENT), relève sinon. */
function probe(ops: FsOps, file: string): { size: number; mtimeMs: number; isFile: boolean } | null {
  try {
    return retry(ops, () => ops.stat(file));
  } catch (error) {
    if (codeOf(error) === 'ENOENT') return null;
    throw error;
  }
}

export type FileResult =
  | { ok: true; before: number; after: number }
  /** `kept` : la copie vérifiée existe mais l'original n'a pas pu être retiré (les deux restent lisibles). */
  | { ok: false; reason: string; kept?: boolean };

/** Compression préparée hors du verrou : temporaire vérifié (ou copie existante vérifiée), rien de renommé encore. */
export interface StagedCompression {
  source: string;
  target: string;
  /** null : la copie `.gz` existait déjà et décompresse à l'identique ; il ne reste qu'à retirer l'original. */
  temp: string | null;
  before: { size: number; mtimeMs: number };
  bytes: number;
  packed: number;
}

export interface CompressOptions {
  /** La copie `<source>.gz` déjà présente est-elle de la rétention (transcript, ou fichier listé dans `preparedGz`) ? */
  owned?: boolean;
}

/**
 * Première moitié de la compression, sans verrou : lecture, gzip, temporaire créé en exclusif puis relu et décompressé
 * (octets identiques). Un `.gz` déjà présent n'est jamais écrasé : s'il est de la rétention (`owned`) et décompresse à
 * l'identique, la suite se contente de retirer l'original ; sinon, refus. Jamais d'exception.
 */
export function stageCompression(source: string, ops: FsOps = nodeFsOps, options: CompressOptions = {}): StagedCompression | (FileResult & { ok: false }) {
  const target = `${source}${GZ_SUFFIX}`;
  let data: Buffer;
  let before: { size: number; mtimeMs: number; isFile: boolean };
  try {
    before = retry(ops, () => ops.stat(source));
    if (!before.isFile) return { ok: false, reason: 'pas un fichier ordinaire (lien refusé)' };
    data = retry(ops, () => ops.readFile(source));
  } catch (error) {
    return { ok: false, reason: `lecture : ${reasonOf(error)}` };
  }
  const same = (packed: Buffer) => {
    try {
      return gunzipSync(packed, { maxOutputLength: Math.max(1, data.length) }).equals(data);
    } catch {
      return false;
    }
  };
  let existing;
  try {
    existing = probe(ops, target);
  } catch (error) {
    return { ok: false, reason: `lecture : ${reasonOf(error)}` };
  }
  if (existing !== null) {
    if (!options.owned || !existing.isFile) return { ok: false, reason: 'copie compressée déjà présente, hors de retention.json : non touchée' };
    let packed: Buffer;
    try {
      packed = retry(ops, () => ops.readFile(target));
    } catch (error) {
      return { ok: false, reason: `lecture : ${reasonOf(error)}` };
    }
    if (!same(packed)) return { ok: false, reason: 'copie compressée existante différente de l’original : non touchée' };
    return { source, target, temp: null, before, bytes: data.length, packed: packed.length };
  }
  const temp = `${target}.${process.pid}.tmp`;
  const packed = gzipSync(data, { level: 9 });
  try {
    retry(ops, () => ops.writeFile(temp, packed));
    if (!same(retry(ops, () => ops.readFile(temp)))) {
      quietUnlink(ops, temp);
      return { ok: false, reason: 'vérification : contenu décompressé différent' };
    }
  } catch (error) {
    quietUnlink(ops, temp);
    return { ok: false, reason: reasonOf(error) };
  }
  return { source, target, temp, before, bytes: data.length, packed: packed.length };
}

/** Abandonne une compression préparée : le temporaire est retiré, l'original n'a pas bougé. */
export function abandonCompression(staged: StagedCompression, ops: FsOps = nodeFsOps): void {
  if (staged.temp !== null) quietUnlink(ops, staged.temp);
}

/**
 * Seconde moitié, sous le verrou pour `prepare/` : original inchangé (taille et date, toujours un fichier ordinaire),
 * cible toujours absente, renommage, puis suppression de l'original. Jamais d'exception.
 */
export function commitCompression(staged: StagedCompression, ops: FsOps = nodeFsOps): FileResult {
  try {
    const after = probe(ops, staged.source);
    if (after === null || !after.isFile || after.size !== staged.before.size || after.mtimeMs !== staged.before.mtimeMs) {
      abandonCompression(staged, ops);
      return { ok: false, reason: 'fichier modifié pendant la compression' };
    }
    if (staged.temp !== null) {
      if (probe(ops, staged.target) !== null) {
        abandonCompression(staged, ops);
        return { ok: false, reason: 'copie compressée apparue entre-temps : non écrasée' };
      }
      retry(ops, () => ops.rename(staged.temp!, staged.target));
    }
  } catch (error) {
    abandonCompression(staged, ops);
    return { ok: false, reason: reasonOf(error) };
  }
  try {
    retry(ops, () => ops.unlink(staged.source));
  } catch (error) {
    return { ok: false, reason: `original gardé : ${reasonOf(error)}`, kept: true };
  }
  return { ok: true, before: staged.bytes, after: staged.packed };
}

/**
 * Compresse `source` en `source.gz` d'un trait (préparation puis validation) : temporaire en exclusif, vérification
 * par décompression, renommage, puis suppression de l'original. Échec avant le renommage : original intact,
 * temporaire retiré. Jamais d'exception.
 */
export function compressFile(source: string, ops: FsOps = nodeFsOps, options: CompressOptions = {}): FileResult {
  const staged = stageCompression(source, ops, options);
  if ('ok' in staged) return staged;
  return commitCompression(staged, ops);
}

/**
 * Inverse de `compressFile` : `x.gz` redevient `x`, vérifié avant le renommage, puis `x.gz` est retiré. Un `x` déjà
 * présent l'emporte (compression interrompue après le renommage) : rien n'est fait. Décompression plafonnée à
 * `maxBytes` (bombe de décompression). Jamais d'exception.
 */
export function decompressFile(gzFile: string, ops: FsOps = nodeFsOps, maxBytes = RESTORE_MAX_BYTES, options: { keepGz?: boolean } = {}): FileResult {
  if (!gzFile.toLowerCase().endsWith(GZ_SUFFIX)) return { ok: false, reason: 'pas un fichier .gz' };
  const target = gzFile.slice(0, -GZ_SUFFIX.length);
  const temp = `${target}.${process.pid}.gunzip.tmp`;
  let packed: Buffer;
  let data: Buffer;
  try {
    const existing = probe(ops, target);
    if (existing !== null) return existing.isFile ? { ok: true, before: 0, after: 0 } : { ok: false, reason: 'lien refusé' };
    const source = probe(ops, gzFile);
    if (source === null || !source.isFile) return { ok: false, reason: 'copie compressée absente ou lien refusé' };
    packed = retry(ops, () => ops.readFile(gzFile));
    data = gunzipSync(packed, { maxOutputLength: maxBytes });
  } catch (error) {
    if (isTooLarge(error)) return { ok: false, reason: `fichier décompressé au-delà de ${Math.round(maxBytes / (1024 * 1024))} Mo` };
    return { ok: false, reason: `lecture : ${reasonOf(error)}` };
  }
  try {
    retry(ops, () => ops.writeFile(temp, data));
    if (!retry(ops, () => ops.readFile(temp)).equals(data)) {
      quietUnlink(ops, temp);
      return { ok: false, reason: 'vérification : contenu écrit différent' };
    }
    if (probe(ops, target) !== null) {
      quietUnlink(ops, temp);
      return { ok: true, before: 0, after: 0 };
    }
    retry(ops, () => ops.rename(temp, target));
  } catch (error) {
    quietUnlink(ops, temp);
    return { ok: false, reason: reasonOf(error) };
  }
  // Hors du verrou (`keepGz`), la copie compressée reste : elle n'est retirée que sous le verrou, une fois l'original
  // constaté (la rétention ne peut alors plus le retirer entre-temps).
  if (options.keepGz) return { ok: true, before: packed.length, after: data.length };
  try {
    retry(ops, () => ops.unlink(gzFile));
  } catch {
    // L'original restauré est complet et prioritaire ; la copie compressée restante est reprise par la prochaine passe.
  }
  return { ok: true, before: packed.length, after: data.length };
}

// --- exécution ---

export interface ActionOutcome {
  action: RetentionAction;
  ok: boolean;
  /** Octets libérés (original moins compressé, ou taille supprimée). */
  freed: number;
  reason: string | null;
}

export interface RetentionReport {
  outcomes: ActionOutcome[];
  /** Actions sautées à l'exécution : une suite a démarré entre le plan et l'action. */
  deferred: Array<{ runId: string; reason: SkipReason }>;
  /** Passe refusée d'emblée (une autre passe tient le verrou `prune`) : aucune action. null sinon. */
  refused?: string | null;
}

export interface ExecuteOptions {
  ops?: FsOps;
  /** Attente du verrou de la file pour chaque section critique (défaut 20 s). */
  lockWaitMs?: number;
  lockDir?: string;
  now?: () => number;
  /** Suite non finale qui lit le dossier préparé de ce run ? Relu sous le verrou ; défaut : runs des dernières 48 h. */
  hasActiveSuite?: (runId: string) => boolean;
  /** Pause hors du verrou entre deux sections critiques (défaut : LOCK_PAUSE_MS). */
  pause?: () => Promise<void>;
}

/**
 * Une suite non finale a-t-elle ce run pour parent ou pour racine ? (Runs créés depuis 48 h, comme l'anti-doublon.)
 * Un meta récent momentanément illisible ou corrompu pourrait être cette suite : prudence, on ne touche pas.
 */
export function hasActiveSuite(runId: string, now: number = Date.now()): boolean {
  const { metas, unreadable } = scanRecentRuns(now);
  if (unreadable.busy > 0 || unreadable.corrupt > 0) return true;
  return metas.some((meta) => !isFinal(meta.status) && (meta.parentRunId === runId || meta.rootRunId === runId));
}

/** Lecture-modification-écriture de `retention.json`. À n'appeler que sous le verrou de la file (un seul écrivain à la fois). */
function writeRecord(runId: string, patch: Partial<RetentionRecord> | ((current: RetentionRecord) => Partial<RetentionRecord>), ops: FsOps): void {
  const current = readRetention(runId) ?? { schemaVersion: 1, compressedAt: null, purgedAt: null, preparedGz: [] };
  const next: RetentionRecord = { ...current, ...(typeof patch === 'function' ? patch(current) : patch), schemaVersion: 1 };
  next.preparedGz = [...new Set(next.preparedGz)].sort();
  for (let attempt = 1; ; attempt++) {
    try {
      writeJsonAtomic(runPath(runId, RETENTION_FILE), next);
      return;
    } catch (error) {
      if (attempt < 2 && TRANSIENT.has(codeOf(error))) {
        ops.sleep(RETRY_DELAY_MS);
        continue;
      }
      throw error;
    }
  }
}

const LOCK_ERROR = 'verrou de la file non obtenu';

/**
 * Exécute un plan, sous le verrou `prune` du dossier de runs (une passe à la fois ; tenu par une autre passe : refus
 * immédiat, `refused`). Transcripts : compressés ou supprimés sans le verrou de la file (un run final n'a plus d'autre
 * écrivain). Fichiers préparés : lecture, gzip et temporaire hors du verrou ; sous le verrou, revérification (aucune
 * suite active, original inchangé, cible absente), annonce dans `retention.json`, renommage, suppression. Entre deux
 * sections critiques, une pause hors du verrou. `retention.json` n'est lu-modifié-écrit que sous le verrou.
 */
export async function executeRetention(plan: RetentionPlan, options: ExecuteOptions = {}): Promise<RetentionReport> {
  const ops = options.ops ?? nodeFsOps;
  const stamp = () => new Date((options.now ?? Date.now)()).toISOString();
  const activeSuite = options.hasActiveSuite ?? ((runId: string) => hasActiveSuite(runId));
  const pause = options.pause ?? (() => sleepAsync(LOCK_PAUSE_MS));
  const lockOptions = { ...(options.lockDir !== undefined && { lockDir: options.lockDir }) };
  const report: RetentionReport = { outcomes: [], deferred: [], refused: null };

  let pruneLock;
  try {
    pruneLock = await acquireQueueLock({ ...lockOptions, name: 'prune', waitMs: 0 });
  } catch (error) {
    if (!(error instanceof LockTimeoutError)) throw error;
    report.refused = PRUNE_BUSY;
    return report;
  }

  const deferredRuns = new Set<string>();
  const done = (action: RetentionAction, ok: boolean, freed: number, reason: string | null) => report.outcomes.push({ action, ok, freed, reason });
  let lockedOnce = false;
  const underLock = async <T>(fn: () => T): Promise<T | { lockError: string }> => {
    if (lockedOnce) await pause();
    lockedOnce = true;
    try {
      return await withQueueLock(fn, { waitMs: options.lockWaitMs ?? LOCK_WAIT_MS, ...lockOptions });
    } catch (error) {
      if (error instanceof LockTimeoutError) return { lockError: LOCK_ERROR };
      throw error;
    }
  };
  const isLockError = (value: unknown): value is { lockError: string } => typeof value === 'object' && value !== null && 'lockError' in value;
  const defer = (runId: string) => {
    if (!deferredRuns.has(runId)) report.deferred.push({ runId, reason: 'suite-en-cours' });
    deferredRuns.add(runId);
  };

  try {
    for (const action of plan.actions) {
      const { runId } = action;
      if (!isRunIdShape(runId) || deferredRuns.has(runId)) continue;
      try {
        if (action.kind === 'remove-temp') {
          const file = path.join(runPath(runId), ...action.file.split('/'));
          const name = path.basename(file);
          const stats = lstatOrNull(file);
          if (!isRetentionTemp(name) || !isSafeRelPath(action.file) || checkInsideRun(runId, file) !== null) done(action, false, 0, 'chemin refusé');
          else if (stats === null) done(action, true, 0, null);
          else if (!stats.isFile() || stats.isSymbolicLink()) done(action, false, 0, 'pas un fichier ordinaire');
          else {
            retry(ops, () => ops.unlink(file));
            done(action, true, stats.size, null);
          }
          continue;
        }
        if (action.kind === 'compress' && action.file === TRANSCRIPT_FILE) {
          // Le transcript.jsonl.gz n'a qu'un écrivain, la rétention : une copie déjà là est la sienne.
          const result = compressFile(runPath(runId, TRANSCRIPT_FILE), ops, { owned: true });
          if (!result.ok) {
            done(action, false, 0, result.reason);
            continue;
          }
          const recorded = await underLock(() => writeRecord(runId, { compressedAt: stamp() }, ops));
          // La compression est faite et lisible ; seule la date affichée manque, reprise à la purge.
          done(action, true, result.before - result.after, null);
          if (isLockError(recorded)) report.outcomes[report.outcomes.length - 1].reason = `retention.json non mis à jour (${LOCK_ERROR})`;
          continue;
        }
        if (action.kind === 'compress') {
          const rel = action.file.slice(PREPARE_DIR_NAME.length + 1);
          const source = path.join(runPath(runId, PREPARE_DIR_NAME), ...rel.split('/'));
          const unsafe = action.file.startsWith(`${PREPARE_DIR_NAME}/`) && isSafeRelPath(rel) ? checkInsideRun(runId, source) : 'chemin refusé';
          if (unsafe !== null) {
            done(action, false, 0, unsafe);
            continue;
          }
          // Hors verrou : lecture, gzip, temporaire vérifié. `owned` relu sous le verrou avant toute suppression.
          const listedBefore = (readRetention(runId)?.preparedGz ?? []).includes(rel);
          const staged = stageCompression(source, ops, { owned: listedBefore });
          if ('ok' in staged) {
            done(action, false, 0, staged.reason);
            continue;
          }
          const outcome = await underLock((): FileResult | 'deferred' => {
            if (activeSuite(runId)) {
              abandonCompression(staged, ops);
              return 'deferred';
            }
            const listed = readRetention(runId)?.preparedGz ?? [];
            if (staged.temp === null && !listed.includes(rel)) {
              return { ok: false, reason: 'copie compressée déjà présente, hors de retention.json : non touchée' };
            }
            const unsafeNow = checkInsideRun(runId, source);
            if (unsafeNow !== null) {
              abandonCompression(staged, ops);
              return { ok: false, reason: unsafeNow };
            }
            // Annonce d'abord : la restauration d'une suite ne décompresse que les fichiers annoncés ici.
            try {
              writeRecord(runId, (current) => ({ preparedGz: [...current.preparedGz, rel] }), ops);
            } catch (error) {
              abandonCompression(staged, ops);
              return { ok: false, reason: `retention.json : ${reasonOf(error)}` };
            }
            const result = commitCompression(staged, ops);
            if (result.ok) {
              try {
                writeRecord(runId, { compressedAt: stamp() }, ops);
              } catch {
                // Fichier compressé et annoncé : seule la date manque, posée par la prochaine compression ou la purge.
              }
            }
            return result;
          });
          if (outcome === 'deferred') defer(runId);
          else if (isLockError(outcome)) {
            abandonCompression(staged, ops);
            done(action, false, 0, outcome.lockError);
          } else if (outcome.ok) done(action, true, outcome.before - outcome.after, null);
          else done(action, false, 0, outcome.reason);
          continue;
        }
        if (action.kind === 'delete-transcript') {
          const recorded = await underLock(() => writeRecord(runId, { purgedAt: stamp() }, ops));
          if (isLockError(recorded)) {
            done(action, false, 0, recorded.lockError);
            continue;
          }
          let freed = 0;
          const failures: string[] = [];
          for (const name of action.files) {
            if (name !== TRANSCRIPT_FILE && name !== TRANSCRIPT_GZ_FILE) continue;
            const file = runPath(runId, name);
            try {
              const size = sizeOf(file);
              if (size === null) continue;
              retry(ops, () => ops.unlink(file));
              freed += size;
            } catch (error) {
              if (codeOf(error) !== 'ENOENT') failures.push(`${name} : ${reasonOf(error)}`);
            }
          }
          done(action, failures.length === 0, freed, failures.length > 0 ? failures.join(' ; ') : null);
          continue;
        }
        // delete-prepare : renommé sous le verrou (disparition d'un coup), supprimé hors du verrou sans suivre aucun
        // lien, puis `preparedGz` vidé sous le verrou une fois la suppression faite ; un reste est repris à la passe suivante.
        const dir = runPath(runId, PREPARE_DIR_NAME);
        const purge = runPath(runId, PREPARE_PURGE_DIR);
        if (isLink(purge) || isLink(dir)) {
          done(action, false, 0, 'lien symbolique ou jonction refusé');
          continue;
        }
        if (lstatOrNull(purge) !== null) ops.removeDir(purge);
        const renamed = await underLock((): { ok: boolean; reason: string | null } | 'deferred' => {
          if (activeSuite(runId)) return 'deferred';
          writeRecord(runId, { purgedAt: stamp() }, ops);
          const stats = lstatOrNull(dir);
          if (stats === null) return { ok: true, reason: null };
          if (stats.isSymbolicLink() || !stats.isDirectory()) return { ok: false, reason: 'lien symbolique ou jonction refusé' };
          try {
            retry(ops, () => ops.rename(dir, purge));
            return { ok: true, reason: null };
          } catch (error) {
            return { ok: false, reason: reasonOf(error) };
          }
        });
        if (renamed === 'deferred') {
          defer(runId);
          continue;
        }
        if (isLockError(renamed)) {
          done(action, false, 0, renamed.lockError);
          continue;
        }
        if (!renamed.ok) {
          done(action, false, 0, renamed.reason);
          continue;
        }
        try {
          ops.removeDir(purge);
        } catch (error) {
          done(action, false, 0, `reste ${PREPARE_PURGE_DIR} : ${reasonOf(error)}`);
          continue;
        }
        const cleared = await underLock(() => writeRecord(runId, { preparedGz: [] }, ops));
        done(action, true, action.bytes, isLockError(cleared) ? `retention.json non mis à jour (${LOCK_ERROR})` : null);
      } catch (error) {
        done(action, false, 0, reasonOf(error));
      }
    }
  } finally {
    pruneLock.release();
  }
  return report;
}

// --- restauration pour une suite (ADR-0028) ---

/**
 * Dossiers préparés qu'une suite va lire : ceux de `runIds` (parent, racine) qui figurent dans les `addDirs` de son
 * instantané. Le chemin vient de l'identifiant (forme vérifiée), jamais d'un meta.json.
 */
export function preparedDirsOf(snapshot: Action, runIds: ReadonlyArray<string | null | undefined>): string[] {
  const addDirs = 'addDirs' in snapshot && Array.isArray(snapshot.addDirs) ? snapshot.addDirs : [];
  const norm = (dir: string) => (process.platform === 'win32' ? path.resolve(dir).toLowerCase() : path.resolve(dir));
  const wanted = new Set(addDirs.map(norm));
  const dirs: string[] = [];
  for (const id of runIds) {
    if (typeof id !== 'string' || !isRunIdShape(id)) continue;
    const dir = path.resolve(runPath(id, PREPARE_DIR_NAME));
    if (wanted.has(norm(dir)) && !dirs.includes(dir)) dirs.push(dir);
  }
  return dirs;
}

/** Budget de temps de la vérification faite sous le verrou de la file avant la création d'une suite. */
export const RESTORE_GUARD_BUDGET_MS = 2_000;

/** Fichiers compressés par la rétention dans `prepare/` (entrées sûres de `retention.json`) ; null sans dossier. */
function listedPrepared(runId: string, warn: (line: string) => void): { dir: string; record: RetentionRecord | null; entries: Array<{ rel: string; gz: string }> } | string | null {
  if (!isRunIdShape(runId)) return 'identifiant de run invalide';
  const dir = runPath(runId, PREPARE_DIR_NAME);
  const stats = lstatOrNull(dir);
  if (stats === null) return null;
  if (stats.isSymbolicLink() || !stats.isDirectory()) return `dossier préparé de ${runId} refusé (lien symbolique ou jonction)`;
  const record = readRetention(runId, (rejected) => warn(`Avertissement : retention.json de ${runId}, entrée « ${rejected} » ignorée (chemin non relatif ou avec ..).`));
  const entries: Array<{ rel: string; gz: string }> = [];
  for (const rel of record?.preparedGz ?? []) {
    const gz = path.join(dir, ...rel.split('/')) + GZ_SUFFIX;
    const unsafe = checkInsideRun(runId, gz);
    if (unsafe !== null && unsafe !== 'dossier absent') {
      warn(`Avertissement : retention.json de ${runId}, entrée « ${rel} » ignorée (${unsafe}).`);
      continue;
    }
    const gzStats = lstatOrNull(gz);
    if (gzStats !== null && (!gzStats.isFile() || gzStats.isSymbolicLink())) {
      warn(`Avertissement : retention.json de ${runId}, entrée « ${rel} » ignorée (pas un fichier ordinaire).`);
      continue;
    }
    entries.push({ rel, gz });
  }
  return { dir, record, entries };
}

/** Un `.gz` hors de la liste sans son original, sur un run déjà compressé : la liste a pu perdre une entrée. */
function lostEntry(runId: string, dir: string, record: RetentionRecord | null, listed: ReadonlySet<string>): string | null {
  if (!record?.compressedAt) return null;
  for (const file of listPrepareFiles(dir)) {
    if (!isGz(file.rel)) continue;
    const original = file.rel.slice(0, -GZ_SUFFIX.length);
    if (listed.has(original) || lstatOrNull(path.join(dir, ...original.split('/'))) !== null) continue;
    return `dossier préparé de ${runId} non restauré (${file.rel} : copie compressée absente de retention.json et original introuvable)`;
  }
  return null;
}

/**
 * Restauration du dossier préparé d'un run pour une suite, HORS du verrou de la file (elle peut être lente : OneDrive
 * occupé, fichier à la demande) : les fichiers que la rétention a compressés (liste de `retention.json`, seuls `.gz`
 * touchés : un `.gz` écrit par le fournisseur reste tel quel) sont décompressés à côté de leur copie, qui reste en
 * place ; `confirmPreparedDir` la retire ensuite sous le verrou. Une entrée de `retention.json` (donnée synchronisée,
 * ADR-0015) qui sort du dossier du run ou passe par un lien est ignorée avec un avertissement. Si la rétention a déjà
 * compressé ce run (`compressedAt`) et qu'un `.gz` hors liste n'a pas son original, la liste a pu perdre une entrée :
 * refus plutôt qu'une suite sur un dossier illisible. Rend null si tout est lisible, sinon la raison du refus.
 */
export function restorePreparedDir(runId: string, ops: FsOps = nodeFsOps, warn: (line: string) => void = (line) => console.error(line)): string | null {
  const found = listedPrepared(runId, warn);
  if (found === null || typeof found === 'string') return found;
  for (const { rel, gz } of found.entries) {
    if (lstatOrNull(gz) === null) continue;
    const result = decompressFile(gz, ops, RESTORE_MAX_BYTES, { keepGz: true });
    if (!result.ok) return `dossier préparé de ${runId} non restauré (${rel} : ${result.reason})`;
  }
  return lostEntry(runId, found.dir, found.record, new Set(found.entries.map((entry) => entry.rel)));
}

class BudgetExceeded extends Error {
  constructor() {
    super('budget dépassé');
    this.name = 'BudgetExceeded';
  }
}

/**
 * Sous le verrou de la file, juste avant la création d'une suite : constate que chaque fichier listé a son original
 * (restauré hors du verrou par `restorePreparedDir`) et retire la copie compressée devenue inutile (un seul essai : une
 * copie restante ne gêne aucun lecteur). Une copie sans original (recompressée entre-temps) est décompressée, dans un
 * budget de temps (`RESTORE_GUARD_BUDGET_MS`) : au-delà, refus propre de la suite plutôt qu'un verrou tenu longtemps
 * (un `agenticos run` planifié l'attend 20 s au plus). Rend null si tout est lisible, sinon la raison du refus.
 */
export function confirmPreparedDir(
  runId: string,
  options: { ops?: FsOps; budgetMs?: number; now?: () => number; warn?: (line: string) => void } = {},
): string | null {
  const now = options.now ?? Date.now;
  const deadline = now() + (options.budgetMs ?? RESTORE_GUARD_BUDGET_MS);
  const base = options.ops ?? nodeFsOps;
  // Les réessais (EBUSY de OneDrive) ne franchissent jamais le budget : le sommeil qui le dépasserait lève.
  let exceeded = false;
  const ops: FsOps = {
    ...base,
    sleep: (ms) => {
      if (now() + ms > deadline) {
        exceeded = true;
        throw new BudgetExceeded();
      }
      base.sleep(ms);
    },
  };
  const tooSlow = `dossier préparé de ${runId} non restauré (vérification sous le verrou au-delà de ${Math.round((options.budgetMs ?? RESTORE_GUARD_BUDGET_MS) / 1000)} s, fichiers occupés) : réessayer`;
  const found = listedPrepared(runId, options.warn ?? ((line) => console.error(line)));
  if (found === null || typeof found === 'string') return found;
  for (const { rel, gz } of found.entries) {
    if (now() > deadline) return tooSlow;
    if (lstatOrNull(gz) === null) continue;
    const original = lstatOrNull(gz.slice(0, -GZ_SUFFIX.length));
    if (original !== null && original.isFile() && !original.isSymbolicLink()) {
      quietUnlink(base, gz);
      continue;
    }
    try {
      const result = decompressFile(gz, ops);
      if (!result.ok) return exceeded || now() > deadline ? tooSlow : `dossier préparé de ${runId} non restauré (${rel} : ${result.reason})`;
    } catch (error) {
      if (error instanceof BudgetExceeded) return tooSlow;
      throw error;
    }
  }
  return lostEntry(runId, found.dir, found.record, new Set(found.entries.map((entry) => entry.rel)));
}

// --- résumé ---

/** Taille lisible : octets, Ko, Mo, Go (base 1024), virgule décimale. */
export function formatBytes(bytes: number): string {
  const units = ['octets', 'Ko', 'Mo', 'Go'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  const text = unit === 0 ? String(Math.round(value)) : value.toFixed(1).replace('.', ',');
  return `${text} ${units[unit]}`;
}

const SKIP_LABELS: Record<SkipReason, string> = {
  'en-cours': 'en cours',
  'meta-illisible': 'meta.json illisible',
  'autre-machine': 'autre machine',
  'suite-en-cours': 'suite en cours',
  horloge: 'horloge (date dans le futur)',
  lien: 'lien symbolique ou jonction',
};

function skippedLine(skipped: ReadonlyArray<{ reason: SkipReason }>): string {
  if (skipped.length === 0) return 'Runs écartés : aucun';
  const counts = new Map<SkipReason, number>();
  for (const item of skipped) counts.set(item.reason, (counts.get(item.reason) ?? 0) + 1);
  return `Runs écartés : ${skipped.length} (${[...counts].map(([reason, count]) => `${SKIP_LABELS[reason]} : ${count}`).join(', ')})`;
}

function planTotals(actions: readonly RetentionAction[]) {
  const compress = actions.filter((action) => action.kind === 'compress');
  const deletes = actions.filter(isDeletion);
  return {
    compressRuns: new Set(compress.map((action) => action.runId)).size,
    compressFiles: compress.length,
    compressBytes: compress.reduce((sum, action) => sum + action.bytes, 0),
    deleteRuns: new Set(deletes.map((action) => action.runId)).size,
    deleteBytes: deletes.reduce((sum, action) => sum + action.bytes, 0),
    temps: actions.filter((action) => action.kind === 'remove-temp').length,
  };
}

function policyLine(plan: RetentionPlan): string {
  return `Rétention : compression après ${plan.policy.compressAfterDays} j, suppression après ${plan.policy.deleteAfterDays} j (âge compté depuis la fin du run).`;
}

function heldLine(held: { runs: number; cap: number }): string {
  return `${held.runs} run(s) à purger, au-delà du plafond de ${held.cap} par passe : aucune suppression (vérifier l'horloge et les seuils ; --max-deletes pour lever le plafond)`;
}

/** Lignes de l'essai à blanc : le plan et les octets en jeu, run par run. */
export function dryRunLines(plan: RetentionPlan): string[] {
  const totals = planTotals(plan.actions);
  const lines = [
    'STATUT: OK — essai à blanc, rien n’est écrit',
    policyLine(plan),
    `Runs examinés : ${plan.examined}`,
    skippedLine(plan.skipped),
    `À compresser : ${totals.compressRuns} run(s), ${totals.compressFiles} fichier(s), ${formatBytes(totals.compressBytes)}`,
    `À supprimer : ${totals.deleteRuns} run(s), ${formatBytes(totals.deleteBytes)}`,
  ];
  if (plan.heldDeletes) lines.push(`Suppressions retenues : ${heldLine(plan.heldDeletes)}`);
  if (totals.temps > 0) lines.push(`Temporaires abandonnés à retirer : ${totals.temps}`);
  if (plan.actions.length > 0) lines.push('', 'Détail :');
  for (const action of plan.actions) {
    const what = action.kind === 'compress' ? `compresser ${action.file}`
      : action.kind === 'delete-transcript' ? `supprimer ${action.files.join(', ')}`
        : action.kind === 'remove-temp' ? `retirer le temporaire ${action.file}` : 'supprimer prepare/';
    lines.push(`  ${action.runId} : ${what} (${formatBytes(action.bytes)})`);
  }
  return lines;
}

/** La passe a-t-elle laissé quelque chose à reprendre (échec, refus, suppressions retenues) ? */
export function isPartial(plan: RetentionPlan, report: RetentionReport): boolean {
  return Boolean(report.refused) || plan.heldDeletes !== null || report.outcomes.some((outcome) => !outcome.ok);
}

/** Lignes du compte rendu d'une exécution ; la première porte le statut (OK, ou PARTIEL avec la raison). */
export function reportLines(plan: RetentionPlan, report: RetentionReport): string[] {
  if (report.refused) return [`STATUT: PARTIEL — ${report.refused}`, policyLine(plan)];
  const failed = report.outcomes.filter((outcome) => !outcome.ok);
  const compressed = report.outcomes.filter((outcome) => outcome.ok && outcome.action.kind === 'compress');
  const deleted = report.outcomes.filter((outcome) => outcome.ok && isDeletion(outcome.action));
  const temps = report.outcomes.filter((outcome) => outcome.ok && outcome.action.kind === 'remove-temp');
  const freed = report.outcomes.reduce((sum, outcome) => sum + outcome.freed, 0);
  const partial: string[] = [];
  if (failed.length > 0) partial.push(`${failed.length} action(s) en échec, reprises à la prochaine passe`);
  if (plan.heldDeletes) partial.push(heldLine(plan.heldDeletes));
  const lines = [
    partial.length === 0 ? 'STATUT: OK' : `STATUT: PARTIEL — ${partial.join(' ; ')}`,
    policyLine(plan),
    `Runs examinés : ${plan.examined}`,
    skippedLine([...plan.skipped, ...report.deferred]),
    `Compressés : ${new Set(compressed.map((outcome) => outcome.action.runId)).size} run(s), ${compressed.length} fichier(s), ${formatBytes(compressed.reduce((sum, outcome) => sum + outcome.action.bytes, 0))} avant compression`,
    `Supprimés : ${new Set(deleted.map((outcome) => outcome.action.runId)).size} run(s)`,
    `Octets gagnés : ${formatBytes(freed)}`,
  ];
  if (temps.length > 0) lines.push(`Temporaires abandonnés retirés : ${temps.length}`);
  if (failed.length > 0) {
    lines.push('', 'Échecs (aucun fichier laissé illisible) :');
    for (const outcome of failed) {
      const { action } = outcome;
      const target = action.kind === 'compress' || action.kind === 'remove-temp' ? action.file : action.kind === 'delete-transcript' ? 'transcript' : 'prepare/';
      lines.push(`  ${action.runId} ${target} : ${outcome.reason}`);
    }
  }
  const notes = report.outcomes.filter((outcome) => outcome.ok && outcome.reason);
  if (notes.length > 0) {
    lines.push('', 'Remarques :');
    for (const outcome of notes) lines.push(`  ${outcome.action.runId} : ${outcome.reason}`);
  }
  return lines;
}
