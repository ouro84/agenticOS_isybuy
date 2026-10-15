// Rendu du compte rendu report.md : frontmatter puis corps (ADR-0005).

import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { stringify } from 'yaml';
import type { RunMeta } from './store.ts';

/** "2s", "15m", "1h", sinon secondes : forme lisible d'une durée en millisecondes. */
export function formatDuration(ms: number): string {
  if (ms % 3_600_000 === 0) return `${ms / 3_600_000}h`;
  if (ms % 60_000 === 0) return `${ms / 60_000}m`;
  return `${Math.round(ms / 1000)}s`;
}

/** Sections ajoutées après le corps : permissions refusées, puis fichiers produits. */
export function appendixSections(meta: Pick<RunMeta, 'permissionDenials' | 'outputs'>): string {
  const sections: string[] = [];
  if (meta.permissionDenials && meta.permissionDenials.length > 0) {
    const lines = meta.permissionDenials.map((denial) => {
      const { tool_name: tool, tool_input: input } = denial as { tool_name?: string; tool_input?: unknown };
      return `- \`${tool ?? 'outil inconnu'}\` : \`${JSON.stringify(input ?? denial)}\``;
    });
    sections.push(`## Permissions refusées\n\n${lines.join('\n')}`);
  }
  if (meta.outputs && meta.outputs.length > 0) {
    const lines = meta.outputs.map((file) => `- [${path.basename(file)}](${pathToFileURL(file).href})`);
    sections.push(`## Fichiers produits\n\n${lines.join('\n')}`);
  }
  return sections.join('\n\n');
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
