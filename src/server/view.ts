// Projections de l'API : ce que le dashboard reçoit d'un run iZy OS.

import path from 'node:path';
import { runFactsOf } from '../contract/run-facts.ts';
import type {
  ActionsJourney, ActionsJourneyStep, AncestorOutputs, AnswerableView, AuthorizableView, ChainRef, ContinuableView, InboxGroup, InboxItem, InboxResponse,
  InheritedAnswer, OutputLink, OutputState, ProposalView, ProposalsView, QuestionsExtras, RunCloudView, RunDetail, RunParamPreview,
  RunsSubjectRef, RunSummary, SendDetail, TargetRefusal, TargetView,
} from '../contract/runs.ts';
import { DETAILS_KEYS } from '../registry/schema.ts';
import type { Action, ActionParam } from '../registry/schema.ts';
import { paramPreviewOf } from '../registry/view.ts';
import { readRunTrigger } from '../autonomy/triggers.ts';
import { currentConfig } from '../config.ts';
import { resolveModel } from '../runs/model.ts';
import type { DefaultModel } from '../runs/model.ts';
import { looksQueued } from '../runs/queue.ts';
import { proposalProblem, proposalsFingerprint, readProposals, stripFencedBlocks, stripProposalsBlock } from '../runs/proposals.ts';
import { extractQuestions, questionsFingerprint, readQuestions, stripQuestionsBlock } from '../runs/questions.ts';
import type { Question } from '../runs/questions.ts';
import type { Answer, AnswersFile } from '../runs/answers.ts';
import { readPieces } from '../subjects/pieces.ts';
import { isFinal, RETRYABLE } from '../runs/status.ts';
import { firstSendRefusal, once } from '../runs/send-steps.ts';
import type { OriginSource, SendRefusal } from '../runs/send-steps.ts';
import { isQuietTodoRead } from '../runs/todo.ts';
import { autoReadReason } from '../runs/autoread.ts';
import type { RunStatus } from '../runs/status.ts';
import { readDeclenchements, readRunAuto } from '../runs/store.ts';
import type { Declenchement, RunAuthorization, RunMarks, RunMeta } from '../runs/store.ts';
import { composeQuestionsText, decisionMarkOf, isLocked, openQuestionIds, paramsForSend, questionStates, sendStateOf, stringParams, treatedOf } from '../runs/sends.ts';
import type { QuestionState, SendState, SendView } from '../runs/sends.ts';
import type { TreatedItem } from '../runs/treated.ts';
import { declaresQuestions, questionsParamName, sendOriginOf } from './index.ts';
import { safeDisplayName } from './open.ts';
import type { IndexedRun, ParsedReport, RunDecision } from './index.ts';
import type { RelevesRecord } from '../runs/releves.ts';
import { isPiecesRun } from './pieces.ts';
import type { PiecesView } from './pieces.ts';
import type { GrantedCall } from './steps.ts';

// Types de réponse : contrat partagé avec le front (ADR-0060, src/contract/runs.ts), réexportés pour les modules du serveur.
export type {
  ActionsJourney, ActionsJourneyStep, AnswerableView, AuthorizableView, ChainRef, ContinuableView, InheritedAnswer, OutputLink, OutputState,
  ProposalView, ProposalsView, QuestionsExtras, RunCloudView, RunDetail, RunParamPreview, RunsSubjectRef, RunSummary, SendDetail, TargetView,
};

/** Vue de `meta.cloud` (déjà revalidé par normalizeMeta) ; null pour un run local. */
export function runCloudOf(meta: RunMeta): RunCloudView | null {
  const cloud = meta.cloud;
  if (!cloud) return null;
  return {
    kind: cloud.depot !== undefined ? 'depot' : 'passage',
    debut: cloud.debut,
    depose: cloud.depose,
    paquet: cloud.paquet ? { construitLe: cloud.paquet.construitLe, empreinte: cloud.paquet.sha256.slice(0, 12) } : null,
    rapatrieDe: cloud.rapatrieDe,
    rapatrieLe: meta.endedAt ?? meta.createdAt,
  };
}

/** Durée d'un run rapatrié : du départ dans le cloud au dépôt ; null sans l'une des deux heures ou si elles se contredisent. */
function cloudDuration(cloud: RunCloudView): number | null {
  if (cloud.debut === null || cloud.depose === null) return null;
  const ms = Date.parse(cloud.depose) - Date.parse(cloud.debut);
  return Number.isFinite(ms) && ms >= 0 ? ms : null;
}

export interface ChainView {
  parent: ChainRef | null;
  /** `parentRunId` écrit mais run d'origine absent de l'index : « run d'origine introuvable ». */
  parentMissing: boolean;
  children: ChainRef[];
  replays: ChainRef[];
  /** Original d'une relance, résolu ; null s'il est introuvable ou sans relance. */
  replayOfRef: ChainRef | null;
  rootRunId?: string | null;
  continuable: ContinuableView | null;
  /** Calculé comme `continuable` (run final de runner claude seulement) ; null sinon. */
  authorizable: AuthorizableView | null;
}

