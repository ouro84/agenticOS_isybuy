// Rapport de qualité servi par `GET /api/quality` (issue #42, ADR-0039). Pur : l'horloge et les accès à l'index sont injectés.
// Tous les taux du contrat sont en pourcentage (0 à 100), arrondis à une décimale ; les écarts de taux sont en points.

import { dayKey, dayStart, windowsAt } from './calendar.ts';
import type { Windows } from './calendar.ts';
import { countRuns, decisionTimes, decisionsIn, endedMs, figuresIn, median, okRateOf, round1, runsEndedIn, sumCost, sumMachine } from './aggregate.ts';
import type { DayFigures, Decision, QualityRun } from './aggregate.ts';
import type { QualityVerdict, RefusalMotif } from './mark.ts';
import { MIN_DECISIONS, MIN_HISTORY_DAYS, trendOf } from './trend.ts';
import type { Trend } from './trend.ts';

export interface ActionQuality {
  actionId: string;
  providerId: string | null;
  label: string | null;
  runs: number;
  decisions: number;
  telQuel: number;
  retouche: number;
  rejete: number;
  /** Refus de la période ; seuls les comptes non nuls sont présents. */
  motifs: Partial<Record<RefusalMotif | 'sans-motif', number>>;
  streak: number;
  candidate: boolean;
  recent: Array<{ runId: string; at: string; verdict: QualityVerdict; motif: RefusalMotif | null; texte: string | null }>;
  /** Taux en pourcentage 0 à 100 (une décimale), écart en points. */
  trend: { telQuel: Trend; rejete: Trend };
  lastRun: { id: string; status: string; endedAt: string | null; pending: boolean } | null;
}

export interface QualityReport {
  generatedAt: string;
  days: 1 | 7 | 30;
  today: DayFigures & { date: string };
  week: DayFigures & { from: string; to: string };
  bars: Array<DayFigures & { date: string }>;
  /** `okRate` : pourcentage 0 à 100, une décimale. */
  usual: { okRate: number | null; costPerDay: number | null; machinePerDay: number | null; decisionMedianMs: number | null };
  /** `okRate` : taux en pourcentage 0 à 100, écart en points. */
  trend: { okRate: Trend; costPerDay: Trend; machinePerDay: Trend; decisionMedian: Trend };
  actions: ActionQuality[];
  measuredDecisions: number;
}

/** `days` de la requête : '1', '7' ou '30' stricts ; absent → 30 ; le reste → null. */
export function parseDays(raw: string | undefined): 1 | 7 | 30 | null {
  if (raw === undefined) return 30;
  return raw === '1' ? 1 : raw === '7' ? 7 : raw === '30' ? 30 : null;
}

const DAY_MS = 86_400_000;
const USUAL_DAYS = 28;
const RECENT_LIMIT = 5;
const CANDIDATE_STREAK = 5;

/** Jours civils couverts depuis le plus ancien instant jusqu'à aujourd'hui compris ; 0 sans donnée. */
function historyDays(oldest: number | null, now: number): number {
  if (oldest === null) return 0;
  return Math.round((dayStart(now) - dayStart(oldest)) / DAY_MS) + 1;
}

function oldestEnd(runs: readonly QualityRun[]): number | null {
  let oldest: number | null = null;
  for (const run of runs) {
    const t = endedMs(run);
    if (t !== null && (oldest === null || t < oldest)) oldest = t;
  }
  return oldest;
}

const percent = (part: number, whole: number): number | null => (whole === 0 ? null : round1((part / whole) * 100));
const decisionsLacking = (n: number): string | null => (n < MIN_DECISIONS ? `${n} décision${n > 1 ? 's' : ''} sur 7 jours` : null);
const historyLacking = (days: number): string | null =>
  days < MIN_HISTORY_DAYS ? `${days} jour${days > 1 ? 's' : ''} d’historique` : null;
const countVerdict = (decisions: readonly Decision[], verdict: QualityVerdict): number =>
  decisions.filter((d) => d.mark.verdict === verdict).length;
const inRange = (d: Decision, range: { from: number; to: number }): boolean => d.at >= range.from && d.at < range.to;

function groupBy(runs: readonly QualityRun[]): Map<string, QualityRun[]> {
  const map = new Map<string, QualityRun[]>();
  for (const run of runs) {
    const list = map.get(run.actionId);
    if (list) list.push(run);
    else map.set(run.actionId, [run]);
  }
  return map;
}

