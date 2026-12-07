// Client de l'API du serveur. Types recopiés du contrat : le front n'importe rien de src/, sauf les modèles purs de fréquence (src/schedule/models.ts, sans Node : #75).
import type { CreateSubjectPayload } from './createSubjectModel.ts';
import { decisionBody } from './refusalModel.ts';
import type { RefusalDraft } from './refusalModel.ts';
import type { PlanningView } from './planningApi.ts';
import type { FollowupBadge, FollowupCard, FollowupResponse, RunReleves } from './followupModel.ts';

export type RunStatus =
  | 'OK'
  | 'PARTIEL'
  | 'PANNE'
  | 'A_VALIDER'
  | 'A_REPONDRE'
  | 'INCONNU'
  | 'EN_COURS'
  | 'ECHEC'
  | 'TIMEOUT'
  | 'ARRETE';

export interface RunSummary {
  /** Résumé du CR en une phrase (ligne RESUME, ADR-0048), texte brut revalidé par le serveur ; null ou absent sans phrase. */
  resume?: string | null;
  /** Run parti sans clic (#45, ADR-0050) : suite d'un geste automatique, ou départ d'un déclencheur ; null sinon. Absent d'un ancien serveur. */
  automatic?: 'geste' | 'declencheur' | null;
  /** Source du déclencheur (jamais sa clé), pour l'infobulle ; null sans déclencheur. */
  automaticSource?: string | null;
  id: string;
  actionId: string;
  label: string;
  provider: string;
  runner: 'claude' | 'script' | 'cloud-trigger' | null;
  status: RunStatus;
  cause: string | null;
  createdAt: string;
  startedAt: string | null;
  endedAt: string | null;
  durationMs: number | null;
  costUsd: number | null;
  /** Modèle de la session principale (ADR-0042) ; null avant #81. Absent d'un ancien serveur. */
  model?: string | null;
  /** Coût propre par modèle, sous-agents compris (ADR-0042). Absent d'un ancien serveur. */
  costByModel?: Record<string, number> | null;
  sessionId: string | null;
  parentRunId: string | null;
  /** Racine de la chaîne de suites (ADR-0012) ; null pour un run sans parent. Absent d'un ancien serveur. */
  rootRunId?: string | null;
  /** Run relancé par Rejouer ; null sinon. */
  replayOf?: string | null;
  /** Nombre de suites de ce run. */
  childrenCount?: number;
  /** Propositions d'un CR A_VALIDER (ADR-0015) ; 0 sinon. Absent d'un ancien serveur. */
  proposalsCount?: number;
  /** Questions exploitables (sans `issue`) du CR, quel que soit le verdict (#29) ; 0 sans question. Absent d'un ancien serveur. */
  questionsCount?: number;
  /** « Décidé » : refus (classement sans réponse pour un A_REPONDRE) ou suite autorisée ; null sinon. Absent d'un ancien serveur. */
  decision?: RunDecision | null;
  readAt: string | null;
  hasTranscript: boolean;
  outputsCount: number;
  /** Run EN_COURS qui attend une place : pas encore démarré, aucune activité à montrer. */
  queued: boolean;
  /** Rang dans la file (1 = prochain à démarrer) ; null hors file. */
  queuePosition: number | null;
  /** Arrêt demandé (stop.request) sur un run non final ; toujours null pour un run final. */
  stopRequestedAt: string | null;
  /** Paramètre principal (ADR-0034 §1) ; null sans paramètre retenu. Absent d'un ancien serveur : lu comme null. */
  paramPreview?: RunParamPreview | null;
  /** Sujet rattaché (explicite ou déduit, ADR-0029) ; null sinon. Posé par GET /api/runs seulement, absent d'un ancien serveur. */
  subjectId?: string | null;
  /** Vrai si le rattachement est déduit d'une clé Jira. Posé avec `subjectId`. */
  subjectInferred?: boolean;
  /**
   * Run rapatrié du cloud (#7, ADR-0056) ; absent pour un run local. `startedAt` y est le départ dans le cloud et `durationMs`
   * va du départ au dépôt.
   */
  cloud?: RunCloudView | null;
}

/** Provenance d'un run rapatrié (ADR-0056). */
export interface RunCloudView {
  /** `depot` : la routine a déposé son compte rendu ; `passage` : elle a tourné sans rien déposer. */
  kind: 'depot' | 'passage';
  debut: string | null;
  depose: string | null;
  /** Paquet de la routine : construction et début de l'empreinte ; null pour un passage sans dépôt. */
  paquet: { construitLe: string; empreinte: string } | null;
  /** Run de rapatriement qui l'a relu. */
  rapatrieDe: string;
  rapatrieLe: string;
}

/** Un run de rapatriement (ADR-0056). */
export interface RetrievalRunRef {
  id: string;
  status: RunStatus;
  createdAt: string;
  endedAt: string | null;
}

/** État du rapatriement pour « Rapatrier » : dernier run, dernière vérification réussie et runs qu'elle a rapatriés. */
export interface RetrievalView {
  actionId: string;
  label: string;
  last: RetrievalRunRef | null;
  verifieLe: string | null;
  verifieRun: string | null;
  rapatries: number;
}

/** Bloc « Routine cloud » d'une action `cloud: true` (ADR-0056) : la routine lue au dernier rapatriement, jamais modifiée d'ici. */
export interface ActionCloudView {
  /** Fin du rapatriement qui a lu les routines ; null : jamais lues. */
  luLe: string | null;
  routine: { nom: string; horaire: string | null; active: boolean | null; prochain: string | null } | null;
  dernier: { id: string; status: RunStatus; debut: string } | null;
  paquet: { construitLe: string; commit: string | null } | null;
  retrieval: RetrievalView;
}

/**
 * État « décidé » d'un run A_VALIDER, forme unique : refus (marque réversible du parent) ou autorisation (fait porté
 * par la suite `runId`, dont `allowed` et `refused` sont les numéros de proposition et `tools` les outils accordés).
 */
export type RunDecision =
  | { outcome: 'refused'; at: string }
  | { outcome: 'authorized'; at: string; runId: string; allowed: number[]; refused: number[]; tools: string[] };

/**
 * Une proposition du CR. `target` et `preview` sont des données NON FIABLES venues de l'agent : texte brut, jamais
 * interprétées (ni Markdown, ni HTML, ni lien). `tool` est le nom MCP complet, à afficher en entier.
 */
export interface Proposal {
  /** Numéro (à partir de 1) : c'est lui, jamais le nom d'outil, qui part dans `authorizeRun`. */
  n: number;
  tool: string;
  target: string;
  preview: string;
  previewTruncated: boolean;
  /** Raison d'invalidité de la proposition elle-même ; null si elle est bien formée. */
  issue: string | null;
  /** Case à cocher possible : sans issue, et outil déclaré proposable par l'action ET par le run. */
  grantable: boolean;
  /** Pourquoi il n'y a pas de case (français) ; null si accordable. */
  blockedReason: string | null;
  /** L'agent a tenté cet outil pendant le run et les permissions l'ont refusé. */
  attempted: boolean;
}

export interface Proposals {
  items: Proposal[];
  /** Le bloc `propositions` du CR n'a pas pu être analysé : rien n'est autorisable. */
  error: string | null;
  /** Empreinte des items affichés : à renvoyer telle quelle dans `authorizeRun` (refus si le run a changé depuis). */
  fingerprint: string;
}

export type QuestionType = 'unique' | 'multiple' | 'libre';

export interface QuestionOption {
  id: string;
  label: string;
}

/** Une question du CR (#29). Tous les textes sont des données NON FIABLES venues de l'agent : texte brut, jamais interprétées. */
export interface Question {
  /** Rang à partir de 1, attribué par l'analyse. */
  n: number;
  id: string;
  text: string;
  type: QuestionType;
  /** Vide pour `libre`. */
  options: QuestionOption[];
  /** Ids d'options ; [] si aucune. */
  recommended: string[];
  reason: string | null;
  missingSource: string | null;
  /** Chemin brut, non résolu. */
  source: string | null;
  theme: string | null;
  blocking: boolean;
  origin: 'block' | 'markdown';
  /** Raison d'invalidité (français court), null si la question est exploitable. */
  issue: string | null;
}

export type AnswerState = 'answered' | 'reco' | 'hypothese' | 'plus-tard';

export interface Answer {
  state: AnswerState;
  choice?: string[];
  other?: string;
  text?: string;
  comment?: string;
}

/** Brouillon ou envoi des réponses (`reponses.json`). `answers` : clé = id de question. */
export interface AnswersFile {
  schemaVersion: 1;
  fingerprint: string;
  updatedAt: string;
  sentAt: string | null;
  childRunId: string | null;
  note: string;
  answers: Record<string, Answer>;
  /** Envois antérieurs dont la suite a échoué (le plus récent en dernier) ; absent s'il n'y en a aucun. */
  previousSends?: PreviousSend[];
}

/** Envoi antérieur : date et suite lancée (null si elle n'a pas été notée). */
export interface PreviousSend {
  sentAt: string;
  childRunId: string | null;
}

/** Réponse envoyée d'un run ancêtre : `from` = run ancêtre, `at` = date d'envoi. */
export type InheritedAnswer = Answer & { from: string; at: string };

/** Répondre possible (`ok`), ou refus avec un code stable et une raison en français. */
export type Answerable = { ok: true } | { ok: false; code: string; reason: string };

export interface QuestionsView {
  items: Question[];
  error: string | null;
  /** Empreinte des items servis : lie les réponses à ce qui était affiché. */
  fingerprint: string;
  /** `meta` : questions rangées par le worker ; `report` : run antérieur à #29, relues dans le CR. */
  origin: 'meta' | 'report';
  answerable: Answerable | null;
  /** Brouillon relu (empreinte à jour) ; null sans brouillon. */
  draft: AnswersFile | null;
  /** Réponses envoyées des ancêtres, par id de question. */
  inherited: Record<string, InheritedAnswer>;
}