export const EMPTY_CHAIN: ChainView = {
  parent: null, parentMissing: false, children: [], replays: [], replayOfRef: null, rootRunId: null, continuable: null, authorizable: null,
};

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
  decision: RunDecision | null = null, lock: { locked: boolean; targetRunId: string | null } | null = null,
): AnswerableView {
  const refuse = (code: string, reason: string): AnswerableView => ({ ok: false, code, reason });
  if (!continuable.ok) return continuable;
  // Origine verrouillée par un envoi en cours ou à valider (ADR-0031) : l'écran de réponse est grisé, Continuer reste permis.
  if (lock?.locked) return refuse('sent', sentReason(lock.targetRunId));
  if (!questions?.items.some((item) => item.issue === null)) return refuse('no-question', 'aucune question exploitable à répondre');
  // Classement sans réponse (sur un A_REPONDRE seulement), réponses déjà parties, suite automatique : étapes communes avec
  // l'envoi (src/runs/send-steps.ts), dans l'ordre du serveur.
  const source = indexOriginSource(meta, { sends: () => [], decision, children, answers: () => ({ file, unreadable: false }) });
  const refusal = firstSendRefusal(['refused', 'already-answered', 'auto-answered'], source);
  if (refusal !== null) return { ok: false, ...answerRefusal(refusal) };
  return { ok: true };
}

/**
 * Source de l'origine d'un envoi depuis l'index (adapter du serveur, refus rapide ; le CLI fait foi) : questions du
 * meta.json, marque `decision` dérivée par l'index, brouillon donné par l'appelant, statut d'une suite pris aux enfants
 * indexés, suite automatique `geste: 'repondre'` parmi eux (ADR-0047).
 */
export function indexOriginSource(
  meta: RunMeta,
  io: {
    sends: () => SendView[]; decision: RunDecision | null; children: readonly IndexedRun[];
    answers: () => { file: AnswersFile | null; unreadable: boolean };
  },
): OriginSource {
  return {
    status: meta.status,
    questions: once(() => readQuestions(meta.questions ?? null)),
    sends: once(io.sends),
    refused: () => io.decision?.outcome === 'refused',
    draft: once(io.answers),
    childStatus: (runId) => io.children.find((candidate) => candidate.folder === runId)?.meta.status ?? null,
    automaticAnswer: () => io.children.find((candidate) => readRunAuto((candidate.meta as { auto?: unknown }).auto)?.geste === 'repondre'
      && !RETRYABLE.includes(candidate.meta.status))?.folder ?? null,
  };
}

/** Code et raison du serveur pour les refus partagés par Répondre et l'envoi (classement, réponses parties, suite automatique). */
export function answerRefusal(refusal: SendRefusal): { code: string; reason: string } {
  if (refusal.step === 'refused') return { code: 'refused', reason: 'les questions sont classées sans réponse : annuler le classement d’abord' };
  if (refusal.step === 'auto-answered') {
    return { code: 'already-answered', reason: `iZy OS a déjà répondu à ta place (${refusal.runId}) : une suite est en cours ou terminée` };
  }
  return { code: 'already-answered', reason: 'ces réponses sont déjà envoyées : une suite est en cours ou terminée' };
}

/** Raison du verrou d'une origine (code `sent`). */
export const sentReason = (targetRunId: string | null): string =>
  `les questions sont envoyées${targetRunId === null ? '' : ` à ${targetRunId}`} : valider ou classer la révision d’abord`;

// --- envois de questions (#30, ADR-0031) ----------------------------------------------------------------------------

/** Ce que la vue lit de l'index pour les envois ; les liens sont facultatifs (doubles de test) : sans eux, aucun envoi. */
export interface SendIndex {
  get(id: string): IndexedRun | undefined;
  targetsOf?(originId: string): IndexedRun[];
  chainOf?(rootId: string): IndexedRun[];
  rootOf?(id: string): string | null;
}

/** Marque de la racine relue de marks.json (donnée modifiable) : `accepted` ou `refused` avec une date valide ; null sinon. */
export function decisionMark(marks: RunMarks): { outcome: 'accepted' | 'refused'; at: string } | null {
  return decisionMarkOf(marks.decision);
}

/** Envoi dont `root` est la racine de la cible : chaîne relue dans l'index, marque lue directement dans marks.json de la racine. */
export function sendViewOf(root: IndexedRun, index: SendIndex): SendView {
  const mark = decisionMark(root.marks);
  const chain = (index.chainOf?.(root.folder) ?? [root]).map((run) => ({
    id: run.folder,
    status: run.meta.status as string,
    createdAt: run.meta.createdAt,
    finishedAt: isFinal(run.meta.status) ? run.meta.endedAt : null,
    treated: Array.isArray(run.meta.treatedQuestions) ? run.meta.treatedQuestions : null,
  }));
  return {
    rootId: root.folder,
    sentIds: [...(root.meta.questionsFrom?.ids ?? [])],
    createdAt: root.meta.createdAt,
    rootDecision: mark?.outcome ?? null,
    acceptedAt: mark?.outcome === 'accepted' ? mark.at : null,
    chain,
  };
}

/**
 * Envois d'une origine : les cibles liées par l'index dont l'empreinte colle encore aux questions du meta.json d'origine.
 * Une empreinte qui ne colle plus (meta.json d'origine réécrit) écarte l'envoi, avec un avertissement ; jamais d'exception.
 */
