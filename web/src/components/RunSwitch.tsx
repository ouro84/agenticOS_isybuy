import { providerLabel } from '../provider.ts';
import { motion } from 'motion/react';
import type { RunFilters } from '../api.ts';
import { QUEUED_LABEL, formatClock } from '../format.ts';
import { useRuns } from '../hooks.ts';
import { runPath } from '../routes.ts';
import { switcherRuns } from '../runSwitch.ts';
import { Link } from './Link.tsx';
import { RankNumber } from './Queue.tsx';
import { StatusGlyph } from './StatusGlyph.tsx';

const RUNNING: RunFilters = { status: ['EN_COURS'] };

/** Ressort du geste « glisser » (DESIGN.md, Motion), comme la bande « En cours » de l'accueil. */
const GLIDE = { type: 'spring', stiffness: 380, damping: 34 } as const;

/**
 * Sélecteur de runs de l'écran Run (issue #28) : quand plusieurs runs tournent en parallèle, une rangée d'onglets au-dessus
 * de la barre du run, un par run en cours ou en file, pour passer de l'un à l'autre. L'onglet du run affiché porte
 * `aria-current`. Absent quand le run affiché est seul. Visible aussi depuis un run terminé, tant que d'autres tournent.
 */
export function RunSwitch({ currentId }: { currentId: string }) {
  const { data } = useRuns(RUNNING);
  const runs = switcherRuns(data?.items ?? [], currentId);
  if (runs.length === 0) return null;
  const active = runs.filter((run) => !run.queued).length;
  const queued = runs.length - active;

  return (
    <nav className="run-switch" aria-labelledby="run-switch-title">
      <h2 className="run-switch__title" id="run-switch-title">
        En cours
        <span className="band__count num">{active}</span>
        {queued > 0 ? <span className="run-switch__queue num">{queued} en file</span> : null}
      </h2>
      <ul className="run-switch__list">
        {runs.map((run) => {
          const current = run.id === currentId;
          return (
            <motion.li key={run.id} layout="position" transition={GLIDE}>
              <Link
                to={runPath(run.id)}
                className="run-switch__tab"
                current={current}
                data-queued={run.queued ? 'true' : undefined}
                title={`${run.label} · ${providerLabel(run.provider)} · ${run.actionId}`}
              >
                <StatusGlyph status="EN_COURS" queued={run.queued} className="run-switch__glyph" />
                <span className="run-switch__label">{run.label}</span>
                <span className="run-switch__when">
                  {run.queued ? (
                    <>
                      {QUEUED_LABEL}
                      {run.queuePosition !== null ? (
                        <>
                          {' · '}
                          <RankNumber position={run.queuePosition} />
                        </>
                      ) : null}
                    </>
                  ) : run.stopRequestedAt ? (
                    <span className="run-switch__stop">arrêt demandé</span>
                  ) : (
                    <time className="num" dateTime={run.startedAt ?? run.createdAt}>
                      {formatClock(run.startedAt ?? run.createdAt)}
                    </time>
                  )}
                </span>
              </Link>
            </motion.li>
          );
        })}
      </ul>
    </nav>
  );
}
