// Lancement d'un run depuis le serveur : toujours par le CLI (`agenticos run … --detach`, ou `continue` pour une suite),
// jamais par un runner (ADR-0002, ADR-0012). La consigne d'une suite passe par l'entrée standard, jamais en argument.
// Aucun shell : node par son chemin absolu, arguments en tableau ; la sortie du CLI se traduit en réponse HTTP (ADR-0009).

import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import path from 'node:path';
import type { Readable } from 'node:stream';
import type { ModelChoice } from '../runs/model.ts';
import type { ParamValues } from '../runs/params.ts';
import type { Frequency } from '../schedule/models.ts';
import { AGENTICOS_ROOT } from '../runs/store.ts';

export const CLI_PATH = path.join(AGENTICOS_ROOT, 'src', 'cli.ts');
/** Au-delà, le CLI est tué ; le worker détaché, lui, survit. */
export const LAUNCH_TIMEOUT_MS = 30_000;
/** `agenticos schedule` relit le Planificateur (5 s par lecture, trois lectures pour une reprise) et écrit : délai plus large. */
export const SCHEDULE_LAUNCH_TIMEOUT_MS = 120_000;
/** Borne de lecture de stdout et de stderr, chacun. */
export const MAX_OUTPUT_BYTES = 64 * 1024;
/** Message d'usage du CLI renvoyé au client : premier paragraphe de stderr, 1 Ko au plus. */
export const MAX_ERROR_BYTES = 1024;
/** Windows borne la ligne de commande à 32 767 caractères ; marge pour l'échappement de libuv. */
export const MAX_COMMAND_LINE = 30_000;
/** Après un kill, `close` peut tarder si un descendant tient un tube : la décision part quand même. */
const KILL_GRACE_MS = 2_000;

const RUN_LINE = /^Run (\S+)/m;
/** Doublon refusé par le CLI (code 4, ADR-0011) : id du run qui tourne déjà. */
const DUPLICATE_LINE = /^Doublon (\S+)/m;
/** Préfixe du refus motivé de `continue --allow` (code 2, stderr). */
export const AUTHORIZE_REFUSAL = 'Autoriser impossible : ';
/** Préfixe du refus de précondition de `run --questions-from` (code 2, stderr). */
export const SEND_REFUSAL = 'Envoi impossible : ';
/** Début d'un refus du CLI portant sur `--piece` (src/subjects/attachments.ts, src/cli.ts) : le serveur l'étiquette `pieces` (ADR-0045). */
export const PIECES_REFUSAL = '--piece : ';

export interface RunLaunchRequest {
  command?: 'run';
  actionId: string;
  /** Valeurs telles que reçues : le CLI les résout lui-même (défauts, chemins depuis la racine d'AgenticOS). */
  params: ParamValues;
  /** Registre chargé par le serveur ; jamais choisi par la requête. */
  registryFile: string;
  /** Rejouer : id du run relancé, transmis en `--replay-of`. */
  replayOf?: string;
  /** Sujet rattaché explicitement (ADR-0029), transmis en `--sujet` ; validé par le serveur, revalidé par le CLI qui fait foi. */
  subjectId?: string;
  /** Pièces du sujet choisies (ADR-0045), transmises en `--piece=<entrée>` collé ; forme validée par le serveur, existence par le CLI. */
  pieces?: string[];
  /** Modèle choisi au lancement ou repris par Rejouer (ADR-0042), transmis en `--modele` ; liste fermée revérifiée par le CLI. */
  model?: ModelChoice;
}

/** Continuer (ADR-0012) : `agenticos continue <id>`, consigne écrite sur l'entrée standard du CLI. */
export interface ContinueLaunchRequest {
  command: 'continue';
  runId: string;
  prompt: string;
  registryFile: string;
}

/**
 * Autoriser et continuer (ADR-0015) : `agenticos continue <id> --allow 1,3`. Les propositions se choisissent par
 * numéro, jamais par nom d'outil ; la précision facultative d'Arnaud (vide acceptée) passe par l'entrée standard.
 * `expect` : empreinte des propositions affichées (64 hexadécimaux, validée par la route), passée par `--expect`.
 */
export interface AuthorizeLaunchRequest {
  command: 'authorize';
  runId: string;
  allow: number[];
  expect: string;
  note: string;
  registryFile: string;
}

/**
 * Création d'un sujet (ADR-0029, ADR-0030) : `agenticos sujet new`, chaque valeur collée à son option (`--titre=…`) pour
 * qu'un titre qui commence par `-` reste une valeur. Le CLI revalide tout et reste le seul écrivain de `sujets/` ; le
 * résultat porte l'id du sujet créé (ligne `Sujet <id>` de stdout).
 */
export interface SubjectNewLaunchRequest {
  command: 'subject-new';
  title: string;
  journeyId: string;
  notion: string | null;
  jiraKey: string | null;
  /** Clés Jira de la création locale (une option `--jira=` chacune, 20 au plus) ; le CLI revalide tout. */
  jiraKeys?: string[];
  /** Documents (`--document=[titre|]url`, 50 au plus) ; le CLI revalide tout. */
  documents?: { title: string | null; url: string }[];
  /** Id imposé (`--id=`), pour la relance après un slug déjà pris. */
  id?: string;
  registryFile: string;
}

