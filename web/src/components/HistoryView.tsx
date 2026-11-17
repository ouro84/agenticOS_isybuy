import { AnimatePresence } from 'motion/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ApiError } from '../api.ts';
import type { RunSummary, RunsResponse } from '../api.ts';
import { EMPTY_FILTERS, isActive, localDate, parseFilters, periodOf, toApiFilters, toSearch } from '../filters.ts';
import type { FilterState, Period } from '../filters.ts';
import { plural } from '../format.ts';
import { useRuns } from '../hooks.ts';
import { HISTORY_PATH, runPath, screenTitleRef, useLocationKey } from '../routes.ts';
import { ErrorBanner } from './ErrorBanner.tsx';
import { HistoryToolbar } from './HistoryToolbar.tsx';
import { Link } from './Link.tsx';
import { RunRow } from './RunRow.tsx';

export const SEARCH_DEBOUNCE_MS = 250;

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

export function HistoryView() {
  const locationKey = useLocationKey();
  const [form, setForm] = useState<FilterState>(() => parseFilters(location.search));
  const [appliedQ, setAppliedQ] = useState(form.q);
  const [customMode, setCustomMode] = useState(false);
  /** Dernière query string connue de l'URL, écrite par nous ou lue : évite la boucle URL ↔ état. */
  const written = useRef(location.search);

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

  const apiFilters = useMemo(() => toApiFilters(applied), [applied]);
  const active = isActive(applied);
  const { data, error, loading } = useRuns(apiFilters);

  // On garde la dernière réponse pendant qu'une autre charge : la liste et le menu d'actions ne clignotent pas.
  const [last, setLast] = useState<RunsResponse | null>(null);
  useEffect(() => {
    if (data) setLast(data);
  }, [data]);
  const shown = data ?? last;
  const stale = data === null && last !== null && loading;

  const invalid = error instanceof ApiError && error.status === 400;
  const grandTotal = shown?.overall ?? null;
  const matches = shown?.total ?? 0;

  const patch = (change: Partial<FilterState>): void => setForm((prev) => ({ ...prev, ...change }));

  const choosePeriod = (period: Period): void => {
    setCustomMode(period === 'custom');
    if (period === 'all') patch({ from: '', to: '' });
    else if (period === '7d') patch({ from: localDate(6), to: '' });
    else if (period === '30d') patch({ from: localDate(29), to: '' });
  };

  const reset = (): void => {
    setCustomMode(false);
    setForm(EMPTY_FILTERS);
    setAppliedQ('');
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

  const summary = active
    ? `${plural(matches, 'résultat', 'résultats')}${grandTotal !== null ? ` sur ${grandTotal}` : ''}`
    : plural(matches, 'run', 'runs');
  const truncated = shown !== null && shown.items.length < shown.total;

  return (
    <main className="page">
      <div className="pagehead">
        <h1 className="pagehead__title" ref={screenTitleRef} tabIndex={-1}>
          Historique
        </h1>
        {shown && shown.indexed.pending > 0 ? (
          <p className="indexing" role="status">
            <span className="indexing__dot" aria-hidden="true" />
            Indexation en cours
            <span className="indexing__detail num">{plural(shown.indexed.pending, 'CR restant', 'CR restants')}</span>
          </p>
        ) : null}
      </div>

      <HistoryToolbar
        form={form}
        actions={shown?.actions ?? []}
        period={period}
        active={active || form.q !== ''}
        onChange={patch}
        onPeriod={choosePeriod}
        onReset={reset}
      />

      {invalid && error ? (
        <ErrorBanner title="Ces filtres ne sont pas valides." detail={error.message} />
      ) : error ? (
        <ErrorBanner
          title="Le serveur AgenticOS ne répond pas."
          detail={
            shown
              ? 'La liste affichée peut être périmée. Nouvelle tentative toutes les 10 s.'
              : 'Nouvelle tentative toutes les 10 s. Vérifier que « agenticos serve » tourne.'
          }
        />
      ) : null}

      {loading && !shown ? (
        <p className="state" role="status">
          Chargement des runs…
        </p>
      ) : null}

      {shown ? (
        <p className="resultline num" aria-live="polite">
          {summary}
          {truncated ? ` · ${shown.items.length} affichés` : ''}
        </p>
      ) : null}

      {shown && shown.items.length === 0 && !error ? (
        active ? (
          <div className="empty">
            <p className="empty__title">Aucun résultat.</p>
            <p className="empty__text">Aucun run ne correspond à ces filtres. Élargir la période ou retirer un statut peut aider.</p>
            <button type="button" className="btn empty__action" onClick={reset}>
              Effacer les filtres
            </button>
          </div>
        ) : (
          <div className="empty">
            <p className="empty__title">Aucun run pour l’instant.</p>
            <p className="empty__text">
              Lancer une action avec <code>agenticos run &lt;action&gt;</code> : elle apparaîtra ici dans les secondes qui suivent.
            </p>
          </div>
        )
      ) : null}

      {shown && shown.items.length > 0 ? (
        <ul className="runs" data-stale={stale} aria-busy={stale}>
          <AnimatePresence initial={false}>
            {groupRuns(shown.items, !active).map(({ run, suites, orphanSuite }) => {
              const count = Math.max(run.childrenCount ?? 0, suites.length);
              const open = expanded.has(run.id);
              return (
                <RunRow key={run.id} run={run} orphanSuite={orphanSuite}>
                  {count > 0 && suites.length > 0 ? (
                    <>
                      <button
                        type="button"
                        className="suites__toggle"
                        aria-expanded={open}
                        aria-controls={`suites-${run.id}`}
                        onClick={() => toggle(run.id)}
                      >
                        <svg className="icon suites__chevron" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
                          <path d="m7.5 5 5 5-5 5" />
                        </svg>
                        {plural(count, 'suite', 'suites')}
                      </button>
                      {open ? (
                        <ul className="runs suites" id={`suites-${run.id}`}>
                          {suites.map((suite) => (
                            <RunRow key={suite.id} run={suite} />
                          ))}
                        </ul>
                      ) : null}
                    </>
                  ) : count > 0 ? (
                    <p className="suites__count">
                      {plural(count, 'suite', 'suites')} hors de cette page ·{' '}
                      <Link to={runPath(run.id)} className="suites__link">
                        {count > 1 ? 'Voir les suites' : 'Voir la suite'}
                        <span className="visually-hidden"> de {run.label}</span>
                      </Link>
                    </p>
                  ) : null}
                </RunRow>
              );
            })}
          </AnimatePresence>
        </ul>
      ) : null}
    </main>
  );
}
