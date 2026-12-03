// Filtres de l'historique : état du formulaire, lecture et écriture de l'URL, filtrage des runs côté navigateur.
//
// Depuis la refonte « Le QG d'iZy », l'écran lit tout l'historique (`/api/runs?limit=1000`) pour dessiner le relevé, où
// les cases hors filtre s'éteignent au lieu de disparaître. Seule la recherche plein texte reste au serveur (elle lit les
// CR) ; statut, action, fournisseur, période et « non lus » se filtrent ici, avec les mêmes bornes que le serveur.
import type { RunFilters, RunStatus, RunSummary } from './api.ts';

/** Ordre d'affichage des tuiles : ce qui demande une action d'abord. */
export const FILTER_STATUSES: RunStatus[] = [
  'A_VALIDER',
  'A_REPONDRE',
  'PANNE',
  'ECHEC',
  'TIMEOUT',
  'ARRETE',
  'INCONNU',
  'PARTIEL',
  'OK',
  'EN_COURS',
];

/** Groupes de statut de l'Historique (ADR-0034 §4) : une partition des 10 statuts. */
export type StatusGroup = 'a-traiter' | 'pannes' | 'partiel' | 'ok' | 'en-cours';

/** Ordre des tuiles de groupe, et ordre canonique de `group=` dans l'URL. */
export const STATUS_GROUPS: readonly { key: StatusGroup; label: string }[] = [
  { key: 'a-traiter', label: 'À traiter' },
  { key: 'pannes', label: 'Pannes' },
  { key: 'partiel', label: 'Partiel' },
  { key: 'ok', label: 'OK' },
  { key: 'en-cours', label: 'En cours' },
];

/** Statuts du groupe « Pannes ». */
export const FAILURE_STATUSES: readonly RunStatus[] = ['PANNE', 'ECHEC', 'TIMEOUT', 'ARRETE', 'INCONNU'];

/**
 * Groupe d'un run. « À traiter » : `A_VALIDER` sans décision et tout `A_REPONDRE`, même
 * classé (comme il reste `a-reprendre` dans la frise, ADR-0032). « OK » : `OK` et `A_VALIDER` décidé (refusé ou autorisé).
 */
export function statusGroupOf(run: Pick<RunSummary, 'status' | 'decision'>): StatusGroup {
  switch (run.status) {
    case 'A_REPONDRE':
      return 'a-traiter';
    case 'A_VALIDER':
      return run.decision ? 'ok' : 'a-traiter';
    case 'PARTIEL':
      return 'partiel';
    case 'OK':
      return 'ok';
    case 'EN_COURS':
      return 'en-cours';
    default:
      return 'pannes';
  }
}

export interface FilterState {
  q: string;
  action: string;
  /** Fournisseur exact (`RunSummary.provider`), ou chaîne vide. */
  provider: string;
  status: RunStatus[];
  /** AAAA-MM-JJ, ou chaîne vide. */
  from: string;
  to: string;
  /** Période « 24 h » : glissante, comptée depuis maintenant (`period=24h` dans l'URL). */
  last24h: boolean;
  /** « Non lus seulement » (`unread=1`). */
  unread: boolean;
  /** « Auto seulement » (`auto=1`) : runs partis sans clic, gestes d'iZy OS et déclencheurs (#45). */
  auto: boolean;
  /** Sujet (`subject=`, motif d'un identifiant de sujet), ou chaîne vide. */
  subject: string;
  /** Groupes de statut (`group=`), dans l'ordre de STATUS_GROUPS. */
  groups: StatusGroup[];
}

export const EMPTY_FILTERS: FilterState = {
  q: '',
  action: '',
  provider: '',
  status: [],
  from: '',
  to: '',
  last24h: false,
  unread: false,
  auto: false,
  subject: '',
  groups: [],
};

export type Period = 'all' | '24h' | '7d' | '30d' | 'custom';

/** Nombre de runs lus d'un coup : le maximum du serveur (`MAX_LIMIT`). */
export const HISTORY_LIMIT = 1000;

const DAY_MS = 86_400_000;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const STATUS_SET = new Set<string>(FILTER_STATUSES);
const GROUP_SET = new Set<string>(STATUS_GROUPS.map((group) => group.key));
/** Même motif que `SUBJECT_ID_PATTERN` du serveur (src/registry/schema.ts) : le web n'importe rien de `src/`. */
const SUBJECT_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;

