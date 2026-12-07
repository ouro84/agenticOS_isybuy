// Écran Runs (#131, ADR-0058) : fusion de l'Historique et de « Run en direct ». Les runs en cours sont épinglés en tête
// (`RunsPinned`), puis la recherche et les filtres (rapides : Tous, Non lus, À décider, Pannes ; « Plus de filtres »
// replié), puis la liste par jour ou par action. Le filtre rapide « À décider » (`view=a-decider`) remplace la liste par la
// file de décision d'ADR-0038 (`DecideView`), inchangée dans sa logique. Les runs de maintenance sont masqués par défaut.
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { ApiError } from '../api.ts';
import type { RunFilters, RunsResponse, RunSummary } from '../api.ts';
import { useDecide } from '../decide.tsx';
import {
  EMPTY_FILTERS,
  HISTORY_LIMIT,
  HISTORY_WINDOW_DAYS,
  dayKey,
  groupByAction,
  groupCounts,
  inWindow,
  isActive,
  isUnread,
  keyDate,
  maintenanceHidden,
  matchesFilters,
  parseFilters,
  periodOf,
  periodPatch,
  pressedPeriod,
  runTime,
  statusCounts,
  toApiFilters,
  toSearch,
  windowApplies,
  windowExtra,
  windowStart,
} from '../filters.ts';
import type { FilterState, MatchOptions, Period } from '../filters.ts';
import { plural } from '../format.ts';
import { useActions, useDelayedSkeleton, useLinkState, useRuns } from '../hooks.ts';
import { isWaiting } from '../skeletonGate.ts';
import { HISTORY_PATH, runFromSearch, runPath, screenTitleRef, useLocationKey } from '../routes.ts';
import { useScreenError } from '../healthState.ts';
import { listsRunning, maintenanceTest, pinnedRuns, quickPatch } from '../runsModel.ts';
import type { QuickFilter } from '../runsModel.ts';
import { useViewPref } from '../viewPrefs.ts';
import { providerLabel } from '../provider.ts';
import { DecideView } from './DecideView.tsx';
import { ErrorBanner } from './ErrorBanner.tsx';
import { CloseIcon } from './Icons.tsx';
import { HistoryByAction } from './HistoryByAction.tsx';
import { HistoryRow } from './HistoryRow.tsx';
import { HistoryToolbar } from './HistoryToolbar.tsx';
import { Link } from './Link.tsx';
import { RunsPinned } from './RunsPinned.tsx';
import { SkeletonLine, SkeletonZone } from './Skeleton.tsx';
import { HistorySkeleton } from './skeletons/ListSkeletons.tsx';
import '../history.css';

export const SEARCH_DEBOUNCE_MS = 250;

/** Tout l'historique (jusqu'au plafond du serveur) : les filtres et leurs comptes travaillent dessus. */
const ALL_RUNS: RunFilters = { limit: HISTORY_LIMIT };

/** Vues de la liste : valeurs de `viewPrefs.ts` (ADR-0034 §4). */
const VIEWS = ['jour', 'action'] as const;

export interface RunGroup {
  run: RunSummary;
  /** Suites de cette racine présentes dans la page, de la plus ancienne à la plus récente. */
  suites: RunSummary[];
  /** Suite dont la racine n'est pas dans la page (ou liste filtrée) : mention « suite ». */
  orphanSuite: boolean;
}

/**
 * Regroupement des suites sous leur racine (ADR-0012), sur la page rendue par l'API seulement et sans filtre : avec un
 * filtre, la liste reste à plat et chaque suite porte sa mention.
 */
export function groupRuns(items: readonly RunSummary[], grouped: boolean): RunGroup[] {
  const isSuite = (run: RunSummary) => Boolean(run.parentRunId);
  if (!grouped) return items.map((run) => ({ run, suites: [], orphanSuite: isSuite(run) }));
  const onPage = new Set(items.map((run) => run.id));
  const nested = new Map<string, RunSummary[]>();
  for (const run of items) {
    const root = run.rootRunId ?? null;
    if (!isSuite(run) || !root || root === run.id || !onPage.has(root)) continue;
    const list = nested.get(root) ?? [];
    list.push(run);
    nested.set(root, list);
  }
  const placed = new Set([...nested.values()].flat().map((run) => run.id));
  return items
    .filter((run) => !placed.has(run.id))
    .map((run) => ({
      run,
      suites: (nested.get(run.id) ?? []).sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0)),
      orphanSuite: isSuite(run),
    }));
}

