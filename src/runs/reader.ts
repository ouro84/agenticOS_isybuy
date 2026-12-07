// Lecture de `runs/` (#188) : un seul endroit pour lire un run (meta.json normalisé, marks.json, décision) et pour
// balayer le dossier des runs. Lecture seule : les écrivains de meta.json et de marks.json ne changent pas (ADR-0003,
// ADR-0010). Tout ce qui est relu est une donnée synchronisée, donc modifiable : un meta.json passe toujours par
// `normalizeMeta`, le BOM est retiré, et l'id du dossier fait foi quand l'appelant le demande (ADR-0015).
// La politique d'échec d'un balayage est un choix explicite de l'appelant : échec fermé (ADR-0047, 0050, 0056), run
// sauté, ou comptage busy/corrupt (file d'attente, ADR-0011) ; la relance d'une lecture tenue est de 3 × 50 ms.

import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { normalizeMeta, runPath, runsDir } from './store.ts';
import type { RunMeta } from './store.ts';
import { isRecord, stripBom } from '../util/guards.ts';

/** Dossiers de runs lus au plus par un balayage à échec fermé : au-delà, rien d'automatique (verrou de la file borné). */
export const MAX_AUTO_SCAN_RUNS = 5000;
/** Codes d'une lecture tenue (OneDrive, antivirus) : relancée, jamais prise pour une absence. */
export const BUSY_CODES: ReadonlySet<string> = new Set(['EBUSY', 'EPERM', 'EACCES']);
/** Nouvelles tentatives d'une lecture tenue, et leur espacement. */
export const BUSY_RETRIES = 3;
export const BUSY_RETRY_MS = 50;

export function sleepSync(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

const codeOf = (error: unknown): string => (error as NodeJS.ErrnoException).code ?? '';
const isMissing = (code: string): boolean => code === 'ENOENT' || code === 'ENOTDIR';

/** JSON d'un fichier, BOM retiré ; lève sur un fichier absent, illisible ou invalide. */
export function readJson(file: string): unknown {
  return JSON.parse(stripBom(readFileSync(file, 'utf8')));
}

/** Rend le résultat de `read`, ou null s'il lève. */
export function tryRead<T>(read: () => T): T | null {
  try {
    return read();
  } catch {
    return null;
  }
}

export type JsonRead = { ok: true; value: unknown } | { ok: false; missing: true } | { ok: false; missing: false; error: string };

/** Lecture JSON avec trois nouvelles tentatives sur un fichier tenu (OneDrive, antivirus) ; absent ≠ illisible. */
export function readJsonFile(file: string): JsonRead {
  for (let attempt = 0; ; attempt++) {
    try {
      return { ok: true, value: readJson(file) };
    } catch (error) {
      const code = codeOf(error);
      if (isMissing(code)) return { ok: false, missing: true };
      if (BUSY_CODES.has(code) && attempt < BUSY_RETRIES) {
        sleepSync(BUSY_RETRY_MS);
        continue;
      }
      return { ok: false, missing: false, error: code || 'contenu invalide' };
    }
  }
}

/** meta.json relu et normalisé (BOM retiré) ; null s'il est absent, illisible ou invalide. Sans nouvelle tentative. */
export function readMetaFile(file: string): RunMeta | null {
  return tryRead(() => normalizeMeta(readJson(file)));
}

/** meta.json d'un run de `runs/` (chemin déduit de l'id), normalisé ; null s'il est absent, illisible ou invalide. */
export function readRunMeta(id: string): RunMeta | null {
  return readMetaFile(runPath(id, 'meta.json'));
}

/**
 * meta.json d'un run, normalisé ; lève s'il est absent ou illisible (l'erreur garde son code), ou s'il n'est pas un meta
 * complet (erreur sans code).
 */
export function loadRunMeta(id: string): RunMeta {
  const meta = normalizeMeta(readJson(runPath(id, 'meta.json')));
  if (meta === null) throw new Error(`meta.json de ${id} : forme invalide`);
  return meta;
}

// --- décision de marks.json -----------------------------------------------------------------------------------

const ISO_DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/;

/** Décision posée par le serveur dans marks.json (champ `decision`), lue d'une seule façon. */
export interface MarksDecision {
  /** `decision` est un objet : refus, acceptation ou classement, de forme quelconque. */
  present: boolean;
  /** Refus posé (`outcome: 'refused'`), daté ou non. */
  refused: boolean;
  /** Marque datée : `accepted` ou `refused` avec une date ISO valide ; null sinon (le verrou tient, ADR-0031). */
  mark: { outcome: 'accepted' | 'refused'; at: string } | null;
}

/** Lit le champ `decision` de marks.json (donnée modifiable). Pur. */
export function readDecision(decision: unknown): MarksDecision {
  if (!isRecord(decision)) return { present: false, refused: false, mark: null };
  const { outcome, at } = decision;
  const dated = (outcome === 'accepted' || outcome === 'refused') && typeof at === 'string' && ISO_DATE.test(at) && !Number.isNaN(Date.parse(at));
  return { present: true, refused: outcome === 'refused', mark: dated ? { outcome, at } : null };
}

// --- balayage de runs/ ----------------------------------------------------------------------------------------

/** Date locale codée en tête d'un id de run (AAAAMMJJ-HHmmss-…), ou null. */
export function runIdTime(id: string): number | null {
  const match = /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})-/.exec(id);
  if (!match) return null;
  const [year, month, day, hours, minutes, seconds] = match.slice(1).map(Number);
  const time = new Date(year, month - 1, day, hours, minutes, seconds).getTime();
  return Number.isNaN(time) ? null : time;
}

