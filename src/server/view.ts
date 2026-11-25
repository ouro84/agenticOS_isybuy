// Projections de l'API : ce que le dashboard reçoit d'un run AgenticOS ou d'une entrée héritée.

import path from 'node:path';
import type { LegacyEntry } from '../providers/agentpo-journal.ts';
import type { Action, ActionParam } from '../registry/schema.ts';
import { looksQueued } from '../runs/queue.ts';
import { proposalProblem, proposalsFingerprint, readProposals, stripProposalsBlock } from '../runs/proposals.ts';
import { extractQuestions, questionsFingerprint, readQuestions, stripQuestionsBlock } from '../runs/questions.ts';
import type { Question } from '../runs/questions.ts';
import type { Answer, AnswersFile } from '../runs/answers.ts';
import { isFinal } from '../runs/status.ts';
import { isQuietTodoRead } from '../runs/todo.ts';
import type { RunStatus } from '../runs/status.ts';
import type { RunAuthorization, RunMarks, RunMeta } from '../runs/store.ts';
import type { IndexedRun, ParsedReport, RunDecision } from './index.ts';
import type { GrantedCall } from './steps.ts';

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
  /** Lecture réussie de la to-do Notion (ADR-0030) : hors boîte CR. Présent (à true) pour ces runs seulement. */
  quietTodo?: true;
  /** Nombre de suites de ce run (tenu par l'index) ; un run qui en a sort de la boîte CR. */
  childrenCount?: number;
  /** Propositions d'un CR A_VALIDER (ADR-0015) : 0 sans proposition, pour tout autre run et pour une entrée héritée. */
  proposalsCount?: number;
  /**
   * Questions exploitables (sans `issue`) de `meta.questions` (ADR-0025), quel que soit le verdict : 0 sans question,
   * pour une entrée héritée et pour un run antérieur à #29 (questions relues dans le CR seulement).
   */
  questionsCount?: number;
  /** « Décidé » : refus du run (A_VALIDER) ou classement sans réponse (A_REPONDRE), suite autorisée ; null sinon (dérivé par l'index). */
  decision?: RunDecision | null;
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

/** Autoriser et continuer est-il possible ? Mêmes préconditions que Continuer, plus celles de l'accord (ADR-0015). */
export type AuthorizableView = { ok: true } | { ok: false; code: string; reason: string };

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
  /** Calculé comme `continuable` (run final de runner claude seulement) ; null sinon. */
  authorizable: AuthorizableView | null;
}

export const EMPTY_CHAIN: ChainView = {
  parent: null, parentMissing: false, children: [], replays: [], replayOfRef: null, rootRunId: null, continuable: null, authorizable: null,
};

/** Une proposition du CR telle que l'écran l'affiche : `target` et `preview` sont des données non fiables, servies en JSON sans interprétation. */
export interface ProposalView {
  n: number;
  tool: string;
  target: string;
  preview: string;
  previewTruncated: boolean;
  issue: string | null;
  /** Accordable : sans issue, outil déclaré proposable par l'action du registre ET par l'instantané du run. */
  grantable: boolean;
  /** Pourquoi la case est absente (français) ; null si accordable. */
  blockedReason: string | null;
  /** L'outil figure dans les refus de permission du run : l'agent a tenté l'écriture. */
  attempted: boolean;
}

export interface ProposalsView {
  items: ProposalView[];
  error: string | null;
  /**
   * Empreinte (`proposalsFingerprint`) des items servis : l'écran la renvoie dans POST /authorize (`expect`), et le CLI
   * refuse si le meta.json porte d'autres propositions au moment de l'accord.
   */
  fingerprint: string;
}

export interface QuestionsView {
  items: Question[];
  error: string | null;
  /** Empreinte des items servis (`questionsFingerprint`) : lie les réponses à ce qui était affiché. */
  fingerprint: string;
  /** `meta` : questions rangées par le worker ; `report` : run antérieur à #29, relues dans le CR. */
  origin: 'meta' | 'report';
}