const cleanDate = (value: string | null): string => {
  const trimmed = (value ?? '').trim();
  return DATE.test(trimmed) ? trimmed : '';
};

export function parseFilters(search: string): FilterState {
  const params = new URLSearchParams(search);
  const wanted = new Set(
    params
      .getAll('status')
      .flatMap((value) => value.split(','))
      .map((value) => value.trim())
      .filter((value) => STATUS_SET.has(value)),
  );
  const wantedGroups = new Set(
    params
      .getAll('group')
      .flatMap((value) => value.split(','))
      .map((value) => value.trim())
      .filter((value) => GROUP_SET.has(value)),
  );
  const subject = (params.get('subject') ?? '').trim();
  const last24h = params.get('period') === '24h';
  return {
    q: (params.get('q') ?? '').slice(0, 200),
    action: (params.get('action') ?? '').trim(),
    provider: (params.get('provider') ?? '').trim(),
    status: FILTER_STATUSES.filter((status) => wanted.has(status)),
    // « 24 h » l'emporte sur des dates : les deux ensemble ne se produisent que dans une URL écrite à la main.
    from: last24h ? '' : cleanDate(params.get('from')),
    to: last24h ? '' : cleanDate(params.get('to')),
    last24h,
    unread: params.get('unread') === '1',
    auto: params.get('auto') === '1',
    subject: SUBJECT_ID.test(subject) ? subject : '',
    groups: STATUS_GROUPS.map((group) => group.key).filter((key) => wantedGroups.has(key)),
  };
}

/** Query string canonique (sans « ? »), vide quand aucun filtre n'est actif. */
export function toSearch(filters: FilterState): string {
  const params = new URLSearchParams();
  if (filters.q) params.set('q', filters.q);
  if (filters.action) params.set('action', filters.action);
  if (filters.provider) params.set('provider', filters.provider);
  if (filters.status.length > 0) params.set('status', filters.status.join(','));
  if (filters.last24h) params.set('period', '24h');
  if (filters.from) params.set('from', filters.from);
  if (filters.to) params.set('to', filters.to);
  if (filters.unread) params.set('unread', '1');
  if (filters.auto) params.set('auto', '1');
  if (filters.subject) params.set('subject', filters.subject);
  if (filters.groups.length > 0) params.set('group', filters.groups.join(','));
  return params.toString().replaceAll('%2C', ',');
}

/**
 * Filtres passés au serveur : la recherche seule (elle lit les CR), sur tout l'historique. Le reste se filtre ici
 * (`matchesFilters`) pour que le relevé garde les runs hors filtre.
 */
export function toApiFilters(filters: FilterState): RunFilters {
  const api: RunFilters = { limit: HISTORY_LIMIT };
  if (filters.q) api.q = filters.q;
  return api;
}

export const isActive = (filters: FilterState): boolean => toSearch(filters) !== '';

/** Date locale AAAA-MM-JJ, `daysAgo` jours avant `now`. */
export function localDate(daysAgo: number, now: Date = new Date()): string {
  const date = new Date(now);
  date.setDate(date.getDate() - daysAgo);
  return dayKey(date);
}

export function periodOf(filters: FilterState, now: Date = new Date()): Period {
  if (filters.last24h) return '24h';
  if (!filters.from && !filters.to) return 'all';
  if (!filters.to && filters.from === localDate(6, now)) return '7d';
  if (!filters.to && filters.from === localDate(29, now)) return '30d';
  return 'custom';
}

/** Changement de période : la période choisie remplace les autres bornes. « Dates » garde les dates en place. */
export function periodPatch(period: Period, now: Date = new Date()): Partial<FilterState> {
  switch (period) {
    case 'all':
      return { from: '', to: '', last24h: false };
    case '24h':
      return { from: '', to: '', last24h: true };
    case '7d':
      return { from: localDate(6, now), to: '', last24h: false };
    case '30d':
      return { from: localDate(29, now), to: '', last24h: false };
    case 'custom':
      return { last24h: false };
  }
}

/* ---------- Filtrage côté navigateur ---------- */

/** Instant d'un run pour l'historique : son début, sinon sa création (même règle que le serveur). */
export const runTime = (run: RunSummary): number => Date.parse(run.startedAt ?? run.createdAt);

/** Un CR à relire : run fini, jamais ouvert. */
export const isUnread = (run: RunSummary): boolean => run.status !== 'EN_COURS' && run.readAt === null;

/** Run parti sans clic (#45) : suite d'un geste automatique ou départ d'un déclencheur. */
export const isAutomatic = (run: RunSummary): boolean => run.automatic === 'geste' || run.automatic === 'declencheur';

