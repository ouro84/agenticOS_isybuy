// Stockage d'un run : runs/<id>/ avec meta.json, transcript.jsonl et report.md (ADR-0003).
// meta.json a un seul écrivain, le worker ; markOrphan est le seul autre : worker mort, ou sans nouvelles au-delà de
// son délai (ADR-0010, ADR-0011). Le premier statut final gagne : le worker ne l'écrase jamais.
// stop.request n'a qu'un écrivain, requestStop, en création unique ; le worker le lit et écrit lui-même ARRETE.

import { randomBytes } from 'node:crypto';
import { appendFileSync, closeSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, statSync, writeFileSync, writeSync } from 'node:fs';
import { hostname, uptime } from 'node:os';
import path from 'node:path';
import { IZY_OS_ROOT, currentConfig } from '../config.ts';
import { isRunIdShape } from '../contract/ids.ts';
import { KEY_PATTERN, readRunTrigger } from '../autonomy/triggers.ts';
import type { RunTrigger } from '../autonomy/triggers.ts';
import { readRunCloud } from '../cloud/run-cloud.ts';
import type { RunCloud } from '../cloud/run-cloud.ts';
import { LEGACY_OS_PROVIDER, OS_PROVIDER } from '../registry/provider.ts';
import { ID_PATTERN, questionsParamOf, SUBJECT_ID_PATTERN } from '../registry/schema.ts';
import type { Action, ClaudeSnapshot } from '../registry/schema.ts';
import type { PrepareRecord } from '../runners/prepare.ts';
import { EVENT_REF_PATTERN, EVENT_TYPE_PATTERN } from './events.ts';
import { isModelChoice, isModelId, readCostByModel } from './model.ts';
import type { ModelChoice } from './model.ts';
import type { ParamValues } from './params.ts';
import { FINGERPRINT_PATTERN } from './proposals.ts';
import type { Proposal } from './proposals.ts';
import { MAX_QUESTIONS, QUESTION_ID_PATTERN, RESERVED_QUESTION_IDS } from './questions.ts';
import type { Question } from './questions.ts';
import { LIVENESS_MARGIN_MS, queueMaxWaitMs, runBudgetMs } from './queue.ts';
import { appendixSections, formatDuration, renderReport } from './report.ts';
import { parseResume } from './resume.ts';
import { TECHNICAL_STATES, VERDICTS, isFinal } from './status.ts';
import type { RunStatus } from './status.ts';
import { readPieces } from '../subjects/pieces.ts';
import { readPieces as readProposedPieces } from './pieces.ts';
import type { Piece } from './pieces.ts';
import { readReleves } from './releves.ts';
import type { RelevesRecord } from './releves.ts';
import { readTreated } from './treated.ts';
import type { TreatedItem } from './treated.ts';
import { isRecord, stripBom } from '../util/guards.ts';

/** Racine d'iZy OS, déduite de l'emplacement du code et non du dossier courant (ADR-0009) ; définie dans config.ts. */
export { IZY_OS_ROOT };

/** Délai au-delà duquel un run sans pid de worker est considéré comme jamais démarré. */
export const WORKER_START_GRACE_MS = 60_000;

/** Écriture atomique : tentatives sur EPERM, EBUSY, EACCES (OneDrive tient les fichiers neufs, ADR-0010). */
export const WRITE_ATTEMPTS = 20;
export const WRITE_RETRY_MS = 250;

/** Version du format de meta.json ; un lecteur tolère les champs absents des runs antérieurs. */
export const META_SCHEMA_VERSION = 1;

/** Marge entre l'heure de boot calculée et le début d'un run (ADR-0010). */
export const BOOT_MARGIN_MS = 30_000;

/**
 * Causes qu'écrit markOrphan, et lui seul : le worker n'en écrit jamais aucune. Un run ECHEC qui porte l'une d'elles a
 * été clos par un lecteur (serveur ou CLI), pas par son worker : c'est un orphelin (#34, D7).
 */
export const ORPHAN_CAUSES = {
  boot: 'worker disparu avant le redémarrage',
  late: 'worker sans nouvelles au-delà du délai',
  lateQueued: 'worker sans nouvelles en file au-delà du délai',
  gone: 'worker disparu sans statut final',
  neverStarted: 'worker jamais démarré',
  /** Écrite par launch.ts quand le spawn du worker échoue : préfixe, suivi de « : <message> ». */
  spawnFailed: "le worker n'a pas pu démarrer",
} as const;

const ORPHAN_CAUSE_SET: ReadonlySet<string> = new Set(Object.values(ORPHAN_CAUSES));

/** Vrai si le run a été clos par markOrphan : ECHEC avec l'une des causes d'ORPHAN_CAUSES. */
export function isOrphaned(meta: Pick<RunMeta, 'status' | 'cause'>): boolean {
  if (meta.status !== 'ECHEC' || typeof meta.cause !== 'string') return false;
  // spawnFailed porte le message de l'erreur de spawn après le préfixe : comparaison par préfixe pour celle-là seule.
  return ORPHAN_CAUSE_SET.has(meta.cause) || meta.cause.startsWith(`${ORPHAN_CAUSES.spawnFailed} : `);
}

export interface RunInvocation {
  argv: string[];
  cwd: string;
  detached: boolean;
}

/** Autorisation portée par une suite « Autoriser et continuer » (ADR-0015) : numéros accordés et refusés, outils accordés. */
export interface RunAuthorization {
  allowed: number[];
  refused: number[];
  tools: string[];
  at: string;
}

/**
 * Lien d'une cible d'envoi vers le run dont elle traite les questions (ADR-0031), écrit une fois par createRun : run
 * d'origine, empreinte de ses questions au moment de l'envoi, ids envoyés (1 à 20, uniques).
 */
export interface QuestionsFrom {
  runId: string;
  fingerprint: string;
  ids: string[];
}

/**
 * Geste automatique porté par une suite (ADR-0047) : écrit une fois par createRun, jamais modifié. `fingerprint` :
 * empreinte des questions ou des propositions du parent au moment du geste ; `ids` (réponses) ou `allowed` (autorisation).
 */
export interface RunAuto {
  geste: 'repondre' | 'autoriser';
  niveau: 'automatique';
  fingerprint: string;
  ids?: string[];
  allowed?: number[];
  at: string;
}