/**
 * Envoyer les questions d'un run à une action compatible (ADR-0031) : `agenticos run <cible> --questions-from=<id>
 * --expect=<empreinte> --detach`. Seuls l'id de l'action (pris au registre), l'id du run d'origine et l'empreinte (64
 * hexadécimaux) passent en argument : aucun texte de question ou de réponse (ADR-0015), le CLI compose le texte lui-même.
 */
export interface SendQuestionsLaunchRequest {
  command: 'send-questions';
  actionId: string;
  originRunId: string;
  expect: string;
  registryFile: string;
}

/**
 * Marque d'étape (ADR-0032) : `agenticos sujet marquer [--annuler] --registry <fichier> -- <id> <étape> [fait|sans-objet]`.
 * Seuls l'id du sujet, l'id de l'étape (au motif des ids, validés par la route) et l'état fixe passent en argument,
 * jamais une valeur relue d'un fichier (ADR-0015). `state: null` annule la marque. Le CLI revalide tout et reste le seul écrivain d'etapes.json.
 */
export interface SubjectMarkLaunchRequest {
  command: 'subject-mark';
  subjectId: string;
  stepId: string;
  state: 'fait' | 'sans-objet' | null;
  registryFile: string;
}

/**
 * Demande de clôture d'un suivi post-livraison (#159, ADR-0057) : `agenticos sujet suivi clore -- <sujet> <version>`. Seuls
 * l'id du sujet (motif des ids) et l'id de la version (1 à 12 chiffres), validés par la route, passent en argument. Le CLI
 * revalide tout et reste, avec le worker, le seul écrivain de `suivi.json`.
 */
export interface SubjectFollowupCloseLaunchRequest {
  command: 'subject-followup-close';
  subjectId: string;
  versionId: string;
  registryFile?: never;
}

/**
 * Rattachement d'un sujet à une page Notion (#38, D150, ADR-0037) : `agenticos sujet lier --notion=<url> -- <id>`. Seul
 * l'id du sujet et l'URL (revalidée par le CLI : https, hôte Notion) passent en argument, la valeur collée à son option.
 * Le CLI reste le seul écrivain de la ligne `notion` de sujet.yaml ; il n'a pas besoin du registre.
 */
export interface SubjectLinkLaunchRequest {
  command: 'subject-link';
  subjectId: string;
  notion: string;
  registryFile?: never;
}

/**
 * Pièce jointe d'un sujet (#76, ADR-0044) : `agenticos sujet attach --url=<u> [--titre=<t>] -- <id>` ou `--fichier=<chemin>
 * [--nom=<nom>] -- <id>`, chaque valeur collée à son option. `file` est toujours un chemin que le serveur a généré (dépôt
 * temporaire sous `<stateDir>\depots\`), jamais une valeur du client ; `name` est le nom d'origine, donnée que le CLI nettoie.
 * Le CLI reste le seul écrivain de `documents` et de `pj/` ; il n'a pas besoin du registre.
 */
export interface SubjectAttachLaunchRequest {
  command: 'subject-attach';
  subjectId: string;
  url?: string;
  title?: string;
  file?: string;
  name?: string;
  registryFile?: never;
}

/**
 * Échelle d'autonomie (#44, ADR-0047) : `agenticos autonomie --niveau=<n>|--accorder=<outil>|--retirer=<outil> --registry
 * <fichier> -- <action>`, ou `agenticos autonomie --pause=on|off --registry <fichier>`. Niveau en liste fermée, outil au
 * format MCP et id d'action au motif des ids, validés par la route ; le CLI revalide contre le registre et reste le seul
 * écrivain d'`autonomie.json`.
 */
export type AutonomyLaunchRequest =
  | { command: 'autonomy'; actionId: string; niveau: 'demander' | 'apres-5' | 'automatique'; registryFile: string }
  | { command: 'autonomy'; actionId: string; accorder: string; registryFile: string }
  | { command: 'autonomy'; actionId: string; retirer: string; registryFile: string }
  | { command: 'autonomy'; pause: boolean; registryFile: string };

/**
 * Accord d'un fournisseur découvert (#11) : `agenticos fournisseur accepter|refuser --registry <fichier> --dossier <dir>`. `dir` est
 * celui de l'instantané du registre, jamais la chaîne du corps (ADR-0015) ; le CLI revalide et reste le seul écrivain de
 * `fournisseurs.json`.
 */
export interface ProviderLaunchRequest { command: 'provider'; decision: 'accepter' | 'refuser'; dir: string; registryFile: string }

/**
 * Planification (#75, ADR-0051) : `agenticos schedule <op> [options] --registry <fichier> -- <action>`. Le modèle est validé par la
 * route (`validateFrequency`), les paramètres par `checkParamValues` ; le CLI revalide tout et reste le seul écrivain du Planificateur.
 */
export type ScheduleLaunchRequest =
  | { command: 'schedule'; actionId: string; op: 'set'; frequency: Frequency; params: ReadonlyArray<readonly [string, string]>; registryFile: string }
  | { command: 'schedule'; actionId: string; op: 'enable' | 'disable' | 'delete' | 'reprendre'; registryFile: string };

