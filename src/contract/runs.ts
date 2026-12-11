// Contrat de l'API des runs (ADR-0060) : types des réponses que le serveur envoie et que le front lit. Une seule
// définition : `src/server/view.ts` et les routes y prennent leurs types de réponse, `web/src/api.ts` les réexporte.
// Module pur : types seulement, ni Node, ni import de valeur hors de src/contract/.
//
// Un champ facultatif l'est parce qu'un littéral de test (serveur ou front) l'omet, ou parce qu'un serveur plus ancien
// ne l'envoyait pas ; le commentaire dit ce que le serveur envoie réellement. Les textes venus d'un agent ou d'un
// fichier synchronisé sont des données non fiables : texte brut, jamais interprétés (ADR-0015).

import type { RunFacts } from './run-facts.ts';

/** Statuts d'un run (ADR-0005, ADR-0025) : verdicts du CR et états techniques. */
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

/**
 * Raison d'un « lu d'office » (#217, ADR-0061) : `lecture` (to-do, agenda, attentes, dépôts : lectures silencieuses
 * d'ADR-0030, ADR-0055 et ADR-0056), `sonde` (action qui déclare `declenche`, aucun départ en échec), `maintenance`
 * (action d'iZy OS lui-même), `releve` (action `fournit: releves`).
 */
export type AutoReadReason = 'lecture' | 'sonde' | 'maintenance' | 'releve';

/** Paramètre principal d'un run (ADR-0034 §1) : valeur nettoyée, masquée et bornée côté serveur ; texte brut, jamais renvoyé au serveur. */
export interface RunParamPreview {
  /** Nom du paramètre (PARAM_NAME_PATTERN, 64 au plus). */
  name: string;
  /** Valeur nettoyée, masquée, 80 points de code au plus (« … » compris si coupée). */
  value: string;
  truncated: boolean;
  /** Autres paramètres retenus, non affichés. */
  others: number;
}

/** Sujet lisible de l'instantané, pour le filtre et la puce de l'Historique (ADR-0034 §1). */
export interface RunsSubjectRef {
  id: string;
  title: string;
  status: 'actif' | 'clos';
}

/**
 * État « décidé » d'un run A_VALIDER (ADR-0015), forme unique : refus (marque réversible du parent ; classement sans
 * réponse pour un A_REPONDRE) ou autorisation (fait porté par la suite `runId`, dont `allowed` et `refused` sont les
 * numéros de proposition et `tools` les outils accordés).
 */
export type RunDecision =
  | { outcome: 'refused'; at: string }
  | { outcome: 'authorized'; at: string; runId: string; allowed: number[]; refused: number[]; tools: string[] };

/** Provenance d'un run rapatrié (ADR-0056) : jamais l'id du document ni la session, seulement ce que la page affiche. */
export interface RunCloudView {
  /** `depot` : la routine a déposé son compte rendu ; `passage` : elle a tourné sans rien déposer. */
  kind: 'depot' | 'passage';
  debut: string | null;
  depose: string | null;
  /** Paquet de la routine : date de construction et début de son empreinte ; null pour un passage sans dépôt. */
  paquet: { construitLe: string; empreinte: string } | null;
  /** Run de rapatriement qui l'a relu. */
  rapatrieDe: string;
  /** Fin du run d'import (création à défaut) : heure du rapatriement. */
  rapatrieLe: string;
}

