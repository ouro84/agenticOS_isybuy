import { useId, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import type { SubjectItem } from '../api.ts';
import { plural } from '../format.ts';
import {
  EMPTY_SUBJECT_FILTERS,
  activeFilterCount,
  applySubjectFilters,
  clearFilter,
  journeyOptions,
  serializeSubjectFilters,
  stepOptions,
} from '../subjectFilters.ts';
import type { SubjectFilters } from '../subjectFilters.ts';
import { CloseIcon, SearchIcon } from './Icons.tsx';
import '../history.css';
import '../subject-filters.css';

type FilterKey = 'statut' | 'parcours' | 'etape' | 'reprendre';

/** Query string écrite dans l'URL : la recherche rognée comme `parseSubjectFilters` la relira (pas d'espace de fin en URL). */
export const filtersSearch = (filters: SubjectFilters): string => serializeSubjectFilters({ ...filters, q: filters.q.trim().slice(0, 100) });

/** Vrai quand au moins un filtre ou une recherche réduit la liste. */
export const filtersActive = (filters: SubjectFilters): boolean => filtersSearch(filters) !== '';

function FunnelIcon() {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M4 5h16l-6 7.5V19l-4 1.5v-8z" />
    </svg>
  );
}

interface BarProps {
  /** Tous les sujets lus (non filtrés) : les options et leurs comptes en sont tirés. */
  items: readonly SubjectItem[];
  filters: SubjectFilters;
  /** Nombre de sujets qui tiennent les filtres. */
  shown: number;
  onChange: (next: SubjectFilters) => void;
}

/**
 * Outils de la liste des sujets (variante B, D114) : champ de recherche, bouton « Filtres » (compteur) qui déplie un
 * panneau sans voile, puces des filtres actifs, ligne de compte. Disclosure : `aria-expanded` et `aria-controls`,
 * Échap referme le panneau (sinon efface la recherche). Les comptes d'une option se font avec les autres filtres.
 */
