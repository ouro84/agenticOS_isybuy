// Runner claude : `claude -p` en stream-json, consigne par l'entrée standard (ADR-0005, ADR-0006).

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { ClaudeAction } from '../registry/schema.ts';
import { AGENTICOS_ROOT } from '../runs/store.ts';
import type { TranscriptEvent } from '../runs/store.ts';
import { LaunchError, runProcess } from './process.ts';

/** Préambule de l'OS : seule définition du format attendu des agents (ADR-0005). */
export function preamblePath(env = process.env): string {
  return env.AGENTICOS_PREAMBLE ? path.resolve(env.AGENTICOS_PREAMBLE) : path.join(AGENTICOS_ROOT, 'prompts', '_statut.md');
}

/**
 * claude.exe par chemin absolu : claude.cmd est un batch, qui demanderait un shell,
 * et une tâche planifiée n'a pas le PATH interactif. AGENTICOS_CLAUDE le remplace (tests).
 */
export function claudeCommand(env = process.env): { command: string; prefix: string[] } {
  let executable = env.AGENTICOS_CLAUDE;
  if (!executable) {
    if (!env.APPDATA) throw new LaunchError('APPDATA absent : impossible de trouver claude.exe');
    executable = path.join(env.APPDATA, 'npm', 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe');
  }
  if (!existsSync(executable)) throw new LaunchError(`claude introuvable : ${executable}`);
  if (/\.(m?js)$/i.test(executable)) return { command: process.execPath, prefix: [executable] };
  return { command: executable, prefix: [] };
}

/** Arguments de claude : rien d'autre que le format, le modèle et les outils déclarés de l'action. */
export function claudeArgs(action: ClaudeAction): string[] {
  const args = ['-p', '--output-format', 'stream-json', '--verbose'];
  if (action.model) args.push('--model', action.model);
  if (action.allowedTools.length > 0) args.push('--allowedTools', ...action.allowedTools);
  return args;
}

export interface ClaudeResultEvent {
  type: 'result';
  subtype?: string;
  is_error?: boolean;
  result?: string;
  session_id?: string;
  total_cost_usd?: number;
  permission_denials?: unknown[];
}

export interface ClaudeRun {
  exitCode: number | null;
  timedOut: boolean;
  result: ClaudeResultEvent | null;
  stderrTail: string[];
}

const STDERR_TAIL = 50;

export async function runClaude(
  action: ClaudeAction,
  options: {
    onSpawn: (pid: number) => void;
    onEvent: (event: TranscriptEvent) => void;
    onSession: (sessionId: string) => void;
    env?: NodeJS.ProcessEnv;
  },
): Promise<ClaudeRun> {
  const env = { ...process.env, ...options.env };
  const preamble = preamblePath(env);
  if (!existsSync(preamble)) throw new LaunchError(`préambule introuvable : ${preamble}`);
  if (action.prompt === undefined) throw new LaunchError('consigne absente de l’instantané du run');
  const { command, prefix } = claudeCommand(env);
  const stdin = readFileSync(preamble, 'utf8').trimEnd() + '\n\n' + action.prompt;

  let result: ClaudeResultEvent | null = null;
  const stderrTail: string[] = [];
  const outcome = await runProcess({
    command, args: [...prefix, ...claudeArgs(action)], env, cwd: action.cwd, timeoutMs: action.timeoutMs, stdin,
    onSpawn: options.onSpawn,
    onStdoutLine: (line) => {
      if (!line.trim()) return;
      let event: { type?: string; subtype?: string; session_id?: string };
      try {
        event = JSON.parse(line);
      } catch {
        options.onEvent({ stream: 'stdout', line });
        return;
      }
      options.onEvent({ stream: 'claude', event });
      if (event.type === 'system' && event.subtype === 'init' && event.session_id) options.onSession(event.session_id);
      if (event.type === 'result') result = event as ClaudeResultEvent;
    },
    onStderrLine: (line) => {
      stderrTail.push(line);
      if (stderrTail.length > STDERR_TAIL) stderrTail.shift();
      options.onEvent({ stream: 'stderr', line });
    },
    onStdinError: (error) => options.onEvent({ stream: 'system', line: `écriture de la consigne interrompue : ${error.message}` }),
  });
  return { ...outcome, result, stderrTail };
}
