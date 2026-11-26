// « À relire », avec seuil d'urgence (DESIGN.md) : compteur « n CR non lus » ; une rangée de cases inclinées, une par
// CR ; la ligne d'état du seuil (`oubli_jours` de persona.yaml, 3 jours par défaut) ; une case par décision qui attend
// (« CR à répondre », « Propositions à valider »), chacune seulement si elle compte au moins un CR ; puis les groupes de
// la boîte (À répondre, À valider, En échec, Partiels, OK), les plus anciens d'abord, 4 lignes pour
// les échecs et 2 pour les autres, puis « n de plus ». Une ligne en retard porte un filet TIMEOUT et « J+n ». Le bouton
// « Lu » apparaît au survol et au focus (toujours visible sur écran tactile). Pied : tri et « Tout marquer lu ».
// Zone vide : l'inbox zero (InboxZero.tsx).
//
// Gardé de la Boîte CR : le lien de chaque ligne vers son CR, la puce des propositions, la lampe « nouveau depuis
// votre dernier passage » (en tête de groupe) et l'allumage d'un CR arrivé sous les yeux.
import { providerLabel } from '../provider.ts';
import { useState } from 'react';
import type { RefObject } from 'react';
import { markRead } from '../api.ts';
import type { InboxGroup, InboxItem } from '../api.ts';
import { formatAgo, groupLabel } from '../format.ts';
import { arrival, waitingDays } from '../homeData.ts';
import { useLinkState } from '../hooks.ts';
import { runPath } from '../routes.ts';
import { isWaiting } from '../skeletonGate.ts';
import { proposalsChip } from '../text.ts';
import { Lamp, goToAnchor, groupAnchor } from './Casiers.tsx';
import { HOME_ANCHORS } from './HomeAnnunciator.tsx';
import { CheckIcon, MoreIcon } from './HomeIcons.tsx';
import { Panel, ZoneHeader } from './Hud.tsx';
import { InboxZero } from './InboxZero.tsx';
import { Link } from './Link.tsx';
import { SkeletonZone } from './Skeleton.tsx';
import { InboxBodySkeleton } from './skeletons/HomeSkeletons.tsx';
import { StatusBadge } from './StatusBadge.tsx';
import { StatusGlyph } from './StatusGlyph.tsx';