function actionQuality(
  actionId: string,
  runs: readonly QualityRun[],
  periodRuns: number,
  w: Windows,
  now: number,
  labelOf: (actionId: string) => string | null,
  pendingOf: (runId: string) => boolean,
): ActionQuality {
  const all = decisionsIn(runs, { from: -Infinity, to: Infinity }).sort((a, b) => a.at - b.at || (a.run.id < b.run.id ? -1 : a.run.id > b.run.id ? 1 : 0));
  const inPeriod = all.filter((d) => inRange(d, w.period));
  const last7 = all.filter((d) => inRange(d, w.last7));
  const usual = all.filter((d) => inRange(d, w.usual));

  const motifs: ActionQuality['motifs'] = {};
  for (const d of inPeriod) {
    if (d.mark.verdict !== 'rejete') continue;
    const key = d.mark.motif ?? 'sans-motif';
    motifs[key] = (motifs[key] ?? 0) + 1;
  }

  let streak = 0;
  for (let i = all.length - 1; i >= 0 && all[i]!.mark.verdict === 'tel-quel'; i--) streak += 1;

  const recent = all
    .filter((d) => d.mark.motif !== undefined || d.mark.texte !== undefined)
    .reverse()
    .slice(0, RECENT_LIMIT)
    .map((d) => ({ runId: d.run.id, at: d.mark.at, verdict: d.mark.verdict, motif: d.mark.motif ?? null, texte: d.mark.texte ?? null }));

  // D213 : tendance toujours sur 7 jours contre l'habitude, quelle que soit la période.
  const lacking = decisionsLacking(last7.length) ?? historyLacking(historyDays(oldestEnd(runs), now));
  const rate = (list: readonly Decision[], verdict: QualityVerdict) => percent(countVerdict(list, verdict), list.length);

  const finished = runs.filter((run) => endedMs(run) !== null).sort((a, b) => endedMs(b)! - endedMs(a)!);
  const latest = finished[0] ?? null;

  return {
    actionId,
    providerId: latest?.providerId ?? null,
    label: labelOf(actionId),
    runs: periodRuns,
    decisions: inPeriod.length,
    telQuel: countVerdict(inPeriod, 'tel-quel'),
    retouche: countVerdict(inPeriod, 'retouche'),
    rejete: countVerdict(inPeriod, 'rejete'),
    motifs,
    streak,
    candidate: streak >= CANDIDATE_STREAK,
    recent,
    trend: {
      telQuel: trendOf(rate(last7, 'tel-quel'), rate(usual, 'tel-quel'), 'higher-better', lacking),
      rejete: trendOf(rate(last7, 'rejete'), rate(usual, 'rejete'), 'lower-better', lacking),
    },
    lastRun: latest === null ? null : { id: latest.id, status: latest.status, endedAt: latest.endedAt, pending: pendingOf(latest.id) },
  };
}

export function buildQualityReport(input: {
  runs: readonly QualityRun[];
  now: number;
  days: 1 | 7 | 30;
  labelOf: (actionId: string) => string | null;
  pendingOf: (runId: string) => boolean;
}): QualityReport {
  const { runs, now, days } = input;
  const w = windowsAt(now, days);

  const usualRuns = runsEndedIn(runs, w.usual);
  const last7Runs = runsEndedIn(runs, w.last7);
  const usualCounts = countRuns(usualRuns);
  const usual = {
    okRate: okRateOf(usualCounts),
    costPerDay: usualCounts.total === 0 ? null : sumCost(usualRuns) / USUAL_DAYS,
    machinePerDay: usualCounts.total === 0 ? null : sumMachine(usualRuns) / USUAL_DAYS,
    decisionMedianMs: median(decisionTimes(decisionsIn(runs, w.usual))),
  };

  const last7Decisions = decisionsIn(runs, w.last7);
  const history = historyLacking(historyDays(oldestEnd(runs), now));
  const recentOk = okRateOf(countRuns(last7Runs));
  const trend = {
    okRate: trendOf(recentOk, usual.okRate, 'higher-better', history ?? (recentOk === null && usual.okRate !== null ? 'aucun run sur 7 jours' : null)),
    costPerDay: trendOf(sumCost(last7Runs) / 7, usual.costPerDay, 'lower-better', history),
    machinePerDay: trendOf(sumMachine(last7Runs) / 7, usual.machinePerDay, 'neutral', history),
    decisionMedian: trendOf(
      median(decisionTimes(last7Decisions)),
      usual.decisionMedianMs,
      'lower-better',
      history ?? decisionsLacking(last7Decisions.length),
    ),
  };

  const byAction = groupBy(runs);
  // D211 : une action sans run fini dans la période garde sa ligne (en bas) si elle a une série ou une décision sur 35 jours.
  const periodByAction = groupBy(runsEndedIn(runs, w.period));
  const recentWindow = { from: w.usual.from, to: now };
  const actions = [...byAction.entries()]
    .map(([actionId, all]) => ({ all, row: actionQuality(actionId, all, periodByAction.get(actionId)?.length ?? 0, w, now, input.labelOf, input.pendingOf) }))
    .filter(({ all, row }) => row.runs > 0 || row.streak > 0 || decisionsIn(all, recentWindow).length > 0)
    .map(({ row }) => row)
    .sort((a, b) => Number(a.runs === 0) - Number(b.runs === 0) || b.decisions - a.decisions || b.runs - a.runs || (a.actionId < b.actionId ? -1 : a.actionId > b.actionId ? 1 : 0));

  return {
    generatedAt: new Date(now).toISOString(),
    days,
    today: { ...figuresIn(runs, w.today), date: dayKey(w.today.from) },
    week: { ...figuresIn(runs, w.week), from: dayKey(w.week.from), to: dayKey(dayStart(w.week.from, 6)) },
    bars: w.days7.map((range) => ({ ...figuresIn(runs, range), date: dayKey(range.from) })),
    usual,
    trend,
    actions,
    measuredDecisions: decisionsIn(runs, w.period).length,
  };
}
