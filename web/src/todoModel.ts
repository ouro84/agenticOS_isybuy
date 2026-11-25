// Modèle pur de la to-do Notion côté web (#37, ADR-0030) : groupes Now / Next / Later / Sans horizon, âge de la lecture,
// état du bandeau, recherche de la palette. Aucune dépendance au DOM ni à React : testable par `node --test`.
// Les données viennent de `todo.json` (non fiable, ADR-0015) : le serveur les a revalidées, le client ne fait que
// vérifier ce qu'il met dans un lien.

import type { TodoItemView, TodoJourney, TodoReadyView } from './api.ts';
import { formatAgo, formatClock } from './format.ts';

/** Âge au-delà duquel la lecture est dite ancienne et Rafraîchir devient le bouton primaire. */
export const TODO_STALE_MS = 30 * 60_000;
/** Lignes montrées dans un couloir replié (Later, Sans horizon) avant « Voir les N autres ». */
export const COLLAPSED_LANE_SHOWN = 2;
/** Plafond de lignes « Suivre : … » de la palette. */
export const PALETTE_FOLLOW_LIMIT = 8;

export type LaneId = 'now' | 'next' | 'later' | 'none';

export interface TodoLane {
  id: LaneId;
  label: string;
  items: TodoItemView[];
}

const LANE_OF: Record<string, LaneId> = { Now: 'now', Next: 'next', Later: 'later' };
const LANE_LABELS: Record<LaneId, string> = { now: 'Now', next: 'Next', later: 'Later', none: 'Sans horizon' };

/** Now, Next, Later toujours présents (même vides) ; « Sans horizon » seulement s'il a des lignes. L'ordre du cache est gardé. */
export function groupTodo(items: readonly TodoItemView[]): TodoLane[] {
  const lanes: TodoLane[] = (['now', 'next', 'later', 'none'] as const).map((id) => ({ id, label: LANE_LABELS[id], items: [] }));
  for (const item of items) {
    const id = (item.horizon !== null && LANE_OF[item.horizon]) || 'none';
    lanes.find((lane) => lane.id === id)?.items.push(item);
  }
  return lanes.filter((lane) => lane.id !== 'none' || lane.items.length > 0);
}

/** Minutes écoulées depuis la lecture (arrondi inférieur, jamais négatif) ; null sans date lisible. */
export function readAgeMinutes(readAt: string | null, now: number): number | null {
  const time = readAt ? Date.parse(readAt) : Number.NaN;
  return Number.isNaN(time) ? null : Math.max(0, Math.floor((now - time) / 60_000));
}

export function isStale(readAt: string | null, now: number): boolean {
  const time = readAt ? Date.parse(readAt) : Number.NaN;
  return !Number.isNaN(time) && now - time > TODO_STALE_MS;
}

export type BandState = 'fresh' | 'reading' | 'failed' | 'stale' | 'truncated' | 'empty' | 'never';
export type BandTone = 'run' | 'fail' | 'stale' | 'warn' | '';

/**
 * État du bandeau, premier cas vrai : lecture en cours, échec (dernier run final plus récent que le cache), jamais lue,
 * vide, ancienne (> 30 min), tronquée, sinon fraîche. La liste gardée reste affichée pendant une lecture et après un échec.
 */
export function bandState(view: TodoReadyView, now: number): BandState {
  if (view.runningRunId !== null) return 'reading';
  if (view.lastFailure !== null) return 'failed';
  if (view.readAt === null) return 'never';
  if (view.items.length === 0) return 'empty';
  if (isStale(view.readAt, now)) return 'stale';
  if (view.truncated) return 'truncated';
  return 'fresh';
}

/** Une liste est montrée dès que le cache a des lignes, quel que soit l'état (lecture, échec, ancienne). */
export const hasList = (view: TodoReadyView): boolean => view.items.length > 0;

/** Rafraîchir est le bouton primaire quand la liste est ancienne ou n'a jamais été lue. */
export function refreshIsPrimary(view: TodoReadyView, now: number): boolean {
  return view.readAt === null || isStale(view.readAt, now);
}