/** Minuit local du jour AAAA-MM-JJ, en ms epoch. */
function localMidnight(day: string): number {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  return new Date(y, m - 1, d).getTime();
}

export interface MatchOptions {
  /** Ids trouvés par la recherche du serveur ; null quand il n'y a pas de recherche. */
  found: ReadonlySet<string> | null;
  /** Ne pas tenir compte du statut ni du groupe : les comptes des tuiles suivent les autres filtres. */
  ignoreStatus?: boolean;
  now?: number;
}

/** Vrai si le run passe tous les filtres. Bornes de dates inclusives, jour entier, en heure locale (comme le serveur). */
export function matchesFilters(run: RunSummary, filters: FilterState, { found, ignoreStatus = false, now = Date.now() }: MatchOptions): boolean {
  // Statut et groupe : sans l'un ni l'autre tout passe ; sinon union (le groupe du run, ou son statut, est choisi).
  if (!ignoreStatus && (filters.status.length > 0 || filters.groups.length > 0)) {
    if (!filters.status.includes(run.status) && !filters.groups.includes(statusGroupOf(run))) return false;
  }
  if (filters.subject && (run.subjectId ?? null) !== filters.subject) return false;
  if (filters.action && run.actionId !== filters.action) return false;
  if (filters.provider && run.provider !== filters.provider) return false;
  if (filters.unread && !isUnread(run)) return false;
  if (filters.auto && !isAutomatic(run)) return false;
  if (found && !found.has(run.id)) return false;
  const time = runTime(run);
  if (filters.last24h && !(now - time <= DAY_MS)) return false;
  if (filters.from && !(time >= localMidnight(filters.from))) return false;
  if (filters.to && !(time < localMidnight(filters.to) + DAY_MS)) return false;
  return true;
}

/** Nombre de runs par statut parmi ceux qui passent les autres filtres (tuiles). */
export function statusCounts(runs: readonly RunSummary[], filters: FilterState, options: MatchOptions): Map<RunStatus, number> {
  const counts = new Map<RunStatus, number>();
  for (const run of runs) {
    if (!matchesFilters(run, filters, { ...options, ignoreStatus: true })) continue;
    counts.set(run.status, (counts.get(run.status) ?? 0) + 1);
  }
  return counts;
}

/** Nombre de runs par groupe parmi ceux qui passent les autres filtres : statut, groupe et fenêtre de 14 jours ignorés. */
export function groupCounts(runs: readonly RunSummary[], filters: FilterState, options: MatchOptions): Map<StatusGroup, number> {
  const counts = new Map<StatusGroup, number>();
  for (const run of runs) {
    if (!matchesFilters(run, filters, { ...options, ignoreStatus: true })) continue;
    const group = statusGroupOf(run);
    counts.set(group, (counts.get(group) ?? 0) + 1);
  }
  return counts;
}

/* ---------- Fenêtre de 14 jours ---------- */

export const HISTORY_WINDOW_DAYS = 14;

/** Recul d'une fenêtre levée (clic sur « Tout ») : tous les jours, sans borne ni bouton « jours de plus ». */
export const WINDOW_LIFTED = Number.POSITIVE_INFINITY;

