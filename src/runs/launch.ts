// Lancement d'un run : anti-doublon et création sous le verrou de la file, démarrage du worker détaché, puis attente
// de sa fin sauf --detach (ADR-0009, ADR-0011). Un run en file attend dans son worker : la file est transparente ici.

import { spawn } from 'node:child_process';
import { hostname } from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { questionsParamOf } from '../registry/schema.ts';
import type { Action } from '../registry/schema.ts';
import { LOCK_WAIT_MS, LockTimeoutError, withQueueLock } from './lock.ts';
import type { ParamValues } from './params.ts';
import { snapshotAction } from './params.ts';
import { canStart, findDuplicate, linkDuplicateKey, queueOrder, queuePosition, scanRecentRuns } from './queue.ts';
import { EXIT_DUPLICATE, exitCodeFor, isFinal } from './status.ts';
import { AGENTICOS_ROOT, createRun, finishRun, isAlive, isForeignHost, markOrphan, runPath } from './store.ts';
import type { RunInvocation, RunLink, RunMeta } from './store.ts';

const CLI_PATH = path.join(AGENTICOS_ROOT, 'src', 'cli.ts');
const POLL_MS = 500;

/**
 * Démarre le worker ; rend son pid, ou null avec le run déjà passé en ECHEC.
 * `createRun` et l'échec de spawn sont les deux seules écritures du lanceur, toutes deux avant l'existence
 * d'un worker : le pid et `startedAt` sont écrits par le worker lui-même (ADR-0010).
 */
function startWorker(id: string): Promise<number | null> {
  return new Promise((resolve) => {
    // Une fois le worker lancé, un `error` tardif ne doit pas faire du lanceur un second écrivain.
    let settled = false;
    const fail = (message: string) => {
      if (settled) return;
      settled = true;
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
      if (settled) return;
      if (child.pid === undefined) {
        fail('pid absent');
        return;
      }
      settled = true;
      child.unref();
      resolve(child.pid);
    });
  });
}

type Admission = { created: RunMeta; position: number | null } | { duplicateOf: string } | { refusal: string };

/**
 * Cible d'envoi non finie, locale, du même run d'origine (clé `questions:<origine>`, ADR-0031) : le lien relu par
 * `normalizeMeta` est déjà revalidé, et seule une action à paramètre `questions` est une cible (un `questionsFrom`
 * ajouté à la main sur un run ordinaire n'en fait pas une).
 */
function findSendDuplicate(metas: readonly RunMeta[], originId: string, host: string): RunMeta | null {
  for (const meta of queueOrder(metas)) {
    if (isFinal(meta.status) || isForeignHost(meta, host) || meta.parentRunId) continue;
    if (meta.questionsFrom?.runId === originId && Array.isArray(meta.action?.params) && questionsParamOf(meta.action) !== null) return meta;
  }
  return null;
}

/**
 * Sous le verrou de la file : anti-doublon puis création du run (ADR-0011). Un candidat doublon passe d'abord par
 * markOrphan, pour qu'un run au worker mort ne bloque pas un relancement. La position « En file » est une prévision
 * calculée en traitant le nouveau run comme s'il avait déjà son worker. `guard` (suite autorisée) s'exécute après
 * l'anti-doublon et avant la création : un message de refus empêche le run (une suite en cours reste un doublon, code 4).
 */
