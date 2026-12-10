import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import type { KeyboardEvent } from 'react';
import type { ActionRef, RunsSubjectRef, RunStatus } from '../api.ts';
import type { FilterState, Period, StatusGroup } from '../filters.ts';
import { plural } from '../format.ts';
import { activeFilterChips, activeFilterCount, clearFilterPatch } from '../historyToolbar.ts';
import { QUICK_FILTERS, pressedQuick } from '../runsModel.ts';
import type { QuickFilter } from '../runsModel.ts';
import { MoreFiltersButton, MoreFiltersPanel, moreFiltersCount } from './HistoryMoreFilters.tsx';
import { CloseIcon, SearchIcon } from './Icons.tsx';
import { StatusGlyph } from './StatusGlyph.tsx';
import { SubjectFilter } from './SubjectFilter.tsx';

interface Props {
  form: FilterState;
  actions: ActionRef[];
  /** Fournisseurs présents dans l'historique, triés. */
  providers: string[];
  /** Sujets lisibles (`RunsResponse.subjects`), vide d'un ancien serveur. */
  subjects: readonly RunsSubjectRef[];
  /** Runs par groupe selon les autres filtres (les tuiles se comptent sans leur propre filtre). */
  groupCounts: ReadonlyMap<StatusGroup, number>;
  /** Runs par statut selon les autres filtres (menu « Détail »). */
  statusCounts: ReadonlyMap<RunStatus, number>;
  period: Period;
  /** Segment de période pressé : `period`, sauf « Tout » tant que la fenêtre de 14 jours borne la liste (aucun). */
  pressed: Period | null;
  active: boolean;
  /** Runs qui passent les filtres : le pied du panneau compact les dit. */
  resultCount: number;
  /** Comptes des filtres rapides : « À décider » vaut le total de la file (null tant qu'elle n'est pas lue). */
  quickCounts: { decide: number | null; unread: number; pannes: number };
  onQuick: (key: QuickFilter) => void;
  onChange: (patch: Partial<FilterState>) => void;
  onPeriod: (period: Period) => void;
  onReset: () => void;
}

const PERIODS: { value: Period; label: string; name: string }[] = [
  { value: '24h', label: '24 h', name: '24 heures' },
  { value: '7d', label: '7 j', name: '7 jours' },
  { value: '30d', label: '30 j', name: '30 jours' },
  { value: 'all', label: 'Tout', name: 'Tout' },
  { value: 'custom', label: 'Dates', name: 'Dates' },
];

/** Sous 820 px, la barre range ses filtres derrière « Filtres (n) » (D204) : même seuil que la forme compacte de history.css. */
const COMPACT_QUERY = '(max-width: 820px)';

function subscribeCompact(onChange: () => void): () => void {
  if (typeof matchMedia !== 'function') return () => undefined;
  const query = matchMedia(COMPACT_QUERY);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}
const readCompact = (): boolean => typeof matchMedia === 'function' && matchMedia(COMPACT_QUERY).matches;

/** Vrai sous 820 px : la barre rend sa forme compacte. Au-delà, le rendu de bureau est celui d'avant, à l'identique. */
const useCompactBar = (): boolean => useSyncExternalStore(subscribeCompact, readCompact, () => false);

interface PeriodProps {
  form: FilterState;
  period: Period;
  pressed: Period | null;
  onChange: (patch: Partial<FilterState>) => void;
  onPeriod: (period: Period) => void;
}

/** Période : segments, puis les deux dates du mode « Dates ». Un fragment : à la barre de bureau, ses enfants sont des éléments de la ligne. */
function PeriodControls({ form, period, pressed, onChange, onPeriod }: PeriodProps) {
  const periodId = useId();
  const fromId = useId();
  const toId = useId();
  return (
    <>
      <div className="seg history-seg" role="group" aria-labelledby={periodId}>
        <span className="seg__label" id={periodId}>
          Période
        </span>
        {PERIODS.map(({ value, label, name }) => (
          <button
            key={value}
            type="button"
            className="seg__item"
            aria-pressed={pressed === value}
            aria-label={name === label ? undefined : name}
            onClick={() => onPeriod(value)}
          >
            {label}
          </button>
        ))}
      </div>

      {period === 'custom' ? (
        <div className="history-dates">
          <label className="seg__label" htmlFor={fromId}>
            Du
          </label>
          <input
            id={fromId}
            className="input history-dates__input num"
            type="date"
            value={form.from}
            max={form.to || undefined}
            onChange={(event) => onChange({ from: event.target.value })}
          />
          <label className="seg__label" htmlFor={toId}>
            au
          </label>
          <input
            id={toId}
            className="input history-dates__input num"
            type="date"
            value={form.to}
            min={form.from || undefined}
            onChange={(event) => onChange({ to: event.target.value })}
          />
        </div>
      ) : null}
    </>
  );
}

