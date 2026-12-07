// Lancement d'un run : anti-doublon et création sous le verrou de la file, démarrage du worker détaché, puis attente
// de sa fin sauf --detach (ADR-0009, ADR-0011). Un run en file attend dans son worker : la file est transparente ici.

import { spawn } from 'node:child_process';
import { hostname } from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { readAutonomy } from '../autonomy/file.ts';
import { triggerDecision } from '../autonomy/triggers.ts';
import { currentConfig } from '../config.ts';
import type { Action } from '../registry/schema.ts';
import { writeRunCorrections } from './corrections.ts';
import { resolveModel } from './model.ts';
import type { DefaultModel, ModelChoice } from './model.ts';
import { LOCK_WAIT_MS, LockTimeoutError, withQueueLock } from './lock.ts';
import type { ParamValues } from './params.ts';
import { snapshotAction } from './params.ts';
import { canStart, findDuplicate, linkDuplicateKey, queuePosition, scanRecentRuns } from './queue.ts';
import { takeRunsSnapshot } from './reader.ts';
import type { RunsSnapshot } from './reader.ts';
import { collectTriggerRuns } from './triggers.ts';
import { EXIT_DUPLICATE, exitCodeFor, isFinal } from './status.ts';
import { DEPOT_COPY, findImported } from '../cloud/depot.ts';
import { cloudKey } from '../cloud/run-cloud.ts';
import { AGENTICOS_ROOT, createRun, finishRun, isAlive, markOrphan, runPath, writeJsonAtomic } from './store.ts';
import type { RunInvocation, RunLink, RunMeta } from './store.ts';

const CLI_PATH = path.join(AGENTICOS_ROOT, 'src', 'cli.ts');
const POLL_MS = 500;

/** Préfixe de tout refus d'un départ de déclencheur (codes 4 et 5). */
export const TRIGGER_PREFIX = 'Départ automatique refusé : ';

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

/** Départ d'un déclencheur d'événement (ADR-0050) : source et clé validées par le CLI, plafond de la configuration. */
export interface LaunchTrigger { source: string; key: string; cap: number }

type Admission =
  | { created: RunMeta; position: number | null }
  | { duplicateOf: string }
  | { refusal: string }
  | { triggerRefusal: { code: 4 | 5; reason: string; duplicateOf?: string } }
  | { cloudRefusal: { code: 4 | 5; reason: string; duplicateOf?: string } };

/**
 * Sous le verrou de la file : anti-doublon puis création du run (ADR-0011). Un candidat doublon passe d'abord par
 * markOrphan, pour qu'un run au worker mort ne bloque pas un relancement. La position « En file » est une prévision
 * calculée en traitant le nouveau run comme s'il avait déjà son worker. `guard` (suite autorisée) s'exécute après
 * l'anti-doublon et avant la création : un message de refus empêche le run (une suite en cours reste un doublon, code 4).
 * Un seul instantané de `runs/` (#189), pris ici, sous le verrou, sert à toutes les gardes de la section : déclencheur,
 * rapatriement, anti-doublon et `guard`.
 */