export function originSends(origin: IndexedRun, index: SendIndex): { sends: SendView[]; warnings: string[] } {
  const linked = index.targetsOf?.(origin.folder) ?? [];
  if (linked.length === 0) return { sends: [], warnings: [] };
  const questions = readQuestions(origin.meta.questions ?? null);
  const fingerprint = questions === null ? null : questionsFingerprint(questions);
  const sends: SendView[] = [];
  const warnings: string[] = [];
  for (const target of linked) {
    if (fingerprint === null || target.meta.questionsFrom?.fingerprint !== fingerprint) {
      warnings.push(`envoi ${target.folder} ignoré : les questions de ce run ont changé depuis l’envoi, il ne verrouille plus rien`);
      continue;
    }
    sends.push(sendViewOf(target, index));
  }
  return { sends, warnings };
}

/** Racine de la chaîne cible à laquelle appartient ce run (lui-même ou son ancêtre) ; null hors chaîne d'envoi. */
export function targetRootOf(entry: IndexedRun, index: SendIndex): IndexedRun | null {
  const rootId = entry.meta.parentRunId ? index.rootOf?.(entry.folder) ?? null : entry.folder;
  const root = rootId === null ? undefined : index.get(rootId);
  return root && sendOriginOf(root.meta) !== null ? root : null;
}

export const VALIDATION_REASONS: Record<string, string> = {
  'not-a-target': 'ce run n’est pas la cible d’un envoi de questions',
  superseded: 'un envoi plus récent existe pour ces questions : seule la dernière révision se valide',
  running: 'un run de la chaîne tourne encore',
  failed: 'le dernier run de la chaîne a échoué : relancer la révision ou la classer',
  'already-decided': 'la révision est classée : annuler le classement d’abord',
};

/** Un envoi plus récent que `sends[position]` existe : date lue (`Date.parse`), puis ordre de l'index à date égale. */
function isSuperseded(sends: readonly SendView[], position: number): boolean {
  const send = sends[position]!;
  return sends.some((other, at) => at !== position
    && (timeOf(other.createdAt) > timeOf(send.createdAt) || (timeOf(other.createdAt) === timeOf(send.createdAt) && at > position)));
}

/**
 * « Valider la révision » est-il possible pour la chaîne dont `root` est la racine ? `true`, ou le code de refus :
 * `not-a-target`, `superseded`, `running`, `failed`, `already-decided`. Une validation déjà posée est un succès (idempotent).
 * Lit la marque de la racine, jamais la décision `authorized` que l'index déduit d'une suite (ADR-0031).
 */
export function checkValidatable(root: IndexedRun, index: SendIndex): true | Exclude<TargetRefusal, 'stale'> {
  const origin = sendOriginOf(root.meta);
  if (origin === null) return 'not-a-target';
  // Envoi écarté (origine introuvable, empreinte qui ne colle plus) : plus vu comme une cible (ADR-0031, « Relecture »).
  const originEntry = index.get(origin);
  if (originEntry === undefined) return 'not-a-target';
  const { sends } = originSends(originEntry, index);
  const position = sends.findIndex((candidate) => candidate.rootId === root.folder);
  if (position < 0) return 'not-a-target';
  const send = sends[position]!;
  if (send.rootDecision === 'accepted') return true;
  // Plus récent : date lue (`Date.parse`), puis ordre de l'index à date égale ; les envois écartés ne comptent pas.
  const later = isSuperseded(sends, position);
  if (later) return 'superseded';
  const state = sendStateOf(send);
  if (state === 'running') return 'running';
  if (send.rootDecision === null && state === 'reopened') return 'failed';
  if (send.rootDecision === 'refused') return 'already-decided';
  return true;
}

/** Ce que le détail d'un run de chaîne cible ajoute : lien vers l'origine, état de l'envoi, validation possible. */
export function targetView(entry: IndexedRun, index: SendIndex): TargetView | null {
  const root = targetRootOf(entry, index);
  const originRunId = root === null ? null : sendOriginOf(root.meta);
  if (root === null || originRunId === null) return null;
  const send = sendViewOf(root, index);
  const warnings: string[] = [];
  const origin = index.get(originRunId);
  if (origin === undefined) warnings.push(`run d’origine ${originRunId} introuvable`);
  else if (!originSends(origin, index).sends.some((candidate) => candidate.rootId === root.folder)) {
    warnings.push(`les questions de ${originRunId} ont changé depuis l’envoi : l’origine n’est plus verrouillée`);
  }
  const siblings = origin === undefined ? [] : originSends(origin, index).sends;
  const position = siblings.findIndex((candidate) => candidate.rootId === root.folder);
  return {
    originRunId, rootRunId: root.folder, state: sendStateOf(send), treated: [...treatedOf(send).values()],
    validatable: warnings.length > 0 ? 'stale' : checkValidatable(root, index),
    superseded: position >= 0 && isSuperseded(siblings, position), warnings,
  };
}

export interface SendExtras {
  send: SendDetail;
  questionStates: Record<string, QuestionState>;
  sends: { rootId: string; state: SendState; createdAt: string; sentIds: string[] }[];
  target: TargetView | null;
}

export const EMPTY_SEND: SendExtras = {
  send: { compatible: [], preview: null, lock: { locked: false, targetRunId: null, state: null }, unavailable: null, warnings: [] },
  questionStates: {},
  sends: [],
  target: null,
};

