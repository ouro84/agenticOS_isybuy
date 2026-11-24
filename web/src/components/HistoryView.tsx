import { useEffect, useMemo, useRef, useState } from 'react';
import { ApiError } from '../api.ts';
import type { RunFilters, RunStatus, RunSummary, RunsResponse } from '../api.ts';
import {
  EMPTY_FILTERS,
  FILTER_STATUSES,
  HISTORY_LIMIT,
  dayKey,
  isActive,
  isUnread,
  keyDate,
  matchesFilters,
  parseFilters,
  periodOf,
  periodPatch,
  runTime,
  statusCounts,
  toApiFilters,
  toSearch,
  weekKey,
} from '../filters.ts';
import type { FilterState, Period } from '../filters.ts';
import { plural, statusLabel } from '../format.ts';
import { useRuns } from '../hooks.ts';
import { HISTORY_PATH, runPath, screenTitleRef, useLocationKey } from '../routes.ts';
import { ErrorBanner } from './ErrorBanner.tsx';
import { CloseIcon } from './Icons.tsx';
import { HistoryReleve, useWeeklyReleve } from './HistoryReleve.tsx';
import { HistoryRow } from './HistoryRow.tsx';
import { HistoryToolbar } from './HistoryToolbar.tsx';
import { Link } from './Link.tsx';
import { providerLabel } from '../provider.ts';
import '../history.css';

export const SEARCH_DEBOUNCE_MS = 250;

/** Tout l'historique (jusqu'au plafond du serveur) : le relevé et les filtres travaillent dessus. */
const ALL_RUNS: RunFilters = { limit: HISTORY_LIMIT };

