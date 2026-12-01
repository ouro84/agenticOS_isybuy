// Règles de l'échelle d'autonomie (issue #44, ADR-0047). Pur : aucune lecture de disque, aucune horloge.
// Le worker (fin de run) et `agenticos continue --auto` (qui fait foi) appellent la même fonction `autoGesture`.

import type { QualityMark } from '../quality/mark.ts';
import type { Answer } from '../runs/answers.ts';
import { proposalProblem } from '../runs/proposals.ts';
import type { Proposal } from '../runs/proposals.ts';
import type { Question } from '../runs/questions.ts';
import { DEFAULT_LEVEL } from './file.ts';
import type { AutonomyAccord, AutonomyLevel, AutonomyRead } from './file.ts';

/** Deux décisions retouchées ou rejetées d'affilée après `depuis` suspendent l'action (D240). */
export const SUSPEND_AFTER = 2;
/** Gestes automatiques au plus sur la lignée d'un run, suite à créer comprise (D243). */
export const MAX_AUTO_PER_LINEAGE = 2;

/** Décision mesurée d'Arnaud sur un run de l'action : marque déjà passée par `parseQualityMark`. */
export interface MeasuredDecision { runId: string; mark: QualityMark }

export interface Suspension { at: string; runIds: string[] }

const ms = (iso: string): number => Date.parse(iso);

/**
 * Suspension calculée : parmi les décisions postérieures à `depuis` (strictement), rangées par date puis par id, deux
 * décisions consécutives non « tel quel ». Rend la date de la seconde et les deux runs, ou null.
 */
export function suspensionOf(decisions: readonly MeasuredDecision[], depuis: string): Suspension | null {
  const since = ms(depuis);
  if (Number.isNaN(since)) return null;
  const after = decisions
    .filter((d) => ms(d.mark.at) > since)
    .sort((a, b) => ms(a.mark.at) - ms(b.mark.at) || (a.runId < b.runId ? -1 : a.runId > b.runId ? 1 : 0));
  let streak: MeasuredDecision[] = [];
  for (const decision of after) {
    if (decision.mark.verdict === 'tel-quel') {
      streak = [];
      continue;
    }
    streak.push(decision);
    if (streak.length >= SUSPEND_AFTER) return { at: decision.mark.at, runIds: streak.map((d) => d.runId) };
  }
  return null;
}

export interface AutonomyState {
  niveau: AutonomyLevel;
  depuis: string | null;
  paused: boolean;
  suspended: Suspension | null;
  /** Le geste automatique peut jouer : niveau `automatique`, pas de pause, pas de suspension, fichier lisible. */
  effective: boolean;
  accords: AutonomyAccord[];
  /** Fichier illisible ou mal formé : rien d'automatique. */
  invalid: string | null;
}

/** État d'une action, calculé à la lecture (aucune écriture : D240). */
export function autonomyStateOf(read: AutonomyRead, actionId: string, decisions: readonly MeasuredDecision[]): AutonomyState {
  if (read.state === 'invalid') {
    return { niveau: DEFAULT_LEVEL, depuis: null, paused: false, suspended: null, effective: false, accords: [], invalid: read.error };
  }
  const entry = Object.hasOwn(read.file.actions, actionId) ? read.file.actions[actionId]! : null;
  const niveau = entry?.niveau ?? DEFAULT_LEVEL;
  const depuis = entry?.depuis ?? null;
  const paused = read.file.pause?.active === true;
  const suspended = niveau === 'automatique' && depuis !== null ? suspensionOf(decisions, depuis) : null;
  return {
    niveau, depuis, paused, suspended, accords: entry ? [...entry.accords] : [], invalid: null,
    effective: niveau === 'automatique' && !paused && suspended === null,
  };
}

/**
 * Réponses automatiques (D241) : question exploitable recommandée → `reco` ; non bloquante sans recommandation →
 * `plus-tard` ; bloquante sans recommandation → aucun geste. Aucune question exploitable → aucun geste.
 */
export function planAnswers(questions: readonly Question[]): { ok: true; answers: Record<string, Answer>; ids: string[] } | { ok: false; reason: string } {
  const usable = questions.filter((question) => question.issue === null);
  if (usable.length === 0) return { ok: false, reason: 'aucune question exploitable' };
  const answers: Record<string, Answer> = Object.create(null);
  for (const question of usable) {
    if (question.recommended.length > 0) answers[question.id] = { state: 'reco' };
    else if (!question.blocking) answers[question.id] = { state: 'plus-tard' };
    else return { ok: false, reason: `question bloquante sans recommandation (${question.id})` };
  }
  return { ok: true, answers, ids: usable.map((question) => question.id) };
}

