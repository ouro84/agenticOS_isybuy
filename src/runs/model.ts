// Modèle d'un run claude (#81, ADR-0042).
//
// Le choix au lancement est une liste fermée d'alias de Claude Code : il passe au CLI par `--modele` et revient d'un
// meta.json synchronisé (Rejouer, suites), donc il est revalidé à chaque lecture (ADR-0015).

/** Alias proposés au lancement, du moins cher au plus cher. */
export const MODEL_CHOICES = ['haiku', 'sonnet', 'opus'] as const;
export type ModelChoice = typeof MODEL_CHOICES[number];

export function isModelChoice(value: unknown): value is ModelChoice {
  return typeof value === 'string' && (MODEL_CHOICES as readonly string[]).includes(value);
}
