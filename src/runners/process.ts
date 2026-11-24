// Mécanique commune des runners : lancement sans shell, lecture ligne à ligne, timeout et Stop qui tuent l'arbre.
// Un seul kill part (le premier du minuteur ou de l'abandon), et jamais après l'événement `exit` : le pid a pu être
// réattribué (ADR-0011).

import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { createInterface } from 'node:readline';
import { killTree } from './kill.ts';
import type { KillResult } from './kill.ts';

/** Délai laissé aux flux pour se fermer après la fin du process (un petit-enfant peut garder un tube ouvert). */
const STREAM_GRACE_MS = 3_000;

/** Sans `exit` dans ce délai après le kill, le process est déclaré sans réponse et l'issue part quand même. */
export const UNRESPONSIVE_AFTER_KILL_MS = 10_000;

/** Le process n'a pas pu démarrer : cause à reporter telle quelle dans le CR. */
export class LaunchError extends Error {}

/** Auteur du kill : le minuteur du timeout ou l'abandon (Stop, run clos par un autre écrivain). */
export type KilledBy = 'timeout' | 'stop';

export interface ProcessOptions {
  command: string;
  args: string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
  timeoutMs: number;
  /** Écrit sur l'entrée standard puis fermé ; sans valeur, l'entrée est fermée d'emblée. */
  stdin?: string;
  /** Abandon (Stop) : tue l'arbre si le process n'est pas encore sorti ; déjà abandonné → aucun spawn. */
  signal?: AbortSignal;
  onSpawn: (pid: number) => void;
  onStdoutLine: (line: string) => void;
  onStderrLine: (line: string) => void;
  /** Erreur d'écriture sur stdin (EPIPE si le process se ferme sans tout lire). */
  onStdinError?: (error: Error) => void;
  /** Résultat du kill, pour le transcript (échec de taskkill, process déjà sorti). */
  onKill?: (result: KillResult, by: KilledBy) => void;
  /** Kill de l'arbre ; `killTree` par défaut (injectable pour les tests du minuteur). */
  kill?: (pid: number) => KillResult;
  /** Délai sans `exit` après le kill avant de déclarer le process sans réponse ; 10 s par défaut (tests). */
  unresponsiveMs?: number;
  /**
   * Arme le minuteur du timeout et rend sa fonction de désarmement ; `setTimeout` par défaut. Injectable pour que les
   * tests du minuteur le déclenchent sur un fait observé plutôt qu'au bout d'une durée (issue #32).
   */
  setTimer?: (onTimeout: () => void, ms: number) => () => void;
}

/** Minuteur réel : `setTimeout`, désarmé par `clearTimeout`. */
const realTimer = (onTimeout: () => void, ms: number) => {
  const handle = setTimeout(onTimeout, ms);
  return () => clearTimeout(handle);
};

export interface ProcessResult {
  exitCode: number | null;
  /** Le minuteur a tué en premier. */
  timedOut: boolean;
  /** L'abandon a tué en premier (ou le signal était abandonné avant le spawn : rien n'a tourné). */
  stopped: boolean;
  /** Pas d'`exit` 10 s après le kill, quel qu'en soit l'auteur : l'issue part sans attendre davantage. */
  unresponsive: boolean;
  /** Le process a été lancé ; false quand le signal était abandonné avant le spawn (rien n'a tourné). */
  launched: boolean;
}

export function runProcess(options: ProcessOptions): Promise<ProcessResult> {
  return new Promise((resolve, reject) => {
    const { signal } = options;
    // Stop arrivé entre la prise de place et le spawn : le runner ne démarre jamais.
    if (signal?.aborted) {
      resolve({ exitCode: null, timedOut: false, stopped: true, unresponsive: false, launched: false });
      return;
    }
    const kill = options.kill ?? killTree;
    let child: ChildProcess | undefined;
    let exited = false;
    let settled = false;
    let killedBy: KilledBy | null = null;
    let unresponsive = false;
    let disarmTimer: (() => void) | undefined;
    let unresponsiveTimer: NodeJS.Timeout | undefined;

    const settle = (exitCode: number | null) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve({ exitCode, timedOut: killedBy === 'timeout', stopped: killedBy === 'stop', unresponsive, launched: true });
    };
    const killOnce = (by: KilledBy) => {
      // Process sorti (pid peut-être réattribué), kill déjà parti, ou pas de pid : rien à tuer.
      if (exited || settled || killedBy !== null || child?.pid === undefined) return;
      killedBy = by;
      disarmTimer?.();
      signal?.removeEventListener('abort', onAbort);
      const result = kill(child.pid);
      options.onKill?.(result, by);
      if (exited) return;
      unresponsiveTimer = setTimeout(() => {
        if (exited) return;
        unresponsive = true;
        settle(null);
      }, options.unresponsiveMs ?? UNRESPONSIVE_AFTER_KILL_MS);
      unresponsiveTimer.unref();
    };
    function onAbort() {
      killOnce('stop');
    }
    function cleanup() {
      disarmTimer?.();
      clearTimeout(unresponsiveTimer);
      signal?.removeEventListener('abort', onAbort);
    }

    // Écouteur posé avant le spawn : un abandon pendant le démarrage n'est jamais perdu.
    signal?.addEventListener('abort', onAbort, { once: true });
    try {
      child = spawn(options.command, options.args, {
        cwd: options.cwd,
        env: options.env,
        windowsHide: true,
        stdio: [options.stdin === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
      });
    } catch (error) {
      cleanup();
      reject(new LaunchError(`le process n'a pas pu démarrer : ${(error as Error).message}`));
      return;
    }
    const spawned = child;

    disarmTimer = (options.setTimer ?? realTimer)(() => killOnce('timeout'), options.timeoutMs);

    for (const [stream, onLine] of [[spawned.stdout, options.onStdoutLine], [spawned.stderr, options.onStderrLine]] as const) {
      if (!stream) continue;
      stream.setEncoding('utf8');
      createInterface({ input: stream, crlfDelay: Infinity }).on('line', onLine);
    }

    if (spawned.stdin && options.stdin !== undefined) {
      // Sans cet écouteur, un EPIPE lève une exception non gérée et tue le worker.
      spawned.stdin.on('error', (error) => options.onStdinError?.(error));
      spawned.stdin.end(options.stdin, 'utf8');
    }

    spawned.once('error', (error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new LaunchError(`le process n'a pas pu démarrer : ${error.message}`));
    });
    spawned.once('spawn', () => {
      if (spawned.pid !== undefined) options.onSpawn(spawned.pid);
    });
    spawned.once('exit', (code) => {
      // Désarme le minuteur et l'abandon dès la sortie : plus aucun kill ne peut partir vers ce pid.
      exited = true;
      disarmTimer?.();
      clearTimeout(unresponsiveTimer);
      signal?.removeEventListener('abort', onAbort);
      setTimeout(() => settle(code), STREAM_GRACE_MS).unref();
    });
    spawned.once('close', (code) => settle(code));
  });
}
