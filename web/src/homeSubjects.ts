// Modèle pur de la bande « Sujets récents » de l'accueil (#37, maquette accueil-b) : quels sujets, dans quel ordre, et
// ce que dit chaque tuile (dernière étape, « Ensuite », CR à relire). L'étape suivante est le bloc `next` calculé par le
// serveur (ADR-0032), le même que la page du sujet : ici, seulement la mise en phrase. Aucune dépendance au DOM.

import type { SubjectItem } from './api.ts';
import { nextTextOf } from './subjectModel.ts';
import type { NextText } from './subjectModel.ts';

/** Tuiles montrées sur grand écran ; le téléphone en garde 3 (CSS), « Tous les sujets » mène au reste. */
export const HOME_SUBJECTS_SHOWN = 4;

export type SubjectWithRun = SubjectItem & { lastRun: NonNullable<SubjectItem['lastRun']> };

const timeOf = (item: SubjectWithRun): number => {
  const time = Date.parse(item.lastRun.startedAt ?? item.lastRun.createdAt);
  return Number.isNaN(time) ? 0 : time;
};

/** Sujets suivis (actifs) qui ont un run rattaché, le dernier run le plus récent d'abord ; `limit` au plus. */
export function recentSubjects(items: readonly SubjectItem[], limit: number = HOME_SUBJECTS_SHOWN): SubjectWithRun[] {
  return items
    .filter((item): item is SubjectWithRun => item.status === 'actif' && item.lastRun !== null)
    .sort((a, b) => timeOf(b) - timeOf(a) || (a.id < b.id ? -1 : 1))
    .slice(0, limit);
}

export type BandCase = 'list' | 'none' | 'norun';

/** Cas de la bande : des sujets avec run (`list`), aucun sujet suivi (`none`), des sujets sans run rattaché (`norun`). */
export function bandCase(items: readonly SubjectItem[]): BandCase {
  const followed = items.filter((item) => item.status === 'actif');
  if (followed.length === 0) return 'none';
  return followed.some((item) => item.lastRun !== null) ? 'list' : 'norun';
}

/** Nombre de sujets suivis (actifs). */
export const followedCount = (items: readonly SubjectItem[]): number => items.filter((item) => item.status === 'actif').length;

export interface SubjectTile {
  id: string;
  title: string;
  status: NonNullable<SubjectItem['lastRun']>['status'];
  /** Étape du parcours que porte l'action du dernier run (libellé donné par le serveur, sinon son identifiant) ; null hors parcours. */
  stepLabel: string | null;
  /** Début du dernier run, sinon sa création. */
  when: string;
  next: NextText;
  unread: number;
}

/** Ce que dit la tuile d'un sujet à dernier run : « Ensuite » est le bloc `next` du serveur (ADR-0032), mis en phrase. */
export function tileOf(item: SubjectWithRun): SubjectTile {
  const { lastRun } = item;
  return {
    id: item.id,
    title: item.title,
    status: lastRun.status,
    stepLabel: lastRun.stepId === null ? null : (lastRun.stepLabel ?? lastRun.stepId),
    when: lastRun.startedAt ?? lastRun.createdAt,
    next: nextTextOf(item.next),
    unread: item.unread,
  };
}
