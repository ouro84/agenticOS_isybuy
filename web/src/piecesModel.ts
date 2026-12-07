// Modèle des pièces proposées par la collecte du contexte (#77, ADR-0053, D302) : logique pure, sans React. Lignes, sélection,
// libellé du bouton unique, application des résultats du serveur, trace du bilan. Le composant (PiecesPanel.tsx) ne fait que
// les rendre ; l'appel `POST /api/runs/:id/pieces` est dans api.ts.

import type { PendingPiece, PieceItem, PieceResult, PieceState } from './api.ts';
import { launchFailure } from './launchOutcome.ts';

const NBSP = '\u00a0';

/** Une ligne affichée : la pièce du serveur, plus ce que le geste en cours ou le dernier geste en a appris. */
export interface PieceRow {
  id: string;
  subject: { id: string; title: string | null };
  title: string;
  url: string;
  source: string;
  reason: string | null;
  state: PieceState;
  /** Raison d'un refus : la pièce reste à trancher. */
  message?: string;
  /** Heure de la décision, connue seulement pour un geste pris depuis cet écran. */
  at?: string;
}

/** Sort d'une pièce vu par l'écran : `erreur` est une pièce restée à trancher après un refus. */
export type RowState = 'a-trancher' | 'ajoutee' | 'ecartee' | 'erreur';

export const rowState = (row: PieceRow): RowState => (row.state === 'a-trancher' && row.message ? 'erreur' : row.state);

/** Reste à trancher : jamais décidée, ou refusée. */
export const isPending = (row: PieceRow): boolean => row.state === 'a-trancher';

export const rowsOfItems = (items: readonly PieceItem[]): PieceRow[] =>
  items.map((item) => ({
    id: item.id, subject: item.subject, title: item.title, url: item.url, source: item.source, reason: item.reason, state: item.state,
    ...(item.message !== undefined && { message: item.message }),
  }));

/** Pièces à trancher de la fiche d'un sujet, en lignes ; `subject` est le sujet de la fiche (le serveur ne le répète pas). */
export const rowsOfPending = (pieces: readonly PendingPiece[], subject: { id: string; title: string | null }): PieceRow[] =>
  pieces.map((piece) => ({
    id: piece.id, subject, title: piece.title, url: piece.url, source: piece.source, reason: piece.reason, state: 'a-trancher' as const,
    ...(piece.message !== undefined && { message: piece.message }),
  }));

/** Ce qu'un geste a appris d'une pièce, gardé tant que le serveur ne l'a pas relu. */
export interface LocalOutcome {
  state: PieceState;
  message?: string;
  at?: string;
}

/**
 * Lignes affichées : l'état du serveur fait foi dès qu'il a tranché la pièce ; tant qu'il la dit « à trancher », ce que le
 * dernier geste a rendu (jointe, écartée, refusée avec sa raison) passe devant, le temps que la relecture arrive.
 */
export function mergeRows(rows: readonly PieceRow[], local: Readonly<Record<string, LocalOutcome>>): PieceRow[] {
  return rows.map((row) => {
    const mine = Object.hasOwn(local, row.id) ? local[row.id] : undefined;
    if (!mine) return row;
    if (row.state !== 'a-trancher') return mine.at !== undefined && row.at === undefined ? { ...row, at: mine.at } : row;
    const { message: _old, ...rest } = row;
    return { ...rest, state: mine.state, ...(mine.message !== undefined && { message: mine.message }), ...(mine.at !== undefined && { at: mine.at }) };
  });
}

/** Résultats du serveur, pièce par pièce, au format gardé par l'écran ; `now` est l'heure du geste. */
export function outcomesOf(results: readonly PieceResult[], now: string): Record<string, LocalOutcome> {
  const out: Record<string, LocalOutcome> = {};
  for (const result of results) {
    out[result.id] = result.outcome === 'refusee'
      ? { state: 'a-trancher', message: result.message ?? 'Refusée.' }
      : { state: result.outcome, at: now };
  }
  return out;
}

// --- Regroupement et sélection ----------------------------------------------------------------------------------

export interface PieceGroup {
  subject: { id: string; title: string | null };
  rows: PieceRow[];
}

/** Un groupe par sujet, dans l'ordre de première apparition ; l'ordre des pièces est conservé. */
export function groupBySubject(rows: readonly PieceRow[]): PieceGroup[] {
  const groups = new Map<string, PieceGroup>();
  for (const row of rows) {
    const group = groups.get(row.subject.id);
    if (group) group.rows.push(row);
    else groups.set(row.subject.id, { subject: row.subject, rows: [row] });
  }
  return [...groups.values()];
}

