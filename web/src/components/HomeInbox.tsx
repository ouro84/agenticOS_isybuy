// « À relire » de l'Accueil (ADR-0059 ; maquette #131, écran 2) : les CR non lus hors de la file « À décider » (D188),
// le plus ancien d'abord, cinq lignes puis « n de plus ». Par ligne : pastille de statut, marque de non-lu (qui s'allume
// quand le CR arrive sous les yeux), libellé (lien vers le CR), phrase de résumé, date ; « J+n » et un filet orange au-delà
// du seuil d'oubli (`oubli_jours` de persona.yaml). « Lu » apparaît au survol et au focus. Pied : la ligne du seuil et
// « Tout marquer lu ». Zone vide : l'inbox zero (InboxZero.tsx), qui se fête.
import { useState } from 'react';
import type { RefObject } from 'react';
import { markRead } from '../api.ts';
import type { InboxItem } from '../api.ts';
import { formatWhen } from '../format.ts';
import { arrival, waitingDays } from '../homeData.ts';
import { useLinkState } from '../hooks.ts';
import { runPath } from '../routes.ts';
import { isWaiting } from '../skeletonGate.ts';
import { proposalsChip } from '../text.ts';
import { RunResume } from '../izy/SaidText.tsx';
import { Lamp } from './Casiers.tsx';
import { CheckIcon, MoreIcon } from './HomeIcons.tsx';
import { Panel, ZoneHeader } from './Hud.tsx';
import { InboxZero } from './InboxZero.tsx';
import { Link } from './Link.tsx';
import { SkeletonZone } from './Skeleton.tsx';
import { InboxBodySkeleton } from './skeletons/HomeSkeletons.tsx';
import { StatusBadge } from './StatusBadge.tsx';
import { StatusGlyph } from './StatusGlyph.tsx';

/** Lignes montrées avant « n de plus ». */
const SHOWN = 5;

interface RowProps {
  item: InboxItem;
  now: number;
  oubliJours: number;
  ignite: boolean;
  onRead: (item: InboxItem) => void;
  busy: boolean;
}

function InboxRow({ item, now, oubliJours, ignite, onRead, busy }: RowProps) {
  const days = waitingDays(item, now);
  const late = now - arrival(item) > oubliJours * 86_400_000;
  const unread = item.readAt === null;
  const when = item.endedAt ?? item.createdAt;
  return (
    <li className={`inrow${ignite ? ' is-fresh' : ''}`} data-late={late ? 'true' : undefined} data-read={unread ? undefined : 'true'}>
      <StatusBadge status={item.status} queued={item.queued} />
      <span className="inrow__main">
        {/* « À relire » est hors de la file (D188) : le CR s'ouvre par son run, jamais par /decider, qui ne l'y trouverait pas. */}
        <Link to={runPath(item.id)} className="inrow__label">
          {unread ? <Lamp ignite={ignite} label="Non lu" /> : null}
          <span className="inrow__text">{item.label}</span>
        </Link>
        <RunResume resume={item.resume} />
        {item.proposalsCount ? (
          <span className="inrow__meta">
            <span className="chip chip--proposals" data-decision={item.decision?.outcome}>
              {proposalsChip(item.proposalsCount, item.decision?.outcome ?? null)}
            </span>
          </span>
        ) : null}
      </span>
      <span className="inrow__age">
        {late ? (
          <span className="inrow__late" title={`En attente depuis ${days} jours`}>
            <StatusGlyph status="TIMEOUT" />
            <span className="visually-hidden">En retard : </span>J+{days}
          </span>
        ) : (
          <time dateTime={when}>{formatWhen(when, now)}</time>
        )}
      </span>
      {unread ? (
        <button
          type="button"
          className="btn btn--sm btn--ghost inrow__read"
          onClick={() => onRead(item)}
          aria-disabled={busy ? 'true' : undefined}
          aria-label={`Marquer lu : ${item.label}`}
        >
          <CheckIcon />
          <span>Lu</span>
        </button>
      ) : (
        <span className="inrow__read" />
      )}
    </li>
  );
}

interface HomeInboxProps {
  /** CR à relire, le plus ancien d'abord ; null tant que la boîte n'a pas répondu. */
  items: InboxItem[] | null;
  /** Lecture de la boîte en échec : le squelette cède la place (D140), la bannière de l’écran dit l’erreur. */
  failed?: boolean;
  /** CR en attente au-delà du seuil d'oubli. */
  overdue: number;
  oubliJours: number;
  /** CR arrivés pendant que l'Accueil est affiché : leur marque s'allume. */
  arrivals: ReadonlySet<string>;
  zeroPlayed: RefObject<boolean>;
  /** Relit la boîte après un marquage. */
  refresh: () => void;
  now: number;
}

export function HomeInbox({ items, failed = false, overdue, oubliJours, arrivals, zeroPlayed, refresh, now }: HomeInboxProps) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const list = items ?? [];
  const unread = list.filter((item) => item.readAt === null);
  const shown = open ? list : list.slice(0, SHOWN);
  // `items` nul : premier chargement de la boîte (l'écran parent le passe tant qu'aucune réponse n'est arrivée).
  const waiting = isWaiting(items === null, items, failed ? true : null, useLinkState());

  const mark = async (targets: InboxItem[]): Promise<void> => {
    if (busy || targets.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      for (const item of targets) await markRead(item.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
      refresh();
    }
  };

  return (
    <Panel tick={overdue > 0 ? 'TIMEOUT' : 'accent'} className="home-inbox" data-tour="relire" aria-labelledby="home-inbox-title">
      <ZoneHeader title="À relire" id="home-inbox-title" count={items === null ? '—' : unread.length} unit={unread.length > 1 ? 'CR non lus' : 'CR non lu'} />

      <SkeletonZone waiting={waiting} label="des CR à relire" skeleton={<InboxBodySkeleton />}>
        {list.length > 0 ? (
          <>
            <ul className="inrows">
              {shown.map((item) => (
                <InboxRow
                  key={item.id}
                  item={item}
                  now={now}
                  oubliJours={oubliJours}
                  ignite={arrivals.has(item.id)}
                  onRead={(target) => void mark([target])}
                  busy={busy}
                />
              ))}
            </ul>
            {list.length > SHOWN ? (
              <button type="button" className="more-btn" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
                <MoreIcon />
                {open ? 'Replier' : `${list.length - SHOWN} de plus`}
              </button>
            ) : null}
            {error ? (
              <p className="home-inbox__error" role="alert">
                Marquage impossible : {error}
              </p>
            ) : null}
            <div className="zone-foot">
              <span className="zone-foot__note" data-urgent={overdue > 0 ? 'true' : undefined}>
                {overdue > 0
                  ? `${overdue} en attente depuis plus de ${oubliJours} jours, marqué${overdue > 1 ? 's' : ''} J+.`
                  : `Aucun CR en attente depuis plus de ${oubliJours} jours.`}
              </span>
              {unread.length > 0 ? (
                <button type="button" className="btn btn--sm" onClick={() => void mark(unread)} aria-disabled={busy ? 'true' : undefined}>
                  <CheckIcon />
                  Tout marquer lu
                </button>
              ) : null}
            </div>
          </>
        ) : items !== null ? (
          <InboxZero played={zeroPlayed} />
        ) : null}
      </SkeletonZone>
    </Panel>
  );
}
