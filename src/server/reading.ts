// Lecture par requête (#193) : un module créé pour une seule requête HTTP à partir de l'index des runs, de l'instantané des
// sujets, du registre et de l'horloge. Il mémoïse les résumés de runs, les drapeaux d'envoi de la boîte et les rattachements
// aux sujets, et rend les vues de lecture qui les partagent : file « À décider », liste et fiche des sujets, boîte CR,
// qualité, et ce dont /api/health a besoin. Rien n'est gardé entre deux requêtes (ADR-0002, ADR-0009) : le module meurt
// avec la requête ; le registre y est lu une fois, à la première demande (ADR-0013).

import { hostname } from 'node:os';
import path from 'node:path';
import { declaredParams, prefillFor } from '../registry/journeys.ts';
import { SUBJECT_ID_PATTERN } from '../registry/schema.ts';
import type { Action, Journey } from '../registry/schema.ts';
import { checkContinuable, claudeConfigDir } from '../runs/continue.ts';
import { readQuestions } from '../runs/questions.ts';
import { questionStates, sendStateOf } from '../runs/sends.ts';
import { isFinal } from '../runs/status.ts';
import { runPath } from '../runs/store.ts';
import { listAttachments, MAX_ATTACHMENT_BYTES } from '../subjects/attachments.ts';
import { subjectDocuments } from '../subjects/documents.ts';
import type { DocumentAccess, DocumentProbeResult, DocumentRun, DocumentStep, SubjectDocuments } from '../subjects/documents.ts';
import { readFollowup } from '../subjects/followup.ts';
import { currentStepOf, subjectResume } from '../subjects/resume.ts';
import type { ResumeRun } from '../subjects/resume.ts';
import type { Subject } from '../subjects/store.ts';
import { subjectTimeline } from '../subjects/timeline.ts';
import type { Timeline, TimelineRun, TimelineSend } from '../subjects/timeline.ts';
import { parseQualityMark } from '../quality/mark.ts';
import { buildQualityReport } from '../quality/report.ts';
import type { QualityReport } from '../quality/report.ts';
import type { QualityRun } from '../quality/aggregate.ts';
import type { RegistryView } from './app.ts';
import { pjAccessOf } from './attachments.ts';
import { buildDecideQueue, decideKindOf, echeanceOf, isBrouillonPending, isBrouillonRun, isRecettePending, isRecetteRun, localDay } from './decide.ts';
import type { DecideItem, DecideQueue } from './decide.ts';
import { followupBadge, followupSummary } from './followup-view.ts';
import { sendOriginOf } from './index.ts';
import type { IndexedRun, RunIndex } from './index.ts';
import { brouillonMarkOf, recetteMarkOf } from './marks.ts';
import { isOpenBlockedOutput, PREVIEW_EXTENSIONS, realRootCache, resolveRunOutput } from './open.ts';
import type { OpenFs } from './open.ts';
import { isPiecesRun, loadPieceDecisions, MAX_PENDING_PIECES, piecesViewOf } from './pieces.ts';
import type { SearchCandidate, ReconcileCandidate } from './search.ts';
import { attachmentOf } from './subjects.ts';
import type { SubjectSnapshot } from './subjects.ts';
import {
  buildInbox, byStartDesc, checkAuthorizable, checkValidatable, inboxFlagsOf, originSends, proposalsView, questionsView, runSummary,
  targetRootOf, withoutTreated,
} from './view.ts';
import type { ContinuableView, Inbox, InboxFlags, QuestionsView, RunSummary, SendIndex } from './view.ts';

/** Runs rattachés listés sur la page d'un sujet (ADR-0029) ; le total réel est rendu à part. */
export const MAX_SUBJECT_RUNS = 200;
/** Entrées de `meta.outputs` prises par run pour les documents d'un sujet : le plafond de `collectOutputs` (ADR-0033). */
export const MAX_RUN_OUTPUTS = 50;
/** Texte de la liste des documents quand leur calcul échoue : la route ne tombe jamais pour cela. */
const NO_DOCUMENTS: SubjectDocuments = {
  groups: [], total: 0, runsScanned: 0, runsTotal: 0, partial: false, truncated: false, undeclared: [], warnings: ['documents indisponibles'],
  attachments: { maxBytes: MAX_ATTACHMENT_BYTES, writable: false, folderExists: false },
};

/** Ce que le module lit de l'index des runs : la liste, un run, son CR, et les liens quand l'index les tient. */
export type ReadingIndex = Pick<RunIndex, 'list' | 'get' | 'report'>
  & Partial<Pick<RunIndex, 'childrenOf' | 'rootOf' | 'targetsOf' | 'chainOf'>>;

