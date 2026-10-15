// Worker détaché : exécute l'instantané d'action de runs/<id>/meta.json et écrit l'état final (ADR-0002, ADR-0009).

import { existsSync, statSync } from 'node:fs';
import { runClaude } from '../runners/claude.ts';
import type { ClaudeRun } from '../runners/claude.ts';
import { collectOutputs } from '../runners/outputs.ts';
import { LaunchError } from '../runners/process.ts';
import { runScript } from '../runners/script.ts';
import type { ScriptResult } from '../runners/script.ts';
import type { Action } from '../registry/schema.ts';
import { formatDuration } from './report.ts';
import { isFinal, parseStatusLine } from './status.ts';
import type { RunStatus } from './status.ts';
import { appendTranscript, finishRun, readMeta, updateMeta } from './store.ts';

interface Outcome {
  status: RunStatus;
  cause: string | null;
}

export async function runWorker(id: string): Promise<void> {
  // Run déjà final (marqué « worker jamais démarré » par un lecteur trop tôt) : sortir sans rien écrire (ADR-0010).
  if (isFinal(readMeta(id).status)) return;
  // Le worker est le seul écrivain de meta.json : il y écrit lui-même son pid et son début.
  const meta = updateMeta(id, { pid: process.pid, startedAt: new Date().toISOString() });
  const { action } = meta;
  const startedAt = meta.startedAt!;
  const fail = (cause: string) => {
    appendTranscript(id, { stream: 'system', line: `ECHEC : ${cause}` });
    finishRun(id, { status: 'ECHEC', cause }, `Run en échec : ${cause}.`);
  };
  const outputs = (target: Action) => ({ outputs: collectOutputs(target, startedAt) });
  const common = {
    onSpawn: (pid: number) => updateMeta(id, { childPid: pid }),
    env: { AGENTICOS_RUN_ID: id },
  };

  try {
    if (!existsSync(action.cwd) || !statSync(action.cwd).isDirectory()) {
      fail(`dossier de travail introuvable : ${action.cwd}`);
      return;
    }

    switch (action.runner) {
      case 'script': {
        const result = await runScript(action, { ...common, onLine: (event) => appendTranscript(id, event) });
        const outcome = scriptOutcome(result, action.timeoutMs);
        finishRun(id, { ...outcome, exitCode: result.exitCode }, scriptReport(result, action.timeoutMs), outputs(action));
        return;
      }
      case 'claude': {
        const run = await runClaude(action, {
          ...common,
          onEvent: (event) => appendTranscript(id, event),
          onSession: (sessionId) => updateMeta(id, { sessionId }),
        });
        const outcome = claudeOutcome(run, action.timeoutMs);
        finishRun(id, { ...outcome, exitCode: run.exitCode }, claudeReport(run, action.timeoutMs), {
          ...outputs(action),
          costUsd: run.result?.total_cost_usd ?? null,
          ...(run.result?.session_id && { sessionId: run.result.session_id }),
          permissionDenials: run.result?.permission_denials ?? null,
        });
        return;
      }
      case 'cloud-trigger':
        fail('une action cloud-trigger se lit, elle ne se lance pas');
        return;
    }
  } catch (error) {
    const message = error instanceof LaunchError ? error.message : `erreur inattendue du worker : ${(error as Error).stack ?? error}`;
    // Ne jamais laisser le run en EN_COURS si l'état final peut encore s'écrire.
    try {
      if (readMeta(id).status === 'EN_COURS') fail(message);
    } catch {
      // Écriture impossible : le prochain lecteur le marquera orphelin.
    }
  }
}

function timeoutOutcome(timeoutMs: number): Outcome {
  return { status: 'TIMEOUT', cause: `dépassement du délai de ${formatDuration(timeoutMs)}` };
}

function timeoutNote(timeoutMs: number): string {
  return `Le run a dépassé ${formatDuration(timeoutMs)} : le process et ses enfants ont été arrêtés.`;
}

function scriptOutcome(result: ScriptResult, timeoutMs: number): Outcome {
  if (result.timedOut) return timeoutOutcome(timeoutMs);
  const declared = parseStatusLine(result.stdout);
  if (declared) return declared;
  if (result.exitCode === 0) return { status: 'OK', cause: null };
  return { status: 'ECHEC', cause: `code de sortie ${result.exitCode ?? 'inconnu'}` };
}

function scriptReport(result: ScriptResult, timeoutMs: number): string {
  const parts: string[] = [];
  if (result.timedOut) parts.push(timeoutNote(timeoutMs));
  parts.push(result.stdout.length > 0 ? result.stdout.join('\n') : '(aucune sortie)');
  if (result.stderr.length > 0) parts.push('## Erreurs\n\n```\n' + result.stderr.join('\n') + '\n```');
  return parts.join('\n\n');
}

/** Le result fait foi ; le code de sortie n'est consulté qu'en son absence (ADR-0005, R13). */
function claudeOutcome(run: ClaudeRun, timeoutMs: number): Outcome {
  if (run.timedOut) return timeoutOutcome(timeoutMs);
  const { result } = run;
  if (!result) return { status: 'ECHEC', cause: `claude sorti en code ${run.exitCode ?? 'inconnu'} sans résultat` };
  if (result.is_error || (result.subtype && result.subtype !== 'success')) {
    return { status: 'ECHEC', cause: result.subtype ?? 'erreur signalée par claude' };
  }
  const declared = parseStatusLine((result.result ?? '').split(/\r?\n/), 1);
  return declared ?? { status: 'INCONNU', cause: 'ligne STATUT absente en tête du message final' };
}

function claudeReport(run: ClaudeRun, timeoutMs: number): string {
  const parts: string[] = [];
  if (run.timedOut) parts.push(timeoutNote(timeoutMs));
  if (run.result?.result) parts.push(run.result.result);
  else parts.push('(aucun message final)');
  if (!run.result && run.stderrTail.length > 0) parts.push('## Erreurs\n\n```\n' + run.stderrTail.join('\n') + '\n```');
  return parts.join('\n\n');
}