export type LaunchRequest = RunLaunchRequest | ContinueLaunchRequest | AuthorizeLaunchRequest | SubjectNewLaunchRequest | SendQuestionsLaunchRequest
  | SubjectMarkLaunchRequest | SubjectLinkLaunchRequest | SubjectAttachLaunchRequest | SubjectFollowupCloseLaunchRequest | AutonomyLaunchRequest | ProviderLaunchRequest | ScheduleLaunchRequest;

export type LaunchResult =
  | { ok: true; id: string }
  | { ok: false; status: 400 | 409 | 422 | 500 | 503; error: string; runId?: string | null; reason?: string; code?: string };

export type Launcher = (request: LaunchRequest) => Promise<LaunchResult>;

export interface LauncherOptions {
  /** Exécutable node ; `process.execPath` par défaut (une tâche planifiée n'a pas le PATH interactif). */
  nodePath?: string;
  cliPath?: string;
  timeoutMs?: number;
  /**
   * Arme le délai du CLI et rend sa fonction de désarmement ; `setTimeout` par défaut. Injectable pour que les tests
   * déclenchent le délai sur un fait observé (id déjà écrit) plutôt qu'au bout d'une durée (issue #32).
   */
  setTimer?: (onTimeout: () => void, ms: number) => () => void;
}

/** Délai réel : `setTimeout`, désarmé par `clearTimeout`. */
const realTimer = (onTimeout: () => void, ms: number) => {
  const handle = setTimeout(onTimeout, ms);
  return () => clearTimeout(handle);
};

/** Ce que le process du CLI a laissé ; entrée de `translateCliExit`. */
export interface CliExit {
  code: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  /** Échec du spawn lui-même (événement `error` ou exception synchrone) : le CLI n'a jamais tourné. */
  spawnError: Error | null;
}

/**
 * Arguments du CLI : paramètres en `--nom=valeur` (une valeur qui commence par `-` reste une valeur), `--replay-of`, `--sujet`,
 * puis `--detach` et `--registry` en dernier, parce que la dernière occurrence l'emporte dans `parseRunArgs`.
 * Une suite : `continue <id> --detach --registry <fichier>`, sans consigne (elle passe par stdin) ; une autorisation y
 * ajoute `--allow <numéros>` (entiers validés par la route, jamais un texte venu d'un CR) et `--expect <empreinte>`.
 * Le détail de chaque commande vit dans son descripteur (`COMMANDS`).
 */
export function cliArgs(request: LaunchRequest, cliPath = CLI_PATH): string[] {
  return specOf(request).args(request, cliPath);
}

/** Désignation d'une requête dans le journal du serveur : jamais la consigne. */
const describe = (request: LaunchRequest) => specOf(request).describe(request);

/** Longueur majorée de la ligne de commande Windows : chaque argument compte 3 de plus (deux guillemets et l'espace que libuv insère), et 1 de plus par `"` et `\`. */
export function commandLineLength(args: readonly string[]): number {
  let total = 0;
  for (const arg of args) {
    total += arg.length + 3;
    for (const char of arg) if (char === '"' || char === '\\') total++;
  }
  return total;
}

/** Tronque à `maxBytes` octets UTF-8 sans couper un caractère. */
function truncateUtf8(text: string, maxBytes: number): string {
  if (Buffer.byteLength(text, 'utf8') <= maxBytes) return text;
  let bytes = 0;
  let end = 0;
  for (const char of text) {
    const size = Buffer.byteLength(char, 'utf8');
    if (bytes + size > maxBytes - 3) break;
    bytes += size;
    end += char.length;
  }
  return `${text.slice(0, end)}…`;
}

/** Premier paragraphe de stderr : le message d'usage sans le texte d'aide qui le suit ni les lignes `Avertissement : …` qui le précèdent. */
export function usageMessage(stderr: string): string {
  const withoutWarnings = stderr.replace(/^﻿/, '').split(/\r?\n/).filter((line) => !line.trimStart().startsWith('Avertissement :')).join('\n');
  const [first] = withoutWarnings.trim().split(/\r?\n[ \t]*\r?\n/, 1);
  const message = (first ?? '').trim();
  return truncateUtf8(message === '' ? 'paramètres refusés par le CLI' : message, MAX_ERROR_BYTES);
}

/** Traduction d'une sortie de CLI qui a bien démarré (le `spawnError` est jugé avant, par `translateCliExit`). */
type ExitTranslator = (exit: CliExit) => LaunchResult;

const RUN_FAMILY_FAILED = 'le CLI a échoué';
const TIMED_OUT: LaunchResult = { ok: false, status: 503, error: 'le CLI n’a pas répondu à temps' };

/**
 * Règle de traduction des commandes qui créent un run (`run`, `continue`, `authorize`, `send-questions`) : id sur la ligne
 * `Run <id>`, doublon refusé par le CLI (code 4, ADR-0011) → 409 avec l'id du run existant, code 1 sans id (verrou de la
 * file non obtenu, CLI en échec) → 503. Seul le code 2 laisse passer du stderr au client.
 */
interface RunFamilyRule {
  /** Refus du CLI sur code 2 (hors délai) qui a sa propre réponse ; `undefined` : usage refusé générique (400). */
  refusal?: (message: string) => LaunchResult | undefined;
  /** Message du 409 d'un doublon (code 4). */
  duplicateError: string;
  /** Code 3 (verdict non OK) avec id : la suite est lancée quand même. */
  startedOnExit3?: boolean;
}

