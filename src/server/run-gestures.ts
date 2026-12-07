// Gestes sur un run (#195) : un id reçu se résout dans l'index, le run est relu par markOrphan (worker mort → ECHEC), le
// contrôle propre au geste s'applique, et le geste rend une issue de domaine. Les routes de app.ts lisent le corps et
// traduisent l'issue en HTTP par `replyOf`, seule traduction : l'ordre des contrôles 404, 503 puis 409 s'écrit ici une
// fois. Ces contrôles sont des refus rapides, sans écriture : le magasin des marques et le CLI restent l'autorité
// (ADR-0010, ADR-0011, ADR-0015).

import { isFinal } from '../runs/status.ts';
import { isForeignHost, isRunIdShape, markOrphan, requestStop } from '../runs/store.ts';
import type { RunMeta } from '../runs/store.ts';
import { isBrouillonRun, isRecetteRun } from './decide.ts';
import { sendOriginOf } from './index.ts';
import type { IndexedRun, RunIndex } from './index.ts';
import type { MarksStore } from './marks.ts';
import { checkDecidable, checkValidatable, decisionMark, targetRootOf, VALIDATION_REASONS } from './view.ts';
import type { QuestionsView, SendIndex } from './view.ts';

/** Pré-filtre des ids : longueur, caractères de contrôle, segments `..` ; la résolution passe uniquement par l'index. */
export const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;
export const MAX_ID_LENGTH = 200;

export function acceptableId(id: string): boolean {
  return id.length > 0 && id.length <= MAX_ID_LENGTH && !CONTROL_CHARS.test(id) && !id.includes('..');
}

/** Code système d'une erreur (EBUSY, EPERM…), sinon « contenu invalide » : jamais son message, qui cite un chemin absolu. */
export const systemCode = (error: unknown) => (error as NodeJS.ErrnoException | null)?.code ?? 'contenu invalide';
/** Run illisible, tel que le navigateur le voit : l'id du run et le code, jamais le chemin du meta.json (revue M3). */
export const unreadableRun = (id: string, error: unknown) => `run illisible : ${id} (${systemCode(error)})`;

export const RUN_NOT_FOUND = 'run introuvable';

/**
 * Issue d'un geste : `done` (200 par défaut, ou 202), `not-found` (404, run absent ou meta.json disparu), `unreadable`
 * (503, meta.json illisible), `conflict` (409, corps propre au geste), `failed` (503, écriture refusée par le magasin).
 */
export type GestureIssue =
  | { kind: 'done'; status?: 200 | 202; body: Record<string, unknown> }
  | { kind: 'not-found' }
  | { kind: 'unreadable'; runId: string; cause: unknown }
  | { kind: 'conflict'; body: Record<string, unknown> }
  | { kind: 'failed'; error: string };

export interface GestureReply {
  status: 200 | 202 | 404 | 409 | 503;
  body: Record<string, unknown>;
}

const NOT_FOUND: GestureIssue = { kind: 'not-found' };

/** Seule traduction d'une issue de geste en réponse HTTP. */
export function replyOf(issue: GestureIssue): GestureReply {
  switch (issue.kind) {
    case 'done': return { status: issue.status ?? 200, body: issue.body };
    case 'not-found': return { status: 404, body: { error: RUN_NOT_FOUND } };
    case 'unreadable': return { status: 503, body: { error: unreadableRun(issue.runId, issue.cause) } };
    case 'conflict': return { status: 409, body: issue.body };
    case 'failed': return { status: 503, body: { error: issue.error } };
  }
}

/**
 * Run désigné par un id reçu : id acceptable, à la forme d'un id de run, présent dans l'index ; null sinon. `shape: false`
 * saute la forme : seule la marque « lu » (`/read`) le fait, comme avant (écart E6 de #132, sans effet aujourd'hui).
 */
export function findRun(index: Pick<RunIndex, 'get'>, id: string, shape = true): IndexedRun | null {
  if (!acceptableId(id) || (shape && !isRunIdShape(id))) return null;
  return index.get(id) ?? null;
}

/** Relecture d'un run avant toute décision : `markOrphan` en production (worker mort → ECHEC). */
export type Reread = (folder: string) => RunMeta;
const rereadByOrphan: Reread = (folder) => markOrphan(folder);