/** Ce qu'une suite autorisée a accordé (écrit par le CLI dans son meta.json). */
export interface RunAuthorization {
  allowed: number[];
  refused: number[];
  tools: string[];
  at: string;
}

/** Appel réellement fait par une suite autorisée avec un outil accordé ; `target` : résumé court et masqué, texte brut. */
export interface GrantedCall {
  tool: string;
  target: string;
}

/** Autoriser possible (`ok`), ou refus avec un code stable et une raison en français. */
export type Authorizable = { ok: true } | { ok: false; code: string; reason: string };

/** Copie de `OutputState` de `src/server/view.ts` (#98). */
export type OutputState = 'ok' | 'absent' | 'outside' | 'extension' | 'action-absente' | 'unknown';

/** Fichier produit d'un run (copie de `OutputLink` de `src/server/view.ts`) : jamais de chemin, l'IHM adresse `outputs/:n`. */
export interface RunOutput {
  n: number;
  name: string;
  state: OutputState;
}

/** Run lié affiché dans le détail : parent, suite, relance, original d'une relance. */
export interface ChainRef {
  id: string;
  label: string;
  status: RunStatus;
  createdAt: string;
}

/** Continuer possible (`ok`), ou refus avec un code stable et une raison en français. */
export type Continuable = { ok: true } | { ok: false; code: string; reason: string };

// --- Envoi des questions à une autre action (#30, ADR-0031) --------------------------------------------------

/** État d'un envoi : en cours, fini à valider, validé, ou rouvert (classé, ou fini en échec technique). */
export type SendState = 'validated' | 'reopened' | 'running' | 'to-validate';

/** État d'une question de l'origine : traitée par une révision validée, envoyée (verrou), non traitée, ou ouverte. */
export interface QuestionState {
  state: 'treated' | 'sent' | 'untreated' | 'open';
  /** Racine de la cible concernée ; absent pour `open`. */
  targetRunId?: string;
  /** Résumé du livrable de la cible : texte brut non fiable (`treated`). */
  summary?: string;
}

/** Ce que « Envoyer à… » lit du détail d'un run (valeurs vides hors envoi). */
export interface SendDetail {
  /** Actions du registre qui reçoivent des questions ; vide hors run final porteur de questions exploitables. */
  compatible: { id: string; label: string }[];
  /** Ce qui partirait : questions ouvertes, dont celles qui portent un brouillon, taille UTF-8 ; null sans rien à envoyer. */
  preview: { count: number; withDraft: number; bytes: number } | null;
  lock: { locked: boolean; targetRunId: string | null; state: SendState | null };
  /** Raison pour laquelle l'envoi serait refusé (origine classée sans réponse, réponses déjà parties) ; null ou absent sinon. */
  unavailable?: { code: 'refused' | 'already-answered'; reason: string } | null;
  warnings: string[];
}

/** Un envoi de ce run d'origine, du plus ancien au plus récent. */
export interface SendEntry {
  rootId: string;
  state: SendState;
  createdAt: string;
  sentIds: string[];
}

/** Question que la cible déclare traitée : `summary` est un texte brut non fiable. */
export interface TreatedQuestion {
  id: string;
  summary: string;
}

/** Run d'une chaîne cible (racine ou suite) : lien vers l'origine, état de l'envoi, validation possible. */
export interface TargetView {
  originRunId: string;
  /** Racine de la chaîne : « Valider la révision » et « Classer » la visent toujours. */
  rootRunId: string;
  state: SendState;
  treated: TreatedQuestion[];
  /** `true`, ou le code de refus : `superseded`, `running`, `failed`, `already-decided`, `stale`, `not-a-target`. */
  validatable: true | 'superseded' | 'running' | 'failed' | 'already-decided' | 'stale' | 'not-a-target';
  /** Un envoi plus récent existe pour la même origine : annuler la validation de celui-ci la rendrait définitive. */
  superseded?: boolean;
  warnings: string[];
}

/** Issue d'un événement de la sonde (#46, ADR-0052). */
export type DeclenchementIssue = 'lance' | 'doublon' | 'refuse' | 'erreur' | 'invalide';

/** Ce que le worker d'une sonde a fait d'un événement de son bloc `evenements` ; `cle` nulle quand elle n'a pas pu se composer. */
export interface Declenchement {
  evenement: string;
  ref: string;
  cle: string | null;
  issue: DeclenchementIssue;
  /** Run lancé, ou run qui avait déjà consommé la clé (doublon). */
  runId?: string;
  raison?: string;
}

export interface RunDetail extends RunSummary {
  /** Départs de la sonde d'événements (#46), revalidés par le serveur ; null ou absent hors run de sonde. */
  declenchements?: Declenchement[] | null;
  /** Ce qu'un run de relevé a enregistré (#159, R209) ; null hors run de relevé, absent d'un serveur plus ancien. */
  releves?: RunReleves | null;
  /** Clé d'événement du déclencheur (#45), pour diagnostiquer ; null ou absente hors run de déclencheur. */
  automaticKey?: string | null;
  /** Sujet du run (ADR-0029) ; null sans rattachement ou sans index de sujets. */
  subject?: SubjectAttachment | null;
  /** Run cloud (ADR-0056) : le run de rapatriement, null s'il a quitté l'index ; absent pour un run local. */
  cloudRetrieval?: ChainRef | null;
  /** Pièces du sujet transmises au run (#133, ADR-0045) : `pj:<nom>` / `lien:<url>` ; vide ou absent sans sélection. */
  subjectPieces?: string[];
  /** Journal détaillé purgé par la rétention (ADR-0028) : date de la purge ; absent ou null sinon. */
  transcriptPurgedAt?: string | null;
  parent?: ChainRef | null;
  /** `parentRunId` écrit, mais run d'origine absent : « run d'origine introuvable ». */
  parentMissing?: boolean;
  children?: ChainRef[];
  replays?: ChainRef[];
  replayOfRef?: ChainRef | null;
  /** Calculé pour un run final de runner claude seulement ; null sinon. */
  continuable?: Continuable | null;
  /**
   * Même périmètre que `continuable` (null sinon), plus : A_VALIDER, au moins une proposition accordable, pas refusé, pas
   * déjà autorisé (sauf suites toutes finies en ECHEC, TIMEOUT ou ARRETE : ré-autoriser, avec l'avertissement « a pu
   * écrire en partie »). Codes : not-final, not-claude, no-session, …, not-a-valider, no-grantable, refused, already-authorized.
   */
  authorizable?: Authorizable | null;
  /** Propositions du CR d'un run A_VALIDER ; null sinon (ou run antérieur à M3). Le bloc brut est retiré de `report.body`. */
  proposals?: Proposals | null;
  /** Questions du CR d'un run A_REPONDRE, avec l'état des réponses ; null sans question ni erreur à montrer. */
  questions?: QuestionsView | null;
  /** Suite autorisée : ce qu'Arnaud a accordé ; null hors suite autorisée. */
  authorization?: RunAuthorization | null;
  /** Suite autorisée : appels réellement faits avec les outils accordés, lus dans le transcript (50 au plus) ; null hors suite autorisée. */
  grantedCalls?: GrantedCall[] | null;
  /** Envoi des questions (#30) ; absent d'un ancien serveur. */
  send?: SendDetail;
  /** État de chaque question exploitable, par id ; vide sans question. */
  questionStates?: Record<string, QuestionState>;
  /** Envois de ce run d'origine, du plus ancien au plus récent. */
  sends?: SendEntry[];
  /** Run d'une chaîne cible ; null sinon. */
  target?: TargetView | null;
  /** Pièces proposées par un run `fournit: pieces` (#77, ADR-0053), avec leur état et l'empreinte ; null ou absent pour tout autre run. */
  pieces?: PiecesView | null;
  meta: Record<string, unknown> | null;
  /** `decision` : marque brute de marks.json (donnée modifiable) ; à relire avec `readDecisionMark`. */
  marks: { readAt: string | null; decision?: unknown };
  report: { frontmatter: Record<string, unknown>; body: string } | null;
  outputs: RunOutput[];
  permissionDenials: unknown[] | null;
}

// --- Pièces proposées par la collecte du contexte (#77, ADR-0053) : copie des types de `src/server/pieces.ts` -------------

export type PieceState = 'a-trancher' | 'ajoutee' | 'ecartee';

export interface PieceItem {
  id: string;
  subject: { id: string; title: string | null };
  title: string;
  url: string;
  source: string;
  reason: string | null;
  state: PieceState;
  /** Raison du dernier refus d'une pièce restée à trancher. */
  message?: string;
}

export interface PiecesView {
  /** Empreinte des pièces du run, renvoyée à `POST /api/runs/:id/pieces` (409 `pieces-changed` si elle a bougé). */
  fingerprint: string;
  items: PieceItem[];
  pending: { pieces: number; subjects: number };
  /** Bloc `pieces` présent mais inexploitable. */
  error: string | null;
}

/** Pièce à trancher d'un sujet, sur la fiche : celle d'un run `fournit: pieces`, avec son run et son empreinte. */
export interface PendingPiece {
  id: string;
  title: string;
  url: string;
  source: string;
  reason: string | null;
  message?: string;
  runId: string;
  runCreatedAt: string;
  fingerprint: string;
}

export type PieceOutcome = 'ajoutee' | 'ecartee' | 'refusee';
export interface PieceResult {
  id: string;
  outcome: PieceOutcome;
  message?: string;
}