/**
 * Envoi des questions d'un run d'origine pour son détail : actions compatibles, aperçu, verrou, état de chaque question et
 * de chaque envoi, et lien vers l'origine pour une cible. Sources : le meta.json d'origine seulement, jamais le CR.
 */
export function sendExtras(
  entry: IndexedRun, index: SendIndex, actions: readonly Action[], draft: AnswersFile | null, operator?: string,
  children: readonly IndexedRun[] = [],
): SendExtras {
  const { sends, warnings } = originSends(entry, index);
  const questions = readQuestions(entry.meta.questions ?? null);
  const target = targetView(entry, index);
  const exploitable = questions?.some((item) => item.issue === null) ?? false;
  const lock = isLocked(sends);
  let preview: SendDetail['preview'] = null;
  if (questions !== null && exploitable && isFinal(entry.meta.status)) {
    const ids = openQuestionIds(questions, sends);
    if (ids.length > 0) {
      const valid = draft !== null && draft.fingerprint === questionsFingerprint(questions) ? draft : null;
      try {
        const text = composeQuestionsText({
          origin: {
            id: entry.folder, actionId: entry.meta.actionId,
            actionLabel: typeof entry.meta.action.label === 'string' && entry.meta.action.label !== '' ? entry.meta.action.label : entry.meta.actionId,
            params: paramsForSend(stringParams(entry.meta.params), questionsParamName(entry.meta.action), entry.meta.questionsFrom ?? null),
          },
          questions, draft: valid, ids, ...(operator !== undefined && { operator }),
        });
        preview = {
          count: ids.length,
          withDraft: ids.filter((id) => valid !== null && Object.hasOwn(valid.answers, id)).length,
          bytes: Buffer.byteLength(text, 'utf8'),
        };
      } catch {
        // Aucun délimiteur libre : l'envoi se refuse à la composition, l'aperçu est absent.
        preview = null;
      }
    }
  }
  const compatible = exploitable && isFinal(entry.meta.status)
    ? actions.filter((action) => action.runner === 'claude' && action.params.some((param) => param.type === 'questions'))
      .map((action) => ({ id: action.id, label: action.label }))
    : [];
  // Mêmes refus que la route d'envoi (`refused`, `already-answered`) : l'écran grise le bouton avec la raison, sans 409 à l'essai.
  let unavailable: SendDetail['unavailable'] = null;
  if (exploitable && isFinal(entry.meta.status) && !lock.locked) {
    const verdict = checkAnswerable(entry.meta, { ok: true }, questionsView(entry.meta, null), draft, children, entry.decision ?? null);
    if (!verdict.ok && (verdict.code === 'refused' || verdict.code === 'already-answered')) unavailable = { code: verdict.code, reason: verdict.reason };
  }
  return {
    send: { compatible, preview, lock, unavailable, warnings: [...warnings, ...(target?.warnings ?? [])] },
    questionStates: questions === null ? {} : questionStates(questions, sends),
    sends: sends.map((send) => ({ rootId: send.rootId, state: sendStateOf(send), createdAt: send.createdAt, sentIds: send.sentIds })),
    target,
  };
}

/**
 * Vue des questions sans celles qu'un envoi validé a traitées : base de la saisie, du contrôle `validateAnswers` et de la
 * consigne de réponse après validation (ADR-0031). L'empreinte reste celle des questions affichées.
 */
export function withoutTreated(view: QuestionsView, states: Record<string, QuestionState>): QuestionsView {
  return { ...view, items: view.items.filter((item) => states[item.id]?.state !== 'treated') };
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
  // Suites terminées sur un état technique (RETRYABLE) : l'accord peut être redonné (ADR-0015, « a pu écrire en partie »).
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
  };
}

/** Ce que GET /api/runs/:id ajoute au résumé : propositions et appels accordés, calculés par la route. */
export interface DetailExtras {
  proposals: ProposalsView | null;
  grantedCalls: GrantedCall[] | null;
  /** Envois de questions, calculés par la route ; sans eux, valeurs vides (`EMPTY_SEND`). */
  sendExtras?: SendExtras;
  /** Envoi possible, brouillon et réponses héritées, calculés par la route ; sans eux, `questions` sert des valeurs vides. */
  questionsExtras?: QuestionsExtras;
  /** État de chaque fichier produit (même ordre que `meta.outputs`), calculé par la route ; sans lui, `unknown`. */
  outputStates?: readonly OutputState[];
  /** Pièces des ancêtres d'une suite, groupées par run d'origine (#250), calculées par la route ; sans elles, `[]`. */
  ancestorOutputs?: readonly AncestorOutputs[];
  /** Pièces proposées et leur état (ADR-0053), calculées par la route ; sans elles, `null`. */
  pieces?: PiecesView | null;
  /** Run de rapatriement d'un run cloud (ADR-0056), cherché par la route dans l'index ; sans lui, `null`. */
  cloudRetrieval?: ChainRef | null;
}

/**
 * Lecture affichée d'un run (#217, ADR-0061) : la marque d'Arnaud d'abord ; sans elle, un run lu d'office se lit à sa fin,
 * sauf s'il a été remis « non lu » (`unreadAt`). `autoRead` n'est rendu que si la règle seule fait la lecture.
 */