interface DayGroup {
  key: string;
  groups: RunGroup[];
  /** Runs du jour, suites comprises (compte de l'en-tête). */
  runs: RunSummary[];
}

/** Groupes répartis par jour local de leur run de tête, dans l'ordre de la liste (du plus récent au plus ancien). */
function byDay(groups: readonly RunGroup[]): DayGroup[] {
  const days: DayGroup[] = [];
  for (const group of groups) {
    const key = dayKey(runTime(group.run));
    let day = days.at(-1);
    if (!day || day.key !== key) {
      day = { key, groups: [], runs: [] };
      days.push(day);
    }
    day.groups.push(group);
    day.runs.push(group.run, ...group.suites);
  }
  return days;
}

const dayLong = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });

/** Nom du jour : « Aujourd’hui » et « Hier » portent leur date en sous-titre (`dayDate`), les autres la portent eux-mêmes. */
function dayName(key: string): { name: string; date: string | null } {
  const long = dayLong.format(keyDate(key));
  if (key === dayKey(Date.now())) return { name: 'Aujourd’hui', date: long };
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  if (key === dayKey(yesterday)) return { name: 'Hier', date: long };
  return { name: long.charAt(0).toUpperCase() + long.slice(1), date: null };
}

const dayId = (key: string): string => `history-day-${key}`;

/** Garde la dernière réponse pendant qu'une autre charge : la liste ne clignote pas. */
function useLast(data: RunsResponse | null, keep: boolean): RunsResponse | null {
  const [last, setLast] = useState<RunsResponse | null>(null);
  useEffect(() => {
    if (data) setLast(data);
    else if (!keep) setLast(null);
  }, [data, keep]);
  return data ?? (keep ? last : null);
}

