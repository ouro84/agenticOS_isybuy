// Mise en forme et fonctions pures de l'écran Qualité (issue #42, ADR-0039). Aucun accès réseau, aucun DOM.
// Formats D210 à D215 : nombres à la française (virgule, espace insécable avant l'unité), signe moins U+2212.
import type { ActionQuality, DayFigures, QualityReport, RefusalMotif, Trend, TrendWord } from './qualityApi.ts';

const NBSP = ' ';
const MINUS = '−';
const DASH = '—';

const usdFormat = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const rateFormat = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 0, maximumFractionDigits: 1 });
const finite = (n: number | null): n is number => n !== null && Number.isFinite(n);

/** « 3,99 $ » ; un montant non nul sous 0,01 $ s'écrit « < 0,01 $ » plutôt que « 0,00 $ » ; null → « — ». */
export function formatUsd(usd: number | null): string {
  if (!finite(usd)) return DASH;
  if (usd > 0 && usd < 0.01) return `< 0,01${NBSP}$`;
  return `${usdFormat.format(usd)}${NBSP}$`;
}

/** « 14 min », « 1 h 52 » (minutes arrondies), « < 1 min » sous la demi-minute non nulle, « 0 min » pour zéro ; null ou négatif → « — ». */
export function formatDuration(ms: number | null): string {
  if (!finite(ms) || ms < 0) return DASH;
  const minutes = Math.round(ms / 60_000);
  if (minutes === 0) return ms === 0 ? `0${NBSP}min` : `< 1${NBSP}min`;
  if (minutes < 60) return `${minutes}${NBSP}min`;
  return `${Math.floor(minutes / 60)}${NBSP}h${NBSP}${String(minutes % 60).padStart(2, '0')}`;
}

/** « 85 % », « 85,5 % » : le taux du contrat est déjà un pourcentage. null → « — ». */
export function formatRate(percent: number | null): string {
  return finite(percent) ? `${rateFormat.format(percent)}${NBSP}%` : DASH;
}

/** Unité de l'écart d'une tendance : points de taux, dollars par jour, durée donnée en millisecondes. */
export type GapUnit = 'pts' | 'usd' | 'ms';

const signed = (rounded: number, body: string): string => (rounded > 0 ? `+${body}` : rounded < 0 ? `${MINUS}${body}` : body);

/**
 * « +12 pts », « −0,40 $ / jour », « +18 min ». Le serveur peut rendre 16,700000000000003 : l'écart est arrondi ici
 * (1 décimale pour les points, 2 pour les dollars, la minute pour les durées). Écart nul après arrondi : sans signe. null sans écart.
 */
export function trendGap(trend: Pick<Trend, 'delta'>, unit: GapUnit): string | null {
  const delta = trend.delta;
  if (!finite(delta)) return null;
  if (unit === 'pts') {
    const r = Math.round(delta * 10) / 10;
    return signed(r, `${rateFormat.format(Math.abs(r))}${NBSP}pts`);
  }
  if (unit === 'usd') {
    const r = Math.round(delta * 100) / 100;
    return signed(r, `${usdFormat.format(Math.abs(r))}${NBSP}$${NBSP}/${NBSP}jour`);
  }
  const minutes = Math.round(delta / 60_000);
  return signed(minutes, formatDuration(Math.abs(minutes) * 60_000));
}

const WORD_LABELS: Record<TrendWord, string> = {
  mieux: 'mieux',
  'moins-bien': 'moins bien',
  'comme-d-habitude': 'comme d’habitude',
  plus: 'plus',
  moins: 'moins',
  'pas-assez-de-recul': 'pas assez de recul',
};

export const trendLabel = (word: TrendWord): string => WORD_LABELS[word];

export type Tone = 'good' | 'warn' | 'neutral';

/** D215 : vert pour « mieux », ton du statut PARTIEL pour « moins bien », neutre pour le reste. Jamais de rouge. */
export function toneOf(word: TrendWord): Tone {
  return word === 'mieux' ? 'good' : word === 'moins-bien' ? 'warn' : 'neutral';
}

type Bar = QualityReport['bars'][number];

/** Taux OK de chaque jour ; null pour un jour sans run (D210 : un jour vide n'est pas un jour à 0 %). */
export const okRateBars = (bars: readonly Bar[]): Array<number | null> => bars.map((b) => (b.runs.total === 0 ? null : b.okRate));

export type BarMetric = 'runs' | 'costUsd' | 'machineMs' | 'decisions';

const metricOf = (bar: DayFigures, metric: BarMetric): number => (metric === 'runs' ? bar.runs.total : bar[metric]);

/** Échelle commune des barres : le maximum de la série et la hauteur relative (0 à 1) de chaque jour ; 0 partout si tout est nul. */
export function barScale(bars: readonly Bar[], metric: BarMetric): { max: number; ratios: number[] } {
  const values = bars.map((b) => metricOf(b, metric));
  const max = values.reduce((m, v) => (v > m ? v : m), 0);
  return { max, ratios: values.map((v) => (max === 0 ? 0 : v / max)) };
}

export type SortKey = 'action' | 'runs' | 'decisions' | 'telQuel' | 'retouche' | 'rejete' | 'streak' | 'lastRun';
export type SortDir = 'asc' | 'desc';

const rate = (part: number, row: ActionQuality): number | null => (row.decisions === 0 ? null : part / row.decisions);
const endedAtMs = (row: ActionQuality): number | null => {
  const t = row.lastRun?.endedAt ? Date.parse(row.lastRun.endedAt) : NaN;
  return Number.isNaN(t) ? null : t;
};

/** Lignes triées par colonne, sans toucher à l'entrée. Une valeur absente (taux sans décision, action sans run fini) reste en dernier dans les deux sens ; égalité : identifiant. D211 : une action sans décision reste en bas, quel que soit le tri et son sens. */
export function sortRows(rows: readonly ActionQuality[], key: SortKey, dir: SortDir): ActionQuality[] {
  const sign = dir === 'asc' ? 1 : -1;
  const byId = (a: ActionQuality, b: ActionQuality): number => (a.actionId < b.actionId ? -1 : a.actionId > b.actionId ? 1 : 0);
  const compareNullable = (x: number | null, y: number | null): number => {
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
    return (x - y) * sign;
  };
  const value = (row: ActionQuality): number | null =>
    key === 'runs' ? row.runs
    : key === 'decisions' ? row.decisions
    : key === 'streak' ? row.streak
    : key === 'telQuel' ? rate(row.telQuel, row)
    : key === 'retouche' ? rate(row.retouche, row)
    : key === 'rejete' ? rate(row.rejete, row)
    : endedAtMs(row);
  const sorted = [...rows].sort((a, b) => {
    const primary =
      key === 'action'
        ? (a.label ?? a.actionId).localeCompare(b.label ?? b.actionId, 'fr') * sign
        : compareNullable(value(a), value(b));
    return primary || byId(a, b);
  });
  return [...sorted.filter((r) => r.decisions > 0), ...sorted.filter((r) => r.decisions === 0)];
}

/** D209 : un seul motif de refus à la fois ; un clic sur le motif choisi le retire. */
export const toggleMotif = (current: RefusalMotif | null, motif: RefusalMotif): RefusalMotif | null => (current === motif ? null : motif);