function readingOf(entry: IndexedRun): Pick<RunSummary, 'readAt' | 'autoRead'> {
  const marked = entry.marks.readAt;
  if (marked !== null) return { readAt: marked };
  if (Object.hasOwn(entry.marks, 'unreadAt')) return { readAt: null };
  const reason = autoReadReason(entry.meta);
  if (reason === null) return { readAt: null };
  return { readAt: entry.meta.endedAt ?? entry.meta.createdAt, autoRead: reason };
}

export function runSummary(entry: IndexedRun): RunSummary {
  const { meta } = entry;
  const cloud = runCloudOf(meta);
  return {
    id: entry.folder,
    actionId: meta.actionId,
    label: typeof meta.action.label === 'string' && meta.action.label !== '' ? meta.action.label : meta.actionId,
    provider: meta.provider,
    runner: meta.runner,
    status: meta.status,
    cause: meta.cause,
    createdAt: meta.createdAt,
    startedAt: cloud ? cloud.debut ?? meta.startedAt : meta.startedAt,
    endedAt: meta.endedAt,
    durationMs: cloud ? cloudDuration(cloud) : meta.durationMs,
    costUsd: meta.costUsd,
    model: meta.model ?? null,
    costByModel: meta.costByModel ?? null,
    sessionId: meta.sessionId,
    parentRunId: meta.parentRunId,
    rootRunId: meta.rootRunId ?? null,
    replayOf: meta.replayOf ?? null,
    childrenCount: entry.childrenCount ?? 0,
    ...(isQuietTodoRead(meta.action, meta.status) && { quietTodo: true as const }),
    ...readingOf(entry),
    hasTranscript: entry.hasTranscript,
    outputsCount: meta.outputs?.length ?? 0,
    proposalsCount: meta.proposals?.length ?? 0,
    questionsCount: answerableQuestions(meta),
    decision: entry.decision ?? null,
    ...queueView(entry),
    paramPreview: paramPreviewOf(meta),
    resume: meta.resume ?? null,
    ...automaticOf(meta),
    // Absent pour un run local : les résumés d'avant #7 restent identiques.
    ...(cloud !== null && { cloud }),
  };
}

/** Clé du déclencheur d'un run de déclencheur (jamais d'un geste automatique, qui l'emporte), revalidée ; null sinon. */
function automaticKeyOf(meta: IndexedRun['meta']): string | null {
  if (readRunAuto((meta as { auto?: unknown }).auto) !== null) return null;
  return readRunTrigger((meta as { declencheur?: unknown }).declencheur)?.cle ?? null;
}

