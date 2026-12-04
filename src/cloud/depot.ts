// Dépôts et passages d'une routine cloud, relus pour `agenticos run --depot | --passage` (#7, ADR-0056). Un dépôt est
// une donnée venue de claude.ai : chemin déduit des ids (jamais d'un meta.json), forme revalidée, `cr` borné. Un passage
// sans dépôt est décrit par le worker du rapatriement dans le dossier de ce run.

import { readdirSync } from 'node:fs';
import path from 'node:path';
import { DEDUP_WINDOW_DAYS } from '../autonomy/triggers.ts';
import { MAX_AUTO_SCAN_RUNS, readJsonFile } from '../runs/auto.ts';
import { runIdTime } from '../runs/queue.ts';
import { isRunIdShape, normalizeMeta, runPath, runsDir } from '../runs/store.ts';
import type { RunMeta } from '../runs/store.ts';
import { cloudKey, DEPOT_DOC_PATTERN, isIsoInstant, PASSAGE_SESSION_PATTERN, readCloudPack } from './run-cloud.ts';
import type { CloudPack, RunCloud } from './run-cloud.ts';

/** Dossier du run de rapatriement où `ArtifactData list` dépose la collection `depots` (un fichier `<id>.json` par dépôt). */
export const DEPOTS_DIR = 'depots';
/** Dossier du run de rapatriement où son worker décrit les passages sans dépôt (un fichier `<session>.json` par passage). */
export const PASSAGES_DIR = 'passages';
/** Copie du dépôt ou du passage dans le run rapatrié, écrite avant son worker. */
export const DEPOT_COPY = 'depot.json';
export const DEPOT_CR_MAX_BYTES = 256 * 1024;
const PASSAGE_MESSAGE_MAX = 64 * 1024;
const DAY_MS = 86_400_000;

export interface Depot {
  schemaVersion: 1;
  action: string;
  debut: string;
  depose: string;
  paquet: CloudPack;
  cr: string;
}

export interface Passage {
  schemaVersion: 1;
  action: string;
  session: string;
  creeLe: string;
  /** Message final du journal du passage (vide s'il n'en a pas). */
  message: string;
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
  const paquet = readCloudPack(value.paquet);
  if (paquet === null) return 'dépôt : paquet { construitLe, sha256 } absent ou hors forme';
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
  return { schemaVersion: 1, action: expectedAction, session: expectedSession, creeLe: value.creeLe, message: value.message };
}

export type CloudSource =
  | { kind: 'depot'; cloud: RunCloud; copy: Depot }
  | { kind: 'passage'; cloud: RunCloud; copy: Passage };

/**
 * Relit le dépôt ou le passage désigné, depuis le dossier du run de rapatriement (chemin déduit des ids), et compose le
 * champ `cloud` du run à créer. Rend la raison d'un refus.
 */
export function loadCloudSource(kind: CloudRefKind, runId: string, ref: string, actionId: string): CloudSource | string {
  const file = kind === 'depot' ? depotFile(runId, ref) : passageFile(runId, ref);
  const read = readJsonFile(file);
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
  const closed = (reason: string) => ({ duplicateOf: null, unreadable: `runs/ illisible : ${reason}` });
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
    if (meta.actionId === actionId && meta.cloud && cloudKey(meta.cloud) === key) return { duplicateOf: name, unreadable: null };
  }
  return { duplicateOf: null, unreadable: null };
}
