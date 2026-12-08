// Toast Windows de fin de run (R25, ADR-0017) : tout run qui finit hors `OK`, et un `OK` qui porte un résumé
// (ADR-0048), produit une notification du système, cliquable vers le détail du run dans le dashboard. Émis par le
// worker détaché (donc par `agenticos run` et `agenticos continue`, manuels comme planifiés), jamais par le serveur :
// il marche serveur éteint.
//
// Rien de non fiable dans une ligne de commande (ADR-0015) : le libellé d'action, la cause, le résumé et l'identifiant
// du run passent au script fixe `scripts/Show-Toast.ps1` par l'environnement du process, jamais en argument. Le script
// les revalide. La décision (`planToast`) est pure ; le lancement (`notifyRunEnd`) est injectable. Le toast ne fait jamais
// échouer, ni ne ralentit un run : toute erreur avalée et tracée ; le worker n'attend que la fin du toast (`awaitToasts`).

import { closeSync, openSync } from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { readRunTrigger } from '../autonomy/triggers.ts';
import { AUTO_RUNS_PER_DAY_MAX, currentConfig } from '../config.ts';
import { parseResume, RESUME_MAX } from './resume.ts';
import { maskSecrets } from './secrets.ts';
import { isFinal } from './status.ts';
import { autoReadReason } from './autoread.ts';
import type { RunStatus } from './status.ts';
import { AGENTICOS_ROOT, appendTranscript, readAutoFollowUp, readMeta, runPath } from './store.ts';

/**
 * Statuts qui déclenchent un toast : tous les finaux sauf `OK` et `ARRETE` (un arrêt est demandé par Arnaud lui-même,
 * il n'a rien à apprendre d'une notification). Le script revalide la même liste. Un `OK` n'en a un qu'avec son résumé
 * (ADR-0048), décidé à part dans `planToast`.
 */
export const TOAST_STATUSES: readonly RunStatus[] = ['PARTIEL', 'PANNE', 'A_VALIDER', 'A_REPONDRE', 'INCONNU', 'ECHEC', 'TIMEOUT'];

/** Forme d'un id de run créé par `newRunId` : AAAAMMJJ-HHmmss-<action>-<4 hex>. Reprise telle quelle par le script. */
export const TOAST_RUN_ID = /^\d{8}-\d{6}-[a-z0-9-]{1,100}-[0-9a-f]{4}$/;

export const TOAST_LABEL_MAX = 80;
export const TOAST_CAUSE_MAX = 200;

const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f]/g;

export interface ToastInput {
  id: string;
  status: RunStatus;
  cause: string | null;
  /** Libellé de l'action, tel que l'instantané du run le porte. */
  label: string;
  /** Geste automatique parti (ADR-0047) : le corps dit « Décidé par iZy OS » au lieu du statut. */
  auto?: boolean;
  /**
   * Résumé du CR en une phrase (ADR-0048). Un `OK` n'a de toast qu'avec lui (« Terminé : … ») ; hors `OK`, il fait une
   * troisième ligne. Repassé par la garde ici même : une phrase refusée compte comme absente.
   */
  resume?: string | null;
}

export interface ToastPlan {
  command: string;
  args: string[];
  /** Données du toast, ajoutées à l'environnement du script. */
  env: Record<string, string>;
}

export type ToastDecision = { plan: ToastPlan } | { skip: string };

/**
 * Pourquoi aucun toast ne doit s'afficher, ou null. Interrupteur explicite `AGENTICOS_NO_TOAST=1` (toujours
 * respecté) ; désactivation automatique quand `AGENTICOS_CLAUDE` (faux claude) ou `AGENTICOS_RUNS_DIR` (dossier de
 * test) est défini ; `AGENTICOS_TOAST_FORCE=1` lève la désactivation automatique, pour la vérification manuelle.
 */