/** Marque « Auto » d'un run (ADR-0050) : champs `auto` et `declencheur` relus, donc revalidés ; le geste l'emporte s'ils sont forgés ensemble. */
function automaticOf(meta: IndexedRun['meta']): Pick<RunSummary, 'automatic' | 'automaticSource'> {
  if (readRunAuto((meta as { auto?: unknown }).auto) !== null) return { automatic: 'geste', automaticSource: null };
  const trigger = readRunTrigger((meta as { declencheur?: unknown }).declencheur);
  if (trigger !== null) return { automatic: 'declencheur', automaticSource: trigger.source };
  return { automatic: null, automaticSource: null };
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

/** `meta` sans `outputs` (copie : l'entrée indexée n'est jamais modifiée). */
function withoutOutputs(meta: RunMeta): RunMeta {
  const { outputs: _outputs, ...rest } = meta;
  return rest as RunMeta;
}

/** Nom affiché d'un fichier produit : base du chemin, contrôles, caractères de format et substituts isolés remplacés par `?`, 200 caractères au plus. */
function displayName(file: unknown): string {
  return safeDisplayName(typeof file === 'string' ? file : '');
}

/** Ligne de la section « Fichiers produits » écrite par `appendixSections` : `- [nom](file:///…)` (`file://serveur/…` pour un chemin UNC). */
const OUTPUT_APPENDIX_LINE = /^- \[.*\]\(file:\/\/.*\)$/;

/**
 * Rend le compte rendu sans sa dernière section « Fichiers produits » quand elle suit le format que `src/runs/report.ts`
 * (`appendixSections`) ajoute après le corps : un titre, puis uniquement des lignes `- [nom](file:///…)`. Ces liens portent
 * les chemins absolus des fichiers (#98) : la page d'un run liste les fichiers par `outputs`, sans chemin. Une section de même
 * titre écrite par l'agent (autre contenu) reste intacte. `report.md` sur disque n'est pas touché ; autres sections gardées.
 */
export function stripOutputsAppendix(report: string, hasOutputs: boolean): string {
  // Sans fichier produit déclaré, `report.ts` n'a rien ajouté : une section de ce titre vient de l'agent.
  if (!hasOutputs) return report;
  const heading = /(^|\n)## Fichiers produits\r?\n\r?\n/g;
  let last: RegExpExecArray | null = null;
  for (let found = heading.exec(report); found !== null; found = heading.exec(report)) last = found;
  if (last === null) return report;
  const lines = report.slice(last.index + last[0].length).trimEnd().split(/\r?\n/);
  if (lines.length === 0 || !lines.every((line) => OUTPUT_APPENDIX_LINE.test(line))) return report;
  return report.slice(0, last.index).trimEnd();
}

const withoutQuality = (marks: IndexedRun['marks']): IndexedRun['marks'] => {
  const { qualite: _qualite, ...rest } = marks;
  return rest as IndexedRun['marks'];
};

/** Le bloc brut `pieces` d'un run `fournit: pieces` s'affiche en cases à cocher, pas en Markdown (ADR-0053) ; report.md reste intact. */
function stripPiecesBlock(body: string, meta: RunMeta): string {
  return isPiecesRun(meta) ? stripFencedBlocks(body, 'pieces') : body;
}

/** Le bloc brut `releves` d'un run `fournit: releves` est une donnée non fiable : la page du run montre ce qui est entré (`meta.releves`), pas le bloc (ADR-0057, R202). */
function stripRelevesBlock(body: string, meta: RunMeta): string {
  return (meta.action as { provides?: unknown } | null | undefined)?.provides === 'releves' ? stripFencedBlocks(body, 'releves') : body;
}

export function runDetail(
  entry: IndexedRun, report: ParsedReport | null, chain: ChainView = EMPTY_CHAIN, extras: DetailExtras = { proposals: null, grantedCalls: null },
): RunDetail {
  return {
    ...runSummary(entry),
    ...chain,
    automaticKey: automaticKeyOf(entry.meta),
    declenchements: readDeclenchements(entry.meta.declenchements),
    // Faits lus par le front (ADR-0060) : projection du meta normalisé de l'index, jamais du JSON brut (ADR-0015).
    facts: runFactsOf(entry.meta),
    // Copie sans `outputs` : les chemins absolus des fichiers produits ne quittent pas le serveur (#98). Gardée pour les
    // tests de l'API ; le front lit `facts`.
    meta: withoutOutputs(entry.meta),
    // La marque `qualite` (ADR-0039) est une donnée relue du disque que rien n'affiche dans le détail : elle ne sort pas du serveur.
    marks: withoutQuality(entry.marks),
    subjectPieces: readPieces(entry.meta.subjectPieces),
    pieces: extras.pieces ?? null,
    // Résumé du rangement des relevés (ADR-0057), relu et revalidé par `readMeta` ; `null` pour une action sans `fournit: releves`.
    releves: entry.meta.releves ?? null,
    // Le bloc brut `propositions` s'affiche en cartes, pas en Markdown ; report.md sur disque reste intact.
    report: report === null ? null : { ...report, body: stripOutputsAppendix(stripRelevesBlock(stripPiecesBlock(stripQuestionsBlock(stripProposalsBlock(report.body)), entry.meta), entry.meta), Array.isArray(entry.meta.outputs) && entry.meta.outputs.length > 0) },
    outputs: (Array.isArray(entry.meta.outputs) ? entry.meta.outputs : []).map((file: unknown, n) => ({
      n, name: displayName(file), state: extras.outputStates?.[n] ?? 'unknown',
    })),
    // Ancêtres d'une suite (#250) : `[]` sans parent, le reste du détail ne change pas.
    ancestorOutputs: [...(extras.ancestorOutputs ?? [])],
    permissionDenials: entry.meta.permissionDenials,
    proposals: extras.proposals,
    questions: withQuestionsExtras(questionsView(entry.meta, report?.body ?? null), extras.questionsExtras),
    authorization: entry.meta.authorization ?? null,
    grantedCalls: entry.meta.authorization ? extras.grantedCalls ?? [] : null,
    transcriptPurgedAt: entry.hasTranscript ? null : entry.transcriptPurgedAt ?? null,
    ...(extras.sendExtras ?? EMPTY_SEND),
    ...(entry.meta.cloud && { cloudRetrieval: extras.cloudRetrieval ?? null }),
  };
}

/** Tri des runs : début (ou création) décroissant. */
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
  /** Description du fournisseur (ADR-0034 §2) : texte brut, jamais interprété ; null sans description. */
  description: string | null;
  /** Texte du fournisseur pour l'infobulle d'action (ADR-0040) : texte brut, jamais interprété ; null sans `details`. */
  details: { depart?: string; deroule?: string; arrivee?: string } | null;
  /** Globs `outputs` tels que déclarés au manifeste (relatifs au cwd de l'action, jamais de chemin absolu) : partie Arrivée. */
  outputs: string[];
  stateOf: string | null;
  /**
   * Action claude en mode skill : nom du skill, ou pour un `skill_file` le nom du dossier qui le contient (jamais
   * son chemin) ; null sinon.
   */
  skill: string | null;
  /** Fiche d'agent du fournisseur sous laquelle tourne l'action (ADR-0021) ; null sinon. */
  agent: string | null;
  /** Action claude qui déclare `contexte_sujet` (ADR-0045) : le formulaire propose les pièces du sujet à joindre. */
  subjectContext: boolean;
  /**
   * Modèle d'un lancement sans choix (ADR-0042) : `model:` du manifeste ou `defaultModel` (`named`, nom dans `name` : jamais le mot `model` en clé ou valeur dans /api/actions), celui de la fiche
   * d'agent (`agent`, l'OS ne le lit pas), ou celui de Claude Code (`claude-code`, `defaultModel: inherit`) ; null hors claude.
   */
  modelDefault: ModelDefault | null;
  /** Outils MCP que l'action peut proposer en fin de run (ADR-0015) ; vide hors action claude ou sans déclaration. */
  proposableTools: string[];
  params: { name: string; type: string; required: boolean; default?: string; pattern?: string }[];
  /**
   * Action à paramètre `questions` (ADR-0031) : elle ne se lance que par « Envoyer à… », jamais par le formulaire ni la
   * palette. Présent (à true) pour ces actions seulement.
   */
  questionsOnly?: true;
  /**
   * Action claude qui fournit la to-do Notion (`fournit: todo`, D174) : le dashboard ne pose un squelette de to-do que
   * si le registre en contient une. Présent (à true) pour ces actions seulement.
   */
  providesTodo?: true;
  /** Rôle proposition-notion (#38) : lancée depuis la page d'un sujet seulement, absente du catalogue des actions à lancer. */
  providesProposal?: true;
  /** Action cloud-trigger seulement : dernier run des actions qui déclarent `stateOf` vers elle ; null sinon. */
  stateRun: StateRun | null;
  /**
   * Valeurs de poste facultatives non réglées (#231, D479) : nom, description du manifeste, nombre de dossiers et de
   * règles retirés (jamais leur texte, qui peut porter un chemin). Présent seulement si quelque chose est tombé.
   */
  stationOmitted?: StationOmittedSummary[];
}

