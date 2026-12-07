import { useId } from 'react';
import type { ActionRef, RunStatus } from '../api.ts';
import type { FilterState, StatusGroup } from '../filters.ts';
import { providerLabel } from '../provider.ts';
import { AutoGlyph } from './AutonomyBits.tsx';
import { HistoryTiles } from './HistoryTiles.tsx';

type MoreForm = Pick<FilterState, 'provider' | 'action' | 'auto' | 'maintenance' | 'groups' | 'status'>;

/**
 * Nombre de filtres actifs rangés sous « Plus de filtres » (#131) : fournisseur, action, Auto, maintenance affichée, groupes
 * et statuts précis. Le groupe « Pannes » n'y compte pas : c'est un filtre rapide, visible hors du panneau.
 */
export const moreFiltersCount = (form: MoreForm): number =>
  (form.provider !== '' ? 1 : 0) +
  (form.action !== '' ? 1 : 0) +
  (form.auto ? 1 : 0) +
  (form.maintenance ? 1 : 0) +
  form.groups.filter((group) => group !== 'pannes').length +
  form.status.length;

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
  form: MoreForm;
  actions: ActionRef[];
  /** Fournisseurs présents dans l'historique, triés. */
  providers: string[];
  /** Runs par groupe selon les autres filtres (tuiles). */
  groupCounts: ReadonlyMap<StatusGroup, number>;
  /** Runs par statut selon les autres filtres (menu « Détail par statut »). */
  statusCounts: ReadonlyMap<RunStatus, number>;
  onChange: (patch: Partial<FilterState>) => void;
}

/**
 * Panneau de « Plus de filtres » (#131) : Auto et « Afficher la maintenance », Fournisseur et Action (clés d'URL `auto`,
 * `maintenance`, `provider`, `action`), puis les cinq tuiles de groupe et le « Détail par statut ». Ce sont des filtres
 * occasionnels : la ligne d'outils garde les filtres rapides, la recherche, la période et le sujet.
 */
export function MoreFiltersPanel({ id, form, actions, providers, groupCounts, statusCounts, onChange }: PanelProps) {
  const providerId = useId();
  const actionId = useId();
  // Une action ou un fournisseur de l'URL absent de l'historique reste affiché : le filtre ne ment pas.
  const known = actions.some((action) => action.id === form.action);
  const options = [...actions].sort((a, b) => a.label.localeCompare(b.label, 'fr'));
  const providerList = form.provider && !providers.includes(form.provider) ? [...providers, form.provider] : providers;

  return (
    <div className="hbar__morepanel" id={id} role="group" aria-label="Plus de filtres">
      <div className="hbar__moreline">
        <button
          type="button"
          className="btn btn--sm btn--toggle history-auto"
          aria-pressed={form.auto}
          title="Seulement les runs partis sans clic : gestes d’iZy OS et déclencheurs"
          onClick={() => onChange({ auto: !form.auto })}
        >
          <AutoGlyph />
          Auto seulement
        </button>
        <button
          type="button"
          className="btn btn--sm btn--toggle history-maint"
          aria-pressed={form.maintenance}
          title="Runs d’iZy OS lui-même : santé des connecteurs, runs cloud, rétention, état du brief"
          onClick={() => onChange({ maintenance: !form.maintenance })}
        >
          Afficher la maintenance
        </button>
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
      <HistoryTiles groups={form.groups} status={form.status} groupCounts={groupCounts} statusCounts={statusCounts} onChange={onChange} />
    </div>
  );
}
