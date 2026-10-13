// Worker détaché : exécute l'instantané d'action de runs/<id>/meta.json et écrit l'état final (ADR-0002, ADR-0009).

import { existsSync, statSync } from 'node:fs';
import { runScript, ScriptLaunchError } from '../runners/script.ts';
import type { ScriptResult } from '../runners/script.ts';
import { formatDuration } from './report.ts';
import { parseStatusLine } from './status.ts';
import type { RunStatus } from './status.ts';
import { appendTranscript, finishRun, readMeta, updateMeta } from './store.ts';

export async function runWorker(id: string): Promise<void> {
  const meta = updateMeta(id, { pid: process.pid, startedAt: new Date().toISOString() });
  const { action } = meta;
  const fail = (cause: string) => {
    appendTranscript(id, { stream: 'system', line: `ECHEC : ${cause}` });
    finishRun(id, { status: 'ECHEC', cause }, `Run en échec : ${cause}.`);
  };

  try {
    if (!existsSync(action.cwd) || !statSync(action.cwd).isDirectory()) {
      fail(`dossier de travail introuvable : ${action.cwd}`);
      return;
    }

    switch (action.runner) {
      case 'script': {
        const result = await runScript(action, {
          onSpawn: (pid) => updateMeta(id, { childPid: pid }),
          onLine: (event) => appendTranscript(id, event),
          env: { AGENTICOS_RUN_ID: id },
        });
        const outcome = scriptOutcome(result, action.timeoutMs);
        finishRun(id, { ...outcome, exitCode: result.exitCode }, scriptReport(result, outcome.timeoutNote));
        return;
      }
      case 'claude':
        fail('runner claude pas encore disponible (plan 01-03)');
        return;
      case 'cloud-trigger':
        fail('une action cloud-trigger se lit, elle ne se lance pas');
        return;
    }
  } catch (error) {
    const message = error instanceof ScriptLaunchError ? error.message : `erreur inattendue du worker : ${(error as Error).stack ?? error}`;
    // Ne jamais laisser le run en EN_COURS si l'état final peut encore s'écrire.
    try {
      if (readMeta(id).status === 'EN_COURS') fail(message);
    } catch {
      // Écriture impossible : le prochain lecteur le marquera orphelin.
    }
  }
}

function scriptOutcome(result: ScriptResult, timeoutMs: number): { status: RunStatus; cause: string | null; timeoutNote?: string } {
  if (result.timedOut) {
    const limit = formatDuration(timeoutMs);
    return { status: 'TIMEOUT', cause: `dépassement du délai de ${limit}`, timeoutNote: `Le run a dépassé ${limit} : le script et ses process enfants ont été arrêtés.` };
  }
  const declared = parseStatusLine(result.stdout);
  if (declared) return declared;
  if (result.exitCode === 0) return { status: 'OK', cause: null };
  return { status: 'ECHEC', cause: `code de sortie ${result.exitCode ?? 'inconnu'}` };
}

function scriptReport(result: ScriptResult, timeoutNote?: string): string {
  const parts: string[] = [];
  if (timeoutNote) parts.push(timeoutNote);
  parts.push(result.stdout.length > 0 ? result.stdout.join('\n') : '(aucune sortie)');
  if (result.stderr.length > 0) parts.push('## Erreurs\n\n```\n' + result.stderr.join('\n') + '\n```');
  return parts.join('\n\n');
}
