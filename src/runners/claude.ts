// Runner claude : `claude -p` en stream-json, consigne par l'entrée standard (ADR-0005, ADR-0006).

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { SESSION_ID_PATTERN } from '../registry/schema.ts';
import type { ClaudeSnapshot } from '../registry/schema.ts';
import { AGENTICOS_ROOT } from '../runs/store.ts';
import type { TranscriptEvent } from '../runs/store.ts';
import type { KillResult } from './kill.ts';
import { LaunchError, runProcess } from './process.ts';
import type { KilledBy } from './process.ts';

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

/**
 * Arguments de claude : rien d'autre que le format, le modèle, la reprise d'une suite et les outils déclarés de
 * l'action. Ordre fixe : `-p --output-format stream-json --verbose [--model m] [--resume <sid> --fork-session]
 * [--allowedTools …]`. Jamais d'option de permission (ADR-0006, ADR-0012).
 */
export function claudeArgs(action: ClaudeSnapshot): string[] {
  const args = ['-p', '--output-format', 'stream-json', '--verbose'];
  if (action.model) args.push('--model', action.model);
  if (action.resume !== undefined) {
    // L'instantané est relu d'un meta.json synchronisé : un `resume` en `--…` deviendrait une option de claude.
    if (!SESSION_ID_PATTERN.test(action.resume)) throw new LaunchError(`identifiant de session invalide : ${JSON.stringify(action.resume.slice(0, 80))}`);
    args.push('--resume', action.resume, '--fork-session');
  }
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
  /** Messages d'erreur d'un result en échec (ex. « No conversation found with session ID: … » d'une reprise). */
  errors?: unknown[];
}

export interface ClaudeRun {
  exitCode: number | null;
  timedOut: boolean;
  /** Arrêté par l'abandon (Stop) avant d'être sorti de lui-même : pas de result attendu. */
  stopped: boolean;
  /** Pas d'exit 10 s après le kill. */
  unresponsive: boolean;
  /** false : Stop arrivé avant le spawn, claude n'a jamais été lancé. */
  launched: boolean;
  result: ClaudeResultEvent | null;
  /** Dernier texte de l'agent (événement assistant), pour le CR d'un run arrêté. */
  lastMessage: string | null;
  stderrTail: string[];
}

const STDERR_TAIL = 50;

/** Texte d'un événement assistant (blocs text joints), ou null s'il n'en porte pas. */
export function assistantText(event: unknown): string | null {
  const content = (event as { message?: { content?: unknown } }).message?.content;
  if (!Array.isArray(content)) return null;
  const text = content
    .filter((block): block is { type: 'text'; text: string } => block?.type === 'text' && typeof block.text === 'string')
    .map((block) => block.text)
    .join('\n')
    .trim();
  return text === '' ? null : text;
}

export async function runClaude(
  action: ClaudeSnapshot,
  options: {
    onSpawn: (pid: number) => void;
    onEvent: (event: TranscriptEvent) => void;
    onSession: (sessionId: string) => void;
    env?: NodeJS.ProcessEnv;
    signal?: AbortSignal;
    onKill?: (result: KillResult, by: KilledBy) => void;
  },
): Promise<ClaudeRun> {
  const env = { ...process.env, ...options.env };
  const preamble = preamblePath(env);
  if (!existsSync(preamble)) throw new LaunchError(`préambule introuvable : ${preamble}`);
  if (action.prompt === undefined) throw new LaunchError('consigne absente de l’instantané du run');
  const { command, prefix } = claudeCommand(env);
  const stdin = readFileSync(preamble, 'utf8').trimEnd() + '\n\n' + action.prompt;

  let result: ClaudeResultEvent | null = null;
  let lastMessage: string | null = null;
  const stderrTail: string[] = [];
  const outcome = await runProcess({
    command, args: [...prefix, ...claudeArgs(action)], env, cwd: action.cwd, timeoutMs: action.timeoutMs, stdin,
    signal: options.signal, onKill: options.onKill,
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
      if (event.type === 'assistant') lastMessage = assistantText(event) ?? lastMessage;
    },
    onStderrLine: (line) => {
      stderrTail.push(line);
      if (stderrTail.length > STDERR_TAIL) stderrTail.shift();
      options.onEvent({ stream: 'stderr', line });
    },
    onStdinError: (error) => options.onEvent({ stream: 'system', line: `écriture de la consigne interrompue : ${error.message}` }),
  });
  return { ...outcome, result, stderrTail, lastMessage };
}
