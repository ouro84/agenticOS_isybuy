// Modèle de la file « À décider » (#41, ADR-0038) : logique pure, sans React. Ce que chaque geste touche (D208), le retard,
// le compteur « à relire », l'élément qui s'ouvre après une décision.

import type { DecideItem, DecideQueue } from './decideApi.ts';

/**
 * Filtre « À décider » de l'écran Runs (ADR-0058) : `/runs` (HISTORY_PATH de routes.ts) avec `view=a-decider` (DECIDE_VIEW
 * de filters.ts). Mêmes valeurs, vérifiées par routes-decide.test.ts. L'ancienne adresse `/decider` y redirige.
 */
export const DECIDE_PATH = '/runs?view=a-decider';

/** Lien profond `/runs?view=a-decider&run=<id>` : ouvre l'élément ; sans id, la file seule. */
export const decidePath = (runId?: string): string => (runId ? `${DECIDE_PATH}&run=${encodeURIComponent(runId)}` : DECIDE_PATH);

export type Gesture = 'authorize' | 'refuse' | 'classify';

/**
 * Éléments qu'un geste touche (D208), dans l'ordre reçu. `authorize` : propositions autorisables avec au moins une
 * proposition accordable, révisions validables, recettes ; un brouillon n'a pas de geste groupé « Relu ». `refuse` :
 * propositions. `classify` : questions, révisions, recettes, collectes de pièces (classer = tout écarter, #77), brouillons (`classe`) ; une proposition ne se classe pas (pour
 * elle, classer est refuser).
 */
export function gestureTargets(items: readonly DecideItem[], gesture: Gesture): DecideItem[] {
  return items.filter((it) => {
    switch (gesture) {
      case 'authorize':
        if (it.kind === 'proposition') return it.proposals?.authorizable === true && it.proposals.grantable > 0;
        if (it.kind === 'revision') return it.validatable === true;
        return it.kind === 'recette';
      case 'refuse':
        return it.kind === 'proposition';
      case 'classify':
        return it.kind !== 'proposition';
    }
  });
}

const DAY_MS = 86_400_000;

/** En attente depuis plus de `oubliJours` jours (seuil de `persona.yaml`) ; au seuil exact, pas encore. Date illisible : non. */
export function isOverdue(item: DecideItem, now: number, oubliJours: number): boolean {
  const since = Date.parse(item.waitingSince);
  return Number.isFinite(since) && now - since > oubliJours * DAY_MS;
}

/** Éléments de la boîte CR qui ne sont pas dans la file (D188), par id de run (le run affiché, pas `decideOn`). Sans file lue : toute la boîte. */
export function outsideQueue<T extends { id: string }>(inbox: readonly T[], queue: DecideQueue | null): T[] {
  if (!queue) return [...inbox];
  const queued = new Set(queue.items.map((it) => it.run.id));
  return inbox.filter((it) => !queued.has(it.id));
}

/** « À relire » = boîte CR moins la file (D188). */
export function rereadOutsideQueue(inbox: readonly { id: string }[], queue: DecideQueue): number {
  return outsideQueue(inbox, queue).length;
}

/**
 * Élément à ouvrir après une décision : le suivant dans la liste, sinon le précédent, sinon null. `decidedId` est l'id du
 * run affiché ou celui qui reçoit le geste (`decideOn`, la racine d'une révision) ; rend l'id du run affiché du voisin.
 */
export function nextOpen(items: readonly DecideItem[], decidedId: string): string | null {
  const i = items.findIndex((it) => it.run.id === decidedId || it.decideOn === decidedId);
  if (i < 0) return null;
  return (items[i + 1] ?? items[i - 1])?.run.id ?? null;
}
