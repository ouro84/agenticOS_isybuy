// Frise d'un sujet (ADR-0032) : état de chaque étape d'un parcours, repère et étape suivante. Fonction pure : ni
// fichier ni horloge ; le serveur lui passe le parcours résolu, les actions, les runs rattachés, les envois et les
// marques relues d'etapes.json, et en tire la page du sujet et les tuiles de l'accueil.

import { expandStepParams } from '../registry/journeys.ts';
import { questionsParamOf } from '../registry/schema.ts';
import type { Action, Journey, JourneyStep } from '../registry/schema.ts';
import type { SendState } from '../runs/sends.ts';
import type { RunStatus } from '../runs/status.ts';
import type { StepMark } from './marks.ts';
import type { SubjectStatus } from './store.ts';

export type StepState = 'a-faire' | 'en-cours' | 'fait' | 'a-reprendre' | 'sans-objet';
export type StepNote = 'partiel' | 'propositions-a-decider' | 'revision-a-valider'
  | 'propositions-refusees' | 'questions-a-repondre' | 'revision-rouverte' | 'echec' | null;
export type Gesture = 'lancer' | 'formulaire' | 'reprendre' | 'marquer' | 'envoyer' | 'attendre';

export interface TimelineStep {
  id: string; label: string; after: string[];
  kind: 'action' | 'jalon';
  action: { id: string; label: string; questionsOnly: boolean } | null;
  declaredAction: string | null; reason: 'absente' | 'non-lancable' | null;
  state: StepState; note: StepNote;
  /** Ce qui fait foi. */
  ruling:
    | { kind: 'run'; runId: string; status: RunStatus; createdAt: string; endedAt: string | null; queued: boolean }
    | { kind: 'envoi'; originRunId: string; targetRunId: string; latestRunId: string; sendState: SendState }
    | { kind: 'marque'; state: 'fait' | 'sans-objet'; at: string }
    | null;
  /** Marque posée, même si un run plus récent l'emporte. */
  mark: { state: 'fait' | 'sans-objet'; at: string } | null;
  /** Date de l'événement « fait ». */
  doneAt: string | null;
  /** Runs de l'action donnés à cette étape. */
  runs: number;
  launch: { mode: 'direct'; params: Record<string, string> }
    | { mode: 'form'; params: Record<string, string>; missing: string[] } | null;
  replay: { runId: string } | null;
  /** Révision : run qui porte les questions. */
  origin: { runId: string } | null;
}

export interface NextItem { stepId: string; label: string; state: StepState; gesture: Gesture }
export interface TimelineNext {
  anchor: { stepId: string; at: string } | null;
  principal: NextItem | null;
  secondary: NextItem[];
  returns: NextItem[];
  running: string[];
  end: 'complete' | 'end-of-path' | 'closed' | null;
}
export interface Timeline { steps: TimelineStep[]; next: TimelineNext; warnings: string[] }

/** Résumé d'un run rattaché au sujet (index des runs). */
export interface TimelineRun {
  id: string; actionId: string; status: RunStatus; createdAt: string; endedAt: string | null;
  queued: boolean;
  /** `A_VALIDER` dont la marque de décision du run est `refused`. */
  refused: boolean;
  questionsCount: number;
}

/** Envoi dont la racine est un run rattaché au sujet : la chaîne d'une cible de révision (ADR-0031). */
export interface TimelineSend {
  rootId: string; latestRunId: string; originRunId: string; actionId: string;
  createdAt: string; latestCreatedAt: string; latestEndedAt: string | null;
  state: SendState;
}

export interface TimelineInput {
  journey: Journey;
  actions: readonly Action[];
  subject: { title: string; jira: readonly string[]; status: SubjectStatus };
  runs: readonly TimelineRun[];
  sends: readonly TimelineSend[];
  marks: Record<string, StepMark>;
  marksWarnings?: string[];
}