function translateRunFamily(exit: CliExit, rule: RunFamilyRule): LaunchResult {
  if (exit.code === 2 && !exit.timedOut && rule.refusal) {
    const refused = rule.refusal(usageMessage(exit.stderr));
    if (refused) return refused;
  }
  const id = exit.stdout.match(RUN_LINE)?.[1];
  if (exit.timedOut) {
    // Id déjà lu : le run existe et son worker tourne, seul le CLI traînait.
    return id ? { ok: true, id } : TIMED_OUT;
  }
  if (exit.code === 0 || (exit.code === 3 && rule.startedOnExit3 && id)) return id ? { ok: true, id } : { ok: false, status: 503, error: 'le CLI n’a pas rendu d’id' };
  if (exit.code === 2) return { ok: false, status: 400, error: usageMessage(exit.stderr) };
  if (exit.code === 1 && id) return { ok: false, status: 500, error: 'le worker n’a pas pu démarrer', runId: id };
  if (exit.code === 4) return { ok: false, status: 409, error: rule.duplicateError, runId: exit.stdout.match(DUPLICATE_LINE)?.[1] ?? null };
  if (exit.code === 1) return { ok: false, status: 503, error: 'file d’attente occupée ou CLI en échec, réessayer' };
  return { ok: false, status: 503, error: RUN_FAMILY_FAILED };
}

/**
 * Règle de traduction des commandes qui n'écrivent qu'un fichier (sujets, autonomie, planification) : une ligne de stdout
 * (ou un id fixe) dit le succès, code 2 = refus ou usage refusé, le reste → 503. Un délai dépassé ne vaut succès que si la
 * ligne a déjà été lue.
 */
interface LineRule {
  /** Motif de la ligne de sortie ; son premier groupe est l'id rendu. Absent : id fixe `fixedId`, jamais lu au délai. */
  line?: RegExp;
  fixedId?: string;
  /** Message du 503 d'un code 0 sans ligne. */
  noIdError: string;
  /** Réponse à un code 2 : refus motivé ou usage refusé, selon le message du CLI. */
  onUsage: (message: string) => LaunchResult;
  /** Réponse à un code 1 qui a son propre texte ; `undefined` : échec générique. */
  onFailure?: (message: string) => LaunchResult | undefined;
}

const NO_CONFIRMATION = 'le CLI n’a pas rendu de confirmation';

function translateLine(exit: CliExit, rule: LineRule): LaunchResult {
  const id = rule.line ? exit.stdout.match(rule.line)?.[1] : undefined;
  if (exit.timedOut) return id ? { ok: true, id } : TIMED_OUT;
  if (exit.code === 0) {
    const done = id ?? rule.fixedId;
    return done ? { ok: true, id: done } : { ok: false, status: 503, error: rule.noIdError };
  }
  if (exit.code === 2) return rule.onUsage(usageMessage(exit.stderr));
  if (exit.code === 1 && rule.onFailure) {
    const failed = rule.onFailure(usageMessage(exit.stderr));
    if (failed) return failed;
  }
  return { ok: false, status: 503, error: RUN_FAMILY_FAILED };
}

/** Refus motivé (stderr qui commence par `prefix`) → `status` `cli-refused` avec la raison ; tout autre code 2 → usage refusé (400). */
const prefixedRefusal = (prefix: string, status: 409 | 422, error: string) => (message: string): LaunchResult => (
  message.startsWith(prefix)
    ? { ok: false, status, error, code: 'cli-refused', reason: message.slice(prefix.length) }
    : { ok: false, status: 400, error: message }
);

const SUBJECT_LINE = /^Sujet (\S+)/m;
/** Début du refus du CLI quand le dossier du sujet existe déjà (code 2, stderr). */
export const SUBJECT_TAKEN = 'Sujet déjà existant';

const MARK_LINE = /^Marque (\S+)/m;
/** Début du refus de précondition de `sujet marquer` (code 2, stderr). */
export const MARK_REFUSAL = 'Marquage impossible : ';

const CLOSE_LINE = /^Clôture demandée : (\S+)/m;
/** Début du refus de précondition de `sujet suivi clore` (code 2, stderr). */
export const CLOSE_REFUSAL = 'Clôture impossible : ';

/** Début du refus motivé de `agenticos autonomie` (code 2, stderr) ; même texte que `AUTONOMY_PREFIX`. */
export const AUTONOMY_REFUSAL = 'Autonomie impossible : ';

/** Début du refus motivé de `agenticos fournisseur` (code 2, stderr) ; même texte que `FEDERATION_PREFIX`. */
export const PROVIDER_REFUSAL = 'Fournisseur impossible : ';

/** Début d'un refus ou d'un échec motivé de `agenticos schedule` (stderr) ; même texte que `SCHEDULE_PREFIX`. */
export const SCHEDULE_REFUSAL = 'Planification impossible : ';

const LINK_LINE = /^Sujet (\S+) lié\r?$/m;
/** Début du refus motivé de `sujet lier` (code 2, stderr). */
export const LINK_REFUSAL = 'Rattachement impossible : ';