export const subjectLabel = (subject: { id: string; title: string | null }): string => subject.title?.trim() || subject.id;

/** Cases cochées qui portent encore sur une pièce à trancher (une pièce décidée ou disparue ne reste pas cochée). */
export function keepChecked(rows: readonly PieceRow[], checked: ReadonlySet<string>): Set<string> {
  const pending = new Set(rows.filter(isPending).map((row) => row.id));
  return new Set([...checked].filter((id) => pending.has(id)));
}

/** État de la case d'un groupe, sur ses seules pièces à trancher ; `empty` : rien à cocher. */
export function groupCheckState(rows: readonly PieceRow[], checked: ReadonlySet<string>): 'none' | 'some' | 'all' | 'empty' {
  const pending = rows.filter(isPending);
  if (pending.length === 0) return 'empty';
  const n = pending.filter((row) => checked.has(row.id)).length;
  return n === 0 ? 'none' : n === pending.length ? 'all' : 'some';
}

/** Coche ou décoche les pièces à trancher d'un groupe : tout coché devient décoché, sinon tout se coche. */
export function toggleRows(rows: readonly PieceRow[], checked: ReadonlySet<string>): Set<string> {
  const next = new Set(checked);
  const all = groupCheckState(rows, checked) === 'all';
  for (const row of rows.filter(isPending)) {
    if (all) next.delete(row.id);
    else next.add(row.id);
  }
  return next;
}

/** Le geste unique : ce qui part au serveur. Les cochées se joignent, les autres pièces à trancher s'écartent. */
export function planGesture(rows: readonly PieceRow[], checked: ReadonlySet<string>): { joindre: string[]; ecarter: string[] } {
  const pending = rows.filter(isPending);
  return {
    joindre: pending.filter((row) => checked.has(row.id)).map((row) => row.id),
    ecarter: pending.filter((row) => !checked.has(row.id)).map((row) => row.id),
  };
}

const many = (n: number, one: string, other: string): string => `${n}${NBSP}${n > 1 ? other : one}`;

/** Bouton unique, qui dit son effet : « Joindre 3 · écarter 2 », « Joindre 3 » si tout est coché, « Tout écarter (5) » sans coche. */
export function gestureLabel(joindre: number, ecarter: number): string {
  if (joindre === 0) return `Tout écarter (${ecarter})`;
  if (ecarter === 0) return `Joindre ${joindre}`;
  return `Joindre ${joindre} · écarter ${ecarter}`;
}

/** Barre : « 3 cochées » et, en plus petit, « sur 5 à trancher : les autres seront écartées ». */
export function barText(joindre: number, ecarter: number): { count: string; detail: string } {
  const total = joindre + ecarter;
  const count = joindre === 0 ? 'Rien de coché' : many(joindre, 'cochée', 'cochées');
  if (ecarter === 0) return { count, detail: `sur ${total} à trancher` };
  return { count, detail: `sur ${total} à trancher : ${joindre === 0 ? 'toutes seront écartées' : 'les autres seront écartées'}` };
}

// --- Bilan ------------------------------------------------------------------------------------------------------

export interface Tally {
  /** Liens joints, par sujet, dans l'ordre du premier lien joint. */
  joined: { subject: { id: string; title: string | null }; n: number }[];
  discarded: number;
  refused: number;
}

/** Compte les résultats d'un geste ; `rows` donne le sujet de chaque pièce. */
export function tally(results: readonly PieceResult[], rows: readonly PieceRow[]): Tally {
  const byId = new Map(rows.map((row) => [row.id, row]));
  const joined = new Map<string, { subject: { id: string; title: string | null }; n: number }>();
  let discarded = 0;
  let refused = 0;
  for (const result of results) {
    if (result.outcome === 'ecartee') discarded += 1;
    else if (result.outcome === 'refusee') refused += 1;
    else {
      const subject = byId.get(result.id)?.subject ?? { id: '?', title: null };
      const entry = joined.get(subject.id);
      if (entry) entry.n += 1;
      else joined.set(subject.id, { subject, n: 1 });
    }
  }
  return { joined: [...joined.values()], discarded, refused };
}

/** Segments du bilan : « 2 liens joints à », puis le sujet (rendu en lien), « 2 écartés », « 1 refusé ». */
export type TraceSegment = { kind: 'joined'; lead: string; subject: { id: string; title: string | null } } | { kind: 'text'; text: string };

