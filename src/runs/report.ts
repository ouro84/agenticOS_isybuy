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

/** Plafond du corps d'un CR claude (octets UTF-8) : un message final démesuré ne remplit pas le disque ni l'écran. */
export const MAX_REPORT_BODY_BYTES = 1024 * 1024;

/**
 * Corps plafonné à `maxBytes` octets UTF-8, coupé sur une frontière de caractère, avec en fin une note qui donne la
 * taille d'origine. Inchangé s'il tient. La note s'ajoute au plafond.
 */
export function capReportBody(body: string, maxBytes: number = MAX_REPORT_BODY_BYTES): string {
  const buffer = Buffer.from(body, 'utf8');
  if (buffer.length <= maxBytes) return body;
  let end = maxBytes;
  // Octet de continuation (10xxxxxx) à la coupe : on recule jusqu'à l'octet de tête du caractère entamé, exclu.
  while (end > 0 && (buffer[end] & 0xc0) === 0x80) end--;
  const kept = buffer.subarray(0, end).toString('utf8').trimEnd();
  return `${kept}\n\n> Compte rendu tronqué par iZy OS : ${buffer.length} octets à l'origine, ${end} conservés.`;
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
    // Modèle de la session principale (ADR-0042) : absent du CR tant que claude ne l'a pas donné.
    ...(meta.model ? { modele: meta.model } : {}),
    session_id: meta.sessionId,
    run_parent: meta.parentRunId,
  };
  return `---\n${stringify(frontmatter).trimEnd()}\n---\n\n${body.trimEnd()}\n`;
}
