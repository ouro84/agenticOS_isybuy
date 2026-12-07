// Petits gardes partagés, sans dépendance : un module de bas niveau que tout le reste du serveur peut importer.

/** Objet non nul, tableaux exclus : la forme attendue d'une donnée JSON relue (donnée non fiable). */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Retire un BOM (U+FEFF) en tête de chaîne ; le reste du texte est rendu tel quel. */
export function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}
