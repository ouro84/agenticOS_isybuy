// Guirlande « Ampoules » de la barre haute (#82, ADR-0035 §5, D102, D109) : un SVG pleine largeur rempli par un motif
// de 240×14 (cinq festons de 48 px). Statique, décorative, sans clic ; absente hors saison et préférence coupée.
// Placement (season.css) : pendue 14 px sous le filet bas de la barre, `z-index: -1` dans le contexte d'empilement
// de `.topbar`, donc sous ses boutons et leurs anneaux de focus.

import { useEffect, useId } from 'react';
import { GARLAND_VAR, garlandVarValue } from './garlandVar.ts';
import { useSeason } from './useSeason.ts';
import './season.css';

const FESTOONS = 5;
const FESTOON_WIDTH = 48;
const PATTERN_WIDTH = FESTOONS * FESTOON_WIDTH;
const HEIGHT = 14;
/** Ampoules de gauche à droite : jetons de statut existants et sarcelle, aucun rouge (D102, D109). */
const BULBS = ['ok', 'accent', 'partiel', 'en-cours', 'a-valider'] as const;

export function SeasonGarland() {
  const { active } = useSeason();
  const patternId = `garland-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  // Publie la hauteur sur la racine tant que la guirlande est rendue (`--garland-h`, 0px par défaut dans tokens.css).
  useEffect(() => {
    if (!active) return;
    const root = document.documentElement;
    root.style.setProperty(GARLAND_VAR, garlandVarValue(HEIGHT));
    return () => {
      root.style.removeProperty(GARLAND_VAR);
    };
  }, [active]);
  if (!active) return null;

  return (
    <svg className="season-garland" width="100%" height={HEIGHT} aria-hidden="true" focusable="false">
      <defs>
        <pattern id={patternId} width={PATTERN_WIDTH} height={HEIGHT} patternUnits="userSpaceOnUse">
          {BULBS.map((bulb, k) => {
            const x = k * FESTOON_WIDTH;
            const cx = x + FESTOON_WIDTH / 2;
            return (
              <g key={bulb}>
                <path className="season-garland__wire" d={`M${x} 1 Q${cx} 9 ${x + FESTOON_WIDTH} 1`} />
                <rect className="season-garland__cap" x={cx - 1.5} y={4.4} width={3} height={2} />
                <path className={`season-garland__bulb season-garland__bulb--${bulb}`} d={`M${cx} 5.8 l3.2 4 -3.2 4 -3.2 -4 z`} />
              </g>
            );
          })}
        </pattern>
      </defs>
      <rect width="100%" height={HEIGHT} fill={`url(#${patternId})`} />
    </svg>
  );
}