export interface RunSummary {
  id: string;
  actionId: string;
  label: string;
  provider: string;
  /**
   * Runner relu dans meta.json (`claude`, `script`, `cloud-trigger` pour un run écrit par le CLI) : donnée synchronisée,
   * non revalidée, donc toute chaîne ; jamais null en pratique (`script` par défaut).
   */
  runner: string | null;
  status: RunStatus;
  cause: string | null;
  createdAt: string;
  startedAt: string | null;
  endedAt: string | null;
  durationMs: number | null;
  costUsd: number | null;
  /** Modèle de la session principale (ADR-0042) ; null avant #81 et sans init. */
  model?: string | null;
  /** Coût propre par modèle, sous-agents compris (ADR-0042) ; null sans relevé. */
  costByModel?: Record<string, number> | null;
  sessionId: string | null;
  parentRunId: string | null;
  /** Chaîne de suites (ADR-0012) : racine écrite par createRun ; null pour un run sans parent. */
  rootRunId?: string | null;
  /** Run relancé par Rejouer ; null sinon. */
  replayOf?: string | null;
  /** Lecture réussie de la to-do Notion (ADR-0030) : hors boîte CR. Présent (à true) pour ces runs seulement. */
  quietTodo?: true;
  /** Nombre de suites de ce run (tenu par l'index) ; un run qui en a sort de la boîte CR. */
  childrenCount?: number;
  /** Propositions d'un CR A_VALIDER (ADR-0015) : 0 sans proposition et pour tout autre run. */
  proposalsCount?: number;
  /**
   * Questions exploitables (sans `issue`) de `meta.questions` (ADR-0025), quel que soit le verdict : 0 sans question
   * et pour un run antérieur à #29 (questions relues dans le CR seulement).
   */
  questionsCount?: number;
  /** « Décidé » : refus du run (A_VALIDER) ou classement sans réponse (A_REPONDRE), suite autorisée ; null sinon (dérivé par l'index). */
  decision?: RunDecision | null;
  /**
   * Lecture du run : la marque `readAt` de marks.json, ou, pour un run lu d'office (`autoRead`), sa fin (`endedAt`,
   * sinon `createdAt`). null : non lu, y compris un run lu d'office qu'Arnaud a remis « non lu ».
   */
  readAt: string | null;
  /**
   * Lu d'office (#217, ADR-0061) : présent seulement quand la règle s'applique et qu'Arnaud n'a pas remis le run « non
   * lu ». Un tel run sort de la boîte CR, des toasts et du compte des non-lus ; l'infobulle dit la raison.
   */
  autoRead?: AutoReadReason;
  hasTranscript: boolean;
  outputsCount: number;
  /**
   * File d'attente et Stop (ADR-0011) : toujours présents dans les réponses de l'API, facultatifs pour les seuls
   * littéraux de test ; un lecteur lit l'absence comme `false` ou `null`. `queued` : EN_COURS, worker écrit, runner pas
   * démarré (étiquette « En file »). `queuePosition` : 1 = tête ; null hors file ou worker mort. `stopRequestedAt` :
   * stop.request présent, run non final seulement ; null sinon.
   */
  queued?: boolean;
  queuePosition?: number | null;
  stopRequestedAt?: string | null;
  /** Paramètre principal (ADR-0034 §1) ; null sans paramètre retenu. */
  paramPreview?: RunParamPreview | null;
  /** Sujet rattaché (explicite ou déduit, ADR-0029) ; null sinon. Posé par GET /api/runs seulement. */
  subjectId?: string | null;
  /** true si le rattachement est déduit d'une clé Jira. Posé avec `subjectId`. */
  subjectInferred?: boolean;
  /** Résumé du CR en une phrase (ligne RESUME, ADR-0048), revalidé à la relecture ; null sans phrase. */
  resume?: string | null;
  /**
   * Départ sans clic d'Arnaud (#45, ADR-0050) : `geste` (suite d'un geste automatique), `declencheur` (run d'un
   * déclencheur d'événement) ; null sinon. Un run planifié n'est pas automatique.
   */
  automatic?: 'geste' | 'declencheur' | null;
  /** Nom du déclencheur quand `automatic` vaut `declencheur`, pour l'infobulle ; jamais la clé d'événement. */
  automaticSource?: string | null;
  /**
   * Run rapatrié du cloud (#7, ADR-0056) ; absent pour un run local. Pour un tel run, `startedAt` est le départ dans le
   * cloud et `durationMs` va du départ au dépôt (null pour un passage sans dépôt) : rien n'a tourné sur le poste.
   */
  cloud?: RunCloudView | null;
}

/** État d'un fichier produit (#98) : `ok` ou le motif de refus de `resolveRunOutput` (`not-file` y devient `absent`). */
export type OutputState = 'ok' | 'absent' | 'outside' | 'extension' | 'action-absente' | 'unknown';

/** Fichier produit d'un run : jamais de chemin (ADR-0015), l'IHM adresse `outputs/:n`. */
export interface OutputLink {
  n: number;
  name: string;
  state: OutputState;
}

/**
 * Pièces produites par un ancêtre d'une suite (#250) : groupe d'un run d'origine. `n` de chaque pièce est sa position dans
 * `meta.outputs` du run d'origine : les gestes adressent `(runId, n)`, sans route nouvelle. Jamais de chemin (ADR-0015).
 */
