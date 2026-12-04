// Dépôts et passages d'une routine cloud, relus pour `agenticos run --depot | --passage` (#7, ADR-0056). Un dépôt est
// une donnée venue de claude.ai : chemin déduit des ids (jamais d'un meta.json), forme revalidée, `cr` borné. Un passage
// sans dépôt est décrit par le worker du rapatriement dans le dossier de ce run.

import { statSync } from 'node:fs';
import path from 'node:path';
import { DEDUP_WINDOW_DAYS } from '../autonomy/triggers.ts';
import { MAX_AUTO_SCAN_RUNS, readJsonFile } from '../runs/auto.ts';
import { runIdTime } from '../runs/queue.ts';
import { isRunIdShape, normalizeMeta, runPath, runsDir } from '../runs/store.ts';
import type { RunMeta } from '../runs/store.ts';
import { readdirSync } from 'node:fs';
import { cloudKey, DEPOT_DOC_PATTERN, depotIdTime, isIsoInstant, PASSAGE_SESSION_PATTERN, readCloudPack } from './run-cloud.ts';
import type { CloudPack, RunCloud } from './run-cloud.ts';

/** Dossier du run de rapatriement où `ArtifactData list` dépose la collection `depots` (un fichier `<id>.json` par dépôt). */
export const DEPOTS_DIR = 'depots';
/** Dossier du run de rapatriement où son worker décrit les passages sans dépôt (un fichier `<session>.json` par passage). */
export const PASSAGES_DIR = 'passages';
/** Copie du dépôt ou du passage dans le run rapatrié, écrite avant son worker. */
export const DEPOT_COPY = 'depot.json';
export const DEPOT_CR_MAX_BYTES = 256 * 1024;
/** Taille d'un fichier de dépôt relu : au-delà, il n'est pas analysé (le `cr` seul est borné à 256 Ko). */
export const DEPOT_FILE_MAX_BYTES = 320 * 1024;
const PASSAGE_FILE_MAX_BYTES = 96 * 1024;
const PASSAGE_MESSAGE_MAX = 64 * 1024;
const PASSAGE_MOTIF_MAX = 300;
const DAY_MS = 86_400_000;
/**
 * Âge maximal d'un dépôt rapatrié (ADR-0056) : la fenêtre du ménage de la routine. Plus vieux, il n'est plus relu, bien
 * avant que la fenêtre du doublon (90 jours) ne le laisse revenir comme un run neuf.
 */
export const DEPOT_MAX_AGE_MS = 30 * DAY_MS;

export interface Depot {
  schemaVersion: 1;
  action: string;
  debut: string;
  depose: string;
  /** null : la routine n'a pas trouvé ou pas pu vérifier le paquet (son compte rendu le dit). */
  paquet: CloudPack | null;
  cr: string;
}

export interface Passage {
  schemaVersion: 1;
  action: string;
  session: string;
  creeLe: string;
  /** Statut, heures et lien du journal du passage, ou raison du refus d'un dépôt écarté. */
  message: string;
  /** Présent pour un dépôt écarté (forme, taille, action) : la raison, en une ligne. */
  motif?: string;
}

export type CloudRefKind = 'depot' | 'passage';

/** `<idRapatriement>:<idDépôt>` ou `<idRapatriement>:<idSession>` : forme seule, ou message d'erreur. */
export function parseCloudRef(value: string, kind: CloudRefKind): { runId: string; ref: string } | string {
  const at = value.lastIndexOf(':');
  const flag = `--${kind}`;
  if (at <= 0) return `${flag} : <idRapatriement>:<id> attendu`;
  const runId = value.slice(0, at);
  const ref = value.slice(at + 1);
  if (!isRunIdShape(runId)) return `${flag} : id du run de rapatriement invalide`;
  if (kind === 'depot' && !DEPOT_DOC_PATTERN.test(ref)) return `${flag} : id de dépôt invalide (<action>--<AAAAMMJJTHHMMSSZ> attendu)`;
  if (kind === 'passage' && !PASSAGE_SESSION_PATTERN.test(ref)) return `${flag} : id de session invalide`;
  return { runId, ref };
}

