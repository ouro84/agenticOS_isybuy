import { useEffect, useId, useState } from 'react';
import type { ActionRef, RunsSubjectRef, RunStatus } from '../api.ts';
import type { FilterState, Period, StatusGroup } from '../filters.ts';
import { HistoryTiles } from './HistoryTiles.tsx';
import { MoreFiltersButton, MoreFiltersPanel, moreFiltersCount } from './HistoryMoreFilters.tsx';
import { CloseIcon, SearchIcon } from './Icons.tsx';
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

/**
 * Barre B de l'Historique (ADR-0034 §4, D119 ; DESIGN.md, « Tuiles de statut et filtres ») : une ligne d'outils
 * (recherche, période, sujet, non lus, « Plus de filtres »), le panneau Fournisseur et Action quand il est ouvert, puis
 * les cinq tuiles de groupe. Tout passe par `onChange`.
 */
export function HistoryToolbar({
  form,
  actions,
  providers,
  subjects,
  groupCounts,
  statusCounts,
  period,
  pressed,
  active,
  onChange,
  onPeriod,
  onReset,
}: Props) {
  const searchId = useId();
  const periodId = useId();
  const moreId = useId();
  const fromId = useId();
  const toId = useId();
  const moreCount = moreFiltersCount(form);
  // Ouvert d'emblée quand un fournisseur ou une action filtre déjà (URL, palette) : un filtre actif ne reste pas caché.
  const [more, setMore] = useState(moreCount > 0);
  useEffect(() => {
    if (moreCount > 0) setMore(true);
  }, [moreCount]);

  return (
    <div className="hbar hbar--b">
      <div className="hbar__line">
        <div className="history-search hbar__search">
          <label className="visually-hidden" htmlFor={searchId}>
            Rechercher dans les runs et leurs comptes rendus
          </label>
          <SearchIcon className="icon history-search__icon" />
          <input
            id={searchId}
            className="input history-search__input"
            type="search"
            value={form.q}
            maxLength={200}
            placeholder="Rechercher une action, un ticket, une cause, un mot du CR"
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

        <SubjectFilter value={form.subject} subjects={subjects} onChange={(subject) => onChange({ subject })} />

        <button
          type="button"
          className="btn btn--sm btn--toggle history-unread"
          aria-pressed={form.unread}
          onClick={() => onChange({ unread: !form.unread })}
        >
          <span className="lamp" aria-hidden="true" />
          Non lus
        </button>

        <MoreFiltersButton open={more} count={moreCount} controls={moreId} onToggle={() => setMore(!more)} />

        {active ? (
          <button type="button" className="btn btn--sm btn--ghost history-reset" onClick={onReset}>
            <CloseIcon />
            Réinitialiser les filtres
          </button>
        ) : null}
      </div>

      {more ? <MoreFiltersPanel id={moreId} form={form} actions={actions} providers={providers} onChange={onChange} /> : null}

      <HistoryTiles groups={form.groups} status={form.status} groupCounts={groupCounts} statusCounts={statusCounts} onChange={onChange} />
    </div>
  );
}
