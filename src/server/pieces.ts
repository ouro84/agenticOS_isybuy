// Décisions sur les pièces proposées par un run `fournit: pieces` (#77, ADR-0053, D302 à D304) : `pieces.json` du dossier
// du run, dont le serveur est le seul écrivain (comme `reponses.json`, ADR-0010), relu à chaque requête (ADR-0003) et
// revalidé champ par champ (ADR-0015). Les pièces elles-mêmes viennent du `meta.json` (écrit par le worker) ; le serveur
// n'écrit rien dans `sujets/` : une pièce jointe passe par `agenticos sujet attach --url` (launcher, ADR-0044).

import { readFileSync } from 'node:fs';
import { httpUrlProblem } from '../registry/schema.ts';
import { piecesFingerprint, readPieces } from '../runs/pieces.ts';
import type { Piece } from '../runs/pieces.ts';
import { isRecord } from '../runs/proposals.ts';
import { isRunIdShape, runPath, writeJsonAtomic } from '../runs/store.ts';
import type { RunMeta } from '../runs/store.ts';
import { attachableSubject } from '../subjects/store.ts';
import type { Subject } from '../subjects/store.ts';
import type { LaunchResult } from './launcher.ts';
import { stripBom } from '../util/guards.ts';

export const PIECES_FILE = 'pieces.json';
/** Rôle (`fournit`) des actions qui proposent des pièces. */
export const PIECES_ROLE = 'pieces';
/** Pièces d'un sujet affichées sur sa fiche : les 20 plus récentes. */
export const MAX_PENDING_PIECES = 20;
const MAX_MESSAGE = 300;
const PIECE_ID = /^[0-9a-f]{16}$/;
const ISO_TEXT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,9})?Z$/;

export interface PieceDecision { outcome: 'ajoutee' | 'ecartee'; at: string }
export interface PieceDecisions {
  schemaVersion: 1;
  /** Clé = id de pièce. */
  decisions: Record<string, PieceDecision>;
  /** Dernier refus d'une pièce restée à trancher ; retiré au succès ou à l'écart. */
  lastError?: Record<string, string>;
}

export type PieceState = 'a-trancher' | 'ajoutee' | 'ecartee';
export interface PieceView {
  id: string;
  subject: { id: string; title: string | null };
  title: string;
  url: string;
  source: string;
  reason: string | null;
  state: PieceState;
  /** Raison du dernier refus, pour une pièce restée à trancher. */
  message?: string;
}
export interface PiecesView {
  /** Empreinte des pièces du meta.json : le client la renvoie, le serveur la compare (409 `pieces-changed`). */
  fingerprint: string;
  items: PieceView[];
  /** Pièces à trancher et sujets concernés. */
  pending: { pieces: number; subjects: number };
  /** Bloc `pieces` présent mais inexploitable (meta.piecesError). */
  error: string | null;
}

const text = (value: unknown, max: number): string | null => (typeof value === 'string' && value !== '' && value.length <= max ? value : null);

/** Fichier relu : forme stricte, 50 décisions au plus, sinon `null` (donnée synchronisée, donc modifiable). */
export function readPieceDecisions(raw: unknown): PieceDecisions | null {
  if (!isRecord(raw) || raw.schemaVersion !== 1 || !isRecord(raw.decisions)) return null;
  for (const key of Object.keys(raw)) if (key !== 'schemaVersion' && key !== 'decisions' && key !== 'lastError') return null;
  const decisions: Record<string, PieceDecision> = Object.create(null);
  const ids = Object.keys(raw.decisions);
  if (ids.length > 50) return null;
  for (const id of ids) {
    const item = raw.decisions[id];
    if (!PIECE_ID.test(id) || !isRecord(item)) return null;
    if (Object.keys(item).some((key) => key !== 'outcome' && key !== 'at')) return null;
    if (item.outcome !== 'ajoutee' && item.outcome !== 'ecartee') return null;
    if (typeof item.at !== 'string' || !ISO_TEXT.test(item.at) || Number.isNaN(Date.parse(item.at))) return null;
    decisions[id] = { outcome: item.outcome, at: item.at };
  }
  let lastError: Record<string, string> | undefined;
  if (raw.lastError !== undefined) {
    if (!isRecord(raw.lastError)) return null;
    lastError = Object.create(null);
    for (const id of Object.keys(raw.lastError)) {
      const message = text(raw.lastError[id], MAX_MESSAGE);
      if (!PIECE_ID.test(id) || message === null) return null;
      lastError![id] = message;
    }
  }
  return { schemaVersion: 1, decisions, ...(lastError !== undefined && Object.keys(lastError).length > 0 && { lastError }) };
}

export const EMPTY_DECISIONS: PieceDecisions = { schemaVersion: 1, decisions: Object.create(null) };

