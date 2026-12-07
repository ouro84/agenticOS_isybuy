// Barre de filtres de l'écran Lancer (ADR-0034, D85 ; épurée par #131) : champ « Filtrer les actions » (touche /), puis
// « Plus de filtres », replié, qui porte les puces de fournisseur et la bascule « Planifiées ». L'état vit dans l'écran
// (et dans l'URL) ; ce composant n'affiche et ne notifie que.
import { useId, useState } from 'react';
import type { KeyboardEvent, RefObject } from 'react';
import type { ActionFilters } from '../actionsModel.ts';
import { providerLabel } from '../provider.ts';
import { CalendarIcon } from './ActionsIcons.tsx';
import { CloseIcon, SearchIcon } from './Icons.tsx';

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
  // « Plus de filtres » s'ouvre de lui-même quand l'adresse pose déjà un de ses filtres : un filtre actif ne se cache pas.
  const [more, setMore] = useState(filters.provider !== '' || filters.planned);
  const moreActive = (filters.provider !== '' ? 1 : 0) + (filters.planned ? 1 : 0);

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
          placeholder="Filtrer les actions : nom, description"
          autoComplete="off"
          spellCheck={false}
          maxLength={200}
          aria-keyshortcuts="/"
          aria-describedby={active ? countId : undefined}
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
      <details className="afbar__more" open={more} onToggle={(event) => setMore(event.currentTarget.open)}>
        <summary className="afbar__more-sum">
          <svg className="icon afbar__chev" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
            <path d="m7.5 5 5 5-5 5" />
          </svg>
          Plus de filtres
          {moreActive > 0 ? <span className="afbar__more-count"> · {moreActive} posé{moreActive > 1 ? 's' : ''}</span> : null}
        </summary>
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
        </div>
      </details>
      {/* Le compte ne paraît que sous filtre : le titre de l'écran dit déjà combien d'actions il y a. */}
      <p className="afbar__count" id={countId} aria-live="polite" hidden={!active}>
        {active ? (
          <>
            <b className="num">{shown}</b> sur {total} {total > 1 ? 'actions' : 'action'}
            {' · '}
            <button type="button" className="afbar__reset" onClick={onReset}>
              Réinitialiser
            </button>
          </>
        ) : null}
      </p>
    </div>
  );
}
