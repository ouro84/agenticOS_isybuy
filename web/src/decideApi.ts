// Client de la file « À décider » (#41, ADR-0038). Types recopiés du contrat de `src/server/decide.ts` (lot C) : le front
// n'importe rien de src/. Les gestes existants (autoriser, refuser, valider la révision) restent ceux d'`api.ts`, repris ici.

import { acceptRevision, authorizeRun, cancelRefusal, decidePieces, fetchRun, refuseRun } from './api.ts';
import type { RunSummary } from './api.ts';
import { defaultTransport as http } from './transport.ts';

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

/** `GET /api/decide` : la file calculée à la lecture. */
export const fetchDecide = (signal?: AbortSignal): Promise<DecideQueue> => http.json<DecideQueue>('GET', '/api/decide', { signal });

export type RecetteOutcome = 'done' | 'classed';

export interface RecetteAck {
  id: string;
}

async function writeRecette(method: 'POST' | 'DELETE', id: string, outcome?: RecetteOutcome, signal?: AbortSignal): Promise<RecetteAck> {
  const res = await http.request(method, `/api/runs/${encodeURIComponent(id)}/recette`, { signal, ...(method === 'POST' && { body: { outcome } }) });
  return (await res.json().catch(() => ({ id }))) as RecetteAck;
}

/** « Recette faite » (`done`) ou « Classer » (`classed`). 409 : le run n'a pas le rôle recette, ou n'est pas OK ou PARTIEL. */
export const setRecette = (id: string, outcome: RecetteOutcome, signal?: AbortSignal): Promise<RecetteAck> =>
  writeRecette('POST', id, outcome, signal);

/** Annule la marque `recette` : l'élément revient dans la file. */
export const clearRecette = (id: string, signal?: AbortSignal): Promise<RecetteAck> => writeRecette('DELETE', id, undefined, signal);

export type BrouillonOutcome = 'relu' | 'classe';

async function writeBrouillon(method: 'POST' | 'DELETE', id: string, outcome?: BrouillonOutcome, signal?: AbortSignal): Promise<RecetteAck> {
  const res = await http.request(method, `/api/runs/${encodeURIComponent(id)}/brouillon`, { signal, ...(method === 'POST' && { body: { outcome } }) });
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
