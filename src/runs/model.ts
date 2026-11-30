// Modèle d'un run claude (#81, ADR-0042).
//
// Le choix au lancement est une liste fermée d'alias de Claude Code : il passe au CLI par `--modele` et revient d'un
// meta.json synchronisé (Rejouer, suites), donc il est revalidé à chaque lecture (ADR-0015).

/** Alias proposés au lancement, du moins cher au plus cher. */
export const MODEL_CHOICES = ['haiku', 'sonnet', 'opus'] as const;
export type ModelChoice = typeof MODEL_CHOICES[number];

/** `defaultModel` de la configuration : un alias, ou `inherit` (aucun `--model`, modèle de `~\.claude\settings.json`). */
export type DefaultModel = ModelChoice | 'inherit';

export function isModelChoice(value: unknown): value is ModelChoice {
  return typeof value === 'string' && (MODEL_CHOICES as readonly string[]).includes(value);
}

/**
 * Modèle passé à `--model`, ou undefined pour n'en passer aucun. Ordre : choix au lancement, `model:` du manifeste,
 * fiche d'agent (son `model:` s'applique sans `--model`, ADR-0021), puis `defaultModel`.
 */
export function resolveModel(action: { model?: string; agent?: string }, choice: ModelChoice | null, defaultModel: DefaultModel): string | undefined {
  if (choice !== null) return choice;
  if (action.model !== undefined) return action.model;
  if (action.agent !== undefined) return undefined;
  return defaultModel === 'inherit' ? undefined : defaultModel;
}
