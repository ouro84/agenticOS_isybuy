// « À reprendre » et étape courante d'un sujet (ADR-0033, D76 et D94) pour les filtres de la liste. Fonctions pures :
// ni fichier ni horloge ; le serveur passe les runs rattachés, les drapeaux d'envoi calculés une fois par requête
// (`inboxFlagsOf`) et la frise. Rien n'est écrit.

import type { RunStatus } from '../runs/status.ts';
import type { StepState, Timeline } from './timeline.ts';
import type { SubjectStatus } from './store.ts';

export interface CurrentStep {
  stepId: string;
  label: string;
  state: StepState;
  via: 'principal' | 'en-cours' | 'repere';
}

export type ResumeReason = 'questions' | 'propositions' | 'revision' | 'echec';

export interface ResumeItem {
  reason: ResumeReason;
  runId: string;
  stepId: string | null;
  /** Libellé de l'étape de la frise, null hors parcours. */
  stepLabel: string | null;
  /** Libellé de l'action du run (repli quand `stepLabel` est null). */
  actionLabel: string;
  status: RunStatus;
  /** Questions ouvertes, propositions ; 1 pour `revision` et `echec`. */
  count: number;
}

export interface ResumeRun {
  id: string;
  actionId: string;
  actionLabel: string;
  status: RunStatus;
  createdAt: string;
  childrenCount: number;
  questionsCount: number;
  proposalsCount: number;
  /** `RunSummary.decision` non nul. */
  decided: boolean;
}

/** Même forme que `InboxFlags` (src/server/view.ts) : le calcul ne dépend pas du serveur. */
export interface ResumeFlags { locked?: boolean; openQuestions?: number; targetPending?: boolean }

export interface ResumeInput {
  status: SubjectStatus;
  /** Tous les runs rattachés, plus récent d'abord. */
  runs: readonly ResumeRun[];
  flags: ReadonlyMap<string, ResumeFlags>;
  /** Pour `stepId` et l'exclusion par marque ; null si le parcours est inconnu. */
  timeline: Timeline | null;
}

export const MAX_RESUME_ITEMS = 20;

/** Date en millisecondes ; une date illisible vaut -Infinity (la plus ancienne), jamais NaN. */
const timeOf = (value: string): number => {
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? Number.NEGATIVE_INFINITY : parsed;
};

/** Plus récent d'abord ; l'égalité est laissée à l'ordre d'entrée (tri stable). */
const newestFirst = (a: ResumeRun, b: ResumeRun): number => {
  const ta = timeOf(a.createdAt);
  const tb = timeOf(b.createdAt);
  return ta === tb ? 0 : ta > tb ? -1 : 1;
};

const FAILED: ReadonlySet<RunStatus> = new Set<RunStatus>(['ECHEC', 'PANNE', 'TIMEOUT']);

/** Ce qu'il y a à reprendre sur un sujet (D94). Pure. */
export function subjectResume(input: ResumeInput): ResumeItem[] {
  // Un sujet clos est figé (ADR-0032).
  if (input.status === 'clos') return [];

  // Étape d'un run : la première de la frise dont l'action résolue est celle du run (D63).
  const stepOfAction = new Map<string, Timeline['steps'][number]>();
  for (const step of input.timeline?.steps ?? []) {
    if (step.action !== null && !stepOfAction.has(step.action.id)) stepOfAction.set(step.action.id, step);
  }

  const runs = [...input.runs].sort(newestFirst);

  // Le plus récent run de chaque action (premier de l'ordre à égalité) : un rejeu ou une suite le remplace, même en cours.
  const latestOfAction = new Map<string, ResumeRun>();
  for (const run of runs) if (!latestOfAction.has(run.actionId)) latestOfAction.set(run.actionId, run);

  const items: ResumeItem[] = [];
  for (const run of runs) {
    if (items.length >= MAX_RESUME_ITEMS) break;
    const step = stepOfAction.get(run.actionId) ?? null;
    const flag = input.flags.get(run.id);
    const item = (reason: ResumeReason, count: number): ResumeItem => ({
      reason, runId: run.id, stepId: step?.id ?? null, stepLabel: step?.label ?? null,
      actionLabel: run.actionLabel, status: run.status, count,
    });
    const open = run.decided || run.childrenCount > 0 ? 0 : 1;

    // Règle `awaitsAnswer` de la boîte CR (ADR-0025), origine non verrouillée par un envoi.
    const questions = flag?.openQuestions ?? run.questionsCount;
    if (run.status === 'A_REPONDRE' && open === 1 && flag?.locked !== true && questions > 0) items.push(item('questions', questions));

    // Règle `awaitsDecision`.
    if (run.status === 'A_VALIDER' && open === 1 && run.proposalsCount > 0) items.push(item('propositions', run.proposalsCount));

    // Dernier run d'une chaîne cible dont la racine attend Valider ou Classer (ADR-0031).
    if (flag?.targetPending === true) items.push(item('revision', 1));

    // Échec sans rejeu, sauf si l'étape qui reçoit l'action a pour ruling une marque.
    if (FAILED.has(run.status) && run.childrenCount === 0 && latestOfAction.get(run.actionId) === run && step?.ruling?.kind !== 'marque') {
      items.push(item('echec', 1));
    }
  }
  return items.slice(0, MAX_RESUME_ITEMS);
}

/** Là où en est le sujet, d'après le bloc `next` de la frise (ADR-0032). Pure. */
export function currentStepOf(timeline: Timeline | null): CurrentStep | null {
  if (timeline === null) return null;
  const { next, steps } = timeline;
  if (next.principal !== null) {
    return { stepId: next.principal.stepId, label: next.principal.label, state: next.principal.state, via: 'principal' };
  }
  const running = steps.find((step) => next.running.includes(step.id));
  if (running !== undefined) return { stepId: running.id, label: running.label, state: running.state, via: 'en-cours' };
  if (next.anchor !== null) {
    const anchorId = next.anchor.stepId;
    const anchor = steps.find((step) => step.id === anchorId);
    if (anchor !== undefined) return { stepId: anchor.id, label: anchor.label, state: anchor.state, via: 'repere' };
  }
  return null;
}