/**
 * Questions d'un run : `meta.questions` relu champ par champ s'il existe (meta.json = donnee modifiable), sinon le CR
 * (run antérieur à #29). `null` quand il n'y a aucune question et aucune erreur à montrer.
 */
export function questionsView(meta: RunMeta, reportBody: string | null): QuestionsView | null {
  if (Object.hasOwn(meta, 'questions')) {
    const stored = meta.questions ?? null;
    const error = meta.questionsError ?? null;
    if (stored === null) {
      return error === null ? null : { items: [], error, fingerprint: questionsFingerprint([]), origin: 'meta' };
    }
    const items = readQuestions(stored);
    if (items === null) {
      return { items: [], error: 'les questions du meta.json de ce run sont illisibles', fingerprint: questionsFingerprint([]), origin: 'meta' };
    }
    return { items, error, fingerprint: questionsFingerprint(items), origin: 'meta' };
  }
  if (reportBody === null) return null;
  const found = extractQuestions(reportBody);
  if (found.questions === null) return null;
  return { items: found.questions, error: null, fingerprint: questionsFingerprint(found.questions), origin: 'report' };
}

/** Réponses envoyées d'un run ancêtre, reprises dans l'écran du run courant : `from` = run ancêtre, `at` = date d'envoi. */
export type InheritedAnswer = Answer & { from: string; at: string };

/** Répondre est-il possible ? Mêmes préconditions que Continuer, plus celles des questions (#29). */
export type AnswerableView = { ok: true } | { ok: false; code: string; reason: string };

/** Ce que le détail ajoute aux questions : envoi possible, brouillon relu (empreinte à jour) et réponses des ancêtres. */
export interface QuestionsExtras {
  answerable: AnswerableView | null;
  draft: AnswersFile | null;
  inherited: Record<string, InheritedAnswer>;
}

export type QuestionsDetail = QuestionsView & QuestionsExtras;

/** Questions exploitables (sans `issue`) rangées dans `meta.questions` : relues champ par champ, 0 si illisibles. */
export function answerableQuestions(meta: RunMeta): number {
  return readQuestions(meta.questions)?.filter((item) => item.issue === null).length ?? 0;
}

/**
 * Répondre est possible quand Continuer l'est ET que le run porte au moins une question exploitable (sans `issue`),
 * sans classement sans réponse posé (`decision` refusée sur un A_REPONDRE seulement), sans réponses déjà envoyées : le fichier est envoyé
 * (`sentAt`, quelle que soit son empreinte) et sa suite n'a pas fini en ECHEC, TIMEOUT ou ARRETE. Le CLI refuse un
 * doublon sous le verrou : il fait foi.
 */
export function checkAnswerable(
  meta: RunMeta, continuable: ContinuableView, questions: QuestionsView | null, file: AnswersFile | null, children: readonly IndexedRun[],
  decision: RunDecision | null = null,
): AnswerableView {
  const refuse = (code: string, reason: string): AnswerableView => ({ ok: false, code, reason });
  if (!continuable.ok) return continuable;
  if (!questions?.items.some((item) => item.issue === null)) return refuse('no-question', 'aucune question exploitable à répondre');
  // Le classement sans réponse ne vaut que pour un A_REPONDRE : sur un A_VALIDER, la même marque refuse les
  // propositions et ne touche pas aux questions non bloquantes.
  if (meta.status === 'A_REPONDRE' && decision?.outcome === 'refused') return refuse('refused', 'les questions sont classées sans réponse : annuler le classement d’abord');
  if (file?.sentAt) {
    const child = file.childRunId === null ? undefined : children.find((candidate) => candidate.folder === file.childRunId);
    if (!child || !RETRYABLE.includes(child.meta.status)) return refuse('already-answered', 'ces réponses sont déjà envoyées : une suite est en cours ou terminée');
  }
  return { ok: true };
}

/**
 * Réponses envoyées des ancêtres du run (`chain` : le plus proche d'abord), par id de question : la plus proche l'emporte.
 * Seuls les fichiers envoyés (`sentAt`) comptent ; un brouillon n'est jamais repris.
 */
