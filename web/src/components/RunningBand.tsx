import type { RunFilters, RunSummary } from '../api.ts';
import { formatDate } from '../format.ts';
import { useRuns } from '../hooks.ts';
import { runPath } from '../routes.ts';
import { Activity } from './Activity.tsx';
import { Link } from './Link.tsx';
import { QueueMark } from './Queue.tsx';

const RUNNING: RunFilters = { status: ['EN_COURS'] };

/** Les runs actifs d'abord, puis la file dans l'ordre de départ (position croissante, les rangs inconnus à la fin). */
function ordered(items: RunSummary[]): { active: RunSummary[]; queued: RunSummary[] } {
  const queued = items
    .filter((run) => run.queued)
    .sort((a, b) => (a.queuePosition ?? Number.MAX_SAFE_INTEGER) - (b.queuePosition ?? Number.MAX_SAFE_INTEGER));
  return { active: items.filter((run) => !run.queued), queued };
}

/** Runs en cours, au-dessus de la boîte (qui ne liste que des runs finis). Absent quand rien ne tourne. */
export function RunningBand() {
  const { data } = useRuns(RUNNING);
  const items = data?.items ?? [];
  if (items.length === 0) return null;
  const { active, queued } = ordered(items);

  return (
    <section className="band" aria-labelledby="band-title">
      <h2 className="band__title" id="band-title">
        En cours
        {active.length > 0 ? <span className="band__count num">{active.length}</span> : null}
        {queued.length > 0 ? <span className="band__queue num">{queued.length} en file</span> : null}
      </h2>
      <ul className="band__list">
        {[...active, ...queued].map((run) => (
          <li key={run.id}>
            <Link to={runPath(run.id)} className="band__link" data-queued={run.queued}>
              {run.queued ? <QueueMark position={run.queuePosition} /> : <Activity label="en direct" />}
              <span className="band__main">
                <span className="band__label">{run.label}</span>
                <span className="band__meta">
                  {run.provider} ·{' '}
                  {run.queued ? (
                    <>
                      en file depuis <span className="num">{formatDate(run.createdAt)}</span>
                    </>
                  ) : (
                    <>
                      démarré <span className="num">{formatDate(run.startedAt ?? run.createdAt)}</span>
                    </>
                  )}
                  {run.stopRequestedAt ? <span className="band__stop"> · arrêt demandé…</span> : null}
                </span>
              </span>
              <span className="band__go">Suivre</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
