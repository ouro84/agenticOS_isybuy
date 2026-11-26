// Sujet local et cycle Notion côté serveur (#38, ADR-0037) : création par `agenticos sujet new` (id pris : -2 à -9),
// état du panneau Notion d'un sujet, rattachement par `agenticos sujet lier`. Le serveur n'écrit rien dans `sujets/` : tout
// passe par le CLI lancé par le launcher, sous le plafond de lancements en vol partagé (LaunchGate). Le compte rendu d'un
// run est une donnée non fiable (ADR-0015) : une URL qu'on y lit n'est qu'une candidate, revalidée ici puis par le CLI.

import { httpUrlProblem, SUBJECT_ID_PATTERN } from '../registry/schema.ts';
import type { Action, ClaudeAction, Registry } from '../registry/schema.ts';
import { notionPageId } from '../runs/todo.ts';
import { idCandidates } from '../subjects/new-id.ts';
import { notionUrlProblem } from '../subjects/link-notion.ts';
import { notionItemOf, notionLinkState } from '../subjects/notion-link.ts';
import type { NotionLinkState, ProposalRunView } from '../subjects/notion-link.ts';
import { JIRA_KEY_PATTERN, MAX_DOCUMENTS, MAX_JIRA_KEYS, MAX_SUBJECT_TITLE, readSubject } from '../subjects/store.ts';
import type { Subject } from '../subjects/store.ts';
import type { IndexedRun, RunIndex } from './index.ts';
import type { LaunchGate } from './launch-gate.ts';
import type { Launcher } from './launcher.ts';
import { createdPagesOfRun } from './notion-created.ts';
import type { SubjectIndex } from './subjects.ts';

/** Rôle de l'action qui prépare la proposition de création d'un sujet dans Notion (ADR-0037) : trouvée par ce rôle, jamais par son id. */
export const PROPOSAL_ROLE = 'proposition-notion';

export interface ServiceReply {
  status: 200 | 201 | 400 | 404 | 409 | 422 | 429 | 500 | 503;
  body: Record<string, unknown>;
}

export interface NotionItemView {
  title: string;
  status: string | null;
  horizon: string | null;
}

export interface SubjectServiceOptions {
  /** Registre courant : parcours et action du rôle. */
  registry: () => { registry: Pick<Registry, 'actions' | 'journeys'> };
  index: Pick<RunIndex, 'list'> & Partial<Pick<RunIndex, 'get' | 'ingest' | 'report'>>;
  launch: Launcher;
  gate: LaunchGate;
  /** Registre transmis au CLI : celui du serveur, jamais choisi par une requête. */
  registryFile: string;
  /** Items du cache de la to-do (titre, statut, horizon) ; null sans to-do. Jamais de lecture Notion. */
  todoItems?: () => { url: string; title: string; status: string | null; horizon: string | null }[] | null;
  /** Pages créées par un run, lues dans son transcript (S1) ; le transcript du run par défaut. */
  createdPages?: (runId: string) => string[] | null;
  now?: () => number;
}

// --- Calcul de l'état Notion, partagé avec la to-do (D162) ---------------------------------------------------------

/** Action qui porte le rôle `proposition-notion` ; null sans elle. */
export function proposalActionOf(actions: readonly Action[]): ClaudeAction | null {
  const found = actions.find((action) => action.runner === 'claude' && action.provides === PROPOSAL_ROLE);
  return found === undefined ? null : (found as ClaudeAction);
}

/**
 * Runs de l'action du rôle rattachés à un sujet : racines portant `subjectId` (explicite) et toutes leurs suites (même
 * action), à tous les niveaux d'une chaîne « Continuer » : la racine se déduit des `parentRunId`, à défaut de `rootRunId`.
 * Une seule passe sur l'index.
 */