/** Date en millisecondes ; une date illisible vaut -Infinity (la plus ancienne). */
const timeOf = (value: string | null): number => {
  const parsed = value === null ? Number.NaN : Date.parse(value);
  return Number.isNaN(parsed) ? Number.NEGATIVE_INFINITY : parsed;
};

/** Résultat intermédiaire d'une étape, avant la marque. */
interface Verdict {
  state: StepState; note: StepNote; ruling: TimelineStep['ruling'];
  /** createdAt de ce qui fait foi (pour la comparaison avec la marque). */
  rulingAt: number; doneAt: string | null;
}

const NO_VERDICT: Verdict = { state: 'a-faire', note: null, ruling: null, rulingAt: Number.NEGATIVE_INFINITY, doneAt: null };

function verdictOfRun(run: TimelineRun): Verdict {
  const base = { ruling: { kind: 'run', runId: run.id, status: run.status, createdAt: run.createdAt, endedAt: run.endedAt, queued: run.queued } as const, rulingAt: timeOf(run.createdAt) };
  const done = Number.isNaN(Date.parse(run.endedAt ?? '')) ? run.createdAt : run.endedAt;
  switch (run.status) {
    case 'EN_COURS': return { ...base, state: 'en-cours', note: null, doneAt: null };
    case 'OK': return { ...base, state: 'fait', note: null, doneAt: done };
    case 'PARTIEL': return { ...base, state: 'fait', note: 'partiel', doneAt: done };
    case 'A_VALIDER':
      return run.refused
        ? { ...base, state: 'a-reprendre', note: 'propositions-refusees', doneAt: null }
        : { ...base, state: 'fait', note: 'propositions-a-decider', doneAt: done };
    case 'A_REPONDRE': return { ...base, state: 'a-reprendre', note: 'questions-a-repondre', doneAt: null };
    default: return { ...base, state: 'a-reprendre', note: 'echec', doneAt: null };
  }
}

function verdictOfSend(send: TimelineSend): Verdict {
  const done = Number.isNaN(Date.parse(send.latestEndedAt ?? '')) ? send.latestCreatedAt : send.latestEndedAt;
  const base = {
    ruling: { kind: 'envoi', originRunId: send.originRunId, targetRunId: send.rootId, latestRunId: send.latestRunId, sendState: send.state } as const,
    rulingAt: timeOf(send.latestCreatedAt),
  };
  switch (send.state) {
    case 'running': return { ...base, state: 'en-cours', note: null, doneAt: null };
    case 'to-validate': return { ...base, state: 'fait', note: 'revision-a-valider', doneAt: done };
    case 'validated': return { ...base, state: 'fait', note: null, doneAt: done };
    case 'reopened': return { ...base, state: 'a-reprendre', note: 'revision-rouverte', doneAt: null };
  }
}

/** Le plus récent par createdAt ; à date égale, le premier de la liste. */
function latestBy<T>(items: readonly T[], at: (item: T) => string): T | null {
  let best: T | null = null;
  for (const item of items) if (best === null || timeOf(at(item)) > timeOf(at(best))) best = item;
  return best;
}

