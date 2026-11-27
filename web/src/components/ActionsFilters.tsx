// Barre de filtres de l'écran Actions (ADR-0034, D85) : champ « Filtrer les actions » (touche /), puces fournisseur,
// bascule « Planifiées ». L'état vit dans l'écran (et dans l'URL) ; ce composant n'affiche et ne notifie que.
import { useId } from 'react';
import type { KeyboardEvent, RefObject } from 'react';
import type { ActionFilters } from '../actionsModel.ts';
import { providerLabel } from '../provider.ts';
import { CalendarIcon } from './ActionsIcons.tsx';
import { qualityPath } from '../routes.ts';
import { CloseIcon, SearchIcon } from './Icons.tsx';
import { Link } from './Link.tsx';
import { QualityIcon } from './QualityIcons.tsx';

interface Props {
  filters: ActionFilters;
  /** Fournisseurs des actions lançables, dans l'ordre du registre. */
  providers: readonly string[];
  /** Actions lançables qui passent le filtre / toutes les actions lançables. */
  shown: number;
  total: number;
  inputRef: RefObject<HTMLInputElement | null>;
  onChange: (patch: Partial<ActionFilters>) => void;
  onReset: () => void;
}

export function ActionsFilters({ filters, providers, shown, total, inputRef, onChange, onReset }: Props) {
  const inputId = useId();
  const countId = useId();
  const options = [{ value: '', label: 'Tous' }, ...providers.map((provider) => ({ value: provider, label: providerLabel(provider) }))];
  const active = filters.q.trim() !== '' || filters.provider !== '' || filters.planned;

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Escape' && filters.q !== '') {
      event.preventDefault();
      onChange({ q: '' });
    }
  };

  return (
    <div className="afbar" role="search" aria-label="Filtrer les actions">
      <div className="afbar__search">
        <label className="visually-hidden" htmlFor={inputId}>
          Filtrer les actions
        </label>
        <SearchIcon className="icon afbar__icon" />
        <input
          id={inputId}
          ref={inputRef}
          className="input afbar__input"
          type="search"
          value={filters.q}
          onChange={(event) => onChange({ q: event.target.value })}
          onKeyDown={onKeyDown}
          placeholder="Filtrer les actions : nom, description, fournisseur"
          autoComplete="off"
          spellCheck={false}
          maxLength={200}
          aria-keyshortcuts="/"
          aria-describedby={countId}
        />
        {filters.q !== '' ? (
          <button
            type="button"
            className="afbar__clear"
            aria-label="Effacer la recherche"
            onClick={() => {
              onChange({ q: '' });
              inputRef.current?.focus();
            }}
          >
            <CloseIcon />
          </button>
        ) : (
          <kbd className="kbd afbar__kbd" aria-hidden="true">
            /
          </kbd>
        )}
      </div>
      <div className="afbar__chips">
        <div className="seg afbar__seg" role="group" aria-label="Fournisseur">
          {options.map((option) => (
            <button
              key={option.value}
              type="button"
              className="seg__item"
              aria-pressed={filters.provider === option.value}
              onClick={() => onChange({ provider: option.value })}
            >
              {option.label}
            </button>
          ))}
        </div>
        <button type="button" className="btn btn--sm btn--toggle afbar__toggle" aria-pressed={filters.planned} onClick={() => onChange({ planned: !filters.planned })}>
          <CalendarIcon />
          Planifiées
        </button>
        {/* Outil, pas filtre : il ouvre l'écran Qualité (D211), au bout de la barre et à l'écart des filtres par un filet. */}
        <Link to={qualityPath()} className="btn btn--sm afbar__tool" title="Qualité des décisions par action">
          <QualityIcon />
          Qualité
        </Link>
      </div>
      <p className="afbar__count" id={countId} aria-live="polite">
        {active ? (
          <>
            <b className="num">{shown}</b> sur {total} {total > 1 ? 'actions' : 'action'}
            {' · '}
            <button type="button" className="afbar__reset" onClick={onReset}>
              Réinitialiser
            </button>
          </>
        ) : (
          <>
            <b className="num">{total}</b> {total > 1 ? 'actions' : 'action'}
          </>
        )}
      </p>
    </div>
  );
}