export function disabledReason(env: NodeJS.ProcessEnv, platform: NodeJS.Platform): string | null {
  if (platform !== 'win32') return 'système autre que Windows';
  if (env.AGENTICOS_NO_TOAST === '1') return 'AGENTICOS_NO_TOAST=1';
  if (env.AGENTICOS_TOAST_FORCE === '1') return null;
  if (env.AGENTICOS_CLAUDE) return 'AGENTICOS_CLAUDE défini (faux claude)';
  if (env.AGENTICOS_RUNS_DIR) return 'AGENTICOS_RUNS_DIR défini (dossier de test)';
  return null;
}

/** Texte borné, sans caractère de contrôle ni secret reconnaissable ; coupé en points de code, jamais en moitié de paire. */
export function boundedText(text: string | null | undefined, max: number): string {
  const cleaned = maskSecrets((text ?? '').replace(CONTROL_CHARS, ' '), max).replace(/\s+/g, ' ').trim();
  const points = Array.from(cleaned);
  return points.length > max ? `${points.slice(0, max - 1).join('')}…` : cleaned;
}

/** URL du détail d'un run dans le dashboard : route `/runs/:id` (web/src/routes.ts), port de la configuration (ADR-0026). */
export function runDetailUrl(id: string, port = currentConfig().values.port): string {
  return `http://127.0.0.1:${port}/runs/${encodeURIComponent(id)}`;
}

export interface PlanOptions {
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  root?: string;
}

/** Décide s'il faut notifier et avec quoi. Pure : aucune E/S. */
export function planToast(input: ToastInput, options: PlanOptions = {}): ToastDecision {
  const env = options.env ?? process.env;
  const off = disabledReason(env, options.platform ?? process.platform);
  if (off) return { skip: off };
  const resume = boundedText(parseResume(input.resume ?? '').resume, RESUME_MAX);
  if (input.status === 'OK' && resume === '') return { skip: 'statut OK sans résumé' };
  if (input.status !== 'OK' && !TOAST_STATUSES.includes(input.status)) return { skip: `statut ${input.status} sans toast` };
  if (!TOAST_RUN_ID.test(input.id)) return { skip: 'identifiant de run de forme inattendue' };
  const root = options.root ?? AGENTICOS_ROOT;
  const system = env.SystemRoot || env.SYSTEMROOT || 'C:\\Windows';
  return {
    plan: {
      command: path.win32.join(system, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
      args: ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.win32.join(root, 'scripts', 'Show-Toast.ps1')],
      env: {
        AGENTICOS_TOAST_RUN_ID: input.id,
        AGENTICOS_TOAST_STATUS: input.status,
        AGENTICOS_TOAST_LABEL: boundedText(input.label, TOAST_LABEL_MAX),
        AGENTICOS_TOAST_CAUSE: boundedText(input.cause, TOAST_CAUSE_MAX),
        // Seule source du port : la configuration (4680 par défaut) ; le script n'a qu'un repli.
        AGENTICOS_TOAST_PORT: String(currentConfig().values.port),
        // Absente hors geste automatique : l'environnement des autres toasts ne change pas.
        ...(input.auto === true && { AGENTICOS_TOAST_AUTO: '1' }),
        // Absente sans résumé : l'environnement d'un toast d'avant #9 ne change pas.
        ...(resume !== '' && { AGENTICOS_TOAST_RESUME: resume }),
      },
    },
  };
}

export interface CapToastInput {
  id: string;
  /** `autoRunsPerDay` : nombre de départs automatiques du jour, atteint par le run `id`. */
  cap: number;
}

/**
 * Toast « Plafond atteint » (#45, ADR-0050) : le run de déclencheur dont le rang égale le plafond du jour le fait émettre
 * par son worker, une fois par jour, sans état nouveau. Même script, même environnement ; `AGENTICOS_TOAST_KIND=plafond`
 * en change le texte, et le clic ouvre ce run. Pure : aucune E/S.
 */