function admit(snapshot: Action, params: ParamValues, invocation: RunInvocation, link: RunLink, guard?: () => string | null): Admission {
  const now = Date.now();
  const host = hostname();
  const { metas, unreadable } = scanRecentRuns(now);
  if (unreadable.busy > 0) {
    console.error(`Avertissement : ${unreadable.busy} run(s) récent(s) illisible(s) pour l'instant ; l'anti-doublon ne les voit pas.`);
  }
  // Même définition que pour les runs existants : la clé se déduit du meta à venir (suite : continue:<parent>). Une cible
  // d'envoi a la clé `questions:<origine>` (ADR-0031) : le texte composé change à chaque envoi, la clé par paramètres
  // ne servirait à rien.
  const originId = link.questionsFrom?.runId ?? null;
  const key = linkDuplicateKey({ actionId: snapshot.id, params, parentRunId: link.parentRunId ?? null, action: snapshot, invocation });
  let candidates = metas;
  for (;;) {
    const duplicate = originId !== null ? findSendDuplicate(candidates, originId, host) : findDuplicate(candidates, key, { host });
    if (!duplicate) break;
    if (!isFinal(markOrphan(duplicate.id).status)) return { duplicateOf: duplicate.id };
    candidates = candidates.filter((meta) => meta.id !== duplicate.id);
  }
  const refusal = guard?.() ?? null;
  if (refusal !== null) return { refusal };
  const created = createRun(snapshot, params, invocation, link);
  const ctx = { now, isAlive, host };
  // Le CLI est vivant : son pid tient lieu de celui du worker qu'il va lancer.
  const self = { ...created, pid: process.pid };
  const position = canStart(self, metas, ctx) ? null : queuePosition(self, metas, ctx);
  return { created, position };
}

/**
 * Lance un run. `link` porte les champs de lien (Rejouer, Continuer), transmis à createRun. `prebuilt` : `action` est
 * déjà l'instantané à exécuter (suite construite par buildContinuation) ; il n'est pas repassé par snapshotAction,
 * qui relirait la consigne du registre et la substituerait. `guard` : contrôle sous le verrou avant la création du run
 * (« suite autorisée déjà existante », ADR-0015) ; son message sort sur stderr et le code est 2.
 */
export async function launchRun(
  action: Action,
  params: ParamValues,
  invocation: RunInvocation,
  options: { lockWaitMs?: number; link?: RunLink; prebuilt?: boolean; guard?: () => string | null } = {},
): Promise<number> {
  const link = options.link ?? {};
  let snapshot: Action;
  if (options.prebuilt) snapshot = action;
  else {
    try {
      snapshot = snapshotAction(action, params);
    } catch (error) {
      // Consigne ou skill_file devenu illisible depuis le chargement du registre, ou dossier d'add_dirs refusé
      // (introuvable, pas un dossier, racine de volume) : aucun run créé (code 2, ADR-0009).
      console.error(`Lancement impossible pour ${action.id} : ${(error as Error).message}`);
      return 2;
    }
  }
  let admission: Admission;
  try {
    admission = await withQueueLock(() => admit(snapshot, params, invocation, link, options.guard), { waitMs: options.lockWaitMs ?? LOCK_WAIT_MS });
  } catch (error) {
    if (!(error instanceof LockTimeoutError)) throw error;
    // Aucun run créé, aucun id sur stdout : le serveur traduit en 503.
    console.error(`file d'attente occupée : verrou non obtenu en ${Math.round((options.lockWaitMs ?? LOCK_WAIT_MS) / 1000)} s`);
    return 1;
  }
  if ('refusal' in admission) {
    console.error(admission.refusal);
    return 2;
  }
  if ('duplicateOf' in admission) {
    console.log(`Doublon ${admission.duplicateOf}`);
    console.error(
      link.questionsFrom
        ? `Doublon : une cible des questions de ${link.questionsFrom.runId} tourne déjà (run ${admission.duplicateOf}) ; aucun run créé.`
        : link.parentRunId
        ? `Doublon : une suite de ${link.parentRunId} tourne déjà (run ${admission.duplicateOf}) ; aucun run créé.`
        : `Doublon : ${action.id} tourne déjà avec les mêmes paramètres (run ${admission.duplicateOf}) ; aucun run créé.`,
    );
    return EXIT_DUPLICATE;
  }
  const { created } = admission;
  const { id } = created;
  console.log(`Run ${id}`);
  if (admission.position !== null) console.log(`En file (position ${admission.position})`);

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
