import { motion } from 'motion/react';
import type { ReactNode } from 'react';
import type { RunSummary } from '../api.ts';
import { formatCost, formatDate, formatDuration, motionSeconds } from '../format.ts';
import { runPath } from '../routes.ts';
import { proposalsChip } from '../text.ts';
import { Lamp } from './Casiers.tsx';
import { Link } from './Link.tsx';
import { StatusBadge } from './StatusBadge.tsx';

interface RunRowProps {
  run: RunSummary;
  /** Suite d'un run absent de la liste affichée : mention « suite » dans la ligne (ADR-0012). */
  orphanSuite?: boolean;
  /** Ligne arrivée sous les yeux (run fini pendant que la liste est affichée) : sa lampe joue « allumer ». */
  ignite?: boolean;
  /** Sous la ligne, dans le même élément de liste : bascule et suites regroupées sous leur racine. */
  children?: ReactNode;
}

/** « glisser » (DESIGN.md, Motion) : réordonnancement qui garde l'identité de la ligne. */
const GLIDE = { type: 'spring', stiffness: 380, damping: 34 } as const;

/**
 * Une ligne du registre des runs (Boîte, Historique) : lampe · statut · libellé et méta · date · durée · coût.
 * Non lu : lampe laiton et libellé appuyé ; lu : ni lampe ni poids. Posée à plat : le survol change le fond, rien
 * d'autre (inbox.css).
 */
export function RunRow({ run, orphanSuite = false, ignite = false, children }: RunRowProps) {
  const cost = formatCost(run.costUsd);
  const base = motionSeconds('--motion-base');
  const read = run.status === 'EN_COURS' || run.readAt !== null;
  return (
    <motion.li
      layout="position"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
      transition={{ duration: base, ease: [0.16, 1, 0.3, 1], layout: GLIDE }}
      className="run"
      data-read={read}
    >
      <Link to={runPath(run.id)} className="run__link">
        <span className="run__lamp">{read ? null : <Lamp ignite={ignite} />}</span>
        <span className="run__status">
          <StatusBadge status={run.status} queued={run.queued} />
        </span>
        <span className="run__main">
          <span className="run__label">
            {read ? null : <span className="visually-hidden">Non lu : </span>}
            {run.label}
          </span>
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