/**
 * Décisions du run : absent = aucune ; illisible ou invalide = `null` (la route refuse alors d'écrire, les lectures
 * affichent tout à trancher). Jamais d'exception, sauf id mal formé.
 */
export function loadPieceDecisions(runId: string): PieceDecisions | null {
  if (!isRunIdShape(runId)) throw new Error('identifiant de run invalide');
  let content: string;
  try {
    content = readFileSync(runPath(runId, PIECES_FILE), 'utf8');
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT' ? EMPTY_DECISIONS : null;
  }
  try {
    return readPieceDecisions(JSON.parse(stripBom(content)));
  } catch {
    return null;
  }
}

/** Écrit `pieces.json` (le serveur en est le seul écrivain) après revalidation de la forme. */
export function savePieceDecisions(runId: string, file: PieceDecisions): void {
  if (!isRunIdShape(runId)) throw new Error('identifiant de run invalide');
  if (readPieceDecisions(file) === null) throw new Error('décisions invalides : fichier non écrit');
  writeJsonAtomic(runPath(runId, PIECES_FILE), file);
}

/** Rôle lu dans l'instantané du run : donnée modifiable, sert au tri et à l'affichage, jamais à une ligne de commande. */
export function isPiecesRun(meta: Pick<RunMeta, 'action'>): boolean {
  return (meta.action as { provides?: unknown } | null | undefined)?.provides === PIECES_ROLE;
}

/** Pièces du meta.json d'un run `fournit: pieces` (revalidées) ; `null` : pas un tel run, bloc absent ou liste mal formée. */
export function runPiecesOf(meta: Pick<RunMeta, 'action' | 'pieces'>): Piece[] | null {
  if (!isPiecesRun(meta) || meta.pieces === undefined || meta.pieces === null) return null;
  return readPieces(meta.pieces);
}

/**
 * Vue des pièces d'un run. `subjectOf` rend le sujet lisible (instantané du serveur) ou `null`. Une pièce sans décision dont
 * l'URL est déjà dans les `documents` de son sujet (ajoutée à la main depuis) n'est plus à trancher : elle se lit `ajoutee`.
 */
export function piecesViewOf(
  meta: Pick<RunMeta, 'action' | 'pieces' | 'piecesError'>, decisions: PieceDecisions | null, subjectOf: (id: string) => Subject | null,
): PiecesView | null {
  const pieces = runPiecesOf(meta);
  if (pieces === null) return null;
  const file = decisions ?? EMPTY_DECISIONS;
  const items: PieceView[] = pieces.map((piece) => {
    const subject = subjectOf(piece.subject);
    const decided = Object.hasOwn(file.decisions, piece.id) ? file.decisions[piece.id] : undefined;
    let state: PieceState = 'a-trancher';
    if (decided !== undefined) state = decided.outcome === 'ajoutee' ? 'ajoutee' : 'ecartee';
    else if (subject?.documents.some((doc) => doc.url === piece.url)) state = 'ajoutee';
    const message = state === 'a-trancher' && file.lastError !== undefined && Object.hasOwn(file.lastError, piece.id) ? file.lastError[piece.id] : undefined;
    return {
      id: piece.id, subject: { id: piece.subject, title: subject?.title ?? null }, title: piece.title, url: piece.url, source: piece.source,
      reason: piece.reason, state, ...(message !== undefined && { message }),
    };
  });
  const pending = items.filter((item) => item.state === 'a-trancher');
  return {
    fingerprint: piecesFingerprint(pieces), items,
    pending: { pieces: pending.length, subjects: new Set(pending.map((item) => item.subject.id)).size },
    error: typeof meta.piecesError === 'string' ? meta.piecesError : null,
  };
}

export type PieceOutcome = 'ajoutee' | 'ecartee' | 'refusee';
export interface PieceResult { id: string; outcome: PieceOutcome; message?: string }

export interface DecideDeps {
  /** Lance `sujet attach --url` par la porte des lancements ; `busy` : porte pleine. */
  attach: (request: { subjectId: string; url: string; title: string }) => Promise<{ busy: true } | { busy: false; result: LaunchResult }>;
  /** Dossier des sujets (relu à chaque pièce, hors du cache de l'instantané). */
  dir: string;
  now: () => Date;
}

/** Message d'un refus du CLI ou d'un échec de lancement, pour la pièce restée à trancher. */
function refusalMessage(result: Extract<LaunchResult, { ok: false }>): string {
  if (result.status === 422) return (result.reason ?? result.error).slice(0, MAX_MESSAGE);
  return 'Le CLI n’a pas pu ajouter le lien : réessayer dans un instant.';
}

