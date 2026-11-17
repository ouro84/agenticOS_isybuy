import { useId } from 'react';
import type { ActionRef, RunStatus } from '../api.ts';
import { FILTER_STATUSES } from '../filters.ts';
import type { FilterState, Period } from '../filters.ts';
import { statusLabel } from '../format.ts';
import { StatusGlyph } from './StatusGlyph.tsx';

interface Props {
  form: FilterState;
  actions: ActionRef[];
  period: Period;
  active: boolean;
  onChange: (patch: Partial<FilterState>) => void;
  onPeriod: (period: Period) => void;
  onReset: () => void;
}

const PERIODS: { value: Period; label: string }[] = [
  { value: 'all', label: 'Tout' },
  { value: '7d', label: '7 jours' },
  { value: '30d', label: '30 jours' },
  { value: 'custom', label: 'Dates' },
];

function SearchIcon() {
  return (
    <svg className="icon search__icon" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <circle cx="8.5" cy="8.5" r="5.5" />
      <path d="M12.8 12.8 17 17" />
    </svg>
  );
}

function ClearIcon() {
  return (
    <svg className="icon" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <path d="M5 5 15 15M15 5 5 15" />
    </svg>
  );
}

/** Recherche, filtre action, statut multiple (puces) et période. Tout passe par `onChange`. */
export function HistoryToolbar({ form, actions, period, active, onChange, onPeriod, onReset }: Props) {
  const searchId = useId();
  const actionId = useId();
  const fromId = useId();
  const toId = useId();

  // Une action de l'URL absente de la liste reste sélectionnable : le champ ne ment pas.
  const known = actions.some((action) => action.id === form.action);
  const options = [...actions].sort((a, b) => a.label.localeCompare(b.label, 'fr'));

  const toggleStatus = (status: RunStatus): void => {
    const next = form.status.includes(status) ? form.status.filter((s) => s !== status) : [...form.status, status];
    onChange({ status: FILTER_STATUSES.filter((s) => next.includes(s)) });
  };

  return (
    <div className="toolbar">
      <div className="search">
        <label className="visually-hidden" htmlFor={searchId}>
          Rechercher dans les comptes rendus
        </label>
        <SearchIcon />
        <input
          id={searchId}
          className="search__input"
          type="search"
          value={form.q}
          maxLength={200}
          placeholder="Rechercher un titre, une cause, un mot du compte rendu"
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => onChange({ q: event.target.value })}
        />
        {form.q ? (
          <button type="button" className="search__clear" aria-label="Effacer la recherche" onClick={() => onChange({ q: '' })}>
            <ClearIcon />
          </button>
        ) : null}
      </div>

      <div className="toolbar__row">
        <div className="control">
          <label className="control__label" htmlFor={actionId}>
            Action
          </label>
          <select id={actionId} className="field" value={form.action} onChange={(event) => onChange({ action: event.target.value })}>
            <option value="">Toutes les actions</option>
            {!known && form.action ? <option value={form.action}>{form.action}</option> : null}
            {options.map((action) => (
              <option key={action.id} value={action.id}>
                {action.label}
              </option>
            ))}
          </select>
        </div>

        <div className="control">
          <span className="control__label" id={`${actionId}-period`}>
            Période
          </span>
          <div className="seg" role="group" aria-labelledby={`${actionId}-period`}>
            {PERIODS.map(({ value, label }) => (
              <button
                key={value}
                type="button"
                className="seg__btn"
                aria-pressed={period === value}
                onClick={() => onPeriod(value)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {period === 'custom' ? (
          <div className="control control--dates">
            <label className="control__label" htmlFor={fromId}>
              Du
            </label>
            <input
              id={fromId}
              className="field num"
              type="date"
              value={form.from}
              max={form.to || undefined}
              onChange={(event) => onChange({ from: event.target.value })}
            />
            <label className="control__label" htmlFor={toId}>
              au
            </label>
            <input
              id={toId}
              className="field num"
              type="date"
              value={form.to}
              min={form.from || undefined}
              onChange={(event) => onChange({ to: event.target.value })}
            />
          </div>
        ) : null}

        {active ? (
          <button type="button" className="btn btn--quiet toolbar__reset" onClick={onReset}>
            Effacer les filtres
          </button>
        ) : null}
      </div>

      <div className="control">
        <span className="control__label" id={`${actionId}-status`}>
          Statut
        </span>
        <div className="chips" role="group" aria-labelledby={`${actionId}-status`}>
          {FILTER_STATUSES.map((status) => (
            <button
              key={status}
              type="button"
              className="badge badge--toggle"
              data-status={status}
              aria-pressed={form.status.includes(status)}
              onClick={() => toggleStatus(status)}
            >
              <StatusGlyph status={status} still />
              {statusLabel(status)}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
