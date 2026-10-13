// Runner script : un .ps1 par Windows PowerShell 5.1, ou un exécutable lancé directement, sans shell.

import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import path from 'node:path';
import { createInterface } from 'node:readline';
import type { ScriptAction } from '../registry/schema.ts';
import type { TranscriptEvent } from '../runs/store.ts';
import { killTree } from './kill.ts';

const POWERSHELL = path.join(
  process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe',
);

// Amorce constante : aucune donnée variable n'entre dans la ligne de commande de PowerShell.
// Le chemin du script et ses arguments arrivent par l'environnement (ADR-0009).
// Sortie forcée en UTF-8 : avec -File, PowerShell 5.1 écrit en page OEM et casse les accents.
const BOOTSTRAP = [
  '[Console]::OutputEncoding = [Text.Encoding]::UTF8',
  '$agenticosArgs = [object[]](ConvertFrom-Json $env:AGENTICOS_SCRIPT_ARGS)',
  'if ($null -eq $agenticosArgs) { $agenticosArgs = @() }',
  '& $env:AGENTICOS_SCRIPT @agenticosArgs',
  'exit $LASTEXITCODE',
].join('; ');

/** Délai laissé aux flux pour se fermer après la fin du process (un petit-enfant peut garder un tube ouvert). */
const STREAM_GRACE_MS = 3_000;

export interface ScriptResult {
  exitCode: number | null;
  stdout: string[];
  stderr: string[];
  timedOut: boolean;
}

export class ScriptLaunchError extends Error {}

export function runScript(
  action: ScriptAction,
  options: {
    onSpawn: (pid: number) => void;
    onLine: (event: TranscriptEvent) => void;
    env?: NodeJS.ProcessEnv;
  },
): Promise<ScriptResult> {
  const extension = path.extname(action.command).toLowerCase();
  let child: ChildProcess;
  if (extension === '.ps1') {
    child = spawn(POWERSHELL, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', BOOTSTRAP], {
      cwd: action.cwd,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env,
        ...options.env,
        AGENTICOS_SCRIPT: action.command,
        AGENTICOS_SCRIPT_ARGS: JSON.stringify(action.args),
      },
    });
  } else if (extension === '.exe' || (process.platform !== 'win32' && extension === '')) {
    child = spawn(action.command, action.args, {
      cwd: action.cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ...options.env },
    });
  } else {
    return Promise.reject(new ScriptLaunchError(`extension non gérée par le runner script : « ${extension || '(aucune)'} » (attendu : .ps1 ou .exe)`));
  }

  return new Promise((resolve, reject) => {
    const stdout: string[] = [];
    const stderr: string[] = [];
    let timedOut = false;
    let settled = false;

    const read = (stream: NodeJS.ReadableStream | null, name: 'stdout' | 'stderr', sink: string[]) => {
      if (!stream) return;
      stream.setEncoding('utf8');
      createInterface({ input: stream, crlfDelay: Infinity }).on('line', (line) => {
        sink.push(line);
        options.onLine({ stream: name, line });
      });
    };
    read(child.stdout, 'stdout', stdout);
    read(child.stderr, 'stderr', stderr);

    const timer = setTimeout(() => {
      timedOut = true;
      if (child.pid !== undefined) killTree(child.pid);
    }, action.timeoutMs);

    const settle = (exitCode: number | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ exitCode, stdout, stderr, timedOut });
    };

    child.once('error', (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new ScriptLaunchError(`le script n'a pas pu démarrer : ${error.message}`));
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