export type InboxGroup = 'a-repondre' | 'a-valider' | 'echecs' | 'partiels' | 'ok';

export interface InboxItem extends RunSummary {
  group: InboxGroup;
}

export interface InboxResponse {
  items: InboxItem[];
  total: number;
  byStatus: Record<string, number>;
}

export interface ActionRef {
  id: string;
  label: string;
}

export interface RunsResponse {
  items: RunSummary[];
  /** Correspondances avant `limit`. */
  total: number;
  /** Total de l'historique sans aucun filtre. */
  overall: number;
  indexed: { reports: number; pending: number };
  /** Toutes les actions de l'historique, sans filtre. */
  actions: ActionRef[];
  /** Sujets lisibles (actifs puis clos, par titre) pour le filtre Sujet (ADR-0034 §1). Absent d'un ancien serveur : lu comme `[]`. */
  subjects?: RunsSubjectRef[];
  /** Rapatriement des runs cloud (ADR-0056) ; absent quand le déport est coupé. */
  cloud?: RetrievalView;
}

/** Paramètre principal d'un run, nettoyé et masqué côté serveur (ADR-0034 §1) : texte brut, jamais interprété ni renvoyé au serveur. */
export interface RunParamPreview {
  /** Nom du paramètre. */
  name: string;
  /** Valeur nettoyée, masquée, 80 points de code au plus (« … » compris si coupée). */
  value: string;
  truncated: boolean;
  /** Autres paramètres retenus, non affichés. */
  others: number;
}

/** Sujet de la liste `RunsResponse.subjects` : de quoi nommer le filtre et la puce d'une ligne d'Historique. */
export interface RunsSubjectRef {
  id: string;
  title: string;
  status: 'actif' | 'clos';
}

export interface RunFilters {
  q?: string;
  action?: string;
  status?: RunStatus[];
  /** AAAA-MM-JJ (heure locale) ou ISO. */
  from?: string;
  to?: string;
  limit?: number;
}

export interface ReadMark {
  id: string;
  readAt: string | null;
}

export class ApiError extends Error {
  readonly status: number;
  /** Run en cause : le run EN_COURS d'un doublon (409) ou le run créé dont le worker n'a pas démarré (500). */
  readonly runId: string | null;
  /** Statut réel du run quand le serveur le donne (409 d'un arrêt : « run déjà terminé »). */
  readonly runStatus: string | null;
  /** Raison d'un refus de Continuer ou d'Autoriser (409) : la précondition non remplie, en français. */
  readonly reason: string | null;
  /** Code stable d'un refus 409 (`authorizable.code`, ou `cli-refused` quand c'est le CLI qui refuse) ; null sinon. */
  readonly code: string | null;
  /** État du panneau Notion donné par un 409 `wrong-state` des routes propose et link (`en-cours`, `a-decider`…) ; null sinon. */
  readonly kind: string | null;
  constructor(
    status: number, message: string, runId: string | null = null, runStatus: string | null = null, reason: string | null = null,
    code: string | null = null, kind: string | null = null,
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.runId = runId;
    this.runStatus = runStatus;
    this.reason = reason;
    this.code = code;
    this.kind = kind;
  }
}

const runUrl = (id: string): string => `/api/runs/${encodeURIComponent(id)}`;

export const outputUrl = (id: string, n: number): string => `${runUrl(id)}/outputs/${n}`;
export const transcriptUrl = (id: string): string => `${runUrl(id)}/transcript`;

async function failure(res: Response): Promise<ApiError> {
  let message = `Erreur ${res.status}`;
  let runId: string | null = null;
  let runStatus: string | null = null;
  let reason: string | null = null;
  let code: string | null = null;
  let kind: string | null = null;
  try {
    const body: unknown = await res.json();
    if (body && typeof body === 'object') {
      if ('error' in body && typeof body.error === 'string') message = body.error;
      if ('runId' in body && typeof body.runId === 'string') runId = body.runId;
      if ('status' in body && typeof body.status === 'string') runStatus = body.status;
      if ('reason' in body && typeof body.reason === 'string') reason = body.reason;
      if ('code' in body && typeof body.code === 'string') code = body.code;
      if ('kind' in body && typeof body.kind === 'string') kind = body.kind;
    }
  } catch {
    // corps non JSON : on garde le code HTTP
  }
  return new ApiError(res.status, message, runId, runStatus, reason, code, kind);
}

/** POST d'écriture (garde : `X-AgenticOS: 1`) qui rend `{ id }` sur 202 ; status 0 : serveur injoignable. */
async function postForId(url: string, body: unknown, signal?: AbortSignal): Promise<{ id: string }> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      signal,
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-AgenticOS': '1' },
      body: JSON.stringify(body),
    });
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new ApiError(0, 'Le serveur iZy OS ne répond pas. Vérifier que « agenticos serve » tourne.');
  }
  if (!res.ok) throw await failure(res);
  const parsed: unknown = await res.json().catch(() => null);
  if (parsed && typeof parsed === 'object' && 'id' in parsed && typeof parsed.id === 'string') return { id: parsed.id };
  throw new ApiError(res.status, 'Réponse inattendue du serveur : aucun identifiant de run.');
}

/** Rejouer : même action, mêmes valeurs, registre actuel (ADR-0012). 202 → `{ id }` du nouveau run. */
export const replayRun = (id: string, signal?: AbortSignal): Promise<{ id: string }> =>
  postForId(`${runUrl(id)}/replay`, {}, signal);

/** Continuer : reprend la session du run avec une nouvelle consigne. 409 : `reason` (précondition) ou `runId` (doublon). */
export const continueRun = (id: string, prompt: string, signal?: AbortSignal): Promise<{ id: string }> =>
  postForId(`${runUrl(id)}/continue`, { prompt }, signal);

/**
 * Autoriser et continuer (ADR-0015) : `allow` = numéros des propositions retenues (1 à 20 entiers uniques de 1 à 99),
 * `expect` = `proposals.fingerprint` du détail affiché, `note` = précision facultative (8 Ko au plus). 202 → `{ id }`
 * de la suite. 409 : `reason` + `code` (précondition ; `proposals-changed` si le run a changé depuis l'affichage, à
 * recharger ; refus du CLI) ou `runId` (une suite existe déjà) ; 400 corps invalide ; 413 note trop longue ; 429 et 503
 * comme un lancement.
 */
export const authorizeRun = (id: string, allow: number[], expect: string, note?: string, signal?: AbortSignal): Promise<{ id: string }> =>
  postForId(`${runUrl(id)}/authorize`, note === undefined || note === '' ? { allow, expect } : { allow, expect, note }, signal);

/** Corps des réponses aux questions (#29) : `expect` = `questions.fingerprint` du détail affiché. */
export interface AnswersBody {
  expect: string;
  answers: Record<string, Answer>;
  note: string;
}

const UNREACHABLE = 'Le serveur iZy OS ne répond pas. Vérifier que « agenticos serve » tourne.';

/**
 * Brouillon des réponses : PUT, 200 → `{ draft, prompt }` (`prompt` : aperçu de la consigne générée). 409 : `code`
 * `questions-changed` (recharger), `already-answered`, `no-question` ; 400 saisie refusée ; 413 corps trop long, ou
 * `code` `prompt-too-long` + `reason` quand la consigne générée dépasse 64 Ko.
 */
export async function saveAnswersDraft(runId: string, body: AnswersBody, signal?: AbortSignal): Promise<{ draft: AnswersFile; prompt: string }> {
  let res: Response;
  try {
    res = await fetch(`${runUrl(runId)}/answers`, {
      method: 'PUT',
      signal,
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-AgenticOS': '1' },
      body: JSON.stringify(body),
    });
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new ApiError(0, UNREACHABLE);
  }
  if (!res.ok) throw await failure(res);
  const parsed: unknown = await res.json().catch(() => null);
  if (parsed && typeof parsed === 'object' && 'draft' in parsed && 'prompt' in parsed && typeof parsed.prompt === 'string') {
    return { draft: parsed.draft as AnswersFile, prompt: parsed.prompt };
  }
  throw new ApiError(res.status, 'Réponse inattendue du serveur : brouillon sans aperçu.');
}

/**
 * Envoi des réponses : POST, 202 → `{ id }` de la suite (comme Continuer). 409 : `code` + `reason` (`questions-changed`,
 * `already-answered`, `refused` pour un A_REPONDRE classé sans réponse, précondition de Continuer) ou `runId` (une suite
 * tourne déjà) ; 413 `prompt-too-long` + `reason` quand la consigne générée dépasse 64 Ko (corps trop long sinon) ;
 * 400, 429 et 503 comme un lancement.
 */
export const sendAnswers = (runId: string, body: AnswersBody, signal?: AbortSignal): Promise<{ id: string }> =>
  postForId(`${runUrl(runId)}/answer`, body, signal);

/** Ouvre le fichier source d'une question sur le poste : 202 ; 403 `reason` (hors dossiers, extension refusée) ; 404. */
export async function openQuestionSource(runId: string, questionId: string): Promise<void> {
  let res: Response;
  try {
    res = await fetch(`${runUrl(runId)}/questions/${encodeURIComponent(questionId)}/open`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'X-AgenticOS': '1' },
    });
  } catch {
    throw new ApiError(0, UNREACHABLE);
  }
  if (!res.ok) throw await failure(res);
}

/**
 * Réponse de POST/DELETE /api/runs/:id/decision : `decision` vaut `{ outcome, at }` (`refused`, ou `accepted` pour la
 * validation d'une révision, #30), ou null après annulation.
 */
export interface DecisionAck {
  id: string;
  decision: { outcome: 'refused' | 'accepted'; at: string } | null;
}

