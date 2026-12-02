// Ton d'iZy modulé par l'historique (ADR-0048, D255 à D257). Pur : runs déjà relus et horloge injectés, aucune E/S.
// Le ton ne choisit qu'une banque de répliques de persona.yaml : aucun compteur, aucune série n'en sort (PRODUCT.md).

import type { QualityMark } from '../quality/mark.ts';
import { isFinal } from '../runs/status.ts';
import type { RunStatus } from '../runs/status.ts';

export const TONES = ['confiant', 'neutre', 'prudent'] as const;
export type Tone = (typeof TONES)[number];

export interface ToneRun {
  id: string;
  actionId: string;
  status: RunStatus;
  endedAt: string | null;
  /** Marque déjà passée par `parseQualityMark` (ADR-0039) ; un geste automatique n'en laisse pas (ADR-0047). */
  quality: QualityMark | null;
}

export interface ToneView {
  semaine: Tone;
  /** Seules les actions qui ont assez d'historique ; les autres prennent le ton de la semaine. */
  actions: Record<string, Tone>;
}

const DAY_MS = 86_400_000;

/** Seuils fixes (D256). */
export const TONE_THRESHOLDS = {
  /** Historique suffisant pour une action : runs finis sur 30 jours. */
  actionMinRuns: 3,
  actionHistoryDays: 30,
  /** Fenêtre des pannes, d'une action comme de la semaine. */
  recentDays: 7,
  /** Prudent : au moins 2 retouchées ou rejetées parmi les 5 dernières décisions mesurées. */
  actionRecentDecisions: 5,
  actionBadDecisions: 2,
  /** Confiant : les 3 dernières décisions mesurées tel quel. */
  actionGoodStreak: 3,
  /** Semaine prudente : plus de 20 % de pannes ou plus de 30 % de rejets. */
  weekFailureShare: 0.2,
  weekRejectShare: 0.3,
  /** Semaine confiante : aucune panne, moins de 10 % de rejets, au moins 10 runs finis. */
  weekConfidentRejectShare: 0.1,
  weekConfidentMinRuns: 10,
} as const;

const FAILURES: readonly RunStatus[] = ['PANNE', 'ECHEC', 'TIMEOUT'];

/** Instant de fin d'un run fini, ou null (en cours, sans fin, date illisible, dans le futur). */
function endOf(run: ToneRun, now: number): number | null {
  if (!isFinal(run.status) || run.endedAt === null) return null;
  const ended = Date.parse(run.endedAt);
  return Number.isNaN(ended) || ended > now ? null : ended;
}

const within = (instant: number, now: number, days: number) => instant >= now - days * DAY_MS;

/** Décisions mesurées, de la plus ancienne à la plus récente (date de la marque, puis id du run). */
function decisionsOf(runs: readonly ToneRun[]): QualityMark[] {
  return runs
    .filter((run): run is ToneRun & { quality: QualityMark } => run.quality !== null && !Number.isNaN(Date.parse(run.quality.at)))
    .sort((a, b) => Date.parse(a.quality.at) - Date.parse(b.quality.at) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((run) => run.quality);
}

/** Ton d'une action à partir de ses seuls runs ; null quand l'historique ne suffit pas (repli sur la semaine). */
export function actionTone(runs: readonly ToneRun[], now: number): Tone | null {
  const t = TONE_THRESHOLDS;
  let finished = 0;
  let recentFailure = false;
  for (const run of runs) {
    const ended = endOf(run, now);
    if (ended === null) continue;
    if (within(ended, now, t.actionHistoryDays)) finished += 1;
    if (FAILURES.includes(run.status) && within(ended, now, t.recentDays)) recentFailure = true;
  }
  if (finished < t.actionMinRuns) return null;
  const decisions = decisionsOf(runs);
  const recent = decisions.slice(-t.actionRecentDecisions);
  const bad = recent.filter((mark) => mark.verdict !== 'tel-quel').length;
  if (recentFailure || bad >= t.actionBadDecisions) return 'prudent';
  const streak = decisions.slice(-t.actionGoodStreak);
  if (streak.length === t.actionGoodStreak && streak.every((mark) => mark.verdict === 'tel-quel')) return 'confiant';
  return 'neutre';
}

/** Ton de la semaine : 7 jours glissants, toutes actions. */
export function weekTone(runs: readonly ToneRun[], now: number): Tone {
  const t = TONE_THRESHOLDS;
  let finished = 0;
  let failures = 0;
  for (const run of runs) {
    const ended = endOf(run, now);
    if (ended === null || !within(ended, now, t.recentDays)) continue;
    finished += 1;
    if (FAILURES.includes(run.status)) failures += 1;
  }
  const decisions = decisionsOf(runs).filter((mark) => {
    const instant = Date.parse(mark.at);
    return instant <= now && within(instant, now, t.recentDays);
  });
  const rejectShare = decisions.length === 0 ? 0 : decisions.filter((mark) => mark.verdict === 'rejete').length / decisions.length;
  const failureShare = finished === 0 ? 0 : failures / finished;
  if (failureShare > t.weekFailureShare || rejectShare > t.weekRejectShare) return 'prudent';
  if (failures === 0 && rejectShare < t.weekConfidentRejectShare && finished >= t.weekConfidentMinRuns) return 'confiant';
  return 'neutre';
}

/**
 * Vue d'avant la fin d'un run (page du run, revue #9) : l'historique tel qu'il était juste avant `endedAt`, sans ce run,
 * sans les runs finis après, sans les décisions posées après. null si le run est absent, pas fini ou à date illisible.
 */
export function toneViewBefore(runs: readonly ToneRun[], runId: string): ToneView | null {
  const target = runs.find((run) => run.id === runId);
  const ended = target?.endedAt ? Date.parse(target.endedAt) : Number.NaN;
  if (target === undefined || !isFinal(target.status) || Number.isNaN(ended)) return null;
  const now = ended - 1;
  const earlier = runs
    .filter((run) => run.id !== runId)
    .map((run) => (run.quality !== null && !(Date.parse(run.quality.at) <= now) ? { ...run, quality: null } : run));
  return buildToneView(earlier, now);
}

/** Vue servie par `GET /api/izy/ton`. */
export function buildToneView(runs: readonly ToneRun[], now: number): ToneView {
  const byAction = new Map<string, ToneRun[]>();
  for (const run of runs) {
    const list = byAction.get(run.actionId) ?? [];
    list.push(run);
    byAction.set(run.actionId, list);
  }
  const actions: Record<string, Tone> = {};
  for (const [actionId, list] of byAction) {
    const tone = actionTone(list, now);
    if (tone !== null) actions[actionId] = tone;
  }
  return { semaine: weekTone(runs, now), actions };
}
