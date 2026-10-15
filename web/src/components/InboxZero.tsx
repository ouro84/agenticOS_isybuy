import { motion, useReducedMotion } from 'motion/react';
import { useEffect, useState } from 'react';
import type { RefObject } from 'react';
import { motionSeconds } from '../format.ts';
import { historyPath } from '../routes.ts';
import { Link } from './Link.tsx';

const EASE = [0.16, 1, 0.3, 1] as const;

/**
 * Inbox zero : un anneau qui se dessine en tournant, une pastille qui vient se poser en haut,
 * le chiffre 0, puis la phrase. Un seul moment, jamais rejoué par l'interrogation de 5 s :
 * `played` est un drapeau tenu par l'écran, qui retombe quand la boîte se remplit à nouveau.
 * Sous `prefers-reduced-motion`, fondu seul : ni rotation, ni tracé, ni déplacement.
 */
export function InboxZero({ played }: { played: RefObject<boolean> }) {
  const reduce = useReducedMotion();
  const [animate] = useState(() => !played.current);
  useEffect(() => {
    played.current = true;
  }, [played]);

  const draw = motionSeconds('--motion-draw');
  const base = motionSeconds('--motion-base');
  const play = animate;
  const move = play && !reduce;

  const fade = (delay: number) => ({
    initial: play ? { opacity: 0, y: move ? 10 : 0 } : false,
    animate: { opacity: 1, y: 0 },
    transition: { duration: base * 2, delay, ease: EASE },
  });

  return (
    <section className="zero" aria-labelledby="zero-title">
      <div className="zero__figure" aria-hidden="true">
        <svg className="zero__svg" viewBox="0 0 200 200" focusable="false">
          <defs>
            <linearGradient id="zero-gradient" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" className="zero__stop zero__stop--a" />
              <stop offset="1" className="zero__stop zero__stop--b" />
            </linearGradient>
          </defs>
          <motion.g
            initial={play ? (reduce ? { opacity: 0 } : { rotate: -200, opacity: 0 }) : false}
            animate={{ rotate: 0, opacity: 1 }}
            transition={{ duration: draw, ease: EASE }}
          >
            <circle className="zero__orbit" cx="100" cy="100" r="88" />
            <motion.circle
              className="zero__ring"
              cx="100"
              cy="100"
              r="80"
              initial={move ? { pathLength: 0 } : false}
              animate={{ pathLength: 1 }}
              transition={{ duration: draw, ease: EASE }}
            />
            <circle className="zero__dot" cx="100" cy="20" r="8" />
          </motion.g>
        </svg>
        <motion.span className="zero__number num" {...fade(draw * 0.35)}>
          0
        </motion.span>
      </div>

      <div className="zero__copy">
        <motion.h2 id="zero-title" className="zero__title" {...fade(draw * 0.55)}>
          Tout est lu.
        </motion.h2>
        <motion.p className="zero__text" {...fade(draw * 0.7)}>
          Aucun compte rendu n’attend. Le prochain run qui se termine apparaîtra ici.
        </motion.p>
        <motion.p className="zero__link" {...fade(draw * 0.8)}>
          <Link to={historyPath()}>Parcourir l’historique</Link>
        </motion.p>
      </div>
    </section>
  );
}