export function groupProposalRuns(entries: readonly IndexedRun[], actionId: string): Map<string, ProposalRunView[]> {
  const ofAction = entries.filter((entry) => entry.meta.actionId === actionId);
  const byFolder = new Map(ofAction.map((entry) => [entry.folder, entry]));
  const rootSubject = new Map<string, string>();
  const groups = new Map<string, ProposalRunView[]>();
  const rootOf = (entry: IndexedRun): string | null => {
    let current = entry;
    for (let hops = 0; hops < 100; hops++) {
      const parent = current.meta.parentRunId;
      if (!parent) return current.folder;
      const next = byFolder.get(parent);
      if (next === undefined) {
        const declared = entry.meta.rootRunId;
        return typeof declared === 'string' && rootSubject.has(declared) ? declared : null;
      }
      current = next;
    }
    return null;
  };
  const add = (subjectId: string, entry: IndexedRun, rootRunId: string | null) => {
    const view: ProposalRunView = {
      id: entry.folder,
      parentRunId: entry.meta.parentRunId ?? null,
      rootRunId,
      status: entry.meta.status,
      createdAt: entry.meta.createdAt,
      refusedAt: entry.decision?.outcome === 'refused' ? entry.decision.at : null,
      authorized: entry.meta.authorization != null,
    };
    const list = groups.get(subjectId);
    if (list) list.push(view);
    else groups.set(subjectId, [view]);
  };
  for (const entry of ofAction) {
    const subjectId = entry.meta.subjectId;
    if (entry.meta.parentRunId || typeof subjectId !== 'string' || subjectId === '') continue;
    rootSubject.set(entry.folder, subjectId);
    add(subjectId, entry, null);
  }
  for (const entry of ofAction) {
    if (!entry.meta.parentRunId) continue;
    const root = rootOf(entry);
    const subjectId = root === null ? undefined : rootSubject.get(root);
    if (subjectId !== undefined && root !== null) add(subjectId, entry, root);
  }
  return groups;
}

interface StateDeps {
  index: Pick<RunIndex, 'list'> & Partial<Pick<RunIndex, 'report'>>;
  /** Pages créées par un run (transcript, S1) ; le transcript du run par défaut. */
  createdPages?: (runId: string) => string[] | null;
  /** Items du cache de la to-do : une page qui y figure n'est pas une page tout juste créée (S1). */
  todoItems?: () => { url: string }[] | null;
}

/** Sujet dont `notion` est illisible (avertissement « notion ignorée ») : proposer risquerait un doublon. */
const NOTION_IGNORED = /^notion ignorée/;

function stateOf(subject: Subject, action: ClaudeAction | null, runs: ProposalRunView[], deps: StateDeps): NotionLinkState {
  const unreadable = subject.warnings.find((warning) => NOTION_IGNORED.test(warning));
  if (unreadable !== undefined && subject.notion === null) {
    return { kind: 'indisponible', reason: `la valeur notion de sujet.yaml est illisible (${unreadable}) : corrigez-la avant de proposer` };
  }
  let known: Set<string> | null = null;
  const knownPages = (): Set<string> => {
    if (known === null) {
      known = new Set();
      for (const item of deps.todoItems?.() ?? []) {
        const page = notionPageId(item.url);
        if (page !== null) known.add(page);
      }
    }
    return known;
  };
  return notionLinkState({
    status: subject.status, notion: subject.notion, hasAction: action !== null, runs,
    reportOf: (runId) => deps.index.report?.(runId)?.body ?? null,
    createdPagesOf: deps.createdPages ?? createdPagesOfRun,
    isKnownPage: (page) => knownPages().has(page),
  });
}

/** État du panneau Notion d'un sujet. Jamais d'exception : un échec de lecture donne `indisponible`. */
export function notionLinkOf(subject: Subject, actions: readonly Action[], deps: StateDeps): NotionLinkState {
  try {
    const action = proposalActionOf(actions);
    const runs = action === null ? [] : groupProposalRuns(deps.index.list(), action.id).get(subject.id) ?? [];
    return stateOf(subject, action, runs, deps);
  } catch {
    return { kind: 'indisponible' };
  }
}

