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
  if (id.startsWith('launch:')) return 'Lancement';
  if (id.startsWith('marks:')) return 'Marques de lecture';
  if (id.startsWith('search:')) return 'Recherche';
  if (id.startsWith('events:')) return 'Flux en direct';
  if (id.startsWith('cloud-')) return 'Runs cloud';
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

// --- Lecture en langage de PO (ADR-0059, #131) -------------------------------------------------
// Le bandeau tient sur une ligne : ce qui ne va pas, et ce que ça empêche. Le message du serveur (nom d'outil, chemin,
// commande) n'apparaît qu'une fois le bandeau déplié, comme détail technique.

export interface IssueView {
  error: HealthError;
  /** Vrai quand le problème empêche un geste (lancer, faire tourner une action) ; faux : point à surveiller. */
  blocking: boolean;
  /** Ce qui ne va pas, en une phrase terminée par un point. */
  headline: string;
  /** Ce que ça empêche ou change pour Arnaud, en une phrase terminée par un point. */
  effect: string;
}

/** Nom lisible d'un connecteur tiré de l'id `connecteur:<nom>` (le serveur ne le donne que dans son message). */
function connectorName(id: string): string {
  const name = id.slice(id.indexOf(':') + 1);
  const known: Readonly<Record<string, string>> = { notion: 'Notion', jira: 'Jira', outlook: 'Outlook' };
  return Object.hasOwn(known, name) ? known[name] : name.charAt(0).toUpperCase() + name.slice(1);
}

/** Phrase de PO d'une erreur de /api/health, et si elle bloque un geste. Pure. */
export function issueView(error: HealthError): IssueView {
  const warning = error.level === 'warning';
  const view = (blocking: boolean, headline: string, effect: string): IssueView => ({ error, blocking: blocking && !warning, headline, effect });
  const { id } = error;
  if (id === SERVER_UNREACHABLE_ID) return view(true, 'iZy OS ne répond plus.', 'L’écran peut être périmé, et rien ne se lance.');
  if (id === HEALTH_UNREADABLE_ID) return view(false, 'L’état du serveur est illisible.', 'Les écrans gardent leur dernière lecture.');
  if (id === 'claude') return view(true, 'Claude Code est introuvable sur ce poste.', 'Aucun run ne peut démarrer.');
  if (id === 'login') {
    return warning
      ? view(false, 'La connexion de Claude Code est à vérifier.', 'Les runs tournent encore. Reconnectez-vous avant qu’elle ne lâche.')
      : view(true, 'Claude Code n’est plus connecté.', 'Aucun run ne peut démarrer.');
  }
  if (id === 'claude-lent') return view(false, 'Claude démarre lentement.', 'Les runs mettent plus de temps à démarrer.');
  if (id.startsWith('connecteur:')) {
    const name = connectorName(id);
    return view(true, `${name} est déconnecté.`, `Les actions qui passent par ${name} ne peuvent pas tourner.`);
  }
  if (id === 'connecteurs:jamais') return view(false, 'Les connecteurs n’ont jamais été vérifiés.', 'On ignore si Notion, Jira et Outlook répondent.');
  if (id === 'connecteurs:ancienne') return view(false, 'La vérification des connecteurs est ancienne.', 'Leur état affiché peut être faux.');
  if (id.startsWith('connecteurs')) return view(false, 'La vérification des connecteurs a échoué.', 'On ne sait plus si les connecteurs répondent.');
  if (id.startsWith('launch:')) return view(true, 'Un lancement a échoué.', 'Le run demandé n’a pas démarré.');
  if (id.startsWith('answers:')) return view(true, 'Vos réponses n’ont pas été enregistrées.', 'Le run qui les attend ne peut pas reprendre.');
  if (id.startsWith('orphelin:')) return view(false, 'Un run s’est arrêté sans compte rendu.', 'Ouvrez-le pour lire sa cause, puis rejouez-le.');
  if (id.startsWith('planificateur')) return view(false, 'Le planificateur de tâches est illisible.', 'Les prochains passages planifiés peuvent manquer.');
  if (id === 'config' || id.startsWith('config:')) return view(false, 'Un réglage d’iZy OS est ignoré.', 'La valeur par défaut s’applique à sa place.');
  if (id.startsWith('persona')) return view(false, 'Des répliques d’iZy sont écartées.', 'iZy en dit un peu moins.');
  if (id.startsWith('autonomie')) return view(false, 'Le réglage d’autonomie est à corriger.', 'Les gestes automatiques peuvent ne pas partir.');
  if (id.startsWith('marks:')) return view(false, 'Une marque de lecture est illisible.', 'Un CR lu peut revenir comme non lu.');
  if (id.startsWith('search:')) return view(false, 'La recherche dans les CR est incomplète.', 'Une recherche peut manquer des runs.');
  if (id.startsWith('events:')) return view(false, 'Le direct est coupé en partie.', 'Les écrans se mettent à jour moins vite.');
  if (id.startsWith('cloud-')) return view(false, 'Les runs cloud sont à vérifier.', 'Des runs du cloud peuvent ne pas revenir.');
  return view(false, 'Un run est illisible.', 'Il peut manquer à la liste des runs.');
}

export interface IssueSplit {
  /** Ce qui bloque un geste : visible sur la ligne repliée. */
  blocking: IssueView[];
  /** Points à surveiller : visibles une fois le bandeau déplié seulement. */
  watch: IssueView[];
}

/** Sépare ce qui bloque un geste de ce qui se surveille, dans l'ordre du serveur. */
export function splitIssues(errors: readonly HealthError[]): IssueSplit {
  const views = errors.map(issueView);
  return { blocking: views.filter((v) => v.blocking), watch: views.filter((v) => !v.blocking) };
}

/**
 * Le bandeau des problèmes serveur s'affiche-t-il ? Jamais sur l'Accueil, dont « Ce qui bloque » porte déjà ces entrées
 * (ADR-0059) ; ailleurs, seulement si au moins un problème bloque un geste. Les points à surveiller seuls ne l'ouvrent pas.
 */
export const showsIssueBanner = (split: IssueSplit, onHome: boolean): boolean => !onHome && split.blocking.length > 0;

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
