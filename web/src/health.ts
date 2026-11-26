// Erreurs de /api/health telles que le bandeau des problèmes du serveur les affiche (issue #21, #34).
import type { HealthError } from './api.ts';
import { formatClock } from './format.ts';

/** Entrée affichée quand /api/health ne répond plus (#34, D13). */
export const SERVER_UNREACHABLE_ID = 'serveur';
/** Entrée affichée quand /api/health répond en erreur serveur (500…) : la santé est illisible, le serveur n'est pas dit tombé. */
export const HEALTH_UNREADABLE_ID = 'sante';
/** Échecs consécutifs de /api/health avant d'annoncer quoi que ce soit : un raté isolé (veille, rechargement) ne dit rien. */
export const HEALTH_FAILURES_BEFORE_BANNER = 2;
/** Après un premier échec « serveur tombé », relecture rapide (sous le sondage de 10 s) qui tranche entre raté isolé et panne. */
export const HEALTH_RECHECK_MS = 1500;

/** Échecs consécutifs avant le bandeau : 2 dans les deux cas, la relecture rapide (`HEALTH_RECHECK_MS`) tient l'écart court. */
export function failuresBeforeBanner(_kind: 'down' | 'unreadable'): number {
  return HEALTH_FAILURES_BEFORE_BANNER;
}
/** Relance du serveur par sa tâche planifiée (scripts/Install-StartupTask.ps1). */
export const SERVER_TASK_FIX = "Start-ScheduledTask -TaskPath '\\AgenticOS\\' -TaskName serveur";

/** Source d'une erreur de /api/health, d'après le préfixe de son id. */
export function healthSource(id: string): string {
  if (id === 'claude') return 'Claude Code';
  if (id === 'login') return 'Claude Code · login';
  if (id === 'claude-lent') return 'Claude Code · démarrage';
  if (id === SERVER_UNREACHABLE_ID) return 'Serveur';
  if (id === HEALTH_UNREADABLE_ID) return 'Santé du serveur';
  if (id.startsWith('connecteur')) return 'Connecteurs';
  if (id.startsWith('orphelin:')) return 'Run orphelin';
  if (id.startsWith('planificateur')) return 'Planificateur';
  if (id === 'config' || id.startsWith('config:')) return 'Configuration';
  if (id.startsWith('persona')) return 'iZy · persona.yaml';
  if (id === 'journal') return 'Journal hérité';
  if (id.startsWith('launch:')) return 'Lancement';
  if (id.startsWith('marks:') || id.startsWith('state:')) return 'Marques de lecture';
  if (id.startsWith('search:')) return 'Recherche';
  if (id.startsWith('events:')) return 'Flux en direct';
  return 'Index des runs';
}

/** Message sans la commande de réparation qu'il répète (« … Pour réparer : npm … ») quand `fix` la donne à part. */
export function healthMessage(error: HealthError): string {
  if (!error.fix) return error.message;
  const cut = error.message.lastIndexOf(' Pour réparer : ');
  return cut > 0 ? error.message.slice(0, cut) : error.message;
}

/**
 * La réparation est-elle une commande à copier dans PowerShell ? Non pour un run orphelin (on ouvre le run) ni pour les
 * connecteurs (gestes dans claude.ai, en phrase) ; oui pour les autres (npm, claude auth login, Bloc-notes…).
 */
export function fixIsCommand(error: HealthError): boolean {
  return Boolean(error.fix) && !error.runId && !error.id.startsWith('connecteur');
}

/**
 * Entrée « serveur injoignable ». `lastReadAt` : dernier contact réussi avec le serveur (lecture de /api/health), si la
 * page en a eu un ; il dit à quel point l'écran affiché peut être périmé. Heure d'horloge, pas un « il y a » : le
 * message ne se rafraîchit pas.
 */
export function unreachableError(since: string, lastReadAt: string | null = null): HealthError {
  const last = lastReadAt ? ` (dernier contact avec le serveur à ${formatClock(lastReadAt)})` : '';
  return {
    id: SERVER_UNREACHABLE_ID,
    message: `le serveur iZy OS ne répond plus : l’écran affiché peut être périmé${last}, et rien ne se lance. `
      + `Relancer sa tâche planifiée. Pour réparer : ${SERVER_TASK_FIX}`,
    fix: SERVER_TASK_FIX,
    at: since,
  };
}

export function unreadableError(since: string): HealthError {
  return {
    id: HEALTH_UNREADABLE_ID,
    level: 'warning',
    message: 'la santé du serveur est illisible : /api/health répond en erreur. Le serveur répond, mais l’état des problèmes est inconnu '
      + 'et les écrans gardent leur dernière lecture. Ce bandeau disparaît dès que la lecture aboutit.',
    at: since,
  };
}

/**
 * Échec de lecture qui veut dire « serveur tombé » : `status` 0 (fetch rejeté, posé par api.ts) ou 502, 503, 504
 * (passerelle, serveur indisponible). Un abandon, un refus 4xx, un 500 et une erreur de code (TypeError d'un
 * chargeur) n'en sont pas.
 */
export function isUnreachable(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  if ((error as { name?: unknown }).name === 'AbortError') return false;
  const status = (error as { status?: unknown }).status;
  return status === 0 || status === 502 || status === 503 || status === 504;
}

/** Classe un échec de lecture : `down` (injoignable), `unreadable` (autre erreur 5xx), `ignore` (abandon, refus 4xx, autre). */
export function classifyHealthFailure(error: unknown): 'down' | 'unreadable' | 'ignore' {
  if (isUnreachable(error)) return 'down';
  if (typeof error !== 'object' || error === null || (error as { name?: unknown }).name === 'AbortError') return 'ignore';
  const status = (error as { status?: unknown }).status;
  return typeof status === 'number' && status >= 500 ? 'unreadable' : 'ignore';
}

/**
 * Ce que montre le bandeau : le serveur injoignable seul, ou la santé illisible seule (la dernière liste est périmée),
 * sinon les erreurs lues.
 */
export function bannerErrors(
  errors: readonly HealthError[], unreachableSince: string | null, unreadableSince: string | null = null,
  lastReadAt: string | null = null,
): HealthError[] {
  if (unreachableSince !== null) return [unreachableError(unreachableSince, lastReadAt)];
  if (unreadableSince !== null) return [unreadableError(unreadableSince)];
  return [...errors];
}

/**
 * Le bandeau de santé porte-t-il seul cette erreur d'écran ? Oui si elle dit « serveur tombé » ET que le bandeau est en
 * état injoignable (`bannerUnreachable`) : une seule annonce par panne. Sinon l'écran dit son erreur lui-même.
 */
export const coveredByHealthBanner = (error: unknown, bannerUnreachable: boolean): boolean => bannerUnreachable && isUnreachable(error);

/** Phrase d'un encart d'écran : le message d'erreur terminé par un point, et la nouvelle tentative sauf refus permanent (400, 404). */
export function screenErrorMessage(error: Error): string {
  const message = error.message.trim();
  const sentence = /[.!?…»]$/.test(message) ? message : `${message}.`;
  const status = (error as { status?: unknown }).status;
  return status === 400 || status === 404 ? sentence : `${sentence} Nouvelle tentative toutes les 10 s.`;
}
