import { motion, useReducedMotion } from 'motion/react';
import { useMemo } from 'react';
import { motionSeconds } from '../format.ts';

/**
 * Indicateur d'activité d'un run en cours : un point plein et un anneau qui s'étend et s'efface.
 * Sous `prefers-reduced-motion`, plus d'anneau : le point plein et le mot « en cours » suffisent.
 */
export function Activity({ label = 'en cours' }: { label?: string }) {
  const still = useReducedMotion() === true;
  const period = useMemo(() => motionSeconds('--motion-pulse'), []);
  return (
    <span className="activity" data-still={still}>
      <span className="activity__dot" aria-hidden="true">
        {still ? null : (
          <motion.span
            className="activity__ring"
            initial={{ opacity: 0.5, scale: 1 }}
            animate={{ opacity: [0.5, 0], scale: [1, 2.6] }}
            transition={{ duration: period, ease: [0.16, 1, 0.3, 1], repeat: Number.POSITIVE_INFINITY }}
          />
        )}
        <span className="activity__core" />
      </span>
      {label}
    </span>
  );
}
