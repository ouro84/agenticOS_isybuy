// Dernier ton lu (ADR-0048, D257) : relu au chargement et après chaque fin de run, par `Izy.tsx`. Le tirage d'une fin
// de run lit la vue d'avant elle : le ton dit l'historique dans lequel ce run s'inscrit (une panne d'une action fiable
// garde un ton confiant). Tant que rien n'est lu, ou si la lecture échoue, iZy tire dans les banques neutres.

import { fetchTone } from './toneApi.ts';
import type { ToneView } from './toneApi.ts';

type Fetcher = (signal?: AbortSignal) => Promise<ToneView | null>;

let view: ToneView | null = null;
let inflight: Promise<void> | null = null;
/** Une relecture demandée pendant une lecture en cours : relancée à sa fin (une fin de run indexée après son départ). */
let again: Fetcher | null = null;
const listeners = new Set<() => void>();

export function cachedTone(): ToneView | null {
  return view;
}

/** Abonnement aux changements de vue (`useSyncExternalStore`) ; rend le désabonnement. */
export function subscribeTone(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function start(fetcher: Fetcher): Promise<void> {
  return fetcher()
    .then((next) => {
      if (next === null) return;
      view = next;
      for (const listener of listeners) listener();
    })
    .catch(() => undefined)
    .finally(() => {
      const pending = again;
      again = null;
      inflight = pending ? start(pending) : null;
    });
}

/**
 * Relit la vue. Pendant une lecture en cours, la demande est notée et une seule relecture suit (rafale de fins de run :
 * toutes coalescées en une). La promesse rendue se résout à la fin de la lecture qui couvre la demande. Une erreur garde
 * la vue précédente.
 */
export function refreshTone(fetcher: Fetcher = fetchTone): Promise<void> {
  if (inflight === null) {
    inflight = start(fetcher);
    return inflight;
  }
  again = fetcher;
  return inflight.then(() => inflight ?? undefined);
}

/** Tests : oublie la vue et les abonnés. */
export function resetTone(next: ToneView | null = null): void {
  view = next;
  inflight = null;
  again = null;
  listeners.clear();
}