/** Action nommée par un id de dépôt (préfixe avant `--`), ou null. */
export function depotAction(docId: string): string | null {
  return DEPOT_DOC_PATTERN.exec(docId)?.[1] ?? null;
}

export const depotFile = (runId: string, docId: string): string => runPath(runId, path.join(DEPOTS_DIR, `${docId}.json`));
export const passageFile = (runId: string, session: string): string => runPath(runId, path.join(PASSAGES_DIR, `${session}.json`));

const record = (raw: unknown): Record<string, unknown> | null => (typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? raw as Record<string, unknown> : null);

/** Dépôt relu (donnée de claude.ai) : forme stricte, `cr` non vide de 256 Ko au plus, action attendue. Rend la raison d'un refus. */
export function readDepot(raw: unknown, expectedAction: string): Depot | string {
  const value = record(raw);
  if (value === null) return 'dépôt : objet JSON attendu';
  if (value.schemaVersion !== 1) return 'dépôt : schemaVersion 1 attendu';
  if (value.action !== expectedAction) return `dépôt : action ${JSON.stringify(String(value.action).slice(0, 80))} au lieu de ${expectedAction}`;
  if (!isIsoInstant(value.debut)) return 'dépôt : debut absent ou hors forme';
  if (!isIsoInstant(value.depose)) return 'dépôt : depose absent ou hors forme';
  // Paquet introuvable ou altéré : la routine dépose quand même un CR PANNE, paquet à null (ou un de ses champs à null).
  const pack = record(value.paquet);
  const noPack = value.paquet === null || (pack !== null && (pack.construitLe === null || pack.sha256 === null));
  const paquet = noPack ? null : readCloudPack(value.paquet);
  if (!noPack && paquet === null) return 'dépôt : paquet { construitLe, sha256 } hors forme';
  if (typeof value.cr !== 'string' || value.cr.trim() === '') return 'dépôt : cr absent ou vide';
  if (Buffer.byteLength(value.cr, 'utf8') > DEPOT_CR_MAX_BYTES) return `dépôt : cr au-delà de ${DEPOT_CR_MAX_BYTES / 1024} Ko`;
  return { schemaVersion: 1, action: expectedAction, debut: value.debut, depose: value.depose, paquet, cr: value.cr };
}

/** Passage relu (écrit par le worker du rapatriement, donc synchronisé) : forme stricte, message borné. */
export function readPassage(raw: unknown, expectedAction: string, expectedSession: string): Passage | string {
  const value = record(raw);
  if (value === null) return 'passage : objet JSON attendu';
  if (value.schemaVersion !== 1) return 'passage : schemaVersion 1 attendu';
  if (value.action !== expectedAction) return 'passage : autre action';
  if (value.session !== expectedSession) return 'passage : autre session';
  if (!isIsoInstant(value.creeLe)) return 'passage : creeLe absent ou hors forme';
  if (typeof value.message !== 'string' || value.message.length > PASSAGE_MESSAGE_MAX) return 'passage : message absent ou trop long';
  if (value.motif !== undefined && (typeof value.motif !== 'string' || value.motif.trim() === '' || value.motif.length > PASSAGE_MOTIF_MAX)) return 'passage : motif hors forme';
  return {
    schemaVersion: 1, action: expectedAction, session: expectedSession, creeLe: value.creeLe, message: value.message,
    ...(typeof value.motif === 'string' && { motif: value.motif }),
  };
}

/** Lecture JSON bornée en taille (donnée venue de claude.ai ou synchronisée) : le fichier n'est pas analysé au-delà. */
export function readBoundedJson(file: string, maxBytes: number): ReturnType<typeof readJsonFile> {
  try {
    if (statSync(file).size > maxBytes) return { ok: false, missing: false, error: `plus de ${Math.round(maxBytes / 1024)} Ko` };
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code ?? '';
    if (code === 'ENOENT' || code === 'ENOTDIR') return { ok: false, missing: true };
  }
  return readJsonFile(file);
}

export type CloudSource =
  | { kind: 'depot'; cloud: RunCloud; copy: Depot }
  | { kind: 'passage'; cloud: RunCloud; copy: Passage };

/**
 * Relit le dépôt ou le passage désigné, depuis le dossier du run de rapatriement (chemin déduit des ids), et compose le
 * champ `cloud` du run à créer. Rend la raison d'un refus.
 */