/** Ce que le worker a fait du geste automatique d'un run au niveau `automatique` (ADR-0047) ; écrit par le worker seul. */
export interface AutoFollowUp {
  at: string;
  outcome: 'lance' | 'refuse' | 'erreur';
  childRunId?: string;
  reason?: string;
}

/** Issue du départ d'un événement relevé par une sonde (#46, ADR-0052). */
export const DECLENCHEMENT_ISSUES = ['lance', 'doublon', 'refuse', 'erreur', 'invalide'] as const;
export type DeclenchementIssue = (typeof DECLENCHEMENT_ISSUES)[number];
/** Entrées de `declenchements` au plus (autant que d'événements d'un bloc). */
export const MAX_DECLENCHEMENTS = 50;

/**
 * Ce que le worker a fait d'un événement du bloc `evenements` d'une sonde (D292) ; écrit par le worker de la sonde seul.
 * `cle` : null quand la clé n'a pas pu se composer (issue `invalide`). `runId` : le run lancé, ou celui qui avait déjà la clé.
 */
export interface Declenchement {
  evenement: string;
  ref: string;
  cle: string | null;
  issue: DeclenchementIssue;
  runId?: string;
  raison?: string;
}

export interface RunMeta {
  /** 1 depuis ADR-0010 ; 0 pour un meta.json antérieur, sans le champ. */
  schemaVersion: number;
  id: string;
  actionId: string;
  provider: string;
  runner: Action['runner'];
  params: ParamValues;
  /** Instantané de l'action exécutée, arguments substitués. */
  action: Action;
  invocation: RunInvocation;
  status: RunStatus;
  cause: string | null;
  createdAt: string;
  /** Démarrage du runner, écrit par le worker quand il obtient sa place (ADR-0011) ; null tant qu'il attend. */
  startedAt: string | null;
  /** Premier refus de place : le run attend en file depuis cet instant ; null s'il a eu une place tout de suite. */
  queuedAt?: string | null;
  /** Machine qui a créé le run ; absent pour un run antérieur à ADR-0011, réputé local. */
  host?: string | null;
  endedAt: string | null;
  durationMs: number | null;
  exitCode: number | null;
  /** pid du worker détaché, écrit par le worker lui-même (ADR-0010). */
  pid: number | null;
  /** pid du process lancé par le runner (script, claude). */
  childPid: number | null;
  /** Coût propre du run : pour une suite, rapporté − rapporté du parent (ADR-0012). */
  costUsd: number | null;
  /** Coût total rapporté par claude (`total_cost_usd`), cumulé sur la session reprise ; absent avant 03-03. */
  reportedCostUsd?: number | null;
  /** Modèle de la session principale, lu dans `system/init` (ADR-0042) ; null avant #81, sans init ou hors forme. */
  model?: string | null;
  /** Coût propre par modèle, sous-agents compris (`result.modelUsage`, ADR-0042) ; différentiel pour une suite. */
  costByModel?: Record<string, number> | null;
  /** Coût par modèle rapporté par claude, cumulé sur la session reprise (référence d'une suite). */
  reportedCostByModel?: Record<string, number> | null;
  sessionId: string | null;
  /** Durée de démarrage de claude, du lancement à `system/init` (ADR-0058) ; absent avant, ou sans init. */
  bootMs?: number | null;
  /** Champs de lien (ADR-0012) : écrits par createRun seul, jamais modifiés ensuite. */
  parentRunId: string | null;
  /** Racine de la chaîne de suites : `parent.rootRunId ?? parent.id` ; null pour un run sans parent. */
  rootRunId?: string | null;
  /** Session reprise par `--resume` (= `action.resume` de l'instantané) ; null hors suite. */
  resumeSessionId?: string | null;
  /** Run relancé par Rejouer ; null sinon. */
  replayOf?: string | null;
  /** Écritures tentées par l'agent et refusées par les permissions (result.permission_denials). */
  permissionDenials: unknown[] | null;
  /** Fichiers produits pendant le run, d'après les globs outputs de l'action (R14). */
  outputs: string[] | null;
  /** Propositions du bloc `propositions` d'un CR A_VALIDER (ADR-0015), écrites par le worker ; null sinon et avant M3. */
  proposals?: Proposal[] | null;
  /** Raison pour laquelle un CR A_VALIDER n'a pas de propositions exploitables ; null sinon. */
  proposalsError?: string | null;
  /** Questions du CR (bloc `questions` ou motif `> **Q.**`, #29), écrites par le worker ; null si aucune ; absent = run antérieur à #29. */
  questions?: Question[] | null;
  /** Raison pour laquelle un bloc `questions` présent n'est pas exploitable ; null sinon. */
  questionsError?: string | null;
  /** Suite autorisée : ce que l'utilisateur a accordé, écrit par createRun seul ; null hors suite autorisée et avant M3. */
  authorization?: RunAuthorization | null;
  /** Étape de préparation (ADR-0019) : issue, durée, code de sortie, dossier ; écrit par le worker ; absent sans préparation. */
  prepare?: PrepareRecord | null;
  /** Sujet rattaché explicitement (ADR-0029), champ de lien écrit par createRun seul ; absent sans sujet. */
  subjectId?: string | null;
  /**
   * Pièces du sujet choisies au lancement (ADR-0045) : `pj:<nom>` ou `lien:<url>`, champ de lien écrit par createRun seul,
   * seulement s'il n'est pas vide. Donnée modifiable à la relecture : forme revérifiée, 50 au plus ; revalidée contre le sujet par le worker.
   */
  subjectPieces?: string[];
  /**
   * Pièces proposées par le bloc `pieces` du CR (ADR-0053), écrites par le worker pour une action qui fournit `pieces`
   * seulement ; absent sinon. Donnée modifiable : relue par `readProposedPieces`, null si la forme est mauvaise.
   */
  pieces?: Piece[] | null;
  /** Raison pour laquelle un bloc `pieces` présent n'est pas exploitable ; null sinon (ADR-0053). */
  piecesError?: string | null;
  /**
   * Ce que le bloc `releves` du CR a rangé dans `suivi.json` (ADR-0057), écrit par le worker pour une action qui fournit
   * `releves` seulement ; absent sinon. Donnée modifiable : relue par `readReleves`, null si la forme est mauvaise.
   */
  releves?: RelevesRecord | null;
  /** Cible d'un envoi de questions (ADR-0031), champ de lien écrit par createRun seul ; absent hors envoi. Mal formé à la relecture : null. */
  questionsFrom?: QuestionsFrom | null;
  /**
   * Modèle choisi au lancement (ADR-0042), écrit par createRun seul ; repris par Rejouer et les suites. Absent ou hors
   * liste à la relecture (donnée synchronisée) : null.
   */
  modelChoice?: ModelChoice | null;
  /** Ids que le livrable déclare traiter (bloc `traitees`), filtrés aux ids envoyés ; écrit par le worker, pour un run dont l'instantané déclare un paramètre `questions` seulement. */
  treatedQuestions?: TreatedItem[] | null;
  /** Raison pour laquelle un bloc `traitees` présent n'est pas exploitable ; null sinon. Même condition d'écriture. */
  treatedQuestionsError?: string | null;
  /** Suite lancée par un geste automatique (ADR-0047), champ de lien écrit par createRun seul ; absent sinon. Mal formé à la relecture : null. */
  auto?: RunAuto | null;
  /** Issue du geste automatique d'un run fini, écrite par son worker seulement si l'action est au niveau `automatique`. */
  autoFollowUp?: AutoFollowUp | null;
  /** Départ d'un déclencheur d'événement (#45, ADR-0050), champ de lien écrit par createRun seul ; absent sinon. Mal formé à la relecture : null. */
  declencheur?: RunTrigger | null;
  /** Départs d'une sonde d'événements (#46, ADR-0052), écrits par son worker seulement si l'instantané déclare `declenche` et que le bloc `evenements` existe. Relu : revalidé, sinon null. */
  declenchements?: Declenchement[] | null;
  /** Résumé du CR en une phrase (ligne RESUME, ADR-0048), écrit par le worker après la garde ; absent sans phrase. Relu : revalidé, sinon null. */
  resume?: string | null;
  /** Run rapatrié du cloud (#7, ADR-0056), champ de lien écrit par createRun seul ; absent de tout autre run. Mal formé à la relecture : null. */
  cloud?: RunCloud | null;
}

