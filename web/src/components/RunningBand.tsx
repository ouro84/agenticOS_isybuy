import type { RunFilters } from '../api.ts';
import { formatDate } from '../format.ts';
import { useRuns } from '../hooks.ts';
import { runPath } from '../routes.ts';
import { Activity } from './Activity.tsx';
import { Link } from './Link.tsx';

const RUNNING: RunFilters = { status: ['EN_COURS'] };

/** Runs en cours, au-dessus de la boîte (qui ne liste que des runs finis). Absent quand rien ne tourne. */
export function RunningBand() {
  const { data } = useRuns(RUNNING);
  const items = data?.items ?? [];
  if (items.length === 0) return null;

  return (
    <section className="band" aria-labelledby="band-title">
      <h2 className="band__title" id="band-title">
        En cours
        <span className="band__count num">{items.length}</span>
      </h2>
      <ul className="band__list">
        {items.map((run) => (
          <li key={run.id}>
            <Link to={runPath(run.id)} className="band__link">
              <Activity label="en direct" />
              <span className="band__main">
                <span className="band__label">{run.label}</span>
                <span className="band__meta">
                  {run.provider} · démarré <span className="num">{formatDate(run.startedAt ?? run.createdAt)}</span>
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
