import { motion, useReducedMotion } from 'motion/react';
import { useEffect, useState } from 'react';
import type { RefObject } from 'react';
import { motionSeconds } from '../format.ts';
import { IzyFace } from '../izy/IzyFace.tsx';
import { createPersonaPicker, loadPersona } from '../izy/persona.ts';
import { historyPath } from '../routes.ts';
import { Link } from './Link.tsx';

const EASE = [0.16, 1, 0.3, 1] as const;
/** Saut d'iZy à son arrivée : le ressort de « glisser ». */
const HOP = { type: 'spring', stiffness: 380, damping: 34 } as const;
/** Phrase de repli tant que persona.yaml n'a rien rendu (ou s'il n'a rien pour `inbox_zero`). */
const FALLBACK = 'Aucun compte rendu n’attend. Le prochain run qui se termine arrivera ici.';

/** Une réplique `inbox_zero` de persona.yaml, tirée une fois à l'affichage ; null tant qu'elle n'est pas là. */
function useZeroLine(): string | null {
  const [line, setLine] = useState<string | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    loadPersona(fetch, controller.signal)
      .then((persona) => {
        const picker = createPersonaPicker(Math.random, persona);
        // Écartée : une réplique qui répète le titre (« Tout est lu. ») ou celle que la bulle d'iZy dit au même
        // moment (même banque, tirage indépendant). Trois tirages au plus, sinon la phrase de repli.
        const said = document.querySelector('.izy-bubble__text')?.textContent ?? null;
        const unusable = (text: string | null): boolean => text === null || text.startsWith('Tout est lu') || text === said;
        let pick = picker.pick('inbox_zero', {});
        for (let i = 0; i < 2 && unusable(pick); i++) pick = picker.pick('inbox_zero', {});
        setLine(unusable(pick) ? null : pick);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, []);
  return line;
}

/**
 * Inbox zero (DESIGN.md) : iZy en grand, content, posé sur le « 0 » ; « Tout est lu. » ; une phrase d'iZy ; le lien
 * vers l'Historique. Joué une seule fois par passage à zéro : `played` est tenu par le fournisseur de la boîte, il
 * retombe quand la boîte se remplit. Chorégraphie en trois temps : iZy arrive d'un saut, le zéro se pose, puis le
 * texte. Mouvement réduit : fondus seuls.
 */
export function InboxZero({ played }: { played: RefObject<boolean> }) {
  const reduce = useReducedMotion();
  const [play] = useState(() => !played.current);
  useEffect(() => {
    played.current = true;
  }, [played]);
  const line = useZeroLine();

  const draw = motionSeconds('--motion-draw');
  const base = motionSeconds('--motion-base');
  const move = play && !reduce;

  const fade = (delay: number) => ({
    initial: play ? { opacity: 0, y: move ? 10 : 0 } : false,
    animate: { opacity: 1, y: 0 },
    transition: { duration: base * 2, delay, ease: EASE },
  });

  return (
    <section className="zero" aria-labelledby="zero-title">
      <div className="zero__figure" aria-hidden="true">
        <motion.span
          className="zero__izy"
          initial={play ? (move ? { opacity: 0, y: 28 } : { opacity: 0 }) : false}
          animate={{ opacity: 1, y: 0 }}
          transition={move ? { ...HOP, opacity: { duration: base, ease: EASE } } : { duration: base * 2, ease: EASE }}
        >
          <IzyFace expression="content" size="var(--izy-size-hero)" />
        </motion.span>
        <motion.span className="zero__number num" {...fade(draw * 0.3)}>
          0
        </motion.span>
      </div>

      <div className="zero__copy">
        <motion.h2 id="zero-title" className="zero__title" {...fade(draw * 0.5)}>
          Tout est lu.
        </motion.h2>
        <motion.figure className="zero__quote" {...fade(draw * 0.65)}>
          <blockquote className="zero__text">
            <p>{line ?? FALLBACK}</p>
          </blockquote>
          {line ? <figcaption className="zero__by label">iZy</figcaption> : null}
        </motion.figure>
        <motion.p className="zero__link" {...fade(draw * 0.8)}>
          <Link to={historyPath()}>Parcourir l’historique</Link>
        </motion.p>
      </div>
    </section>
  );
}
