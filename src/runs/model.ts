// Modèle d'un run claude (#81, ADR-0042).
//
// Le choix au lancement est une liste fermée d'alias de Claude Code : il passe au CLI par `--modele` et revient d'un
// meta.json synchronisé (Rejouer, suites), donc il est revalidé à chaque lecture (ADR-0015).

/** Alias proposés au lancement, du moins cher au plus cher. */
export const MODEL_CHOICES = ['haiku', 'sonnet', 'opus'] as const;
export type ModelChoice = typeof MODEL_CHOICES[number];

/** `defaultModel` de la configuration : un alias, ou `inherit` (aucun `--model`, modèle de `~\.claude\settings.json`). */
export type DefaultModel = ModelChoice | 'inherit';

/** Modèle passé à `--model` : lettres, chiffres, `.`, `_`, `-`, `:`, `[`, `]`, jamais `-` en tête, 200 caractères au plus. */
export const MODEL_PATTERN = /^[A-Za-z0-9._:[\]][A-Za-z0-9._:[\]-]{0,199}$/;
/** Modèles distincts gardés pour un run : session principale et sous-agents tiennent largement dedans. */
export const MAX_MODELS_PER_RUN = 8;

/** Identifiant de modèle relu (system/init, clés de modelUsage, meta.json) : la forme de `MODEL_PATTERN`. */
export function isModelId(value: unknown): value is string {
  return typeof value === 'string' && MODEL_PATTERN.test(value);
}

/** Coût par modèle relu d'un meta.json : clés au motif, valeurs finies ≥ 0, 8 entrées au plus ; sinon null en entier. */
export function readCostByModel(value: unknown): Record<string, number> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const entries = Object.entries(value);
  if (entries.length === 0 || entries.length > MAX_MODELS_PER_RUN) return null;
  for (const [model, cost] of entries) {
    if (!isModelId(model) || typeof cost !== 'number' || !Number.isFinite(cost) || cost < 0) return null;
  }
  return Object.fromEntries(entries) as Record<string, number>;
}

/**
 * Coût par modèle d'un `result.modelUsage` de claude (`{ "<modèle>": { costUSD, … } }`). Une entrée sans coût lisible
 * ou au nom hors motif est ignorée ; rien de lisible → null.
 */
export function modelCosts(modelUsage: unknown): Record<string, number> | null {
  if (typeof modelUsage !== 'object' || modelUsage === null || Array.isArray(modelUsage)) return null;
  const costs: Record<string, number> = {};
  for (const [model, usage] of Object.entries(modelUsage)) {
    if (Object.keys(costs).length >= MAX_MODELS_PER_RUN) break;
    const cost: unknown = (usage as { costUSD?: unknown } | null)?.costUSD;
    if (isModelId(model) && typeof cost === 'number' && Number.isFinite(cost) && cost >= 0) costs[model] = cost;
  }
  return Object.keys(costs).length > 0 ? costs : null;
}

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