export function inheritedAnswers(
  chain: readonly IndexedRun[], loadAnswers: (id: string) => AnswersFile | null,
): Record<string, InheritedAnswer> {
  const result: Record<string, InheritedAnswer> = Object.create(null);
  for (const ancestor of chain) {
    const file = loadAnswers(ancestor.folder);
    if (file === null || file.sentAt === null) continue;
    for (const id of Object.keys(file.answers)) {
      if (Object.hasOwn(result, id)) continue;
      result[id] = { ...file.answers[id]!, from: ancestor.folder, at: file.sentAt };
    }
  }
  return result;
}

const toolsOf = (action: unknown): string[] => {
  const tools = (action as { proposableTools?: unknown } | null | undefined)?.proposableTools;
  return Array.isArray(tools) ? tools.filter((tool): tool is string => typeof tool === 'string') : [];
};

/** Outils refusés par les permissions pendant le run (`permission_denials[].tool_name`). */
function deniedTools(denials: unknown[] | null): Set<string> {
  const names = new Set<string>();
  for (const denial of denials ?? []) {
    const name = (denial as { tool_name?: unknown } | null)?.tool_name;
    if (typeof name === 'string') names.add(name);
  }
  return names;
}

/**
 * Propositions d'un run A_VALIDER : celles du meta.json, avec pour chacune l'accord possible. `registryAction` est
 * l'action du registre courant (undefined si retirée) : la borne est l'intersection du registre et de l'instantané.
 * Null hors A_VALIDER, ou sans bloc ni erreur d'analyse (run antérieur à M3). Le meta.json est synchronisé, donc
 * modifiable : la liste est relue et chaque item revalidé comme par le CLI (`readProposals`, `proposalProblem`) ; une
 * liste de mauvaise forme ne sert aucun item, un item qui ne passe pas n'est pas accordable.
 */
export function proposalsView(meta: RunMeta, registryAction: Action | undefined): ProposalsView | null {
  if (meta.status !== 'A_VALIDER') return null;
  if ((meta.proposals ?? null) === null && (meta.proposalsError ?? null) === null) return null;
  const declared = new Set(registryAction?.runner === 'claude' ? toolsOf(registryAction) : []);
  const snapshot = new Set(toolsOf(meta.action));
  const denied = deniedTools(meta.permissionDenials);
  const read = meta.proposals == null ? [] : readProposals(meta.proposals);
  const unreadable = read === null ? 'les propositions du meta.json de ce run sont illisibles' : null;
  const items = (read ?? []).map((item): ProposalView => {
    let blockedReason: string | null = null;
    const problem = proposalProblem(item);
    // `issue` de l'analyse, ou contrôle refait sur un item réécrit dans le meta.json (cible bidi, outil large…).
    if (problem !== null) blockedReason = `Proposition invalide : ${problem}`;
    else if (registryAction === undefined || registryAction.runner !== 'claude') blockedReason = 'Action retirée du registre : rien ne peut être accordé.';
    else if (!declared.has(item.tool)) blockedReason = 'Outil hors de la liste des outils proposables déclarés par l’action.';
    else if (!snapshot.has(item.tool)) blockedReason = 'Outil non proposable lors de ce run : il a été ajouté au manifeste depuis.';
    return {
      n: item.n, tool: item.tool, target: item.target, preview: item.preview, previewTruncated: item.previewTruncated,
      issue: item.issue, grantable: blockedReason === null, blockedReason, attempted: denied.has(item.tool),
    };
  });
  return { items, error: unreadable ?? meta.proposalsError ?? null, fingerprint: proposalsFingerprint(read ?? []) };
}

/** Suites terminées sur un état technique : l'accord peut être redonné (ADR-0015, avertissement « a pu écrire en partie »). */
const RETRYABLE: readonly RunStatus[] = ['ECHEC', 'TIMEOUT', 'ARRETE'];

/**
 * Autoriser est possible quand Continuer l'est ET que le run est A_VALIDER avec au moins une proposition accordable,
 * sans refus posé, et sans suite autorisée sauf si toutes ont fini en ECHEC, TIMEOUT ou ARRETE. Le CLI refait ces
 * contrôles sous le verrou : il fait foi.
 */
