// Entrées du bandeau de santé tirées des runs (#34) : runs orphelins (D7) et dernier passage de la sonde des
// connecteurs claude.ai (D12). Tout se déduit des fichiers des runs (ADR-0003) : un redémarrage du serveur ne perd rien.

import { closeSync, openSync, readSync, statSync } from 'node:fs';
import { isFinal } from '../runs/status.ts';
import { isForeignHost, isOrphaned, runPath } from '../runs/store.ts';
import type { IndexedRun } from './index.ts';

/** Un run orphelin reste dans le bandeau 24 h après sa clôture, ou jusqu'à ce qu'il soit marqué lu. */
export const ORPHAN_VISIBLE_MS = 24 * 60 * 60_000;
/** Compte rendu de la sonde des connecteurs lu au plus : au-delà, le texte est coupé. */
export const CONNECTOR_REPORT_MAX_BYTES = 64 * 1024;

/** Entrée de /api/health (tableau `errors`). `runId` : run à ouvrir depuis le bandeau ; `level` absent : erreur. */
export interface HealthEntry {
  id: string;
  message: string;
  at: string;
  fix?: string;
  level?: 'error' | 'warning';
  runId?: string;
}

/** Réparation d'un orphelin : pas une commande, un geste dans le dashboard. */
export const ORPHAN_FIX = 'ouvrir le run, lire sa cause, puis le rejouer';

/**
 * Runs clos par markOrphan (ECHEC, cause d'orphelin, `isOrphaned`) depuis moins de 24 h et pas encore lus, de cette
 * machine. Un run que son worker a fini lui-même n'en fait jamais partie : sa cause n'est pas celle d'un orphelin. Pure.
 */
export function orphanHealthErrors(runs: readonly IndexedRun[], labelOf: (actionId: string) => string | undefined, now: number): HealthEntry[] {
  const entries: HealthEntry[] = [];
  for (const { folder, meta, marks } of runs) {
    if (!isOrphaned(meta) || isForeignHost(meta) || marks.readAt !== null || meta.endedAt === null) continue;
    const ended = Date.parse(meta.endedAt);
    if (Number.isNaN(ended) || now - ended >= ORPHAN_VISIBLE_MS) continue;
    const label = labelOf(meta.actionId) ?? (typeof meta.action?.label === 'string' ? meta.action.label : meta.actionId);
    entries.push({
      id: `orphelin:${folder}`,
      message: `« ${label} » s’est arrêté sans compte rendu : ${meta.cause}. Le run est clos en ECHEC.`,
      fix: ORPHAN_FIX,
      at: meta.endedAt,
      runId: folder,
    });
  }
  return entries;
}

/** Contrat du lot B (`src/server/connectors.ts`) : dernier run final de la sonde des connecteurs. */
export interface ConnectorRun {
  id: string;
  status: string;
  finishedAt: string | null;
  report: string | null;
  /** Noms des outils dont le run a vu l'appel refusé par les permissions (meta.permissionDenials), sans leurs arguments. */
  permissionDenials?: string[];
}

/** Module des connecteurs branché sur /api/health : id de l'action et analyse de son dernier CR. */
export interface ConnectorsHealth {
  actionId: string;
  /** Évalué à chaque lecture : faux (action absente du registre courant), la sonde ne produit aucune entrée. */
  enabled?(): boolean;
  healthErrors(latest: ConnectorRun | null, now: number): HealthEntry[];
}

/** Lit au plus `max` octets d'un fichier, en UTF-8 ; null s'il est absent ou illisible. */
export function readBounded(file: string, max: number): string | null {
  let fd: number;
  try {
    fd = openSync(file, 'r');
  } catch {
    return null;
  }
  try {
    const buffer = Buffer.alloc(max);
    let read = 0;
    while (read < max) {
      const count = readSync(fd, buffer, read, max - read, read);
      if (count === 0) break;
      read += count;
    }
    // Une coupure au milieu d'un caractère donne un U+FFFD final : sans importance pour un texte analysé ligne à ligne.
    return buffer.subarray(0, read).toString('utf8');
  } catch {
    return null;
  } finally {
    closeSync(fd);
  }
}

/**
 * Dernier run final d'une action dans l'index (le plus récent par création), avec son report.md lu et borné. Le texte
 * est mis en cache par run tant que la taille et la date de report.md ne changent pas : /api/health est sondé souvent.
 */
export function latestFinalRun(
  runs: readonly IndexedRun[], actionId: string, cache: Map<string, { key: string; text: string | null }>,
): ConnectorRun | null {
  let latest: IndexedRun | null = null;
  for (const entry of runs) {
    if (entry.meta.actionId !== actionId || !isFinal(entry.meta.status)) continue;
    if (latest === null || entry.meta.createdAt > latest.meta.createdAt) latest = entry;
  }
  if (latest === null) return null;
  const file = runPath(latest.folder, 'report.md');
  let key = 'absent';
  try {
    const stats = statSync(file);
    key = `${stats.mtimeMs}:${stats.size}`;
  } catch {
    // Absent : report null.
  }
  let cached = cache.get(latest.folder);
  if (cached?.key !== key) {
    cached = { key, text: key === 'absent' ? null : readBounded(file, CONNECTOR_REPORT_MAX_BYTES) };
    cache.clear();
    cache.set(latest.folder, cached);
  }
  const denials = (latest.meta.permissionDenials ?? []).flatMap((denial) => {
    const name = typeof denial === 'object' && denial !== null ? (denial as { tool_name?: unknown }).tool_name : undefined;
    return typeof name === 'string' ? [name] : [];
  });
  return {
    id: latest.folder, status: latest.meta.status, finishedAt: latest.meta.endedAt, report: cached.text,
    ...(denials.length > 0 && { permissionDenials: denials }),
  };
}
