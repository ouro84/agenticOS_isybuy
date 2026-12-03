// Modèle de l'écran « Aujourd'hui » (#48, ADR-0055) : fonctions pures, sans React ni réseau, testées par
// test/today-model.test.ts. Trois bandes par urgence (D334) : ce qui bloque (D335, D349), la route du jour (D336, D347),
// ensuite (D337, D346). Tout vient des réponses du serveur : file « À décider », santé, agenda, attentes, to-do.

import type { AgendaView, AttenteView, FeedReadState, HealthError, MeetingView } from './api.ts';
import type { DecideItem } from './decideApi.ts';

/** Plafond de « Ce qui bloque » (D349). */
export const BLOCK_CAP = 5;
const NBSP = ' ';
const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;

export type ReadKind = 'agenda' | 'attentes' | 'todo';

export interface ReadFailure {
  kind: ReadKind;
  runId: string;
  at: string;
  status: string;
  /** Dernière lecture valide (fin du run du cache) ; null sans aucune. */
  lastValid: string | null;
}

export type BlockRow =
  | { kind: 'health'; key: string; error: HealthError }
  | { kind: 'read'; key: string; failure: ReadFailure }
  | { kind: 'decide'; key: string; item: DecideItem };

export interface BlockBand {
  /** Lignes affichées : santé et lectures d'abord, jamais coupées, puis questions et propositions. */
  rows: BlockRow[];
  /** Total de la bande (le compteur). */
  total: number;
  /** Questions et propositions qui ne tiennent pas sous le plafond. */
  more: number;
}

const waitTime = (item: DecideItem): number => {
  const value = Date.parse(item.waitingSince);
  return Number.isNaN(value) ? Number.POSITIVE_INFINITY : value;
};
const byWait = (a: DecideItem, b: DecideItem): number => waitTime(a) - waitTime(b) || (a.run.id < b.run.id ? -1 : a.run.id > b.run.id ? 1 : 0);

/** Un agent attend Arnaud : une question ou une proposition d'« À décider » (D335). */
export const isBlocking = (item: DecideItem): boolean => item.kind === 'question' || item.kind === 'proposition';

/**
 * Lecture en échec (D335) : un run final plus récent que le cache, et aucune relecture en cours ; null sinon. La liste
 * affichée est alors ancienne. Une source absente (`available: false`) n'échoue jamais.
 */
export function readFailureOf(kind: ReadKind, view: ({ available: true } & FeedReadState) | { available: false } | null | undefined): ReadFailure | null {
  if (!view || !view.available || view.lastFailure === null || view.runningRunId !== null) return null;
  return { kind, runId: view.lastFailure.runId, at: view.lastFailure.at, status: view.lastFailure.status, lastValid: view.readAt };
}

/** « Ce qui bloque » (D335, D349) : santé et lectures d'abord, puis questions et propositions, la plus ancienne d'abord. */
export function blockBand(health: readonly HealthError[], failures: readonly ReadFailure[], queue: readonly DecideItem[], cap = BLOCK_CAP): BlockBand {
  const system: BlockRow[] = [
    ...health.map((error): BlockRow => ({ kind: 'health', key: `h:${error.id}`, error })),
    ...failures.map((failure): BlockRow => ({ kind: 'read', key: `r:${failure.kind}`, failure })),
  ];
  const decide = queue.filter(isBlocking).sort(byWait);
  const room = Math.max(0, cap - system.length);
  const shown = decide.slice(0, room).map((item): BlockRow => ({ kind: 'decide', key: `d:${item.run.id}`, item }));
  return { rows: [...system, ...shown], total: system.length + decide.length, more: decide.length - shown.length };
}

// --- La route du jour -------------------------------------------------------------------------------------------

export type When = 'past' | 'now' | 'next' | 'later';

export interface Stop {
  meeting: MeetingView;
  when: When;
}

