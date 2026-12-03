// Client de la file « À décider » (#41, ADR-0038). Types recopiés du contrat de `src/server/decide.ts` (lot C) : le front
// n'importe rien de src/. Les gestes existants (autoriser, refuser, valider la révision) restent ceux d'`api.ts`, repris ici.

import { acceptRevision, ApiError, authorizeRun, cancelRefusal, decidePieces, fetchRun, refuseRun } from './api.ts';
import type { RunSummary } from './api.ts';

export { acceptRevision, authorizeRun, cancelRefusal, fetchRun, refuseRun };
export { decisionBody } from './refusalModel.ts';

export type DecideKind = 'question' | 'proposition' | 'revision' | 'recette' | 'pieces' | 'brouillon';

/** Ordre des groupes de l'écran. */
export const DECIDE_ORDER: readonly DecideKind[] = ['question', 'proposition', 'revision', 'recette', 'pieces', 'brouillon'];

export interface DecideItem {
  kind: DecideKind;
  /** Run affiché : le dernier de la chaîne pour une révision. */
  run: RunSummary;
  /** Id qui reçoit le geste : racine de la chaîne cible pour une révision, sinon `run.id`. Jamais `run.id` pour un geste de révision. */
  decideOn: string;
  /** `run.endedAt ?? run.createdAt`. */
  waitingSince: string;
  /** Échéance (#47, D323) : date réelle AAAA-MM-JJ lue par le serveur sur le run ; null ou absente sans échéance. */
  echeance?: string | null;
  /** Sujet rattaché (explicite ou déduit) ; null sinon ou ambigu. */
  subject: { id: string; title: string; inferred: boolean } | null;
  /** Question. */
  questions?: { total: number; blocking: number };
  /** Proposition : `tools` = noms MCP complets des propositions accordables. */
  proposals?: { total: number; grantable: number; authorizable: boolean; tools: string[] };
  /** Révision : `checkValidatable(racine) === true` ; sinon « Classer » seul. */
  validatable?: boolean;
  /** Pièces proposées par une collecte (#77, ADR-0053) : pièces à trancher du run et sujets concernés. « Classer » = tout écarter. */
  pieces?: { total: number; subjects: number };
}

export interface DecideQueue {
  items: DecideItem[];
  total: number;
  byKind: Record<DecideKind, number>;
}

const UNREACHABLE = 'Le serveur iZy OS ne répond pas. Vérifier que « agenticos serve » tourne.';

async function failure(res: Response): Promise<ApiError> {
  let message = `Erreur ${res.status}`;
  let runId: string | null = null;
  let runStatus: string | null = null;
  let reason: string | null = null;
  let code: string | null = null;
  try {
    const body: unknown = await res.json();
    if (body && typeof body === 'object') {
      if ('error' in body && typeof body.error === 'string') message = body.error;
      if ('runId' in body && typeof body.runId === 'string') runId = body.runId;
      if ('status' in body && typeof body.status === 'string') runStatus = body.status;
      if ('reason' in body && typeof body.reason === 'string') reason = body.reason;
      if ('code' in body && typeof body.code === 'string') code = body.code;
    }
  } catch {
    // corps non JSON : on garde le code HTTP
  }
  return new ApiError(res.status, message, runId, runStatus, reason, code);
}

/** `GET /api/decide` : la file calculée à la lecture. */
export async function fetchDecide(signal?: AbortSignal): Promise<DecideQueue> {
  let res: Response;
  try {
    res = await fetch('/api/decide', { signal, headers: { Accept: 'application/json' } });
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new ApiError(0, UNREACHABLE);
  }
  if (!res.ok) throw await failure(res);
  return (await res.json()) as DecideQueue;
}

export type RecetteOutcome = 'done' | 'classed';

export interface RecetteAck {
  id: string;
}

async function writeRecette(method: 'POST' | 'DELETE', id: string, outcome?: RecetteOutcome, signal?: AbortSignal): Promise<RecetteAck> {
  let res: Response;
  try {
    res = await fetch(`/api/runs/${encodeURIComponent(id)}/recette`, {
      method,
      signal,
      headers: { Accept: 'application/json', 'X-AgenticOS': '1', ...(method === 'POST' && { 'Content-Type': 'application/json' }) },
      ...(method === 'POST' && { body: JSON.stringify({ outcome }) }),
    });
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new ApiError(0, UNREACHABLE);
  }
  if (!res.ok) throw await failure(res);
  return (await res.json().catch(() => ({ id }))) as RecetteAck;
}

/** « Recette faite » (`done`) ou « Classer » (`classed`). 409 : le run n'a pas le rôle recette, ou n'est pas OK ou PARTIEL. */
export const setRecette = (id: string, outcome: RecetteOutcome, signal?: AbortSignal): Promise<RecetteAck> =>
  writeRecette('POST', id, outcome, signal);

/** Annule la marque `recette` : l'élément revient dans la file. */
export const clearRecette = (id: string, signal?: AbortSignal): Promise<RecetteAck> => writeRecette('DELETE', id, undefined, signal);

export type BrouillonOutcome = 'relu' | 'classe';

async function writeBrouillon(method: 'POST' | 'DELETE', id: string, outcome?: BrouillonOutcome, signal?: AbortSignal): Promise<RecetteAck> {
  let res: Response;
  try {
    res = await fetch(`/api/runs/${encodeURIComponent(id)}/brouillon`, {
      method,
      signal,
      headers: { Accept: 'application/json', 'X-AgenticOS': '1', ...(method === 'POST' && { 'Content-Type': 'application/json' }) },
      ...(method === 'POST' && { body: JSON.stringify({ outcome }) }),
    });
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new ApiError(0, UNREACHABLE);
  }
  if (!res.ok) throw await failure(res);
  return (await res.json().catch(() => ({ id }))) as RecetteAck;
}

/** « Relu » (`relu`) ou « Classer » (`classe`) sur un brouillon (#46, ADR-0052). 409 : le run n'est pas un brouillon, ou n'est pas final. */
export const setBrouillon = (id: string, outcome: BrouillonOutcome, signal?: AbortSignal): Promise<RecetteAck> =>
  writeBrouillon('POST', id, outcome, signal);

/** Annule la marque `brouillon` : l'élément revient dans la file. */
export const clearBrouillon = (id: string, signal?: AbortSignal): Promise<RecetteAck> => writeBrouillon('DELETE', id, undefined, signal);

/** Les appels qu'un lot peut faire, un par geste ; injectés pour tester l'envoi en série. */
export interface BatchApi {
  authorize(id: string, allow: number[], expect: string): Promise<{ id: string }>;
  decide(id: string, outcome: 'refused' | 'accepted'): Promise<unknown>;
  recette(id: string, outcome: RecetteOutcome): Promise<unknown>;
  brouillon(id: string, outcome: BrouillonOutcome): Promise<unknown>;
  /** « Classer » une collecte : tout écarter (`joindre: []`), avec l'empreinte lue au récapitulatif. */
  pieces(id: string, fingerprint: string, ecarter: string[]): Promise<unknown>;
}

export const liveBatchApi: BatchApi = {
  authorize: (id, allow, expect) => authorizeRun(id, allow, expect),
  decide: (id, outcome) => (outcome === 'accepted' ? acceptRevision(id) : refuseRun(id)),
  recette: (id, outcome) => setRecette(id, outcome),
  brouillon: (id, outcome) => setBrouillon(id, outcome),
  pieces: (id, fingerprint, ecarter) => decidePieces(id, { fingerprint, joindre: [], ecarter }),
};
