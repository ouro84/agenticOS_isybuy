// Modèle de l'Accueil (`/`, ADR-0059 ; #48 pour l'agenda et les attentes, ADR-0055) : fonctions pures, sans React ni
// réseau, testées par test/today-model.test.ts. L'Accueil se lit dans l'ordre de la boucle : ce qui bloque, en cours,
// à relire, sujets récents, agenda, ensuite. Tout vient des réponses du serveur : santé, runs, file « À décider »,
// boîte des CR, agenda, attentes.

import type { AgendaView, AttenteView, FeedReadState, HealthError, MeetingView, RunStatus, RunSummary } from './api.ts';
import type { DecideItem, DecideKind, DecideQueue } from './decideApi.ts';
import { DECIDE_ORDER } from './decideApi.ts';
import { outsideQueue } from './decideModel.ts';
import { causeEchoesStatus } from './format.ts';
import { bannerErrors, splitIssues } from './health.ts';
import type { IssueView } from './health.ts';

const NBSP = ' ';
const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;

// --- Ce qui bloque ----------------------------------------------------------------------------------------------

/** Statuts d'une panne de run (la tuile « Pannes 24 h » d'avant ADR-0059). */
export const FAILING: readonly RunStatus[] = ['PANNE', 'ECHEC', 'TIMEOUT'];

const endOf = (run: RunSummary): number => Date.parse(run.endedAt ?? run.startedAt ?? run.createdAt);

/**
 * Pannes qui bloquent encore : runs en PANNE, ECHEC ou TIMEOUT finis depuis moins de 24 h, pas encore lus, et qu'aucun
 * run de la liste ne rejoue. Un CR lu ou rejoué a déjà eu le geste d'Arnaud. La plus récente d'abord.
 */
export function recentFailures(runs: readonly RunSummary[], now: number): RunSummary[] {
  const replayed = new Set(runs.flatMap((run) => (run.replayOf ? [run.replayOf] : [])));
  return runs
    .filter((run) => {
      const at = endOf(run);
      return FAILING.includes(run.status) && run.readAt === null && !replayed.has(run.id) && Number.isFinite(at) && now - at < DAY_MS;
    })
    .sort((a, b) => endOf(b) - endOf(a) || (a.id < b.id ? -1 : 1));
}

/** Problèmes du poste qui bloquent un geste (ADR-0059), « iZy OS ne répond plus » compris : le bandeau n'est pas affiché sur l'Accueil. */
export function blockingIssues(errors: readonly HealthError[], unreachableSince: string | null): IssueView[] {
  return splitIssues(bannerErrors(errors, unreachableSince)).blocking;
}

/**
 * Points à surveiller du poste (avertissements, lenteurs) : ils ne bloquent aucun geste, et le bandeau ne s'ouvre pas
 * pour eux seuls. L'Accueil est l'endroit où ils se lisent, repliés sous « Ce qui bloque ». Aucun quand le serveur ne
 * répond plus : sa ligne remplace toute la liste.
 */
export function watchIssues(errors: readonly HealthError[], unreachableSince: string | null): IssueView[] {
  return splitIssues(bannerErrors(errors, unreachableSince)).watch;
}

export interface FailuresText {
  title: string;
  text: string;
  fix: string;
}

const FAILURE_VERBS: Partial<Record<RunStatus, string>> = {
  PANNE: 'est tombé en panne',
  ECHEC: 'a échoué',
  TIMEOUT: 'a dépassé son délai',
};

