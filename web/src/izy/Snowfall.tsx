// Neige de l'inbox zero (#82, ADR-0035 §6, D88, D103, D110, D112) : une chute d'environ 4 s à chaque nouvelle clé
// strictement positive, jamais en boucle, retirée du DOM par un seul `setTimeout`.
//
// - Rien n'est monté sous `prefers-reduced-motion: reduce` (lu en JS au déclenchement : les jetons de mouvement réduit
//   valent 0,01 ms, pas 0, ils montreraient quand même des flocons figés), ni quand `useSeason()` n'est pas actif.
// - Portail dans `document.body`, `pointer-events: none`, `aria-hidden`, devant le contenu, sous toasts et palette.
// - Flocons : table déterministe de `season.ts` (graine 82), 20 à 600 px de large ou moins et 30 au-delà, largeur et
//   hauteur de la fenêtre lues au déclenchement.

import { useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { snowflakeCount, snowflakes } from './season.ts';
import type { Snowflake } from './season.ts';
import { snowTimeoutMs } from './snowModel.ts';
import { useSeason } from './useSeason.ts';
import './season.css';

interface Fall {
  /** Clé de la chute : remonte le calque pour relancer les animations CSS depuis le début. */
  key: number;
  flakes: Snowflake[];
  /** Hauteur de la fenêtre au déclenchement (px) : `--fall` = part de la hauteur × cette valeur. */
  height: number;
}

const STAR_PATH = 'M0-8V8M-6.9-4 6.9 4M-6.9 4 6.9-4M0-8l-2-2M0-8l2-2M0 8l-2 2M0 8l2 2';

function flakeStyle(flake: Snowflake, height: number): CSSProperties {
  return {
    '--x': `${flake.x}%`,
    '--s': `${flake.size}px`,
    '--d': `${flake.delay}ms`,
    '--t': `${flake.duration}ms`,
    '--fall': `${Math.round(flake.fall * height)}px`,
    '--drift': `${flake.drift}px`,
    '--r': `${flake.rotate}deg`,
    '--o': flake.opacity,
  } as CSSProperties;
}

export function Snowfall({ playKey }: { playKey: number }) {
  const { active } = useSeason();
  const [fall, setFall] = useState<Fall | null>(null);
  // Lu au déclenchement seulement : un changement de préférence pendant la chute n'en lance pas une autre.
  const activeRef = useRef(active);
  activeRef.current = active;

  useEffect(() => {
    if (playKey <= 0 || !activeRef.current) {
      // Le nettoyage de l'effet précédent a annulé son minuteur : sans cette remise à zéro, une chute en cours resterait dans l'état.
      setFall(null);
      return undefined;
    }
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setFall(null);
      return undefined;
    }
    const flakes = snowflakes(snowflakeCount(window.innerWidth));
    setFall({ key: playKey, flakes, height: window.innerHeight });
    const timer = window.setTimeout(() => setFall(null), snowTimeoutMs(flakes));
    return () => window.clearTimeout(timer);
  }, [playKey]);

  if (!active || !fall) return null;
  return createPortal(
    <div className="snowfall" aria-hidden="true" key={fall.key}>
      {fall.flakes.map((flake, i) => (
        <span className="snowfall__flake" style={flakeStyle(flake, fall.height)} key={i}>
          <i>
            {flake.shape === 'star' ? (
              <svg className="snowfall__star" viewBox="-10 -10 20 20" focusable="false">
                <path d={STAR_PATH} />
              </svg>
            ) : (
              <svg className="snowfall__dot" viewBox="-10 -10 20 20" focusable="false">
                <circle r="8" />
              </svg>
            )}
          </i>
        </span>
      ))}
    </div>,
    document.body,
  );
}