/** Rafraîchir est indisponible pendant une lecture ; la raison s'écrit à côté. */
export const REFRESH_WHY = 'Une lecture tourne déjà.';

export const BAND_TONES: Record<BandState, BandTone> = {
  fresh: '',
  reading: 'run',
  failed: 'fail',
  stale: 'stale',
  truncated: 'warn',
  empty: '',
  never: '',
};

export interface Readout {
  /** Légende (haut). */
  label: string;
  /** Pictogramme de statut devant la légende ; null : aucun. */
  glyph: 'EN_COURS' | 'ECHEC' | 'TIMEOUT' | null;
  /** Valeur (Oxanium 28 px). */
  value: string;
  /** Détail (bas). */
  detail: string;
  /** Lien de détail ajouté après `detail` : le run en cours ou le CR de l'échec. */
  link: { label: string; runId: string } | null;
}

/** Relevé de lecture du bandeau : une légende, une valeur, un détail, selon l'état. */
export function readoutOf(view: TodoReadyView, state: BandState, now: number): Readout {
  const kept = view.readAt === null ? 'aucune liste gardée' : `liste de ${formatClock(view.readAt).slice(0, 5)} gardée`;
  switch (state) {
    case 'reading':
      return {
        label: view.runningSince ? 'Lecture en cours depuis' : 'Lecture en cours',
        glyph: 'EN_COURS',
        value: view.runningSince ? formatClock(view.runningSince).slice(0, 5) : 'En cours',
        detail: `${kept} ·`, link: { label: 'voir le run', runId: view.runningRunId ?? '' } };
    case 'failed':
      return {
        label: 'Lecture échouée',
        glyph: 'ECHEC',
        value: formatClock(view.lastFailure?.at).slice(0, 5),
        detail: `${kept} ·`,
        link: { label: 'voir le CR', runId: view.lastFailure?.runId ?? '' },
      };
    case 'stale':
      return { label: 'Dernière lecture', glyph: 'TIMEOUT', value: formatAgo(view.readAt, now), detail: `lue à ${formatClock(view.readAt).slice(0, 5)}`, link: null };
    case 'truncated':
      return { label: 'Dernière lecture', glyph: 'TIMEOUT', value: formatClock(view.readAt).slice(0, 5), detail: `${view.items.length} lignes, liste tronquée`, link: null };
    case 'empty':
      return { label: 'Dernière lecture', glyph: null, value: formatClock(view.readAt).slice(0, 5), detail: 'aucune ligne à votre nom', link: null };
    case 'never':
      return { label: 'Dernière lecture', glyph: null, value: '—', detail: 'jamais lue', link: null };
    default:
      return { label: 'Dernière lecture', glyph: null, value: formatClock(view.readAt).slice(0, 5), detail: formatAgo(view.readAt, now), link: null };
  }
}

/** Seules les adresses http(s) deviennent des liens : `todo.json` est une donnée modifiable (ADR-0015). */
export function safeHref(url: string): string | null {
  return /^https?:\/\//i.test(url) ? url : null;
}

const MARKS = /\p{M}+/gu;
const fold = (text: string): string => text.toLowerCase().normalize('NFD').replace(MARKS, '');

export const REFRESH_LABEL = 'Rafraîchir la to-do Notion';
const COMMAND_WORDS = 'rafraichir actualiser relancer lire lecture to-do todo notion roadmap';
const GROUP_WORDS = ['notion', 'todo', 'to-do', 'roadmap'];

/** Commande « Rafraîchir la to-do Notion » : chaque mot tapé se trouve dans ses mots-clés. Sans texte : toujours. */
export function matchesRefreshCommand(query: string): boolean {
  const terms = fold(query).split(/\s+/).filter(Boolean);
  const haystack = fold(`${REFRESH_LABEL} ${COMMAND_WORDS}`);
  return terms.every((term) => haystack.includes(term));
}



/**
 * Lignes « Suivre : titre » de la palette : seulement les lignes non suivies, jamais sans texte. Le mot « suivre » vise la
 * commande et ne filtre rien. Un mot-clé du groupe (« notion », « todo ») montre les lignes par horizon, Now en tête ;
 * sinon chaque mot tapé doit se trouver dans le titre, le statut, l'horizon ou la clé Jira.
 */