export function loadCloudSource(kind: CloudRefKind, runId: string, ref: string, actionId: string, now: number = Date.now()): CloudSource | string {
  if (kind === 'depot') {
    const time = depotIdTime(ref);
    if (time === null) return 'id de dépôt hors forme';
    if (now - time > DEPOT_MAX_AGE_MS) return `dépôt de plus de ${DEPOT_MAX_AGE_MS / DAY_MS} jours`;
  }
  const file = kind === 'depot' ? depotFile(runId, ref) : passageFile(runId, ref);
  const read = readBoundedJson(file, kind === 'depot' ? DEPOT_FILE_MAX_BYTES : PASSAGE_FILE_MAX_BYTES);
  if (!read.ok) return read.missing ? `${kind === 'depot' ? 'dépôt' : 'passage'} introuvable dans le run ${runId}` : `${kind === 'depot' ? 'dépôt' : 'passage'} illisible (${read.error})`;
  if (kind === 'depot') {
    const depot = readDepot(read.value, actionId);
    if (typeof depot === 'string') return depot;
    return { kind, copy: depot, cloud: { depot: ref, debut: depot.debut, depose: depot.depose, paquet: depot.paquet, rapatrieDe: runId } };
  }
  const passage = readPassage(read.value, actionId, ref);
  if (typeof passage === 'string') return passage;
  return { kind, copy: passage, cloud: { passage: ref, debut: passage.creeLe, depose: null, paquet: null, rapatrieDe: runId } };
}

/**
 * Sous le verrou de la file : run déjà rapatrié pour ce dépôt ou ce passage (même action, créé dans les 90 jours, quel que
 * soit son statut). Échec fermé comme ADR-0050 : un dossier ou un meta.json illisible rend `unreadable` et rien ne part.
 */
export function findImported(now: number, actionId: string, key: string, dir: string = runsDir()): { duplicateOf: string | null; unreadable: string | null } {
  const scan = importedCloudKeys(now, dir);
  if (scan.unreadable !== null) return { duplicateOf: null, unreadable: scan.unreadable };
  return { duplicateOf: scan.keys.get(importKey(actionId, key)) ?? null, unreadable: null };
}

/** Clé d'un run rapatrié pour une action : `<action>` et `depot:<id>` ou `passage:<id>`. */
export const importKey = (actionId: string, key: string): string => `${actionId}\n${key}`;

/**
 * Runs rapatriés des 90 derniers jours, par clé (`importKey`), en une lecture de `runs/`. Le worker du rapatriement s'en
 * sert pour ne lancer que le nouveau ; le refus sous le verrou (`findImported`) fait foi. Échec fermé comme ADR-0050.
 */
export function importedCloudKeys(now: number, dir: string = runsDir()): { keys: Map<string, string>; unreadable: string | null } {
  const keys = new Map<string, string>();
  const closed = (reason: string) => ({ keys, unreadable: `runs/ illisible : ${reason}` });
  let names: string[];
  try {
    names = readdirSync(dir).filter(isRunIdShape);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code ?? '';
    if (code !== 'ENOENT') return closed(`dossier des runs (${code || 'erreur'})`);
    names = [];
  }
  const from = now - (DEDUP_WINDOW_DAYS + 1) * DAY_MS;
  names = names.filter((name) => {
    const time = runIdTime(name);
    return time !== null && time >= from;
  });
  if (names.length > MAX_AUTO_SCAN_RUNS) return closed(`plus de ${MAX_AUTO_SCAN_RUNS} runs dans les ${DEDUP_WINDOW_DAYS} derniers jours`);
  for (const name of names) {
    const read = readJsonFile(path.join(dir, name, 'meta.json'));
    if (!read.ok && read.missing) continue;
    if (!read.ok) return closed(`meta.json de ${name} (${read.error})`);
    let meta: RunMeta | null;
    try {
      meta = normalizeMeta(read.value);
    } catch {
      meta = null;
    }
    if (meta === null || meta.id !== name) return closed(`meta.json de ${name} (forme invalide)`);
    if (meta.cloud) keys.set(importKey(meta.actionId, cloudKey(meta.cloud)), name);
  }
  return { keys, unreadable: null };
}
