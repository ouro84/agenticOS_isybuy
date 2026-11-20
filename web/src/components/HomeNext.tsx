// « À venir » (DESIGN.md, route des passages) : route verticale, un losange par passage, le prochain en sarcelle plein.
// Par passage : heure (Oxanium 24 px), jour et délai relatif, libellé, « dernier » + pastille, « manqué 16/11 » en
// TIMEOUT, et le minuteur de recharge (12 cases, « recharge 42 % » ; « cloud : recharge non mesurée » pour un
// déclencheur cloud). Planificateur illisible : une note TIMEOUT avec l'heure du dernier relevé.
import type { SchedulerState } from '../api.ts';
import { dayLabel, dayMonth, hm, relIn } from '../homeData.ts';
import type { Passage } from '../homeData.ts';
import { actionPath, actionsPath } from '../routes.ts';
import { HOME_ANCHORS } from './HomeAnnunciator.tsx';
import { CloudIcon } from './HomeIcons.tsx';
import { Gauge, Panel, ZoneHeader } from './Hud.tsx';
import { Link } from './Link.tsx';
import { StatusBadge } from './StatusBadge.tsx';
import { StatusGlyph } from './StatusGlyph.tsx';

/** Passages montrés ; la carte complète est sur l'écran Actions. */
const SHOWN = 6;
const RECHARGE_CELLS = 12;

interface HomeNextProps {
  passages: Passage[];
  scheduler: SchedulerState | null;
  now: number;
}

export function HomeNext({ passages, scheduler, now }: HomeNextProps) {
  const shown = passages.slice(0, SHOWN);
  const readAt = scheduler?.readAt ? Date.parse(scheduler.readAt) : Number.NaN;

  return (
    <Panel className="home-next" id={HOME_ANCHORS.next} aria-labelledby="home-next-title" tabIndex={-1}>
      <ZoneHeader title="À venir" id="home-next-title" unit={`${passages.length} passage${passages.length > 1 ? 's' : ''}`} />
      {scheduler?.error ? (
        <p className="sched-note">
          <StatusGlyph status="TIMEOUT" />
          <span>
            Planificateur illisible{Number.isNaN(readAt) ? '' : ` à ${hm(readAt)}`} : dates du dernier relevé.
          </span>
        </p>
      ) : null}
      {shown.length === 0 ? (
        <p className="home-next__none">Aucun passage planifié.</p>
      ) : (
        <ol className="route">
          {shown.map((passage, index) => {
            const percent = passage.recharge === null ? null : Math.round(passage.recharge * 100);
            return (
              <li key={passage.action.id} className="route__stop" data-soon={index === 0 ? 'true' : undefined}>
                <span className="route__wp" aria-hidden="true" />
                <p className="route__when">
                  <b className="num">{hm(passage.at)}</b>
                  <span>
                    {dayLabel(passage.at, now)} · {relIn(passage.at, now)}
                  </span>
                </p>
                <Link to={actionPath(passage.action.id)} className="route__what">
                  {passage.action.label}
                </Link>
                <p className="route__last">
                  {passage.cloud ? (
                    <span className="route__cloud">
                      <CloudIcon />
                      cloud
                    </span>
                  ) : null}
                  {passage.last ? (
                    <>
                      dernier <StatusBadge status={passage.last.status} />
                    </>
                  ) : (
                    'jamais passé'
                  )}
                  {passage.missed ? (
                    <span className="route__missed" title={`Code ${passage.missed.code}`}>
                      <StatusGlyph status="TIMEOUT" />
                      manqué {dayMonth(passage.missed.at)}
                    </span>
                  ) : null}
                </p>
                <div className="route__recharge">
                  <Gauge total={RECHARGE_CELLS} filled={percent === null ? 0 : Math.floor((percent / 100) * RECHARGE_CELLS)} tone="accent" height={8} />
                  <span>
                    {percent !== null
                      ? `recharge ${percent} %`
                      : passage.cloud
                        ? 'cloud : recharge non mesurée'
                        : 'aucun déclenchement relevé'}
                  </span>
                </div>
              </li>
            );
          })}
        </ol>
      )}
      {passages.length > shown.length ? (
        <div className="zone-foot">
          <Link to={actionsPath()} className="btn btn--sm">
            Carte des passages
          </Link>
        </div>
      ) : null}
    </Panel>
  );
}