interface RunGroup {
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
  /** Runs du jour, suites comprises (compte et répartition de l'en-tête). */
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

function dayName(key: string): string {
  if (key === dayKey(Date.now())) return 'Aujourd’hui';
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  if (key === dayKey(yesterday)) return 'Hier';
  const name = dayLong.format(keyDate(key));
  return name.charAt(0).toUpperCase() + name.slice(1);
}

const dayId = (key: string): string => `history-day-${key}`;

/** Répartition par statut, dans l'ordre des tuiles. */
function distribution(runs: readonly RunSummary[]): [RunStatus, number][] {
  const counts = new Map<RunStatus, number>();
  for (const run of runs) counts.set(run.status, (counts.get(run.status) ?? 0) + 1);
  return FILTER_STATUSES.filter((status) => counts.has(status)).map((status) => [status, counts.get(status) ?? 0]);
}

/** Garde la dernière réponse pendant qu'une autre charge : la liste ne clignote pas. */
function useLast(data: RunsResponse | null, keep: boolean): RunsResponse | null {
  const [last, setLast] = useState<RunsResponse | null>(null);
  useEffect(() => {
    if (data) setLast(data);
    else if (!keep) setLast(null);
  }, [data, keep]);
  return data ?? (keep ? last : null);
}

const reducedMotion = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export function HistoryView() {
  const locationKey = useLocationKey();
  const [form, setForm] = useState<FilterState>(() => parseFilters(location.search));
  const [appliedQ, setAppliedQ] = useState(form.q);
  const [customMode, setCustomMode] = useState(false);
  /** Dernière query string connue de l'URL, écrite par nous ou lue : évite la boucle URL ↔ état. */
  const written = useRef(location.search);
  const weekly = useWeeklyReleve();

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
  }, [locationKey]);

  // État → URL : replaceState, sans entrée d'historique par frappe ou par clic de filtre.
  useEffect(() => {
    if (location.pathname !== HISTORY_PATH) return;
    const next = search ? `?${search}` : '';
    written.current = next;
    if (location.search !== next) history.replaceState(null, '', `${location.pathname}${next}`);
  }, [search]);

  // Deux lectures : tout l'historique (relevé, filtres locaux), et la recherche plein texte du serveur quand il y en a une.
  const base = useRuns(ALL_RUNS);
  const searching = applied.q !== '';
  const searchFilters = useMemo(() => toApiFilters({ ...EMPTY_FILTERS, q: applied.q }), [applied.q]);
  const found = useRuns(searchFilters, searching);
  const baseShown = useLast(base.data, true);
  const foundShown = useLast(found.data, searching);
  const stale = searching && found.data === null && found.loading && foundShown !== null;
  const searchPending = searching && foundShown === null;

  const active = isActive(applied);
  const error = found.error ?? base.error;
  const invalid = error instanceof ApiError && error.status === 400;

  const all = baseShown?.items ?? [];
  const foundIds = useMemo(
    () => (searching ? new Set((foundShown?.items ?? []).map((run) => run.id)) : null),
    [searching, foundShown],
  );
  const now = Date.now();
  const matchOptions = { found: foundIds, now };
  const shown = useMemo(
    () => all.filter((run) => matchesFilters(run, applied, matchOptions)).sort((a, b) => runTime(b) - runTime(a)),
    // `now` n'est pas une dépendance : la période « 24 h » se recalcule avec les données, pas à chaque rendu.
    [all, applied, foundIds],
  );
  const shownIds = useMemo(() => new Set(shown.map((run) => run.id)), [shown]);
  const counts = useMemo(() => statusCounts(all, applied, matchOptions), [all, applied, foundIds]);
  const present = useMemo(() => new Set(all.map((run) => run.status)), [all]);
  const providers = useMemo(() => [...new Set(all.map((run) => run.provider))].sort((a, b) => providerLabel(a).localeCompare(providerLabel(b), 'fr')), [all]);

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

  const patch = (change: Partial<FilterState>): void => setForm((prev) => ({ ...prev, ...change }));

  const choosePeriod = (period: Period): void => {
    setCustomMode(period === 'custom');
    patch(periodPatch(period));
  };

  const searchRef = useRef<HTMLDivElement>(null);
  const reset = (): void => {
    setCustomMode(false);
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

  const days = byDay(groupRuns(shown, !active));
  const longest = Math.max(0, ...shown.map((run) => (run.status === 'EN_COURS' ? 0 : (run.durationMs ?? 0))));
  const unreadCount = shown.filter(isUnread).length;
  const spread = distribution(shown);
  const pending = (foundShown ?? baseShown)?.indexed.pending ?? 0;
  const truncated = baseShown !== null && baseShown.items.length < baseShown.total;

  /** Clic sur une colonne du relevé : la liste défile jusqu'au jour, le prend en focus et le surligne une fois. */
  const pick = (key: string): void => {
    const target = weekly
      ? days.find((day) => weekKey(keyDate(day.key)) === key)
      : days.find((day) => day.key === key);
    if (!target) return;
    const heading = document.getElementById(dayId(target.key));
    if (!heading) return;
    const reduce = reducedMotion();
    heading.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
    heading.focus({ preventScroll: true });
    if (!reduce) {
      heading.classList.remove('is-fresh');
      void heading.offsetWidth;
      heading.classList.add('is-fresh');
    }
  };

  return (
    <main className="page history">
      <div className="pagehead history-head">
        <h1 className="pagehead__title" ref={screenTitleRef} tabIndex={-1}>
          Historique
        </h1>
        {baseShown && baseShown.overall > 0 ? (
          <p className="history-head__sub">
            {plural(baseShown.overall, 'run', 'runs')}
            {all.length > 0 ? ` depuis le ${dayLong.format(new Date(Math.min(...all.map(runTime))))}` : ''}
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

      <div ref={searchRef}>
        <HistoryToolbar
          form={form}
          actions={baseShown?.actions ?? []}
          providers={providers}
          counts={counts}
          present={present}
          period={period}
          active={active || form.q !== ''}
          onChange={patch}
          onPeriod={choosePeriod}
          onReset={reset}
        />
      </div>

      {invalid && error ? (
        <ErrorBanner title="Cette recherche n’est pas valide." detail={error.message} />
      ) : error ? (
        <ErrorBanner
          title="Le serveur iZy OS ne répond pas."
          detail={
            baseShown
              ? 'La liste affichée peut être périmée. Nouvelle tentative toutes les 10 s.'
              : 'Nouvelle tentative toutes les 10 s. Vérifier que « agenticos serve » tourne.'
          }
        />
      ) : null}

      {base.loading && !baseShown ? (
        <p className="state" role="status">
          Chargement des runs…
        </p>
      ) : null}

      {baseShown && all.length > 0 ? <HistoryReleve runs={all} shown={shownIds} weekly={weekly} onPick={pick} /> : null}

      {baseShown && all.length > 0 ? (
        <div className="history-count" aria-live="polite">
          <p className="history-count__total">
            {searchPending ? (
              'Recherche en cours…'
            ) : (
              <>
                <b className="num">{shown.length}</b> {shown.length > 1 ? 'runs affichés' : 'run affiché'}
                {active ? <span className="history-count__of"> sur {baseShown.overall}</span> : null}
                {truncated ? (
                  <span className="history-count__of"> · les {all.length} plus récents lus</span>
                ) : null}
              </>
            )}
          </p>
          {!searchPending && shown.length > 0 ? (
            <p className="history-count__spread num">
              {spread.map(([status, n]) => `${statusLabel(status)} ${n}`).join(' · ')}
              {unreadCount > 0 ? ` · ${unreadCount} non ${unreadCount > 1 ? 'lus' : 'lu'}` : ''}
            </p>
          ) : null}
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
          <p className="history-noresult__text">Élargir la période, retirer un statut ou changer de fournisseur peut aider.</p>
          <button type="button" className="btn btn--sm" onClick={reset}>
            <CloseIcon />
            Réinitialiser les filtres
          </button>
        </div>
      ) : null}

      {shown.length > 0 ? (
        <div className="history-table" data-stale={stale ? 'true' : undefined} aria-busy={stale}>
          <div className="history-table__head" aria-hidden="true">
            <span>Statut</span>
            <span>Action et cause</span>
            <span className="history-col--provider">Fournisseur</span>
            <span className="history-col--date">Début</span>
            <span className="history-col--duration">Durée</span>
            <span className="history-col--cost">Coût</span>
            <span className="history-col--read">Lu</span>
          </div>
          {days.map((day) => {
            const dayRuns = distribution(day.runs);
            return (
              <section key={day.key} className="history-day" aria-labelledby={dayId(day.key)}>
                <header className="history-day__head">
                  <h2 className="history-day__title" id={dayId(day.key)} tabIndex={-1}>
                    {dayName(day.key)}
                  </h2>
                  <span className="history-day__count num">{plural(day.runs.length, 'run', 'runs')}</span>
                  <span className="history-dist" aria-hidden="true">
                    {dayRuns.map(([status, n]) => (
                      <i key={status} data-status={status} style={{ flexGrow: n }} />
                    ))}
                  </span>
                </header>
                <ul className="history-list">
                  {day.groups.map(({ run, suites, orphanSuite }) => {
                    const count = Math.max(run.childrenCount ?? 0, suites.length);
                    const open = expanded.has(run.id);
                    return (
                      <HistoryRow key={run.id} run={run} longest={longest} orphanSuite={orphanSuite} fresh={fresh.has(run.id)}>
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
                                  <HistoryRow key={suite.id} run={suite} longest={longest} fresh={fresh.has(suite.id)} />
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
                  })}
                </ul>
              </section>
            );
          })}
        </div>
      ) : null}
    </main>
  );
}
