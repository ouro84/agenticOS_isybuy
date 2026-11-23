// État courant d'iZy, partagé entre la miniature de la barre haute et les écrans (accueil, run, toasts).
//
// `Izy.tsx` (toujours monté, dans la barre haute) déduit la mine par `deriveIzy` (state.ts) et la publie ici ; un écran
// qui pose iZy en grand lit la même chose par `useIzyView()` et la passe à `<IzyFigure>`. Un seul calcul, une seule
// vérité : le grand iZy de l'accueil et la miniature ne peuvent pas se contredire.
import { useSyncExternalStore } from 'react';
import type { RunStatus } from '../api.ts';
import { izyStateOf } from './IzyFigure.tsx';
import type { IzyState } from './IzyFigure.tsx';
import type { IzyActivity, IzyExpression } from './state.ts';

export interface IzySnapshot {
  /** Un des six états du robot (un par mine). */
  state: IzyState;
  /** Mine de `state.ts`, dont l'état du robot est la traduction une pour une. */
  expression: IzyExpression;
  /** Pastille : A_VALIDER, PANNE, ECHEC, INCONNU ; undefined sans pastille. */
  mark: RunStatus | undefined;
  /** Runs EN_COURS démarrés et en file. */
  activity: IzyActivity;
  /** Mine en clair (« un run est en cours »). */
  mood: string;
}

let current: IzySnapshot = {
  state: 'calme',
  expression: 'neutre',
  mark: undefined,
  activity: { active: 0, queued: 0 },
  mood: 'tout est calme',
};
const listeners = new Set<() => void>();

const same = (a: IzySnapshot, b: IzySnapshot): boolean =>
  a.expression === b.expression &&
  a.mark === b.mark &&
  a.mood === b.mood &&
  a.activity.active === b.activity.active &&
  a.activity.queued === b.activity.queued;

/** Publié par `Izy.tsx` à chaque rendu ; ne prévient que si quelque chose a changé. */
export function publishIzy(next: Omit<IzySnapshot, 'state'>): void {
  const snapshot: IzySnapshot = { ...next, state: izyStateOf(next.expression) };
  if (same(current, snapshot)) return;
  current = snapshot;
  for (const listener of listeners) listener();
}

export const getIzy = (): IzySnapshot => current;

export function subscribeIzy(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** État courant d'iZy, pour un écran qui le pose en grand. */
export const useIzyView = (): IzySnapshot => useSyncExternalStore(subscribeIzy, getIzy, getIzy);
