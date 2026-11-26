// Types de vue partagés de #79 (ADR-0034). Copie des interfaces du contrat : `api.ts` les recevra au lot C1,
// après la fusion de #40 (qui possède `api.ts` en premier). D'ici là, ce fichier évite de toucher `api.ts`.
import type { ActionSummary, ActionsResponse, RunSummary, RunsResponse } from './api.ts';

/** Paramètre principal d'un run, nettoyé et masqué côté serveur (texte brut, jamais passé à claude). */
export interface RunParamPreview {
  /** Nom du paramètre. */
  name: string;
  /** Valeur nettoyée, masquée, 80 points de code au plus (« … » compris si coupée). */
  value: string;
  truncated: boolean;
  /** Autres paramètres retenus, non affichés. */
  others: number;
}

export interface RunsSubjectRef {
  id: string;
  title: string;
  status: 'actif' | 'clos';
}

export interface ActionsJourneyStep {
  id: string;
  label: string;
  /** Nul pour un jalon (étape sans action). */
  actionId: string | null;
}

export interface ActionsJourney {
  id: string;
  label: string;
  provider: string;
  steps: ActionsJourneyStep[];
}

/** `RunSummary` d'un serveur à jour : champs absents d'un ancien serveur. */
export type RunView = RunSummary & {
  paramPreview?: RunParamPreview | null;
  subjectId?: string | null;
  subjectInferred?: boolean;
};

export type ActionView = ActionSummary & { description?: string | null };

export type ActionsResponseView = Omit<ActionsResponse, 'items'> & { items: ActionView[]; journeys?: ActionsJourney[] };

export type RunsResponseView = Omit<RunsResponse, 'items'> & { items: RunView[]; subjects?: RunsSubjectRef[] };