/**
 * D162 : pages Notion (identifiant de page) dont la création est faite mais pas encore rattachée, avec le sujet qui les
 * attend : état `a-rattacher`, ou `proposable` avec la candidate d'une suite en échec (D163). Seules comptent les
 * candidates uniques ; la to-do les traite comme suivies par ce sujet.
 */
export function pendingNotionPages(actions: readonly Action[], deps: StateDeps & { subjects: Pick<SubjectIndex, 'current'> }): Map<string, string> {
  const pending = new Map<string, string>();
  try {
    const action = proposalActionOf(actions);
    if (action === null) return pending;
    const groups = groupProposalRuns(deps.index.list(), action.id);
    if (groups.size === 0) return pending;
    for (const subject of deps.subjects.current().listing.subjects) {
      const runs = groups.get(subject.id);
      if (runs === undefined || subject.notion !== null || subject.status === 'clos') continue;
      const state = stateOf(subject, action, runs, deps);
      const candidate = state.kind === 'a-rattacher' ? state.candidate : state.kind === 'proposable' ? state.candidate ?? null : null;
      if (candidate === null) continue;
      const page = notionPageId(candidate.url);
      if (page !== null && !pending.has(page)) pending.set(page, subject.id);
    }
  } catch {
    // La to-do ne tombe jamais à cause de cette recherche.
  }
  return pending;
}

// --- Corps de POST /api/subjects -----------------------------------------------------------------------------------

const CREATE_FIELDS = new Set(['title', 'journeyId', 'jira', 'documents']);
const DOCUMENT_FIELDS = new Set(['title', 'url']);
const CONTROL = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;

export interface CreatePayload {
  title: string;
  journeyId: string;
  jira: string[];
  documents: { title: string | null; url: string }[];
}

const isPlain = (value: unknown): value is Record<string, unknown> => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
};
const shown = (text: string) => (text.length > 40 ? `${text.slice(0, 40)}…` : text);

/**
 * Forme stricte du corps : `{ title, journeyId, jira?, documents? }`, champ inconnu refusé. Les règles sont celles du CLI,
 * qui revalide tout et fait foi ; ce contrôle évite un lancement pour une saisie évidemment fautive. Une URL de document
 * sans `|` : le CLI coupe `titre|url` au dernier `|`.
 */