/** Dossier des runs : `IZY_OS_RUNS_DIR`, sinon `runsDir` de la configuration (ADR-0026), sinon `<racine>/runs`. */
export function runsDir(): string {
  const override = process.env.IZY_OS_RUNS_DIR;
  return override ? path.resolve(override) : currentConfig().values.runsDir;
}

/**
 * Dossier d'état du serveur (journal de débogage de la sonde du login) : `IZY_OS_STATE_DIR`, sinon `stateDir` de la
 * configuration, sinon `<racine>/state`. La variable est relue à chaque appel ; la configuration, une fois par process.
 */
export function stateDir(): string {
  const override = process.env.IZY_OS_STATE_DIR;
  return override ? path.resolve(override) : currentConfig().values.stateDir;
}

export function runPath(id: string, file?: string): string {
  return file ? path.join(runsDir(), id, file) : path.join(runsDir(), id);
}

/**
 * Forme acceptable d'un id de run avant toute résolution : un nom de dossier seul (ni séparateur, ni `:`, ni
 * caractère de contrôle, ni `..`, ni point initial), 200 caractères au plus. Partagée par le serveur (route Stop,
 * ingestion), `izy-os stop` et le front : définie dans le contrat (ADR-0060).
 */
export { isRunIdShape };

const pad = (value: number, length = 2) => String(value).padStart(length, '0');