export type Settled = { ok: true; meta: RunMeta } | { ok: false; issue: GestureIssue };

/** Run de l'index relu avant toute décision : meta.json disparu → `not-found`, illisible → `unreadable`. */
export function settleRun(entry: IndexedRun, reread: Reread = rereadByOrphan): Settled {
  try {
    return { ok: true, meta: reread(entry.folder) };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { ok: false, issue: NOT_FOUND };
    return { ok: false, issue: { kind: 'unreadable', runId: entry.folder, cause: error } };
  }
}

export interface RunGestureDeps {
  index: Pick<RunIndex, 'get'> & Partial<Pick<RunIndex, 'chainOf' | 'rootOf' | 'ingest'>>;
  sendIndex: SendIndex;
  marks: Pick<MarksStore, 'decide' | 'accept' | 'recette'> & Partial<Pick<MarksStore, 'brouillon'>>;
  /** Questions servies d'un run (meta.json, sinon CR), comme le détail. */
  questionsOf: (entry: IndexedRun, meta: RunMeta) => QuestionsView | null;
  /** `markOrphan` par défaut. */
  reread?: Reread;
  /** `requestStop` par défaut : crée stop.request, que le worker lit. */
  requestStop?: (folder: string) => 'created' | 'exists';
}

export interface RunGestures {
  /** Refus (`refused`) ou annulation de la marque `decision` (ADR-0015, #29, ADR-0031). */
  decide(id: string, refused: boolean): GestureIssue;
  /** « Valider la révision » sur la racine d'une chaîne cible (ADR-0031). */
  accept(id: string): GestureIssue;
  /** Marque `recette` (ADR-0038) ; null l'annule. */
  recette(id: string, outcome: 'done' | 'classed' | null): GestureIssue;
  /** Marque `brouillon` (#46) ; null l'annule. */
  brouillon(id: string, outcome: 'relu' | 'classe' | null): GestureIssue;
  /** Demande d'arrêt (ADR-0011) : stop.request, jamais meta.json. */
  stop(id: string): GestureIssue;
}

const refusal = (error: string, code: string, reason: string): GestureIssue => ({ kind: 'conflict', body: { error, code, reason } });

