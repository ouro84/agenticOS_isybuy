// Runner script : un .ps1 par Windows PowerShell 5.1, ou un exécutable lancé directement, sans shell.

import path from 'node:path';
import type { ScriptAction } from '../registry/schema.ts';
import type { TranscriptEvent } from '../runs/store.ts';
import type { KillResult } from './kill.ts';
import { LaunchError, runProcess } from './process.ts';
import type { KilledBy } from './process.ts';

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

export interface ScriptResult {
  exitCode: number | null;
  stdout: string[];
  stderr: string[];
  timedOut: boolean;
  /** Arrêté par l'abandon (Stop) avant d'être sorti de lui-même. */
  stopped: boolean;
  /** Pas d'exit 10 s après le kill. */
  unresponsive: boolean;
  /** false : Stop arrivé avant le spawn, le script n'a jamais été lancé. */
  launched: boolean;
}

export async function runScript(
  action: ScriptAction,
  options: {
    onSpawn: (pid: number) => void;
    onLine: (event: TranscriptEvent) => void;
    env?: NodeJS.ProcessEnv;
    signal?: AbortSignal;
    onKill?: (result: KillResult, by: KilledBy) => void;
  },
): Promise<ScriptResult> {
  const extension = path.extname(action.command).toLowerCase();
  const env = { ...process.env, ...options.env };
  let command: string;
  let args: string[];
  if (extension === '.ps1') {
    command = POWERSHELL;
    args = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', BOOTSTRAP];
    env.AGENTICOS_SCRIPT = action.command;
    env.AGENTICOS_SCRIPT_ARGS = JSON.stringify(action.args);
  } else if (extension === '.exe' || (process.platform !== 'win32' && extension === '')) {
    command = action.command;
    args = action.args;
  } else {
    throw new LaunchError(`extension non gérée par le runner script : « ${extension || '(aucune)'} » (attendu : .ps1 ou .exe)`);
  }

  const stdout: string[] = [];
  const stderr: string[] = [];
  const result = await runProcess({
    command, args, env, cwd: action.cwd, timeoutMs: action.timeoutMs,
    signal: options.signal, onKill: options.onKill,
    onSpawn: options.onSpawn,
    onStdoutLine: (line) => {
      stdout.push(line);
      options.onLine({ stream: 'stdout', line });
    },
    onStderrLine: (line) => {
      stderr.push(line);
      options.onLine({ stream: 'stderr', line });
    },
  });
  return { ...result, stdout, stderr };
}