export function planCapToast(input: CapToastInput, options: PlanOptions = {}): ToastDecision {
  const env = options.env ?? process.env;
  const off = disabledReason(env, options.platform ?? process.platform);
  if (off) return { skip: off };
  if (!TOAST_RUN_ID.test(input.id)) return { skip: 'identifiant de run de forme inattendue' };
  if (!Number.isInteger(input.cap) || input.cap < 1 || input.cap > AUTO_RUNS_PER_DAY_MAX) return { skip: 'plafond hors bornes' };
  const root = options.root ?? AGENTICOS_ROOT;
  const system = env.SystemRoot || env.SYSTEMROOT || 'C:\\Windows';
  return {
    plan: {
      command: path.win32.join(system, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
      args: ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.win32.join(root, 'scripts', 'Show-Toast.ps1')],
      env: {
        AGENTICOS_TOAST_KIND: 'plafond',
        AGENTICOS_TOAST_RUN_ID: input.id,
        AGENTICOS_TOAST_CAP: String(input.cap),
        AGENTICOS_TOAST_PORT: String(currentConfig().values.port),
      },
    },
  };
}

/** Lance le script, stdout et stderr dans `runs/<id>/toast.log` ; rend le pid ou lève. Remplaçable en test. */
export type ToastLauncher = (plan: ToastPlan, id: string) => number | undefined;

/** Fins de toast en cours : `awaitToasts` les attend avant que le worker ne sorte. */
const pending = new Set<Promise<void>>();

/** Attente maximale de la fin d'un toast avant que le worker ne sorte : Show-Toast.ps1 dure environ une seconde. */
export const TOAST_WAIT_MS = 15_000;

/**
 * Attend la fin des toasts lancés, 15 s au plus (jamais d'erreur). À appeler par le worker avant `process.exit` : sans
 * `detached`, Node range l'enfant dans un objet job que Windows ferme avec le parent, et un worker qui sort aussitôt
 * tuerait le toast avant son affichage (vérifié le 27 novembre 2026).
 */