export function checkAuthorizable(
  meta: RunMeta, continuable: ContinuableView, proposals: ProposalsView | null, decision: RunDecision | null, children: readonly IndexedRun[],
): AuthorizableView {
  const refuse = (code: string, reason: string): AuthorizableView => ({ ok: false, code, reason });
  if (!continuable.ok) return continuable;
  if (meta.status !== 'A_VALIDER') return refuse('not-a-valider', 'seul un run A_VALIDER s’autorise');
  if (!proposals?.items.some((item) => item.grantable)) {
    return refuse('no-grantable', proposals?.error ? `aucune proposition exploitable : ${proposals.error}` : 'aucune proposition accordable');
  }
  if (decision?.outcome === 'refused') return refuse('refused', 'les propositions sont refusées : annuler le refus d’abord');
  const authorized = children.filter((child) => child.meta.authorization);
  if (authorized.some((child) => !RETRYABLE.includes(child.meta.status))) {
    return refuse('already-authorized', 'une suite autorisée existe déjà pour ce run');
  }
  return { ok: true };
}

/**
 * Décidable : A_VALIDER avec au moins une proposition (accordable ou non), sans suite autorisée ; ou A_REPONDRE avec au
 * moins une question exploitable (`questions` : celles que l'écran sert, meta.json ou CR), classé sans réponse par la
 * même marque `decision` (#29). Sinon la raison.
 */
export function checkDecidable(
  meta: RunMeta, decision: RunDecision | null, questions: QuestionsView | null = null,
): { ok: true } | { ok: false; code: string; reason: string } {
  if (meta.status === 'A_REPONDRE') {
    if (!questions?.items.some((item) => item.issue === null)) {
      return { ok: false, code: 'no-question', reason: 'ce run ne porte aucune question exploitable' };
    }
    return { ok: true };
  }
  if (meta.status !== 'A_VALIDER') return { ok: false, code: 'not-a-valider', reason: 'seul un run A_VALIDER ou A_REPONDRE se décide' };
  if ((meta.proposals?.length ?? 0) === 0) return { ok: false, code: 'no-proposal', reason: 'ce run ne porte aucune proposition' };
  if (decision?.outcome === 'authorized') return { ok: false, code: 'already-authorized', reason: 'une suite autorisée existe déjà pour ce run' };
  return { ok: true };
}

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
  /** Propositions du CR (run A_VALIDER) ; null sinon. */
  proposals: ProposalsView | null;
  /** Questions du CR (bloc, motif ou meta.json) ; null sans question. */
  questions: QuestionsDetail | null;
  /** Suite autorisée : ce qu'Arnaud a accordé ; null hors suite autorisée. */
  authorization: RunAuthorization | null;
  /** Suite autorisée : appels réellement faits avec les outils accordés (lus dans le transcript) ; null hors suite autorisée. */
  grantedCalls: GrantedCall[] | null;
  /** Journal détaillé purgé par la rétention (ADR-0028) : date de la purge ; null sinon (le CR reste lisible). */
  transcriptPurgedAt?: string | null;
}