export interface AncestorOutputs {
  runId: string;
  actionId: string;
  createdAt: string;
  outputs: OutputLink[];
}

/** Run lié affiché dans le détail (parent, suite, relance, original). */
export interface ChainRef {
  id: string;
  label: string;
  status: RunStatus;
  createdAt: string;
}

/** Geste possible (`ok`), ou refus avec un code stable et une raison en français. */
export type GestureCheck = { ok: true } | { ok: false; code: string; reason: string };
/** Continuer est-il possible ? Calculé pour un run final de runner claude seulement. */
export type ContinuableView = GestureCheck;
/** Autoriser et continuer est-il possible ? Mêmes préconditions que Continuer, plus celles de l'accord (ADR-0015). */
export type AuthorizableView = GestureCheck;
/** Répondre est-il possible ? Mêmes préconditions que Continuer, plus celles des questions (#29). */
export type AnswerableView = GestureCheck;

/**
 * Une proposition du CR telle que l'écran l'affiche. `target` et `preview` sont des données NON FIABLES venues de
 * l'agent : texte brut. `tool` est le nom MCP complet, à afficher en entier.
 */
export interface ProposalView {
  /** Numéro (à partir de 1) : c'est lui, jamais le nom d'outil, qui part dans POST /authorize. */
  n: number;
  tool: string;
  target: string;
  preview: string;
  previewTruncated: boolean;
  /** Raison d'invalidité de la proposition elle-même ; null si elle est bien formée. */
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
  /** Le bloc `propositions` du CR n'a pas pu être analysé : rien n'est autorisable. */
  error: string | null;
  /** Empreinte des items servis : l'écran la renvoie dans POST /authorize (`expect`), refus si le run a changé depuis. */
  fingerprint: string;
}

export type QuestionType = 'unique' | 'multiple' | 'libre';

export interface QuestionOption {
  id: string;
  label: string;
}

/** Une question du CR (#29). Tous les textes sont des données NON FIABLES venues de l'agent : texte brut. */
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
  /** À quoi la question se rapporte (une ligne, 120 caractères au plus) ; null si absent. Envoyé par le serveur. */
  ref?: string | null;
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