/** Réunions d'un jour dans l'ordre, avec leur état à `now` : passée, en cours, la prochaine, plus tard (aucun compte à rebours, D347). */
export function stopsOf(meetings: readonly MeetingView[], day: string, now: number): Stop[] {
  const list = meetings.filter((meeting) => meeting.day === day);
  let nextSet = false;
  return list.map((meeting) => {
    const start = Date.parse(meeting.start);
    const end = Date.parse(meeting.end);
    let when: When;
    if (end <= now) when = 'past';
    else if (start <= now) when = 'now';
    else if (!nextSet) {
      when = 'next';
      nextSet = true;
    } else when = 'later';
    return { meeting, when };
  });
}

/** Position du trait « maintenant » : avant la première réunion qui n'a pas commencé, sinon en fin de route. */
export function nowIndex(stops: readonly Stop[]): number {
  const index = stops.findIndex((stop) => stop.when === 'next' || stop.when === 'later');
  return index < 0 ? stops.length : index;
}

/** « 15 min », « 1 h », « 1 h 30 ». */
export function durationLabel(start: string, end: string): string {
  const minutes = Math.round((Date.parse(end) - Date.parse(start)) / MINUTE_MS);
  if (!Number.isFinite(minutes) || minutes <= 0) return '';
  if (minutes < 60) return `${minutes}${NBSP}min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours}${NBSP}h` : `${hours}${NBSP}h${NBSP}${String(rest).padStart(2, '0')}`;
}

/** « 09:30 », heure locale. */
export function clockOf(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

const carriedKey = (actionId: string, day: string): string => `prep\u0000${actionId}\u0000${day}`;

/**
 * Ce que portent les réunions du jour : l'id de leur dernier run, et la paire action et jour de leur préparation. Un
 * brouillon plus ancien de la même préparation (une relance a suivi) reste porté par la réunion, pas ailleurs.
 */
export function carriedRunIds(meetings: readonly MeetingView[]): Set<string> {
  const ids = new Set<string>();
  for (const meeting of meetings) {
    const prep = meeting.prep;
    if (!prep) continue;
    ids.add(carriedKey(prep.actionId, meeting.day));
    if (prep.support) ids.add(prep.support.runId);
  }
  return ids;
}

const isCarried = (item: DecideItem, carried: ReadonlySet<string>): boolean =>
  carried.has(item.run.id) || (typeof item.echeance === 'string' && carried.has(carriedKey(item.run.actionId, item.echeance)));

// --- Ensuite ----------------------------------------------------------------------------------------------------

export interface DayPlan {
  /** Brouillons d'échéance du jour qu'aucune réunion ne porte (D336). */
  today: DecideItem[];
  /** Reste d'« À décider », dans l'ordre du serveur (D337). */
  next: DecideItem[];
}

/**
 * Répartit la file hors « Ce qui bloque » : un brouillon d'échéance du jour qu'une réunion porte reste dans la route ;
 * sans réunion, il va dans « Aussi pour aujourd'hui » ; tout le reste va dans « Ensuite ».
 */
export function planQueue(queue: readonly DecideItem[], today: string, carried: ReadonlySet<string>): DayPlan {
  const plan: DayPlan = { today: [], next: [] };
  for (const item of queue) {
    if (isBlocking(item)) continue;
    if (item.kind === 'brouillon' && isCarried(item, carried)) continue;
    if (item.kind === 'brouillon' && item.echeance === today) plan.today.push(item);
    else plan.next.push(item);
  }
  return plan;
}

/** Attentes, le plus ancien d'abord (sans date en dernier), ordre du serveur à date égale. */
export function sortedAttentes(items: readonly AttenteView[]): AttenteView[] {
  const rank = (item: AttenteView) => item.since ?? '9999-99-99';
  return [...items].sort((a, b) => (rank(a) < rank(b) ? -1 : rank(a) > rank(b) ? 1 : 0));
}

export interface NextDay {
  day: string;
  meetings: MeetingView[];
  ready: number;
}

/** Le prochain jour lu après `today` (D343), avec ses réunions et ses supports prêts ; null sans jour lu après aujourd'hui. */
export function nextDayOf(agenda: AgendaView | null | undefined, today: string): NextDay | null {
  if (!agenda || !agenda.available) return null;
  const day = agenda.days.filter((candidate) => candidate > today).sort()[0];
  if (day === undefined) return null;
  const meetings = agenda.meetings.filter((meeting) => meeting.day === day);
  return { day, meetings, ready: meetings.filter((meeting) => meeting.prep?.support?.state === 'ready').length };
}

const dayDate = (day: string): Date | null => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  return match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : null;
};
const shortDay = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
const longDay = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });

