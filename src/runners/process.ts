// Mécanique commune des runners : lancement sans shell, lecture ligne à ligne, timeout qui tue l'arbre.

import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { killTree } from './kill.ts';

/** Délai laissé aux flux pour se fermer après la fin du process (un petit-enfant peut garder un tube ouvert). */
const STREAM_GRACE_MS = 3_000;

/** Le process n'a pas pu démarrer : cause à reporter telle quelle dans le CR. */
export class LaunchError extends Error {}

export interface ProcessOptions {
  command: string;
  args: string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
  timeoutMs: number;
  /** Écrit sur l'entrée standard puis fermé ; sans valeur, l'entrée est fermée d'emblée. */
  stdin?: string;
  onSpawn: (pid: number) => void;
  onStdoutLine: (line: string) => void;
  onStderrLine: (line: string) => void;
  /** Erreur d'écriture sur stdin (EPIPE si le process se ferme sans tout lire). */
  onStdinError?: (error: Error) => void;
}

export interface ProcessResult {
  exitCode: number | null;
  timedOut: boolean;
}

export function runProcess(options: ProcessOptions): Promise<ProcessResult> {
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawn(options.command, options.args, {
        cwd: options.cwd,
        env: options.env,
        windowsHide: true,
        stdio: [options.stdin === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
      });
    } catch (error) {
      reject(new LaunchError(`le process n'a pas pu démarrer : ${(error as Error).message}`));
      return;
    }

    let timedOut = false;
    let settled = false;
    const timer = setTimeout(() => {
      timedOut = true;
      if (child.pid !== undefined) killTree(child.pid);
    }, options.timeoutMs);
    const settle = (exitCode: number | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ exitCode, timedOut });
    };

    for (const [stream, onLine] of [[child.stdout, options.onStdoutLine], [child.stderr, options.onStderrLine]] as const) {
      if (!stream) continue;
      stream.setEncoding('utf8');
      createInterface({ input: stream, crlfDelay: Infinity }).on('line', onLine);
    }

    if (child.stdin && options.stdin !== undefined) {
      // Sans cet écouteur, un EPIPE lève une exception non gérée et tue le worker.
      child.stdin.on('error', (error) => options.onStdinError?.(error));
      child.stdin.end(options.stdin, 'utf8');
    }

    child.once('error', (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new LaunchError(`le process n'a pas pu démarrer : ${error.message}`));
    });
    child.once('spawn', () => {
      if (child.pid !== undefined) options.onSpawn(child.pid);
    });
    child.once('exit', (code) => {
      setTimeout(() => settle(code), STREAM_GRACE_MS).unref();
    });
    child.once('close', (code) => settle(code));
  });
}
