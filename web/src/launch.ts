// Lecture d'un refus du serveur au lancement : le code HTTP dit ce qui s'est passé, le message dit quoi y faire.
import { launchIssueOf, launchTitle } from './launchOutcome.ts';

export interface LaunchFailure {
  status: number;
  title: string;
  message: string;
  /** Run en cause : le run EN_COURS d'un doublon (409) ou le run créé dont le worker n'a pas démarré (500). */
  runId: string | null;
}

export function describeLaunchError(err: unknown): LaunchFailure {
  // Titre et lecture du refus : issue d'un lancement (launchOutcome.ts, #200).
  const issue = launchIssueOf(err);
  return { status: issue.status, title: launchTitle(issue), message: issue.message, runId: issue.runId };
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
