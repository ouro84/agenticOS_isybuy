// Boîte « À décider » (#41, ADR-0038) : lecture du rôle recette d'un run. Plomberie neutre : aucun id d'action ici.

import type { IndexedRun, RunIndex } from './index.ts';

/** Rôle lu dans l'instantané du run (`meta.action.provides`), donnée modifiable : sert au tri, jamais à une ligne de commande (ADR-0015). */
const providesOf = (run: Pick<IndexedRun, 'meta'>): unknown => (run.meta.action as { provides?: unknown } | null | undefined)?.provides;

/**
 * Ce run est-il une recette (D183, D217) ? Son instantané porte `provides: 'recette'`, ou, pour une suite
 * (`agenticos continue` n'écrit jamais `provides`), la racine de sa chaîne le porte et a la même action.
 */
export function isRecetteRun(entry: IndexedRun, index: Pick<RunIndex, 'get' | 'rootOf'>): boolean {
  if (providesOf(entry) === 'recette') return true;
  if (!entry.meta.parentRunId) return false;
  const rootId = index.rootOf(entry.folder);
  const root = rootId === null ? undefined : index.get(rootId);
  return root !== undefined && providesOf(root) === 'recette' && root.meta.actionId === entry.meta.actionId;
}