/** Run rattaché à un sujet : résumé et mode (ADR-0029). */
export interface AttachedRun {
  summary: RunSummary;
  mode: 'explicite' | 'deduit';
}

/** Réponse d'une vue : statut HTTP et corps JSON, que la route renvoie tels quels. */
export interface ReadingReply {
  status: 200 | 404 | 422 | 503;
  body: Record<string, unknown>;
}

export interface ReadingDeps {
  index: ReadingIndex;
  /** Registre de la requête (ADR-0013) : appelé au plus une fois, à la première vue qui en a besoin. */
  registry: () => RegistryView;
  /** Instantané des sujets ; null sans index des sujets. Appelé au plus une fois. */
  subjects: () => SubjectSnapshot | null;
  /** Horloge, lue là où la vue en a besoin. */
  now: () => number;
  /** Libellés des actions du registre (mémoire du serveur par version du registre). */
  labelsOf: (view: RegistryView) => Map<string, string>;
  /** Préfixe des liens Jira ; null : clés en texte. */
  jiraBrowseUrl?: string | null;
  /** Système de fichiers des sondes de documents (tests) ; le vrai par défaut. */
  documentsFs?: OpenFs;
  /** Champs Notion de la fiche d'un sujet (SubjectService) ; sans eux, aucun champ. */
  notionFields?: (subject: Subject, actions: readonly Action[]) => Record<string, unknown>;
  /** Continuer est-il possible ? `checkContinuable` sur cette machine par défaut. */
  continuability?: (view: RegistryView, meta: IndexedRun['meta']) => ContinuableView;
}

/** Liens d'envoi de l'index (ADR-0031) vus par la vue ; sans eux (doubles de test), aucun envoi. */
export function sendIndexOf(index: Pick<RunIndex, 'get'> & Partial<Pick<RunIndex, 'rootOf' | 'targetsOf' | 'chainOf'>>): SendIndex {
  return {
    get: (id) => index.get(id),
    ...(index.targetsOf && { targetsOf: (id: string) => index.targetsOf!(id) }),
    ...(index.chainOf && { chainOf: (id: string) => index.chainOf!(id) }),
    ...(index.rootOf && { rootOf: (id: string) => index.rootOf!(id) }),
  };
}

/** Continuer est-il possible pour ce meta ? Même fonction que le CLI, registre et machine du serveur. */
export function continuabilityOf(view: RegistryView, meta: IndexedRun['meta']): ContinuableView {
  return checkContinuable(meta, { actions: view.registry.actions, host: hostname(), configDir: claudeConfigDir() });
}

/** Questions servies d'un run AgenticOS (meta.json, sinon CR) : source unique des routes de réponses et du détail. */
export function servedQuestions(index: Pick<RunIndex, 'report'>, entry: IndexedRun, meta: IndexedRun['meta']): QuestionsView | null {
  return questionsView(meta, index.report(entry.folder)?.body ?? null);
}

/** Questions servies sans celles qu'un envoi validé a traitées (saisie, `validateAnswers`, consigne de réponse). */
export function answerableOf(sendIndex: SendIndex, entry: IndexedRun, questions: QuestionsView | null): QuestionsView | null {
  if (questions === null) return null;
  const own = readQuestions(entry.meta.questions ?? null);
  if (own === null) return questions;
  const states = questionStates(own, originSends(entry, sendIndex).sends);
  return withoutTreated(questions, states);
}

/** Action du registre courant d'un run (undefined si retirée). */
const registryActionOf = (view: RegistryView, meta: IndexedRun['meta']) => view.registry.actions.find((candidate) => candidate.id === meta.actionId);

/** Date en millisecondes ; -Infinity si illisible. */
const timeMs = (value: string): number => {
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? Number.NEGATIVE_INFINITY : parsed;
};

/** Tri de la liste des sujets : actifs d'abord, puis création décroissante (date illisible en dernier), puis id. */
const subjectOrder = (a: { status: string; createdAt: string | null; id: string }, b: { status: string; createdAt: string | null; id: string }) => {
  if (a.status !== b.status) return a.status === 'actif' ? -1 : 1;
  const time = (value: string | null) => (value === null ? Number.NEGATIVE_INFINITY : Date.parse(value) || 0);
  return time(b.createdAt) - time(a.createdAt) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
};

const UNAVAILABLE: ReadingReply = { status: 503, body: { error: 'sujets indisponibles' } };