/** Jours entiers entre deux dates AAAA-MM-JJ (b − a). */
export function daysBetween(a: string, b: string): number {
  const left = dayDate(a);
  const right = dayDate(b);
  if (!left || !right) return Number.NaN;
  return Math.round((Date.UTC(right.getFullYear(), right.getMonth(), right.getDate()) - Date.UTC(left.getFullYear(), left.getMonth(), left.getDate())) / DAY_MS);
}

/** « Demain, ven. 5 déc. » ou « Lun. 8 déc. ». */
export function nextDayLabel(day: string, today: string): string {
  const date = dayDate(day);
  if (!date) return day;
  const text = shortDay.format(date);
  if (daysBetween(today, day) === 1) return `Demain, ${text}`;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** « jeudi 4 décembre » : la date du titre. */
export function longDayLabel(day: string): string {
  const date = dayDate(day);
  return date ? longDay.format(date) : day;
}

/** « 3 réunions · 1 support prêt », « Aucune réunion ». */
export function nextDaySummary(next: NextDay): string {
  const count = next.meetings.length;
  if (count === 0) return 'Aucune réunion';
  const meetings = `${count}${NBSP}${count > 1 ? 'réunions' : 'réunion'}`;
  return next.ready > 0 ? `${meetings} · ${next.ready}${NBSP}${next.ready > 1 ? 'supports prêts' : 'support prêt'}` : meetings;
}

/** « depuis 40 min », « depuis 2 h », « depuis 3 j » ; « — » si illisible. */
export function sinceLabel(iso: string | null | undefined, now: number): string {
  const time = iso ? Date.parse(iso) : Number.NaN;
  if (Number.isNaN(time)) return '—';
  const minutes = Math.max(0, Math.round((now - time) / MINUTE_MS));
  if (minutes < 1) return 'à l’instant';
  if (minutes < 60) return `depuis ${minutes}${NBSP}min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `depuis ${hours}${NBSP}h`;
  return `depuis ${Math.floor(hours / 24)}${NBSP}j`;
}

/** « depuis 3 j » pour une date AAAA-MM-JJ ; « aujourd'hui » le jour même ; null sans date. */
export function sinceDayLabel(since: string | null, today: string): string | null {
  if (since === null) return null;
  const days = daysBetween(since, today);
  if (!Number.isFinite(days)) return null;
  if (days <= 0) return 'aujourd’hui';
  return `depuis ${days}${NBSP}j`;
}

/**
 * Relecture à l'ouverture (D339) : le cache date d'un jour précédent (ou n'existe pas), aucune lecture ne tourne, et la
 * dernière lecture n'a pas échoué aujourd'hui (pas de relance en boucle).
 */
export function wantsDayRefresh(view: ({ available: true } & FeedReadState) | { available: false } | null | undefined, today: string, dayOfIso: (iso: string) => string): boolean {
  if (!view || !view.available || view.runningRunId !== null) return false;
  if (view.readAt !== null && dayOfIso(view.readAt) >= today) return false;
  if (view.lastFailure !== null && dayOfIso(view.lastFailure.at) >= today) return false;
  return true;
}

/** Nombre de supports d'une liste de réunions (préparation nommée par le fournisseur). */
export const supportCount = (meetings: readonly MeetingView[]): number => meetings.filter((meeting) => meeting.prep !== null).length;