/** Calcule la frise d'un sujet. Pure. */
export function subjectTimeline(input: TimelineInput): Timeline {
  const { journey, subject } = input;
  const closed = subject.status === 'clos';
  const byAction = new Map(input.actions.map((action) => [action.id, action]));
  const steps = journey.steps;
  const warnings = [...(input.marksWarnings ?? [])];

  // Action lançable de chaque étape ; sinon l'étape est un jalon.
  const actionOf = new Map<string, Action>();
  const reasonOf = new Map<string, 'absente' | 'non-lancable'>();
  for (const step of steps) {
    const declared = step.action ?? step.declaredAction;
    if (declared === undefined) continue;
    const action = byAction.get(declared);
    if (action === undefined) reasonOf.set(step.id, 'absente');
    else if (step.action === undefined || action.runner === 'cloud-trigger') reasonOf.set(step.id, 'non-lancable');
    else actionOf.set(step.id, action);
  }
  const isRevision = (step: JourneyStep) => {
    const action = actionOf.get(step.id);
    return action !== undefined && questionsParamOf(action) !== null;
  };

  // Étape d'un run : la première de la liste dont l'action est celle du run (D63).
  const stepOfAction = new Map<string, string>();
  for (const step of steps) {
    const action = actionOf.get(step.id);
    if (action !== undefined && !stepOfAction.has(action.id)) stepOfAction.set(action.id, step.id);
  }
  const runsOf = new Map<string, TimelineRun[]>();
  for (const run of input.runs) {
    const stepId = stepOfAction.get(run.actionId);
    if (stepId !== undefined) runsOf.set(stepId, [...(runsOf.get(stepId) ?? []), run]);
  }
  const sendsOf = new Map<string, TimelineSend[]>();
  for (const send of input.sends) {
    const stepId = stepOfAction.get(send.actionId);
    if (stepId !== undefined) sendsOf.set(stepId, [...(sendsOf.get(stepId) ?? []), send]);
  }

  // Marques d'étapes inconnues : ignorées, avertissement.
  const known = new Set(steps.map((step) => step.id));
  for (const id of Object.keys(input.marks)) {
    if (!known.has(id)) warnings.push(`marque de l'étape « ${id} » ignorée : étape absente du parcours « ${journey.id} »`);
  }

  // Première passe : jalons et étapes à action ordinaire ; seconde : révisions (qui lisent les runs de leur `after`).
  const verdicts = new Map<string, Verdict>();
  const latestRun = new Map<string, TimelineRun>();
  for (const step of steps) {
    if (isRevision(step)) continue;
    const run = actionOf.has(step.id) ? latestBy(runsOf.get(step.id) ?? [], (candidate) => candidate.createdAt) : null;
    if (run !== null) latestRun.set(step.id, run);
    verdicts.set(step.id, run === null ? NO_VERDICT : verdictOfRun(run));
  }
  const origins = new Map<string, string>();
  for (const step of steps) {
    if (!isRevision(step)) continue;
    const send = latestBy(sendsOf.get(step.id) ?? [], (candidate) => candidate.createdAt);
    verdicts.set(step.id, send === null ? NO_VERDICT : verdictOfSend(send));
    if (send !== null) {
      origins.set(step.id, send.originRunId);
    } else {
      const carriers = step.after.map((id) => latestRun.get(id)).filter((run): run is TimelineRun => run !== undefined && run.questionsCount > 0);
      const origin = latestBy(carriers, (run) => run.createdAt);
      if (origin !== null) origins.set(step.id, origin.id);
    }
  }

  // Marque contre run (D65) : la marque l'emporte seulement si `at` est strictement postérieur à la `createdAt` de ce
  // qui fait foi ; à date égale, le run.
  const timelineSteps: TimelineStep[] = steps.map((step) => {
    const action = actionOf.get(step.id) ?? null;
    const questionsOnly = isRevision(step);
    let verdict: Omit<Verdict, 'rulingAt'> = verdicts.get(step.id) ?? NO_VERDICT;
    const mark = Object.hasOwn(input.marks, step.id) ? input.marks[step.id] : null;
    if (mark !== null && (verdict.ruling === null || timeOf(mark.at) > (verdicts.get(step.id) ?? NO_VERDICT).rulingAt)) {
      verdict = {
        state: mark.state, note: null, ruling: { kind: 'marque', state: mark.state, at: mark.at },
        doneAt: mark.state === 'fait' ? mark.at : null,
      };
    }
    const run = latestRun.get(step.id) ?? null;
    const prefill = action !== null && !questionsOnly ? expandStepParams(step, subject) : null;
    let launch: TimelineStep['launch'] = null;
    if (prefill !== null && action !== null && !closed) {
      const missing = action.params
        .filter((param) => param.required && param.default === undefined && (Object.hasOwn(prefill, param.name) ? prefill[param.name] : '').trim() === '')
        .map((param) => param.name);
      launch = missing.length > 0 ? { mode: 'form', params: prefill, missing } : { mode: 'direct', params: prefill };
    }
    const finished = run !== null && run.status !== 'EN_COURS' && !run.queued;
    return {
      id: step.id, label: step.label, after: [...step.after],
      kind: action === null ? 'jalon' : 'action',
      action: action === null ? null : { id: action.id, label: action.label, questionsOnly },
      // Non nul seulement pour un jalon issu d'une action déclarée absente ou non lançable (sens de #36).
      declaredAction: reasonOf.has(step.id) ? (step.declaredAction ?? step.action ?? null) : null,
      reason: reasonOf.get(step.id) ?? null,
      state: verdict.state, note: verdict.note, ruling: verdict.ruling,
      mark: mark === null ? null : { state: mark.state, at: mark.at },
      doneAt: verdict.doneAt,
      runs: (runsOf.get(step.id) ?? []).length,
      launch,
      replay: !closed && finished && !questionsOnly ? { runId: run.id } : null,
      origin: origins.has(step.id) ? { runId: origins.get(step.id)! } : null,
    };
  });

  return { steps: timelineSteps, next: computeNext(timelineSteps, closed), warnings };
}