export interface Reading {
  /** Registre de la requête. */
  view(): RegistryView;
  /** Instantané des sujets de la requête ; null sans index des sujets. */
  subjects(): SubjectSnapshot | null;
  /** Runs de l'index, création décroissante : un seul tri par requête. */
  runs(): IndexedRun[];
  /** Résumé d'un run, calculé une fois par requête. */
  summaryOf(entry: IndexedRun): RunSummary;
  /** Runs triés par début décroissant : source unique de /api/runs, /api/inbox, de la file « À décider » et de la recherche. */
  candidates(): SearchCandidate[];
  /** Ce que la réconciliation de la recherche lit (id, statut, CR), sans résumé ni tri par début : pour /api/health. */
  reconcileCandidates(): ReconcileCandidate[];
  /** Drapeaux d'envoi de la boîte (D56), un seul calcul par requête. */
  flags(): Map<string, InboxFlags>;
  /** Runs rattachés à chaque sujet, ordre de l'index. */
  attachedRuns(): Map<string, AttachedRun[]>;
  /** Runs rattachés à un sujet, ordre de l'index ; sans calculer le résumé des runs des autres sujets. */
  attachedTo(subjectId: string): AttachedRun[];
  /** Frise d'un sujet (ADR-0032). */
  timelineOf(subject: Subject, journey: Journey, attached: readonly { summary: RunSummary }[]): Timeline;
  inbox(): Inbox;
  decideQueue(): DecideQueue;
  subjectList(): ReadingReply;
  subjectDetail(id: string): ReadingReply;
  quality(days: 1 | 7 | 30): QualityReport;
  /** Propositions d'un run sur le registre de la requête : empreinte et numéros accordables ; null sans run ni propositions. */
  proposalsOf(id: string): { fingerprint: string; grantable: number[] } | null;
}