export async function awaitToasts(timeoutMs: number = TOAST_WAIT_MS): Promise<void> {
  if (pending.size === 0) return;
  let timer: NodeJS.Timeout | undefined;
  // Ni le minuteur ni l'enfant ne sont en `unref` : l'attente doit garder la boucle d'événements vivante, sinon Node sort
  // (attente en suspens) et le toast meurt avec le worker.
  const timeout = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, timeoutMs);
  });
  try {
    await Promise.race([Promise.all([...pending]).then(() => undefined), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Jamais `detached: true` (vérifié le 27 novembre 2026) : le serveur et ses workers tournent sous la tâche planifiée,
 * derrière `conhost.exe --headless`. Un powershell détaché n'y a pas de console, sort aussitôt avec le code 0 sans
 * exécuter le script, et le transcript annonçait quand même « toast Windows lancé » : aucun toast n'était affiché.
 * Sans `detached`, le script tourne, mais meurt avec son parent : le worker attend sa fin par `awaitToasts`.
 * `spawnFn` : tests.
 */
export function launchToast(plan: ToastPlan, id: string, spawnFn: typeof spawn = spawn): number | undefined {
  const log = openSync(runPath(id, 'toast.log'), 'a');
  try {
    const child = spawnFn(plan.command, plan.args, {
      env: { ...process.env, ...plan.env },
      windowsHide: true,
      stdio: ['ignore', log, log],
    });
    const ended = new Promise<void>((resolve) => {
      // Une erreur asynchrone (powershell.exe introuvable) ne doit jamais remonter au worker.
      child.on('error', () => resolve());
      child.on('exit', () => resolve());
    });
    pending.add(ended);
    void ended.then(() => pending.delete(ended));
    return child.pid;
  } finally {
    closeSync(log);
  }
}

export interface NotifyDeps {
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  launch?: ToastLauncher;
}

/**
 * Toast « Plafond atteint », au démarrage du worker d'un run de déclencheur (ADR-0050) : relit le champ `declencheur`
 * (donnée modifiable, revalidée) et, si son rang égale le plafond, lance le script. Rien pour un run sans déclencheur ni
 * pour un rang sous le plafond. Ne lève jamais, n'attend rien ; la raison d'un toast ignoré ou en échec est tracée.
 * `cap` : plafond de la configuration, injectable en test.
 */
export function notifyCapReached(id: string, deps: NotifyDeps & { cap?: number } = {}): void {
  try {
    const cap = deps.cap ?? currentConfig().values.autoRunsPerDay;
    const trigger = readRunTrigger((readMeta(id) as { declencheur?: unknown }).declencheur);
    if (trigger === null || cap < 1 || trigger.rang !== cap) return;
    const decision = planCapToast({ id, cap }, { env: deps.env, platform: deps.platform });
    if ('skip' in decision) {
      appendTranscript(id, { stream: 'system', line: `toast Plafond atteint ignoré : ${decision.skip}` });
      return;
    }
    const pid = (deps.launch ?? launchToast)(decision.plan, id);
    appendTranscript(id, { stream: 'system', line: `toast Plafond atteint lancé${pid ? ` (pid ${pid})` : ''}` });
  } catch (error) {
    try {
      appendTranscript(id, { stream: 'system', line: `toast Plafond atteint en échec : ${boundedText((error as Error).message, TOAST_CAUSE_MAX)}` });
    } catch {
      // Rien d'écrit possible : le toast n'est qu'un confort.
    }
  }
}

/**
 * Toast de fin de run : relit le meta.json final, décide, lance. Ne lève jamais, n'attend rien, ne change pas le
 * statut du run ; le résultat est une ligne `system` du transcript (lancé, ignoré pour telle raison, ou en échec).
 */
export function notifyRunEnd(id: string, deps: NotifyDeps = {}): void {
  try {
    const meta = readMeta(id);
    if (!isFinal(meta.status)) return;
    // Un OK sans résumé reste muet (ADR-0048) : rien à apprendre, rien à tracer.
    if (meta.status === 'OK' && !meta.resume) return;
    // Lu d'office (ADR-0061) : lecture silencieuse réussie (ADR-0030), sonde sans départ en échec, maintenance de l'OS ou
    // relevé en OK, même avec un résumé ; une panne, un échec ou un délai gardent leur toast.
    if (autoReadReason(meta) !== null) return;
    // Geste automatique parti (ADR-0047) : le toast dit qu'iZy OS a décidé, pas qu'une décision attend.
    const follow = readAutoFollowUp((meta as { autoFollowUp?: unknown }).autoFollowUp);
    const auto = follow?.outcome === 'lance';
    const cause = auto
      ? (meta.status === 'A_REPONDRE' ? 'réponses envoyées à ta place' : 'propositions autorisées à ta place')
      : meta.cause;
    const decision = planToast(
      { id, status: meta.status, cause, label: meta.action.label, resume: meta.resume ?? null, ...(auto && { auto: true }) },
      { env: deps.env, platform: deps.platform },
    );
    if ('skip' in decision) {
      // Un statut sans toast n'est pas une anomalie : on ne trace que les désactivations et un identifiant hors forme.
      if (meta.status !== 'OK' && !TOAST_STATUSES.includes(meta.status)) return;
      appendTranscript(id, { stream: 'system', line: `toast Windows ignoré : ${decision.skip}` });
      return;
    }
    const pid = (deps.launch ?? launchToast)(decision.plan, id);
    appendTranscript(id, { stream: 'system', line: `toast Windows lancé${pid ? ` (pid ${pid})` : ''}` });
  } catch (error) {
    try {
      appendTranscript(id, { stream: 'system', line: `toast Windows en échec : ${boundedText((error as Error).message, TOAST_CAUSE_MAX)}` });
    } catch {
      // Rien d'écrit possible : le run est déjà final, le toast n'est qu'un confort.
    }
  }
}