export function SubjectFilterBar({ items, filters, shown, onChange }: BarProps) {
  const [open, setOpen] = useState(false);
  const searchId = useId();
  const panelId = useId();
  const statutId = useId();
  const parcoursId = useId();
  const etapeId = useId();
  const reprendreId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  const countWith = (patch: Partial<SubjectFilters>): number => applySubjectFilters(items, { ...filters, ...patch }).length;
  const filterCount = activeFilterCount(filters);
  const active = filtersActive(filters);
  const reset = (): void => onChange(EMPTY_SUBJECT_FILTERS);

  // Un parcours ou une étape de l'URL absents des sujets restent proposés : le filtre ne ment pas.
  const journeys = journeyOptions(items);
  if (filters.parcours !== null && !journeys.some((journey) => journey.id === filters.parcours)) journeys.push({ id: filters.parcours, label: filters.parcours });
  const steps = filters.parcours !== null ? stepOptions(items, filters.parcours) : [];
  if (filters.etape !== null && !steps.some((step) => step.id === filters.etape)) {
    const known = items.find((item) => item.currentStep?.stepId === filters.etape)?.currentStep?.label;
    steps.push({ id: filters.etape, label: known ?? filters.etape });
  }
  const journeyLabel = journeys.find((journey) => journey.id === filters.parcours)?.label ?? filters.parcours;
  const stepLabel =
    steps.find((step) => step.id === filters.etape)?.label ?? items.find((item) => item.currentStep?.stepId === filters.etape)?.currentStep?.label ?? filters.etape;

  const chips: { key: FilterKey; text: string }[] = [];
  if (filters.statut !== null) chips.push({ key: 'statut', text: filters.statut === 'actif' ? 'Actifs' : 'Clos' });
  if (filters.parcours !== null) chips.push({ key: 'parcours', text: `Parcours : ${journeyLabel}` });
  if (filters.etape !== null) chips.push({ key: 'etape', text: `Étape : ${stepLabel}` });
  if (filters.reprendre) chips.push({ key: 'reprendre', text: 'À reprendre' });

  const removeChip = (key: FilterKey): void => {
    onChange(clearFilter(filters, key));
    // La puce disparaît avec son bouton : le focus revient au bouton « Filtres » plutôt qu'à la page.
    buttonRef.current?.focus();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key !== 'Escape') return;
    if (open) {
      event.preventDefault();
      if (panelRef.current?.contains(document.activeElement)) buttonRef.current?.focus();
      setOpen(false);
    } else if (event.target instanceof HTMLInputElement && filters.q !== '') {
      event.preventDefault();
      onChange({ ...filters, q: '' });
    }
  };

  return (
    <div onKeyDown={onKeyDown}>
      <div className="subj-tools">
        <div className="history-search">
          <label className="visually-hidden" htmlFor={searchId}>
            Rechercher un sujet
          </label>
          <SearchIcon className="icon history-search__icon" />
          <input
            id={searchId}
            className="input history-search__input"
            type="search"
            value={filters.q}
            maxLength={100}
            placeholder="Titre, identifiant ou clé Jira"
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => onChange({ ...filters, q: event.target.value })}
          />
          {filters.q !== '' ? (
            <button type="button" className="history-search__clear" aria-label="Effacer la recherche" onClick={() => onChange({ ...filters, q: '' })}>
              <CloseIcon />
            </button>
          ) : null}
        </div>
        <button
          ref={buttonRef}
          type="button"
          className="btn subj-filterbtn"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((value) => !value)}
        >
          <FunnelIcon />
          Filtres
          {filterCount > 0 ? (
            <span className="subj-filterbtn__n num">
              {filterCount}
              <span className="visually-hidden"> {filterCount > 1 ? 'actifs' : 'actif'}</span>
            </span>
          ) : null}
        </button>
      </div>

      <div ref={panelRef} className="subj-fpanel" id={panelId} role="group" aria-label="Filtres des sujets" hidden={!open}>
        <div className="subj-fpanel__grid">
          <div className="subj-fpanel__row">
            <span className="subj-fpanel__k" id={statutId}>
              Statut
            </span>
            <div className="seg" role="group" aria-labelledby={statutId}>
              <button type="button" className="seg__item" aria-pressed={filters.statut === 'actif'} onClick={() => onChange({ ...filters, statut: 'actif' })}>
                Actifs <span className="seg__n num">{countWith({ statut: 'actif' })}</span>
              </button>
              <button type="button" className="seg__item" aria-pressed={filters.statut === 'clos'} onClick={() => onChange({ ...filters, statut: 'clos' })}>
                Clos <span className="seg__n num">{countWith({ statut: 'clos' })}</span>
              </button>
              <button type="button" className="seg__item" aria-pressed={filters.statut === null} onClick={() => onChange(clearFilter(filters, 'statut'))}>
                Tous
              </button>
            </div>
          </div>

          <div className="subj-fpanel__row">
            <span className="subj-fpanel__k" id={parcoursId}>
              Parcours
            </span>
            <div className="seg" role="group" aria-labelledby={parcoursId}>
              <button type="button" className="seg__item" aria-pressed={filters.parcours === null} onClick={() => onChange(clearFilter(filters, 'parcours'))}>
                Tous
              </button>
              {journeys.map((journey) => (
                <button
                  key={journey.id}
                  type="button"
                  className="seg__item"
                  aria-pressed={filters.parcours === journey.id}
                  onClick={() => onChange({ ...filters, parcours: journey.id, etape: filters.parcours === journey.id ? filters.etape : null })}
                >
                  {journey.label} <span className="seg__n num">{countWith({ parcours: journey.id, etape: null })}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="subj-fpanel__row">
            <span className="subj-fpanel__k">Étape courante</span>
            {filters.parcours !== null || filters.etape !== null ? (
              <div className="seg subj-stepsel">
                <label className="visually-hidden" htmlFor={etapeId}>
                  Étape courante
                </label>
                <select
                  id={etapeId}
                  className="history-action__select"
                  value={filters.etape ?? ''}
                  onChange={(event) => onChange({ ...filters, etape: event.target.value === '' ? null : event.target.value })}
                >
                  <option value="">Toutes les étapes</option>
                  {steps.map((step) => (
                    <option key={step.id} value={step.id}>
                      {step.label}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <span className="subj-fpanel__hint">Choisir un parcours pour filtrer sur l’étape où en sont ses sujets.</span>
            )}
          </div>

          <div className="subj-fpanel__row">
            <span className="subj-fpanel__k" id={reprendreId}>
              À reprendre
            </span>
            <button
              type="button"
              className="btn btn--sm btn--toggle subj-todo-toggle"
              aria-pressed={filters.reprendre}
              aria-describedby={`${reprendreId}-hint`}
              onClick={() => onChange({ ...filters, reprendre: !filters.reprendre })}
            >
              <span className="lamp" aria-hidden="true" />
              À reprendre <span className="seg__n num">{countWith({ reprendre: true })}</span>
            </button>
            <span className="subj-fpanel__hint" id={`${reprendreId}-hint`}>
              question ou proposition à valider, dernier run en échec, en panne ou hors délai sans rejeu
            </span>
          </div>
        </div>

        <div className="subj-fpanel__foot">
          <span className="subj-fpanel__live num">
            {plural(shown, 'sujet', 'sujets')} sur {items.length}
          </span>
          {active ? (
            <button type="button" className="btn btn--sm btn--ghost" onClick={reset}>
              <CloseIcon />
              Effacer les filtres
            </button>
          ) : null}
          <button type="button" className="btn btn--sm btn--primary" onClick={() => setOpen(false)}>
            Fermer
          </button>
        </div>
      </div>

      {active ? (
        <div className="subj-chiprow">
          {chips.length > 0 ? (
            <ul className="subj-chipfilters" aria-label="Filtres actifs">
              {chips.map((chip) => (
                <li key={chip.key}>
                  <button type="button" className="subj-chipfilter" aria-label={`Retirer le filtre ${chip.text}`} onClick={() => removeChip(chip.key)}>
                    {chip.text}
                    <CloseIcon />
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          <button type="button" className="btn btn--sm btn--ghost history-reset" onClick={reset}>
            <CloseIcon />
            Effacer les filtres
          </button>
        </div>
      ) : null}

      <div className="history-count subj-count" role="status">
        <p className="history-count__total">
          <b className="num">{shown}</b> {shown > 1 ? 'sujets affichés' : 'sujet affiché'}
          {active ? <span className="history-count__of"> sur {items.length}</span> : null}
        </p>
      </div>
    </div>
  );
}

/** Aucun sujet ne tient les filtres : la recherche est citée, un bouton efface tout. */
export function SubjectNoResult({ query, onReset }: { query: string; onReset: () => void }) {
  const wanted = query.trim();
  return (
    <div className="history-noresult subj-noresult">
      <p className="history-noresult__title">{wanted === '' ? 'Aucun sujet ne correspond à ces filtres.' : `Aucun sujet ne correspond à « ${wanted} » avec ces filtres.`}</p>
      <p className="history-noresult__text">Retirer un filtre ou élargir la recherche peut aider.</p>
      <button type="button" className="btn btn--sm" onClick={onReset}>
        <CloseIcon />
        Effacer les filtres
      </button>
    </div>
  );
}
