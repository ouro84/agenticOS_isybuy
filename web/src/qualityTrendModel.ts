// Tendance : logique pure de QualityTrend (#42, D214, D215). Aucun DOM : testée par test/quality-trend-model.test.ts.
import type { Trend } from './qualityApi.ts';
import { toneOf } from './qualityModel.ts';

export type Direction = 'up' | 'down' | 'flat';

/** Sens de la valeur : le signe de l'écart ; sans écart, « plus » monte, « moins » descend. Jamais de flèche sans recul. */
export function directionOf(trend: Trend): Direction | null {
  if (trend.word === 'pas-assez-de-recul') return null;
  if (trend.word === 'comme-d-habitude') return 'flat';
  if (trend.delta !== null && trend.delta !== 0) return trend.delta > 0 ? 'up' : 'down';
  if (trend.word === 'plus') return 'up';
  if (trend.word === 'moins') return 'down';
  return 'flat';
}

/** Valeur de `data-trend` : « moins bien » en ocre (`bad`), « mieux » `good`, sans recul `none` (aucune couleur de verdict), le reste `neutral`. */
export function trendTone(trend: Trend): 'good' | 'bad' | 'neutral' | 'none' {
  if (trend.word === 'pas-assez-de-recul') return 'none';
  const tone = toneOf(trend.word);
  return tone === 'warn' ? 'bad' : tone === 'good' ? 'good' : 'neutral';
}