async function writeDecision(
  method: 'POST' | 'DELETE',
  id: string,
  signal?: AbortSignal,
  outcome: 'refused' | 'accepted' = 'refused',
  reason?: RefusalDraft,
): Promise<DecisionAck> {
  let res: Response;
  try {
    res = await fetch(`${runUrl(id)}/decision`, {
      method,
      signal,
      headers: { Accept: 'application/json', 'X-AgenticOS': '1', ...(method === 'POST' && { 'Content-Type': 'application/json' }) },
      ...(method === 'POST' && { body: JSON.stringify(decisionBody(outcome, reason)) }),
    });
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new ApiError(0, 'Le serveur iZy OS ne répond pas. Vérifier que « agenticos serve » tourne.');
  }
  if (!res.ok) throw await failure(res);
  return (await res.json()) as DecisionAck;
}

/**
 * Tout refuser : pose le refus sur un run A_VALIDER avec propositions ; « Classer sans répondre » sur un A_REPONDRE avec
 * questions (#29). 409 : `reason` + `code` (non décidable, déjà autorisé).
 */
export const refuseRun = (id: string, signal?: AbortSignal, reason?: RefusalDraft): Promise<DecisionAck> =>
  writeDecision('POST', id, signal, 'refused', reason);

/**
 * Annuler le refus (ou le classement sans réponse) : le run revient dans la boîte CR s'il y est attendu. Sur la racine
 * d'une révision (#30), retire aussi la validation.
 */
export const cancelRefusal = (id: string, signal?: AbortSignal): Promise<DecisionAck> => writeDecision('DELETE', id, signal);

/**
 * « Valider la révision » (#30) : pose `accepted` sur la racine `rootId` de la cible ; les questions traitées se ferment sur
 * l'origine. Idempotent. 409 : `code` parmi `not-a-target`, `superseded`, `running`, `failed`, `already-decided` + `reason`.
 */
export const acceptRevision = (rootId: string, signal?: AbortSignal): Promise<DecisionAck> => writeDecision('POST', rootId, signal, 'accepted');

/**
 * « Envoyer à… » (#30) : envoie les questions ouvertes du run d'origine à l'action `target`. `expect` = `questions.fingerprint`
 * du détail affiché. 202 → `{ id }` du run lancé. 409 : `code` + `reason` (`questions-changed`, `no-question`, `locked`,
 * `refused`, `already-answered`, `not-final`, `cli-refused`) ou `runId` (doublon) ; 413 `prompt-too-long` ; 400, 404, 429, 503.
 * Aucun texte de question ne part : le serveur lit les questions du run d'origine.
 */
export const sendQuestions = (originId: string, target: string, expect: string, signal?: AbortSignal): Promise<{ id: string }> =>
  postForId(`${runUrl(originId)}/send`, { target, expect }, signal);

async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { signal, headers: { Accept: 'application/json' } });
  } catch (err) {
    // Seul l'échec de fetch lui-même dit « serveur injoignable » (status 0) ; un abandon reste un abandon.
    if (signal?.aborted) throw err;
    throw new ApiError(0, UNREACHABLE);
  }
  if (!res.ok) throw await failure(res);
  return (await res.json()) as T;
}

export function fetchRuns(filters: RunFilters = {}, signal?: AbortSignal): Promise<RunsResponse> {
  const params = new URLSearchParams();
  if (filters.q) params.set('q', filters.q);
  if (filters.action) params.set('action', filters.action);
  if (filters.status && filters.status.length > 0) params.set('status', filters.status.join(','));
  if (filters.from) params.set('from', filters.from);
  if (filters.to) params.set('to', filters.to);
  if (filters.limit !== undefined) params.set('limit', String(filters.limit));
  const query = params.toString();
  return getJson<RunsResponse>(query ? `/api/runs?${query}` : '/api/runs', signal);
}

export const fetchInbox = (signal?: AbortSignal): Promise<InboxResponse> =>
  getJson<InboxResponse>('/api/inbox', signal);

/** `X-AgenticOS: 1` : exigé par la garde du serveur sur toute requête non GET. */
async function writeRead(method: 'POST' | 'DELETE', id: string): Promise<ReadMark> {
  const res = await fetch(`${runUrl(id)}/read`, {
    method,
    headers: { Accept: 'application/json', 'X-AgenticOS': '1' },
  });
  if (!res.ok) throw await failure(res);
  return (await res.json()) as ReadMark;
}

export const markRead = (id: string): Promise<ReadMark> => writeRead('POST', id);
export const markUnread = (id: string): Promise<ReadMark> => writeRead('DELETE', id);

export const fetchRun = (id: string, signal?: AbortSignal): Promise<RunDetail> =>
  getJson<RunDetail>(runUrl(id), signal);

export type StepKind = 'init' | 'tool' | 'result' | 'text' | 'denied' | 'end' | 'line';

/** Étape lisible projetée par le serveur depuis transcript.jsonl. Clé d'identité : `${o}:${i}`. */
export interface Step {
  kind: StepKind;
  /** Offset d'octet de la ligne source dans le transcript. */
  o: number;
  /** Rang de l'étape dans cette ligne. */
  i: number;
  at: string;
  name?: string;
  summary?: string;
  text?: string;
  toolUseId?: string;
  parentToolUseId?: string;
  ok?: boolean;
  bytes?: number;
  model?: string;
  status?: string;
  stream?: 'stdout' | 'stderr' | 'system';
}

export interface StepsResponse {
  from: number;
  to: number;
  steps: Step[];
  final: boolean;
  more: boolean;
  reset: boolean;
}

/** Corps de l'événement SSE `steps`. */
export interface StepsMessage {
  id: string;
  from: number;
  to: number;
  steps: Step[];
  reset: boolean;
}

export const fetchSteps = (id: string, from: number, signal?: AbortSignal): Promise<StepsResponse> =>
  getJson<StepsResponse>(`${runUrl(id)}/steps?from=${from}`, signal);

export async function fetchTranscript(id: string, signal?: AbortSignal): Promise<string | null> {
  const res = await fetch(transcriptUrl(id), { signal });
  if (res.status === 404) return null;
  if (!res.ok) throw await failure(res);
  return res.text();
}

/** Dernier run d'une lecture d'état (action `state_of`) ; `lastFinal` quand ce run est encore EN_COURS. */
export interface StateRunRef {
  id: string;
  status: RunStatus;
  cause: string | null;
  createdAt: string;
  /** Lecture en file (EN_COURS sans démarrage). Absent d'un ancien serveur : lu comme faux. */
  queued?: boolean;
}

export interface StateRun extends StateRunRef {
  lastFinal?: StateRunRef;
}

/**
 * Modèle d'un lancement sans choix (ADR-0042) : nommé (`model:` du manifeste ou `defaultModel`), celui de la fiche
 * d'agent (l'OS ne le lit pas), ou celui de Claude Code (`defaultModel: inherit`).
 */
export type ModelDefault = { kind: 'named'; name: string } | { kind: 'agent' } | { kind: 'claude-code' };

export interface ActionSummary {
  id: string;
  label: string;
  provider: string;
  runner: 'claude' | 'script' | 'cloud-trigger';
  url: string | null;
  schedule: string | null;
  stateOf: string | null;
  /** Action claude en mode skill : nom du skill lancé ; null ou absent sinon. */
  skill?: string | null;
  /** Action qui déclare `contexte_sujet` (#133) : le formulaire propose les pièces du sujet choisi ; absent d'un ancien serveur. */
  subjectContext?: boolean;
  /** Fiche d'agent du fournisseur (ADR-0021) ; null ou absent sans agent. */
  agent?: string | null;
  /** Modèle d'un lancement sans choix (ADR-0042) ; null hors action claude, absent d'un ancien serveur (pas de sélecteur). */
  modelDefault?: ModelDefault | null;
  /** Outils MCP que l'action peut proposer en fin de run (ADR-0015) ; vide si aucun. */
  proposableTools?: string[];
  /** Action qui déclare un paramètre `questions` (#30) : elle ne se lance que par « Envoyer à… », jamais d'un formulaire. */
  questionsOnly?: boolean;
  /** Action qui fournit la to-do Notion (D174) ; absent sans elle, et sur un serveur plus ancien (alors pas de squelette de to-do). */
  providesTodo?: boolean;
  /** Rôle proposition-notion (#38) : se lance depuis la page d'un sujet, pas d'un formulaire ni de la palette. */
  providesProposal?: boolean;
  /** Description du fournisseur (ADR-0034 §2) : texte brut, jamais interprété ; null ou absent sans description (ancien serveur compris). */
  description?: string | null;
  /**
   * Texte du fournisseur pour l'infobulle d'action (ADR-0040), par partie : texte brut, jamais interprété. null ou absent
   * sans `details` (ancien serveur compris).
   */
  details?: ActionDetails | null;
  /** Globs `outputs` tels que déclarés au manifeste (partie Arrivée de l'infobulle) ; absent d'un ancien serveur. */
  outputs?: string[];
  /** `pattern` : motif que la valeur entière doit respecter (source d'expression régulière), vérifié par le serveur. */
  params: { name: string; type: string; required: boolean; default?: string; pattern?: string }[];
  stateRun: StateRun | null;
  /** Tâche du Planificateur qui porte l'identifiant de l'action (R24) ; null ou absent sans tâche. */
  planned?: PlannedView | null;
  /** Planification depuis la fiche (#75, ADR-0051) : réglage lu, modifiable ou raison de la lecture seule ; absent d'un ancien serveur. */
  planning?: PlanningView | null;
  /** Routine cloud (ADR-0056) : présente pour une action `cloud: true` quand le déport est actif ; absente sinon. */
  cloud?: ActionCloudView;
}