/** Lecture d'un meta.json, une tentative : absent, refusée (code), ou analysée (meta normalisé, ou null avec la raison). */
type MetaOutcome =
  | { kind: 'missing' }
  | { kind: 'error'; code: string; message: string }
  | { kind: 'parsed'; meta: RunMeta | null; detail: 'contenu invalide' | 'forme invalide' };

interface MetaRead {
  /** Tentatives faites. */
  tries: number;
  outcome: MetaOutcome;
}

const defaultReadFile = (file: string): string => readFileSync(file, 'utf8');

function attemptMeta(read: (file: string) => string, file: string): MetaOutcome {
  let content: string;
  try {
    content = read(file);
  } catch (error) {
    const code = codeOf(error);
    return isMissing(code) ? { kind: 'missing' } : { kind: 'error', code, message: (error as Error).message };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(stripBom(content));
  } catch {
    return { kind: 'parsed', meta: null, detail: 'contenu invalide' };
  }
  try {
    return { kind: 'parsed', meta: normalizeMeta(raw), detail: 'forme invalide' };
  } catch {
    return { kind: 'parsed', meta: null, detail: 'forme invalide' };
  }
}

/** Relance une lecture tenue (EBUSY, EPERM, EACCES) jusqu'à 3 fois, espacées de 50 ms, si `retry`. */
function settleMeta(state: MetaRead, retry: boolean, read: (file: string) => string, file: string): MetaRead {
  let current = state;
  while (retry && current.outcome.kind === 'error' && BUSY_CODES.has(current.outcome.code) && current.tries <= BUSY_RETRIES) {
    sleepSync(BUSY_RETRY_MS);
    current = { tries: current.tries + 1, outcome: attemptMeta(read, file) };
  }
  return current;
}

/**
 * Instantané de `runs/` pour une section critique (#189) : un seul `readdir`, et chaque meta.json lu au plus une fois
 * (relancé si un appelant le demande, puis gardé), quel que soit le nombre de gardes qui le consultent. Pris sous le
 * verrou de la file, jamais avant, et jeté à sa sortie : la « lecture complète de `runs/` sous le verrou » (ADR-0047,
 * ADR-0050, ADR-0056) reste vraie. Les meta.json sont lus à la demande : l'instantané ne lit rien de plus que les gardes.
 * Un meta.json réécrit dans la section (markOrphan) s'oublie par `forget`, pour être relu.
 */
export class RunsSnapshot {
  readonly dir: string;
  private readonly readFile: (file: string) => string;
  private readonly listing: { ok: true; entries: { name: string; directory: boolean }[] } | { ok: false; error: unknown };
  private readonly reads = new Map<string, MetaRead>();

  constructor(dir: string = runsDir(), readFile: (file: string) => string = defaultReadFile) {
    this.dir = dir;
    this.readFile = readFile;
    try {
      this.listing = { ok: true, entries: readdirSync(dir, { withFileTypes: true }).map((entry) => ({ name: entry.name, directory: entry.isDirectory() })) };
    } catch (error) {
      this.listing = { ok: false, error };
    }
  }

