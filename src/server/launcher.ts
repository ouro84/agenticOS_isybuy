// Lancement d'un run depuis le serveur : toujours par le CLI `agenticos run … --detach`, jamais par un runner (ADR-0002).
// Aucun shell : node par son chemin absolu, arguments en tableau ; la sortie du CLI se traduit en réponse HTTP (ADR-0009).

import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import path from 'node:path';
import type { Readable } from 'node:stream';
import type { ParamValues } from '../runs/params.ts';
import { AGENTICOS_ROOT } from '../runs/store.ts';

export const CLI_PATH = path.join(AGENTICOS_ROOT, 'src', 'cli.ts');
/** Au-delà, le CLI est tué ; le worker détaché, lui, survit. */
export const LAUNCH_TIMEOUT_MS = 30_000;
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

export interface LaunchRequest {
  actionId: string;
  /** Valeurs telles que reçues : le CLI les résout lui-même (défauts, chemins depuis la racine d'AgenticOS). */
  params: ParamValues;
  /** Registre chargé par le serveur ; jamais choisi par la requête. */
  registryFile: string;
}

export type LaunchResult =
  | { ok: true; id: string }
  | { ok: false; status: 400 | 409 | 500 | 503; error: string; runId?: string | null };

export type Launcher = (request: LaunchRequest) => Promise<LaunchResult>;

export interface LauncherOptions {
  /** Exécutable node ; `process.execPath` par défaut (une tâche planifiée n'a pas le PATH interactif). */
  nodePath?: string;
  cliPath?: string;
  timeoutMs?: number;
}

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
 * Arguments du CLI : paramètres en `--nom=valeur` (une valeur qui commence par `-` reste une valeur),
 * puis `--detach` et `--registry` en dernier, parce que la dernière occurrence l'emporte dans `parseRunArgs`.
 */
export function cliArgs(request: LaunchRequest, cliPath = CLI_PATH): string[] {
  return [
    cliPath, 'run', request.actionId,
    ...Object.entries(request.params).map(([name, value]) => `--${name}=${value}`),
    '--detach', '--registry', request.registryFile,
  ];
}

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

/** Premier paragraphe de stderr : le message d'usage sans le texte d'aide qui le suit. */
export function usageMessage(stderr: string): string {
  const [first] = stderr.replace(/^﻿/, '').trim().split(/\r?\n[ \t]*\r?\n/, 1);
  const message = (first ?? '').trim();
  return truncateUtf8(message === '' ? 'paramètres refusés par le CLI' : message, MAX_ERROR_BYTES);
}

/**
 * Traduction pure de la sortie du CLI (`--detach`) en réponse. Seul le code 2 laisse passer du stderr au client ;
 * une pile ou tout autre stderr reste dans le journal du serveur. Code 4 : doublon refusé par le CLI, qui fait foi
 * (ADR-0011) → 409 avec l'id du run existant ; code 1 sans id : verrou de la file non obtenu ou CLI en échec → 503.
 */
export function translateCliExit(exit: CliExit): LaunchResult {
  if (exit.spawnError) return { ok: false, status: 503, error: 'le CLI n’a pas pu démarrer' };
  const id = exit.stdout.match(RUN_LINE)?.[1];
  if (exit.timedOut) {
    // Id déjà lu : le run existe et son worker tourne, seul le CLI traînait.
    return id ? { ok: true, id } : { ok: false, status: 503, error: 'le CLI n’a pas répondu à temps' };
  }
  if (exit.code === 0) return id ? { ok: true, id } : { ok: false, status: 503, error: 'le CLI n’a pas rendu d’id' };
  if (exit.code === 2) return { ok: false, status: 400, error: usageMessage(exit.stderr) };
  if (exit.code === 1 && id) return { ok: false, status: 500, error: 'le worker n’a pas pu démarrer', runId: id };
  if (exit.code === 4) {
    return { ok: false, status: 409, error: 'un run identique est déjà en cours', runId: exit.stdout.match(DUPLICATE_LINE)?.[1] ?? null };
  }
  if (exit.code === 1) return { ok: false, status: 503, error: 'file d’attente occupée ou CLI en échec, réessayer' };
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

/** Lance `agenticos run <action> … --detach` et attend sa sortie (`close`, stdout lu en entier), bornée par le délai. */
export function launchByCli(request: LaunchRequest, options: LauncherOptions = {}): Promise<LaunchResult> {
  const nodePath = options.nodePath ?? process.execPath;
  const timeoutMs = options.timeoutMs ?? LAUNCH_TIMEOUT_MS;
  const args = cliArgs(request, options.cliPath ?? CLI_PATH);
  return new Promise((resolve) => {
    let child: ChildProcess;
    try {
      child = spawn(nodePath, args, {
        cwd: AGENTICOS_ROOT, env: cliEnv(), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (error) {
      console.error(`lancement de ${request.actionId} : spawn impossible : ${(error as Error).message}`);
      resolve(translateCliExit({ code: null, signal: null, stdout: '', stderr: '', timedOut: false, spawnError: error as Error }));
      return;
    }
    const stdout = collect(child.stdout);
    const stderr = collect(child.stderr);
    let settled = false;
    let timedOut = false;
    let grace: NodeJS.Timeout | undefined;
    const finish = (exit: Omit<CliExit, 'stdout' | 'stderr' | 'timedOut'>) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearTimeout(grace);
      const full: CliExit = { ...exit, stdout: stdout(), stderr: stderr(), timedOut };
      const result = translateCliExit(full);
      // Usage refusé (400) et doublon (409) sont des réponses normales ; le reste part au journal du serveur.
      if (!result.ok && result.status !== 400 && result.status !== 409) {
        const how = full.spawnError ? `spawn : ${full.spawnError.message}` : timedOut ? 'délai dépassé' : `code ${full.code}${full.signal ? `, signal ${full.signal}` : ''}`;
        console.error(`lancement de ${request.actionId} : ${result.error} (${how})${full.stderr.trim() ? `\n${full.stderr.trim()}` : ''}`);
      }
      resolve(result);
    };
    const timer = setTimeout(() => {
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