const GROUPS: readonly InboxGroup[] = ['a-repondre', 'a-valider', 'echecs', 'partiels', 'ok'];
const FOLDED: Record<InboxGroup, number> = { 'a-repondre': 4, 'a-valider': 4, echecs: 4, partiels: 2, ok: 2 };
const NEW_SINCE_VISIT = 'Nouveau depuis votre dernier passage';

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
  return (
    <li className={`inrow${ignite ? ' is-fresh' : ''}`} data-late={late ? 'true' : undefined} data-read={unread ? undefined : 'true'}>
      <StatusBadge status={item.status} queued={item.queued} />
      <span className="inrow__main">
        <Link to={runPath(item.id)} className="inrow__label" title={item.cause ?? providerLabel(item.provider)}>
          {unread ? <span className="visually-hidden">Non lu : </span> : null}
          {item.label}
        </Link>
        <span className="inrow__meta">
          {providerLabel(item.provider)}
          {item.legacy ? <span className="chip">hérité</span> : null}
          {item.replayOf ? <span className="chip">relance</span> : null}
          {item.proposalsCount ? (
            <span className="chip chip--proposals" data-decision={item.decision?.outcome}>
              {proposalsChip(item.proposalsCount, item.decision?.outcome ?? null)}
            </span>
          ) : null}
          {item.cause ? <span className="visually-hidden"> · {item.cause}</span> : null}
        </span>
      </span>
      <span className="inrow__age">
        {late ? (
          <span className="inrow__late" title={`En attente depuis ${days} jours`}>
            <StatusGlyph status="TIMEOUT" />
            <span className="visually-hidden">En retard : </span>J+{days}
          </span>
        ) : (
          <time dateTime={item.endedAt ?? item.createdAt}>{formatAgo(item.endedAt ?? item.createdAt, now)}</time>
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

/** Case d'une décision qui attend Arnaud (questions, propositions) : lien vers son groupe ; absente quand il n'y a rien. */
function DecisionLine({ group, label, count }: { group: 'a-repondre' | 'a-valider'; label: string; count: number }) {
  const anchor = groupAnchor(group);
  return (
    <a
      className="props"
      data-group={group}
      href={`#${anchor}`}
      onClick={(event) => {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        if (goToAnchor(anchor)) event.preventDefault();
      }}
    >
      <StatusGlyph status={group === 'a-repondre' ? 'A_REPONDRE' : 'A_VALIDER'} />
      <span>{label}</span>
      <b className="num">{count}</b>
    </a>
  );
}

interface HomeInboxProps {
  /** CR de la boîte ; null tant qu'elle n'a pas répondu. */
  items: InboxItem[] | null;
  /** Lecture de la boîte en échec : le squelette cède la place (D140), la bannière de l’écran dit l’erreur. */
  failed?: boolean;
  overdue: InboxItem[];
  oubliJours: number;
  /** Dernière ouverture de l'accueil avant celle-ci (ms) : allume la lampe des groupes qui ont reçu du nouveau. */
  visit: number | null;
  /** CR arrivés pendant que l'accueil est affiché. */
  arrivals: ReadonlySet<string>;
  zeroPlayed: RefObject<boolean>;
  /** Relit la boîte après un marquage. */
  refresh: () => void;
  now: number;
}

export function HomeInbox({ items, failed = false, overdue, oubliJours, visit, arrivals, zeroPlayed, refresh, now }: HomeInboxProps) {
  const [open, setOpen] = useState<Partial<Record<InboxGroup, boolean>>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const list = items ?? [];
  const unread = list.filter((item) => item.readAt === null);
  const toValidate = list.filter((item) => item.group === 'a-valider');
  const toAnswer = list.filter((item) => item.group === 'a-repondre');
  const urgent = overdue.length > 0;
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

  const groups = GROUPS.map((group) => ({
    group,
    items: list.filter((item) => item.group === group).sort((a, b) => arrival(a) - arrival(b)),
  })).filter((entry) => entry.items.length > 0);

  return (
    <Panel tick={urgent ? 'TIMEOUT' : 'accent'} className="home-inbox" id={HOME_ANCHORS.inbox} aria-labelledby="home-inbox-title" tabIndex={-1}>
      <ZoneHeader title="À relire" id="home-inbox-title" count={items === null ? '—' : unread.length} unit="CR non lus" />

      <SkeletonZone waiting={waiting} label="de la boîte" skeleton={<InboxBodySkeleton />}>
      {list.length > 0 ? (
        <>
          <div className="loot" aria-hidden="true">
            {[...list]
              .sort((a, b) => arrival(a) - arrival(b))
              .map((item) => (
                <i key={item.id} data-status={item.status} data-read={item.readAt === null ? undefined : 'true'} />
              ))}
          </div>
          <p className="urgency" data-urgent={urgent ? 'true' : undefined}>
            {urgent ? (
              <>
                <StatusGlyph status="TIMEOUT" />
                <span>
                  <b>
                    {overdue.length} en attente depuis plus de {oubliJours} jours
                  </b>
                  , marqués J+ ; le reste suit sans alerte.
                </span>
              </>
            ) : (
              <>
                <CheckIcon />
                <span>Aucun CR en attente depuis plus de {oubliJours} jours.</span>
              </>
            )}
          </p>
          {toAnswer.length > 0 ? <DecisionLine group="a-repondre" label="CR à répondre" count={toAnswer.length} /> : null}
          {toValidate.length > 0 ? <DecisionLine group="a-valider" label="Propositions à valider" count={toValidate.length} /> : null}

          {groups.map(({ group, items: rows }) => {
            const expanded = open[group] === true;
            const shown = expanded ? rows : rows.slice(0, FOLDED[group]);
            const lit = visit !== null && rows.some((item) => item.readAt === null && arrival(item) > visit);
            return (
              <section className="ingroup" key={group} aria-labelledby={groupAnchor(group)}>
                <h3 className="ingroup__head" id={groupAnchor(group)} tabIndex={-1}>
                  <span>{groupLabel(group)}</span>
                  {lit ? <Lamp ignite={rows.some((item) => arrivals.has(item.id))} label={NEW_SINCE_VISIT} /> : null}
                  <b className="num">{rows.length}</b>
                </h3>
                <ul className="ingroup__rows">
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
                {rows.length > shown.length || expanded ? (
                  <button type="button" className="more-btn" aria-expanded={expanded} onClick={() => setOpen((prev) => ({ ...prev, [group]: !expanded }))}>
                    <MoreIcon />
                    {expanded ? 'Replier' : `${rows.length - shown.length} de plus`}
                  </button>
                ) : null}
              </section>
            );
          })}

          {error ? (
            <p className="home-inbox__error" role="alert">
              Marquage impossible : {error}
            </p>
          ) : null}
          <div className="zone-foot">
            <span className="zone-foot__note">Tri par urgence, les plus anciens d’abord</span>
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
