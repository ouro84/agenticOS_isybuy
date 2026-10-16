import { AnimatePresence } from 'motion/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ApiError } from '../api.ts';
import type { RunsResponse } from '../api.ts';
import { EMPTY_FILTERS, isActive, localDate, parseFilters, periodOf, toApiFilters, toSearch } from '../filters.ts';
import type { FilterState, Period } from '../filters.ts';
import { plural } from '../format.ts';
import { useRuns } from '../hooks.ts';
import { HISTORY_PATH, screenTitleRef, useLocationKey } from '../routes.ts';
import { ErrorBanner } from './ErrorBanner.tsx';
import { HistoryToolbar } from './HistoryToolbar.tsx';
import { RunRow } from './RunRow.tsx';

export const SEARCH_DEBOUNCE_MS = 250;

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
              : 'Nouvelle tentative toutes les 10 s. Vérifie que « agenticos serve » tourne.'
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
            <p className="empty__text">Aucun run ne correspond à ces filtres. Élargis la période ou retire un statut.</p>
          </div>
        ) : (
          <div className="empty">
            <p className="empty__title">Aucun run pour l’instant.</p>
            <p className="empty__text">
              Lance une action avec <code>agenticos run &lt;action&gt;</code> : elle apparaîtra ici dans les secondes qui suivent.
            </p>
          </div>
        )
      ) : null}

      {shown && shown.items.length > 0 ? (
        <ul className="runs" data-stale={stale} aria-busy={stale}>
          <AnimatePresence initial={false}>
            {shown.items.map((run) => (
              <RunRow key={run.id} run={run} />
            ))}
          </AnimatePresence>
        </ul>
      ) : null}
    </main>
  );
}