/** Action planifiée (R24, ADR-0018) : prochain passage du Planificateur et dernier run connu de l'index. */
export interface PlannedView {
  /** Chemin de la tâche, ex. `\AgentPO\audit-hygiene`. */
  task: string;
  /** Ready, Running, Disabled, Queued, Unknown. */
  state: string;
  nextRunAt: string | null;
  lastTaskRunAt: string | null;
  /** Dernier run de l'action (suites exclues). */
  lastRun: { id: string; status: RunStatus; at: string } | null;
  /** Lancement raté : code non nul du Planificateur sans run qui y réponde. */
  missed: { at: string; code: string } | null;
}

/** État de la lecture du Planificateur ; null si le serveur ne le lit pas. */
export interface SchedulerState {
  readAt: string | null;
  pending: boolean;
  error: string | null;
}

/** Erreur de fonctionnement du serveur (index, journal, persona, claude introuvable…), lue dans /api/health. */
export interface HealthError {
  id: string;
  message: string;
  at: string;
  /**
   * Réparation, quand le serveur en connaît une : une commande PowerShell (claude introuvable, login), ou un geste en
   * phrase (connecteurs, run orphelin) ; `fixIsCommand` (health.ts) les distingue.
   */
  fix?: string;
  /** Avertissement (login qui expire bientôt, sonde ancienne) ; absent : erreur. */
  level?: 'error' | 'warning';
  /** Run à ouvrir depuis le bandeau (run orphelin, #34). */
  runId?: string;
}

export interface HealthResponse {
  errors: HealthError[];
  claude?: { found: boolean; via: string | null };
}

export const fetchHealth = (signal?: AbortSignal): Promise<HealthResponse> => getJson<HealthResponse>('/api/health', signal);

/** Erreur d'un manifeste (R4) : texte brut, jamais interprété en Markdown ni en HTML. */
export interface RegistryError {
  /** Relatif au dossier du registre (aucun chemin absolu ne sort par l'API). */
  file: string;
  /** 0 : erreur du fichier entier. */
  line: number;
  field?: string;
  message: string;
  /** Première fois vue depuis le démarrage du serveur. */
  since: string;
}

/** Consigne d'un dossier de dérive qu'aucune action valide ne déclare (R3) : jamais lançable. */
export interface UndeclaredPrompt {
  file: string;
  /** Chemin sous le dossier déclaré, séparé par `/`. */
  relative: string;
  dir: string;
  state: 'non-declaree' | 'action-invalide';
  action?: { file: string; line: number };
}

export interface ActionsResponse {
  items: ActionSummary[];
  registryErrors?: RegistryError[];
  registryErrorsTruncated?: number;
  undeclared?: UndeclaredPrompt[];
  /** Un manifeste est en erreur de fichier : la liste des consignes non déclarées est à confirmer. */
  driftIncomplete?: boolean;
  scheduler?: SchedulerState | null;
  /** Parcours du registre, étapes dans l'ordre (ADR-0034 §3). Absent d'un ancien serveur : lu comme `[]`. */
  journeys?: ActionsJourney[];
}

export interface ActionsJourneyStep {
  id: string;
  label: string;
  /** Nul pour un jalon (étape sans action, ou dont l'action a quitté le registre). */
  actionId: string | null;
  /** Ids des étapes précédentes (ADR-0029), pour l'infobulle d'action (ADR-0040). Absent d'un ancien serveur. */
  after?: string[];
}

/** Texte libre du fournisseur pour Départ, Déroulé, Arrivée (ADR-0040) : une ligne de 240 points de code au plus chacun. */
export interface ActionDetails {
  depart?: string;
  deroule?: string;
  arrivee?: string;
}

export interface ActionsJourney {
  id: string;
  label: string;
  provider: string;
  steps: ActionsJourneyStep[];
}

export const fetchActions = (signal?: AbortSignal): Promise<ActionsResponse> =>
  getJson<ActionsResponse>('/api/actions', signal);

/**
 * Lancement d'une action : le serveur lance `agenticos run` et répond 202 { id } une fois le run visible.
 * `params` ne contient que des chaînes ; un champ facultatif vide est omis par l'appelant (le défaut s'applique).
 * Rend `{ id }` ou lève une `ApiError` (status 0 : serveur injoignable ; `runId` pour un 409 ou un 500).
 */
export async function launchRun(
  actionId: string,
  params: Record<string, string>,
  subjectId?: string,
  signal?: AbortSignal,
  /** Modèle choisi au lancement (ADR-0042) ; absent : défaut de l'action. */
  model?: 'haiku' | 'sonnet' | 'opus',
  /** Pièces du sujet cochées (#133) ; absent ou vide : rien n'est envoyé. */
  pieces?: string[],
): Promise<{ id: string }> {
  let res: Response;
  try {
    res = await fetch('/api/runs', {
      method: 'POST',
      signal,
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-AgenticOS': '1' },
      body: JSON.stringify({ actionId, params, ...(subjectId ? { subjectId } : {}), ...(model ? { model } : {}), ...(pieces && pieces.length > 0 ? { pieces } : {}) }),
    });
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new ApiError(0, 'Le serveur iZy OS ne répond pas. Vérifier que « agenticos serve » tourne.');
  }
  if (!res.ok) throw await failure(res);
  const body: unknown = await res.json().catch(() => null);
  if (body && typeof body === 'object' && 'id' in body && typeof body.id === 'string') return { id: body.id };
  throw new ApiError(res.status, 'Réponse inattendue du serveur : aucun identifiant de run.');
}

// --- Sujets (ADR-0029) ---------------------------------------------------------------------

export type SubjectAttachment =
  | { kind: 'explicite'; id: string; title: string | null; missing: boolean; unreadable?: true }
  | { kind: 'deduit'; id: string; title: string; key: string }
  | { kind: 'ambigu'; keys: string[]; candidates: { id: string; title: string }[] };

export interface SubjectPrefill {
  /** Étape du parcours qui propose les valeurs ; null : le manifeste de l'action les tire du sujet seul (`from_subject`, #119). */
  stepId: string | null;
  params: Record<string, string>;
  /** Paramètres que seul le manifeste a fournis (la clé Jira du sujet), jamais l'étape. */
  declared?: string[];
}

export interface SubjectItem {
  id: string;
  title: string;
  status: 'actif' | 'clos';
  journeyId: string;
  journey: { id: string; label: string } | null;
  notion: string | null;
  jira: string[];
  createdAt: string | null;
  runs: number;
  /** Dernier run rattaché (explicite ou déduit) ; null sans run. `stepId` et `stepLabel` : étape qui reçoit l'action du run, null sinon. */
  lastRun: { id: string; actionId: string; stepId: string | null; stepLabel: string | null; status: RunStatus; createdAt: string; startedAt: string | null } | null;
  /** Une entrée par action résolue du parcours : valeurs de préremplissage de l'étape. */
  prefill: Record<string, SubjectPrefill>;
  /** Étape suivante calculée par le serveur (ADR-0032) : l'accueil en tire « Ensuite ». Null si le parcours est inconnu. */
  next: TimelineNext | null;
  /** CR non lus rattachés au sujet (règle de la boîte CR). */
  unread: number;
  warnings: string[];
  /**
   * Où en est le sujet (ADR-0033) ; null sans frise (parcours inconnu) ou sans étape à citer. Absent quand un serveur plus
   * ancien que le front répond (entre le build et son redémarrage) : le web lit `currentStep ?? null`.
   */
  currentStep?: CurrentStep | null;
  /**
   * Ce qui attend Arnaud sur ce sujet : 20 éléments au plus, le plus récent d'abord ; vide si le sujet est clos. Absent
   * d'un serveur plus ancien que le front : le web lit `toResume ?? []`.
   */
  toResume?: ResumeItem[];
  /** Pastille « Suivi · écart » (#131) : livraison en tête du suivi post-livraison, null sans suivi ; absent d'un serveur plus ancien. */
  followup?: FollowupBadge | null;
}

export interface SubjectsResponse {
  items: SubjectItem[];
  invalid: { id: string; error: string }[];
  issues: { id: string; message: string }[];
  jiraBrowseUrl: string | null;
}

// --- Frise d'un sujet (ADR-0032) : tout est calculé par le serveur, le web ne fait que dessiner et mettre en phrase.

export type StepState = 'a-faire' | 'en-cours' | 'fait' | 'a-reprendre' | 'sans-objet';
export type StepNote =
  | 'partiel'
  | 'propositions-a-decider'
  | 'revision-a-valider'
  | 'propositions-refusees'
  | 'questions-a-repondre'
  | 'revision-rouverte'
  | 'echec'
  | null;
export type Gesture = 'lancer' | 'formulaire' | 'reprendre' | 'marquer' | 'envoyer' | 'attendre';
export type MarkState = 'fait' | 'sans-objet';

export interface TimelineStep {
  id: string;
  label: string;
  after: string[];
  kind: 'action' | 'jalon';
  action: { id: string; label: string; questionsOnly: boolean } | null;
  declaredAction: string | null;
  /** Pourquoi une étape à action déclarée est un jalon : absente du registre, ou non lançable (cloud-trigger) ; null sinon. */
  reason: 'absente' | 'non-lancable' | null;
  state: StepState;
  note: StepNote;
  /** Ce qui fait foi pour l'état : un run, un envoi (étape de révision), une marque ; null sans rien. */
  ruling:
    | { kind: 'run'; runId: string; status: RunStatus; createdAt: string; endedAt: string | null; queued: boolean }
    | { kind: 'envoi'; originRunId: string; targetRunId: string; latestRunId: string; sendState: SendState }
    | { kind: 'marque'; state: MarkState; at: string }
    | null;
  /** Marque posée à la main, même si un run plus récent l'emporte. */
  mark: { state: MarkState; at: string } | null;
  /** Date de l'événement « fait ». */
  doneAt: string | null;
  runs: number;
  launch: { mode: 'direct'; params: Record<string, string> } | { mode: 'form'; params: Record<string, string>; missing: string[] } | null;
  replay: { runId: string } | null;
  /** Étape de révision : run qui porte les questions. */
  origin: { runId: string } | null;
}