  /** Noms des entrées de `runs/` (dossiers seulement si demandé) ; lève l'erreur du `readdir` s'il a échoué. */
  names(directoriesOnly: boolean): string[] {
    if (!this.listing.ok) throw this.listing.error;
    return this.listing.entries.filter((entry) => !directoriesOnly || entry.directory).map((entry) => entry.name);
  }

  /** meta.json d'un dossier, lu une fois (et relancé si `retry`), puis gardé. */
  meta(name: string, retry: boolean): MetaOutcome {
    const file = path.join(this.dir, name, 'meta.json');
    const known = this.reads.get(name) ?? { tries: 1, outcome: attemptMeta(this.readFile, file) };
    const settled = settleMeta(known, retry, this.readFile, file);
    this.reads.set(name, settled);
    return settled.outcome;
  }

  /** Oublie le meta.json lu d'un run, réécrit dans la section critique : la prochaine lecture le reprend du disque. */
  forget(name: string): void {
    this.reads.delete(name);
  }
}

/** Instantané de `runs/` (ou de `dir`), à prendre sous le verrou de la file. */
export function takeRunsSnapshot(dir: string = runsDir()): RunsSnapshot {
  return new RunsSnapshot(dir);
}

export interface ListSpec {
  dir?: string;
  /** Instantané de la section critique : remplace `dir` et la lecture du disque (#189). */
  snapshot?: RunsSnapshot;
  /** Dossiers seulement (lecture du type des entrées) ; sinon tout nom retenu, un fichier sera vu absent. */
  directoriesOnly?: boolean;
  /** Noms retenus : forme d'id, action, exclusions propres à l'appelant. */
  accept?: (name: string) => boolean;
  /** Fenêtre par date d'id : seuls les ids datés à partir de cet instant (heure locale de l'id) sont retenus. */
  since?: number;
  /** Préfixe d'action : l'id porte `<action>-` après sa date (`AAAAMMJJ-HHmmss-`). */
  actionId?: string;
  /** Noms triés (ordre lexicographique, donc chronologique de l'id). */
  sorted?: boolean;
  /**
   * Dossier illisible (hors absence, toujours vue vide) : `empty` le voit vide, `fail` rend l'échec, `throw` relance
   * l'erreur.
   */
  listError: 'empty' | 'fail' | 'throw';
}

export type ListResult = { ok: true; names: string[] } | { ok: false; code: string };

/** Noms des dossiers de runs retenus par `spec`, lus du disque ou de l'instantané. */
export function listRuns(spec: ListSpec): ListResult {
  let names: string[];
  try {
    if (spec.snapshot) names = spec.snapshot.names(spec.directoriesOnly === true);
    else {
      const dir = spec.dir ?? runsDir();
      names = spec.directoriesOnly
        ? readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name)
        : readdirSync(dir);
    }
  } catch (error) {
    const code = codeOf(error);
    if (code === 'ENOENT' || spec.listError === 'empty') return { ok: true, names: [] };
    if (spec.listError === 'throw') throw error;
    return { ok: false, code };
  }
  const prefix = spec.actionId === undefined ? null : `${spec.actionId}-`;
  names = names.filter((name) => {
    if (spec.accept && !spec.accept(name)) return false;
    if (prefix !== null && !name.slice(16).startsWith(prefix)) return false;
    if (spec.since !== undefined) {
      const time = runIdTime(name);
      if (time === null || time < spec.since) return false;
    }
    return true;
  });
  if (spec.sorted) names.sort();
  return { ok: true, names };
}

/**
 * Politique d'échec d'un balayage, choisie par l'appelant. Un meta.json absent (run en création, fichier à la place du
 * dossier) est toujours sauté.
 */
export interface ReadPolicy {
  /** Relance 3 × 50 ms d'une lecture tenue (EBUSY, EPERM, EACCES). */
  retryBusy: boolean;
  /** Lecture refusée (après les tentatives) : `fail` arrête le balayage, `skip` saute le run, `count` le compte dans busy. */
  unreadable: 'fail' | 'skip' | 'count';
  /** JSON invalide, meta incomplet, ou id ≠ dossier si `idMatchesFolder` : `fail`, `skip`, ou compté dans corrupt. */
  corrupt: 'fail' | 'skip' | 'count';
  /** L'id du dossier fait foi : un meta.json qui prétend un autre id est corrompu. */
  idMatchesFolder: boolean;
}