export interface StationOmittedSummary {
  name: string;
  description: string | null;
  addDirs: number;
  allowedTools: number;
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

/** Copie de `details` limitée aux trois clés connues (liste blanche) ; null sans texte. */
function detailsSummary(details: Action['details']): ActionSummary['details'] {
  if (details === undefined || details === null) return null;
  const out: NonNullable<ActionSummary['details']> = {};
  for (const key of DETAILS_KEYS) {
    const value = details[key];
    if (typeof value === 'string' && value !== '') out[key] = value;
  }
  return Object.keys(out).length > 0 ? out : null;
}

/** Nom affiché du skill d'une action : `skill`, sinon le dossier parent du `skill_file` ; null hors mode skill. */
function skillName(action: Action): string | null {
  if (action.runner !== 'claude') return null;
  if (action.skill !== undefined) return action.skill;
  if (action.skillFile !== undefined) return path.basename(path.dirname(action.skillFile)) || path.basename(action.skillFile);
  return null;
}

/**
 * Projection d'une action pour le dashboard. `stateRun` : parmi les runs iZy OS d'`index`, ceux dont l'action
 * déclare `stateOf` vers celle-ci (dans le registre ou dans l'instantané du run) ; le plus récent par `createdAt`.
 */
export type ModelDefault = { kind: 'named'; name: string } | { kind: 'agent' } | { kind: 'claude-code' };

/** Modèle d'un lancement sans choix (ADR-0042), même ordre que `resolveModel`. */
export function modelDefaultOf(action: Action, defaultModel: DefaultModel): ModelDefault | null {
  if (action.runner !== 'claude') return null;
  const model = resolveModel(action, null, defaultModel);
  if (model !== undefined) return { kind: 'named', name: model };
  return action.agent !== undefined ? { kind: 'agent' } : { kind: 'claude-code' };
}

export function actionSummary(
  action: Action, index: readonly IndexedRun[], registry: readonly Action[] = [], defaultModel: DefaultModel = currentConfig().values.defaultModel,
): ActionSummary {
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
    description: typeof action.description === 'string' && action.description !== '' ? action.description : null,
    details: detailsSummary(action.details),
    outputs: [...(action.outputs ?? [])],
    stateOf: action.stateOf ?? null,
    skill: skillName(action),
    agent: action.runner === 'claude' ? action.agent ?? null : null,
    subjectContext: action.runner === 'claude' && action.subjectContext === true,
    modelDefault: modelDefaultOf(action, defaultModel),
    proposableTools: action.runner === 'claude' ? [...(action.proposableTools ?? [])] : [],
    params: action.params.map(paramSummary),
    ...(declaresQuestions(action) && { questionsOnly: true as const }),
    ...(action.runner === 'claude' && action.provides === 'todo' && { providesTodo: true as const }),
    ...(action.runner === 'claude' && action.provides === 'proposition-notion' && { providesProposal: true as const }),
    stateRun,
    ...(action.stationOmitted !== undefined && action.stationOmitted.length > 0 && {
      stationOmitted: action.stationOmitted.map((entry) => ({
        name: entry.name, description: entry.description ?? null, addDirs: entry.addDirs.length, allowedTools: entry.allowedTools.length,
      })),
    }),
  };
}

export type InboxGroupKey = InboxGroup;

/** Groupes de la boîte CR, dans l'ordre d'affichage (AC-3) ; EN_COURS n'appartient à aucun groupe. */
export const INBOX_ORDER: readonly { key: InboxGroupKey; statuses: readonly RunStatus[] }[] = [
  { key: 'a-repondre', statuses: ['A_REPONDRE'] },
  { key: 'a-valider', statuses: ['A_VALIDER'] },
  { key: 'echecs', statuses: ['PANNE', 'ECHEC', 'TIMEOUT', 'ARRETE', 'INCONNU'] },
  { key: 'partiels', statuses: ['PARTIEL'] },
  { key: 'ok', statuses: ['OK'] },
];

export type { InboxItem };

/** Boîte CR (GET /api/inbox). */
export type Inbox = InboxResponse;

