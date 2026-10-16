import type { RunStatus } from '../api.ts';
import { QUEUED_LABEL, statusLabel } from '../format.ts';
import { RankNumber } from './Queue.tsx';

interface StatusBadgeProps {
  status: RunStatus;
  /** Run EN_COURS qui attend une place : « En file », anneau vide, sans pulsation. */
  queued?: boolean;
  /** Rang dans la file, montré seulement si l'appelant le passe (la colonne d'une liste est trop étroite). */
  position?: number | null;
}

/** La couleur vient de `[data-status]` dans styles.css, via les jetons `--color-status-*` ; `[data-queued]` dans live.css. */
export function StatusBadge({ status, queued = false, position = null }: StatusBadgeProps) {
  const waiting = queued && status === 'EN_COURS';
  return (
    <span className="badge" data-status={status} data-queued={waiting ? 'true' : undefined}>
      <span className="badge__dot" aria-hidden="true" />
      {waiting ? QUEUED_LABEL : statusLabel(status)}
      {waiting && position !== null ? <RankNumber position={position} /> : null}
    </span>
  );
}