export function matchFollowItems(items: readonly TodoItemView[], query: string): TodoItemView[] {
  const terms = fold(query).split(/\s+/).filter(Boolean);
  if (terms.length === 0) return [];
  const words = terms.filter((term) => !(term.length >= 4 && 'suivre'.startsWith(term)));
  const order: Record<string, number> = { Now: 0, Next: 1, Later: 2 };
  const rank = (item: TodoItemView): number => (item.horizon === null ? 3 : (order[item.horizon] ?? 3));
  const ranked = items.filter((item) => item.subjectId === null).sort((a, b) => rank(a) - rank(b));
  const groupWide = words.every((term) => term.length >= 3 && GROUP_WORDS.some((word) => word.startsWith(term)));
  if (groupWide) return ranked.slice(0, PALETTE_FOLLOW_LIMIT);
  const text = (item: TodoItemView): string => fold(`${item.title} ${item.status ?? ''} ${item.horizon ?? ''} ${item.jiraKey ?? ''}`);
  return ranked.filter((item) => words.every((term) => text(item).includes(term))).slice(0, PALETTE_FOLLOW_LIMIT);
}

/** Résumé d'un parcours du menu « Suivre » : « 5 étapes · de Cadrage à Recette », « 1 étape · Cadrage », « aucune étape ». */
export function journeySummary(journey: Pick<TodoJourney, 'stepCount' | 'first' | 'last'>): string {
  if (journey.stepCount <= 0 || journey.first === null) return 'aucune étape';
  if (journey.stepCount === 1 || journey.last === null || journey.last === journey.first) return `${journey.stepCount} ${journey.stepCount > 1 ? 'étapes' : 'étape'} · ${journey.first}`;
  return `${journey.stepCount} étapes · de ${journey.first} à ${journey.last}`;
}

/** Phrase d'état de la bande d'accueil : morceaux (`bold` en gras), pictogramme, ton, lien éventuel. */
export interface StripLine {
  tone: BandTone;
  glyph: 'EN_COURS' | 'ECHEC' | 'TIMEOUT' | null;
  parts: { text: string; bold?: boolean }[];
  link: { label: string; runId: string } | null;
}

const clock = (iso: string | null | undefined): string => formatClock(iso).slice(0, 5);

/** « Lecture en cours · lancée à 14:51 », « Lu à 14:32 », « Lu il y a 42 min », « Jamais lue » : la forme courte du relevé. */
export function stripLineOf(view: TodoReadyView, state: BandState, now: number): StripLine {
  const tone = BAND_TONES[state];
  switch (state) {
    case 'reading':
      return {
        tone, glyph: 'EN_COURS', link: { label: 'voir le run', runId: view.runningRunId ?? '' },
        parts: [{ text: 'Lecture en cours', bold: true }, { text: view.runningSince ? `lancée à ${clock(view.runningSince)} ·` : '·' }],
      };
    case 'failed':
      return {
        tone, glyph: 'ECHEC', link: { label: 'voir le CR', runId: view.lastFailure?.runId ?? '' },
        parts: [
          { text: `Dernière lecture échouée à ${clock(view.lastFailure?.at)}`, bold: true },
          { text: view.readAt ? `· liste de ${clock(view.readAt)} ·` : '· aucune liste gardée ·' },
        ],
      };
    case 'stale':
      return { tone, glyph: 'TIMEOUT', link: null, parts: [{ text: `Lu ${formatAgo(view.readAt, now)}`, bold: true }] };
    case 'truncated':
      return { tone, glyph: 'TIMEOUT', link: null, parts: [{ text: `Lu à ${clock(view.readAt)} ·` }, { text: `${view.items.length} lignes, liste tronquée`, bold: true }] };
    case 'never':
      return { tone, glyph: null, link: null, parts: [{ text: 'Jamais lue', bold: true }] };
    default:
      return { tone, glyph: null, link: null, parts: [{ text: 'Lu à' }, { text: clock(view.readAt), bold: true }] };
  }
}

/** Lignes Now montrées dans la bande d'accueil. */
export const STRIP_NOW_SHOWN = 3;
