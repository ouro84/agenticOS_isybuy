// Dernier ton lu (ADR-0048, D257) : relu au chargement et après chaque fin de run, par `Izy.tsx`. Le tirage d'une fin
// de run lit la vue d'avant elle : le ton dit l'historique dans lequel ce run s'inscrit (une panne d'une action fiable
// garde un ton confiant). Tant que rien n'est lu, ou si la lecture échoue, iZy tire dans les banques neutres.

import { fetchTone } from './toneApi.ts';
import type { ToneView } from './toneApi.ts';

let view: ToneView | null = null;
let inflight: Promise<void> | null = null;

export function cachedTone(): ToneView | null {
  return view;
}

/** Relit la vue ; une lecture en cours est partagée. Une erreur garde la vue précédente. */
export function refreshTone(fetcher: (signal?: AbortSignal) => Promise<ToneView | null> = fetchTone): Promise<void> {
  inflight ??= fetcher()
    .then((next) => {
      if (next !== null) view = next;
    })
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

/** Tests : oublie la vue. */
export function resetTone(next: ToneView | null = null): void {
  view = next;
  inflight = null;
}
