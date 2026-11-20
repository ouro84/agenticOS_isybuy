import { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { KeyboardEvent } from 'react';
import type { RunSummary } from '../api.ts';
import { dayKey, keyDate, releveColumns, weekKey } from '../filters.ts';
import { plural } from '../format.ts';
import { ZoneHeader } from './Hud.tsx';
import { StatusGlyph } from './StatusGlyph.tsx';

/** Sous 900 px, le relevé passe à une colonne par semaine (DESIGN.md, « Relevé »). */
const WEEKLY_QUERY = '(max-width: 900px)';

function subscribeWeekly(onChange: () => void): () => void {
  if (typeof matchMedia !== 'function') return () => undefined;
  const query = matchMedia(WEEKLY_QUERY);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}
const readWeekly = (): boolean => typeof matchMedia === 'function' && matchMedia(WEEKLY_QUERY).matches;

/** Vrai sous 900 px : relevé par semaine. Exporté pour que la liste retrouve le premier jour d'une semaine. */
export const useWeeklyReleve = (): boolean => useSyncExternalStore(subscribeWeekly, readWeekly, () => false);

const dayLong = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
const monthShort = new Intl.DateTimeFormat('fr-FR', { month: 'short' });

interface Props {
  /** Tout l'historique lu, filtré ou non : les runs hors filtre restent, éteints. */
  runs: readonly RunSummary[];
  /** Ids des runs qui passent les filtres. */
  shown: ReadonlySet<string>;
  weekly: boolean;
  /** Clic sur une colonne : la liste défile jusqu'au jour (ou au premier jour de la semaine). */
  onPick: (key: string) => void;
}

/**
 * Relevé (signature de l'Historique) : une colonne par jour d'activité, une case par run, empilée du plus ancien en bas
 * au plus récent en haut ; total en tête, jour au pied (mois au changement), aujourd'hui en sarcelle. Les cases hors
 * filtre s'éteignent. Une colonne sans run dans le filtre est désactivée. Au clavier : un seul arrêt de tabulation,
 * flèches gauche et droite, Début et Fin.
 */
export function HistoryReleve({ runs, shown, weekly, onPick }: Props) {
  const columns = releveColumns(runs, shown, weekly);
  const today = weekly ? weekKey(Date.now()) : dayKey(Date.now());
  const listRef = useRef<HTMLOListElement>(null);
  const [focusKey, setFocusKey] = useState<string | null>(null);

  // Le plus récent à droite, visible d'emblée : le relevé s'ouvre calé sur aujourd'hui quand il déborde.
  const count = columns.length;
  useLayoutEffect(() => {
    const list = listRef.current;
    if (list) list.scrollLeft = list.scrollWidth;
  }, [count, weekly]);

  const enabled = columns.filter((column) => column.inFilter > 0).map((column) => column.key);
  const tabKey = focusKey && enabled.includes(focusKey) ? focusKey : (enabled.at(-1) ?? null);

  const move = (event: KeyboardEvent<HTMLButtonElement>, key: string): void => {
    const index = enabled.indexOf(key);
    let next: string | undefined;
    if (event.key === 'ArrowRight') next = enabled[index + 1];
    else if (event.key === 'ArrowLeft') next = enabled[index - 1];
    else if (event.key === 'Home') next = enabled[0];
    else if (event.key === 'End') next = enabled.at(-1);
    else return;
    event.preventDefault();
    if (!next) return;
    setFocusKey(next);
    listRef.current?.querySelector<HTMLButtonElement>(`[data-key="${next}"]`)?.focus();
  };

  let lastMonth: string | null = null;
  const unit = `${plural(count, weekly ? 'semaine' : 'jour', weekly ? 'semaines' : 'jours')} d’activité · une case par run · cases éteintes hors filtre`;

  return (
    <section className="panel history-releve" aria-labelledby="history-releve-title">
      <ZoneHeader title="Relevé" id="history-releve-title" unit={unit} />
      {count === 0 ? (
        <p className="state">Aucun run dans l’historique.</p>
      ) : (
        <ol className="history-releve__cols" ref={listRef}>
          {columns.map((column) => {
            const date = keyDate(column.key);
            const month = monthShort.format(date);
            const showMonth = month !== lastMonth;
            lastMonth = month;
            const isToday = column.key === today;
            const disabled = column.inFilter === 0;
            const when = weekly ? `semaine du ${dayLong.format(date)}` : dayLong.format(date);
            const label = `${isToday ? (weekly ? 'cette semaine, ' : 'aujourd’hui, ') : ''}${when} : ${plural(column.runs.length, 'run', 'runs')}, ${column.inFilter} dans le filtre`;
            return (
              <li key={column.key} className="history-releve__col" data-today={isToday ? 'true' : undefined}>
                <button
                  type="button"
                  className="history-releve__btn"
                  data-key={column.key}
                  aria-label={label}
                  disabled={disabled}
                  tabIndex={column.key === tabKey ? 0 : -1}
                  onFocus={() => setFocusKey(column.key)}
                  onKeyDown={(event) => move(event, column.key)}
                  onClick={() => onPick(column.key)}
                >
                  <span className="history-releve__total num" aria-hidden="true">
                    {column.runs.length}
                  </span>
                  <span className="history-releve__cells" aria-hidden="true">
                    {column.runs.map((run) => (
                      <span key={run.id} className="history-cell" data-status={run.status} data-off={shown.has(run.id) ? undefined : 'true'}>
                        <StatusGlyph status={run.status} queued={run.queued} />
                      </span>
                    ))}
                  </span>
                  <span className="history-releve__day num" aria-hidden="true">
                    {weekly ? 'sem. ' : ''}
                    {date.getDate()}
                    {showMonth ? <small>{month}</small> : null}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
