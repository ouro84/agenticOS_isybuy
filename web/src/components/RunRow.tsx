import { motion } from 'motion/react';
import type { ReactNode } from 'react';
import type { RunSummary } from '../api.ts';
import { formatCost, formatDate, formatDuration, motionSeconds } from '../format.ts';
import { runPath } from '../routes.ts';
import { proposalsChip } from '../text.ts';
import { Link } from './Link.tsx';
import { StatusBadge } from './StatusBadge.tsx';

interface RunRowProps {
  run: RunSummary;
  /** Suite d'un run absent de la liste affichée : mention « suite » dans la ligne (ADR-0012). */
  orphanSuite?: boolean;
  /** Sous la ligne, dans le même élément de liste : bascule et suites regroupées sous leur racine. */
  children?: ReactNode;
}

export function RunRow({ run, orphanSuite = false, children }: RunRowProps) {
  const cost = formatCost(run.costUsd);
  const fast = motionSeconds('--motion-fast');
  const base = motionSeconds('--motion-base');
  return (
    <motion.li
      layout="position"
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
      transition={{ duration: base, ease: [0.16, 1, 0.3, 1], layout: { duration: fast } }}
      className="run"
      data-read={run.status === 'EN_COURS' || run.readAt !== null}
    >
      <Link to={runPath(run.id)} className="run__link">
        <span className="run__status">
          <StatusBadge status={run.status} queued={run.queued} />
        </span>
        <span className="run__main">
          <span className="run__label">{run.label}</span>
          <span className="run__meta">
            {run.provider}
            {run.legacy ? <span className="chip">hérité</span> : null}
            {orphanSuite ? <span className="chip chip--suite">suite</span> : null}
            {run.replayOf ? <span className="chip">relance</span> : null}
            {run.proposalsCount ? (
              <span className="chip chip--proposals" data-decision={run.decision?.outcome}>
                {proposalsChip(run.proposalsCount, run.decision?.outcome ?? null)}
              </span>
            ) : null}
          </span>
        </span>
        <time className="run__date num" dateTime={run.startedAt ?? run.createdAt}>
          {formatDate(run.startedAt ?? run.createdAt)}
        </time>
        <span className="run__duration num">{formatDuration(run.durationMs)}</span>
        <span className="run__cost num">{cost ?? ''}</span>
      </Link>
      {children}
    </motion.li>
  );
}
