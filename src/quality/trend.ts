// Mot de tendance de la mesure de qualité (ADR-0039, D212 à D215) : les 7 derniers jours contre la moyenne
// des 4 semaines d'avant. Fonction pure ; le calcul des deux valeurs et le manque de recul viennent de l'appelant.

export type TrendWord = 'mieux' | 'moins-bien' | 'comme-d-habitude' | 'plus' | 'moins' | 'pas-assez-de-recul';
export type TrendSense = 'higher-better' | 'lower-better' | 'neutral';

export interface Trend {
  word: TrendWord;
  recent: number | null;
  usual: number | null;
  delta: number | null;
  reason: string | null;
}

/** Sous cet écart relatif, « comme d'habitude ». */
export const TREND_THRESHOLD = 0.1;
/** Sous ce nombre de décisions sur 7 jours, pas assez de recul. */
export const MIN_DECISIONS = 5;
/** Sous cet historique en jours, pas assez de recul. */
export const MIN_HISTORY_DAYS = 14;

/** `lacking` : raison d'un manque de recul déjà établi par l'appelant (ex. « 3 décisions sur 7 jours »), sinon null. */
export function trendOf(recent: number | null, usual: number | null, sense: TrendSense, lacking: string | null): Trend {
  if (lacking !== null || recent === null || usual === null) {
    return { word: 'pas-assez-de-recul', recent, usual, delta: null, reason: lacking ?? 'aucune donnée d’habitude' };
  }
  const delta = recent - usual;
  // Arrondi à 1e-9 : en flottant 0,88 contre 0,8 donne 0,0999… et ne doit pas rester « comme d'habitude ».
  const rel = Math.round((usual !== 0 ? Math.abs(delta) / Math.abs(usual) : delta !== 0 ? 1 : 0) * 1e9) / 1e9;
  const base = { recent, usual, delta, reason: null };
  if (rel < TREND_THRESHOLD) return { word: 'comme-d-habitude', ...base };
  if (sense === 'neutral') return { word: delta > 0 ? 'plus' : 'moins', ...base };
  return { word: (delta > 0) === (sense === 'higher-better') ? 'mieux' : 'moins-bien', ...base };
}