/** AAAAMMJJ-HHmmss-<action>-<4 hex>, en heure locale : triable par date. */
export function newRunId(actionId: string, date = new Date()): string {
  const day = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`;
  const time = `${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
  return `${day}-${time}-${actionId}-${randomBytes(2).toString('hex')}`;
}

function sleepSync(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/** Écrit dans un fichier temporaire puis renomme : un lecteur ne voit jamais un fichier à moitié écrit. */
export function writeTextAtomic(file: string, text: string): void {
  const temp = `${file}.${process.pid}.tmp`;
  for (let attempt = 1; ; attempt++) {
    try {
      writeFileSync(temp, text, 'utf8');
      renameSync(temp, file);
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      // OneDrive ou un lecteur peut tenir le fichier ouvert un instant.
      if (attempt < WRITE_ATTEMPTS && (code === 'EPERM' || code === 'EBUSY' || code === 'EACCES')) {
        sleepSync(WRITE_RETRY_MS);
        continue;
      }
      rmSync(temp, { force: true });
      throw error;
    }
  }
}

export function writeJsonAtomic(file: string, data: unknown): void {
  writeTextAtomic(file, JSON.stringify(data, null, 2) + '\n');
}

/** Liens d'un nouveau run : relance (Rejouer) ou suite (Continuer), ADR-0012. */
export interface RunLink {
  replayOf?: string | null;
  parentRunId?: string | null;
  rootRunId?: string | null;
  /** Suite autorisée (lot D) : copiée telle quelle dans meta.json. */
  authorization?: RunAuthorization | null;
  /** Sujet rattaché (ADR-0029) : validé par l'appelant (CLI) ; aucune clé écrite sans sujet. */
  subjectId?: string | null;
  /** Pièces choisies (ADR-0045) : validées par le CLI ; aucune clé écrite si la liste est vide. */
  subjectPieces?: string[];
  /** Cible d'un envoi de questions (ADR-0031) : composé par le CLI ; aucune clé écrite hors envoi. */
  questionsFrom?: QuestionsFrom | null;
  /** Modèle choisi au lancement (ADR-0042) : validé par le CLI ; aucune clé écrite sans choix. */
  modelChoice?: ModelChoice | null;
  /** Geste automatique (ADR-0047) : composé par `continue --auto` ; aucune clé écrite hors geste automatique. */
  auto?: RunAuto | null;
  /** Départ d'un déclencheur d'événement (ADR-0050) : composé par `izy-os run --declencheur` sous le verrou ; aucune clé écrite sinon. */
  declencheur?: RunTrigger | null;
  /** Run rapatrié du cloud (ADR-0056) : composé par `izy-os run --depot | --passage` ; aucune clé écrite sinon. */
  cloud?: RunCloud | null;
}

/**
 * Crée runs/<id>/ et son meta.json en EN_COURS. Seul écrivain des champs de lien ; `resumeSessionId` vient de
 * l'instantané (`resume`), jamais d'un argument séparé.
 */
export function createRun(action: Action, params: ParamValues, invocation: RunInvocation, link: RunLink = {}, now: number = Date.now()): RunMeta {
  const resume = action.runner === 'claude' ? (action as ClaudeSnapshot).resume ?? null : null;
  mkdirSync(runsDir(), { recursive: true });
  for (let attempt = 1; ; attempt++) {
    const id = newRunId(action.id, new Date(now));
    // Défense en profondeur : un id d'action venu d'un instantané (meta.json synchronisé) ne sort jamais de runs/.
    if (!isRunIdShape(id) || !ID_PATTERN.test(action.id)) throw new Error(`id d’action invalide : ${JSON.stringify(action.id.slice(0, 80))}`);
    try {
      mkdirSync(runPath(id));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST' && attempt < 5) continue;
      throw error;
    }
    const meta: RunMeta = {
      schemaVersion: META_SCHEMA_VERSION,
      id, actionId: action.id, provider: action.provider, runner: action.runner, params, action, invocation,
      status: 'EN_COURS', cause: null,
      createdAt: new Date(now).toISOString(), startedAt: null, queuedAt: null, host: hostname(),
      endedAt: null, durationMs: null, exitCode: null,
      pid: null, childPid: null, costUsd: null, reportedCostUsd: null, sessionId: null,
      parentRunId: link.parentRunId ?? null, rootRunId: link.rootRunId ?? null, resumeSessionId: resume,
      replayOf: link.replayOf ?? null,
      permissionDenials: null, outputs: null,
      proposals: null, proposalsError: null, authorization: link.authorization ?? null,
      ...(link.subjectId ? { subjectId: link.subjectId } : {}),
      ...(link.subjectPieces !== undefined && link.subjectPieces.length > 0 ? { subjectPieces: [...link.subjectPieces] } : {}),
      ...(link.questionsFrom ? { questionsFrom: link.questionsFrom } : {}),
      ...(link.modelChoice ? { modelChoice: link.modelChoice } : {}),
      ...(link.auto ? { auto: link.auto } : {}),
      ...(link.declencheur ? { declencheur: link.declencheur } : {}),
      ...(link.cloud ? { cloud: link.cloud } : {}),
    };
    // Les racines déclarées ne sont jamais écrites dans l'instantané : relues, elles ne fourniraient aucune racine (ADR-0015, la
    // garde lit le registre courant), et meta.json reste identique à l'octet à celui d'avant #250.
    const { outputRoots: _roots, ...snapshotRest } = action;
    writeJsonAtomic(runPath(id, 'meta.json'), { ...meta, action: snapshotRest });
    // Présent même si le run n'écrit rien : un run a toujours ses trois fichiers (R12).
    writeFileSync(runPath(id, 'transcript.jsonl'), '', 'utf8');
    return meta;
  }
}

export function readMeta(id: string): RunMeta {
  return JSON.parse(readFileSync(runPath(id, 'meta.json'), 'utf8')) as RunMeta;
}

const RUN_STATUSES: readonly string[] = [...VERDICTS, ...TECHNICAL_STATES];


const text = (value: unknown): string | null => (typeof value === 'string' ? value : null);
/** Chaîne coupée à `max` caractères (sans casser une paire de substituts), sinon null : une donnée relue reste bornée. */
const boundedText = (value: unknown, max: number): string | null => {
  const result = text(value);
  if (result === null || result.length <= max) return result;
  const code = result.charCodeAt(max - 1);
  return result.slice(0, code >= 0xd800 && code <= 0xdbff ? max - 1 : max);
};
/** Proposition de forme valide (champs du type `Proposal`) : la lecture d'un meta.json synchronisé reste défensive. */
function isProposal(value: unknown): value is Proposal {
  return isRecord(value) && typeof value.n === 'number' && Number.isInteger(value.n) && typeof value.tool === 'string'
    && typeof value.target === 'string' && typeof value.preview === 'string' && typeof value.previewTruncated === 'boolean'
    && (value.issue === null || typeof value.issue === 'string');
}

const numberList = (value: unknown): value is number[] => Array.isArray(value) && value.every((item) => typeof item === 'number' && Number.isInteger(item));
const stringList = (value: unknown): value is string[] => Array.isArray(value) && value.every((item) => typeof item === 'string');

function readAuthorization(value: unknown): RunAuthorization | null {
  if (!isRecord(value) || !numberList(value.allowed) || !numberList(value.refused) || !stringList(value.tools) || typeof value.at !== 'string') return null;
  return { allowed: value.allowed, refused: value.refused, tools: value.tools, at: value.at };
}

/**
 * Champ `questionsFrom` d'un meta.json relu (donnée synchronisée, donc modifiable) : `runId` au format d'un id de run,
 * `fingerprint` de 64 hexadécimaux minuscules, `ids` 1 à 20 ids uniques au motif d'un id de question, hors noms réservés.
 * `null` si la forme est mauvaise.
 */
export function readQuestionsFrom(raw: unknown): QuestionsFrom | null {
  if (!isRecord(raw)) return null;
  const { runId, fingerprint, ids } = raw;
  if (typeof runId !== 'string' || !isRunIdShape(runId)) return null;
  if (typeof fingerprint !== 'string' || !FINGERPRINT_PATTERN.test(fingerprint)) return null;
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > MAX_QUESTIONS) return null;
  const seen = new Set<string>();
  for (const id of ids) {
    if (typeof id !== 'string' || !QUESTION_ID_PATTERN.test(id) || RESERVED_QUESTION_IDS.includes(id) || seen.has(id)) return null;
    seen.add(id);
  }
  return { runId, fingerprint, ids: [...ids] as string[] };
}

const finite = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);