/**
 * Autorisation automatique (D242), tout ou rien : toutes les propositions accordables, chacune sur un outil accordé,
 * encore déclaré dans `proposable_tools` du registre et présent dans l'instantané du run qui propose. Les règles
 * d'outil rendues sont les chaînes du registre.
 */
export function planAuthorization(
  proposals: readonly Proposal[], accords: readonly AutonomyAccord[], registryTools: readonly string[] | undefined, snapshotTools: unknown,
): { ok: true; allow: number[]; tools: string[] } | { ok: false; reason: string } {
  const grantable = proposals.filter((item) => proposalProblem(item) === null);
  if (grantable.length === 0) return { ok: false, reason: 'aucune proposition accordable' };
  const granted = new Set(accords.map((accord) => accord.outil));
  const tools: string[] = [];
  for (const item of grantable) {
    if (!granted.has(item.tool)) return { ok: false, reason: `écriture externe sans accord (${item.tool})` };
    const declared = registryTools?.find((tool) => tool === item.tool);
    if (declared === undefined) return { ok: false, reason: `outil retiré des proposable_tools du registre (${item.tool})` };
    if (!Array.isArray(snapshotTools) || !snapshotTools.includes(item.tool)) {
      return { ok: false, reason: `outil non proposable lors de ce run (${item.tool})` };
    }
    if (!tools.includes(declared)) tools.push(declared);
  }
  return { ok: true, allow: grantable.map((item) => item.n).sort((a, b) => a - b), tools };
}

export interface AutoInput {
  status: string;
  runner: string;
  actionId: string;
  read: AutonomyRead;
  /** Décisions mesurées d'Arnaud sur les runs de l'action. */
  decisions: readonly MeasuredDecision[];
  /** Gestes automatiques déjà portés par la lignée du run (lui compris). */
  lineageAuto: number;
  /** Raison pour laquelle le run a déjà une suite, un envoi, des réponses envoyées ou une décision ; null sinon. */
  settled: string | null;
  questions: readonly Question[] | null;
  proposals: readonly Proposal[] | null;
  registryTools: readonly string[] | undefined;
  snapshotTools: unknown;
}

export type AutoGesture =
  | { gesture: 'repondre'; answers: Record<string, Answer>; ids: string[] }
  | { gesture: 'autoriser'; allow: number[]; tools: string[] }
  | { skip: string; automatic: boolean };

/**
 * Geste automatique d'un run fini, ou la raison de n'en faire aucun. `automatic` : l'action est au niveau
 * `automatique` (le worker ne trace un refus que dans ce cas : une action sans niveau garde son meta.json à l'octet).
 */
export function autoGesture(input: AutoInput): AutoGesture {
  if (input.status !== 'A_REPONDRE' && input.status !== 'A_VALIDER') return { skip: `statut ${input.status} sans geste automatique`, automatic: false };
  if (input.runner !== 'claude') return { skip: 'seul un run claude se continue', automatic: false };
  const state = autonomyStateOf(input.read, input.actionId, input.decisions);
  if (state.invalid !== null) return { skip: state.invalid, automatic: false };
  if (state.niveau !== 'automatique') return { skip: `action au niveau ${state.niveau}`, automatic: false };
  const skip = (reason: string): AutoGesture => ({ skip: reason, automatic: true });
  if (state.paused) return skip('pause autonome active');
  if (state.suspended !== null) return skip(`action suspendue : deux décisions retouchées ou rejetées d’affilée (${state.suspended.runIds.join(', ')})`);
  if (input.lineageAuto >= MAX_AUTO_PER_LINEAGE) return skip(`déjà ${input.lineageAuto} gestes automatiques sur cette chaîne (${MAX_AUTO_PER_LINEAGE} au plus)`);
  if (input.settled !== null) return skip(input.settled);
  if (input.status === 'A_REPONDRE') {
    if (input.questions === null) return skip('questions illisibles');
    const plan = planAnswers(input.questions);
    return plan.ok ? { gesture: 'repondre', answers: plan.answers, ids: plan.ids } : skip(plan.reason);
  }
  if (input.proposals === null) return skip('propositions illisibles');
  const plan = planAuthorization(input.proposals, state.accords, input.registryTools, input.snapshotTools);
  return plan.ok ? { gesture: 'autoriser', allow: plan.allow, tools: plan.tools } : skip(plan.reason);
}