const ATTACH_LINE = /^Pièce jointe ajoutée : (.+?)\r?$/m;
/** Début du refus motivé de `sujet attach` (code 2, stderr). */
export const ATTACH_REFUSAL = 'Ajout impossible : ';

/**
 * Descripteur d'une commande du CLI : tout ce que le serveur en sait, au même endroit. Une commande nouvelle = un
 * descripteur dans `COMMANDS` (et son type de requête dans `LaunchRequest`).
 *
 * Les arguments viennent toujours de valeurs validées par la route, jamais d'un texte relu d'un fichier (ADR-0015) ; un
 * identifiant est précédé de `--` pour ne jamais passer pour une option.
 */
interface CommandSpec<R extends LaunchRequest> {
  /** Arguments passés à node, chemin du CLI compris. */
  args(request: R, cliPath: string): string[];
  /** Désignation dans le journal du serveur : jamais la consigne. */
  describe(request: R): string;
  /** Consigne écrite sur l'entrée standard du CLI ; `undefined` : pas d'entrée standard. */
  stdin?(request: R): string;
  /** Délai du CLI avant qu'il soit tué (le worker détaché, lui, survit). */
  timeoutMs: number;
  /** Rend l'id d'un run, attendu dans l'index par la porte ; faux : un id de sujet, de pièce ou de réglage. */
  producesRun: boolean;
  /**
   * Traduit la sortie du CLI en réponse : motif de la ligne de sortie, préfixe et statut du refus. Les motifs et préfixes
   * sont ceux du CLI ; tout autre stderr reste dans le journal du serveur.
   */
  translate: ExitTranslator;
}

export type CommandName = 'run' | 'continue' | 'authorize' | 'subject-new' | 'send-questions' | 'subject-mark' | 'subject-link'
  | 'subject-attach' | 'subject-followup-close' | 'autonomy' | 'provider' | 'schedule';
type RequestOf<K extends CommandName> = K extends 'run' ? RunLaunchRequest : Extract<LaunchRequest, { command: K }>;