/** Complète un meta.json lu tel quel : champs absents à null (ou valeur neutre), champs inconnus non repris. */
function fillMeta(raw: Record<string, unknown>): RunMeta {
  const id = text(raw.id) ?? '';
  const actionId = text(raw.actionId) ?? '';
  const snapshot = isRecord(raw.action) ? raw.action : null;
  const provider = text(raw.provider) ?? text(snapshot?.provider) ?? '';
  const runner = (text(raw.runner) ?? text(snapshot?.runner) ?? 'script') as Action['runner'];
  const action = (snapshot ?? {
    id: actionId, label: actionId, provider, runner, cwd: '', params: [], timeoutMs: 0, allowedTools: [], outputs: [], outputRoots: [],
    source: { file: '', line: 0 },
  }) as unknown as Action;
  const invocation = isRecord(raw.invocation)
    ? (raw.invocation as unknown as RunInvocation)
    : { argv: [], cwd: '', detached: false };
  return {
    schemaVersion: finite(raw.schemaVersion) ?? 0,
    id, actionId, provider, runner,
    params: isRecord(raw.params) ? (raw.params as ParamValues) : {},
    action, invocation,
    status: (RUN_STATUSES.includes(raw.status as string) ? raw.status : 'INCONNU') as RunStatus,
    cause: text(raw.cause),
    createdAt: text(raw.createdAt) ?? '',
    startedAt: text(raw.startedAt),
    queuedAt: text(raw.queuedAt),
    host: text(raw.host),
    endedAt: text(raw.endedAt),
    durationMs: finite(raw.durationMs),
    exitCode: finite(raw.exitCode),
    pid: finite(raw.pid),
    childPid: finite(raw.childPid),
    costUsd: finite(raw.costUsd),
    reportedCostUsd: finite(raw.reportedCostUsd),
    // Relus d'une donnée synchronisée : forme revérifiée, sinon null (ADR-0042). Absents (script, run d'avant #81) : rien
    // n'est ajouté, un meta.json réécrit garde ses clés.
    ...(Object.hasOwn(raw, 'model') && { model: isModelId(raw.model) ? raw.model : null }),
    ...(Object.hasOwn(raw, 'costByModel') && { costByModel: readCostByModel(raw.costByModel) }),
    ...(Object.hasOwn(raw, 'reportedCostByModel') && { reportedCostByModel: readCostByModel(raw.reportedCostByModel) }),
    sessionId: text(raw.sessionId),
    parentRunId: text(raw.parentRunId),
    rootRunId: text(raw.rootRunId),
    resumeSessionId: text(raw.resumeSessionId),
    replayOf: text(raw.replayOf),
    permissionDenials: Array.isArray(raw.permissionDenials) ? raw.permissionDenials : null,
    outputs: Array.isArray(raw.outputs) ? raw.outputs.filter((item): item is string => typeof item === 'string') : null,
    proposals: Array.isArray(raw.proposals) && raw.proposals.every(isProposal) ? raw.proposals : null,
    proposalsError: text(raw.proposalsError),
    // Clé absente = run antérieur à #29 (le détail relit alors le CR). Valeur reprise telle quelle : `questionsView` la revalide.
    ...(Object.hasOwn(raw, 'questions') && { questions: raw.questions as Question[] | null, questionsError: text(raw.questionsError) }),
    authorization: readAuthorization(raw.authorization),
    // Champs d'un envoi de questions (ADR-0031) : écrits seulement s'ils existent (un run ordinaire garde son meta.json).
    ...(Object.hasOwn(raw, 'questionsFrom') && { questionsFrom: readQuestionsFrom(raw.questionsFrom) }),
    ...(Object.hasOwn(raw, 'treatedQuestions') && { treatedQuestions: readTreated(raw.treatedQuestions) }),
    ...(Object.hasOwn(raw, 'treatedQuestionsError') && { treatedQuestionsError: boundedText(raw.treatedQuestionsError, 300) }),
    ...(raw.prepare !== undefined && { prepare: readPrepareRecord(raw.prepare) }),
    // Démarrage de claude (ADR-0058) : écrit au premier `system/init`, absent sinon ; valeur hors forme = null.
    ...(Object.hasOwn(raw, 'bootMs') && { bootMs: finite(raw.bootMs) !== null && (raw.bootMs as number) >= 0 ? raw.bootMs as number : null }),
    // Absent = run sans sujet ; valeur hors motif (donnée synchronisée) = null.
    ...(Object.hasOwn(raw, 'subjectId') && { subjectId: typeof raw.subjectId === 'string' && SUBJECT_ID_PATTERN.test(raw.subjectId) ? raw.subjectId : null }),
    // Pièces proposées (ADR-0053) : absentes hors action `fournit: pieces` ; forme revérifiée, sinon null.
    ...(Object.hasOwn(raw, 'pieces') && { pieces: readProposedPieces(raw.pieces), piecesError: boundedText(raw.piecesError, 300) }),
    // Relevés rangés (ADR-0057) : absents hors action `fournit: releves` ; forme revérifiée, sinon null.
    ...(Object.hasOwn(raw, 'releves') && { releves: readReleves(raw.releves) }),
    // Absent = aucune pièce choisie ; liste relue, forme revérifiée (ADR-0045, ADR-0015).
    ...(Object.hasOwn(raw, 'subjectPieces') && { subjectPieces: readPieces(raw.subjectPieces) }),
    // Absent = aucun choix au lancement ; liste fermée revérifiée, la valeur repart en `--modele` au Rejouer (ADR-0015).
    ...(Object.hasOwn(raw, 'modelChoice') && { modelChoice: isModelChoice(raw.modelChoice) ? raw.modelChoice : null }),
    // Échelle d'autonomie (ADR-0047) : absents hors geste automatique ; forme revérifiée, sinon null.
    ...(Object.hasOwn(raw, 'auto') && { auto: readRunAuto(raw.auto) }),
    ...(Object.hasOwn(raw, 'autoFollowUp') && { autoFollowUp: readAutoFollowUp(raw.autoFollowUp) }),
    // Départ d'un déclencheur (ADR-0050) : absent hors déclencheur ; présent mais mal formé = null (compte dans le plafond).
    ...(Object.hasOwn(raw, 'declencheur') && { declencheur: readRunTrigger(raw.declencheur) }),
    // Départs d'une sonde (ADR-0052) : absent hors sonde ; mal formé = null.
    ...(Object.hasOwn(raw, 'declenchements') && { declenchements: readDeclenchements(raw.declenchements) }),
    // Résumé (ADR-0048) : donnée synchronisée, donc modifiable ; repassé par la garde, sinon null.
    ...(Object.hasOwn(raw, 'resume') && { resume: parseResume(raw.resume).resume ?? null }),
    // Run rapatrié (ADR-0056) : absent hors rapatriement ; mal formé = null.
    ...(Object.hasOwn(raw, 'cloud') && { cloud: readRunCloud(raw.cloud) }),
  };
}

