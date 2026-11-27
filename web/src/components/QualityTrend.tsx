// Tendance d'une mesure (#42, D212 à D215) : un mot qui porte le verdict, une flèche qui dit le sens de la valeur, l'écart
// chiffré. Même composant pour les jauges (avec la référence en clair) et pour les cellules du tableau et du bloc d'action.
// « Moins bien » en ocre (famille PARTIEL), « mieux » en famille OK, le reste sans verdict, « pas assez de recul » sans flèche.

import type { Trend } from '../qualityApi.ts';
import { toneOf, trendGap, trendLabel } from '../qualityModel.ts';
import type { GapUnit } from '../qualityModel.ts';
import { TrendArrow } from './QualityIcons.tsx';

type Direction = 'up' | 'down' | 'flat';

/** Sens de la valeur : le signe de l'écart ; sans écart, « plus » monte, « moins » descend. Jamais de flèche sans recul. */
function directionOf(trend: Trend): Direction | null {
  if (trend.word === 'pas-assez-de-recul') return null;
  if (trend.word === 'comme-d-habitude') return 'flat';
  if (trend.delta !== null && trend.delta !== 0) return trend.delta > 0 ? 'up' : 'down';
  if (trend.word === 'plus') return 'up';
  if (trend.word === 'moins') return 'down';
  return 'flat';
}

/** Valeur de `data-trend` (styles de quality.css). */
export function trendTone(trend: Trend): 'good' | 'bad' | 'neutral' | 'none' {
  if (trend.word === 'pas-assez-de-recul') return 'none';
  const tone = toneOf(trend.word);
  return tone === 'warn' ? 'bad' : tone === 'good' ? 'good' : 'neutral';
}

export interface TrendLineProps {
  trend: Trend;
  unit: GapUnit;
  /** Ligne de référence (« 7 j : 83 % ; d’habitude 71 % ») : jauges seulement. */
  reference?: string;
  /** Mise en forme de cellule : sous le chiffre, la référence en infobulle. */
  cell?: boolean;
  /** Infobulle de cellule, ou texte lu à la place de la référence. */
  title?: string;
}

export function TrendLine({ trend, unit, reference, cell = false, title }: TrendLineProps) {
  const direction = directionOf(trend);
  const gap = trend.word === 'pas-assez-de-recul' ? null : trendGap(trend, unit);
  const hint = title ?? (trend.word === 'pas-assez-de-recul' ? trend.reason ?? undefined : undefined);
  return (
    <p className={cell ? 'qtrend qtrend--cell' : 'qtrend'} data-trend={trendTone(trend)} title={cell ? hint : undefined}>
      <span className="qtrend__word">
        {direction ? <TrendArrow direction={direction} /> : null}
        {trendLabel(trend.word)}
      </span>
      {gap ? <span className="qtrend__gap num">{gap}</span> : null}
      {!cell && (reference ?? hint) ? <span className="qtrend__ref">{reference ?? hint}</span> : null}
    </p>
  );
}
