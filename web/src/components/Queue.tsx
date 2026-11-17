import { motion, useReducedMotion } from 'motion/react';
import { useEffect, useRef } from 'react';
import { QUEUED_LABEL, formatRank, motionSeconds } from '../format.ts';
import { StatusGlyph } from './StatusGlyph.tsx';

/**
 * « n° 2 » : le rang change sans rechargement quand un run devant démarre ou finit.
 * Le nouveau rang descend d'un cran en fondu (opacité et décalage de 5 px) ; sous `prefers-reduced-motion`,
 * le chiffre change sec. Le premier affichage n'est jamais animé.
 */
export function RankNumber({ position }: { position: number }) {
  const still = useReducedMotion() === true;
  const shown = useRef(position);
  const changed = shown.current !== position;
  useEffect(() => {
    shown.current = position;
  });
  return (
    <motion.span
      key={position}
      className="rank num"
      initial={changed && !still ? { opacity: 0, y: -5 } : false}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: motionSeconds('--motion-base'), ease: [0.16, 1, 0.3, 1] }}
    >
      {formatRank(position)}
    </motion.span>
  );
}

/**
 * Marque d'un run en file, pendant de `Activity` : l'anneau en pointillés de la file, immobile (rien ne tourne
 * encore), le mot « En file » et, quand le serveur la donne, la position.
 */
export function QueueMark({ position }: { position: number | null }) {
  return (
    <span className="queuemark">
      <StatusGlyph status="EN_COURS" queued />
      {QUEUED_LABEL}
      {position !== null ? (
        <>
          <span className="queuemark__sep" aria-hidden="true">
            ·
          </span>
          <RankNumber position={position} />
        </>
      ) : null}
    </span>
  );
}
