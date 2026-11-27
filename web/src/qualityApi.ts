// Client de GET /api/quality (issue #42, ADR-0039). Types recopiés du contrat de src/quality/report.ts : le front n'importe rien de src/.
// Tous les taux sont en pourcentage (0 à 100, une décimale) ; les écarts de taux sont en points.
import { ApiError } from './api.ts';

export type TrendWord = 'mieux' | 'moins-bien' | 'comme-d-habitude' | 'plus' | 'moins' | 'pas-assez-de-recul';
export type QualityVerdict = 'tel-quel' | 'retouche' | 'rejete';
export type RefusalMotif = 'inexact' | 'incomplet' | 'mauvaise-cible' | 'deja-fait' | 'pas-maintenant';
export type QualityDays = 1 | 7 | 30;

export interface Trend {
  word: TrendWord;
  recent: number | null;
  usual: number | null;
  delta: number | null;
  reason: string | null;
}

export interface RunCounts { total: number; ok: number; partial: number; failed: number; stopped: number }

export interface DayFigures {
  runs: RunCounts;
  /** Pourcentage 0 à 100 ; null sans run. */
  okRate: number | null;
  costUsd: number;
  machineMs: number;
  decisions: number;
  decisionMedianMs: number | null;
}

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
  trend: { telQuel: Trend; rejete: Trend };
  lastRun: { id: string; status: string; endedAt: string | null; pending: boolean } | null;
}

export interface QualityReport {
  generatedAt: string;
  days: QualityDays;
  today: DayFigures & { date: string };
  week: DayFigures & { from: string; to: string };
  bars: Array<DayFigures & { date: string }>;
  usual: { okRate: number | null; costPerDay: number | null; machinePerDay: number | null; decisionMedianMs: number | null };
  trend: { okRate: Trend; costPerDay: Trend; machinePerDay: Trend; decisionMedian: Trend };
  actions: ActionQuality[];
  measuredDecisions: number;
}

const WORDS: readonly string[] = ['mieux', 'moins-bien', 'comme-d-habitude', 'plus', 'moins', 'pas-assez-de-recul'];
const VERDICTS: readonly string[] = ['tel-quel', 'retouche', 'rejete'];
const MOTIFS: readonly string[] = ['inexact', 'incomplet', 'mauvaise-cible', 'deja-fait', 'pas-maintenant'];

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isStr = (v: unknown): v is string => typeof v === 'string';
const orNull = (guard: (v: unknown) => boolean) => (v: unknown): boolean => v === null || guard(v);
const isIn = (list: readonly string[]) => (v: unknown): boolean => isStr(v) && list.includes(v);

const isTrend = (v: unknown): boolean =>
  isObject(v) && isIn(WORDS)(v.word) && orNull(isNum)(v.recent) && orNull(isNum)(v.usual) && orNull(isNum)(v.delta) && orNull(isStr)(v.reason);

const isCounts = (v: unknown): boolean =>
  isObject(v) && ['total', 'ok', 'partial', 'failed', 'stopped'].every((k) => isNum(v[k]));

const isFigures = (v: unknown): boolean =>
  isObject(v) && isCounts(v.runs) && orNull(isNum)(v.okRate) && isNum(v.costUsd) && isNum(v.machineMs) && isNum(v.decisions) && orNull(isNum)(v.decisionMedianMs);

const isRecent = (v: unknown): boolean =>
  isObject(v) && isStr(v.runId) && isStr(v.at) && isIn(VERDICTS)(v.verdict) && orNull(isIn(MOTIFS))(v.motif) && orNull(isStr)(v.texte);

const isLastRun = (v: unknown): boolean =>
  isObject(v) && isStr(v.id) && isStr(v.status) && orNull(isStr)(v.endedAt) && typeof v.pending === 'boolean';

const isAction = (v: unknown): boolean =>
  isObject(v) &&
  isStr(v.actionId) && orNull(isStr)(v.providerId) && orNull(isStr)(v.label) &&
  ['runs', 'decisions', 'telQuel', 'retouche', 'rejete', 'streak'].every((k) => isNum(v[k])) &&
  isObject(v.motifs) && Object.entries(v.motifs).every(([k, n]) => (k === 'sans-motif' || MOTIFS.includes(k)) && isNum(n)) &&
  typeof v.candidate === 'boolean' &&
  Array.isArray(v.recent) && v.recent.every(isRecent) &&
  isObject(v.trend) && isTrend(v.trend.telQuel) && isTrend(v.trend.rejete) &&
  orNull(isLastRun)(v.lastRun);

/** Garde de forme : vrai si `value` a la forme du contrat de /api/quality. Ne vérifie pas la cohérence des chiffres. */
export function isQualityReport(value: unknown): value is QualityReport {
  if (!isObject(value)) return false;
  const { today, week, usual, trend } = value;
  return (
    isStr(value.generatedAt) &&
    (value.days === 1 || value.days === 7 || value.days === 30) &&
    isObject(today) && isStr(today.date) && isFigures(today) &&
    isObject(week) && isStr(week.from) && isStr(week.to) && isFigures(week) &&
    Array.isArray(value.bars) && value.bars.every((b) => isObject(b) && isStr(b.date) && isFigures(b)) &&
    isObject(usual) && orNull(isNum)(usual.okRate) && orNull(isNum)(usual.costPerDay) && orNull(isNum)(usual.machinePerDay) && orNull(isNum)(usual.decisionMedianMs) &&
    isObject(trend) && isTrend(trend.okRate) && isTrend(trend.costPerDay) && isTrend(trend.machinePerDay) && isTrend(trend.decisionMedian) &&
    Array.isArray(value.actions) && value.actions.every(isAction) &&
    isNum(value.measuredDecisions)
  );
}

const UNREACHABLE = 'Le serveur iZy OS ne répond pas. Vérifier que « agenticos serve » tourne.';

/** GET /api/quality?days=N. Échec réseau : ApiError(0) ; statut d'erreur : ApiError(status) ; corps de mauvaise forme : ApiError(502). */
export async function fetchQuality(days: QualityDays, signal?: AbortSignal): Promise<QualityReport> {
  let res: Response;
  try {
    res = await fetch(`/api/quality?days=${days}`, { signal, headers: { Accept: 'application/json' } });
  } catch (err) {
    // Seul l'échec de fetch lui-même dit « serveur injoignable » ; un abandon reste un abandon.
    if (signal?.aborted) throw err;
    throw new ApiError(0, UNREACHABLE);
  }
  if (!res.ok) {
    let message = `Erreur ${res.status}`;
    try {
      const body: unknown = await res.json();
      if (isObject(body) && isStr(body.error) && body.error !== '') message = body.error;
    } catch {
      // corps illisible : le message générique reste
    }
    throw new ApiError(res.status, message);
  }
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    throw new ApiError(502, 'Réponse de /api/quality illisible : le serveur n’a pas rendu du JSON.');
  }
  if (!isQualityReport(body)) throw new ApiError(502, 'Réponse de /api/quality inattendue : version du serveur différente de l’interface ?');
  return body;
}
