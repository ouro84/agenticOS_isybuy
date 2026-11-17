import { StatusGlyph } from './StatusGlyph.tsx';

/**
 * Indicateur d'activité d'un run en cours : l'arc EN_COURS qui tourne lentement (un tour en `--motion-pulse`),
 * puis le mot. Aucune pulsation d'opacité (DESIGN.md, Motion) ; sous `prefers-reduced-motion`, l'arc est fixe.
 */
export function Activity({ label = 'en cours' }: { label?: string }) {
  return (
    <span className="activity">
      <StatusGlyph status="EN_COURS" className="activity__arc" />
      {label}
    </span>
  );
}