/** Envoi antérieur : date et suite lancée (null si elle n'a pas été notée). */
export interface PreviousSend {
  sentAt: string;
  childRunId: string | null;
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

/** Réponse envoyée d'un run ancêtre, reprise dans l'écran du run courant : `from` = run ancêtre, `at` = date d'envoi. */
export type InheritedAnswer = Answer & { from: string; at: string };

/** Questions d'un run telles que le serveur les lit (meta.json, ou CR d'un run antérieur à #29). */
export interface QuestionsView {
  items: Question[];
  error: string | null;
  /** Empreinte des items servis : lie les réponses à ce qui était affiché. */
  fingerprint: string;
  /** `meta` : questions rangées par le worker ; `report` : run antérieur à #29, relues dans le CR. */
  origin: 'meta' | 'report';
}

/** Ce que le détail ajoute aux questions : envoi possible, brouillon relu (empreinte à jour) et réponses des ancêtres. */
export interface QuestionsExtras {
  answerable: AnswerableView | null;
  draft: AnswersFile | null;
  inherited: Record<string, InheritedAnswer>;
}

export type QuestionsDetail = QuestionsView & QuestionsExtras;

/** Ce qu'une suite autorisée a accordé (écrit par le CLI dans son meta.json). */
export interface RunAuthorization {
  allowed: number[];
  refused: number[];
  tools: string[];
  at: string;
}

/** Appel réellement fait par une suite autorisée avec un outil accordé ; `target` : résumé court et masqué, texte brut. */
export interface GrantedCall {
  /** Nom complet de l'outil MCP, tel qu'accordé (comparable à `authorization.tools`). */
  tool: string;
  target: string;
}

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
  /** Raison pour laquelle l'envoi serait refusé (origine classée sans réponse, réponses déjà parties) ; null sinon (toujours envoyé). */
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

/** Question que la cible déclare traitée : `summary` est un texte brut non fiable (une ligne, 300 caractères au plus). */
export interface TreatedItem {
  id: string;
  summary: string;
}

/** Refus de « Valider la révision » : code stable, phrase dans `VALIDATION_REASONS` (serveur et front). */
export type TargetRefusal = 'superseded' | 'running' | 'failed' | 'already-decided' | 'stale' | 'not-a-target';

/** Run d'une chaîne cible (racine ou suite) : lien vers l'origine, état de l'envoi, validation possible. */
export interface TargetView {
  originRunId: string;
  /** Racine de la chaîne : « Valider la révision » et « Classer » la visent toujours. */
  rootRunId: string;
  state: SendState;
  treated: TreatedItem[];
  /** `true`, ou le code de refus. */
  validatable: true | TargetRefusal;
  /** Un envoi plus récent existe pour la même origine : annuler la validation de celui-ci la rendrait définitive (toujours envoyé). */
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

// --- Pièces proposées par la collecte du contexte (#77, ADR-0053) --------------------------------------------

export type PieceState = 'a-trancher' | 'ajoutee' | 'ecartee';

export interface PieceView {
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
  items: PieceView[];
  /** Pièces à trancher et sujets concernés. */
  pending: { pieces: number; subjects: number };
  /** Bloc `pieces` présent mais inexploitable. */
  error: string | null;
}

/** Ce qu'un run de relevé a rangé (#159, ADR-0057), relu et revalidé par le serveur. */
export interface RunReleves {
  enregistres: number;
  ecartes: number;
  avertissements: string[];
  bilans: number;
  suivis: { sujet: string; version: string; semaines: number; ouvert: boolean; bilan: boolean; attente: boolean }[];
}

/** Rattachement d'un run à un sujet (ADR-0029), posé par GET /api/runs/:id. */
export type SubjectAttachment =
  | { kind: 'explicite'; id: string; title: string | null; missing: boolean; unreadable?: true }
  | { kind: 'deduit'; id: string; title: string; key: string }
  | { kind: 'ambigu'; keys: string[]; candidates: { id: string; title: string }[] };

/** Compte rendu relu : frontmatter analysé et corps sans frontmatter (blocs bruts retirés par le serveur). */
export interface ParsedReport {
  frontmatter: Record<string, unknown>;
  body: string;
}

/**
 * Détail d'un run (GET /api/runs/:id). Le serveur envoie tous les champs ; ceux qui restent facultatifs ici le sont pour
 * les littéraux de test du front et pour un serveur plus ancien.
 */
export interface RunDetail extends RunSummary {
  /** Faits du run projetés par le serveur depuis le meta normalisé (ADR-0060) : seule lecture des faits côté front. */
  facts?: RunFacts;
  /**
   * meta.json normalisé, sans `outputs` : gardé dans la réponse pour les tests de l'API (ADR-0060). Le front ne le lit
   * pas : il lit `facts`.
   */
  meta?: unknown;
  parent?: ChainRef | null;
  /** `parentRunId` écrit, mais run d'origine absent de l'index : « run d'origine introuvable ». */
  parentMissing?: boolean;
  children?: ChainRef[];
  replays?: ChainRef[];
  /** Original d'une relance, résolu ; null s'il est introuvable ou sans relance. */
  replayOfRef?: ChainRef | null;
  /** Calculé pour un run final de runner claude seulement ; null sinon. */
  continuable?: ContinuableView | null;
  /**
   * Même périmètre que `continuable` (null sinon), plus : A_VALIDER, au moins une proposition accordable, pas refusé, pas
   * déjà autorisé (sauf suites toutes finies en ECHEC, TIMEOUT ou ARRETE).
   */
  authorizable?: AuthorizableView | null;
  /** Clé d'événement du déclencheur (`jira:IDT-123:recette`), pour diagnostiquer ; null hors run de déclencheur. */
  automaticKey?: string | null;
  /** Départs de la sonde d'événements (#46, ADR-0052), revalidés ; null hors run de sonde. */
  declenchements?: Declenchement[] | null;
  /** Ce que le bloc `releves` a rangé (ADR-0057) ; null hors action `fournit: releves`. */
  releves?: RunReleves | null;
  /** `decision` : marque brute de marks.json (donnée modifiable) ; à relire avec `readDecisionMark`. */
  marks: { readAt: string | null; decision?: unknown };
  /** Pièces du sujet choisies au lancement (ADR-0045) : `pj:<nom>` ou `lien:<url>` ; liste vide si aucune. */
  subjectPieces?: string[];
  /** Pièces proposées par un run `fournit: pieces` (ADR-0053) ; null pour tout autre run. */
  pieces?: PiecesView | null;
  report: ParsedReport | null;
  outputs: OutputLink[];
  /**
   * Pièces des ancêtres d'une suite, groupées par run d'origine, le plus proche d'abord ; seuls les ancêtres qui en ont
   * apparaissent, un fichier déjà listé plus près (ou dans `outputs`) n'est pas répété. `[]` pour un run sans parent.
   */
  ancestorOutputs?: AncestorOutputs[];
  permissionDenials: unknown[] | null;
  /** Propositions du CR d'un run A_VALIDER ; null sinon. Le bloc brut est retiré de `report.body`. */
  proposals?: ProposalsView | null;
  /** Questions du CR (bloc, motif ou meta.json), avec l'état des réponses ; null sans question. */
  questions?: QuestionsDetail | null;
  /** Suite autorisée : ce qu'Arnaud a accordé ; null hors suite autorisée. */
  authorization?: RunAuthorization | null;
  /** Suite autorisée : appels réellement faits avec les outils accordés (50 au plus) ; null hors suite autorisée. */
  grantedCalls?: GrantedCall[] | null;
  /** Journal détaillé purgé par la rétention (ADR-0028) : date de la purge ; null sinon. */
  transcriptPurgedAt?: string | null;
  /** Envoi des questions (#30, ADR-0031) : actions compatibles, aperçu, verrou. */
  send?: SendDetail;
  /** État de chaque question exploitable, par id ; vide sans question. */
  questionStates?: Record<string, QuestionState>;
  /** Envois de ce run d'origine, du plus ancien au plus récent. */
  sends?: SendEntry[];
  /** Run d'une chaîne cible ; null sinon. */
  target?: TargetView | null;
  /** Run rapatrié (ADR-0056) : le run de rapatriement qui l'a relu, null s'il a quitté l'index ; absent pour un run local. */
  cloudRetrieval?: ChainRef | null;
  /** Sujet du run (ADR-0029) ; null sans rattachement ou sans index de sujets. */
  subject?: SubjectAttachment | null;
}

// --- Étapes d'un run (transcript projeté) --------------------------------------------------------------------

export type StepKind = 'init' | 'tool' | 'result' | 'text' | 'denied' | 'end' | 'line';

/** Étape lisible projetée par le serveur depuis transcript.jsonl. Clé d'identité : `${o}:${i}`. */
export interface Step {
  kind: StepKind;
  /** Offset d'octet de la ligne source dans transcript.jsonl. */
  o: number;
  /** Rang de l'étape dans sa ligne source. */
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

/** GET /api/runs/:id/steps : étapes depuis l'offset `from`, jusqu'à `to` ; `more` : la suite au prochain appel. */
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

// --- Listes ------------------------------------------------------------------------------------------------

/** Un run de rapatriement tel que l'Historique et la fiche d'action le montrent (ADR-0056). */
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

export interface ActionRef {
  id: string;
  label: string;
}

/** GET /api/runs. */
export interface RunsResponse {
  items: RunSummary[];
  /** Correspondances avant `limit`. */
  total: number;
  /** Total de l'historique sans aucun filtre. */
  overall: number;
  indexed: { reports: number; pending: number };
  /** Toutes les actions de l'historique, sans filtre. */
  actions: ActionRef[];
  /** Sujets lisibles (actifs puis clos, par titre) pour le filtre Sujet (ADR-0034 §1). */
  subjects?: RunsSubjectRef[];
  /** Rapatriement des runs cloud (ADR-0056) ; absent quand le déport est coupé. */
  cloud?: RetrievalView;
}

export type InboxGroup = 'a-repondre' | 'a-valider' | 'echecs' | 'partiels' | 'ok';

export type InboxItem = RunSummary & { group: InboxGroup };

/** GET /api/inbox. */
export interface InboxResponse {
  items: InboxItem[];
  total: number;
  byStatus: Record<string, number>;
}

/** `after` : ids des étapes précédentes (ADR-0029), pour l'infobulle d'action (ADR-0040) ; les suivantes s'en déduisent. */
export interface ActionsJourneyStep {
  id: string;
  label: string;
  /** Nul pour un jalon (étape sans action, ou dont l'action a quitté le registre). */
  actionId: string | null;
  /** Toujours envoyé par le serveur ; absent d'un ancien serveur. */
  after?: string[];
}

/** Parcours du registre, étapes dans l'ordre (ADR-0034 §3). */
export interface ActionsJourney {
  id: string;
  label: string;
  provider: string;
  steps: ActionsJourneyStep[];
}
