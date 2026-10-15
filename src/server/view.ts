// Projections de l'API : ce que le dashboard reçoit d'un run AgenticOS ou d'une entrée héritée.

import path from 'node:path';
import type { LegacyEntry } from '../providers/agentpo-journal.ts';
import type { RunStatus } from '../runs/status.ts';
import type { RunMarks, RunMeta } from '../runs/store.ts';
import type { IndexedRun, ParsedReport } from './index.ts';

export interface RunSummary {
  id: string;
  legacy: boolean;
  actionId: string;
  label: string;
  provider: string;
  runner: string | null;
  status: RunStatus;
  cause: string | null;
  createdAt: string;
  startedAt: string | null;
  endedAt: string | null;
  durationMs: number | null;
  costUsd: number | null;
  sessionId: string | null;
  parentRunId: string | null;
  readAt: string | null;
  hasTranscript: boolean;
  outputsCount: number;
}

export interface OutputLink {
  n: number;
  name: string;
  path: string;
}

export interface RunDetail extends RunSummary {
  meta: RunMeta | null;
  marks: RunMarks;
  report: ParsedReport | null;
  /** Entrée héritée dont le rapport n'a pas pu être lu ; null pour un run AgenticOS ou un rapport lu. */
  reportError: 'absent' | 'hors du dossier du journal' | null;
  outputs: OutputLink[];
  permissionDenials: unknown[] | null;
}

export function runSummary(entry: IndexedRun): RunSummary {
  const { meta } = entry;
  return {
    id: entry.folder,
    legacy: false,
    actionId: meta.actionId,
    label: typeof meta.action.label === 'string' && meta.action.label !== '' ? meta.action.label : meta.actionId,
    provider: meta.provider,
    runner: meta.runner,
    status: meta.status,
    cause: meta.cause,
    createdAt: meta.createdAt,
    startedAt: meta.startedAt,
    endedAt: meta.endedAt,
    durationMs: meta.durationMs,
    costUsd: meta.costUsd,
    sessionId: meta.sessionId,
    parentRunId: meta.parentRunId,
    readAt: entry.marks.readAt,
    hasTranscript: entry.hasTranscript,
    outputsCount: meta.outputs?.length ?? 0,
  };
}

export function runDetail(entry: IndexedRun, report: ParsedReport | null): RunDetail {
  return {
    ...runSummary(entry),
    meta: entry.meta,
    marks: entry.marks,
    report,
    reportError: null,
    outputs: (entry.meta.outputs ?? []).map((file, n) => ({ n, name: path.basename(file), path: file })),
    permissionDenials: entry.meta.permissionDenials,
  };
}

/**
 * Entrée héritée projetée comme un run en lecture seule ; `label` vient du registre si l'action y est connue,
 * `readAt` de MarksStore (marque explicite ou règle du premier démarrage).
 */
export function legacySummary(entry: LegacyEntry, labelOf: (actionId: string) => string | undefined, readAt: string | null = null): RunSummary {
  const known = entry.actionKnown ? labelOf(entry.actionId) : undefined;
  return {
    id: entry.id,
    legacy: true,
    actionId: entry.actionId,
    label: known ?? entry.routine,
    provider: entry.provider,
    runner: null,
    status: entry.status,
    cause: entry.cause,
    createdAt: entry.startedAt,
    startedAt: entry.startedAt,
    endedAt: entry.endedAt,
    durationMs: entry.durationMs,
    costUsd: null,
    sessionId: null,
    parentRunId: null,
    readAt,
    hasTranscript: false,
    outputsCount: 0,
  };
}

/** Tri commun aux runs et aux entrées héritées : début (ou création) décroissant. */
export function byStartDesc(a: RunSummary, b: RunSummary): number {
  const key = (run: RunSummary) => Date.parse(run.startedAt ?? run.createdAt) || 0;
  return key(b) - key(a);
}

export type InboxGroupKey = 'a-valider' | 'echecs' | 'partiels' | 'ok';

/** Groupes de la boîte CR, dans l'ordre d'affichage (AC-3) ; EN_COURS n'appartient à aucun groupe. */
export const INBOX_ORDER: readonly { key: InboxGroupKey; statuses: readonly RunStatus[] }[] = [
  { key: 'a-valider', statuses: ['A_VALIDER'] },
  { key: 'echecs', statuses: ['PANNE', 'ECHEC', 'TIMEOUT', 'ARRETE', 'INCONNU'] },
  { key: 'partiels', statuses: ['PARTIEL'] },
  { key: 'ok', statuses: ['OK'] },
];

export type InboxItem = RunSummary & { group: InboxGroupKey };

export interface Inbox {
  items: InboxItem[];
  total: number;
  byStatus: Record<string, number>;
}

/**
 * Boîte CR : runs finaux non lus de la liste fusionnée et dédoublonnée, par rang de groupe puis du plus récent
 * au plus ancien sur `startedAt ?? createdAt`.
 */
export function buildInbox(summaries: RunSummary[]): Inbox {
  const rank = new Map<RunStatus, number>();
  const groupOf = new Map<RunStatus, InboxGroupKey>();
  INBOX_ORDER.forEach((group, position) => {
    for (const status of group.statuses) {
      rank.set(status, position);
      groupOf.set(status, group.key);
    }
  });
  const items: InboxItem[] = summaries
    .filter((run) => run.readAt === null && groupOf.has(run.status))
    .map((run) => ({ ...run, group: groupOf.get(run.status)! }))
    .sort((a, b) => rank.get(a.status)! - rank.get(b.status)! || byStartDesc(a, b));
  const byStatus: Record<string, number> = {};
  for (const item of items) byStatus[item.status] = (byStatus[item.status] ?? 0) + 1;
  return { items, total: items.length, byStatus };
}