export function parseCreateBody(body: unknown): { ok: true; payload: CreatePayload } | { ok: false; error: string } {
  if (!isPlain(body)) return { ok: false, error: 'le corps doit être un objet JSON { title, journeyId, jira?, documents? }' };
  const extra = Object.keys(body).filter((key) => !CREATE_FIELDS.has(key));
  if (extra.length > 0) return { ok: false, error: `champ inconnu : ${shown(extra[0]!)}` };
  const { title, journeyId, jira, documents } = body;
  if (typeof title !== 'string') return { ok: false, error: 'title : texte attendu' };
  const trimmed = title.trim();
  if (trimmed === '') return { ok: false, error: 'title : titre requis' };
  if (!trimmed.isWellFormed() || CONTROL.test(trimmed)) return { ok: false, error: 'title : une seule ligne, sans caractère de contrôle' };
  if (Array.from(trimmed).length > MAX_SUBJECT_TITLE) return { ok: false, error: `title : ${MAX_SUBJECT_TITLE} caractères au plus` };
  if (typeof journeyId !== 'string' || !SUBJECT_ID_PATTERN.test(journeyId)) return { ok: false, error: 'journeyId invalide' };

  const keys: string[] = [];
  if (jira !== undefined) {
    if (!Array.isArray(jira)) return { ok: false, error: 'jira : liste de clés attendue' };
    if (jira.length > MAX_JIRA_KEYS) return { ok: false, error: `jira : ${MAX_JIRA_KEYS} clés au plus` };
    for (const key of jira) {
      if (typeof key !== 'string' || !JIRA_KEY_PATTERN.test(key)) return { ok: false, error: `jira : clé refusée ${typeof key === 'string' ? JSON.stringify(shown(key)) : ''} (forme PROJET-123 attendue)`.trimEnd() };
      if (!keys.includes(key)) keys.push(key);
    }
  }

  const docs: { title: string | null; url: string }[] = [];
  if (documents !== undefined) {
    if (!Array.isArray(documents)) return { ok: false, error: 'documents : liste attendue' };
    if (documents.length > MAX_DOCUMENTS) return { ok: false, error: `documents : ${MAX_DOCUMENTS} au plus` };
    for (const [n, doc] of documents.entries()) {
      const label = `documents ${n + 1}`;
      if (!isPlain(doc)) return { ok: false, error: `${label} : objet { title?, url } attendu` };
      const unknown = Object.keys(doc).filter((key) => !DOCUMENT_FIELDS.has(key));
      if (unknown.length > 0) return { ok: false, error: `${label} : champ inconnu ${shown(unknown[0]!)}` };
      if (typeof doc.url !== 'string') return { ok: false, error: `${label} : url attendue` };
      const problem = httpUrlProblem(doc.url);
      if (problem !== null) return { ok: false, error: `${label} : ${problem}` };
      if (doc.url.includes('|')) return { ok: false, error: `${label} : url sans « | » attendue (écrire %7C)` };
      let docTitle: string | null = null;
      if (doc.title !== undefined && doc.title !== null) {
        if (typeof doc.title !== 'string') return { ok: false, error: `${label} : titre en texte attendu` };
        const t = doc.title.trim();
        if (!t.isWellFormed() || CONTROL.test(t)) return { ok: false, error: `${label} : titre sur une seule ligne attendu` };
        if (Array.from(t).length > MAX_SUBJECT_TITLE) return { ok: false, error: `${label} : titre de ${MAX_SUBJECT_TITLE} caractères au plus` };
        docTitle = t === '' ? null : t;
      }
      docs.push({ title: docTitle, url: doc.url });
    }
  }
  return { ok: true, payload: { title: trimmed, journeyId, jira: keys, documents: docs } };
}

/** Titre normalisé du verrou de création : deux clics sur « Créer » ne créent pas `-2`. */
const lockKey = (title: string) => title.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();

export class SubjectService {
  private readonly options: SubjectServiceOptions;
  private readonly creating = new Set<string>();
  private readonly proposing = new Set<string>();

  constructor(options: SubjectServiceOptions) {
    this.options = options;
  }

  /** État du panneau Notion et item lié (titre, statut, horizon lus dans le cache de la to-do), pour le détail d'un sujet. */
  notionFields(subject: Subject, actions: readonly Action[]): { notionLink: NotionLinkState; notionItem?: NotionItemView | null } {
    const notionLink = notionLinkOf(subject, actions, this.options);
    let notionItem: NotionItemView | null = null;
    if (subject.notion !== null) {
      try {
        const items = this.options.todoItems?.();
        if (items === null || items === undefined) return { notionLink };
        const found = notionItemOf(items, subject.notion);
        if (found !== null) notionItem = { title: found.title, status: found.status, horizon: found.horizon };
      } catch {
        notionItem = null;
      }
    }
    return { notionLink, notionItem };
  }

  /** Prend le verrou de proposition du sujet ; null s'il est déjà pris. Rendre la fonction rend le verrou. */
  lockProposal(subjectId: string): (() => void) | null {
    if (this.proposing.has(subjectId)) return null;
    this.proposing.add(subjectId);
    return () => {
      this.proposing.delete(subjectId);
    };
  }

