// Projections de l'API : ce que le dashboard reçoit d'un run AgenticOS ou d'une entrée héritée.

import path from 'node:path';
import type { LegacyEntry } from '../providers/agentpo-journal.ts';
import type { Action, ActionParam } from '../registry/schema.ts';
import { looksQueued } from '../runs/queue.ts';
import { isFinal } from '../runs/status.ts';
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
  /** Chaîne de suites (ADR-0012) : racine écrite par createRun ; null pour un run sans parent ou hérité. */
  rootRunId?: string | null;
  /** Run ou entrée héritée relancé par Rejouer ; null sinon. */
  replayOf?: string | null;
  /** Nombre de suites de ce run (tenu par l'index) ; un run qui en a sort de la boîte CR. */
  childrenCount?: number;
  readAt: string | null;
  hasTranscript: boolean;
  outputsCount: number;
  /**
   * File d'attente et Stop (ADR-0011), toujours présents dans les réponses de l'API (facultatifs pour les seuls
   * littéraux de test). `queued` : EN_COURS, worker écrit, runner pas démarré (`looksQueued`, étiquette « En file »).
   * `queuePosition` : 1 = tête, par la même fonction que le worker ; null hors file ou worker mort.
   * `stopRequestedAt` : stop.request présent, run non final seulement ; null sinon.
   */
  queued?: boolean;
  queuePosition?: number | null;
  stopRequestedAt?: string | null;
}

export interface OutputLink {
  n: number;
  name: string;
  path: string;
}

/** Run lié affiché dans le détail (parent, suite, relance, original). */
export interface ChainRef {
  id: string;
  label: string;
  status: RunStatus;
  createdAt: string;
  legacy: boolean;
}

/** Continuer est-il possible ? Calculé seulement par GET /api/runs/:id, pour un run final de runner claude. */
export type ContinuableView = { ok: true } | { ok: false; code: string; reason: string };

export interface ChainView {
  parent: ChainRef | null;
  /** `parentRunId` écrit mais run d'origine absent de l'index : « run d'origine introuvable ». */
  parentMissing: boolean;
  children: ChainRef[];
  replays: ChainRef[];
  /** Original d'une relance, résolu (entrée héritée comprise) ; null s'il est introuvable ou sans relance. */
  replayOfRef: ChainRef | null;
  rootRunId?: string | null;
  continuable: ContinuableView | null;
}

export const EMPTY_CHAIN: ChainView = {
  parent: null, parentMissing: false, children: [], replays: [], replayOfRef: null, rootRunId: null, continuable: null,
};

export function chainRef(entry: IndexedRun): ChainRef {
  const { meta } = entry;
  return {
    id: entry.folder,
    label: typeof meta.action.label === 'string' && meta.action.label !== '' ? meta.action.label : meta.actionId,
    status: meta.status,
    createdAt: meta.createdAt,
    legacy: false,
  };
}

export interface RunDetail extends RunSummary, ChainView {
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
    rootRunId: meta.rootRunId ?? null,
    replayOf: meta.replayOf ?? null,
    childrenCount: entry.childrenCount ?? 0,
    readAt: entry.marks.readAt,
    hasTranscript: entry.hasTranscript,
    outputsCount: meta.outputs?.length ?? 0,
    ...queueView(entry),
  };
}

/** Champs de file et de Stop d'un run : rien d'affiché comme « arrêt demandé » ou « en file » pour un run final. */
function queueView(entry: IndexedRun): Required<Pick<RunSummary, 'queued' | 'queuePosition' | 'stopRequestedAt'>> {
  const final = isFinal(entry.meta.status);
  const queued = !final && looksQueued(entry.meta);
  return {
    queued,
    queuePosition: queued ? entry.queuePosition ?? null : null,
    stopRequestedAt: final ? null : entry.stopRequestedAt ?? null,
  };
}

export function runDetail(entry: IndexedRun, report: ParsedReport | null, chain: ChainView = EMPTY_CHAIN): RunDetail {
  return {
    ...runSummary(entry),
    ...chain,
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
    rootRunId: null,
    replayOf: null,
    childrenCount: 0,
    readAt,
    hasTranscript: false,
    outputsCount: 0,
    // Le journal hérité n'a ni file ni Stop.
    queued: false,
    queuePosition: null,
    stopRequestedAt: null,
  };
}

/** Tri commun aux runs et aux entrées héritées : début (ou création) décroissant. */
export function byStartDesc(a: RunSummary, b: RunSummary): number {
  const key = (run: RunSummary) => Date.parse(run.startedAt ?? run.createdAt) || 0;
  return key(b) - key(a);
}

export interface StateRunRef {
  id: string;
  status: RunStatus;
  cause: string | null;
  createdAt: string;
  /** Lecture en file (ADR-0011) : la carte affiche « En file ». */
  queued: boolean;
}