/** « A, B et C » ; un libellé répété porte son nombre (« Sonde d'agenda (2) »). */
function namesOf(labels: readonly string[]): string {
  const counts = new Map<string, number>();
  for (const label of labels) counts.set(label, (counts.get(label) ?? 0) + 1);
  const names = [...counts].map(([label, n]) => (n > 1 ? `${label} (${n})` : label));
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} et ${names[names.length - 1]}` : (names[0] ?? '');
}

/** Phrase de PO des pannes récentes : une panne seule dit sa cause, plusieurs disent leurs actions. */
export function failuresText(runs: readonly RunSummary[]): FailuresText {
  if (runs.length === 1) {
    const run = runs[0];
    const cause = run.cause?.trim();
    const text = cause && !causeEchoesStatus(cause, run.status) ? (/[.!?…]$/.test(cause) ? cause : `${cause}.`) : 'Le CR ne dit pas la cause.';
    return {
      title: `« ${run.label} » ${FAILURE_VERBS[run.status] ?? 'a échoué'}.`,
      text,
      fix: 'Ouvrez le CR pour lire la cause, puis rejouez le run.',
    };
  }
  return {
    title: `${runs.length}${NBSP}runs ont échoué depuis 24${NBSP}h.`,
    text: `${namesOf(runs.map((run) => run.label))}.`,
    fix: 'Ouvrez chaque CR pour lire la cause, puis rejouez le run.',
  };
}

const KIND_PHRASES: Record<DecideKind, readonly [string, string]> = {
  question: ['run attend vos réponses', 'runs attendent vos réponses'],
  proposition: ['run propose des écritures', 'runs proposent des écritures'],
  revision: ['révision à valider', 'révisions à valider'],
  recette: ['recette à valider', 'recettes à valider'],
  pieces: ['collecte de pièces à trier', 'collectes de pièces à trier'],
  brouillon: ['brouillon à relire', 'brouillons à relire'],
};

/** Noms d'actions d'un groupe, sans doublon : deux au plus, puis « … ». */
function actionNames(items: readonly DecideItem[]): string {
  const names = [...new Set(items.map((item) => item.run.label))];
  return names.length > 2 ? `${names.slice(0, 2).join(', ')}, …` : names.join(', ');
}

export interface DecisionsText {
  /** « 3 décisions vous attendent ». */
  title: string;
  /** « 2 runs proposent des écritures (Règles communes, Relevé Datadog) et 1 run attend vos réponses (Sprint planning). » */
  text: string;
  /** Attente la plus ancienne (ISO) ; null si aucune n'est lisible. */
  oldest: string | null;
}

/** Ligne « décisions » de « Ce qui bloque » : un résumé de la file « À décider », jamais ses éléments un par un. Null sans décision. */
export function decisionsText(queue: DecideQueue | null): DecisionsText | null {
  if (!queue || queue.total <= 0) return null;
  const parts = DECIDE_ORDER.flatMap((kind) => {
    const items = queue.items.filter((item) => item.kind === kind);
    if (items.length === 0) return [];
    const [one, many] = KIND_PHRASES[kind];
    return [`${items.length}${NBSP}${items.length > 1 ? many : one} (${actionNames(items)})`];
  });
  const text = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} et ${parts[parts.length - 1]}.` : parts.length === 1 ? `${parts[0]}.` : '';
  const times = queue.items.map((item) => Date.parse(item.waitingSince)).filter(Number.isFinite);
  const total = queue.total;
  return {
    title: `${total}${NBSP}${total > 1 ? 'décisions vous attendent' : 'décision vous attend'}`,
    text,
    oldest: times.length > 0 ? new Date(Math.min(...times)).toISOString() : null,
  };
}

export type BlockRow =
  | { kind: 'issue'; key: string; issue: IssueView }
  | { kind: 'failures'; key: 'failures'; runs: RunSummary[] }
  | { kind: 'decisions'; key: 'decisions'; decisions: DecisionsText };

/** « Ce qui bloque » (ADR-0059) : les problèmes du poste, puis les pannes récentes en une ligne, puis les décisions en une ligne. */
export function blockRows(issues: readonly IssueView[], failures: readonly RunSummary[], queue: DecideQueue | null): BlockRow[] {
  const rows: BlockRow[] = issues.map((issue) => ({ kind: 'issue', key: `h:${issue.error.id}`, issue }));
  if (failures.length > 0) rows.push({ kind: 'failures', key: 'failures', runs: [...failures] });
  const decisions = decisionsText(queue);
  if (decisions) rows.push({ kind: 'decisions', key: 'decisions', decisions });
  return rows;
}

