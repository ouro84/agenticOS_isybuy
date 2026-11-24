import { providerLabel } from '../provider.ts';
import { useId } from 'react';
import type { ActionRef, RunStatus } from '../api.ts';
import { FILTER_STATUSES } from '../filters.ts';
import type { FilterState, Period } from '../filters.ts';
import { statusLabel } from '../format.ts';
import { CloseIcon, SearchIcon } from './Icons.tsx';
import { StatusGlyph } from './StatusGlyph.tsx';

interface Props {
  form: FilterState;
  actions: ActionRef[];
  /** Fournisseurs présents dans l'historique, triés. */
  providers: string[];
  /** Runs par statut selon les autres filtres (les tuiles se comptent sans leur propre filtre). */
  counts: ReadonlyMap<RunStatus, number>;
  /** Statuts présents dans l'historique : une tuile par statut rencontré, plus ceux choisis dans l'URL. */
  present: ReadonlySet<RunStatus>;
  period: Period;
  active: boolean;
  onChange: (patch: Partial<FilterState>) => void;
  onPeriod: (period: Period) => void;
  onReset: () => void;
}

const PERIODS: { value: Period; label: string }[] = [
  { value: '24h', label: '24 h' },
  { value: '7d', label: '7 jours' },
  { value: '30d', label: '30 jours' },
  { value: 'all', label: 'Tout' },
  { value: 'custom', label: 'Dates' },
];

/**
 * Outils de l'Historique (DESIGN.md, « Tuiles de statut et filtres ») : recherche sur toute la largeur, tuiles de
 * statut qui filtrent et se comptent selon les autres filtres, filtres segmentés Fournisseur et Période, bascule « Non
 * lus seulement », action, dates. Tout passe par `onChange`.
 */
export function HistoryToolbar({ form, actions, providers, counts, present, period, active, onChange, onPeriod, onReset }: Props) {
  const searchId = useId();
  const actionId = useId();
  const fromId = useId();
  const toId = useId();

  // Une action ou un fournisseur de l'URL absent de l'historique reste affiché : le filtre ne ment pas.
  const known = actions.some((action) => action.id === form.action);
  const options = [...actions].sort((a, b) => a.label.localeCompare(b.label, 'fr'));
  const providerList = form.provider && !providers.includes(form.provider) ? [...providers, form.provider] : providers;
  const tiles = FILTER_STATUSES.filter((status) => present.has(status) || form.status.includes(status));

  const toggleStatus = (status: RunStatus): void => {
    const next = form.status.includes(status) ? form.status.filter((s) => s !== status) : [...form.status, status];
    onChange({ status: FILTER_STATUSES.filter((s) => next.includes(s)) });
  };

  return (
    <div className="history-tools">
      <div className="history-search">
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
          placeholder="Rechercher une action, une cause, un mot du compte rendu"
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

      {tiles.length > 0 ? (
        <div className="history-tiles" role="group" aria-label="Filtrer par statut">
          {tiles.map((status) => {
            const count = counts.get(status) ?? 0;
            return (
              <button
                key={status}
                type="button"
                className="history-tile"
                data-status={status}
                data-tick={status}
                data-empty={count === 0 ? 'true' : undefined}
                aria-pressed={form.status.includes(status)}
                onClick={() => toggleStatus(status)}
              >
                <StatusGlyph status={status} className="history-tile__glyph" />
                <b className="history-tile__count num">{count}</b>
                <span className="history-tile__label">{statusLabel(status)}</span>
              </button>
            );
          })}
        </div>
      ) : null}

      <div className="history-filters">
        {providerList.length > 0 ? (
          <div className="seg history-seg" role="group" aria-labelledby={`${actionId}-provider`}>
            <span className="seg__label" id={`${actionId}-provider`}>
              Fournisseur
            </span>
            <button type="button" className="seg__item" aria-pressed={form.provider === ''} onClick={() => onChange({ provider: '' })}>
              Tous
            </button>
            {providerList.map((provider) => (
              <button
                key={provider}
                type="button"
                className="seg__item"
                aria-pressed={form.provider === provider}
                onClick={() => onChange({ provider })}
              >
                {providerLabel(provider)}
              </button>
            ))}
          </div>
        ) : null}

        <div className="seg history-seg" role="group" aria-labelledby={`${actionId}-period`}>
          <span className="seg__label" id={`${actionId}-period`}>
            Période
          </span>
          {PERIODS.map(({ value, label }) => (
            <button key={value} type="button" className="seg__item" aria-pressed={period === value} onClick={() => onPeriod(value)}>
              {label}
            </button>
          ))}
        </div>

        <button
          type="button"
          className="btn btn--sm btn--toggle history-unread"
          aria-pressed={form.unread}
          onClick={() => onChange({ unread: !form.unread })}
        >
          <span className="lamp" aria-hidden="true" />
          Non lus seulement
        </button>

        <div className="seg history-seg history-action">
          <label className="seg__label" htmlFor={actionId}>
            Action
          </label>
          <select id={actionId} className="history-action__select" value={form.action} onChange={(event) => onChange({ action: event.target.value })}>
            <option value="">Toutes les actions</option>
            {!known && form.action ? <option value={form.action}>{form.action}</option> : null}
            {options.map((action) => (
              <option key={action.id} value={action.id}>
                {action.label}
              </option>
            ))}
          </select>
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

        {active ? (
          <button type="button" className="btn btn--sm btn--ghost history-reset" onClick={onReset}>
            <CloseIcon />
            Réinitialiser les filtres
          </button>
        ) : null}
      </div>
    </div>
  );
}