/** Ce que GET /api/runs/:id ajoute au résumé : propositions et appels accordés, calculés par la route. */
export interface DetailExtras {
  proposals: ProposalsView | null;
  grantedCalls: GrantedCall[] | null;
  /** Envoi possible, brouillon et réponses héritées, calculés par la route ; sans eux, `questions` sert des valeurs vides. */
  questionsExtras?: QuestionsExtras;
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
    ...(isQuietTodoRead(meta.action, meta.status) && { quietTodo: true as const }),
    readAt: entry.marks.readAt,
    hasTranscript: entry.hasTranscript,
    outputsCount: meta.outputs?.length ?? 0,
    proposalsCount: meta.proposals?.length ?? 0,
    questionsCount: answerableQuestions(meta),
    decision: entry.decision ?? null,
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

function withQuestionsExtras(view: QuestionsView | null, extras: QuestionsExtras | undefined): QuestionsDetail | null {
  if (view === null) return null;
  return { ...view, ...(extras ?? { answerable: null, draft: null, inherited: Object.create(null) as Record<string, InheritedAnswer> }) };
}

export function runDetail(
  entry: IndexedRun, report: ParsedReport | null, chain: ChainView = EMPTY_CHAIN, extras: DetailExtras = { proposals: null, grantedCalls: null },
): RunDetail {
  return {
    ...runSummary(entry),
    ...chain,
    meta: entry.meta,
    marks: entry.marks,
    // Le bloc brut `propositions` s'affiche en cartes, pas en Markdown ; report.md sur disque reste intact.
    report: report === null ? null : { ...report, body: stripQuestionsBlock(stripProposalsBlock(report.body)) },
    reportError: null,
    outputs: (entry.meta.outputs ?? []).map((file, n) => ({ n, name: path.basename(file), path: file })),
    permissionDenials: entry.meta.permissionDenials,
    proposals: extras.proposals,
    questions: withQuestionsExtras(questionsView(entry.meta, report?.body ?? null), extras.questionsExtras),
    authorization: entry.meta.authorization ?? null,
    grantedCalls: entry.meta.authorization ? extras.grantedCalls ?? [] : null,
    transcriptPurgedAt: entry.hasTranscript ? null : entry.transcriptPurgedAt ?? null,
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
    proposalsCount: 0,
    questionsCount: 0,
    decision: null,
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
  /** Fiche d'agent du fournisseur sous laquelle tourne l'action (ADR-0021) ; null sinon. */
  agent: string | null;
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
    agent: action.runner === 'claude' ? action.agent ?? null : null,
    proposableTools: action.runner === 'claude' ? [...(action.proposableTools ?? [])] : [],
    params: action.params.map(paramSummary),
    stateRun,
  };
}

export type InboxGroupKey = 'a-repondre' | 'a-valider' | 'echecs' | 'partiels' | 'ok';

/** Groupes de la boîte CR, dans l'ordre d'affichage (AC-3) ; EN_COURS n'appartient à aucun groupe. */
export const INBOX_ORDER: readonly { key: InboxGroupKey; statuses: readonly RunStatus[] }[] = [
  { key: 'a-repondre', statuses: ['A_REPONDRE'] },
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
 * A_VALIDER qui porte des propositions, n'est pas décidé et n'a pas de suite : il reste dans la boîte, lu ou non
 * (ADR-0015). Une suite sans autorisation (réponses à ses questions, Continuer avec une précision) le traite aussi :
 * il en sort comme tout run qui a une suite (ADR-0012), et la décision passe à la suite.
 */
const awaitsDecision = (run: RunSummary): boolean =>
  run.status === 'A_VALIDER' && (run.proposalsCount ?? 0) > 0 && !run.decision && !(run.childrenCount ?? 0);

/**
 * A_REPONDRE qui porte au moins une question exploitable, sans classement sans réponse ni suite : il reste dans la
 * boîte, lu ou non, tant que les questions n'ont pas reçu de réponse (ADR-0025). Sans question exploitable, ou classé,
 * il suit la règle ordinaire (il sort une fois lu).
 */
const awaitsAnswer = (run: RunSummary): boolean =>
  run.status === 'A_REPONDRE' && (run.questionsCount ?? 0) > 0 && !run.decision && !(run.childrenCount ?? 0);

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
    .filter((run) => groupOf.has(run.status) && !run.quietTodo && (awaitsDecision(run) || awaitsAnswer(run) || (run.readAt === null && !(run.childrenCount ?? 0))))
    .map((run) => ({ ...run, group: groupOf.get(run.status)! }))
    .sort((a, b) => rank.get(a.status)! - rank.get(b.status)! || byStartDesc(a, b));
  const byStatus: Record<string, number> = {};
  for (const item of items) byStatus[item.status] = (byStatus[item.status] ?? 0) + 1;
  return { items, total: items.length, byStatus };
}