  /** Création (ADR-0037) : `sujet new` avec l'id candidat suivant tant que le CLI répond « déjà existant », 9 essais au plus. */
  async create(payload: CreatePayload): Promise<ServiceReply> {
    const { journeys = [] } = this.options.registry().registry;
    if (journeys.length === 0) return { status: 409, body: { error: 'aucun parcours déclaré au registre : un sujet ne peut pas être créé' } };
    if (!journeys.some((journey) => journey.id === payload.journeyId)) {
      return { status: 422, body: { error: `parcours inconnu : ${JSON.stringify(shown(payload.journeyId))}` } };
    }
    const lock = lockKey(payload.title);
    if (this.creating.has(lock)) return { status: 409, body: { error: 'création déjà en cours pour ce titre', code: 'in-progress' } };
    this.creating.add(lock);
    try {
      let last = '';
      for (const id of idCandidates(payload.title, new Date((this.options.now ?? Date.now)()))) {
        const gated = await this.options.gate.launch(this.options.launch, {
          command: 'subject-new', title: payload.title, journeyId: payload.journeyId, notion: null, jiraKey: null,
          ...(payload.jira.length > 0 && { jiraKeys: payload.jira }),
          ...(payload.documents.length > 0 && { documents: payload.documents }),
          id, registryFile: this.options.registryFile,
        }, this.options.index);
        if (gated.busy) return { status: 429, body: { error: 'trop de lancements en cours, réessayer dans un instant' } };
        const result = gated.result;
        if (result.ok) return { status: 201, body: { id: result.id } };
        if (result.code !== 'taken') {
          return {
            status: result.status as ServiceReply['status'],
            body: { error: result.error, ...(result.code !== undefined && { code: result.code }), ...(result.reason !== undefined && { reason: result.reason }) },
          };
        }
        last = result.error;
      }
      return { status: 409, body: { error: last || 'les identifiants de ce titre sont tous pris', code: 'taken' } };
    } finally {
      this.creating.delete(lock);
    }
  }

  /**
   * Rattachement (D149, D163) : état `a-rattacher`, ou `proposable` avec une candidate (suite en échec). L'URL, candidate
   * ou saisie, est revalidée ici (hôte Notion, identifiant de page) puis par le CLI, qui reste le seul écrivain de la
   * ligne `notion` ; en D163 elle doit désigner la page de la candidate. Réponse : sujet.yaml relu hors cache.
   */
  async link(subject: Subject, url: unknown, actions: readonly Action[], dir: string): Promise<ServiceReply> {
    const state = notionLinkOf(subject, actions, this.options);
    const candidate = state.kind === 'proposable' ? state.candidate : state.kind === 'a-rattacher' ? state.candidate : null;
    if (state.kind !== 'a-rattacher' && !(state.kind === 'proposable' && candidate !== undefined && candidate !== null)) {
      return { status: 409, body: { error: 'aucune page Notion à rattacher pour ce sujet', code: 'wrong-state', kind: state.kind } };
    }
    if (typeof url !== 'string' || url === '') return { status: 400, body: { error: 'url attendue (texte)' } };
    const problem = notionUrlProblem(url);
    if (problem !== null) return { status: 422, body: { error: 'rattachement impossible', code: 'invalid-url', reason: problem } };
    if (state.kind === 'proposable' && notionPageId(url) !== notionPageId(candidate!.url)) {
      return { status: 422, body: { error: 'rattachement impossible', code: 'invalid-url', reason: 'seule la page citée par la suite en échec peut être rattachée' } };
    }
    const gated = await this.options.gate.launch(this.options.launch, { command: 'subject-link', subjectId: subject.id, notion: url }, this.options.index);
    if (gated.busy) return { status: 429, body: { error: 'trop de lancements en cours, réessayer dans un instant' } };
    const result = gated.result;
    if (!result.ok) {
      return {
        status: result.status as ServiceReply['status'],
        body: { error: result.error, ...(result.code !== undefined && { code: result.code }), ...(result.reason !== undefined && { reason: result.reason }) },
      };
    }
    const fresh = readSubject(subject.id, dir);
    if (fresh === null || !fresh.ok || fresh.subject.notion === null) {
      return { status: 503, body: { error: 'sujet.yaml illisible après le rattachement' } };
    }
    return { status: 200, body: { subjectId: subject.id, notion: fresh.subject.notion } };
  }
}
