// Lancement d'un run : crée runs/<id>/, démarre le worker détaché, puis attend sa fin sauf --detach (ADR-0009).

import { spawn } from 'node:child_process';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import type { Action } from '../registry/schema.ts';
import type { ParamValues } from './params.ts';
import { snapshotAction } from './params.ts';
import { exitCodeFor, isFinal } from './status.ts';
import { AGENTICOS_ROOT, createRun, finishRun, markOrphan, runPath, updateMeta } from './store.ts';
import type { RunInvocation, RunMeta } from './store.ts';

const CLI_PATH = path.join(AGENTICOS_ROOT, 'src', 'cli.ts');
const POLL_MS = 500;

/** Démarre le worker ; rend son pid, ou null avec le run déjà passé en ECHEC. */
function startWorker(id: string): Promise<number | null> {
  return new Promise((resolve) => {
    const fail = (message: string) => {
      finishRun(id, { status: 'ECHEC', cause: `le worker n'a pas pu démarrer : ${message}` }, `Run en échec : le worker n'a pas pu démarrer (${message}).`);
      resolve(null);
    };
    let child;
    try {
      // Node par son chemin absolu : une tâche planifiée n'a pas le PATH interactif.
      child = spawn(process.execPath, [CLI_PATH, '__worker', id], {
        cwd: AGENTICOS_ROOT, detached: true, stdio: 'ignore', windowsHide: true,
      });
    } catch (error) {
      fail((error as Error).message);
      return;
    }
    child.once('error', (error) => fail(error.message));
    child.once('spawn', () => {
      if (child.pid === undefined) {
        fail('pid absent');
        return;
      }
      updateMeta(id, { pid: child.pid });
      child.unref();
      resolve(child.pid);
    });
  });
}

export async function launchRun(action: Action, params: ParamValues, invocation: RunInvocation): Promise<number> {
  let snapshot: Action;
  try {
    snapshot = snapshotAction(action, params);
  } catch (error) {
    // Consigne devenue illisible depuis le chargement du registre : aucun run créé (code 2, ADR-0009).
    console.error(`Consigne illisible pour ${action.id} : ${(error as Error).message}`);
    return 2;
  }
  const created = createRun(snapshot, params, invocation);
  const { id } = created;
  console.log(`Run ${id}`);

  const pid = await startWorker(id);
  if (pid === null) return report(markOrphan(id));
  if (invocation.detached) return 0;

  let meta: RunMeta = created;
  while (!isFinal(meta.status)) {
    await sleep(POLL_MS);
    meta = markOrphan(id);
  }
  return report(meta);
}

function report(meta: RunMeta): number {
  const duration = meta.durationMs === null ? '' : ` en ${Math.round(meta.durationMs / 1000)}s`;
  console.log(`${meta.status}${meta.cause ? ` — ${meta.cause}` : ''}${duration}`);
  console.log(runPath(meta.id, 'report.md'));
  return exitCodeFor(meta.status);
}
