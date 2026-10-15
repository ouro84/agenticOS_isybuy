import type { RunStatus } from '../api.ts';
import { statusLabel } from '../format.ts';

/** La couleur vient de `[data-status]` dans styles.css, via les jetons `--color-status-*`. */
export function StatusBadge({ status }: { status: RunStatus }) {
  return (
    <span className="badge" data-status={status}>
      <span className="badge__dot" aria-hidden="true" />
      {statusLabel(status)}
    </span>
  );
}