export function traceSegments(t: Tally): TraceSegment[] {
  const out: TraceSegment[] = [];
  for (const entry of t.joined) out.push({ kind: 'joined', lead: `${many(entry.n, 'lien joint', 'liens joints')} à `, subject: entry.subject });
  if (t.discarded > 0) out.push({ kind: 'text', text: many(t.discarded, 'écarté', 'écartés') });
  if (t.refused > 0) out.push({ kind: 'text', text: many(t.refused, 'refusé', 'refusés') });
  return out;
}

/** Bilan en texte brut (lecteur d'écran, trace de « À décider ») : « 2 liens joints à Pointage, 2 écartés, 1 refusé. » */
export function traceText(t: Tally): string {
  const parts = traceSegments(t).map((seg) => (seg.kind === 'joined' ? `${seg.lead}${subjectLabel(seg.subject)}` : seg.text));
  return parts.length === 0 ? 'Rien à signaler.' : `${parts.join(', ')}.`;
}

// --- Messages ---------------------------------------------------------------------------------------------------

/** Message d'une erreur du geste : le 409 `pieces-changed` invite à recharger. */
export function gestureError(status: number, code: string | null, message: string): string {
  if (isStaleGesture(status, code)) return 'La liste a changé : rechargée, refaire le tri.';
  // Porte pleine (429) : phrase du geste dans l'issue d'un lancement (launchOutcome.ts, #200).
  return launchFailure({ status, code, message }, 'pieces').message;
}

/** Réponses qui disent que la liste affichée n'est plus celle du serveur : relire, puis refaire le tri. */
export function isStaleGesture(status: number, code: string | null): boolean {
  return (status === 409 && (code === 'pieces-changed' || code === 'no-pieces')) || (status === 422 && (code === 'already-decided' || code === 'unknown-piece'));
}


/** « Ajoutée · 09:12 » ; sans heure connue (geste pris ailleurs), le mot seul. */
export function stateLabel(state: RowState, at: string | undefined, hm: (time: number) => string): string {
  const word = state === 'ajoutee' ? 'Ajoutée' : state === 'ecartee' ? 'Écartée' : state === 'erreur' ? 'Refusée' : '';
  const time = at === undefined ? NaN : Date.parse(at);
  return Number.isFinite(time) && (state === 'ajoutee' || state === 'ecartee') ? `${word} · ${hm(time)}` : word;
}

/** En-tête d'un lot de pièces : le nombre (en gros) et l'unité « liens · 3 sujets · 2 tranchés ». */
export function piecesUnit(rows: readonly PieceRow[]): { count: number; unit: string } {
  const subjects = new Set(rows.map((row) => row.subject.id)).size;
  const decided = rows.filter((row) => !isPending(row)).length;
  const parts = [rows.length > 1 ? 'liens' : 'lien', many(subjects, 'sujet', 'sujets')];
  if (decided > 0) parts.push(many(decided, 'tranché', 'tranchés'));
  return { count: rows.length, unit: parts.join(' · ') };
}

/** Lien externe d'une pièce : seulement http ou https (le serveur l'a déjà revalidé ; la donnée reste relue du disque). */
export function safeHref(url: string): string | null {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.href : null;
  } catch {
    return null;
  }
}

/** Puce « 5 pièces · 3 sujets » de la ligne de « À décider ». */
export const piecesChip = (pieces: { total: number; subjects: number }): string =>
  `${many(pieces.total, 'pièce', 'pièces')} · ${many(pieces.subjects, 'sujet', 'sujets')}`;

/** Une collecte en cours : « Collecte en cours depuis 2 min ». */
export function collectElapsed(since: string | null, now: number): string {
  const start = since === null ? NaN : Date.parse(since);
  if (!Number.isFinite(start)) return 'Collecte en cours';
  const minutes = Math.floor(Math.max(0, now - start) / 60_000);
  return minutes < 1 ? 'Collecte en cours depuis moins d’une minute' : `Collecte en cours depuis ${minutes}${NBSP}min`;
}

/** Pièces de la fiche regroupées par run (un geste, donc une requête, par empreinte), le run le plus récent d'abord. */
export interface RunPieces {
  runId: string;
  createdAt: string;
  fingerprint: string;
  rows: PieceRow[];
}

export function groupPendingByRun(pieces: readonly PendingPiece[], subject: { id: string; title: string | null }): RunPieces[] {
  const runs = new Map<string, RunPieces>();
  for (const piece of pieces) {
    const known = runs.get(piece.runId);
    if (known) known.rows.push(...rowsOfPending([piece], subject));
    else runs.set(piece.runId, { runId: piece.runId, createdAt: piece.runCreatedAt, fingerprint: piece.fingerprint, rows: rowsOfPending([piece], subject) });
  }
  return [...runs.values()].sort((a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0));
}
