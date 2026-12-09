// Fournisseur des actions d'iZy OS lui-même (registre d'iZy OS hors d'un dossier `.izy-os`) : valeur stockée dans
// meta.json et servie par l'API. Le front a les mêmes constantes (`web/src/provider.ts`).

/** Valeur du champ `provider` des actions de l'OS lui-même, écrite par les runs depuis #51 (ADR-0066, D485). */
export const OS_PROVIDER = 'izy-os';

/** Valeur stockée par les runs d'avant #51 : reconnue à la relecture, jamais réécrite dans un meta.json (D485). */
export const LEGACY_OS_PROVIDER = 'AgenticOS';

/** Vrai pour le fournisseur de l'OS, sous son nom actuel ou sous celui des anciens runs. */
export function isOsProvider(provider: unknown): boolean {
  return provider === OS_PROVIDER || provider === LEGACY_OS_PROVIDER;
}