export const COMMANDS: { [K in CommandName]: CommandSpec<RequestOf<K>> } = {
  // Lancement : un refus sur une pièce choisie (supprimée entre l'affichage et le clic, hors forme…) est étiqueté pour que le client relise les pièces.
  run: {
    args: (request, cliPath) => [
      cliPath, 'run', request.actionId,
      ...Object.entries(request.params).map(([name, value]) => `--${name}=${value}`),
      ...(request.replayOf !== undefined ? [`--replay-of=${request.replayOf}`] : []),
      ...(request.subjectId !== undefined ? [`--sujet=${request.subjectId}`] : []),
      ...(request.pieces ?? []).map((piece) => `--piece=${piece}`),
      ...(request.model !== undefined ? [`--modele=${request.model}`] : []),
      '--detach', '--registry', request.registryFile,
    ],
    describe: (request) => request.actionId,
    timeoutMs: LAUNCH_TIMEOUT_MS,
    producesRun: true,
    translate: (exit) => translateRunFamily(exit, {
      refusal: (message) => (message.startsWith(PIECES_REFUSAL) ? { ok: false, status: 400, error: message, code: 'pieces' } : undefined),
      duplicateError: 'un run identique est déjà en cours',
    }),
  },
  // `--` avant l'id : un nom de dossier qui commence par `-` reste un id, jamais une option (revue 03-03).
  // Le serveur a déjà validé corps et consigne : un code 2 de `continue` est une précondition (run non continuable).
  continue: {
    args: (request, cliPath) => [cliPath, 'continue', '--detach', '--registry', request.registryFile, '--', request.runId],
    describe: (request) => `la suite de ${request.runId}`,
    stdin: (request) => request.prompt,
    timeoutMs: LAUNCH_TIMEOUT_MS,
    producesRun: true,
    translate: (exit) => translateRunFamily(exit, {
      refusal: (message) => ({ ok: false, status: 409, error: 'continuation impossible', reason: message.replace(/^Continuer impossible : /, '') }),
      duplicateError: 'une suite de ce run est déjà en cours',
    }),
  },
  // Autoriser : un refus motivé (« Autoriser impossible : <raison> », aucun run créé) est une précondition → 409 ; tout
  // autre code 2 est un usage refusé (400) ; 0 ou 3 (verdict non OK) disent la suite lancée.
  authorize: {
    args: (request, cliPath) => [
      cliPath, 'continue', '--allow', request.allow.join(','), '--expect', request.expect, '--detach', '--registry', request.registryFile, '--', request.runId,
    ],
    describe: (request) => `la suite de ${request.runId}`,
    stdin: (request) => request.note,
    timeoutMs: LAUNCH_TIMEOUT_MS,
    producesRun: true,
    translate: (exit) => translateRunFamily(exit, {
      refusal: (message) => (message.startsWith(AUTHORIZE_REFUSAL)
        ? { ok: false, status: 409, error: 'autorisation impossible', code: 'cli-refused', reason: message.slice(AUTHORIZE_REFUSAL.length) }
        : undefined),
      duplicateError: 'une suite de ce run est déjà en cours',
      startedOnExit3: true,
    }),
  },
  // Envoi : « Envoi impossible : <raison> » (code 2, aucun run créé) est une précondition → 409 ; tout autre code 2 reste un 400.
  'send-questions': {
    args: (request, cliPath) => [
      cliPath, 'run', request.actionId, `--questions-from=${request.originRunId}`, `--expect=${request.expect}`, '--detach', '--registry', request.registryFile,
    ],
    describe: (request) => `l’envoi des questions de ${request.originRunId}`,
    timeoutMs: LAUNCH_TIMEOUT_MS,
    producesRun: true,
    translate: (exit) => translateRunFamily(exit, {
      refusal: (message) => (message.startsWith(SEND_REFUSAL)
        ? { ok: false, status: 409, error: 'envoi impossible', code: 'cli-refused', reason: message.slice(SEND_REFUSAL.length) }
        : undefined),
      duplicateError: 'un envoi des questions de ce run est déjà en cours',
    }),
  },
  // `sujet new` : id sur la ligne `Sujet <id>` ; code 2 = refus motivé (id pris → 409 `taken`, sinon 422) ; le reste est une panne.
  'subject-new': {
    args: (request, cliPath) => [
      cliPath, 'sujet', 'new', `--titre=${request.title}`, `--parcours=${request.journeyId}`,
      ...(request.notion !== null ? [`--notion=${request.notion}`] : []),
      ...(request.jiraKey !== null ? [`--jira=${request.jiraKey}`] : []),
      ...(request.jiraKeys ?? []).map((key) => `--jira=${key}`),
      ...(request.documents ?? []).map((doc) => `--document=${doc.title === null ? '' : `${doc.title}|`}${doc.url}`),
      ...(request.id !== undefined ? [`--id=${request.id}`] : []),
      '--registry', request.registryFile,
    ],
    describe: () => 'la création d’un sujet',
    timeoutMs: LAUNCH_TIMEOUT_MS,
    producesRun: false,
    translate: (exit) => translateLine(exit, {
      line: SUBJECT_LINE,
      noIdError: 'le CLI n’a pas rendu d’id',
      onUsage: (message) => (message.startsWith(SUBJECT_TAKEN)
        ? { ok: false, status: 409, error: message, code: 'taken' }
        : { ok: false, status: 422, error: message }),
    }),
  },
  // `sujet marquer` : ligne `Marque <id> <étape> …` sur stdout ; code 2 « Marquage impossible : … » = précondition → 409
  // `cli-refused` avec la raison. Le serveur relit etapes.json après la sortie : seul le succès compte ici.
  // `--` avant les positionnels : un id ne peut jamais passer pour une option.
  'subject-mark': {
    args: (request, cliPath) => [
      cliPath, 'sujet', 'marquer', ...(request.state === null ? ['--annuler'] : []), '--registry', request.registryFile,
      '--', request.subjectId, request.stepId, ...(request.state === null ? [] : [request.state]),
    ],
    describe: (request) => `le marquage de ${request.subjectId}/${request.stepId}`,
    timeoutMs: LAUNCH_TIMEOUT_MS,
    producesRun: false,
    translate: (exit) => translateLine(exit, {
      line: MARK_LINE, noIdError: NO_CONFIRMATION, onUsage: prefixedRefusal(MARK_REFUSAL, 409, 'marquage impossible'),
    }),
  },
  // `sujet lier` : ligne `Sujet <id> lié` sur stdout ; code 2 « Rattachement impossible : … » = refus motivé → 422
  // `cli-refused`. Le serveur relit sujet.yaml après la sortie : seul le succès compte ici.
  'subject-link': {
    args: (request, cliPath) => [cliPath, 'sujet', 'lier', `--notion=${request.notion}`, '--', request.subjectId],
    describe: (request) => `le rattachement Notion de ${request.subjectId}`,
    timeoutMs: LAUNCH_TIMEOUT_MS,
    producesRun: false,
    translate: (exit) => translateLine(exit, {
      line: LINK_LINE, noIdError: NO_CONFIRMATION, onUsage: prefixedRefusal(LINK_REFUSAL, 422, 'rattachement impossible'),
    }),
  },
  // `sujet attach` : ligne `Pièce jointe ajoutée : <nom>` sur stdout (le nom final d'un fichier, l'URL d'un lien) ; le nom
  // revient dans `id`. Code 2 = refus motivé → 422 `cli-refused`, avec le message du CLI. Le serveur ne relit rien.
  'subject-attach': {
    args: (request, cliPath) => [
      cliPath, 'sujet', 'attach',
      ...(request.url !== undefined ? [`--url=${request.url}`] : []),
      ...(request.title !== undefined ? [`--titre=${request.title}`] : []),
      ...(request.file !== undefined ? [`--fichier=${request.file}`] : []),
      ...(request.name !== undefined ? [`--nom=${request.name}`] : []),
      '--', request.subjectId,
    ],
    describe: (request) => `l’ajout d’une pièce à ${request.subjectId}`,
    timeoutMs: LAUNCH_TIMEOUT_MS,
    producesRun: false,
    translate: (exit) => translateLine(exit, {
      line: ATTACH_LINE,
      noIdError: NO_CONFIRMATION,
      onUsage: (message) => ({
        ok: false, status: 422, error: message, code: 'cli-refused', reason: message.startsWith(ATTACH_REFUSAL) ? message.slice(ATTACH_REFUSAL.length) : message,
      }),
    }),
  },
  // `sujet suivi clore` : ligne `Clôture demandée : <sujet> <version>` sur stdout ; code 2 « Clôture impossible : … » = précondition → 409 `cli-refused`.
  'subject-followup-close': {
    args: (request, cliPath) => [cliPath, 'sujet', 'suivi', 'clore', '--', request.subjectId, request.versionId],
    describe: (request) => `la clôture du suivi ${request.subjectId}/${request.versionId}`,
    timeoutMs: LAUNCH_TIMEOUT_MS,
    producesRun: false,
    translate: (exit) => translateLine(exit, {
      line: CLOSE_LINE, noIdError: NO_CONFIRMATION, onUsage: prefixedRefusal(CLOSE_REFUSAL, 409, 'clôture impossible'),
    }),
  },
  // `agenticos autonomie` : code 0 = écrit (ou déjà dans cet état) ; code 2 « Autonomie impossible : … » = refus motivé → 409
  // `cli-refused`. Le serveur relit le fichier après la sortie.
  autonomy: {
    args: (request, cliPath) => {
      if ('pause' in request) return [cliPath, 'autonomie', `--pause=${request.pause ? 'on' : 'off'}`, '--registry', request.registryFile];
      const option = 'niveau' in request ? `--niveau=${request.niveau}` : 'accorder' in request ? `--accorder=${request.accorder}` : `--retirer=${request.retirer}`;
      return [cliPath, 'autonomie', option, '--registry', request.registryFile, '--', request.actionId];
    },
    describe: (request) => ('pause' in request ? 'la pause autonome' : `l’autonomie de ${request.actionId}`),
    timeoutMs: LAUNCH_TIMEOUT_MS,
    producesRun: false,
    translate: (exit) => translateLine(exit, {
      fixedId: 'autonomie', noIdError: NO_CONFIRMATION, onUsage: prefixedRefusal(AUTONOMY_REFUSAL, 409, 'réglage refusé'),
    }),
  },
  // `agenticos fournisseur` : code 0 = écrit (ou déjà dans cet état) ; code 2 « Fournisseur impossible : … » = refus motivé → 409
  // `cli-refused`. Le serveur relit le registre après la sortie (le fichier d'accords est signé dans l'empreinte).
  provider: {
    args: (request, cliPath) => [cliPath, 'fournisseur', request.decision, '--registry', request.registryFile, '--dossier', request.dir],
    describe: (request) => `l’accord du fournisseur ${path.basename(request.dir)}`,
    timeoutMs: LAUNCH_TIMEOUT_MS,
    producesRun: false,
    translate: (exit) => translateLine(exit, {
      fixedId: 'fournisseur', noIdError: NO_CONFIRMATION, onUsage: prefixedRefusal(PROVIDER_REFUSAL, 409, 'accord refusé'),
    }),
  },
  // `agenticos schedule` : code 0 = fait (ou déjà dans cet état) ; code 2 « Planification impossible : … » = refus motivé → 409
  // `cli-refused` ; code 1 avec la même ligne = échec du Planificateur → 503 avec la raison (déjà nettoyée par le CLI : jamais
  // de chemin). Le serveur relit le Planificateur après la sortie. Il relit et écrit le Planificateur : délai plus large.
  schedule: {
    args: (request, cliPath) => {
      const options: string[] = [];
      if (request.op === 'set') {
        const f = request.frequency;
        options.push(`--modele=${f.type}`);
        if (f.type === 'quotidien' || f.type === 'jours-ouvres') options.push(`--heure=${f.heure}`);
        else if (f.type === 'hebdomadaire') options.push(`--heure=${f.heure}`, `--jours=${f.jours.join(',')}`, `--semaines=${f.semaines}`);
        else options.push(`--heures=${f.heures}`, `--debut=${f.debut}`, `--fin=${f.fin}`, `--jours=${f.jours}`);
        for (const [name, value] of request.params) options.push(`--param=${name}=${value}`);
      }
      // `--` avant l'action : un identifiant ne passe jamais pour une option.
      return [cliPath, 'schedule', request.op, ...options, '--registry', request.registryFile, '--', request.actionId];
    },
    describe: (request) => `la planification de ${request.actionId}`,
    timeoutMs: SCHEDULE_LAUNCH_TIMEOUT_MS,
    producesRun: false,
    translate: (exit) => translateLine(exit, {
      fixedId: 'planification',
      noIdError: NO_CONFIRMATION,
      onUsage: prefixedRefusal(SCHEDULE_REFUSAL, 409, 'planification refusée'),
      onFailure: (message) => (message.startsWith(SCHEDULE_REFUSAL)
        ? { ok: false, status: 503, error: 'le Planificateur n’a pas pu écrire', reason: message.slice(SCHEDULE_REFUSAL.length) }
        : undefined),
    }),
  },
};

