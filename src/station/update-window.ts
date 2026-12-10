// Fenêtre de mise à jour (#50, D506) : arrêter le serveur et réinstaller les dépendances seulement quand aucun run local
// ne tourne et qu'aucune tâche planifiée ne tourne ni ne part dans la marge. Les routines lancent `src\cli.ts` sans passer
// par le serveur : un `npm ci` sous leurs pieds les ferait tomber. Lecture seule : un run orphelin n'est pas marqué ici.

import { isActive, isQueued } from '../runs/queue.ts';
import type { QueueMeta } from '../runs/queue.ts';
import { WORKER_START_GRACE_MS } from '../runs/store.ts';
import type { ScheduledTask } from '../server/schedule.ts';

/** Marge avant le prochain départ planifié (D506). */
export const UPDATE_MARGIN_MS = 30 * 60_000;
/** Nom de la tâche du serveur dans `scheduleFolder` (Install-StartupTask.ps1) : elle tourne toujours, elle ne compte pas. */
export const SERVER_TASK = 'serveur';

export type WindowRun = QueueMeta;

export interface WindowInput {
  now: number;
  host: string;
  isAlive: (pid: number) => boolean;
  runs: readonly WindowRun[];
  tasks: readonly ScheduledTask[];
  scheduleFolder: string;
  margeMs: number;
}

export interface WindowResult {
  libre: boolean;
  /** Runs locaux en cours (actifs, en file ou en train de démarrer). */
  runs: string[];
  /** Tâches qui tournent ou attendent leur tour, hors serveur. */
  taches: string[];
  /** Prochain départ planifié parmi les tâches actives, hors serveur ; null s'il n'y en a pas. */
  prochaine: { tache: string; depart: string } | null;
  /** Une phrase par cause d'attente. */
  raisons: string[];
}

/** Run qui tourne ici : actif, en file, ou créé il y a moins que la grâce de démarrage du worker. */
function busyRun(run: WindowRun, input: WindowInput): boolean {
  if (run.status !== 'EN_COURS') return false;
  const ctx = { now: input.now, isAlive: input.isAlive, host: input.host };
  if (isActive(run, ctx) || isQueued(run, ctx)) return true;
  if (run.host && run.host.toLowerCase() !== input.host.toLowerCase()) return false;
  const created = Date.parse(run.createdAt);
  return typeof run.pid !== 'number' && !run.startedAt && !Number.isNaN(created) && input.now - created <= WORKER_START_GRACE_MS;
}

/** Juge la fenêtre. Pure. */
export function judgeWindow(input: WindowInput): WindowResult {
  const runs = input.runs.filter((run) => busyRun(run, input)).map((run) => run.id);
  const isServer = (task: ScheduledTask) => task.folder.toLowerCase() === input.scheduleFolder.toLowerCase() && task.name.toLowerCase() === SERVER_TASK;
  const watched = input.tasks.filter((task) => !isServer(task) && task.state !== 'Disabled');
  const fullName = (task: ScheduledTask) => `${task.folder}${task.name}`;
  const taches = watched.filter((task) => task.state === 'Running' || task.state === 'Queued').map(fullName);
  let prochaine: WindowResult['prochaine'] = null;
  let nextAt = Number.POSITIVE_INFINITY;
  for (const task of watched) {
    const at = task.nextRunAt === null ? Number.NaN : Date.parse(task.nextRunAt);
    if (Number.isNaN(at) || at < input.now || at >= nextAt) continue;
    nextAt = at;
    prochaine = { tache: fullName(task), depart: task.nextRunAt! };
  }
  const raisons: string[] = [];
  if (runs.length > 0) raisons.push(`${runs.length} run(s) en cours : ${runs.slice(0, 5).join(', ')}${runs.length > 5 ? '…' : ''}`);
  if (taches.length > 0) raisons.push(`tâche(s) en cours : ${taches.slice(0, 5).join(', ')}${taches.length > 5 ? '…' : ''}`);
  if (prochaine !== null && nextAt - input.now < input.margeMs) {
    raisons.push(`${prochaine.tache} part dans ${Math.max(0, Math.floor((nextAt - input.now) / 60_000))} min (marge de ${Math.round(input.margeMs / 60_000)} min)`);
  }
  return { libre: raisons.length === 0, runs, taches, prochaine, raisons };
}
