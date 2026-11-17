// Lecture d'un refus du serveur au lancement : le code HTTP dit ce qui s'est passé, le message dit quoi y faire.
import { ApiError } from './api.ts';

export interface LaunchFailure {
  status: number;
  title: string;
  message: string;
  /** Run en cause : le run EN_COURS d'un doublon (409) ou le run créé dont le worker n'a pas démarré (500). */
  runId: string | null;
}

const TITLES: Record<number, string> = {
  0: 'Serveur injoignable',
  400: 'Paramètres refusés',
  409: 'Déjà en cours',
  413: 'Valeur trop longue',
  415: 'Requête mal formée',
  422: 'Action non lançable',
  429: 'Trop de lancements en même temps',
  500: 'Run créé, mais le worker n’a pas démarré',
  503: 'Le CLI ne répond pas',
};

export function describeLaunchError(err: unknown): LaunchFailure {
  if (err instanceof ApiError) {
    return { status: err.status, title: TITLES[err.status] ?? 'Lancement impossible', message: err.message, runId: err.runId };
  }
  return { status: -1, title: 'Lancement impossible', message: err instanceof Error ? err.message : String(err), runId: null };
}

/**
 * La valeur respecte-t-elle le motif d'un paramètre ? Même règle que le serveur, qui fait foi : la valeur entière doit
 * correspondre. Un motif que le navigateur ne sait pas compiler laisse passer : le serveur tranchera.
 */
export function matchesPattern(pattern: string, value: string): boolean {
  try {
    // Compilé seul d'abord, comme côté serveur : « [0-9]+)|(?:.* » ne doit pas devenir une alternative ancrée.
    new RegExp(pattern, 'u');
    return new RegExp('^(?:' + pattern + ')$', 'u').test(value);
  } catch {
    return true;
  }
}

/** Libellé du lien vers le run en cause. */
export const failureRunLabel = (failure: LaunchFailure): string => (failure.status === 409 ? 'Voir le run en cours' : 'Voir le run');