/** Descripteur d'une requête ; une requête sans `command` est un lancement (`run`). */
export function specOf(request: LaunchRequest): CommandSpec<LaunchRequest> {
  // Le type de la requête a été joint à celui de son descripteur par `COMMANDS` ; la table n'est pas indexable par une union.
  return COMMANDS[request.command ?? 'run'] as unknown as CommandSpec<LaunchRequest>;
}

/**
 * Traduction pure de la sortie du CLI (`--detach`) en réponse, selon le descripteur de la commande. Seul le code 2
 * laisse passer du stderr au client ; une pile ou tout autre stderr reste dans le journal du serveur. Code 4 : doublon
 * refusé par le CLI, qui fait foi (ADR-0011) → 409 avec l'id du run existant ; code 1 sans id : verrou de la file non
 * obtenu ou CLI en échec → 503.
 */
export function translateCliExit(exit: CliExit, command: CommandName = 'run'): LaunchResult {
  if (exit.spawnError) return { ok: false, status: 503, error: 'le CLI n’a pas pu démarrer' };
  return COMMANDS[command].translate(exit);
}

/** Lecture bornée d'un flux, décodée en UTF-8 à la fin. */
function collect(stream: Readable | null): () => string {
  const chunks: Buffer[] = [];
  let size = 0;
  stream?.on('data', (chunk: Buffer) => {
    if (size >= MAX_OUTPUT_BYTES) return;
    const part = chunk.subarray(0, MAX_OUTPUT_BYTES - size);
    chunks.push(part);
    size += part.length;
  });
  return () => new TextDecoder('utf-8').decode(Buffer.concat(chunks));
}