const ISO_TEXT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/;
const isIsoText = (value: unknown): value is string => typeof value === 'string' && ISO_TEXT.test(value) && !Number.isNaN(Date.parse(value));

/** Champ `auto` d'un meta.json relu (donnée synchronisée) : forme stricte, sinon null. */
export function readRunAuto(raw: unknown): RunAuto | null {
  if (!isRecord(raw)) return null;
  const { geste, niveau, fingerprint, ids, allowed, at } = raw;
  if ((geste !== 'repondre' && geste !== 'autoriser') || niveau !== 'automatique') return null;
  if (typeof fingerprint !== 'string' || !FINGERPRINT_PATTERN.test(fingerprint) || !isIsoText(at)) return null;
  const auto: RunAuto = { geste, niveau, fingerprint, at };
  if (geste === 'repondre') {
    if (!Array.isArray(ids) || ids.length === 0 || ids.length > MAX_QUESTIONS) return null;
    if (!ids.every((id) => typeof id === 'string' && QUESTION_ID_PATTERN.test(id) && !RESERVED_QUESTION_IDS.includes(id))) return null;
    if (allowed !== undefined) return null;
    auto.ids = [...ids] as string[];
  } else {
    if (!numberList(allowed) || allowed.length === 0 || allowed.length > 20 || allowed.some((n) => n < 1 || n > 99)) return null;
    if (ids !== undefined) return null;
    auto.allowed = [...allowed];
  }
  return auto;
}

const FOLLOW_UP_OUTCOMES: readonly string[] = ['lance', 'refuse', 'erreur'];

/** Champ `autoFollowUp` relu : forme stricte, raison bornée à 300 caractères, sinon null. */
export function readAutoFollowUp(raw: unknown): AutoFollowUp | null {
  if (!isRecord(raw) || !isIsoText(raw.at) || typeof raw.outcome !== 'string' || !FOLLOW_UP_OUTCOMES.includes(raw.outcome)) return null;
  const follow: AutoFollowUp = { at: raw.at, outcome: raw.outcome as AutoFollowUp['outcome'] };
  if (raw.childRunId !== undefined) {
    if (typeof raw.childRunId !== 'string' || !isRunIdShape(raw.childRunId)) return null;
    follow.childRunId = raw.childRunId;
  }
  if (raw.reason !== undefined) {
    const reason = boundedText(raw.reason, 300);
    if (reason === null) return null;
    follow.reason = reason;
  }
  return follow;
}

/** Champ `declenchements` relu (donnée synchronisée) : liste de 50 entrées au plus, chacune de forme stricte ; une seule mal formée ou un autre type : null. */
export function readDeclenchements(raw: unknown): Declenchement[] | null {
  if (!Array.isArray(raw) || raw.length > MAX_DECLENCHEMENTS) return null;
  const list: Declenchement[] = [];
  for (const item of raw) {
    if (!isRecord(item)) return null;
    const { evenement, ref, cle, issue, runId, raison } = item;
    if (typeof evenement !== 'string' || !EVENT_TYPE_PATTERN.test(evenement)) return null;
    if (typeof ref !== 'string' || !EVENT_REF_PATTERN.test(ref)) return null;
    if (cle !== null && (typeof cle !== 'string' || !KEY_PATTERN.test(cle))) return null;
    if (typeof issue !== 'string' || !(DECLENCHEMENT_ISSUES as readonly string[]).includes(issue)) return null;
    const entry: Declenchement = { evenement, ref, cle, issue: issue as DeclenchementIssue };
    if (runId !== undefined) {
      if (typeof runId !== 'string' || !isRunIdShape(runId)) return null;
      entry.runId = runId;
    }
    if (raison !== undefined) {
      const text = boundedText(raison, 300);
      if (text === null) return null;
      entry.raison = text;
    }
    list.push(entry);
  }
  return list;
}

const PREPARE_STATUSES: readonly string[] = ['OK', 'PANNE', 'ARRETE'];

/** Champ `prepare` d'un meta.json lu tel quel : forme vérifiée, sinon null (donnée synchronisée, donc modifiable). */
function readPrepareRecord(value: unknown): PrepareRecord | null {
  if (!isRecord(value) || !PREPARE_STATUSES.includes(value.status as string) || typeof value.dir !== 'string') return null;
  return {
    status: value.status as PrepareRecord['status'],
    cause: text(value.cause),
    startedAt: text(value.startedAt) ?? '',
    endedAt: text(value.endedAt) ?? '',
    durationMs: finite(value.durationMs) ?? 0,
    exitCode: finite(value.exitCode),
    timedOut: value.timedOut === true,
    dir: value.dir,
  };
}

/**
 * Meta complet à partir d'un meta.json lu tel quel (schéma M0 compris), ou null s'il manque
 * id, actionId, status ou createdAt, ou si status n'est pas un statut de l'ADR-0005.
 */
export function normalizeMeta(raw: unknown): RunMeta | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.id !== 'string' || raw.id === '') return null;
  if (typeof raw.actionId !== 'string' || raw.actionId === '') return null;
  if (typeof raw.status !== 'string' || !RUN_STATUSES.includes(raw.status)) return null;
  if (typeof raw.createdAt !== 'string' || Number.isNaN(Date.parse(raw.createdAt))) return null;
  const meta = fillMeta(raw);
  // Run d'avant #51 : servi sous le fournisseur actuel de l'OS ; le fichier n'est pas réécrit (D485).
  return meta.provider === LEGACY_OS_PROVIDER ? { ...meta, provider: OS_PROVIDER } : meta;
}

/** Meta complété sans perdre de champ inconnu : sert aux écritures sur un meta.json antérieur. */
function completeMeta(raw: unknown): RunMeta {
  const record = isRecord(raw) ? raw : {};
  return { ...record, ...fillMeta(record) };
}