/**
 * A_VALIDER qui porte des propositions, n'est pas décidé et n'a pas de suite : il reste dans la boîte, lu ou non
 * (ADR-0015). Une suite sans autorisation (réponses à ses questions, Continuer avec une précision) le traite aussi :
 * il en sort comme tout run qui a une suite (ADR-0012), et la décision passe à la suite.
 */
export const awaitsDecision = (run: RunSummary): boolean =>
  run.status === 'A_VALIDER' && (run.proposalsCount ?? 0) > 0 && !run.decision && !(run.childrenCount ?? 0);

/**
 * A_REPONDRE qui porte au moins une question exploitable, sans classement sans réponse ni suite : il reste dans la
 * boîte, lu ou non, tant que les questions n'ont pas reçu de réponse (ADR-0025). Sans question exploitable, ou classé,
 * il suit la règle ordinaire (il sort une fois lu).
 */
export const awaitsAnswer = (run: RunSummary, openQuestions: number | undefined): boolean =>
  run.status === 'A_REPONDRE' && (openQuestions ?? run.questionsCount ?? 0) > 0 && !run.decision && !(run.childrenCount ?? 0);

/**
 * Ce que les envois de questions changent pour la boîte d'un run (D56, ADR-0031), calculé par la route depuis l'index :
 * `locked` : origine dont le dernier envoi est en cours ou à valider, hors boîte ; `openQuestions` : questions exploitables
 * non traitées d'une origine qui a des envois (règle d'ADR-0025 après validation ou réouverture) ; `targetPending` :
 * dernier run d'une chaîne cible finie dont la racine n'a pas de marque, dans la boîte lu ou non, jusqu'à Valider ou Classer.
 */
export interface InboxFlags {
  locked?: boolean;
  openQuestions?: number;
  targetPending?: boolean;
}

/** Date en millisecondes ; -Infinity si illisible (jamais NaN : les comparaisons restent ordonnées). */
const timeOf = (iso: string): number => (Number.isNaN(Date.parse(iso)) ? Number.NEGATIVE_INFINITY : Date.parse(iso));

/** Drapeaux d'envoi de la boîte pour les runs de l'index (D56) ; seuls les runs concernés ont une entrée. */
export function inboxFlagsOf(runs: readonly IndexedRun[], index: SendIndex): Map<string, InboxFlags> {
  const flags = new Map<string, InboxFlags>();
  const set = (id: string, patch: InboxFlags) => flags.set(id, { ...flags.get(id), ...patch });
  for (const run of runs) {
    // Une cible dont l'envoi est écarté n'est pas dans la boîte au titre de D56 ; un envoi dépassé (`superseded`) non plus :
    // il suit la règle ordinaire (il sort une fois lu). Seule une racine validable, ou refusée pour échec, attend Valider ou Classer.
    if (sendOriginOf(run.meta) !== null) {
      const verdict = checkValidatable(run, index);
      if (verdict === true || verdict === 'failed') {
        const send = sendViewOf(run, index);
        if (send.rootDecision === null && sendStateOf(send) !== 'running') {
          let latest: (typeof send.chain)[number] | null = null;
          for (const member of send.chain) if (latest === null || timeOf(member.createdAt) >= timeOf(latest.createdAt)) latest = member;
          if (latest !== null) set(latest.id, { targetPending: true });
        }
      }
    }
    if ((index.targetsOf?.(run.folder) ?? []).length > 0) {
      const { sends } = originSends(run, index);
      if (sends.length === 0) continue;
      const questions = readQuestions(run.meta.questions ?? null);
      set(run.folder, { locked: isLocked(sends).locked, openQuestions: questions === null ? 0 : openQuestionIds(questions, sends).length });
    }
  }
  return flags;
}

/**
 * Boîte CR : runs finaux non lus de la liste fusionnée et dédoublonnée, par rang de groupe puis du plus récent
 * au plus ancien sur `startedAt ?? createdAt`. Un run qui a une suite en sort (ADR-0012) ; une relance n'y touche pas.
 * `flags` (#30) : sans eux, la règle est celle d'avant les envois.
 */
export function buildInbox(summaries: RunSummary[], flags: ReadonlyMap<string, InboxFlags> = new Map()): Inbox {
  const rank = new Map<RunStatus, number>();
  const groupOf = new Map<RunStatus, InboxGroupKey>();
  INBOX_ORDER.forEach((group, position) => {
    for (const status of group.statuses) {
      rank.set(status, position);
      groupOf.set(status, group.key);
    }
  });
  const items: InboxItem[] = summaries
    .filter((run) => {
      if (!groupOf.has(run.status) || run.autoRead !== undefined) return false;
      const flag = flags.get(run.id);
      // Origine verrouillée par un envoi : le travail est chez la cible.
      if (flag?.locked) return false;
      return awaitsDecision(run) || awaitsAnswer(run, flag?.openQuestions) || flag?.targetPending === true
        || (run.readAt === null && !(run.childrenCount ?? 0));
    })
    .map((run) => ({ ...run, group: groupOf.get(run.status)! }))
    .sort((a, b) => rank.get(a.status)! - rank.get(b.status)! || byStartDesc(a, b));
  const byStatus: Record<string, number> = {};
  for (const item of items) byStatus[item.status] = (byStatus[item.status] ?? 0) + 1;
  return { items, total: items.length, byStatus };
}
