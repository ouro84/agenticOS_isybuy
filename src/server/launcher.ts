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
 * Planification (#75, ADR-0051) : `agenticos schedule <op> [options] --registry <fichier> -- <action>`. Le modèle est validé par la
 * route (`validateFrequency`), les paramètres par `checkParamValues` ; le CLI revalide tout et reste le seul écrivain du Planificateur.
 */
export type ScheduleLaunchRequest =
  | { command: 'schedule'; actionId: string; op: 'set'; frequency: Frequency; params: ReadonlyArray<readonly [string, string]>; registryFile: string }
  | { command: 'schedule'; actionId: string; op: 'enable' | 'disable' | 'delete' | 'reprendre'; registryFile: string };

export type LaunchRequest = RunLaunchRequest | ContinueLaunchRequest | AuthorizeLaunchRequest | SubjectNewLaunchRequest | SendQuestionsLaunchRequest
  | SubjectMarkLaunchRequest | SubjectLinkLaunchRequest | SubjectAttachLaunchRequest | SubjectFollowupCloseLaunchRequest | AutonomyLaunchRequest | ScheduleLaunchRequest;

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
 */
export function cliArgs(request: LaunchRequest, cliPath = CLI_PATH): string[] {
  // `--` avant l'id : un nom de dossier qui commence par `-` reste un id, jamais une option (revue 03-03).
  if (request.command === 'continue') return [cliPath, 'continue', '--detach', '--registry', request.registryFile, '--', request.runId];
  if (request.command === 'subject-new') {
    return [
      cliPath, 'sujet', 'new', `--titre=${request.title}`, `--parcours=${request.journeyId}`,
      ...(request.notion !== null ? [`--notion=${request.notion}`] : []),
      ...(request.jiraKey !== null ? [`--jira=${request.jiraKey}`] : []),
      ...(request.jiraKeys ?? []).map((key) => `--jira=${key}`),
      ...(request.documents ?? []).map((doc) => `--document=${doc.title === null ? '' : `${doc.title}|`}${doc.url}`),
      ...(request.id !== undefined ? [`--id=${request.id}`] : []),
      '--registry', request.registryFile,
    ];
  }
  if (request.command === 'autonomy') {
    if ('pause' in request) return [cliPath, 'autonomie', `--pause=${request.pause ? 'on' : 'off'}`, '--registry', request.registryFile];
    const option = 'niveau' in request ? `--niveau=${request.niveau}` : 'accorder' in request ? `--accorder=${request.accorder}` : `--retirer=${request.retirer}`;
    return [cliPath, 'autonomie', option, '--registry', request.registryFile, '--', request.actionId];
  }
  if (request.command === 'schedule') {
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
  }
  if (request.command === 'subject-link') return [cliPath, 'sujet', 'lier', `--notion=${request.notion}`, '--', request.subjectId];
  if (request.command === 'subject-followup-close') return [cliPath, 'sujet', 'suivi', 'clore', '--', request.subjectId, request.versionId];
  if (request.command === 'subject-attach') {
    return [
      cliPath, 'sujet', 'attach',
      ...(request.url !== undefined ? [`--url=${request.url}`] : []),
      ...(request.title !== undefined ? [`--titre=${request.title}`] : []),
      ...(request.file !== undefined ? [`--fichier=${request.file}`] : []),
      ...(request.name !== undefined ? [`--nom=${request.name}`] : []),
      '--', request.subjectId,
    ];
  }
  if (request.command === 'subject-mark') {
    // `--` avant les positionnels : un id ne peut jamais passer pour une option.
    return [
      cliPath, 'sujet', 'marquer', ...(request.state === null ? ['--annuler'] : []), '--registry', request.registryFile,
      '--', request.subjectId, request.stepId, ...(request.state === null ? [] : [request.state]),
    ];
  }
  if (request.command === 'send-questions') {
    return [
      cliPath, 'run', request.actionId, `--questions-from=${request.originRunId}`, `--expect=${request.expect}`, '--detach', '--registry', request.registryFile,
    ];
  }
  if (request.command === 'authorize') {
    return [
      cliPath, 'continue', '--allow', request.allow.join(','), '--expect', request.expect, '--detach', '--registry', request.registryFile, '--', request.runId,
    ];
  }
  return [
    cliPath, 'run', request.actionId,
    ...Object.entries(request.params).map(([name, value]) => `--${name}=${value}`),
    ...(request.replayOf !== undefined ? [`--replay-of=${request.replayOf}`] : []),
    ...(request.subjectId !== undefined ? [`--sujet=${request.subjectId}`] : []),
    ...(request.pieces ?? []).map((piece) => `--piece=${piece}`),
    ...(request.model !== undefined ? [`--modele=${request.model}`] : []),
    '--detach', '--registry', request.registryFile,
  ];
}

/** Désignation d'une requête dans le journal du serveur : jamais la consigne. */
const describe = (request: LaunchRequest) => {
  if (request.command === 'subject-new') return 'la création d’un sujet';
  if (request.command === 'subject-link') return `le rattachement Notion de ${request.subjectId}`;
  if (request.command === 'subject-attach') return `l’ajout d’une pièce à ${request.subjectId}`;
  if (request.command === 'subject-followup-close') return `la clôture du suivi ${request.subjectId}/${request.versionId}`;
  if (request.command === 'subject-mark') return `le marquage de ${request.subjectId}/${request.stepId}`;
  if (request.command === 'autonomy') return 'pause' in request ? 'la pause autonome' : `l’autonomie de ${request.actionId}`;
  if (request.command === 'schedule') return `la planification de ${request.actionId}`;
  if (request.command === 'send-questions') return `l’envoi des questions de ${request.originRunId}`;
  return request.command === 'continue' || request.command === 'authorize' ? `la suite de ${request.runId}` : request.actionId;
};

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

/**
 * Traduction pure de la sortie du CLI (`--detach`) en réponse. Seul le code 2 laisse passer du stderr au client ;
 * une pile ou tout autre stderr reste dans le journal du serveur. Code 4 : doublon refusé par le CLI, qui fait foi
 * (ADR-0011) → 409 avec l'id du run existant ; code 1 sans id : verrou de la file non obtenu ou CLI en échec → 503.
 */
export function translateCliExit(
  exit: CliExit, command: 'run' | 'continue' | 'authorize' | 'subject-new' | 'send-questions' | 'subject-mark' | 'subject-link' | 'subject-attach' | 'subject-followup-close' | 'autonomy' | 'schedule' = 'run',
): LaunchResult {
  if (exit.spawnError) return { ok: false, status: 503, error: 'le CLI n’a pas pu démarrer' };
  if (command === 'autonomy') return translateAutonomy(exit);
  if (command === 'schedule') return translateSchedule(exit);
  if (command === 'subject-new') return translateSubjectNew(exit);
  if (command === 'subject-mark') return translateSubjectMark(exit);
  if (command === 'subject-followup-close') return translateFollowupClose(exit);
  if (command === 'subject-link') return translateSubjectLink(exit);
  if (command === 'subject-attach') return translateSubjectAttach(exit);
  // Le serveur a déjà validé corps et consigne : un code 2 de `continue` est une précondition (run non continuable).
  if (command === 'continue' && exit.code === 2 && !exit.timedOut) {
    return { ok: false, status: 409, error: 'continuation impossible', reason: usageMessage(exit.stderr).replace(/^Continuer impossible : /, '') };
  }
  // Autoriser : un refus motivé (« Autoriser impossible : <raison> », aucun run créé) est une précondition → 409 ;
  // tout autre code 2 est un usage refusé (400).
  if (command === 'authorize' && exit.code === 2 && !exit.timedOut) {
    const message = usageMessage(exit.stderr);
    if (message.startsWith(AUTHORIZE_REFUSAL)) {
      return { ok: false, status: 409, error: 'autorisation impossible', code: 'cli-refused', reason: message.slice(AUTHORIZE_REFUSAL.length) };
    }
  }
  // Envoi : « Envoi impossible : <raison> » (code 2, aucun run créé) est une précondition → 409 ; tout autre code 2 reste un 400.
  if (command === 'send-questions' && exit.code === 2 && !exit.timedOut) {
    const message = usageMessage(exit.stderr);
    if (message.startsWith(SEND_REFUSAL)) {
      return { ok: false, status: 409, error: 'envoi impossible', code: 'cli-refused', reason: message.slice(SEND_REFUSAL.length) };
    }
  }
  // Lancement : un refus sur une pièce choisie (supprimée entre l'affichage et le clic, hors forme…) est étiqueté pour que le client relise les pièces.
  if (command === 'run' && exit.code === 2 && !exit.timedOut) {
    const message = usageMessage(exit.stderr);
    if (message.startsWith(PIECES_REFUSAL)) return { ok: false, status: 400, error: message, code: 'pieces' };
  }
  const id = exit.stdout.match(RUN_LINE)?.[1];
  if (exit.timedOut) {
    // Id déjà lu : le run existe et son worker tourne, seul le CLI traînait.
    return id ? { ok: true, id } : { ok: false, status: 503, error: 'le CLI n’a pas répondu à temps' };
  }
  // Autoriser : 0 ou 3 (verdict non OK) disent la suite lancée.
  if (exit.code === 0 || (exit.code === 3 && command === 'authorize' && id)) return id ? { ok: true, id } : { ok: false, status: 503, error: 'le CLI n’a pas rendu d’id' };
  if (exit.code === 2) return { ok: false, status: 400, error: usageMessage(exit.stderr) };
  if (exit.code === 1 && id) return { ok: false, status: 500, error: 'le worker n’a pas pu démarrer', runId: id };
  if (exit.code === 4) {
    const error = command === 'run'
      ? 'un run identique est déjà en cours'
      : command === 'send-questions' ? 'un envoi des questions de ce run est déjà en cours' : 'une suite de ce run est déjà en cours';
    return { ok: false, status: 409, error, runId: exit.stdout.match(DUPLICATE_LINE)?.[1] ?? null };
  }
  if (exit.code === 1) return { ok: false, status: 503, error: 'file d’attente occupée ou CLI en échec, réessayer' };
  return { ok: false, status: 503, error: 'le CLI a échoué' };
}

const SUBJECT_LINE = /^Sujet (\S+)/m;
/** Début du refus du CLI quand le dossier du sujet existe déjà (code 2, stderr). */
export const SUBJECT_TAKEN = 'Sujet déjà existant';

/** `sujet new` : id sur la ligne `Sujet <id>` ; code 2 = refus motivé (id pris → 409 `taken`, sinon 422) ; le reste est une panne. */
function translateSubjectNew(exit: CliExit): LaunchResult {
  const id = exit.stdout.match(SUBJECT_LINE)?.[1];
  if (exit.timedOut) return id ? { ok: true, id } : { ok: false, status: 503, error: 'le CLI n’a pas répondu à temps' };
  if (exit.code === 0) return id ? { ok: true, id } : { ok: false, status: 503, error: 'le CLI n’a pas rendu d’id' };
  if (exit.code === 2) {
    const message = usageMessage(exit.stderr);
    if (message.startsWith(SUBJECT_TAKEN)) return { ok: false, status: 409, error: message, code: 'taken' };
    return { ok: false, status: 422, error: message };
  }
  return { ok: false, status: 503, error: 'le CLI a échoué' };
}

const MARK_LINE = /^Marque (\S+)/m;
/** Début du refus de précondition de `sujet marquer` (code 2, stderr). */
export const MARK_REFUSAL = 'Marquage impossible : ';

/**
 * `sujet marquer` : ligne `Marque <id> <étape> …` sur stdout ; code 2 « Marquage impossible : … » = précondition → 409
 * `cli-refused` avec la raison, tout autre code 2 = usage refusé (400) ; code 1 (verrou non obtenu, écriture impossible),
 * délai dépassé et le reste → 503. Le serveur relit etapes.json après la sortie : seul le succès compte ici.
 */
function translateSubjectMark(exit: CliExit): LaunchResult {
  const id = exit.stdout.match(MARK_LINE)?.[1];
  if (exit.timedOut) return id ? { ok: true, id } : { ok: false, status: 503, error: 'le CLI n’a pas répondu à temps' };
  if (exit.code === 0) return id ? { ok: true, id } : { ok: false, status: 503, error: 'le CLI n’a pas rendu de confirmation' };
  if (exit.code === 2) {
    const message = usageMessage(exit.stderr);
    if (message.startsWith(MARK_REFUSAL)) {
      return { ok: false, status: 409, error: 'marquage impossible', code: 'cli-refused', reason: message.slice(MARK_REFUSAL.length) };
    }
    return { ok: false, status: 400, error: message };
  }
  return { ok: false, status: 503, error: 'le CLI a échoué' };
}

const CLOSE_LINE = /^Clôture demandée : (\S+)/m;
/** Début du refus de précondition de `sujet suivi clore` (code 2, stderr). */
export const CLOSE_REFUSAL = 'Clôture impossible : ';

/**
 * `sujet suivi clore` : ligne `Clôture demandée : <sujet> <version>` sur stdout ; code 2 « Clôture impossible : … » =
 * précondition → 409 `cli-refused` avec la raison, tout autre code 2 = usage refusé (400) ; le reste → 503.
 */
function translateFollowupClose(exit: CliExit): LaunchResult {
  const id = exit.stdout.match(CLOSE_LINE)?.[1];
  if (exit.timedOut) return id ? { ok: true, id } : { ok: false, status: 503, error: 'le CLI n’a pas répondu à temps' };
  if (exit.code === 0) return id ? { ok: true, id } : { ok: false, status: 503, error: 'le CLI n’a pas rendu de confirmation' };
  if (exit.code === 2) {
    const message = usageMessage(exit.stderr);
    if (message.startsWith(CLOSE_REFUSAL)) {
      return { ok: false, status: 409, error: 'clôture impossible', code: 'cli-refused', reason: message.slice(CLOSE_REFUSAL.length) };
    }
    return { ok: false, status: 400, error: message };
  }
  return { ok: false, status: 503, error: 'le CLI a échoué' };
}

/** Début du refus motivé de `agenticos autonomie` (code 2, stderr) ; même texte que `AUTONOMY_PREFIX`. */
export const AUTONOMY_REFUSAL = 'Autonomie impossible : ';

/**
 * `agenticos autonomie` : code 0 = écrit (ou déjà dans cet état) ; code 2 « Autonomie impossible : … » = refus motivé → 409
 * `cli-refused` ; autre code 2 = usage refusé (400) ; le reste → 503. Le serveur relit le fichier après la sortie.
 */
function translateAutonomy(exit: CliExit): LaunchResult {
  if (exit.timedOut) return { ok: false, status: 503, error: 'le CLI n’a pas répondu à temps' };
  if (exit.code === 0) return { ok: true, id: 'autonomie' };
  if (exit.code === 2) {
    const message = usageMessage(exit.stderr);
    if (message.startsWith(AUTONOMY_REFUSAL)) {
      return { ok: false, status: 409, error: 'réglage refusé', code: 'cli-refused', reason: message.slice(AUTONOMY_REFUSAL.length) };
    }
    return { ok: false, status: 400, error: message };
  }
  return { ok: false, status: 503, error: 'le CLI a échoué' };
}

/** Début d'un refus ou d'un échec motivé de `agenticos schedule` (stderr) ; même texte que `SCHEDULE_PREFIX`. */
export const SCHEDULE_REFUSAL = 'Planification impossible : ';

/**
 * `agenticos schedule` : code 0 = fait (ou déjà dans cet état) ; code 2 « Planification impossible : … » = refus motivé → 409
 * `cli-refused` avec la raison, autre code 2 = usage refusé (400) ; code 1 avec la même ligne = échec du Planificateur → 503 avec
 * la raison (déjà nettoyée par le CLI : jamais de chemin) ; le reste → 503. Le serveur relit le Planificateur après la sortie.
 */
function translateSchedule(exit: CliExit): LaunchResult {
  if (exit.timedOut) return { ok: false, status: 503, error: 'le CLI n’a pas répondu à temps' };
  if (exit.code === 0) return { ok: true, id: 'planification' };
  const message = usageMessage(exit.stderr);
  if (exit.code === 2) {
    if (message.startsWith(SCHEDULE_REFUSAL)) {
      return { ok: false, status: 409, error: 'planification refusée', code: 'cli-refused', reason: message.slice(SCHEDULE_REFUSAL.length) };
    }
    return { ok: false, status: 400, error: message };
  }
  if (exit.code === 1 && message.startsWith(SCHEDULE_REFUSAL)) {
    return { ok: false, status: 503, error: 'le Planificateur n’a pas pu écrire', reason: message.slice(SCHEDULE_REFUSAL.length) };
  }
  return { ok: false, status: 503, error: 'le CLI a échoué' };
}

const LINK_LINE = /^Sujet (\S+) lié\r?$/m;
/** Début du refus motivé de `sujet lier` (code 2, stderr). */
export const LINK_REFUSAL = 'Rattachement impossible : ';

/**
 * `sujet lier` : ligne `Sujet <id> lié` sur stdout ; code 2 « Rattachement impossible : … » = refus motivé → 422
 * `cli-refused` avec la raison, tout autre code 2 = usage refusé (400) ; code 1 (verrou non obtenu, écriture impossible),
 * délai dépassé sans ligne et le reste → 503. Le serveur relit sujet.yaml après la sortie : seul le succès compte ici.
 */
function translateSubjectLink(exit: CliExit): LaunchResult {
  const id = exit.stdout.match(LINK_LINE)?.[1];
  if (exit.timedOut) return id ? { ok: true, id } : { ok: false, status: 503, error: 'le CLI n’a pas répondu à temps' };
  if (exit.code === 0) return id ? { ok: true, id } : { ok: false, status: 503, error: 'le CLI n’a pas rendu de confirmation' };
  if (exit.code === 2) {
    const message = usageMessage(exit.stderr);
    if (message.startsWith(LINK_REFUSAL)) {
      return { ok: false, status: 422, error: 'rattachement impossible', code: 'cli-refused', reason: message.slice(LINK_REFUSAL.length) };
    }
    return { ok: false, status: 400, error: message };
  }
  return { ok: false, status: 503, error: 'le CLI a échoué' };
}

const ATTACH_LINE = /^Pièce jointe ajoutée : (.+?)\r?$/m;
/** Début du refus motivé de `sujet attach` (code 2, stderr). */
export const ATTACH_REFUSAL = 'Ajout impossible : ';

/**
 * `sujet attach` : ligne `Pièce jointe ajoutée : <nom>` sur stdout (le nom final d'un fichier, l'URL d'un lien) ; le nom
 * revient dans `id`. Code 2 = refus motivé → 422 `cli-refused`, avec le message du CLI (type refusé, sujet clos, doublon
 * impossible…) ; code 1 (verrou non obtenu, écriture impossible), délai dépassé sans ligne et le reste → 503. Le serveur ne
 * relit rien : seul le succès compte ici.
 */
function translateSubjectAttach(exit: CliExit): LaunchResult {
  const name = exit.stdout.match(ATTACH_LINE)?.[1];
  if (exit.timedOut) return name ? { ok: true, id: name } : { ok: false, status: 503, error: 'le CLI n’a pas répondu à temps' };
  if (exit.code === 0) return name ? { ok: true, id: name } : { ok: false, status: 503, error: 'le CLI n’a pas rendu de confirmation' };
  if (exit.code === 2) {
    const message = usageMessage(exit.stderr);
    return { ok: false, status: 422, error: message, code: 'cli-refused', reason: message.startsWith(ATTACH_REFUSAL) ? message.slice(ATTACH_REFUSAL.length) : message };
  }
  return { ok: false, status: 503, error: 'le CLI a échoué' };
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
  const timeoutMs = options.timeoutMs ?? (request.command === 'schedule' ? SCHEDULE_LAUNCH_TIMEOUT_MS : LAUNCH_TIMEOUT_MS);
  const args = cliArgs(request, options.cliPath ?? CLI_PATH);
  const command = request.command === 'continue' || request.command === 'authorize' || request.command === 'subject-new'
    || request.command === 'send-questions' || request.command === 'subject-mark' || request.command === 'subject-link'
    || request.command === 'subject-attach' || request.command === 'subject-followup-close' || request.command === 'autonomy' || request.command === 'schedule' ? request.command : 'run';
  const stdin = request.command === 'continue' ? request.prompt : request.command === 'authorize' ? request.note : undefined;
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