interface SearchProps {
  id: string;
  form: FilterState;
  className: string;
  placeholder: string;
  onChange: (patch: Partial<FilterState>) => void;
}

function SearchField({ id, form, className, placeholder, onChange }: SearchProps) {
  return (
    <div className={className}>
      <label className="visually-hidden" htmlFor={id}>
        Rechercher dans les runs et leurs comptes rendus
      </label>
      <SearchIcon className="icon history-search__icon" />
      <input
        id={id}
        className="input history-search__input"
        type="search"
        value={form.q}
        maxLength={200}
        placeholder={placeholder}
        autoComplete="off"
        spellCheck={false}
        onChange={(event) => onChange({ q: event.target.value })}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && form.q) {
            event.preventDefault();
            onChange({ q: '' });
          }
        }}
      />
      {form.q ? (
        <button type="button" className="history-search__clear" aria-label="Effacer la recherche" onClick={() => onChange({ q: '' })}>
          <CloseIcon />
        </button>
      ) : null}
    </div>
  );
}

interface QuickProps {
  form: FilterState;
  counts: Props['quickCounts'];
  onQuick: (key: QuickFilter) => void;
}

/**
 * Filtres rapides de l'écran Runs (#131) : Tous, Non lus, À décider (n), Pannes. Bascules `aria-pressed` ; « À décider »
 * remplace la liste par la file de décision (ADR-0059), les autres ramènent à la liste.
 */
function QuickFilters({ form, counts, onQuick }: QuickProps) {
  const pressed = pressedQuick(form);
  const count = (key: QuickFilter): number | null =>
    key === 'a-decider' ? counts.decide : key === 'non-lus' ? counts.unread : key === 'pannes' ? counts.pannes : null;
  return (
    <div className="runsq" role="group" aria-label="Filtres rapides" data-tour="runs-filtres">
      {QUICK_FILTERS.map(({ key, label }) => {
        const n = count(key);
        return (
          <button
            key={key}
            type="button"
            className="btn btn--sm btn--toggle runsq__btn"
            data-q={key}
            aria-pressed={pressed.has(key)}
            onClick={() => onQuick(key)}
          >
            {key === 'non-lus' ? <span className="lamp" aria-hidden="true" /> : null}
            {key === 'a-decider' ? <StatusGlyph status="A_VALIDER" className="runsq__glyph" /> : null}
            {key === 'pannes' ? <StatusGlyph status="PANNE" className="runsq__glyph" /> : null}
            {label}
            {n !== null ? <b className="runsq__n num">{n}</b> : null}
          </button>
        );
      })}
    </div>
  );
}

function FiltersIcon() {
  return (
    <svg className="icon" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <path d="M3 6h8M15 6h2M3 14h2M9 14h8" />
      <circle cx="13" cy="6" r="2" />
      <circle cx="7" cy="14" r="2" />
    </svg>
  );
}

/**
 * Barre d'outils de l'écran Runs (ADR-0034 §4, D119, épurée par #131) : la recherche sur toute la largeur, puis une ligne
 * avec les filtres rapides (Tous, Non lus, À décider, Pannes), la période, le sujet et « Plus de filtres », replié (Auto,
 * maintenance, fournisseur, action, tuiles de groupe et détail par statut). Tout passe par `onChange` et `onQuick`. Sous
 * 820 px (D204) : la recherche, un bouton « Filtres (n) » qui ouvre un panneau (Période, Sujet et le contenu de « Plus de
 * filtres »), les filtres rapides, puis les puces des filtres actifs.
 */
export function HistoryToolbar(props: Props) {
  const compact = useCompactBar();
  return compact ? <CompactToolbar {...props} /> : <DesktopToolbar {...props} />;
}