// --- En cours et à relire ---------------------------------------------------------------------------------------

/** Le dernier run fini (le plus récent par sa fin) ; null sans run fini dans la liste. */
export function lastFinished(runs: readonly RunSummary[]): RunSummary | null {
  let best: RunSummary | null = null;
  for (const run of runs) {
    if (run.status === 'EN_COURS' || !Number.isFinite(endOf(run))) continue;
    if (best === null || endOf(run) > endOf(best)) best = run;
  }
  return best;
}

/**
 * « À relire » : les CR de la boîte hors de la file « À décider » (D188), sans les pannes que « Ce qui bloque » porte
 * déjà (un seul rouge sur la page), le plus ancien d'abord. Sans boîte lue : null.
 */
export function rereadItems<T extends RunSummary>(inbox: readonly T[] | null, queue: DecideQueue | null, shown: ReadonlySet<string>): T[] | null {
  if (inbox === null) return null;
  const arrival = (run: T): number => Date.parse(run.endedAt ?? run.createdAt);
  return outsideQueue(inbox, queue)
    .filter((item) => !shown.has(item.id))
    .sort((a, b) => arrival(a) - arrival(b) || (a.id < b.id ? -1 : 1));
}

// --- Agenda -----------------------------------------------------------------------------------------------------

export type ReadKind = 'agenda' | 'attentes';

export interface ReadFailure {
  kind: ReadKind;
  runId: string;
  at: string;
  status: string;
  /** Dernière lecture valide (fin du run du cache) ; null sans aucune. */
  lastValid: string | null;
}

/**
 * Lecture en échec (D335) : un run final plus récent que le cache, et aucune relecture en cours ; null sinon. La liste
 * affichée est alors ancienne. Une source absente (`available: false`) n'échoue jamais.
 */
export function readFailureOf(kind: ReadKind, view: ({ available: true } & FeedReadState) | { available: false } | null | undefined): ReadFailure | null {
  if (!view || !view.available || view.lastFailure === null || view.runningRunId !== null) return null;
  return { kind, runId: view.lastFailure.runId, at: view.lastFailure.at, status: view.lastFailure.status, lastValid: view.readAt };
}

const FRESH_WORDS: Record<ReadKind, { read: string; never: string }> = {
  agenda: { read: 'Agenda lu', never: 'Agenda pas encore lu' },
  attentes: { read: 'Attentes lues', never: 'Attentes pas encore lues' },
};

/**
 * Fraîcheur d'une source, pour l'infobulle de son bloc (l'heure de lecture n'est plus à l'écran, ADR-0059) : « Agenda
 * lu à 08:02 », « Lecture en cours… », « Lecture échouée à 08:02 · agenda lu hier à 17:00 ». `stale` : la liste
 * affichée date d'avant aujourd'hui, ou la dernière lecture a échoué.
 */
export function freshnessOf(
  kind: ReadKind,
  view: ({ available: true } & FeedReadState) | null,
  today: string,
  atClock: (iso: string) => string,
  dayOfIso: (iso: string) => string,
): { text: string; stale: boolean } {
  if (!view) return { text: FRESH_WORDS[kind].never, stale: false };
  if (view.runningRunId !== null) return { text: 'Lecture en cours…', stale: false };
  const read = view.readAt ? `${FRESH_WORDS[kind].read} ${atClock(view.readAt)}` : null;
  const failure = readFailureOf(kind, view);
  if (failure) return { text: `Lecture échouée ${atClock(failure.at)}${read ? ` · ${read.charAt(0).toLowerCase()}${read.slice(1)}` : ''}`, stale: true };
  if (read) return { text: read, stale: view.readAt !== null && dayOfIso(view.readAt) < today };
  return { text: FRESH_WORDS[kind].never, stale: false };
}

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

/**
 * Le bloc Agenda s'affiche-t-il ? Seulement si une source est branchée et a quelque chose à dire : une réunion
 * aujourd'hui ou le prochain jour lu. Sinon il est masqué, sans état vide (ADR-0059).
 */