export interface NextItem {
  stepId: string;
  label: string;
  state: StepState;
  gesture: Gesture;
}

export interface TimelineNext {
  /** Repère : l'étape à l'état « fait » dont l'événement est le plus récent. */
  anchor: { stepId: string; at: string } | null;
  principal: NextItem | null;
  secondary: NextItem[];
  returns: NextItem[];
  /** Ids des étapes dont un run tourne. */
  running: string[];
  end: 'complete' | 'end-of-path' | 'closed' | null;
}

export interface Timeline {
  steps: TimelineStep[];
  next: TimelineNext;
  warnings: string[];
}

export interface SubjectDetail {
  subject: {
    id: string;
    title: string;
    status: 'actif' | 'clos';
    journeyId: string;
    notion: string | null;
    jira: string[];
    documents: { title: string | null; url: string }[];
    createdAt: string | null;
    warnings: string[];
  };
  journey: { id: string; label: string; provider: string } | null;
  journeyMissing: boolean;
  /** Frise du parcours ; null si le parcours est inconnu du registre. */
  timeline: Timeline | null;
  runs: (RunSummary & { attachment: 'explicite' | 'deduit' })[];
  runsTotal: number;
  jiraBrowseUrl: string | null;
  /**
   * Documents du sujet : liens de `sujet.yaml` et fichiers produits par ses runs, rangés par étape (ADR-0033). Absent
   * d'un serveur plus ancien que le front : le panneau Documents ne se rend alors pas.
   */
  documents?: SubjectDocuments;
  /** État du panneau Notion (#38, ADR-0037). Absent d'un serveur plus ancien que le front : le panneau ne se rend alors pas. */
  notionLink?: NotionLinkState;
  /** Titre, statut et horizon de l'item Notion lié, lus dans le cache de la to-do ; null si absent du cache ou sujet non lié. */
  notionItem?: NotionItemView | null;
  /** Pièces à trancher de ce sujet, sur tous les runs de collecte, les plus récentes d'abord (#77) ; absent d'un serveur plus ancien. */
  pendingPieces?: PendingPiece[];
  /** Action `fournit: pieces` du registre (bouton « Collecter le contexte ») ; null sans elle, absent d'un serveur plus ancien. */
  collect?: { actionId: string } | null;
  /** Résumé du suivi post-livraison pour l'encart (#159, ADR-0057) ; null sans suivi, absent d'un serveur plus ancien : pas d'encart. */
  followup?: FollowupCard | null;
}

// --- Documents d'un sujet (ADR-0033) : copie à l'identique des types de `src/subjects/documents.ts` ---------------------

export type DocumentSource = 'lien' | 'run' | 'pj';
export type DocumentRefusal = 'unknown' | 'action-absente' | 'absent' | 'not-file' | 'outside' | 'extension';

export interface DocumentAccess {
  /** `reason` nul et extension .md, .txt ou .json. */
  preview: boolean;
  /**
   * `reason` nul, sauf pour un fichier `.html` : l'ouverture y est désactivée (un fichier produit par un agent peut charger
   * des ressources distantes), donc `open` est faux alors que `reason` reste nul. `reveal` reste permis.
   */
  open: boolean;
  /** `reason` nul. */
  reveal: boolean;
  reason: DocumentRefusal | null;
}

export interface DocumentVersion {
  runId: string;
  /** Position dans `meta.outputs` de ce run. */
  n: number;
  actionId: string;
  status: RunStatus;
  createdAt: string;
  /** Étape qui reçoit l'action du run, null hors parcours. */
  stepId: string | null;
}

export interface LinkDocument {
  source: 'lien';
  /** `lien:<position dans sujet.yaml>` */
  id: string;
  /** Titre, sinon l'URL. */
  name: string;
  /** http ou https, validée par ADR-0029. */
  url: string;
}

export interface RunDocument {
  source: 'run';
  /** `run:<runId de la tête>:<n>` */
  id: string;
  /** Base du chemin, contrôles remplacés par « ? », 200 caractères au plus. */
  name: string;
  /** En minuscules avec le point, chaîne vide sans extension. */
  extension: string;
  /** Dossier relatif au `cwd` réel de l'action, null hors racine. */
  folder: string | null;
  /** Étape de la tête. */
  stepId: string | null;
  /** Version du run le plus récent. */
  head: DocumentVersion;
  /** Plus récente d'abord ; ne s'ouvrent pas. */
  older: DocumentVersion[];
  /** Calculé pour la tête seulement. */
  access: DocumentAccess;
}

/** Fichier déposé dans `pj/` (#76, ADR-0044) : adressé par son nom, validé par le serveur contre le listing du dossier. */
export interface PjDocument {
  source: 'pj';
  /** `pj:<nom>` */
  id: string;
  name: string;
  /** Octets. */
  size: number;
  /** Date de modification du fichier, null si illisible. */
  addedAt: string | null;
  /** En minuscules avec le point, chaîne vide sans extension. */
  extension: string;
  access: DocumentAccess;
}

export type SubjectDocumentEntry = LinkDocument | RunDocument | PjDocument;

export interface DocumentGroup {
  /** `pj` | `etape:<stepId>` | `hors-parcours` */
  key: string;
  kind: 'pj' | 'etape' | 'hors-parcours';
  stepId: string | null;
  /** « Pièces jointes », libellé de l'étape, « Hors parcours ». */
  label: string;
  documents: SubjectDocumentEntry[];
}

export interface SubjectDocuments {
  groups: DocumentGroup[];
  /** Documents rendus, liens compris. */
  total: number;
  /** min(runsTotal, 200) */
  runsScanned: number;
  /** Runs rattachés (explicites et déduits). */
  runsTotal: number;
  /** runsTotal > 200 */
  partial: boolean;
  /** Plus de 300 documents run. */
  truncated: boolean;
  undeclared: { stepId: string; label: string; actionId: string }[];
  warnings: string[];
  /** Pièces jointes (#76) : plafond d'un dépôt, sujet actif (dépôt permis), dossier `pj/` présent. */
  attachments: { maxBytes: number; writable: boolean; folderExists: boolean };
}

// --- Aperçu d'un fichier produit (GET /api/runs/:id/outputs/:n/preview) ---

export interface OutputPreview {
  runId: string;
  n: number;
  name: string;
  /** .md, .txt, .json */
  kind: 'markdown' | 'text' | 'json';
  /** Octets sur le disque. */
  size: number;
  /** UTF-8 décodé, BOM retiré. */
  content: string;
}

/** Corps d'erreur des routes de fichiers produits (404 `code`, 403 `reason`, 413 et 415 `code`). */
export type OutputRefusal =
  | { error: string; code: 'unknown' | 'absent' | 'action-absente' } // 404
  | { error: string; reason: 'outside' | 'extension' } // 403
  | { error: 'open-blocked'; reason: 'html' } // 403 de `open` seulement : ouverture désactivée pour ce format
  | { error: string; code: 'too-large'; size: number; max: number } // 413
  | { error: string; code: 'no-preview' | 'not-text' }; // 415

// --- Filtres de la liste des sujets (ADR-0033) : copie de `src/subjects/resume.ts` ---

export interface CurrentStep {
  stepId: string;
  label: string;
  state: StepState;
  via: 'principal' | 'en-cours' | 'repere';
}

export type ResumeReason = 'questions' | 'propositions' | 'revision' | 'echec';

export interface ResumeItem {
  reason: ResumeReason;
  runId: string;
  stepId: string | null;
  /** Libellé de l'étape de la frise, null hors parcours. */
  stepLabel: string | null;
  /** Libellé de l'action du run (repli quand `stepLabel` est null). */
  actionLabel: string;
  /** Statut du run (distingue ECHEC, PANNE, TIMEOUT). */
  status: RunStatus;
  /** Questions ouvertes, propositions ; 1 pour `revision` et `echec`. */
  count: number;
}

/** Réponse des routes de marque : la marque relue après le CLI, null après une annulation. */
export interface StepMarkAck {
  id: string;
  step: string;
  mark: { state: MarkState; at: string } | null;
}

export const fetchSubjects = (signal?: AbortSignal): Promise<SubjectsResponse> =>
  getJson<SubjectsResponse>('/api/subjects', signal);

export const fetchSubject = (id: string, signal?: AbortSignal): Promise<SubjectDetail> =>
  getJson<SubjectDetail>(`/api/subjects/${encodeURIComponent(id)}`, signal);

/** Suivis post-livraison d'un sujet, écarts compris (#159) : `GET /api/subjects/:id/suivi`. 404 sujet inconnu. */
export const fetchFollowup = (id: string, signal?: AbortSignal): Promise<FollowupResponse> =>
  getJson<FollowupResponse>(`/api/subjects/${encodeURIComponent(id)}/suivi`, signal);

/** « Clore le suivi » : lance le dernier relevé qui rend le bilan (`{ runId }`). 404 suivi inconnu, 409 déjà clos ou clôture en cours, 422 refus du CLI. */
export async function closeFollowup(subjectId: string, versionId: string, signal?: AbortSignal): Promise<{ runId: string }> {
  const { status, body } = await postJson(`/api/subjects/${encodeURIComponent(subjectId)}/suivi/${encodeURIComponent(versionId)}/clore`, {}, signal);
  if (typeof body.runId !== 'string') throw new ApiError(status, 'Réponse inattendue du serveur : aucun identifiant de run.');
  return { runId: body.runId };
}

