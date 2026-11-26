import { useId } from 'react';
import type { ActionRef } from '../api.ts';
import type { FilterState } from '../filters.ts';
import { providerLabel } from '../provider.ts';

/** Nombre de filtres actifs rangés sous « Plus de filtres » : `provider` et `action` seulement (D119), pas `unread`. */
export const moreFiltersCount = (form: Pick<FilterState, 'provider' | 'action'>): number =>
  (form.provider !== '' ? 1 : 0) + (form.action !== '' ? 1 : 0);

interface ButtonProps {
  open: boolean;
  count: number;
  /** Id du panneau (`MoreFiltersPanel`). */
  controls: string;
  onToggle: () => void;
}

/** Bouton de la ligne d'outils : « Plus de filtres », avec le badge du nombre de filtres actifs rangés dans le panneau. */
export function MoreFiltersButton({ open, count, controls, onToggle }: ButtonProps) {
  return (
    <button type="button" className="btn btn--sm hbar__more" aria-expanded={open} aria-controls={open ? controls : undefined} onClick={onToggle}>
      <svg className="icon" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
        <path d="M3 6h8M15 6h2M3 14h2M9 14h8" />
        <circle cx="13" cy="6" r="2" />
        <circle cx="7" cy="14" r="2" />
      </svg>
      Plus de filtres
      {count > 0 ? (
        <span className="hbar__badge num">
          {count}
          <span className="visually-hidden"> {count > 1 ? 'filtres actifs' : 'filtre actif'}</span>
        </span>
      ) : null}
    </button>
  );
}

interface PanelProps {
  id: string;
  form: Pick<FilterState, 'provider' | 'action'>;
  actions: ActionRef[];
  /** Fournisseurs présents dans l'historique, triés. */
  providers: string[];
  onChange: (patch: Partial<FilterState>) => void;
}

/** Panneau de « Plus de filtres » : Fournisseur et Action (clés d'URL `provider` et `action`, inchangées). */
export function MoreFiltersPanel({ id, form, actions, providers, onChange }: PanelProps) {
  const providerId = useId();
  const actionId = useId();
  // Une action ou un fournisseur de l'URL absent de l'historique reste affiché : le filtre ne ment pas.
  const known = actions.some((action) => action.id === form.action);
  const options = [...actions].sort((a, b) => a.label.localeCompare(b.label, 'fr'));
  const providerList = form.provider && !providers.includes(form.provider) ? [...providers, form.provider] : providers;

  return (
    <div className="hbar__morepanel" id={id}>
      {providerList.length > 0 ? (
        <div className={`seg history-seg hsel${form.provider ? ' hsel--on' : ''}`}>
          <label className="seg__label" htmlFor={providerId}>
            Fournisseur
          </label>
          <select id={providerId} className="history-action__select" value={form.provider} onChange={(event) => onChange({ provider: event.target.value })}>
            <option value="">Tous</option>
            {providerList.map((provider) => (
              <option key={provider} value={provider}>
                {providerLabel(provider)}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      <div className={`seg history-seg history-action hsel${form.action ? ' hsel--on' : ''}`}>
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
    </div>
  );
}
