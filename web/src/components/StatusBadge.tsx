import type { RunStatus } from '../api.ts';
import { QUEUED_LABEL, statusLabel } from '../format.ts';
import { RankNumber } from './Queue.tsx';
import { StatusGlyph } from './StatusGlyph.tsx';

interface StatusBadgeProps {
  status: RunStatus;
  /** Run EN_COURS qui attend une place : « En file », anneau en pointillés, immobile. */
  queued?: boolean;
  /** Rang dans la file, montré seulement si l'appelant le passe (la colonne d'une liste est trop étroite). */
  position?: number | null;
  /** Glyphe seul dans un carré de 16 px, libellé en `aria-label` (toasts empilés, iZy). */
  compact?: boolean;
  /** Fige l'arc EN_COURS là où il ne doit pas tourner. */
  still?: boolean;
}

/**
 * Plaque de statut (DESIGN.md) : fond `--color-status-<x>-soft`, glyphe puis libellé en Bahnschrift.
 * Couleurs par `[data-status]` et `[data-queued]` dans styles.css.
 */
export function StatusBadge({ status, queued = false, position = null, compact = false, still = false }: StatusBadgeProps) {
  const waiting = queued && status === 'EN_COURS';
  const label = waiting ? QUEUED_LABEL : statusLabel(status);
  if (compact) {
    return (
      <span
        className="badge badge--compact"
        data-status={status}
        data-queued={waiting ? 'true' : undefined}
        role="img"
        aria-label={label}
        title={label}
      >
        <StatusGlyph status={status} queued={waiting} still={still} />
      </span>
    );
  }
  return (
    <span className="badge" data-status={status} data-queued={waiting ? 'true' : undefined}>
      <StatusGlyph status={status} queued={waiting} still={still} />
      {label}
      {waiting && position !== null ? <RankNumber position={position} /> : null}
    </span>
  );
}