/**
 * Applique un geste sur les pièces d'un run (D302, D304) : les `ecarter` sont écartées, les `joindre` revalidées une à une
 * puis jointes **séquentiellement** par `sujet attach --url`. Une pièce refusée reste à trancher avec son message. `pieces.json`
 * est réécrit après chaque pièce jointe : un arrêt en cours de route ne perd pas ce que le CLI a déjà écrit. Les ids sont
 * supposés contrôlés par l'appelant (connus, non tranchés, sans doublon). `null` : la porte était pleine avant la première
 * pièce (429) ; porte pleine plus loin : les pièces restantes sont refusées avec « réessayer ».
 */
export async function decidePieces(
  runId: string, pieces: readonly Piece[], current: PieceDecisions, joindre: readonly string[], ecarter: readonly string[], deps: DecideDeps,
): Promise<PieceResult[] | null> {
  const byId = new Map(pieces.map((piece) => [piece.id, piece]));
  const decisions: Record<string, PieceDecision> = Object.assign(Object.create(null), current.decisions);
  const lastError: Record<string, string> = Object.assign(Object.create(null), current.lastError ?? {});
  const results: PieceResult[] = [];
  const persist = () => savePieceDecisions(runId, {
    schemaVersion: 1, decisions, ...(Object.keys(lastError).length > 0 && { lastError }),
  });
  for (const id of ecarter) {
    decisions[id] = { outcome: 'ecartee', at: deps.now().toISOString() };
    delete lastError[id];
    results.push({ id, outcome: 'ecartee' });
  }
  if (ecarter.length > 0) persist();
  for (const id of joindre) {
    const piece = byId.get(id)!;
    const refuse = (message: string): void => {
      lastError[id] = message;
      results.push({ id, outcome: 'refusee', message });
    };
    // Revalidation (D304) : URL http(s) sans identifiants, sujet existant, lisible et actif, URL absente des documents relus maintenant.
    const urlProblem = httpUrlProblem(piece.url);
    if (urlProblem !== null) { refuse(`URL refusée : ${urlProblem}`); continue; }
    const found = attachableSubject(piece.subject, deps.dir);
    if (!found.ok) { refuse(found.error.replace(/^--sujet : /, '')); continue; }
    if (found.subject.documents.some((doc) => doc.url === piece.url)) { refuse('URL déjà jointe à ce sujet'); continue; }
    const gated = await deps.attach({ subjectId: piece.subject, url: piece.url, title: piece.title });
    if (gated.busy) {
      if (results.length === 0) return null;
      refuse('Trop de lancements en cours : réessayer dans un instant.');
      continue;
    }
    if (gated.result.ok) {
      decisions[id] = { outcome: 'ajoutee', at: deps.now().toISOString() };
      delete lastError[id];
      results.push({ id, outcome: 'ajoutee' });
      persist();
    } else {
      refuse(refusalMessage(gated.result));
    }
  }
  persist();
  return results;
}

/** Bornes de la lecture des runs précédents d'une action (liens écartés qui ne reviennent pas, D302) : 90 jours, 200 runs. */
export const DECLINED_LOOKBACK_DAYS = 90;
export const DECLINED_LOOKBACK_RUNS = 200;

/**
 * Ids de pièces `ecartee` dans les `pieces.json` des runs précédents de la même action (D302 : un lien écarté ne revient pas).
 * Lecture seule, aucun écrivain nouveau : les plus récents d'abord, 200 runs de l'action au plus, 90 jours au plus ; un run
 * dont le meta.json ou le pieces.json est illisible est sauté. `runNames` : noms des dossiers de `runs/` (le worker les lit).
 * Ne lève jamais.
 */
export function declinedPieceIds(
  actionId: string, selfId: string, runNames: readonly string[], readRunMeta: (id: string) => Pick<RunMeta, 'actionId' | 'createdAt'>,
  now: number = Date.now(),
): Set<string> {
  const declined = new Set<string>();
  const oldest = now - DECLINED_LOOKBACK_DAYS * 86_400_000;
  const shape = new RegExp(`^\\d{8}-\\d{6}-${actionId.replace(/[^a-z0-9-]/gi, '')}-[0-9a-f]{4}$`);
  let seen = 0;
  for (const name of [...runNames].sort().reverse()) {
    if (seen >= DECLINED_LOOKBACK_RUNS) break;
    if (name === selfId || !isRunIdShape(name) || !shape.test(name)) continue;
    try {
      const meta = readRunMeta(name);
      if (meta.actionId !== actionId) continue;
      if (Date.parse(meta.createdAt) < oldest) break;
      seen++;
      const decisions = loadPieceDecisions(name);
      if (decisions === null) continue;
      for (const [id, decision] of Object.entries(decisions.decisions)) if (decision.outcome === 'ecartee') declined.add(id);
    } catch {
      // meta.json ou pieces.json illisible : ce run ne dit rien.
    }
  }
  return declined;
}