export function HistoryView() {
  const locationKey = useLocationKey();
  const [form, setForm] = useState<FilterState>(() => parseFilters(location.search));
  const [appliedQ, setAppliedQ] = useState(form.q);
  const [customMode, setCustomMode] = useState(false);
  /** Élément de la file visé par `?run=<id>` (lien profond vers « À décider ») ; null une fois traité. */
  const [wanted, setWanted] = useState<string | null>(() => runFromSearch(location.search));
  /** Dernière query string connue de l'URL, écrite par nous ou lue : évite la boucle URL ↔ état. */
  const written = useRef(location.search);
  const [view, setView] = useViewPref('agenticos:historique:vue:v1', VIEWS, 'jour');
  /**
   * Recul de la fenêtre de 14 jours (« Afficher 14 jours de plus », ou levée par « Tout ») : en mémoire, lié à la query
   * string où il a été posé, donc remis à zéro à chaque changement de filtre ; une navigation vers /runs sans paramètre
   * rouvre la fenêtre de 14 jours.
   */
  const [win, setWin] = useState({ search: '', extra: 0 });
  const moreNoteId = useId();

  // Débounce de la recherche : le champ réagit tout de suite, la requête 250 ms après la dernière frappe.
  useEffect(() => {
    const timer = setTimeout(() => setAppliedQ(form.q), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [form.q]);

  const applied = useMemo<FilterState>(() => ({ ...form, q: appliedQ.trim() }), [form, appliedQ]);
  const search = toSearch(applied);

  // URL → état : lien interne, précédent/suivant (la clé de route porte la query string).
  useEffect(() => {
    if (location.pathname !== HISTORY_PATH || location.search === written.current) return;
    written.current = location.search;
    const next = parseFilters(location.search);
    setForm(next);
    setAppliedQ(next.q);
    setWanted(runFromSearch(location.search));
    setLifted(false);
  }, [locationKey]);

  // État → URL : replaceState, sans entrée d'historique par frappe ou par clic de filtre. `?run=` n'y revient pas : il est
  // gardé dans `wanted` jusqu'à ce que la file l'ait traité.
  useEffect(() => {
    if (location.pathname !== HISTORY_PATH) return;
    const next = search ? `?${search}` : '';
    written.current = next;
    if (location.search !== next) history.replaceState(history.state, '', `${location.pathname}${next}`);
  }, [search]);

  /** Lien profond traité par la file : `?run=` quitte l'adresse (sinon un rechargement le rejouerait). */
  const onWantedHandled = useCallback(() => {
    setWanted(null);
    if (location.pathname !== HISTORY_PATH || runFromSearch(location.search) === null) return;
    const params = new URLSearchParams(location.search);
    params.delete('run');
    const next = params.toString() ? `?${params.toString().replaceAll('%2C', ',')}` : '';
    written.current = next;
    history.replaceState(history.state, '', `${location.pathname}${next}`);
  }, []);

  const [lifted, setLifted] = useState(false);
  const extra = windowExtra(win, search, lifted);
  const setExtra = (value: number): void => setWin({ search, extra: value });

  // Deux lectures : tout l'historique (filtres locaux, comptes), et la recherche plein texte du serveur quand il y en a une.
  const base = useRuns(ALL_RUNS);
  const searching = applied.q !== '';
  const searchFilters = useMemo(() => toApiFilters({ ...EMPTY_FILTERS, q: applied.q }), [applied.q]);
  const found = useRuns(searchFilters, searching);
  const baseShown = useLast(base.data, true);
  const foundShown = useLast(found.data, searching);
  const stale = searching && found.data === null && found.loading && foundShown !== null;
  const searchPending = searching && foundShown === null;

  // File de décision (ADR-0038) : son total fait le compte « À décider », ses runs font le groupe « À décider » (#131).
  const decideQueue = useDecide().state.data;
  const queue = useMemo(() => (decideQueue ? new Set(decideQueue.items.map((item) => item.run.id)) : null), [decideQueue]);
  // Maintenance : données du registre (fournisseur d'iZy OS, `state_of`), jamais le nom d'une action (ADR-0001).
  const registry = useActions().data;
  const maintenance = useMemo(() => maintenanceTest(registry?.items ?? []), [registry]);

  const active = isActive(applied);
  const error = found.error ?? base.error;
  const invalid = error instanceof ApiError && error.status === 400;
  const screenError = useScreenError(invalid ? null : error, 'La liste des runs n’a pas pu être lue.');
  // Premier chargement seulement (#78) : la recherche et les rechargements gardent leur vue (`data-stale`).
  const waiting = isWaiting(base.loading, baseShown, error, useLinkState());
  const skeletonVisible = useDelayedSkeleton(waiting);

  const all = baseShown?.items ?? [];
  const subjects = baseShown?.subjects ?? [];
  const foundIds = useMemo(
    () => (searching ? new Set((foundShown?.items ?? []).map((run) => run.id)) : null),
    [searching, foundShown],
  );
  const now = Date.now();
  const matchOptions: MatchOptions = { found: foundIds, now, queue, maintenance };
  // Les runs en cours sont épinglés en tête : la liste ne les répète que si le filtre les demande.
  const running = listsRunning(applied);
  const shown = useMemo(
    () =>
      all
        .filter((run) => (running || run.status !== 'EN_COURS') && matchesFilters(run, applied, matchOptions))
        .sort((a, b) => runTime(b) - runTime(a)),
    // `now` n'est pas une dépendance : la période « 24 h » se recalcule avec les données, pas à chaque rendu.
    [all, applied, foundIds, queue, maintenance, running],
  );
  const tileCounts = useMemo(() => groupCounts(all, applied, matchOptions), [all, applied, foundIds, queue, maintenance]);
  const detailCounts = useMemo(() => statusCounts(all, applied, matchOptions), [all, applied, foundIds, queue, maintenance]);
  const unreadQuick = useMemo(
    () => all.filter((run) => matchesFilters(run, { ...applied, unread: true }, matchOptions)).length,
    [all, applied, foundIds, queue, maintenance],
  );
  const hiddenMaintenance = useMemo(() => maintenanceHidden(all, applied, matchOptions), [all, applied, foundIds, queue, maintenance]);
  const providers = useMemo(() => [...new Set(all.map((run) => run.provider))].sort((a, b) => providerLabel(a).localeCompare(providerLabel(b), 'fr')), [all]);
  const pinned = useMemo(() => pinnedRuns(all), [all]);

  // Fenêtre de 14 jours (D100) : vue par jour, sans période ni recherche seulement. Les compteurs portent sur tout le filtre.
  const windowOn = view === 'jour' && windowApplies(applied);
  const start = windowStart(now, extra);
  const visible = useMemo(() => (windowOn ? shown.filter((run) => inWindow(run, start)) : shown), [shown, windowOn, start]);
  const older = shown.length - visible.length;

  // Runs arrivés sous les yeux : jouent « frais » une fois (pas au premier chargement).
  const seen = useRef<Set<string> | null>(null);
  const [fresh, setFresh] = useState<ReadonlySet<string>>(() => new Set());
  useEffect(() => {
    if (!baseShown) return;
    const ids = baseShown.items.map((run) => run.id);
    if (seen.current === null) {
      seen.current = new Set(ids);
      return;
    }
    const known = seen.current;
    const arrived = ids.filter((id) => !known.has(id));
    for (const id of arrived) known.add(id);
    setFresh(new Set(arrived));
  }, [baseShown]);

  /** Tout filtre de la liste ramène à la liste : « À décider » ne se combine pas avec eux. */
  const patch = (change: Partial<FilterState>): void => setForm((prev) => ({ ...prev, ...('decide' in change ? {} : { decide: false }), ...change }));
  const onQuick = (key: QuickFilter): void => setForm((prev) => ({ ...prev, ...quickPatch(key, prev) }));

  const choosePeriod = (period: Period): void => {
    setCustomMode(period === 'custom');
    patch(periodPatch(period));
    // « Tout » montre tous les jours, quels que soient les filtres posés ensuite ; « Dates » garde l'état de la fenêtre.
    if (period !== 'custom') setLifted(period === 'all');
  };

  const searchRef = useRef<HTMLDivElement>(null);
  const reset = (): void => {
    setCustomMode(false);
    setLifted(false);
    setForm(EMPTY_FILTERS);
    setAppliedQ('');
    searchRef.current?.querySelector('input')?.focus();
  };

  /** Racines dont les suites sont dépliées. */
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  const toggle = (id: string): void =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const derived = periodOf(form);
  const period: Period = customMode || derived === 'custom' ? 'custom' : derived;
  // « Tout » ne se presse qu'une fois la fenêtre de 14 jours levée ; avant, aucun segment n'est pressé.
  const pressed = pressedPeriod(period, { windowOn, extra });

  const days = useMemo(() => (view === 'jour' ? byDay(groupRuns(visible, !active)) : []), [view, visible, active]);
  const actionBlocks = useMemo(
    () => (view === 'action' ? groupByAction(shown).map((group) => ({ group, rows: groupRuns(group.runs, !active) })) : []),
    [view, shown, active],
  );
  const unreadCount = shown.filter(isUnread).length;
  const pending = (foundShown ?? baseShown)?.indexed.pending ?? 0;
  const truncated = baseShown !== null && baseShown.items.length < baseShown.total;
  const windowDays = HISTORY_WINDOW_DAYS * (extra + 1);
  const today = dayKey(now);

  /** Une ligne et ses suites : la même pour la vue par jour et la vue par action. */
  const renderRow = ({ run, suites, orphanSuite }: RunGroup) => {
    const count = Math.max(run.childrenCount ?? 0, suites.length);
    const open = expanded.has(run.id);
    return (
      <HistoryRow key={run.id} run={run} orphanSuite={orphanSuite} fresh={fresh.has(run.id)} subjects={subjects}>
        {count > 0 && suites.length > 0 ? (
          <>
            <button
              type="button"
              className="history-suites__toggle"
              aria-expanded={open}
              aria-controls={`suites-${run.id}`}
              onClick={() => toggle(run.id)}
            >
              <svg className="icon history-suites__chevron" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
                <path d="m7.5 5 5 5-5 5" />
              </svg>
              {plural(count, 'suite', 'suites')}
              <span className="visually-hidden"> de {run.label}</span>
            </button>
            {open ? (
              <ul className="history-list history-suites" id={`suites-${run.id}`}>
                {suites.map((suite) => (
                  <HistoryRow key={suite.id} run={suite} fresh={fresh.has(suite.id)} subjects={subjects} />
                ))}
              </ul>
            ) : null}
          </>
        ) : count > 0 ? (
          <p className="history-suites__count">
            {plural(count, 'suite', 'suites')} hors de cette liste ·{' '}
            <Link to={runPath(run.id)} className="history-suites__link">
              {count > 1 ? 'Voir les suites' : 'Voir la suite'}
              <span className="visually-hidden"> de {run.label}</span>
            </Link>
          </p>
        ) : null}
      </HistoryRow>
    );
  };

  return (
    <main className="page history">
      <div className="pagehead history-head">
        <h1 className="pagehead__title" ref={screenTitleRef} tabIndex={-1}>
          Runs
        </h1>
        {baseShown && baseShown.overall > 0 ? (
          <p className="history-head__sub">
            {plural(baseShown.overall, 'run', 'runs')}
            {all.length > 0 ? ` depuis le ${dayLong.format(new Date(Math.min(...all.map(runTime))))}` : ''}
          </p>
        ) : skeletonVisible ? (
          <p className="history-head__sub" aria-hidden="true">
            <SkeletonLine width="30ch" inline />
          </p>
        ) : null}
        {pending > 0 ? (
          <p className="indexing" role="status">
            <span className="indexing__dot" aria-hidden="true" />
            Indexation en cours
            <span className="indexing__detail num">{plural(pending, 'CR restant', 'CR restants')}</span>
          </p>
        ) : null}
      </div>

      <RunsPinned runs={pinned} subjects={subjects} />

      <div ref={searchRef} data-counts-loading={waiting ? (skeletonVisible ? 'bar' : 'wait') : undefined}>
        <HistoryToolbar
          form={form}
          actions={baseShown?.actions ?? []}
          providers={providers}
          subjects={subjects}
          groupCounts={tileCounts}
          statusCounts={detailCounts}
          period={period}
          pressed={pressed}
          active={active || form.q !== ''}
          resultCount={shown.length}
          quickCounts={{ decide: decideQueue ? decideQueue.total : null, unread: unreadQuick, pannes: tileCounts.get('pannes') ?? 0 }}
          onQuick={onQuick}
          onChange={patch}
          onPeriod={choosePeriod}
          onReset={reset}
        />
      </div>

      {applied.decide ? (
        <DecideView wanted={wanted} onWantedHandled={onWantedHandled} />
      ) : (
        <>
          {invalid && error ? (
            <ErrorBanner title="Cette recherche n’est pas valide." detail={error.message} />
          ) : screenError ? (
            <ErrorBanner title={screenError.title} detail={screenError.detail} />
          ) : null}

          <SkeletonZone waiting={waiting} label="de la liste des runs" skeleton={<HistorySkeleton viewSwitch={<ViewSwitch view={view} onChange={setView} />} />}>
            {baseShown && all.length > 0 ? (
              <div className="history-count hcount" aria-live="polite">
                <p className="history-count__total">
                  {searchPending ? (
                    'Recherche en cours…'
                  ) : (
                    <>
                      <b className="num">{visible.length}</b> {visible.length > 1 ? 'runs affichés' : 'run affiché'}
                      {windowOn && older > 0 ? (
                        <span className="history-count__of">
                          {' '}
                          ({windowDays} derniers jours) · {shown.length} dans le filtre{active ? ` sur ${baseShown.overall}` : ''}
                        </span>
                      ) : active ? (
                        <span className="history-count__of"> sur {baseShown.overall}</span>
                      ) : null}
                      {view === 'action' ? <span className="history-count__of"> · {plural(actionBlocks.length, 'action', 'actions')}</span> : null}
                      {unreadCount > 0 ? (
                        <span className="history-count__of">
                          {' '}
                          · {unreadCount} non {unreadCount > 1 ? 'lus' : 'lu'}
                        </span>
                      ) : null}
                      {truncated ? <span className="history-count__of"> · les {all.length} plus récents lus</span> : null}
                    </>
                  )}
                </p>
                {hiddenMaintenance > 0 ? (
                  <p className="history-count__maint">
                    {plural(hiddenMaintenance, 'run de maintenance masqué', 'runs de maintenance masqués')} ·{' '}
                    <button type="button" className="history-count__link" onClick={() => patch({ maintenance: true })}>
                      les afficher
                    </button>
                  </p>
                ) : applied.maintenance ? (
                  <p className="history-count__maint">
                    Maintenance affichée ·{' '}
                    <button type="button" className="history-count__link" onClick={() => patch({ maintenance: false })}>
                      la masquer
                    </button>
                  </p>
                ) : null}
                <ViewSwitch view={view} onChange={setView} />
              </div>
            ) : null}

            {baseShown && all.length === 0 && !error ? (
              <div className="empty">
                <p className="empty__title">Aucun run pour l’instant.</p>
                <p className="empty__text">
                  Lancer une action avec <code>agenticos run &lt;action&gt;</code> : elle apparaîtra ici dans les secondes qui suivent.
                </p>
              </div>
            ) : null}

            {baseShown && all.length > 0 && shown.length === 0 && !searchPending ? (
              <div className="history-noresult">
                <p className="history-noresult__title">Aucun run ne correspond à ces filtres.</p>
                <p className="history-noresult__text">Élargir la période, retirer un filtre ou changer de sujet peut aider.</p>
                <button type="button" className="btn btn--sm" onClick={reset}>
                  <CloseIcon />
                  Réinitialiser les filtres
                </button>
              </div>
            ) : null}

            {view === 'action' && shown.length > 0 ? (
              <div data-stale={stale ? 'true' : undefined} aria-busy={stale} className="history-stale">
                <HistoryByAction blocks={actionBlocks} now={now} renderRow={renderRow} />
              </div>
            ) : null}

            {view === 'jour' && shown.length > 0 ? (
              <div className="history-table" data-stale={stale ? 'true' : undefined} aria-busy={stale}>
                {days.length > 0 ? (
                  <div className="history-table__head" aria-hidden="true">
                    <span>Statut</span>
                    <span>Run, résumé et cause</span>
                    <span>Sujet</span>
                    <span className="history-col--date">Début</span>
                    <span className="history-col--duration">Durée</span>
                  </div>
                ) : null}
                {days.map((day) => {
                  const { name, date } = dayName(day.key);
                  const pinnedToday = day.key === today && !running ? pinned.length : 0;
                  return (
                    <section key={day.key} className="history-day" aria-labelledby={dayId(day.key)}>
                      <header className="history-day__head">
                        <h2 className="history-day__title" id={dayId(day.key)} tabIndex={-1}>
                          {name}
                        </h2>
                        <span className="history-day__count">
                          {date ? `${date} · ` : ''}
                          <span className="num">{plural(day.runs.length, 'run', 'runs')}</span>
                          {pinnedToday > 0 ? `, et ${pinnedToday} en cours épinglé${pinnedToday > 1 ? 's' : ''} en tête` : ''}
                        </span>
                      </header>
                      <ul className="history-list">{day.groups.map((group) => renderRow(group))}</ul>
                    </section>
                  );
                })}
                {visible.length === 0 ? (
                  <p className="state">{!Number.isFinite(extra) ? 'Aucun run dans ce filtre.' : `Aucun run sur les ${windowDays} derniers jours dans ce filtre.`}</p>
                ) : null}
              </div>
            ) : null}

            {windowOn && older > 0 && !searchPending ? (
              <div className="hmore">
                <button type="button" className="btn hmore__btn" aria-describedby={moreNoteId} onClick={() => setExtra(extra + 1)}>
                  Afficher {HISTORY_WINDOW_DAYS} jours de plus
                </button>
                <p className="hmore__note" id={moreNoteId}>
                  {plural(older, 'run plus ancien', 'runs plus anciens')} dans ce filtre · affichés depuis le {dayLong.format(new Date(start))}
                </p>
              </div>
            ) : null}
          </SkeletonZone>
        </>
      )}
    </main>
  );
}

interface SwitchProps {
  view: (typeof VIEWS)[number];
  onChange: (view: (typeof VIEWS)[number]) => void;
}

/** Bascule « Par jour / Par action » (D80), mémorisée par `viewPrefs`. */
function ViewSwitch({ view, onChange }: SwitchProps) {
  const labelId = useId();
  return (
    <div className="seg history-seg hgroup" role="group" aria-labelledby={labelId}>
      <span className="seg__label" id={labelId}>
        Regrouper
      </span>
      <button type="button" className="seg__item" aria-pressed={view === 'jour'} onClick={() => onChange('jour')}>
        Par jour
      </button>
      <button type="button" className="seg__item" aria-pressed={view === 'action'} onClick={() => onChange('action')}>
        Par action
      </button>
    </div>
  );
}