export function createRunGestures(deps: RunGestureDeps): RunGestures {
  const { index, sendIndex, marks } = deps;
  const reread = deps.reread ?? rereadByOrphan;
  const stopRequest = deps.requestStop ?? ((folder: string) => requestStop(folder, 'dashboard'));

  /** Préambule commun : id, index, relecture. */
  const resolve = (id: string): { ok: true; entry: IndexedRun; meta: RunMeta } | { ok: false; issue: GestureIssue } => {
    const entry = findRun(index, id);
    if (!entry) return { ok: false, issue: NOT_FOUND };
    const settled = settleRun(entry, reread);
    return settled.ok ? { ok: true, entry, meta: settled.meta } : settled;
  };

  const decide = (id: string, refused: boolean): GestureIssue => {
    const found = resolve(id);
    if (!found.ok) return found.issue;
    const { entry, meta } = found;
    // Racine d'une chaîne cible (ADR-0031) : « Classer » = le refus quel que soit le verdict ; l'annulation retire toute marque.
    // Une validation posée (même sur un run qui n'est pas une racine cible : meta modifié à la main) ne s'écrase pas par un refus.
    if (refused && decisionMark(entry.marks)?.outcome === 'accepted') {
      return refusal('décision impossible', 'already-decided', 'la révision est validée : annuler la validation d’abord');
    }
    const isTargetRoot = sendOriginOf(meta) !== null;
    if (isTargetRoot) {
      if (refused) {
        if (entry.decision?.outcome === 'authorized') {
          return refusal('décision impossible', 'already-authorized', 'une suite autorisée existe déjà pour ce run');
        }
        if ((index.chainOf?.(entry.folder) ?? [entry]).some((run) => run.meta.status === 'EN_COURS')) {
          return refusal('décision impossible', 'running', VALIDATION_REASONS.running!);
        }
      }
    } else if (refused || decisionMark(entry.marks)?.outcome !== 'accepted') {
      // Annuler une validation (marque `accepted`) ne passe jamais par `checkDecidable` : elle ne doit pas rester collée (M3).
      const verdict = checkDecidable(meta, entry.decision ?? null, meta.status === 'A_REPONDRE' ? deps.questionsOf(entry, meta) : null);
      if (!verdict.ok) return refusal('décision impossible', verdict.code, verdict.reason);
    }
    const result = marks.decide(entry.folder, refused);
    if (!result.ok) return { kind: 'failed', error: result.error };
    return { kind: 'done', body: { id: entry.folder, decision: result.decision } };
  };

  const accept = (id: string): GestureIssue => {
    const found = resolve(id);
    if (!found.ok) return found.issue;
    const { entry } = found;
    const root = targetRootOf(entry, sendIndex);
    const verdict = root !== null && root.folder === entry.folder ? checkValidatable(entry, sendIndex) : 'not-a-target';
    if (verdict !== true) return refusal('validation impossible', verdict, VALIDATION_REASONS[verdict] ?? verdict);
    const result = marks.accept(entry.folder);
    if (!result.ok) return { kind: 'failed', error: result.error };
    return { kind: 'done', body: { id: entry.folder, decision: result.decision } };
  };

  const recette = (id: string, outcome: 'done' | 'classed' | null): GestureIssue => {
    const found = resolve(id);
    if (!found.ok) return found.issue;
    const { entry, meta } = found;
    if (!isRecetteRun({ ...entry, meta }, index)) {
      return refusal('recette impossible', 'not-a-recette', 'ce run n’est pas une recette (action sans rôle recette)');
    }
    if (outcome !== null && meta.status !== 'OK' && meta.status !== 'PARTIEL') {
      return refusal('recette impossible', 'not-final', 'la recette ne se marque qu’une fois le run terminé en OK ou PARTIEL');
    }
    const result = marks.recette(entry.folder, outcome);
    if (!result.ok) return { kind: 'failed', error: result.error };
    return { kind: 'done', body: { id: entry.folder, recette: result.recette } };
  };

  const brouillon = (id: string, outcome: 'relu' | 'classe' | null): GestureIssue => {
    const found = resolve(id);
    if (!found.ok) return found.issue;
    const { entry, meta } = found;
    if (!isBrouillonRun({ ...entry, meta }, index)) {
      return refusal('brouillon impossible', 'not-a-brouillon', 'ce run n’est pas un brouillon (action sans rôle brouillon)');
    }
    if (outcome !== null && meta.status !== 'OK' && meta.status !== 'PARTIEL') {
      return refusal('brouillon impossible', 'not-final', 'le brouillon ne se marque qu’une fois le run terminé en OK ou PARTIEL');
    }
    const result = marks.brouillon?.(entry.folder, outcome) ?? { ok: false as const, error: 'marque brouillon indisponible' };
    if (!result.ok) return { kind: 'failed', error: result.error };
    return { kind: 'done', body: { id: entry.folder, brouillon: result.brouillon } };
  };

  const stop = (id: string): GestureIssue => {
    // meta.json disparu ou illisible à l'instant : rien n'est écrit.
    const found = resolve(id);
    if (!found.ok) return found.issue;
    const { entry, meta } = found;
    if (isFinal(meta.status)) {
      index.ingest?.(entry.folder);
      return { kind: 'conflict', body: { error: 'run déjà terminé', status: meta.status } };
    }
    // Run d'une autre machine (runs/ synchronisé) : son worker ne tourne pas ici, aucun stop.request n'est écrit.
    if (isForeignHost(meta)) return { kind: 'conflict', body: { error: 'run d’une autre machine', host: meta.host } };
    let outcome: 'created' | 'exists';
    try {
      outcome = stopRequest(entry.folder);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return NOT_FOUND;
      return { kind: 'failed', error: `demande d’arrêt impossible : ${entry.folder} (${systemCode(error)})` };
    }
    // Rafraîchi tout de suite : `updated` part avec stopRequestedAt, sans attendre le watcher ni le tick.
    index.ingest?.(entry.folder);
    return outcome === 'created'
      ? { kind: 'done', status: 202, body: { id: entry.folder, status: 'requested' } }
      : { kind: 'done', status: 202, body: { id: entry.folder, status: 'already', message: 'arrêt déjà demandé' } };
  };

  return { decide, accept, recette, brouillon, stop };
}