/** Échec fermé : toute lecture incomplète arrête le balayage (ADR-0047, ADR-0050, ADR-0056). */
export const FAIL_CLOSED: ReadPolicy = { retryBusy: true, unreadable: 'fail', corrupt: 'fail', idMatchesFolder: true };
/** Run sauté : un meta.json illisible ou invalide ne dit rien, sans nouvelle tentative. */
export const SKIP_UNREADABLE: ReadPolicy = { retryBusy: false, unreadable: 'skip', corrupt: 'skip', idMatchesFolder: true };

export interface ScanSpec extends ListSpec {
  policy: ReadPolicy;
  /** Au plus ce nombre de dossiers retenus, sinon échec (`cap`) avant toute lecture. */
  max?: number;
  /** Lecture du texte d'un meta.json (tests) ; ignorée avec un instantané, qui a la sienne. */
  readFile?: (file: string) => string;
}

export interface ScannedRun {
  /** Nom du dossier. */
  name: string;
  meta: RunMeta;
}

export type ScanFailure =
  | { kind: 'list'; code: string }
  | { kind: 'cap'; count: number }
  | { kind: 'unreadable'; name: string; code: string; message: string }
  | { kind: 'corrupt'; name: string; detail: 'contenu invalide' | 'forme invalide' };

export type RunsScan =
  | { ok: true; runs: ScannedRun[]; corrupt: number; busy: { id: string; code: string }[] }
  | { ok: false; failure: ScanFailure };

/**
 * Balaye `runs/` : liste (`listRuns`), puis lit et normalise chaque meta.json selon la politique de l'appelant, depuis
 * le disque ou depuis l'instantané de la section critique.
 */
export function scanRuns(spec: ScanSpec): RunsScan {
  const listed = listRuns(spec);
  if (!listed.ok) return { ok: false, failure: { kind: 'list', code: listed.code } };
  if (spec.max !== undefined && listed.names.length > spec.max) return { ok: false, failure: { kind: 'cap', count: listed.names.length } };
  const { policy, snapshot } = spec;
  const dir = spec.dir ?? runsDir();
  const read = spec.readFile ?? defaultReadFile;
  const readMeta = snapshot
    ? (name: string) => snapshot.meta(name, policy.retryBusy)
    : (name: string) => {
      const file = path.join(dir, name, 'meta.json');
      return settleMeta({ tries: 1, outcome: attemptMeta(read, file) }, policy.retryBusy, read, file).outcome;
    };
  const result = { ok: true as const, runs: [] as ScannedRun[], corrupt: 0, busy: [] as { id: string; code: string }[] };
  for (const name of listed.names) {
    const outcome = readMeta(name);
    if (outcome.kind === 'missing') continue;
    if (outcome.kind === 'error') {
      // Toujours tenu après les tentatives, ou erreur inattendue (EISDIR…) : jamais compté comme un « run absent ».
      if (policy.unreadable === 'fail') return { ok: false, failure: { kind: 'unreadable', name, code: outcome.code, message: outcome.message } };
      if (policy.unreadable === 'count') result.busy.push({ id: name, code: outcome.code || outcome.message });
      continue;
    }
    const { meta } = outcome;
    if (meta !== null && (!policy.idMatchesFolder || meta.id === name)) {
      result.runs.push({ name, meta });
      continue;
    }
    if (policy.corrupt === 'fail') return { ok: false, failure: { kind: 'corrupt', name, detail: outcome.detail } };
    if (policy.corrupt === 'count') result.corrupt++;
  }
  return result;
}

/**
 * Raison d'un balayage à échec fermé, sans préfixe : `capText` dit le plafond dépassé (« plus de 5000 runs… »).
 * Une lecture refusée garde son code, un JSON invalide dit « contenu invalide », un meta incomplet « forme invalide ».
 */
export function closedReason(failure: ScanFailure, capText: string): string {
  switch (failure.kind) {
    case 'list':
      return `dossier des runs (${failure.code || 'erreur'})`;
    case 'cap':
      return capText;
    case 'unreadable':
      return `meta.json de ${failure.name} (${failure.code || 'contenu invalide'})`;
    case 'corrupt':
      return `meta.json de ${failure.name} (${failure.detail})`;
  }
}