export const agendaShown = (agenda: AgendaView | null | undefined, today: string): boolean =>
  Boolean(agenda?.available) && (stopsOf(agenda?.available ? agenda.meetings : [], today, 0).length > 0 || nextDayOf(agenda, today) !== null);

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

/** « Demain » ou « Lun. 8 déc. » : le titre du jour replié. */
export function nextDayLabel(day: string, today: string): string {
  if (daysBetween(today, day) === 1) return 'Demain';
  const date = dayDate(day);
  if (!date) return day;
  const text = shortDay.format(date);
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

// --- Ensuite ----------------------------------------------------------------------------------------------------

/** Attentes, le plus ancien d'abord (sans date en dernier), ordre du serveur à date égale. */
export function sortedAttentes(items: readonly AttenteView[]): AttenteView[] {
  const rank = (item: AttenteView) => item.since ?? '9999-99-99';
  return [...items].sort((a, b) => (rank(a) < rank(b) ? -1 : rank(a) > rank(b) ? 1 : 0));
}

/** Attentes montrées dans « Ensuite » déplié avant « Voir les n autres ». */
export const ENSUITE_SHOWN = 3;

/** Ligne repliée d'« Ensuite » : « 11 attentes ailleurs, la plus ancienne depuis 27 j ». `sorted` : le plus ancien d'abord. */
export function ensuiteSummary(sorted: readonly AttenteView[], today: string): string {
  const count = `${sorted.length}${NBSP}${sorted.length > 1 ? 'attentes ailleurs' : 'attente ailleurs'}`;
  const oldest = sinceDayLabel(sorted[0]?.since ?? null, today);
  if (!oldest) return count;
  return `${count}, ${sorted.length > 1 ? 'la plus ancienne' : 'elle attend'} ${oldest}`;
}

// --- Libellés ---------------------------------------------------------------------------------------------------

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

// --- Icône du support dans l'agenda (#250, ADR-0071) ------------------------------------------------------------------

/** Pièce du support d'une réunion, pour l'icône de sa ligne. */
export interface SupportIcon {
  /** Run qui possède le fichier : le dernier run de la réunion ou son plus proche ancêtre. Adresse l'ouverture. */
  runId: string;
  /** Dernier run de la réunion : son détail liste ses pièces et celles de ses ancêtres (dépliant « Pièces »). */
  detailRunId: string;
  n: number;
  name: string;
  /** Forme de l'icône : PPT pour un `.pptx`, DOC sinon. */
  kind: 'PPT' | 'DOC';
  /** Nom accessible du bouton ; l'application associée dépend du poste, elle n'est jamais nommée. */
  label: string;
}

/**
 * Icône du support : seulement quand la préparation est prête et qu'elle a une pièce ouvrable, **même en brouillon**
 * (l'item « À décider » n'est pas encore relu). Prêt sans pièce, en cours, à décider ou échoué : pas d'icône.
 */
export function supportIconOf(meeting: MeetingView): SupportIcon | null {
  const support = meeting.prep?.support;
  if (!support || support.state !== 'ready' || support.output === null) return null;
  const { runId, n, name } = support.output;
  return {
    runId, detailRunId: support.runId, n, name, kind: name.toLowerCase().endsWith('.pptx') ? 'PPT' : 'DOC',
    label: `Ouvrir ${name} dans l’application associée`,
  };
}

/**
 * Date montrée par la confirmation « Préparer » : le jour de la réunion, avec son heure quand la valeur envoyée en porte
 * une (`AAAA-MM-JJ_HHMM`) : c'est ce qui distingue deux réunions le même jour.
 */
export function prepWhenOf(meeting: MeetingView): string {
  const value = meeting.prep?.value;
  const match = typeof value === 'string' ? /^(\d{4}-\d{2}-\d{2})_(\d{2})(\d{2})$/.exec(value) : null;
  return match ? `${match[1]} à ${match[2]}:${match[3]}` : meeting.day;
}
