// Sélecteur de runs de l'écran Run (issue #28) : quels onglets montrer, dans quel ordre. Lecture pure, sans DOM.
import type { RunSummary } from './api.ts';

const startOf = (run: RunSummary): number => {
  const time = Date.parse(run.startedAt ?? run.createdAt);
  return Number.isNaN(time) ? Number.MAX_SAFE_INTEGER : time;
};

/**
 * Onglets du sélecteur, pour le run affiché `currentId` parmi les runs EN_COURS `running`.
 *
 * Ordre stable, pour qu'un onglet ne change pas de place quand un autre run démarre : les runs actifs dans l'ordre de
 * départ (le premier lancé à gauche), puis la file dans l'ordre de passage (rangs inconnus à la fin). Liste vide quand
 * aucun autre run que celui affiché ne tourne ni n'attend : un seul run n'a pas besoin de sélecteur.
 */
export function switcherRuns(running: readonly RunSummary[], currentId: string): RunSummary[] {
  const live = running.filter((run) => run.status === 'EN_COURS');
  if (!live.some((run) => run.id !== currentId)) return [];
  const active = live.filter((run) => !run.queued).sort((a, b) => startOf(a) - startOf(b) || a.id.localeCompare(b.id));
  const queued = live
    .filter((run) => run.queued)
    .sort((a, b) => (a.queuePosition ?? Number.MAX_SAFE_INTEGER) - (b.queuePosition ?? Number.MAX_SAFE_INTEGER));
  return [...active, ...queued];
}
