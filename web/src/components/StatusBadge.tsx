import type { RunStatus } from '../api.ts';
import { QUEUED_LABEL, statusLabel } from '../format.ts';
import { RankNumber } from './Queue.tsx';
import { StatusGlyph } from './StatusGlyph.tsx';

interface StatusBadgeProps {
  status: RunStatus;
  /** Run EN_COURS qui attend une place : « En file », cercle en pointillés. */
  queued?: boolean;
  /** Rang dans la file, montré seulement si l'appelant le passe (la colonne d'une liste est trop étroite). */
  position?: number | null;
  /** Pictogramme seul dans une case de 24 px, libellé en `aria-label` (listes serrées, iZy). */
  compact?: boolean;
  /** `lg` : pastille de 32 px (tête de run, tampon de fin). */
  size?: 'md' | 'lg';
  /** Ancien drapeau, sans effet : plus rien ne tourne. */
  still?: boolean;
}

/**
 * Pastille de statut (DESIGN.md, « Pastille de statut ») : coins coupés à 6 px, fond `-soft`, pictogramme puis
 * libellé en capitales (le seul texte en capitales de l'interface), couleur du statut. Jamais animée.
 * Couleurs par `[data-status]` et `[data-queued]` dans styles.css (`.badge`).
 */
export function StatusBadge({ status, queued = false, position = null, compact = false, size = 'md' }: StatusBadgeProps) {
  const waiting = queued && status === 'EN_COURS';
  const label = waiting ? QUEUED_LABEL : statusLabel(status);
  const classes = ['badge', compact ? 'badge--compact' : null, size === 'lg' ? 'badge--lg' : null].filter(Boolean).join(' ');
  if (compact) {
    return (
      <span className={classes} data-status={status} data-queued={waiting ? 'true' : undefined} role="img" aria-label={label} title={label}>
        <StatusGlyph status={status} queued={waiting} />
      </span>
    );
  }
  return (
    <span className={classes} data-status={status} data-queued={waiting ? 'true' : undefined}>
      <StatusGlyph status={status} queued={waiting} />
      {label}
      {waiting && position !== null ? <RankNumber position={position} /> : null}
    </span>
  );
}