function DesktopToolbar({
  form,
  actions,
  providers,
  subjects,
  groupCounts,
  statusCounts,
  period,
  pressed,
  active,
  quickCounts,
  onQuick,
  onChange,
  onPeriod,
  onReset,
}: Props) {
  const searchId = useId();
  const moreId = useId();
  const moreCount = moreFiltersCount(form);
  // Ouvert d'emblée quand un filtre rangé dans le panneau filtre déjà (URL, palette) : un filtre actif ne reste pas caché.
  const [more, setMore] = useState(moreCount > 0);
  useEffect(() => {
    if (moreCount > 0) setMore(true);
  }, [moreCount]);

  return (
    <div className="hbar hbar--b">
      <SearchField id={searchId} form={form} className="history-search hbar__search" placeholder="Rechercher une action, un ticket, une cause, un mot du CR" onChange={onChange} />

      <div className="hbar__line">
        <QuickFilters form={form} counts={quickCounts} onQuick={onQuick} />

        <span className="hbar__gap" aria-hidden="true" />

        <PeriodControls form={form} period={period} pressed={pressed} onChange={onChange} onPeriod={onPeriod} />

        <SubjectFilter value={form.subject} subjects={subjects} onChange={(subject) => onChange({ subject })} />

        <MoreFiltersButton open={more} count={moreCount} controls={moreId} onToggle={() => setMore(!more)} />

        {active ? (
          <button type="button" className="btn btn--sm btn--ghost history-reset" onClick={onReset}>
            <CloseIcon />
            Réinitialiser les filtres
          </button>
        ) : null}
      </div>

      {more ? (
        <MoreFiltersPanel
          id={moreId}
          form={form}
          actions={actions}
          providers={providers}
          groupCounts={groupCounts}
          statusCounts={statusCounts}
          onChange={onChange}
        />
      ) : null}
    </div>
  );
}

/**
 * Forme compacte (D204, variante A de la maquette), sur le modèle de l'écran Sujets : disclosure `aria-expanded` /
 * `aria-controls`, panneau sans voile qui pousse les tuiles, puces retirables, Échap referme et rend le focus au bouton.
 * Le compte du bouton et les puces viennent de `historyToolbar.ts` : ils disent la même chose que l'URL.
 */
function CompactToolbar({
  form,
  actions,
  providers,
  subjects,
  groupCounts,
  statusCounts,
  period,
  pressed,
  active,
  resultCount,
  quickCounts,
  onQuick,
  onChange,
  onPeriod,
  onReset,
}: Props) {
  const searchId = useId();
  const panelId = useId();
  const [open, setOpen] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);

  const filterCount = activeFilterCount(form);
  const chips = activeFilterChips(form, { subjects, actions });

  const removeChip = (key: (typeof chips)[number]['key']): void => {
    if (key === 'period') onPeriod('all');
    else onChange(clearFilterPatch(key));
    // La puce disparaît avec son bouton : le focus revient au bouton « Filtres » plutôt qu'à la page.
    toggleRef.current?.focus();
  };

  const close = (): void => {
    setOpen(false);
    toggleRef.current?.focus();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    // Un menu du panneau (Sujet) a déjà pris cet Échap pour lui : il referme sa liste, pas le panneau.
    if (event.key !== 'Escape' || event.defaultPrevented || !open) return;
    event.preventDefault();
    if (panelRef.current?.contains(document.activeElement)) toggleRef.current?.focus();
    setOpen(false);
  };

  return (
    <div className="hbar hbar--b" onKeyDown={onKeyDown}>
      <div className="history-tools-compact">
        <SearchField id={searchId} form={form} className="history-search" placeholder="Rechercher dans les runs et les CR" onChange={onChange} />
        <button
          ref={toggleRef}
          type="button"
          className="btn history-filters-toggle"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((value) => !value)}
        >
          <FiltersIcon />
          Filtres
          {filterCount > 0 ? (
            <span className="hbar__badge num">
              {filterCount}
              <span className="visually-hidden"> {filterCount > 1 ? 'filtres actifs' : 'filtre actif'}</span>
            </span>
          ) : null}
        </button>
      </div>

      <div ref={panelRef} className="panel history-filters-panel" data-tick="accent" id={panelId} role="group" aria-label="Filtres des runs" hidden={!open}>
        <div className="history-filters-panel__grid">
          <PeriodControls form={form} period={period} pressed={pressed} onChange={onChange} onPeriod={onPeriod} />
          <SubjectFilter value={form.subject} subjects={subjects} onChange={(subject) => onChange({ subject })} />
          <MoreFiltersPanel
            id={`${panelId}-more`}
            form={form}
            actions={actions}
            providers={providers}
            groupCounts={groupCounts}
            statusCounts={statusCounts}
            onChange={onChange}
          />
        </div>
        <div className="history-filters-panel__foot">
          <span className="history-filters-panel__live num" aria-live="polite">
            {plural(resultCount, 'run', 'runs')}
          </span>
          <button type="button" className="btn btn--sm btn--ghost" disabled={!active} onClick={onReset}>
            Réinitialiser
          </button>
          <button type="button" className="btn btn--sm" onClick={close}>
            Fermer
          </button>
        </div>
      </div>

      <QuickFilters form={form} counts={quickCounts} onQuick={onQuick} />

      {chips.length > 0 ? (
        <ul className="history-chips" aria-label="Filtres actifs">
          {chips.map((chip) => (
            <li key={chip.key}>
              <button type="button" className="history-chip" aria-label={`Retirer le filtre ${chip.text}`} onClick={() => removeChip(chip.key)}>
                {chip.text}
                <CloseIcon />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
