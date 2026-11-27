// Défilement rendu au retour arrière (#101, D178). Logique pure : la position vit dans `history.state`
// (clé `scrollY`), rien n'est persisté ailleurs. Le câblage (écouteurs, requestAnimationFrame) est dans `routes.ts`.

/** Au-delà, on cesse d'attendre que la page grandisse et on applique le maximum possible. */
export const RESTORE_TIMEOUT_MS = 2000;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Fusionne `{ scrollY: y }` dans l'état d'historique sans perdre les autres clés (objet ; sinon `{ scrollY }`). */
export function withScrollY(state: unknown, y: number): Record<string, unknown> {
  return isRecord(state) ? { ...state, scrollY: y } : { scrollY: y };
}

/** Position enregistrée : entier >= 0 fini, sinon `null` (état absent, étranger ou altéré). */
export function readScrollY(state: unknown): number | null {
  if (!isRecord(state)) return null;
  const y = state.scrollY;
  if (typeof y !== 'number' || !Number.isFinite(y) || y < 0) return null;
  return Math.floor(y);
}

export type RestorePlan = 'apply' | 'wait' | 'giveup';

/**
 * Que faire à cette image : `apply` quand la page est assez haute pour atteindre la cible, `giveup` si
 * l'utilisateur a déjà défilé ou si 2 s sont écoulées (l'appelant applique alors le maximum possible),
 * `wait` sinon (contenu pas encore chargé après le squelette).
 */
export function planRestore(
  target: number,
  doc: { scrollHeight: number; viewport: number },
  elapsedMs: number,
  userMoved: boolean,
): RestorePlan {
  if (userMoved) return 'giveup';
  if (doc.scrollHeight - doc.viewport >= target) return 'apply';
  if (elapsedMs > RESTORE_TIMEOUT_MS) return 'giveup';
  return 'wait';
}

/** Une molette compte comme un geste de l'utilisateur sauf un balayage horizontal (« Précédent » du pavé tactile). */
export function isUserScroll(event: { deltaX: number; deltaY: number }): boolean {
  return Math.abs(event.deltaX) <= Math.abs(event.deltaY);
}
