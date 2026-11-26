import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import type { ActionRunGroup } from '../filters.ts';
import { formatAgo, plural, statusLabel } from '../format.ts';
import { providerLabel } from '../provider.ts';
import type { RunSummary } from '../api.ts';
import type { RunGroup } from './HistoryView.tsx';
import { StatusGlyph } from './StatusGlyph.tsx';

/** Un groupe d'action et ses lignes : les runs du groupe, suites rangées sous leur racine (`groupRuns`, ADR-0012). */
export interface ActionBlockData {
  group: ActionRunGroup<RunSummary>;
  rows: RunGroup[];
}

interface Props {
  blocks: readonly ActionBlockData[];
  now: number;
  /** Rend une ligne et ses suites : la même que la vue par jour (`HistoryView`). */
  renderRow: (row: RunGroup) => ReactNode;
}

/** Cases de la bande de statuts de l'en-tête : les derniers runs du groupe. */
const STRIP = 14;

/** « 12 runs, dernier échec il y a 3 j » : `n` compte tous les runs du groupe, « dernier » est le run fini le plus récent hors suites. */
function actionSummary(group: ActionRunGroup<RunSummary>, now: number): string {
  const count = plural(group.runs.length, 'run', 'runs');
  if (!group.last) return `${count}, aucun run fini`;
  const word = group.last.status === 'OK' ? 'OK' : statusLabel(group.last.status).toLowerCase();
  return `${count}, dernier ${word} ${formatAgo(group.last.at, now)}`;
}

/**
 * Vue « par action » de l'Historique (ADR-0034 §4, D80 et D122) : un bloc par action, sur tout le filtre, du plus
 * récent au plus ancien. Le dernier run se montre ; les précédents se déplient. Ni fenêtre de 14 jours ni « jours de plus ».
 */
export function HistoryByAction({ blocks, now, renderRow }: Props) {
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set());
  const toggle = (id: string): void =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <div className="history-table history-table--action">
      {blocks.map(({ group, rows }) => (
        <ActionBlockView key={group.actionId} group={group} rows={rows} now={now} open={open.has(group.actionId)} onToggle={() => toggle(group.actionId)} renderRow={renderRow} />
      ))}
    </div>
  );
}

interface BlockProps extends ActionBlockData {
  now: number;
  open: boolean;
  onToggle: () => void;
  renderRow: (row: RunGroup) => ReactNode;
}

function ActionBlockView({ group, rows, now, open, onToggle, renderRow }: BlockProps) {
  const titleId = useId();
  const moreId = useId();
  const [first, ...rest] = rows;
  const strip = group.runs.slice(0, STRIP).reverse();

  return (
    <section className="agroup" aria-labelledby={titleId} data-open={open ? 'true' : undefined}>
      <header className="agroup__head">
        <h2 className="agroup__title" id={titleId}>
          {group.label}
        </h2>
        <span className="history-provider">{providerLabel(group.provider)}</span>
        <span className="agroup__sum num">{actionSummary(group, now)}</span>
        <span className="agroup__strip" aria-hidden="true">
          {strip.map((run) => (
            <span key={run.id} className="history-cell" data-status={run.status}>
              <StatusGlyph status={run.status} queued={run.queued} />
            </span>
          ))}
        </span>
      </header>
      <ul className="history-list">{first ? renderRow(first) : null}</ul>
      {rest.length > 0 ? (
        <>
          <button type="button" className="history-suites__toggle agroup__toggle" aria-expanded={open} aria-controls={open ? moreId : undefined} onClick={onToggle}>
            <svg className="icon history-suites__chevron" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
              <path d="m7.5 5 5 5-5 5" />
            </svg>
            {open ? 'Replier' : `Voir ${rest.length > 1 ? `les ${rest.length} runs précédents` : 'le run précédent'}`}
            <span className="visually-hidden"> de {group.label}</span>
          </button>
          {open ? (
            <ul className="history-list agroup__more" id={moreId}>
              {rest.map((row) => renderRow(row))}
            </ul>
          ) : null}
        </>
      ) : null}
    </section>
  );
}