export function updateMeta(id: string, patch: Partial<RunMeta>): RunMeta {
  const meta = { ...readMeta(id), ...patch };
  writeJsonAtomic(runPath(id, 'meta.json'), meta);
  return meta;
}

/**
 * Mise à jour intermédiaire du worker (pid, place, file, childPid, session) : relit meta.json juste avant d'écrire et
 * n'écrit rien s'il est devenu final (clos par markOrphan), pour ne jamais ramener un run en EN_COURS. Rend null alors.
 */
export function updateMetaUnlessFinal(id: string, patch: Partial<RunMeta>): RunMeta | null {
  const current = readMeta(id);
  if (isFinal(current.status)) return null;
  const meta = { ...current, ...patch };
  writeJsonAtomic(runPath(id, 'meta.json'), meta);
  return meta;
}

/** Ligne de transcript : texte brut d'un flux, ou événement stream-json de claude. */
export type TranscriptEvent =
  | { stream: 'stdout' | 'stderr' | 'system'; line: string }
  | { stream: 'claude'; event: unknown };

export function appendTranscript(id: string, event: TranscriptEvent): void {
  appendFileSync(runPath(id, 'transcript.jsonl'), JSON.stringify({ t: new Date().toISOString(), ...event }) + '\n', 'utf8');
}

/** Ligne `system` au transcript qui ne lève jamais : un transcript indisponible n'empêche pas le run de finir. */
export function appendSystemNote(id: string, line: string): void {
  try {
    appendTranscript(id, { stream: 'system', line });
  } catch {
    // Transcript indisponible : rien de plus à faire.
  }
}

/**
 * Paramètres écrits au frontmatter de report.md (ADR-0031) : la valeur du paramètre `questions` d'une cible (jusqu'à
 * 64 Ko, déjà dans meta.json et dans la consigne) devient « <n> question(s) de <id d'origine> » ; une suite, qui n'a
 * pas le lien, « questions d'un autre run ». Tout autre run : `params` inchangé, le CR reste identique à l'octet.
 */
function reportParams(meta: Pick<RunMeta, 'params' | 'action' | 'questionsFrom'>): ParamValues {
  const declared = Array.isArray(meta.action?.params) ? questionsParamOf(meta.action) : null;
  if (declared === null || !Object.hasOwn(meta.params, declared.name)) return meta.params;
  const from = readQuestionsFrom(meta.questionsFrom);
  return { ...meta.params, [declared.name]: from === null ? 'questions d\'un autre run' : `${from.ids.length} question(s) de ${from.runId}` };
}

/**
 * Termine un run : report.md d'abord, puis le statut final dans meta.json (un lecteur qui voit le statut trouve le CR).
 * `extra` complète meta.json (coût, session, refus, fichiers produits) ; les sections annexes du CR en découlent.
 */
export function finishRun(
  id: string,
  result: { status: RunStatus; cause: string | null; exitCode?: number | null },
  body: string,
  extra: Partial<Pick<RunMeta, 'costUsd' | 'reportedCostUsd' | 'costByModel' | 'reportedCostByModel' | 'sessionId' | 'permissionDenials' | 'outputs' | 'proposals' | 'proposalsError' | 'questions' | 'questionsError' | 'pieces' | 'piecesError' | 'releves' | 'treatedQuestions' | 'treatedQuestionsError' | 'resume'>> = {},
  options: { runnerLaunched?: boolean } = {},
): RunMeta {
  const current = { ...completeMeta(readMeta(id)), ...extra };
  const endedAt = new Date();
  // La durée est celle du runner : un run jamais démarré (arrêté ou expiré en file, orphelin) n'en a pas, ni un run
  // qui avait sa place mais dont le runner n'a pas été lancé (Stop entre la prise de place et le spawn).
  const start = current.startedAt && options.runnerLaunched !== false ? Date.parse(current.startedAt) : Number.NaN;
  const final: RunMeta = {
    ...current,
    status: result.status,
    cause: result.cause,
    exitCode: result.exitCode ?? current.exitCode,
    endedAt: endedAt.toISOString(),
    durationMs: Number.isNaN(start) ? null : endedAt.getTime() - start,
  };
  const appendix = appendixSections(final);
  writeTextAtomic(runPath(id, 'report.md'), renderReport({ ...final, params: reportParams(final) }, appendix ? `${body.trimEnd()}\n\n${appendix}` : body));
  writeJsonAtomic(runPath(id, 'meta.json'), final);
  return final;
}

export function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM : le process existe mais appartient à un autre contexte.
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/** Heure de démarrage du système, sur l'horloge réelle : jamais déduite d'un `now` injecté (ADR-0010). */
export function bootTime(): number {
  return Date.now() - uptime() * 1000;
}

/** Le run vient-il d'une autre machine (runs/ synchronisé par OneDrive) ? Un run sans `host` est local. */
export function isForeignHost(meta: Pick<RunMeta, 'host'>, host = hostname()): boolean {
  return typeof meta.host === 'string' && meta.host !== '' && meta.host.toLowerCase() !== host.toLowerCase();
}

/**
 * Marque ECHEC un run EN_COURS dont le worker a disparu, n'a jamais démarré, a commencé avant le boot (après un
 * redémarrage, le pid a pu être réattribué : il ne prouve plus rien), ou ne donne plus de nouvelles au-delà de son
 * délai (actif : timeoutMs + 2 min ; en file : attente maximale + 2 min), même pid vivant (ADR-0011).
 * Ordre : final → rendu ; autre machine → rendu ; boot ; délai (actif puis en file) ; pid ; grâce.
 */
