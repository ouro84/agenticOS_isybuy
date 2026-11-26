import { motion, useReducedMotion } from 'motion/react';
import { useEffect, useState } from 'react';
import type { RefObject } from 'react';
import { motionSeconds } from '../format.ts';
import { createPersonaPicker, festiveAllowed, loadPersona } from '../izy/persona.ts';
import { getIzy } from '../izy/store.ts';
import { seasonFestive } from '../izy/useSeason.ts';
import { historyPath } from '../routes.ts';
import { CheckIcon } from './HomeIcons.tsx';
import { Link } from './Link.tsx';

const EASE = [0.2, 0.8, 0.2, 1] as const;
/** Phrase de repli tant que persona.yaml n'a rien rendu (ou s'il n'a rien pour `inbox_zero`). */
const FALLBACK = 'Aucun compte rendu n’attend. Le prochain run qui se termine arrivera ici.';

/** Une réplique `inbox_zero` de persona.yaml, tirée une fois à l'affichage ; null tant qu'elle n'est pas là. */
function useZeroLine(): string | null {
  const [line, setLine] = useState<string | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    loadPersona(fetch, controller.signal)
      .then((persona) => {
        const picker = createPersonaPicker(Math.random, persona, { festive: seasonFestive });
        const options = { festive: festiveAllowed(getIzy().expression) };
        // Écartée : une réplique qui répète le titre (« Tout est lu. ») ou celle que la bulle d'iZy dit au même
        // moment (même banque, tirage indépendant). Trois tirages au plus, sinon la phrase de repli.
        const said = document.querySelector('.home-bubble__text')?.textContent ?? null;
        const unusable = (text: string | null): boolean => text === null || text.startsWith('Tout est lu') || text === said;
        let pick = picker.pick('inbox_zero', {}, options);
        for (let i = 0; i < 2 && unusable(pick); i++) pick = picker.pick('inbox_zero', {}, options);
        setLine(unusable(pick) ? null : pick);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, []);
  return line;
}

/**
 * Inbox zero (DESIGN.md, « À relire », zone vide) : la plaque « Tous les CR sont lus. » sur fond OK, une phrase d'iZy,
 * le lien vers l'Historique. iZy, déjà en grand dans « En cours », joue ses confettis une fois par passage à zéro
 * (l'accueil le déclenche). Ici, un seul fondu par passage à zéro : `played` est tenu par le fournisseur de la boîte
 * et retombe quand elle se remplit. Mouvement réduit : le fondu seul.
 */
export function InboxZero({ played }: { played: RefObject<boolean> }) {
  const reduce = useReducedMotion();
  const [play] = useState(() => !played.current);
  useEffect(() => {
    played.current = true;
  }, [played]);
  const line = useZeroLine();
  const base = motionSeconds('--motion-base');

  const fade = (delay: number) => ({
    initial: play ? { opacity: 0, y: reduce ? 0 : 8 } : false,
    animate: { opacity: 1, y: 0 },
    transition: { duration: base * 2, delay, ease: EASE },
  });

  return (
    <section className="zero" aria-labelledby="zero-title">
      <motion.h3 id="zero-title" className="calm zero__title" {...fade(0)}>
        <CheckIcon />
        Tous les CR sont lus.
      </motion.h3>
      <motion.figure className="zero__quote" {...fade(base)}>
        <blockquote className="zero__text">
          <p>{line ?? FALLBACK}</p>
        </blockquote>
        {line ? <figcaption className="zero__by">iZy</figcaption> : null}
      </motion.figure>
      <motion.p className="zero__link" {...fade(base * 1.5)}>
        <Link to={historyPath()}>Parcourir l’historique</Link>
      </motion.p>
    </section>
  );
}