export function createReading(deps: ReadingDeps): Reading {
  const { index } = deps;
  const sendIndex = sendIndexOf(index);
  const continuability = deps.continuability ?? continuabilityOf;

  let viewMemo: RegistryView | undefined;
  const view = (): RegistryView => (viewMemo ??= deps.registry());
  let subjectsMemo: { value: SubjectSnapshot | null } | undefined;
  const subjects = (): SubjectSnapshot | null => (subjectsMemo ??= { value: deps.subjects() }).value;

  let runsMemo: IndexedRun[] | undefined;
  const runs = (): IndexedRun[] => (runsMemo ??= index.list());

  const summaries = new Map<IndexedRun, RunSummary>();
  const summaryOf = (entry: IndexedRun): RunSummary => {
    let summary = summaries.get(entry);
    if (summary === undefined) summaries.set(entry, (summary = runSummary(entry)));
    return summary;
  };

  let candidatesMemo: SearchCandidate[] | undefined;
  const candidates = (): SearchCandidate[] => (candidatesMemo ??= runs()
    .map((entry): SearchCandidate => ({
      summary: summaryOf(entry),
      source: isFinal(entry.meta.status) ? { id: entry.folder, file: runPath(entry.folder, 'report.md') } : null,
    }))
    .sort((a, b) => byStartDesc(a.summary, b.summary)));

  const reconcileCandidates = (): ReconcileCandidate[] => runs().map((entry) => ({
    summary: { id: entry.folder, status: entry.meta.status },
    source: isFinal(entry.meta.status) ? { id: entry.folder, file: runPath(entry.folder, 'report.md') } : null,
  }));

  let flagsMemo: Map<string, InboxFlags> | undefined;
  const flags = (): Map<string, InboxFlags> => (flagsMemo ??= inboxFlagsOf(runs(), sendIndex));

  let attachedMemo: Map<string, AttachedRun[]> | undefined;
  const attachedRuns = (): Map<string, AttachedRun[]> => {
    if (attachedMemo !== undefined) return attachedMemo;
    const snapshot = subjects();
    const byId = new Map<string, AttachedRun[]>();
    if (snapshot === null) return (attachedMemo = byId);
    for (const entry of runs()) {
      const attachment = attachmentOf(entry.meta, snapshot);
      if (!attachment || attachment.kind === 'ambigu') continue;
      const mode = attachment.kind === 'explicite' ? 'explicite' : 'deduit';
      const list = byId.get(attachment.id);
      const item = { summary: summaryOf(entry), mode } as const;
      if (list) list.push(item);
      else byId.set(attachment.id, [item]);
    }
    return (attachedMemo = byId);
  };

  const attachedTo = (subjectId: string): AttachedRun[] => {
    const snapshot = subjects();
    if (snapshot === null) return [];
    if (attachedMemo !== undefined) return attachedMemo.get(subjectId) ?? [];
    const list: AttachedRun[] = [];
    for (const entry of runs()) {
      const attachment = attachmentOf(entry.meta, snapshot);
      if (!attachment || attachment.kind === 'ambigu' || attachment.id !== subjectId) continue;
      list.push({ summary: summaryOf(entry), mode: attachment.kind === 'explicite' ? 'explicite' : 'deduit' });
    }
    return list;
  };

  /**
   * Envois (ADR-0031) dont la racine est un run rattaché au sujet : cibles liées à leur origine par l'index, empreinte
   * encore collée (`originSends` écarte les autres). Une chaîne vide (aucun run lisible) ne donne que sa racine.
   */
  const sendsOfSubject = (attached: readonly { summary: RunSummary }[]): TimelineSend[] => {
    const perOrigin = new Map<string, ReturnType<typeof originSends>['sends']>();
    const result: TimelineSend[] = [];
    for (const { summary } of attached) {
      if (summary.parentRunId) continue;
      const root = index.get(summary.id);
      const originId = root ? sendOriginOf(root.meta) : null;
      const origin = originId === null ? undefined : index.get(originId);
      if (!root || !origin) continue;
      let sends = perOrigin.get(origin.folder);
      if (sends === undefined) {
        sends = originSends(origin, sendIndex).sends;
        perOrigin.set(origin.folder, sends);
      }
      const send = sends.find((candidate) => candidate.rootId === root.folder);
      if (!send) continue;
      let latest = send.chain[0];
      for (const run of send.chain) if (latest === undefined || timeMs(run.createdAt) >= timeMs(latest.createdAt)) latest = run;
      result.push({
        rootId: send.rootId, originRunId: origin.folder, actionId: root.meta.actionId, createdAt: send.createdAt,
        latestRunId: latest?.id ?? send.rootId, latestCreatedAt: latest?.createdAt ?? send.createdAt, latestEndedAt: latest?.finishedAt ?? null,
        state: sendStateOf(send),
      });
    }
    return result;
  };

  /**
   * Frise d'un sujet (ADR-0032) : un seul calcul, `subjectTimeline`, pour la page du sujet et les tuiles de l'accueil.
   * Runs rattachés triés du plus récent au plus ancien par `createdAt` (le premier l'emporte à date égale) ; marques
   * relues d'etapes.json ; un fichier illisible n'est jamais une erreur de la route : aucune marque, un avertissement.
   */
  const timelineOf = (subject: Subject, journey: Journey, attached: readonly { summary: RunSummary }[]): Timeline => {
    const snapshot = subjects()!;
    const ordered = [...attached].sort((a, b) => {
      const left = timeMs(a.summary.createdAt);
      const right = timeMs(b.summary.createdAt);
      return left < right ? 1 : left > right ? -1 : 0;
    });
    const timelineRuns: TimelineRun[] = ordered.map(({ summary }) => ({
      id: summary.id, actionId: summary.actionId, status: summary.status, createdAt: summary.createdAt, endedAt: summary.endedAt,
      queued: summary.queued ?? false, refused: summary.status === 'A_VALIDER' && summary.decision?.outcome === 'refused',
      questionsCount: summary.questionsCount ?? 0,
    }));
    const marks = snapshot.marksOf(subject.id);
    return subjectTimeline({
      journey, actions: view().registry.actions,
      subject: { title: subject.title, jira: subject.jira, status: subject.status },
      runs: timelineRuns, sends: sendsOfSubject(ordered),
      marks: marks.ok ? marks.marks : {},
      marksWarnings: marks.ok ? marks.warnings : [`etapes.json ignoré : ${marks.error}`],
    });
  };

  /**
   * Documents d'un sujet (ADR-0033) : liens de `sujet.yaml` et fichiers produits par les runs rattachés (`attached`, ordre
   * de l'index), rangés par étape de la frise. Lecture seule : la sonde revalide chaque chemin de `meta.outputs` contre
   * le `cwd` de l'action du registre (`resolveRunOutput`) et ne lève jamais.
   */
  const documentsOf = (subject: Subject, timeline: Timeline | null, attached: readonly { summary: RunSummary }[], subjectsRoot: string): SubjectDocuments => {
    try {
      const registry = view();
      const actions = registry.registry.actions;
      const steps: DocumentStep[] = (timeline?.steps ?? []).map((step) => {
        const actionId = step.action?.id ?? null;
        const declared = actionId === null ? undefined : actions.find((candidate) => candidate.id === actionId);
        return { id: step.id, label: step.label, actionId, declaresOutputs: (declared?.outputs.length ?? 0) > 0 };
      });
      const documentRuns: DocumentRun[] = attached.map(({ summary }) => {
        let outputs: unknown[] | null = null;
        try {
          const found: unknown = index.get(summary.id)?.meta.outputs;
          if (Array.isArray(found)) outputs = found.slice(0, MAX_RUN_OUTPUTS);
        } catch {
          outputs = null;
        }
        return { id: summary.id, actionId: summary.actionId, status: summary.status, createdAt: summary.createdAt, outputs };
      });
      const refused = (reason: DocumentAccess['reason']): DocumentProbeResult => ({ access: { preview: false, open: false, reveal: false, reason }, folder: null });
      // Un realpath par `cwd` distinct et par requête (mémo local) : 300 têtes sous le même `cwd` ne le résolvent qu'une fois.
      const realRootOf = realRootCache(deps.documentsFs);
      const probe = (head: { runId: string; n: number }): DocumentProbeResult => {
        const entry = index.get(head.runId);
        if (!entry) return refused('unknown');
        const resolved = resolveRunOutput(entry.meta, String(head.n), registryActionOf(registry, entry.meta), deps.documentsFs, realRootOf);
        if (!resolved.ok) return refused(resolved.reason);
        const preview = (PREVIEW_EXTENSIONS as readonly string[]).includes(path.extname(resolved.file).toLowerCase());
        // `.html` d'un run : visible et révélable, jamais ouvert dans l'application (une page piégée peut charger une ressource distante).
        return { access: { preview, open: !isOpenBlockedOutput(resolved.file), reveal: true, reason: null }, folder: resolved.folder };
      };
      // Pièces jointes (ADR-0044) : lecture de `pj/` (lstat par entrée), accès par nom revalidé sous `pj/`. Jamais d'exception.
      // Une seule lecture de pj/ pour toute la fiche : les noms listés servent de référence à chaque sonde.
      const listing = listAttachments(subject.id, subjectsRoot);
      const listed: ReadonlySet<string> = new Set(listing.files.map((file) => file.name));
      const pj = {
        files: listing.files, ignored: listing.ignored, invisible: listing.invisible, truncated: listing.truncated, folderExists: listing.folderExists,
        writable: subject.status === 'actif',
        probe: (name: string) => pjAccessOf(subject.id, name, subjectsRoot, deps.documentsFs, listed),
      };
      return subjectDocuments({ links: subject.documents, steps, runs: documentRuns, probe, pj });
    } catch {
      return NO_DOCUMENTS;
    }
  };

  /**
   * Pièces à trancher d'un sujet, sur tous les runs d'actions `fournit: pieces` (les plus récents d'abord, 20 au plus). Une
   * même pièce (même sujet, même URL) proposée par plusieurs runs ne compte qu'une fois : l'état du run le plus récent fait foi.
   */
  const pendingPiecesOf = (subjectId: string, snapshot: SubjectSnapshot) => {
    const out: Record<string, unknown>[] = [];
    const seen = new Set<string>();
    const pieceRuns = runs()
      .filter((entry) => isPiecesRun(entry.meta) && Array.isArray(entry.meta.pieces) && entry.meta.pieces.some((piece) => piece.subject === subjectId))
      .sort((a, b) => (Date.parse(b.meta.createdAt) || 0) - (Date.parse(a.meta.createdAt) || 0));
    for (const entry of pieceRuns) {
      const pieces = piecesViewOf(entry.meta, loadPieceDecisions(entry.folder), (id) => snapshot.byId.get(id) ?? null);
      if (pieces === null) continue;
      for (const item of pieces.items) {
        if (item.subject.id !== subjectId || seen.has(item.id)) continue;
        seen.add(item.id);
        if (item.state !== 'a-trancher') continue;
        const { subject: _subject, state: _state, ...piece } = item;
        out.push({ ...piece, runId: entry.folder, runCreatedAt: entry.meta.createdAt, fingerprint: pieces.fingerprint });
        if (out.length >= MAX_PENDING_PIECES) return out;
      }
    }
    return out;
  };

  const inbox = (): Inbox => buildInbox(candidates().map(({ summary }) => summary), flags());

  /**
   * File « À décider » (ADR-0038, D187) : les mêmes candidats et drapeaux que /api/inbox, classés par geste (question,
   * proposition, révision, recette, brouillon), plus ancien d'abord. Calculée à chaque lecture, rien n'est écrit : ni marque, ni
   * fichier d'un sujet. /api/inbox ne change pas (D192). Une fois par requête : /api/quality s'en sert aussi.
   */
  let decideMemo: DecideQueue | undefined;
  const decideQueue = (): DecideQueue => {
    if (decideMemo !== undefined) return decideMemo;
    const registry = view();
    const allFlags = flags();
    const snapshot = subjects();
    const journeys = registry.registry.journeys ?? [];
    const items: DecideItem[] = [];
    for (const { summary } of candidates()) {
      const entry = index.get(summary.id);
      const flag = allFlags.get(summary.id);
      // Rattachement au sujet : calculé une fois, et seulement pour un run qui entre dans la file (ou une recette candidate).
      let attachedCache: ReturnType<typeof attachmentOf> | undefined;
      const attachedOf = () => {
        if (attachedCache === undefined) attachedCache = entry && snapshot ? attachmentOf(entry.meta, snapshot) : null;
        const found = attachedCache;
        return found && found.kind !== 'ambigu' && !('missing' in found && found.missing) ? found : null;
      };
      let recettePending = false;
      if (entry && (summary.status === 'OK' || summary.status === 'PARTIEL')) {
        const input = {
          status: summary.status, recette: isRecetteRun(entry, index), childrenCount: summary.childrenCount ?? 0,
          mark: recetteMarkOf(entry.marks.recette), createdAt: summary.createdAt, stepMarkedAt: [] as string[],
        };
        // Sans marque d'étape d'abord : seule une recette encore candidate paie la lecture des étapes du sujet.
        recettePending = isRecettePending(input);
        const attached = recettePending ? attachedOf() : null;
        if (attached && snapshot) {
          const journey = journeys.find((candidate) => candidate.id === snapshot.byId.get(attached.id)?.journeyId);
          const marks = snapshot.marksOf(attached.id);
          if (journey && marks.ok) {
            for (const step of journey.steps) {
              if (step.action === summary.actionId && marks.marks[step.id]) input.stepMarkedAt.push(marks.marks[step.id]!.at);
            }
            recettePending = isRecettePending(input);
          }
        }
      }
      // Brouillon (#46) : rôle, OK ou PARTIEL, sans suite ni marque ; sans lecture des étapes d'un sujet.
      const brouillonPending = entry !== undefined && (summary.status === 'OK' || summary.status === 'PARTIEL') && isBrouillonPending({
        status: summary.status, brouillon: isBrouillonRun(entry, index), childrenCount: summary.childrenCount ?? 0,
        mark: brouillonMarkOf(entry.marks.brouillon),
      });
      // Pièces à trancher (ADR-0053) : seulement un run `fournit: pieces` au meta.json lisible ; relu à chaque lecture.
      const piecesView = entry && isPiecesRun(entry.meta) ? piecesViewOf(entry.meta, loadPieceDecisions(entry.folder), (id) => snapshot?.byId.get(id) ?? null) : null;
      const kind = decideKindOf(summary, flag, recettePending, brouillonPending, piecesView !== null && piecesView.pending.pieces > 0);
      if (kind === null) continue;
      const attached = attachedOf();
      const item: DecideItem = {
        kind, run: summary, decideOn: summary.id, waitingSince: summary.endedAt ?? summary.createdAt,
        echeance: entry ? echeanceOf(registryActionOf(registry, entry.meta), entry.meta.params) : null,
        subject: attached && attached.title !== null ? { id: attached.id, title: attached.title, inferred: attached.kind === 'deduit' } : null,
      };
      if (kind === 'question') {
        const open = entry ? answerableOf(sendIndex, entry, servedQuestions(index, entry, entry.meta))?.items.filter((question) => question.issue === null) ?? [] : [];
        item.questions = {
          total: open.length > 0 ? open.length : flag?.openQuestions ?? summary.questionsCount ?? 0,
          blocking: open.filter((question) => question.blocking).length,
        };
      } else if (kind === 'proposition') {
        const proposals = entry ? proposalsView(entry.meta, registryActionOf(registry, entry.meta)) : null;
        const grantable = proposals?.items.filter((proposal) => proposal.grantable) ?? [];
        const verdict = entry && proposals
          ? checkAuthorizable(entry.meta, continuability(registry, entry.meta), proposals, entry.decision ?? null, index.childrenOf?.(entry.folder) ?? [])
          : null;
        item.proposals = {
          total: proposals?.items.length ?? summary.proposalsCount ?? 0, grantable: grantable.length,
          authorizable: verdict?.ok === true, tools: grantable.map((proposal) => proposal.tool),
        };
      } else if (kind === 'pieces' && piecesView !== null) {
        item.pieces = { total: piecesView.pending.pieces, subjects: piecesView.pending.subjects };
      } else if (kind === 'revision') {
        const root = entry ? targetRootOf(entry, sendIndex) : null;
        if (root) item.decideOn = root.folder;
        item.validatable = root !== null && checkValidatable(root, sendIndex) === true;
      }
      items.push(item);
    }
    return (decideMemo = buildDecideQueue(items, localDay(new Date(deps.now()))));
  };

  const subjectList = (): ReadingReply => {
    const snapshot = subjects();
    if (!snapshot) return UNAVAILABLE;
    const registry = view();
    const actionLabels = deps.labelsOf(registry);
    const journeys = registry.registry.journeys ?? [];
    const byId = attachedRuns();
    // Drapeaux d'envoi de la boîte : un seul calcul par requête, pas un par sujet (M6).
    const allFlags = flags();
    const items = snapshot.listing.subjects.map((subject) => {
      const journey = journeys.find((candidate) => candidate.id === subject.journeyId) ?? null;
      // Dernier run rattaché (explicite ou déduit), le plus récent par début.
      const sorted = [...(byId.get(subject.id) ?? [])].sort((a, b) => byStartDesc(a.summary, b.summary));
      const latest = sorted[0]?.summary;
      const timeline = journey ? timelineOf(subject, journey, sorted) : null;
      // « À reprendre » (ADR-0033) : tous les runs rattachés, sans le plafond de 200 ; libellés d'action du registre.
      const resumeRuns: ResumeRun[] = sorted.map(({ summary }) => ({
        id: summary.id, actionId: summary.actionId, actionLabel: actionLabels.get(summary.actionId) ?? summary.actionId, status: summary.status,
        createdAt: summary.createdAt, childrenCount: summary.childrenCount ?? 0, questionsCount: summary.questionsCount ?? 0,
        proposalsCount: summary.proposalsCount ?? 0, decided: summary.decision != null,
      }));
      // `stepId`, `stepLabel` : l'étape qui reçoit l'action du dernier run (la première qui la porte), null sinon.
      const receiving = latest ? timeline?.steps.find((step) => step.action?.id === latest.actionId) : undefined;
      const lastRun = latest ? {
        id: latest.id, actionId: latest.actionId, status: latest.status, createdAt: latest.createdAt, startedAt: latest.startedAt,
        stepId: receiving?.id ?? null, stepLabel: receiving?.label ?? null,
      } : null;
      // `stepId` null : valeurs que le manifeste de l'action tire du sujet seul (`from_subject`, #119). L'étape du parcours
      // passe avant, paramètre par paramètre ; `declared` nomme ceux que seul le manifeste a fournis.
      const prefill: Record<string, { stepId: string | null; params: Record<string, string>; declared?: string[] }> = {};
      if (journey) {
        for (const step of journey.steps) {
          if (!step.action || Object.hasOwn(prefill, step.action)) continue;
          const found = prefillFor(journey, step.action, { title: subject.title, jira: subject.jira });
          if (found) prefill[step.action] = { stepId: found.stepId, params: { ...found.params } };
        }
      }
      for (const action of registry.registry.actions) {
        if (!action.params.some((param) => param.fromSubject !== undefined)) continue;
        const own = prefill[action.id];
        const extra = Object.entries(declaredParams(action.params, subject)).filter(([name]) => !own || !Object.hasOwn(own.params, name));
        if (extra.length === 0) continue;
        prefill[action.id] = {
          stepId: own?.stepId ?? null,
          params: { ...own?.params, ...Object.fromEntries(extra) },
          declared: extra.map(([name]) => name),
        };
      }
      return {
        id: subject.id, title: subject.title, status: subject.status, journeyId: subject.journeyId,
        journey: journey ? { id: journey.id, label: journey.label } : null,
        notion: subject.notion, jira: subject.jira, createdAt: subject.createdAt,
        runs: byId.get(subject.id)?.length ?? 0, lastRun, prefill,
        // Étape suivante (calculée par la frise, ADR-0032) et CR non lus : l'accueil en tire « Ensuite » et « N CR à relire ».
        next: timeline?.next ?? null,
        currentStep: currentStepOf(timeline),
        toResume: subjectResume({ status: subject.status, runs: resumeRuns, flags: allFlags, timeline }),
        unread: buildInbox(sorted.map((run) => run.summary), allFlags).total,
        // Pastille « Suivi · écart » de la liste (#131, ADR-0057) : `suivi.json` relu et revalidé, null sans suivi.
        followup: followupBadge(readFollowup(subject.id, snapshot.dir)),
        warnings: [...subject.warnings, ...(journey ? [] : [`parcours inconnu du registre : ${subject.journeyId}`])],
      };
    }).sort(subjectOrder);
    const issues = [
      ...snapshot.listing.issues.map((message) => ({ id: 'sujets', message })),
      ...[...snapshot.jiraIndex].filter(([, ids]) => ids.length > 1).map(([key, ids]) => ({
        id: `jira:${key}`, message: `clé ${key} portée par ${ids.length} sujets (${ids.join(', ')}) : aucun run rattaché par déduction`,
      })),
    ];
    return { status: 200, body: { items, invalid: snapshot.listing.invalid, issues, jiraBrowseUrl: deps.jiraBrowseUrl ?? null } };
  };

  const subjectDetail = (id: string): ReadingReply => {
    const snapshot = subjects();
    if (!snapshot) return UNAVAILABLE;
    if (!SUBJECT_ID_PATTERN.test(id)) return { status: 404, body: { error: 'sujet introuvable' } };
    const invalid = snapshot.invalidById.get(id);
    if (invalid !== undefined) return { status: 422, body: { error: `sujet illisible : ${invalid}` } };
    const subject = snapshot.byId.get(id);
    if (!subject) return { status: 404, body: { error: 'sujet introuvable' } };
    const registry = view();
    const journey = (registry.registry.journeys ?? []).find((candidate) => candidate.id === subject.journeyId) ?? null;
    // Ordre de l'index conservé pour les documents (départage des dates égales), copie triée pour la page.
    const inIndexOrder = attachedTo(id);
    const attached = [...inIndexOrder].sort((a, b) => byStartDesc(a.summary, b.summary));
    const timeline = journey ? timelineOf(subject, journey, attached) : null;
    return {
      status: 200,
      body: {
        subject: {
          id: subject.id, title: subject.title, status: subject.status, journeyId: subject.journeyId, notion: subject.notion,
          jira: subject.jira, documents: subject.documents, createdAt: subject.createdAt, warnings: subject.warnings,
        },
        journey: journey ? { id: journey.id, label: journey.label, provider: journey.provider } : null,
        journeyMissing: journey === null,
        ...deps.notionFields?.(subject, registry.registry.actions),
        timeline,
        // Collecte du contexte (ADR-0053) : pièces proposées à trancher et action du rôle `pieces` (bouton « Collecter le contexte »).
        pendingPieces: pendingPiecesOf(id, snapshot),
        collect: ((action) => (action === undefined ? null : { actionId: action.id }))(registry.registry.actions.find((action) => action.runner === 'claude' && action.provides === 'pieces')),
        // Suivi post-livraison (ADR-0057) : résumé de l'encart, relu et revalidé à chaque requête ; null sans suivi.json.
        followup: followupSummary(readFollowup(id, snapshot.dir)),
        documents: documentsOf(subject, timeline, inIndexOrder, snapshot.dir),
        runs: attached.slice(0, MAX_SUBJECT_RUNS).map((run) => ({ ...run.summary, attachment: run.mode })),
        runsTotal: attached.length,
        jiraBrowseUrl: deps.jiraBrowseUrl ?? null,
      },
    };
  };

  /**
   * Qualité par action (#42, ADR-0039) : l'index en mémoire (runs AgenticOS) et les marques chargées, plus, si une ligne
   * d'action en a besoin, la file « À décider » de la requête. Une marque `qualite` relue est revalidée par `parseQualityMark`.
   */
  const quality = (days: 1 | 7 | 30): QualityReport => {
    const labels = deps.labelsOf(view());
    const now = deps.now();
    const qualityRuns: QualityRun[] = [];
    for (const entry of runs()) {
      if (!isFinal(entry.meta.status)) continue;
      const mark = parseQualityMark(entry.marks.qualite, now);
      let decidedEndAt = entry.meta.endedAt;
      if (mark !== null && sendOriginOf(entry.meta) !== null && index.chainOf) {
        // Révision : le temps se mesure depuis la fin du dernier run de la chaîne qui précède le geste.
        const before = Date.parse(mark.at);
        let latest: number | null = null;
        for (const run of index.chainOf(entry.folder)) {
          const ended = run.meta.endedAt === null ? Number.NaN : Date.parse(run.meta.endedAt);
          if (!Number.isNaN(ended) && ended <= before && (latest === null || ended > latest)) latest = ended;
        }
        if (latest !== null) decidedEndAt = new Date(latest).toISOString();
      }
      qualityRuns.push({
        id: entry.folder, actionId: entry.meta.actionId, providerId: entry.meta.provider ?? null, status: entry.meta.status,
        endedAt: entry.meta.endedAt, durationMs: entry.meta.durationMs, costUsd: entry.meta.costUsd, quality: mark, decidedEndAt,
      });
    }
    // File « À décider » calculée une seule fois, et seulement si une ligne d'action en a besoin.
    let waiting: Set<string> | null = null;
    const pendingOf = (runId: string): boolean => {
      waiting ??= new Set(decideQueue().items.map((item: DecideItem) => item.run.id));
      return waiting.has(runId);
    };
    return buildQualityReport({ runs: qualityRuns, now, days, labelOf: (actionId) => labels.get(actionId) ?? null, pendingOf });
  };

  const proposalsOf = (id: string): { fingerprint: string; grantable: number[] } | null => {
    const entry = index.get(id);
    const proposals = entry ? proposalsView(entry.meta, registryActionOf(view(), entry.meta)) : null;
    return proposals ? { fingerprint: proposals.fingerprint, grantable: proposals.items.filter((item) => item.grantable).map((item) => item.n) } : null;
  };

  return {
    view, subjects, runs, summaryOf, candidates, reconcileCandidates, flags, attachedRuns, attachedTo, timelineOf,
    inbox, decideQueue, subjectList, subjectDetail, quality, proposalsOf,
  };
}
