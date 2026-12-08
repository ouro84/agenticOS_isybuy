import { providerLabel } from '../provider.ts';
import { motion } from 'motion/react';
import type { RunFilters, RunSummary } from '../api.ts';
import { formatDate } from '../format.ts';
import { useRuns } from '../hooks.ts';
import { runPath } from '../routes.ts';
import { Activity } from './Activity.tsx';
import { Link } from './Link.tsx';
import { QueueMark } from './Queue.tsx';

const RUNNING: RunFilters = { status: ['EN_COURS'] };

/** Ressort du geste « glisser » (DESIGN.md, Motion) : une ligne qui change de place garde son identité. */
const GLIDE = { type: 'spring', stiffness: 380, damping: 34 } as const;

/** Les runs actifs d'abord, puis la file dans l'ordre de départ (position croissante, les rangs inconnus à la fin). */
function ordered(items: RunSummary[]): { active: RunSummary[]; queued: RunSummary[] } {
  const queued = items
    .filter((run) => run.queued)
    .sort((a, b) => (a.queuePosition ?? Number.MAX_SAFE_INTEGER) - (b.queuePosition ?? Number.MAX_SAFE_INTEGER));
  return { active: items.filter((run) => !run.queued), queued };
}

/**
 * Les autres runs en cours et la file, dans « En cours » sous le run suivi (`exclude`) : une ligne posée par run,
 * à plat (le survol change le fond). Absent quand rien d'autre ne tourne ni n'attend. La maquette ne dessine qu'un
 * run (DESIGN.md, écart 7) : les suivants passent ici, en registre compact.
 */
export function RunningBand({ exclude = null }: { exclude?: string | null }) {
  const { data } = useRuns(RUNNING);
  const items = (data?.items ?? []).filter((run) => run.id !== exclude);
  if (items.length === 0) return null;
  const { active, queued } = ordered(items);

  return (
    <section className="band" aria-labelledby="band-title">
      <h3 className="band__title" id="band-title">
        {exclude ? 'Aussi en cours' : 'En cours'}
        {active.length > 0 ? <span className="band__count num">{active.length}</span> : null}
        {queued.length > 0 ? <span className="band__queue num">{queued.length} en file</span> : null}
      </h3>
      <ul className="band__list">
        {[...active, ...queued].map((run) => (
          <motion.li key={run.id} layout="position" transition={GLIDE}>
            <Link to={runPath(run.id)} className="band__link" data-queued={run.queued}>
              {run.queued ? <QueueMark position={run.queuePosition ?? null} /> : <Activity label="En direct" />}
              <span className="band__main">
                <span className="band__label">{run.label}</span>
                <span className="band__meta">
                  {providerLabel(run.provider)} · <span className="mono">{run.actionId}</span>
                  {run.stopRequestedAt ? <span className="band__stop"> · arrêt demandé…</span> : null}
                </span>
              </span>
              <span className="band__when">
                {run.queued ? 'En file depuis ' : 'Démarré '}
                <time className="num" dateTime={run.queued ? run.createdAt : (run.startedAt ?? run.createdAt)}>
                  {formatDate(run.queued ? run.createdAt : (run.startedAt ?? run.createdAt))}
                </time>
              </span>
              <span className="band__go">Suivre</span>
            </Link>
          </motion.li>
        ))}
      </ul>
    </section>
  );
}