/** Geste proposé pour une étape (D66). */
function gestureOf(step: TimelineStep): Gesture {
  if (step.state === 'en-cours') return 'attendre';
  if (step.action?.questionsOnly) return 'envoyer';
  if (step.kind === 'jalon') return 'marquer';
  if (step.state === 'a-reprendre') return 'reprendre';
  return step.launch?.mode === 'form' ? 'formulaire' : 'lancer';
}

const itemOf = (step: TimelineStep): NextItem => ({ stepId: step.id, label: step.label, state: step.state, gesture: gestureOf(step) });

/** Repère, étape principale, secondaires et retours (D66). */
function computeNext(steps: readonly TimelineStep[], closed: boolean): TimelineNext {
  const successors = (index: number): number[] => steps.flatMap((step, i) => (step.after.includes(steps[index].id) ? [i] : []));

  // Repère : l'étape à l'état fait dont l'événement est le plus récent ; à date égale, la plus loin dans la liste.
  let anchor = -1;
  steps.forEach((step, index) => {
    if (step.state !== 'fait') return;
    if (anchor === -1 || timeOf(step.doneAt) >= timeOf(steps[anchor].doneAt)) anchor = index;
  });

  const running = steps.filter((step) => step.state === 'en-cours').map((step) => step.id);
  const anchorOut = anchor === -1 ? null : { stepId: steps[anchor].id, at: steps[anchor].doneAt as string };
  if (closed) return { anchor: anchorOut, principal: null, secondary: [], returns: [], running, end: 'closed' };

  // Parcours en avant : candidats dans l'ordre de la liste, jamais en arrière, donc fini même avec des cycles.
  const candidate = new Array<boolean>(steps.length).fill(false);
  if (anchor === -1) candidate[0] = steps.length > 0;
  else for (const index of successors(anchor)) if (index > anchor) candidate[index] = true;
  const proposed: number[] = [];
  for (let index = 0; index < steps.length; index++) {
    if (!candidate[index]) continue;
    const step = steps[index];
    const noOrigin = step.action?.questionsOnly === true && step.state === 'a-faire' && step.origin === null;
    if (step.state === 'sans-objet' || step.state === 'fait' || noOrigin) {
      for (const next of successors(index)) if (next > index) candidate[next] = true;
    } else {
      proposed.push(index);
    }
  }

  const returns = anchor === -1 ? [] : successors(anchor).filter((index) => index <= anchor && steps[index].state !== 'sans-objet').map((index) => itemOf(steps[index]));
  const items = proposed.map((index) => itemOf(steps[index]));
  const principal = items[0] ?? null;
  let end: TimelineNext['end'] = null;
  if (principal === null) end = steps.every((step) => step.state === 'fait' || step.state === 'sans-objet') ? 'complete' : 'end-of-path';
  return { anchor: anchorOut, principal, secondary: items.slice(1), returns, running, end };
}
