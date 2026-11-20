// Pannes (DESIGN.md) : alerte quand au moins une panne, un échec ou un délai dépassé est arrivé depuis 24 h (en-tête en
// plaque PANNE, bande hachurée, intérieur `status-panne-soft`), état calme sinon (« Secteur calme » sur fond OK).
// Chaque panne : pastille, libellé (lien vers son CR), cause sur une ligne (entière au survol et au focus), heure, et
// « rejoué : OK à 11:08 » quand une relance a réussi. Une panne qui arrive sous les yeux joue le surlignage rouge
// « frais » une fois. Pied : les pannes plus anciennes, sur 7 jours, dans l'Historique.
import { useRef } from 'react';
import type { RunSummary } from '../api.ts';
import { statusLabel } from '../format.ts';
import { FAILING, dayLabel, hm, startOf } from '../homeData.ts';
import { historyPath, runPath } from '../routes.ts';
import { HOME_ANCHORS } from './HomeAnnunciator.tsx';
import { ReplayMark, ShieldIcon } from './HomeIcons.tsx';
import { Panel, ZoneHeader } from './Hud.tsx';
import { Link } from './Link.tsx';
import { StatusBadge } from './StatusBadge.tsx';
import { StatusGlyph } from './StatusGlyph.tsx';

interface HomePannesProps {
  /** Pannes des dernières 24 h, la plus récente d'abord. */
  fails: RunSummary[];
  /** Pannes de 1 à 7 jours. */
  older: number;
  /** Runs de la semaine : on y cherche la relance de chaque panne. */
  recent: RunSummary[];
  now: number;
}

const HISTORY_FAILS = `?${FAILING.map((status) => `status=${status}`).join('&')}`;

/** Ids vus au premier rendu : une panne absente alors est arrivée sous les yeux. */
function useArrived(ids: string[]): ReadonlySet<string> {
  const known = useRef<Set<string> | null>(null);
  const arrived = useRef(new Set<string>());
  if (known.current === null) known.current = new Set(ids);
  else
    for (const id of ids)
      if (!known.current.has(id)) {
        known.current.add(id);
        arrived.current.add(id);
      }
  return arrived.current;
}

export function HomePannes({ fails, older, recent, now }: HomePannesProps) {
  const arrived = useArrived(fails.map((run) => run.id));
  const alarm = fails.length > 0;

  return (
    <Panel
      tick={alarm ? 'PANNE' : 'OK'}
      className="home-pannes"
      data-alarm={alarm ? 'true' : undefined}
      id={HOME_ANCHORS.pannes}
      aria-labelledby="home-pannes-title"
      tabIndex={-1}
    >
      <ZoneHeader
        title={
          alarm ? (
            <>
              <StatusGlyph status="PANNE" />
              Alerte pannes
            </>
          ) : (
            'Pannes'
          )
        }
        id="home-pannes-title"
        count={fails.length}
        unit="depuis 24 h"
      />
      {alarm ? <div className="hazard" aria-hidden="true" /> : null}
      {alarm ? (
        <ul className="fails">
          {fails.map((run) => {
            const replay = recent.find((other) => other.replayOf === run.id) ?? null;
            const at = startOf(run);
            return (
              <li key={run.id} className={`fail${arrived.has(run.id) ? ' is-fresh-alarm' : ''}`}>
                <div className="fail__top">
                  <StatusBadge status={run.status} />
                  <Link to={runPath(run.id)} className="fail__label">
                    {run.label}
                  </Link>
                </div>
                <p className="fail__cause" title={run.cause ?? undefined}>
                  {run.cause ?? 'Cause non renseignée'}
                </p>
                <p className="fail__meta">
                  <time dateTime={run.startedAt ?? run.createdAt}>
                    {dayLabel(at, now)} <span className="num">{hm(at)}</span>
                  </time>
                  {replay ? (
                    <Link to={runPath(replay.id)} className="fail__fix" data-status={replay.status}>
                      <ReplayMark />
                      rejoué : {replay.status === 'EN_COURS' ? 'en cours' : statusLabel(replay.status)} à{' '}
                      <span className="num">{hm(startOf(replay))}</span>
                    </Link>
                  ) : null}
                </p>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="calm calm--big">
          <ShieldIcon />
          <span className="calm__title">Secteur calme</span>
          <small>Aucune panne, aucun échec, aucun timeout depuis 24 h.</small>
        </div>
      )}
      <div className="zone-foot">
        <Link to={historyPath(HISTORY_FAILS)} className="btn btn--sm">
          {older > 0 ? `${older} autre${older > 1 ? 's' : ''} sur 7 jours` : 'Pannes plus anciennes'}
        </Link>
      </div>
    </Panel>
  );
}
