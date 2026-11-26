import { providerLabel } from '../provider.ts';
import type { CSSProperties, ReactNode } from 'react';
import { isUnread } from '../filters.ts';
import { causeEchoesStatus, formatDate, formatDuration } from '../format.ts';
import { paramText } from '../historyRow.ts';
import { runPath } from '../routes.ts';
import { proposalsChip } from '../text.ts';
import type { RunView } from '../viewTypes.ts';
import { Link } from './Link.tsx';
import { StatusBadge } from './StatusBadge.tsx';

interface Props {
  /** `RunView` accepte un `RunSummary` d'un ancien serveur : `paramPreview` et `subjectId` y sont facultatifs. */
  run: RunView;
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
 * Une ligne du tableau de l'Historique (DESIGN.md, « Tuiles de statut et filtres » ; ADR-0034 §4, D83) : statut ·
 * libellé de l'action, paramètre principal (`paramText`), losange « non lu » · fournisseur, puces et cause · heure de
 * début · durée avec sa barre en biais. Ni coût ni mot « lu » : ils restent dans la fiche du run. Le statut se lit sans
 * la couleur (pictogramme et libellé de la pastille). Toute la ligne mène au run. Le paramètre vient d'un `meta.json`
 * relu : nœud texte React, jamais Markdown ni lien.
 */
export function HistoryRow({ run, longest, orphanSuite = false, fresh = false, children }: Props) {
  const unread = isUnread(run);
  const live = run.status === 'EN_COURS';
  const start = run.startedAt ?? run.createdAt;
  const startDate = new Date(start);
  const cause = run.cause && !causeEchoesStatus(run.cause, run.status) ? run.cause : null;
  const share = !live && run.durationMs !== null && longest > 0 ? Math.max(0.02, Math.min(1, run.durationMs / longest)) : 0;
  const param = run.paramPreview ? { preview: run.paramPreview, ...paramText(run.paramPreview) } : null;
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
      <Link to={runPath(run.id)} className={['history-row', 'hrow', fresh ? 'is-fresh' : null].filter(Boolean).join(' ')} data-status={run.status}>
        <span className="history-row__status">
          <StatusBadge status={run.status} queued={run.queued} />
        </span>
        <span className="history-row__main">
          <span className="hrow__line1">
            {unread ? (
              <>
                <span className="lamp hrow__lamp" aria-hidden="true" />
                <span className="visually-hidden">Non lu : </span>
              </>
            ) : null}
            <span className="history-row__label">{run.label}</span>
            {param ? (
              <span className="hrow__param" data-quoted={param.text !== param.preview.value ? 'true' : undefined} title={param.preview.name}>
                <span className="visually-hidden">{param.preview.name} : </span>
                <span className="hrow__ptext">{param.text}</span>
                {param.more ? <span className="hrow__more">{param.more}</span> : null}
              </span>
            ) : null}
          </span>
          <span className="history-row__cause">
            <span className="hrow__prov">{providerLabel(run.provider)}</span>
            {chips}
            {cause ? <span className="history-row__cause-text">{cause}</span> : null}
          </span>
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
      </Link>
      {children}
    </li>
  );
}
