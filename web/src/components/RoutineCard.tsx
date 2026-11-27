// Carte d'une routine planifiée (ADR-0034, D118) : compte à rebours en tête, date du prochain passage, libellé, statut
// et dernier passage écrit. Pas de description sur la carte : la ligne du parcours ou de « À la demande » la porte.
import type { ActionActivity, ActionBlockEntry } from '../actionsModel.ts';
import { countdown, lastResultOf } from '../actionsModel.ts';
import { formatAgo, formatDate, formatWhen } from '../format.ts';
import { routineMarker, runningNow } from '../routineMarker.ts';
import { CalendarIcon } from './ActionsIcons.tsx';
import { actionHref, LastPassage, RowSlot } from './ActionRow.tsx';
import { Link } from './Link.tsx';

interface Props {
  entry: ActionBlockEntry;
  activity: ActionActivity;
  /** Prochain passage de l'écran : mis en avant. */
  soon: boolean;
  selected: boolean;
  current: boolean;
  complete: boolean;
  now: number;
  search: string;
}

/** Valeur de tête : compte à rebours, ou l'état du Planificateur quand il n'y a pas de date. */
function Head({ entry, now, flagged }: { entry: ActionBlockEntry; now: number; flagged: boolean }) {
  const planned = entry.action.planned;
  if (!planned) return null;
  if (planned.state === 'Disabled') return <span className="sched__cd sched__cd--quiet">Désactivée</span>;
  if (planned.state === 'Running') return flagged ? null : <span className="sched__cd sched__cd--quiet">En cours</span>;
  if (!planned.nextRunAt) return <span className="sched__cd sched__cd--quiet">Aucun passage prévu</span>;
  return <span className="sched__cd num">{countdown(planned.nextRunAt, now)}</span>;
}

export function RoutineCard({ entry, activity, soon, selected, current, complete, now, search }: Props) {
  const { action } = entry;
  const planned = action.planned;
  const last = lastResultOf(action, activity);
  const running = activity.running;
  // « En cours » vit dans le voyant : la ligne du dernier passage ne le répète pas (D179).
  const live = running !== null && running !== undefined && !running.queued ? running : null;
  const runningLive = runningNow(live !== null, planned?.state);
  const marker = routineMarker({ soon, running: runningLive });
  const next = planned?.nextRunAt && planned.state !== 'Disabled' ? planned.nextRunAt : null;
  return (
    <li>
      <Link
        to={actionHref(action.id, search)}
        className="sched__card"
        current={current}
        data-soon={soon ? '' : undefined}
        data-selected={selected ? '' : undefined}
        data-live={running ? (running.queued ? 'queued' : 'running') : undefined}
      >
        {marker ? (
          <span className="sched__head">
            <Head entry={entry} now={now} flagged={runningLive} />
            <span className={`sched__flag sched__flag--${marker.tone}`}>{marker.word}</span>
          </span>
        ) : (
          <Head entry={entry} now={now} flagged={runningLive} />
        )}
        <span className="sched__when">
          <CalendarIcon />
          {next ? (
            <time dateTime={next} title={formatDate(next)}>
              {formatWhen(next, now)}
            </time>
          ) : (
            <span className="quiet">pas de date</span>
          )}
        </span>
        <span className="sched__name">{action.label}</span>
        <span className="sched__last">
          <RowSlot last={last} running={running} size={24} />
          <span className="arow__last">
            {live ? (
              <span className="arow__date">démarré {formatAgo(live.startedAt ?? live.createdAt, now)}</span>
            ) : (
              <LastPassage last={last} running={running} complete={complete} now={now} />
            )}
          </span>
        </span>
      </Link>
    </li>
  );
}
