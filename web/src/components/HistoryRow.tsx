import { providerLabel } from '../provider.ts';
import type { CSSProperties, ReactNode } from 'react';
import type { RunSummary } from '../api.ts';
import { isUnread } from '../filters.ts';
import { causeEchoesStatus, formatCost, formatDate, formatDuration } from '../format.ts';
import { runPath } from '../routes.ts';
import { proposalsChip } from '../text.ts';
import { Link } from './Link.tsx';
import { StatusBadge } from './StatusBadge.tsx';

interface Props {
  run: RunSummary;
  /** Durée du run le plus long de la liste affichée : la barre de durée s'y rapporte. */
  longest: number;
  /** Suite d'un run absent de la liste affichée : mention « suite » (ADR-0012). */
  orphanSuite?: boolean;
  /** Run arrivé sous les yeux : la ligne joue « frais » une fois. */
  fresh?: boolean;
  /** Sous la ligne, dans le même élément de liste : bascule et suites regroupées sous leur racine. */
  children?: ReactNode;
}

const hour = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/**
 * Une ligne du tableau de l'Historique (DESIGN.md, « Tuiles de statut et filtres ») : statut · action et cause ·
 * fournisseur en puce · heure de début · durée avec sa barre en biais · coût · lu. Le statut se lit sans la couleur
 * (pictogramme et libellé de la pastille). Toute la ligne mène au run.
 */
export function HistoryRow({ run, longest, orphanSuite = false, fresh = false, children }: Props) {
  const unread = isUnread(run);
  const live = run.status === 'EN_COURS';
  const start = run.startedAt ?? run.createdAt;
  const startDate = new Date(start);
  const cost = formatCost(run.costUsd);
  const cause = run.cause && !causeEchoesStatus(run.cause, run.status) ? run.cause : null;
  const share = !live && run.durationMs !== null && longest > 0 ? Math.max(0.02, Math.min(1, run.durationMs / longest)) : 0;
  const chips = [
    run.legacy ? <span key="legacy" className="history-tag">hérité</span> : null,
    orphanSuite ? <span key="suite" className="history-tag history-tag--accent">suite</span> : null,
    run.replayOf ? <span key="replay" className="history-tag">relance</span> : null,
    run.proposalsCount ? (
      <span key="proposals" className="history-tag history-tag--accent" data-decision={run.decision?.outcome}>
        {proposalsChip(run.proposalsCount, run.decision?.outcome ?? null)}
      </span>
    ) : null,
  ].filter(Boolean);

  return (
    <li className="history-item" data-unread={unread ? 'true' : undefined}>
      <Link to={runPath(run.id)} className={['history-row', fresh ? 'is-fresh' : null].filter(Boolean).join(' ')} data-status={run.status}>
        <span className="history-row__status">
          <StatusBadge status={run.status} queued={run.queued} />
        </span>
        <span className="history-row__main">
          <span className="history-row__label">
            {unread ? <span className="visually-hidden">Non lu : </span> : null}
            {run.label}
          </span>
          {cause || chips.length > 0 ? (
            <span className="history-row__cause">
              {chips}
              {cause ? <span className="history-row__cause-text">{cause}</span> : null}
            </span>
          ) : null}
        </span>
        <span className="history-row__provider">
          <span className="history-provider">{providerLabel(run.provider)}</span>
        </span>
        <time className="history-row__date num" dateTime={start} title={formatDate(start)}>
          {Number.isNaN(startDate.getTime()) ? '—' : hour.format(startDate)}
        </time>
        <span className="history-row__duration num">
          <span className="history-dbar" aria-hidden="true">
            <i style={{ '--share': share } as CSSProperties} />
          </span>
          <span>{live ? 'en cours' : formatDuration(run.durationMs)}</span>
        </span>
        <span className="history-row__cost num">{cost ?? ''}</span>
        <span className="history-row__read">
          {live ? null : unread ? (
            <span className="history-unread">
              <span className="lamp" aria-hidden="true" />
              <span aria-hidden="true">non lu</span>
            </span>
          ) : (
            <span className="history-read">lu</span>
          )}
        </span>
      </Link>
      {children}
    </li>
  );
}