export interface StateRun extends StateRunRef {
  /** Présent quand le dernier run est EN_COURS : dernier run final de la même lecture, s'il existe. */
  lastFinal?: StateRunRef;
}

/** Ce que GET /api/actions rend d'une action : liste blanche de clés, jamais l'objet Action (chemins, consignes, identifiants). */
export interface ActionSummary {
  id: string;
  label: string;
  provider: string;
  runner: string;
  url: string | null;
  schedule: string | null;
  stateOf: string | null;
  /**
   * Action claude en mode skill : nom du skill, ou pour un `skill_file` le nom du dossier qui le contient (jamais
   * son chemin) ; null sinon.
   */
  skill: string | null;
  /** Outils MCP que l'action peut proposer en fin de run (ADR-0015) ; vide hors action claude ou sans déclaration. */
  proposableTools: string[];
  params: { name: string; type: string; required: boolean; default?: string; pattern?: string }[];
  /** Action cloud-trigger seulement : dernier run des actions qui déclarent `stateOf` vers elle ; null sinon. */
  stateRun: StateRun | null;
}

const stateRef = (entry: IndexedRun): StateRunRef => ({
  id: entry.folder,
  status: entry.meta.status,
  cause: entry.meta.cause,
  createdAt: entry.meta.createdAt,
  queued: looksQueued(entry.meta),
});

const byCreatedDesc = (a: IndexedRun, b: IndexedRun): number =>
  b.meta.createdAt < a.meta.createdAt ? -1 : b.meta.createdAt > a.meta.createdAt ? 1 : 0;

const paramSummary = (param: ActionParam): ActionSummary['params'][number] => ({
  name: param.name,
  type: param.type,
  required: param.required,
  ...(param.default !== undefined ? { default: param.default } : {}),
  ...(param.pattern !== undefined ? { pattern: param.pattern } : {}),
});

/** Nom affiché du skill d'une action : `skill`, sinon le dossier parent du `skill_file` ; null hors mode skill. */
function skillName(action: Action): string | null {
  if (action.runner !== 'claude') return null;
  if (action.skill !== undefined) return action.skill;
  if (action.skillFile !== undefined) return path.basename(path.dirname(action.skillFile)) || path.basename(action.skillFile);
  return null;
}

/**
 * Projection d'une action pour le dashboard. `stateRun` : parmi les runs AgenticOS d'`index`, ceux dont l'action
 * déclare `stateOf` vers celle-ci (dans le registre ou dans l'instantané du run) ; le plus récent par `createdAt`.
 */
export function actionSummary(action: Action, index: readonly IndexedRun[], registry: readonly Action[] = []): ActionSummary {
  let stateRun: StateRun | null = null;
  if (action.runner === 'cloud-trigger') {
    const readers = new Set(registry.filter((other) => other.stateOf === action.id).map((other) => other.id));
    // Une suite n'est jamais une lecture d'état (elle hérite de stateOf par l'instantané du parent) ; une relance l'est.
    const reads = index
      .filter((entry) => !entry.meta.parentRunId)
      .filter((entry) => readers.has(entry.meta.actionId) || entry.meta.action.stateOf === action.id)
      .sort(byCreatedDesc);
    const latest = reads[0];
    if (latest) {
      stateRun = stateRef(latest);
      if (latest.meta.status === 'EN_COURS') {
        const final = reads.find((entry) => entry.meta.status !== 'EN_COURS');
        if (final) stateRun.lastFinal = stateRef(final);
      }
    }
  }
  return {
    id: action.id,
    label: action.label,
    provider: action.provider,
    runner: action.runner,
    url: action.url ?? null,
    schedule: action.schedule ?? null,
    stateOf: action.stateOf ?? null,
    skill: skillName(action),
    proposableTools: action.runner === 'claude' ? [...(action.proposableTools ?? [])] : [],
    params: action.params.map(paramSummary),
    stateRun,
  };
}

export type InboxGroupKey ='a-valider' | 'echecs' | 'partiels' | 'ok';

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
 * au plus ancien sur `startedAt ?? createdAt`. Un run qui a une suite en sort (ADR-0012) ; une relance n'y touche pas.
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
    .filter((run) => run.readAt === null && groupOf.has(run.status) && !(run.childrenCount ?? 0))
    .map((run) => ({ ...run, group: groupOf.get(run.status)! }))
    .sort((a, b) => rank.get(a.status)! - rank.get(b.status)! || byStartDesc(a, b));
  const byStatus: Record<string, number> = {};
  for (const item of items) byStatus[item.status] = (byStatus[item.status] ?? 0) + 1;
  return { items, total: items.length, byStatus };
}