function admit(
  snapshot: Action, params: ParamValues, invocation: RunInvocation, link: RunLink, guard?: (runs: RunsSnapshot) => string | null, trigger?: LaunchTrigger,
): Admission {
  const now = Date.now();
  const host = hostname();
  const runs = takeRunsSnapshot();
  // Garde-fous d'un départ de déclencheur (ADR-0050), avant tout et sous le même verrou que la création : pause, clé déjà
  // vue, plafond du jour, lecture complète de runs/. Un refus n'écrit rien. Sans déclencheur, ni autonomie.json ni runs/
  // ne sont lus ici.
  if (trigger !== undefined) {
    const scan = collectTriggerRuns(now, runs.dir, runs);
    const decision = triggerDecision({ now, pause: readAutonomy(), actionId: snapshot.id, key: trigger.key, cap: trigger.cap, runs: scan.runs, unreadable: scan.unreadable });
    if (!decision.ok) return { triggerRefusal: { code: decision.code, reason: decision.reason, ...(decision.duplicateOf !== undefined && { duplicateOf: decision.duplicateOf }) } };
    link = { ...link, declencheur: { source: trigger.source, cle: trigger.key, at: new Date(now).toISOString(), rang: decision.rang } };
  }
  // Run rapatrié (ADR-0056) : un dépôt ou un passage ne donne qu'un run, quel que soit son statut, dans les 90 jours.
  // Lecture complète de runs/ sous le verrou, échec fermé ; sans `cloud`, rien de plus n'est lu.
  if (link.cloud) {
    const found = findImported(now, snapshot.id, cloudKey(link.cloud), runs.dir, runs);
    if (found.unreadable !== null) return { cloudRefusal: { code: 5, reason: `${found.unreadable} : rapatriement remis à plus tard` } };
    if (found.duplicateOf !== null) return { cloudRefusal: { code: 4, reason: `déjà rapatrié (run ${found.duplicateOf})`, duplicateOf: found.duplicateOf } };
  }
  const { metas, unreadable } = scanRecentRuns(now, { snapshot: runs });
  if (unreadable.busy > 0) {
    console.error(`Avertissement : ${unreadable.busy} run(s) récent(s) illisible(s) pour l'instant ; l'anti-doublon ne les voit pas.`);
  }
  // Même définition que pour les runs existants : la clé se déduit du meta à venir (suite : continue:<parent>,
  // cible d'un envoi : questions:<origine>, ADR-0031).
  const key = linkDuplicateKey({ actionId: snapshot.id, params, parentRunId: link.parentRunId ?? null, questionsFrom: link.questionsFrom ?? null, action: snapshot, invocation });
  let candidates = metas;
  for (;;) {
    const duplicate = findDuplicate(candidates, key, { host });
    if (!duplicate) break;
    const settled = markOrphan(duplicate.id);
    // markOrphan a pu clore le run : les gardes qui suivent relisent son meta.json.
    runs.forget(duplicate.id);
    if (!isFinal(settled.status)) return { duplicateOf: duplicate.id };
    candidates = candidates.filter((meta) => meta.id !== duplicate.id);
  }
  const refusal = guard?.(runs) ?? null;
  if (refusal !== null) return { refusal };
  const created = createRun(snapshot, params, invocation, link, trigger !== undefined ? now : undefined);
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
/**
 * Modèle d'un lancement (ADR-0042) : choix, `model:` du manifeste, fiche d'agent, puis `defaultModel`, posé dans
 * l'instantané que `claudeArgs` revalide. Une suite (instantané déjà construit) a sa propre règle (buildContinuation).
 */
export function withResolvedModel(action: Action, choice: ModelChoice | null, defaultModel: DefaultModel = currentConfig().values.defaultModel): Action {
  if (action.runner !== 'claude') return action;
  const { model: _declared, ...rest } = action;
  const model = resolveModel(action, choice, defaultModel);
  return model === undefined ? rest : { ...rest, model };
}

export async function launchRun(
  action: Action,
  params: ParamValues,
  invocation: RunInvocation,
  options: {
    lockWaitMs?: number; link?: RunLink; prebuilt?: boolean; guard?: (runs: RunsSnapshot) => string | null; trigger?: LaunchTrigger; cloudCopy?: unknown;
  } = {},
): Promise<number> {
  const link = options.link ?? {};
  let snapshot: Action;
  if (options.prebuilt) snapshot = action;
  else {
    try {
      snapshot = snapshotAction(withResolvedModel(action, link.modelChoice ?? null), params);
    } catch (error) {
      // Consigne ou skill_file devenu illisible depuis le chargement du registre, ou dossier d'add_dirs refusé
      // (introuvable, pas un dossier, racine de volume) : aucun run créé (code 2, ADR-0009).
      console.error(`Lancement impossible pour ${action.id} : ${(error as Error).message}`);
      return 2;
    }
  }
  let admission: Admission;
  try {
    admission = await withQueueLock(() => admit(snapshot, params, invocation, link, options.guard, options.trigger), { waitMs: options.lockWaitMs ?? LOCK_WAIT_MS });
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
  if ('triggerRefusal' in admission) {
    // 4 : clé déjà traitée (doublon) ; 5 : pause, plafond ou lecture incomplète, à retenter plus tard. Aucun run créé.
    // Code 4 : même forme que l'anti-doublon (ADR-0011), `<id>` = le run qui a consommé la clé ; stderr dit lequel des deux.
    if (admission.triggerRefusal.duplicateOf !== undefined) console.log(`Doublon ${admission.triggerRefusal.duplicateOf}`);
    console.error(`${TRIGGER_PREFIX}${admission.triggerRefusal.reason}`);
    return admission.triggerRefusal.code;
  }
  if ('cloudRefusal' in admission) {
    // 4 : dépôt ou passage déjà rapatrié ; 5 : runs/ illisible, à retenter au prochain rapatriement. Aucun run créé.
    if (admission.cloudRefusal.duplicateOf !== undefined) console.log(`Doublon ${admission.cloudRefusal.duplicateOf}`);
    console.error(`Rapatriement refusé : ${admission.cloudRefusal.reason}`);
    return admission.cloudRefusal.code;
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
  // Copie du dépôt ou du passage (ADR-0056), avant le worker qui la relit : sans elle, il finit en ECHEC.
  if (options.cloudCopy !== undefined) {
    try {
      writeJsonAtomic(runPath(id, DEPOT_COPY), options.cloudCopy);
    } catch (error) {
      console.error(`Copie du dépôt non écrite pour ${id} : ${(error as Error).message}`);
    }
  }
  console.log(`Run ${id}`);
  if (admission.position !== null) console.log(`En file (position ${admission.position})`);

  // Corrections réinjectées (ADR-0046) : fichier écrit une fois, avant le worker, pour un run sans parent dont l'instantané
  // déclare la clé. Un échec ne bloque pas le run : il part sans corrections.
  try {
    writeRunCorrections(id, snapshot, link.parentRunId ?? null, currentConfig().values.operatorName);
  } catch (error) {
    console.error(`Corrections non écrites pour ${id} : ${(error as Error).message}`);
  }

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
