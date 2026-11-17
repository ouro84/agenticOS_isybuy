// Bulle d'iZy (M4, lot G ; plan M4, section 1, « La bulle ») : sous iZy, flèche vers lui, une phrase en texte brut,
// un lien d'action facultatif, un bouton fermer.
//
// - Durée : `bubbleDuration` (4 s + 60 ms par caractère, entre 5 et 12 s). Survol ou focus dans la bulle : le compte
//   à rebours s'arrête, et reprend là où il en était. Une nouvelle réplique (nouvel `id`) relance le compte.
// - Jamais de vol de focus : la bulle s'affiche sans rien focaliser ; elle se place juste après iZy dans l'ordre de
//   tabulation, ses commandes sont atteignables au clavier.
// - Annonce : aucune (`aria-live="off"`) ; le toast de fin de run annonce déjà l'événement et l'historique du menu
//   d'iZy rend la phrase relisible.
// - Gestes : « entrer » à l'apparition, « sortir » à la fermeture ; un remplacement en place (lot) change le texte
//   sans rejouer l'entrée. Échap est géré par `Izy.tsx` (il sait si une modale est ouverte).
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useEffect, useRef } from 'react';
import type { MouseEvent, Ref } from 'react';
import { Link } from '../components/Link.tsx';
import { homePath, runPath } from '../routes.ts';
import { bubbleDuration } from './state.ts';
import type { BubbleLine } from './state.ts';

interface BubbleProps {
  line: BubbleLine | null;
  /** Fermeture : ×, lien suivi, fin du compte à rebours. */
  onClose: () => void;
  ref?: Ref<HTMLDivElement>;
}

const EASE_OUT = [0.16, 1, 0.3, 1] as const;

function CloseIcon() {
  return (
    <svg className="izy-bubble__close-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path d="M4 4l8 8M12 4l-8 8" />
    </svg>
  );
}

export function Bubble({ line, onClose, ref }: BubbleProps) {
  const still = useReducedMotion() === true;
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const remaining = useRef(0);
  const startedAt = useRef(0);
  const paused = useRef(false);

  const lineId = line?.id ?? null;
  const text = line?.text ?? '';

  useEffect(() => {
    if (lineId === null) return undefined;
    remaining.current = bubbleDuration(text);
    paused.current = false;
    startedAt.current = Date.now();
    timer.current = setTimeout(() => closeRef.current(), remaining.current);
    return () => clearTimeout(timer.current);
    // Le texte suit l'id : une même réplique ne relance rien.
  }, [lineId]);

  const pause = (): void => {
    if (paused.current || lineId === null) return;
    paused.current = true;
    clearTimeout(timer.current);
    remaining.current = Math.max(0, remaining.current - (Date.now() - startedAt.current));
  };
  const resume = (container: HTMLElement): void => {
    if (!paused.current || lineId === null) return;
    // Le pointeur est parti mais le focus est resté dedans (ou l'inverse) : toujours en pause.
    if (container.matches(':hover') || container.contains(document.activeElement)) return;
    paused.current = false;
    startedAt.current = Date.now();
    timer.current = setTimeout(() => closeRef.current(), Math.max(remaining.current, 1500));
  };

  const onClickCapture = (event: MouseEvent<HTMLDivElement>): void => {
    // Lien d'action suivi : la bulle a dit ce qu'elle avait à dire.
    if ((event.target as Element).closest('a')) closeRef.current();
  };

  const enter = still ? { duration: 0 } : { duration: 0.2, ease: EASE_OUT };
  const leave = still ? { duration: 0 } : { duration: 0.12, ease: EASE_OUT };

  return (
    <AnimatePresence>
      {line ? (
        <motion.div
          key="bulle"
          ref={ref}
          className="izy-bubble"
          aria-live="off"
          aria-label="iZy dit"
          role="group"
          data-event={line.event}
          initial={{ opacity: 0, y: still ? 0 : -8 }}
          animate={{ opacity: 1, y: 0, transition: enter }}
          exit={{ opacity: 0, transition: leave }}
          onPointerEnter={pause}
          onPointerLeave={(event) => resume(event.currentTarget)}
          onFocus={pause}
          onBlur={(event) => {
            const container = event.currentTarget;
            // Le focus passe d'un bouton de la bulle à un autre : rien ne reprend.
            if (!container.contains(event.relatedTarget as Node | null)) resume(container);
          }}
          onClickCapture={onClickCapture}
        >
          <p className="izy-bubble__text">{line.text}</p>
          {line.runId || line.toInbox ? (
            <p className="izy-bubble__action">
              {line.runId ? (
                <Link to={runPath(line.runId)}>{line.event === 'run_lance' ? 'Suivre le run' : 'Ouvrir le CR'}</Link>
              ) : (
                <Link to={homePath()}>Ouvrir la boîte</Link>
              )}
            </p>
          ) : null}
          <button type="button" className="izy-bubble__close" aria-label="Fermer la bulle d’iZy" onClick={() => closeRef.current()}>
            <CloseIcon />
          </button>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