// --- Sujet créé localement, proposé dans Notion (#38, ADR-0037) -------------------------------------------------------

export type { CreateSubjectPayload } from './createSubjectModel.ts';

/**
 * État du panneau Notion d'un sujet, calculé par le serveur (`notionLinkState`, src/subjects/notion-link.ts) :
 * `indisponible` : aucune action du rôle, sujet clos, ou valeur `notion` illisible (alors `reason` le dit, sans proposition) ; `lie` : `notion` rempli ; `proposable` : bouton « Proposer dans Notion »
 * (`refusedAt` : proposition refusée ; `failedRunId` : run en échec, à vérifier dans Notion avant de reproposer, `failedIsContinuation` : vrai quand c'est une suite autorisée, la seule à avoir pu écrire ; `candidate` :
 * page que la suite en échec a peut-être créée, D163) ; `en-cours` : un run tourne ; `a-decider` : proposition à valider sur le CR ;
 * `a-rattacher` : page créée, `candidate` est l'unique URL Notion valide du CR (null : champ de saisie).
 */
export type NotionLinkState =
  | { kind: 'indisponible'; reason?: string }
  | { kind: 'lie'; url: string }
  | { kind: 'proposable'; refusedAt: string | null; failedRunId: string | null; failedIsContinuation?: boolean; candidate?: { url: string } | null }
  | { kind: 'en-cours'; runId: string }
  | { kind: 'a-decider'; runId: string }
  | { kind: 'a-rattacher'; runId: string; candidate: { url: string } | null };

export interface NotionItemView {
  title: string;
  status: string | null;
  horizon: string | null;
}

/**
 * Crée un sujet (`POST /api/subjects`, 201 `{ id }`). Le serveur lance `agenticos sujet new`, relance en -2 à -9 si l'id est pris.
 * Erreurs en `ApiError` : 422 refus du CLI (saisie, parcours inconnu), 409 (ids pris ou aucun parcours), 429 porte pleine,
 * 503 CLI en panne, 0 serveur injoignable.
 */
export async function createSubject(payload: CreateSubjectPayload, signal?: AbortSignal): Promise<{ id: string }> {
  const { status, body } = await postJson('/api/subjects', payload, signal);
  if (typeof body.id !== 'string') throw new ApiError(status, 'Réponse inattendue du serveur : aucun identifiant de sujet.');
  return { id: body.id };
}

/** « Proposer dans Notion » : lance l'action du rôle `proposition-notion` sur ce sujet (202 `{ id }` du run). 409 : état autre que `proposable`, ou run déjà en cours (`runId`). */
export const proposeInNotion = (subjectId: string, signal?: AbortSignal): Promise<{ id: string }> =>
  postForId(`/api/subjects/${encodeURIComponent(subjectId)}/notion/propose`, {}, signal);

/** « Rattacher à » : écrit la ligne `notion` de `sujet.yaml` par `sujet lier` (200). 422 : URL refusée par le CLI ; 409 : état autre que `a-rattacher`. */
export async function linkNotion(subjectId: string, url: string, signal?: AbortSignal): Promise<{ subjectId: string; notion: string }> {
  const { status, body } = await postJson(`/api/subjects/${encodeURIComponent(subjectId)}/notion/link`, { url }, signal);
  if (typeof body.subjectId !== 'string' || typeof body.notion !== 'string') throw new ApiError(status, 'Réponse inattendue du serveur : sujet non rattaché.');
  return { subjectId: body.subjectId, notion: body.notion };
}

/**
 * Aperçu d'un fichier produit (ADR-0033), adressé par run et position dans `meta.outputs`, jamais par un chemin.
 * Erreurs en `ApiError` : 404 `code` (`unknown`, `absent`, `action-absente`), 403 `reason` (`outside`, `extension`),
 * 413 `too-large`, 415 `no-preview` ou `not-text` ; status 0 : serveur injoignable.
 */
export const fetchOutputPreview = (runId: string, n: number, signal?: AbortSignal): Promise<OutputPreview> =>
  getJson<OutputPreview>(`${outputUrl(runId, n)}/preview`, signal);

async function postOutputAction(runId: string, n: number, action: 'open' | 'reveal'): Promise<void> {
  let res: Response;
  try {
    res = await fetch(`${outputUrl(runId, n)}/${action}`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'X-AgenticOS': '1' },
    });
  } catch {
    throw new ApiError(0, UNREACHABLE);
  }
  if (!res.ok) throw await failure(res);
}

/** Ouvre un fichier produit avec l'application Windows par défaut : 202 ; 403 `reason`, 404 `code`, 503 sans ouvreur, 500. */
export const openOutput = (runId: string, n: number): Promise<void> => postOutputAction(runId, n, 'open');

/** Affiche un fichier produit dans l'explorateur, fichier sélectionné : 202 ; mêmes erreurs que `openOutput`. */
export const revealOutput = (runId: string, n: number): Promise<void> => postOutputAction(runId, n, 'reveal');

// --- Pièces jointes d'un sujet (#76, ADR-0044) -------------------------------------------------------------------------

const subjectUrl = (id: string): string => `/api/subjects/${encodeURIComponent(id)}`;

/** Aperçu d'une pièce de `pj/` (même rendu qu'un fichier produit), adressée par son nom. Mêmes erreurs que `fetchOutputPreview`. */
export interface PjPreview {
  subjectId: string;
  name: string;
  kind: 'markdown' | 'text' | 'json';
  size: number;
  content: string;
}

export const fetchPjPreview = (subjectId: string, name: string, signal?: AbortSignal): Promise<PjPreview> =>
  getJson<PjPreview>(`${subjectUrl(subjectId)}/pj/preview?nom=${encodeURIComponent(name)}`, signal);

/** Ouvre une pièce (`open`) ou l'affiche dans l'explorateur (`reveal`) : 202 ; 403 `extension` ou `open-blocked`, 404, 503. */
export async function postPjAction(subjectId: string, name: string, action: 'open' | 'reveal', signal?: AbortSignal): Promise<void> {
  await postJson(`${subjectUrl(subjectId)}/pj/${action}`, { name }, signal);
}

/** Affiche le dossier `pj/` du sujet dans l'explorateur : 202 ; 404 sans dossier, 503. */
export async function revealPjFolder(subjectId: string, signal?: AbortSignal): Promise<void> {
  let res: Response;
  try {
    res = await fetch(`${subjectUrl(subjectId)}/pj/folder/reveal`, { method: 'POST', signal, headers: { Accept: 'application/json', 'X-AgenticOS': '1' } });
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new ApiError(0, UNREACHABLE);
  }
  if (!res.ok) throw await failure(res);
}

/**
 * Ajoute un lien à `documents` de `sujet.yaml` par `sujet attach` (201). 400 champ inconnu ou adresse illisible, 404, 413,
 * 422 refus du CLI (`error` : « Ajout impossible : … »), 429 porte pleine, 503 verrou.
 */
export async function addSubjectLink(subjectId: string, link: { titre?: string; url: string }, signal?: AbortSignal): Promise<void> {
  await postJson(`${subjectUrl(subjectId)}/links`, link, signal);
}

/**
 * Dépose un fichier (`POST /api/subjects/:id/attachments?nom=`, corps = octets, `X-AgenticOS: 1`) par `XMLHttpRequest` :
 * seul moyen de lire la progression d'un envoi. Rend le nom final (le CLI peut le nettoyer ou ajouter `-2`). Erreurs en
 * `ApiError` : 400, 404, 411, 413, 422 (`code` `cli-refused`, `error` complet), 429, 503 ; status 0 : serveur injoignable ;
 * un abandon (`signal`) rejette une `DOMException` `AbortError`.
 */