/** Minuit local du premier jour montré : aujourd'hui − 13 jours − 14 × `extra`. Calcul en jours civils (bascule d'heure comprise). */
export function windowStart(now: number, extra: number): number {
  if (!Number.isFinite(extra)) return Number.NEGATIVE_INFINITY;
  const date = new Date(now);
  date.setDate(date.getDate() - (HISTORY_WINDOW_DAYS - 1) - HISTORY_WINDOW_DAYS * extra);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

/**
 * Recul de la fenêtre en mémoire : « jours de plus » est lié à la query string où il a été posé (`search`) et retombe à
 * 0 dès que les filtres changent. `lifted` (clic sur « Tout ») le remplace par `WINDOW_LIFTED`, sans retomber tant que
 * l'écran reste ouvert : la fenêtre de 14 jours revient à la navigation suivante vers /historique.
 */
export const windowExtra = (state: { search: string; extra: number }, search: string, lifted: boolean): number =>
  lifted ? WINDOW_LIFTED : state.search === search ? state.extra : 0;

/**
 * Segment de période à marquer pressé. Sans borne de dates, `periodOf` dit « all », mais tant que la fenêtre de 14 jours
 * borne la liste (`windowOn`) et n'est pas levée (`extra` fini), « Tout » ne dit pas vrai : aucun segment n'est pressé, la
 * ligne de compte écrit la fenêtre. « Tout » se presse au clic (fenêtre levée) ou quand aucune fenêtre ne s'applique.
 */
export function pressedPeriod(period: Period, { windowOn, extra }: { windowOn: boolean; extra: number }): Period | null {
  return period === 'all' && windowOn && Number.isFinite(extra) ? null : period;
}

/** La fenêtre s'applique : ni période, ni dates, ni recherche. */
export const windowApplies = (filters: FilterState): boolean => !filters.last24h && !filters.from && !filters.to && filters.q === '';

/** Dans la fenêtre depuis `start` ; un run sans date lisible n'est jamais caché. */
export function inWindow(run: RunSummary, start: number): boolean {
  const time = runTime(run);
  return Number.isNaN(time) || time >= start;
}

/* ---------- Vue par action ---------- */

export interface ActionRunGroup<R extends RunSummary = RunSummary> {
  actionId: string;
  label: string;
  provider: string;
  /** Tous les runs du groupe, du plus récent au plus ancien. */
  runs: R[];
  /** Run fini le plus récent hors suites (même règle qu'`activityByAction`) ; null s'il n'y en a pas. */
  last: { id: string; status: RunStatus; at: string } | null;
}

/**
 * Un groupe par action, sur tout ce qui passe le filtre (sans la fenêtre de 14 jours, D122), triés par run le plus
 * récent. Les suites restent dans le groupe de leur action : l'écran les range sous leur racine (`groupRuns`).
 */
export function groupByAction<R extends RunSummary>(runs: readonly R[]): ActionRunGroup<R>[] {
  const key = (run: R): number => {
    const time = runTime(run);
    return Number.isNaN(time) ? Number.NEGATIVE_INFINITY : time;
  };
  const ordered = [...runs].sort((a, b) => (key(a) > key(b) ? -1 : key(a) < key(b) ? 1 : 0));
  const groups = new Map<string, ActionRunGroup<R>>();
  for (const run of ordered) {
    let group = groups.get(run.actionId);
    if (!group) {
      group = { actionId: run.actionId, label: run.label, provider: run.provider, runs: [], last: null };
      groups.set(run.actionId, group);
    }
    group.runs.push(run);
    if (!group.last && run.status !== 'EN_COURS' && !run.parentRunId) {
      group.last = { id: run.id, status: run.status, at: run.endedAt ?? run.createdAt };
    }
  }
  return [...groups.values()];
}

/* ---------- Jours et semaines (relevé, en-têtes de jour) ---------- */

const two = (n: number): string => String(n).padStart(2, '0');

/** Clé de jour local AAAA-MM-JJ. */
export function dayKey(date: Date | number): string {
  const d = typeof date === 'number' ? new Date(date) : date;
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

/** Clé du lundi de la semaine locale. */
export function weekKey(date: Date | number): string {
  const d = new Date(typeof date === 'number' ? date : date.getTime());
  const shift = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - shift);
  return dayKey(d);
}

/** Date locale d'une clé AAAA-MM-JJ, à midi (à l'abri des changements d'heure). */
export function keyDate(key: string): Date {
  const [y, m, d] = key.split('-').map(Number) as [number, number, number];
  return new Date(y, m - 1, d, 12);
}

export interface ReleveColumn {
  /** Clé de jour, ou du lundi en vue par semaine. */
  key: string;
  /** Runs de la colonne, du plus ancien au plus récent. */
  runs: RunSummary[];
  /** Runs de la colonne qui passent le filtre. */
  inFilter: number;
}

/** Colonnes du relevé : une par jour d'activité (ou par semaine), de la plus ancienne à la plus récente. */
export function releveColumns(runs: readonly RunSummary[], shown: ReadonlySet<string>, weekly: boolean): ReleveColumn[] {
  const columns = new Map<string, ReleveColumn>();
  const ordered = [...runs].sort((a, b) => runTime(a) - runTime(b));
  for (const run of ordered) {
    const time = runTime(run);
    if (Number.isNaN(time)) continue;
    const key = weekly ? weekKey(time) : dayKey(time);
    let column = columns.get(key);
    if (!column) {
      column = { key, runs: [], inFilter: 0 };
      columns.set(key, column);
    }
    column.runs.push(run);
    if (shown.has(run.id)) column.inFilter += 1;
  }
  return [...columns.values()].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}