/** Environnement du CLI : celui du serveur, sans le pid de la tâche ; AGENTICOS_RUNS_DIR et STATE_DIR gardés exprès. */
function cliEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  delete env.AGENTICOS_PARENT_PID;
  return env;
}

/**
 * Lance `agenticos run <action> … --detach` (ou `continue <id> --detach`) et attend sa sortie (`close`, stdout lu en
 * entier), bornée par le délai. Une suite reçoit sa consigne sur stdin (UTF-8, écrite puis fermée) ; un CLI qui sort sans
 * la lire (précondition, crash) donne EPIPE sur `child.stdin` : écouté et ignoré, la décision vient du code de sortie.
 */
export function launchByCli(request: LaunchRequest, options: LauncherOptions = {}): Promise<LaunchResult> {
  const nodePath = options.nodePath ?? process.execPath;
  const spec = specOf(request);
  const timeoutMs = options.timeoutMs ?? spec.timeoutMs;
  const args = spec.args(request, options.cliPath ?? CLI_PATH);
  const command = request.command ?? 'run';
  const stdin = spec.stdin?.(request);
  return new Promise((resolve) => {
    let child: ChildProcess;
    try {
      child = spawn(nodePath, args, {
        cwd: AGENTICOS_ROOT, env: cliEnv(), windowsHide: true, stdio: [stdin === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
      });
    } catch (error) {
      console.error(`lancement de ${describe(request)} : spawn impossible : ${(error as Error).message}`);
      resolve(translateCliExit({ code: null, signal: null, stdout: '', stderr: '', timedOut: false, spawnError: error as Error }));
      return;
    }
    if (stdin !== undefined && child.stdin) {
      child.stdin.on('error', (error: NodeJS.ErrnoException) => {
        // EPIPE ou flux détruit : le CLI est sorti sans lire ; son code de sortie décide.
        if (error.code !== 'EPIPE' && error.code !== 'ERR_STREAM_DESTROYED' && error.code !== 'EOF') {
          console.error(`lancement de ${describe(request)} : écriture de la consigne impossible : ${error.message}`);
        }
      });
      child.stdin.end(stdin, 'utf8');
    }
    const stdout = collect(child.stdout);
    const stderr = collect(child.stderr);
    let settled = false;
    let timedOut = false;
    let grace: NodeJS.Timeout | undefined;
    const finish = (exit: Omit<CliExit, 'stdout' | 'stderr' | 'timedOut'>) => {
      if (settled) return;
      settled = true;
      disarmTimer();
      clearTimeout(grace);
      const full: CliExit = { ...exit, stdout: stdout(), stderr: stderr(), timedOut };
      const result = translateCliExit(full, command);
      // Usage refusé (400) et doublon ou précondition (409) sont des réponses normales ; le reste part au journal du serveur.
      if (!result.ok && result.status !== 400 && result.status !== 409 && result.status !== 422) {
        const how = full.spawnError ? `spawn : ${full.spawnError.message}` : timedOut ? 'délai dépassé' : `code ${full.code}${full.signal ? `, signal ${full.signal}` : ''}`;
        console.error(`lancement de ${describe(request)} : ${result.error} (${how})${full.stderr.trim() ? `\n${full.stderr.trim()}` : ''}`);
      }
      resolve(result);
    };
    const disarmTimer = (options.setTimer ?? realTimer)(() => {
      timedOut = true;
      child.kill();
      grace = setTimeout(() => finish({ code: null, signal: null, spawnError: null }), KILL_GRACE_MS);
    }, timeoutMs);
    // Exécutable introuvable : `error` sans `spawn` ; un `error` après le démarrage (kill raté) laisse `close` décider.
    child.on('error', (error) => {
      if (child.pid === undefined) finish({ code: null, signal: null, spawnError: error });
    });
    child.once('close', (code, signal) => finish({ code, signal, spawnError: null }));
  });
}