export function uploadAttachment(
  subjectId: string, file: File, onProgress: (loaded: number, total: number) => void, signal?: AbortSignal,
): Promise<{ name: string }> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Dépôt abandonné', 'AbortError'));
      return;
    }
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${subjectUrl(subjectId)}/attachments?nom=${encodeURIComponent(file.name)}`);
    xhr.setRequestHeader('X-AgenticOS', '1');
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    xhr.setRequestHeader('Accept', 'application/json');
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(event.loaded, event.total);
    };
    const onAbort = (): void => xhr.abort();
    const done = (): void => signal?.removeEventListener('abort', onAbort);
    xhr.onload = () => {
      done();
      let body: Record<string, unknown> = {};
      try {
        const parsed: unknown = JSON.parse(xhr.responseText);
        if (parsed && typeof parsed === 'object') body = parsed as Record<string, unknown>;
      } catch {
        // corps non JSON : on garde le code HTTP
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve({ name: typeof body.name === 'string' && body.name !== '' ? body.name : file.name });
        return;
      }
      const text = (key: string): string | null => (typeof body[key] === 'string' ? (body[key] as string) : null);
      reject(new ApiError(xhr.status, text('error') ?? `Erreur ${xhr.status}`, null, null, text('reason'), text('code')));
    };
    xhr.onerror = () => {
      done();
      reject(new ApiError(0, UNREACHABLE));
    };
    xhr.ontimeout = () => {
      done();
      reject(new ApiError(0, UNREACHABLE));
    };
    xhr.onabort = () => {
      done();
      reject(new DOMException('Dépôt abandonné', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    xhr.send(file);
  });
}

const markUrl = (subjectId: string, stepId: string): string =>
  `/api/subjects/${encodeURIComponent(subjectId)}/steps/${encodeURIComponent(stepId)}/mark`;

async function writeMark(method: 'POST' | 'DELETE', subjectId: string, stepId: string, state: MarkState | null, signal?: AbortSignal): Promise<StepMarkAck> {
  let res: Response;
  try {
    res = await fetch(markUrl(subjectId, stepId), {
      method,
      signal,
      headers: { Accept: 'application/json', 'X-AgenticOS': '1', ...(method === 'POST' && { 'Content-Type': 'application/json' }) },
      ...(method === 'POST' && { body: JSON.stringify({ state }) }),
    });
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new ApiError(0, UNREACHABLE);
  }
  if (!res.ok) throw await failure(res);
  const body: unknown = await res.json().catch(() => null);
  if (body && typeof body === 'object' && 'step' in body) return body as StepMarkAck;
  throw new ApiError(res.status, 'Réponse inattendue du serveur : aucune marque.');
}

/**
 * « Marquer fait » ou « Sans objet » (ADR-0032) : le serveur lance `agenticos sujet marquer`. 200 → `{ id, step, mark }`.
 * 409 : `code` `closed` (sujet clos), `running` (un run tourne sur l'étape) ou `cli-refused` ; 404 `unknown-step` ; 400, 422, 429, 503.
 */
export const markStep = (subjectId: string, stepId: string, state: MarkState, signal?: AbortSignal): Promise<StepMarkAck> =>
  writeMark('POST', subjectId, stepId, state, signal);

/** « Annuler la marque » : l'état de l'étape revient aux runs. Mêmes refus que `markStep`. */
export const unmarkStep = (subjectId: string, stepId: string, signal?: AbortSignal): Promise<StepMarkAck> =>
  writeMark('DELETE', subjectId, stepId, null, signal);

export interface StopAck {
  id: string;
  /** `requested` : demande écrite à l'instant ; `already` : une demande existait déjà. */
  status: 'requested' | 'already';
}

/**
 * Demande l'arrêt d'un run non final : le serveur écrit stop.request, le worker tue le process et
 * le statut ARRETE arrive par le flux. 202 → `StopAck` ; 409 (`runStatus` = statut réel), 404, 403 et 503
 * lèvent une `ApiError` ; status 0 : serveur injoignable.
 */
export async function stopRun(id: string, signal?: AbortSignal): Promise<StopAck> {
  let res: Response;
  try {
    res = await fetch(`${runUrl(id)}/stop`, {
      method: 'POST',
      signal,
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-AgenticOS': '1' },
      body: '{}',
    });
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new ApiError(0, 'Le serveur iZy OS ne répond pas. Vérifier que « agenticos serve » tourne.');
  }
  if (!res.ok) throw await failure(res);
  const body: unknown = await res.json().catch(() => null);
  const already = body !== null && typeof body === 'object' && 'status' in body && body.status === 'already';
  return { id, status: already ? 'already' : 'requested' };
}

// --- To-do Notion (#37, ADR-0030) ----------------------------------------------------------

export type TodoHorizon = 'Now' | 'Next' | 'Later';

/** Une ligne de la roadmap Notion ; `subjectId` : le sujet qui la suit déjà, null sinon. */
export interface TodoItemView {
  title: string;
  url: string;
  status: string | null;
  horizon: TodoHorizon | null;
  jiraUrl: string | null;
  jiraKey: string | null;
  subjectId: string | null;
}

/** Parcours proposé à « Suivre » ; `first` et `last` : première et dernière étape (null sans étape). */
export interface TodoJourney {
  id: string;
  label: string;
  stepCount: number;
  first: string | null;
  last: string | null;
}

export interface TodoReadyView {
  available: true;
  actionId: string;
  items: TodoItemView[];
  truncated: boolean;
  /** Fin du run du cache ; null sans cache. */
  readAt: string | null;
  cacheRunId: string | null;
  runningRunId: string | null;
  /** Début du run de lecture en cours (ISO) ; null sans lecture en cours. */
  runningSince: string | null;
  /** Dernier run final plus récent que le cache (lecture échouée) ; null sinon. */
  lastFailure: { runId: string; at: string; status: string } | null;
  journeys: TodoJourney[];
}

/** `GET /api/todo` : sans action qui fournit la to-do, `{ available: false }` (aucun écran). */
export type TodoView = { available: false } | TodoReadyView;

export const fetchTodo = (signal?: AbortSignal): Promise<TodoView> => getJson<TodoView>('/api/todo', signal);

/** POST d'écriture (garde `X-AgenticOS`) qui rend le corps JSON et le code HTTP de succès ; status 0 : serveur injoignable. */
async function postJson(url: string, body: unknown, signal?: AbortSignal): Promise<{ status: number; body: Record<string, unknown> }> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      signal,
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-AgenticOS': '1' },
      body: JSON.stringify(body),
    });
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new ApiError(0, UNREACHABLE);
  }
  if (!res.ok) throw await failure(res);
  const parsed: unknown = await res.json().catch(() => null);
  return { status: res.status, body: parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {} };
}

/** « Rafraîchir » : lance une lecture (202) ou rend le run déjà en cours (200) ; `started` dit lequel. */
export async function refreshTodo(signal?: AbortSignal): Promise<{ runId: string; started: boolean }> {
  const { status, body } = await postJson('/api/todo/refresh', {}, signal);
  if (typeof body.runId !== 'string') throw new ApiError(status, 'Réponse inattendue du serveur : aucun identifiant de run.');
  return { runId: body.runId, started: status === 202 };
}

/** « Suivre » : crée le sujet d'une ligne du cache courant (201) ou rend celui qui existe déjà (200, `existing`). */
export async function followTodo(url: string, journeyId?: string, signal?: AbortSignal): Promise<{ subjectId: string; existing: boolean }> {
  const { status, body } = await postJson('/api/todo/follow', journeyId === undefined ? { url } : { url, journeyId }, signal);
  if (typeof body.subjectId !== 'string') throw new ApiError(status, 'Réponse inattendue du serveur : aucun identifiant de sujet.');
  return { subjectId: body.subjectId, existing: body.existing === true };
}

// --- Agenda et attentes de l'écran « Aujourd'hui » (#48, ADR-0055) ------------------------------------------

/** État de lecture commun à l'agenda et aux attentes (comme la to-do). */
export interface FeedReadState {
  actionId: string;
  /** Fin du run du cache ; null sans cache. */
  readAt: string | null;
  cacheRunId: string | null;
  runningRunId: string | null;
  runningSince: string | null;
  /** Dernier run final plus récent que le cache (lecture échouée) ; null sinon. */
  lastFailure: { runId: string; at: string; status: string } | null;
}

/** Support d'une réunion : le dernier run de l'action qui la prépare, pour ce jour (D331, D348). */
export type MeetingSupport =
  | { state: 'running'; runId: string; since: string }
  | { state: 'ready'; runId: string; at: string; output: { n: number; name: string } | null; pending: boolean }
  | { state: 'waiting'; runId: string; status: string }
  | { state: 'failed'; runId: string; status: string; at: string };

export interface MeetingView {
  /** Début et fin, ISO. */
  start: string;
  end: string;
  title: string;
  /** Lien `https` pour rejoindre ; null sinon. */
  url: string | null;
  /** Jour local de la réunion, AAAA-MM-JJ (calculé par le serveur). */
  day: string;
  prep: { actionId: string; label: string; param: string; launchable: boolean; support: MeetingSupport | null } | null;
}

export type AgendaView =
  | { available: false }
  | (FeedReadState & { available: true; truncated: boolean; days: string[]; today: string; meetings: MeetingView[] });

export interface AttenteView {
  source: string;
  title: string;
  url: string;
  since: string | null;
  author: string | null;
  excerpt: string | null;
}

export type AttentesView =
  | { available: false }
  | (FeedReadState & { available: true; truncated: boolean; items: AttenteView[] });

export const fetchAgenda = (signal?: AbortSignal): Promise<AgendaView> => getJson<AgendaView>('/api/agenda', signal);
export const fetchAttentes = (signal?: AbortSignal): Promise<AttentesView> => getJson<AttentesView>('/api/attentes', signal);

/** « Rafraîchir » l'agenda ou les attentes : une lecture lancée (202) ou celle déjà en cours (200). */
export async function refreshFeed(kind: 'agenda' | 'attentes', signal?: AbortSignal): Promise<{ runId: string; started: boolean }> {
  const { status, body } = await postJson(`/api/${kind}/refresh`, {}, signal);
  if (typeof body.runId !== 'string') throw new ApiError(status, 'Réponse inattendue du serveur : aucun identifiant de run.');
  return { runId: body.runId, started: status === 202 };
}

/**
 * Un geste tranche les pièces d'un run (#77, `POST /api/runs/:id/pieces`) : les `joindre` sont jointes au sujet, les `ecarter`
 * écartées. 200 { results } : le sort de chaque pièce ; une refusée reste à trancher avec son message. 409 `pieces-changed`
 * (l'empreinte a bougé : recharger), 422, 429 (porte pleine), 503.
 */
export async function decidePieces(
  runId: string, body: { fingerprint: string; joindre: string[]; ecarter: string[] }, signal?: AbortSignal,
): Promise<PieceResult[]> {
  const { status, body: reply } = await postJson(`${runUrl(runId)}/pieces`, body, signal);
  const results = reply.results;
  if (!Array.isArray(results)) throw new ApiError(status, 'Réponse inattendue du serveur : aucun résultat.');
  const out: PieceResult[] = [];
  for (const item of results) {
    if (!item || typeof item !== 'object') continue;
    const { id, outcome, message } = item as Record<string, unknown>;
    if (typeof id !== 'string' || (outcome !== 'ajoutee' && outcome !== 'ecartee' && outcome !== 'refusee')) continue;
    out.push({ id, outcome, ...(typeof message === 'string' && { message }) });
  }
  return out;
}
