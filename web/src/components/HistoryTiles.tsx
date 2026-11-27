import { useEffect, useId, useRef, useState } from 'react';
import type { RunStatus } from '../api.ts';
import { FAILURE_STATUSES, FILTER_STATUSES, STATUS_GROUPS } from '../filters.ts';
import type { FilterState, StatusGroup } from '../filters.ts';
import { statusLabel } from '../format.ts';
import { menuTakesEscape } from '../historyToolbar.ts';
import { StatusGlyph } from './StatusGlyph.tsx';

interface Props {
  groups: FilterState['groups'];
  status: FilterState['status'];
  /** Runs par groupe selon les autres filtres (les tuiles se comptent sans leur propre filtre, fenêtre de 14 jours ignorée). */
  groupCounts: ReadonlyMap<StatusGroup, number>;
  /** Runs par statut selon les autres filtres, pour le menu « Détail ». */
  statusCounts: ReadonlyMap<RunStatus, number>;
  onChange: (patch: Partial<FilterState>) => void;
}

/**
 * Pictogramme de la tuile et statut dont elle prend la couleur (`data-status` pose `--badge-fg` et `--badge-bg`) : un
 * groupe n'est pas un statut, il emprunte celui qui le représente.
 */
const LOOK: Record<StatusGroup, { glyph: RunStatus; tint: RunStatus }> = {
  'a-traiter': { glyph: 'A_REPONDRE', tint: 'A_VALIDER' },
  pannes: { glyph: 'PANNE', tint: 'PANNE' },
  partiel: { glyph: 'PARTIEL', tint: 'PARTIEL' },
  ok: { glyph: 'OK', tint: 'OK' },
  'en-cours': { glyph: 'EN_COURS', tint: 'EN_COURS' },
};

/** Statuts rangés sous chaque groupe dans le menu « Détail » (un statut, un seul groupe, même si `A_VALIDER` décidé compte dans « OK »). */
const DETAIL: Record<StatusGroup, readonly RunStatus[]> = {
  'a-traiter': ['A_VALIDER', 'A_REPONDRE'],
  pannes: FAILURE_STATUSES,
  partiel: ['PARTIEL'],
  ok: ['OK'],
  'en-cours': ['EN_COURS'],
};

/**
 * Cinq tuiles de groupe de statut (ADR-0034 §4, D82) et le menu « Détail » qui garde le filtre par statut. Les deux
 * s'additionnent (union, `matchesFilters`). Chaque tuile est une bascule (`aria-pressed`) ; à 375 px elles deviennent
 * des puces qui défilent, sans troncature de libellé (history.css).
 */
export function HistoryTiles({ groups, status, groupCounts, statusCounts, onChange }: Props) {
  const menuId = useId();
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  // Le menu se ferme au clic dehors et à Échap (le focus revient au bouton) ; la sortie au clavier le ferme aussi (onBlur).
  useEffect(() => {
    if (!open) return;
    const onDown = (event: PointerEvent): void => {
      if (!menuRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => {
      document.removeEventListener('pointerdown', onDown);
    };
  }, [open]);

  const toggleGroup = (key: StatusGroup): void => {
    const next = groups.includes(key) ? groups.filter((group) => group !== key) : [...groups, key];
    onChange({ groups: STATUS_GROUPS.map((group) => group.key).filter((group) => next.includes(group)) });
  };
  const toggleStatus = (value: RunStatus): void => {
    const next = status.includes(value) ? status.filter((s) => s !== value) : [...status, value];
    onChange({ status: FILTER_STATUSES.filter((s) => next.includes(s)) });
  };

  return (
    <div className="hbar__line hbar__line--tiles">
      <div className="gtiles" role="group" aria-label="Filtrer par groupe de statut">
        {STATUS_GROUPS.map(({ key, label }) => {
          const count = groupCounts.get(key) ?? 0;
          const { glyph, tint } = LOOK[key];
          return (
            <button
              key={key}
              type="button"
              className="history-tile gtile"
              data-status={tint}
              data-tick={tint}
              data-empty={count === 0 ? 'true' : undefined}
              aria-pressed={groups.includes(key)}
              onClick={() => toggleGroup(key)}
            >
              <StatusGlyph status={glyph} className="history-tile__glyph" />
              <b className="history-tile__count num">{count}</b>
              <span className="history-tile__label">{label}</span>
            </button>
          );
        })}
      </div>

      <div
        className="stmenu"
        ref={menuRef}
        onBlur={(event) => {
          if (open && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
        }}
        onKeyDown={(event) => {
          // Le menu capte son Échap avant le panneau « Filtres » (HistoryToolbar) : il se ferme seul, le panneau reste ouvert.
          if (!menuTakesEscape(event.key, open)) return;
          event.preventDefault();
          event.stopPropagation();
          setOpen(false);
          buttonRef.current?.focus();
        }}
      >
        <button
          type="button"
          className="btn btn--sm btn--ghost stmenu__btn"
          ref={buttonRef}
          aria-expanded={open}
          aria-controls={open ? menuId : undefined}
          onClick={() => setOpen(!open)}
        >
          Détail par statut
          {status.length > 0 ? (
            <span className="hbar__badge num">
              {status.length}
              <span className="visually-hidden"> {status.length > 1 ? 'statuts choisis' : 'statut choisi'}</span>
            </span>
          ) : null}
          <svg className="icon stmenu__chev" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
            <path d="m5 8 5 5 5-5" />
          </svg>
        </button>
        {open ? (
          <div className="stmenu__pop" id={menuId} role="group" aria-label="Filtrer par statut précis">
            {STATUS_GROUPS.map(({ key, label }) => (
              <div key={key} className="stmenu__block">
                <p className="stmenu__grp">{label}</p>
                {DETAIL[key].map((value) => (
                  <label key={value} className="stmenu__item" data-status={value}>
                    <input type="checkbox" checked={status.includes(value)} onChange={() => toggleStatus(value)} />
                    <StatusGlyph status={value} className="stmenu__glyph" />
                    <span>{statusLabel(value)}</span>
                    <b className="num">{statusCounts.get(value) ?? 0}</b>
                  </label>
                ))}
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
