// Rendu du compte rendu report.md : frontmatter puis corps (ADR-0005).

import { stringify } from 'yaml';
import type { RunMeta } from './store.ts';

/** "2s", "15m", "1h", sinon secondes : forme lisible d'une durée en millisecondes. */
export function formatDuration(ms: number): string {
  if (ms % 3_600_000 === 0) return `${ms / 3_600_000}h`;
  if (ms % 60_000 === 0) return `${ms / 60_000}m`;
  return `${Math.round(ms / 1000)}s`;
}

export function renderReport(meta: RunMeta, body: string): string {
  const frontmatter = {
    action: meta.actionId,
    params: meta.params,
    statut: meta.status,
    cause: meta.cause,
    debut: meta.startedAt ?? meta.createdAt,
    duree: meta.durationMs === null ? null : Math.round(meta.durationMs / 1000),
    cout: meta.costUsd,
    session_id: meta.sessionId,
    run_parent: meta.parentRunId,
  };
  return `---\n${stringify(frontmatter).trimEnd()}\n---\n\n${body.trimEnd()}\n`;
}