export function markOrphan(
  id: string,
  now = Date.now(),
  boot = bootTime(),
  options: { host?: string; queueMaxWaitMs?: number } = {},
): RunMeta {
  const meta = readMeta(id);
  if (isFinal(meta.status)) return meta;
  // Un pid d'une autre machine ne prouve rien ici : son run n'est jamais jugé.
  if (isForeignHost(meta, options.host)) return meta;
  // Règle du boot d'abord : elle couvre les deux branches, pid présent ou absent.
  if (Date.parse(meta.startedAt ?? meta.createdAt) < boot - BOOT_MARGIN_MS) {
    const cause = ORPHAN_CAUSES.boot;
    return finishRun(id, { status: 'ECHEC', cause }, `Run en échec : ${cause}.`);
  }
  // Règles du délai : un worker vivant aurait déjà tué son runner (actif) ou expiré son attente (en file).
  // Délai de la préparation compris (ADR-0019) : startedAt est posé avant elle.
  const timeoutMs = runBudgetMs(meta.action);
  const hasPid = meta.pid !== null && meta.pid !== undefined;
  let lateCause: string | null = null;
  let lateBody = '';
  if (meta.startedAt && timeoutMs !== null) {
    if (now > Date.parse(meta.startedAt) + timeoutMs + LIVENESS_MARGIN_MS) {
      lateCause = ORPHAN_CAUSES.late;
      lateBody = `Run en échec : ${lateCause} (délai de ${formatDuration(timeoutMs)} plus 2 min dépassé).`;
    }
  } else if (!meta.startedAt && hasPid) {
    const maxWait = options.queueMaxWaitMs ?? queueMaxWaitMs();
    if (now > Date.parse(meta.createdAt) + maxWait + LIVENESS_MARGIN_MS) {
      lateCause = ORPHAN_CAUSES.lateQueued;
      lateBody = `Run en échec : ${lateCause} (attente maximale de ${formatDuration(maxWait)} plus 2 min dépassée).`;
    }
  }
  if (lateCause) {
    // Le worker a pu écrire son statut final entre les deux lectures.
    const latest = readMeta(id);
    if (isFinal(latest.status)) return latest;
    return finishRun(id, { status: 'ECHEC', cause: lateCause }, lateBody);
  }
  if (meta.pid !== null && meta.pid !== undefined) {
    if (isAlive(meta.pid)) return meta;
    // Le worker a pu écrire son statut final entre les deux lectures.
    const latest = readMeta(id);
    if (isFinal(latest.status)) return latest;
    const cause = ORPHAN_CAUSES.gone;
    return finishRun(id, { status: 'ECHEC', cause }, `Run en échec : ${cause} (pid ${meta.pid}).`);
  }
  if (now - Date.parse(meta.createdAt) > WORKER_START_GRACE_MS) {
    const cause = ORPHAN_CAUSES.neverStarted;
    return finishRun(id, { status: 'ECHEC', cause }, `Run en échec : ${cause}.`);
  }
  return meta;
}

/** Demande d'arrêt d'un run, à part de meta.json (ADR-0010, ADR-0011) : `runs/<id>/stop.request`. */
export const STOP_FILE = 'stop.request';

/** Auteur d'une demande d'arrêt ; `inconnu` pour un fichier vide ou illisible. */
export type StopRequester = 'dashboard' | 'terminal' | 'inconnu';

export interface StopRequest {
  requestedAt: string;
  by: StopRequester;
}

/**
 * Crée stop.request en exclusif (`wx`), en un seul `writeSync` : fichier d'intention à écriture unique, jamais
 * réécrit. `'exists'` si une demande existe déjà (fichier inchangé). Dossier du run absent → exception : l'appelant
 * a validé l'id et vérifié le run avant.
 */
export function requestStop(id: string, by: Exclude<StopRequester, 'inconnu'>): 'created' | 'exists' {
  let fd: number;
  try {
    fd = openSync(runPath(id, STOP_FILE), 'wx');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') return 'exists';
    throw error;
  }
  try {
    const request: StopRequest = { requestedAt: new Date().toISOString(), by };
    writeSync(fd, JSON.stringify(request) + '\n');
  } finally {
    closeSync(fd);
  }
  return 'created';
}

/**
 * Lit stop.request sans jamais lever : absent → null ; vide, tronqué ou momentanément illisible (création `wx` pas
 * encore suivie de son contenu, EBUSY) → demande d'arrêt d'auteur inconnu, datée du mtime (ou de maintenant).
 * Le worker décide sur la présence du fichier ; le contenu n'enrichit que la cause.
 */
export function readStopRequest(id: string): StopRequest | null {
  const file = runPath(id, STOP_FILE);
  let mtime: number;
  try {
    mtime = statSync(file).mtimeMs;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    return { requestedAt: new Date().toISOString(), by: 'inconnu' };
  }
  const fallback: StopRequest = { requestedAt: new Date(mtime).toISOString(), by: 'inconnu' };
  try {
    const raw: unknown = JSON.parse(readFileSync(file, 'utf8').replace(/^﻿/, ''));
    if (!isRecord(raw)) return fallback;
    const at = text(raw.requestedAt);
    const by = raw.by === 'dashboard' || raw.by === 'terminal' ? raw.by : 'inconnu';
    return { requestedAt: at !== null && !Number.isNaN(Date.parse(at)) ? at : fallback.requestedAt, by };
  } catch {
    return fallback;
  }
}

/**
 * Marques posées par le serveur, à part de meta.json (ADR-0010). Un run sans marks.json est non lu.
 * Les champs inconnus (notifiedAt en M5, décision en M3) sont conservés tels quels.
 */
export interface RunMarks {
  readAt: string | null;
  [key: string]: unknown;
}

/** Parse le contenu de marks.json en gardant tous ses champs ; un readAt qui n'est pas une date texte donne null. */
export function parseMarks(raw: unknown): RunMarks {
  return isRecord(raw) ? { ...raw, readAt: text(raw.readAt) } : { readAt: null };
}

/**
 * Lecture stricte de marks.json : null si absent, exception s'il est illisible ou n'est pas un objet JSON
 * (une écriture ne doit pas écraser un fichier qu'on n'a pas su lire).
 */
export function loadMarks(id: string): RunMarks | null {
  let content: string;
  try {
    content = readFileSync(runPath(id, 'marks.json'), 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
  const raw: unknown = JSON.parse(stripBom(content));
  if (!isRecord(raw)) throw new Error('marks.json n’est pas un objet JSON');
  return parseMarks(raw);
}

/** Ne lève jamais : fichier absent ou illisible → non lu. */
export function readMarks(id: string): RunMarks {
  try {
    return loadMarks(id) ?? { readAt: null };
  } catch {
    return { readAt: null };
  }
}

/** Écrit marks.json ; le serveur en est le seul écrivain, par MarksStore (src/server/marks.ts). */
export function writeMarks(id: string, marks: RunMarks): void {
  writeJsonAtomic(runPath(id, 'marks.json'), marks);
}
