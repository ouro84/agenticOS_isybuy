// Bulle d'iZy (M4, lot G ; plan M4, section 1, « La bulle ») : une phrase en texte brut, un lien d'action facultatif,
// un bouton fermer.
//
// Placement (porté dans « Le QG d'iZy », 20 novembre 2026) : iZy est à droite de la barre haute ; la bulle ne masque
// jamais un onglet ni une commande, et ne fait pas sauter la page au-dessus de 44rem. Deux places, choisies avant
// peinture :
// - « bandeau » : dans la place réservée de la barre (`.topbar__slot`, entre les onglets et les commandes), collée à
//   gauche d'iZy, pointe vers lui. Une phrase de plus de trois lignes est coupée d'une ellipse (phrase entière en
//   infobulle et dans « Ce que j'ai dit ») ; une bulle haute déborde sous la barre sans rien pousser.
// - « tablette » : sous 44rem, ou quand la place réservée est trop étroite : une tablette dans le flux, sous la barre,
//   pointe vers iZy. Elle pousse la page au lieu de la recouvrir, puis se replie.
// La place est remesurée quand la barre change de taille.
//
// - Durée : `bubbleDuration` (4 s + 60 ms par caractère, entre 5 et 12 s). Survol ou focus dans la bulle : le compte
//   à rebours s'arrête, et reprend là où il en était. Une nouvelle réplique (nouvel `id`) relance le compte.
// - Jamais de vol de focus : la bulle s'affiche sans rien focaliser ; ses commandes sont atteignables au clavier.
// - Annonce : aucune (`aria-live="off"`) ; le toast de fin de run annonce déjà l'événement et l'historique du menu
//   d'iZy rend la phrase relisible.
// - Gestes : « entrer » à l'apparition, « sortir » à la fermeture. Échap est géré par `Izy.tsx` (il sait si une
//   modale est ouverte).
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, FocusEvent, MouseEvent, Ref } from 'react';
import { createPortal } from 'react-dom';
import { Link } from '../components/Link.tsx';
import { dashboardPath, runPath } from '../routes.ts';
import { bubbleDuration } from './state.ts';
import type { BubbleLine } from './state.ts';

interface BubbleProps {
  line: BubbleLine | null;
  /** Fermeture : ×, lien suivi, fin du compte à rebours. */
  onClose: () => void;
  ref?: Ref<HTMLDivElement>;
}

type Placement = { mode: 'band'; maxWidth: number } | { mode: 'shelf'; tail: number };

/** `--ease-out` de tokens.css, pour Motion. */
const EASE_OUT = [0.2, 0.8, 0.2, 1] as const;
/** Largeur libre minimale (en rem) pour loger la bulle dans la barre : trois lignes d'une quarantaine de caractères. */
const BAND_MIN_REM = 16;
/** Sous ce seuil (le point de rupture « téléphone » de DESIGN.md), la bulle passe dans la tablette. */
const NARROW_QUERY = '(max-width: 44rem)';

function CloseIcon() {
  return (
    <svg className="izy-bubble__close-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path d="M4 4l8 8M12 4l-8 8" />
    </svg>
  );
}

const remPx = (): number => Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;

/** Place libre dans la barre, de la place réservée jusqu'à iZy ; null hors barre. */
function measureBand(anchor: HTMLElement | null): { free: number } | null {
  const izy = anchor?.closest('.izy');
  const inner = anchor?.closest('.topbar__inner');
  const slot = inner?.querySelector('.topbar__slot');
  if (!izy || !inner || !slot) return null;
  const gap = Number.parseFloat(getComputedStyle(inner).columnGap) || remPx();
  return { free: izy.getBoundingClientRect().left - slot.getBoundingClientRect().left - gap };
}

/** Position (px) du centre d'iZy depuis le bord gauche du contenu de la tablette : la pointe de la bulle y va. */
function measureTail(anchor: HTMLElement | null): number {
  const izy = anchor?.closest('.izy');
  const inner = anchor?.closest('.topbar__inner');
  if (!izy || !inner) return 0;
  const box = izy.getBoundingClientRect();
  const start = inner.getBoundingClientRect().left + (Number.parseFloat(getComputedStyle(inner).paddingLeft) || 0);
  return Math.max(0, box.left + box.width / 2 - start);
}

export function Bubble({ line, onClose, ref }: BubbleProps) {
  const still = useReducedMotion() === true;
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const remaining = useRef(0);
  const startedAt = useRef(0);
  const paused = useRef(false);
  const anchor = useRef<HTMLSpanElement>(null);
  const textRef = useRef<HTMLParagraphElement>(null);
  const [topbar, setTopbar] = useState<Element | null>(null);
  const [placement, setPlacement] = useState<Placement>({ mode: 'shelf', tail: 0 });
  const [resized, setResized] = useState(0);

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

  // La tablette vit dans le bandeau (dans le flux, sous sa rangée) ; le bandeau change de taille : la place se recalcule.
  useEffect(() => {
    setTopbar(anchor.current?.closest('.topbar') ?? null);
    const inner = anchor.current?.closest('.topbar__inner');
    if (!inner || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(() => setResized((n) => n + 1));
    observer.observe(inner);
    return () => observer.disconnect();
  }, []);

  // Premier temps : y a-t-il assez de largeur dans la barre ? Sous 44rem, toujours la tablette.
  useLayoutEffect(() => {
    if (lineId === null) return;
    const shelf = (): void => setPlacement({ mode: 'shelf', tail: measureTail(anchor.current) });
    if (window.matchMedia(NARROW_QUERY).matches) {
      shelf();
      return;
    }
    const geo = measureBand(anchor.current);
    if (!geo || geo.free < BAND_MIN_REM * remPx()) shelf();
    else setPlacement({ mode: 'band', maxWidth: geo.free });
  }, [lineId, resized]);

  // Second temps : la phrase tient-elle sur trois lignes dans le bandeau ? Sinon elle est coupée d'une ellipse, et la
  // phrase entière reste en infobulle et dans « Ce que j'ai dit » : une phrase longue ne renvoie plus à la tablette.
  const [clamped, setClamped] = useState(false);
  useLayoutEffect(() => {
    const el = textRef.current;
    setClamped(placement.mode === 'band' && el !== null && el.scrollHeight > el.clientHeight + 1);
  }, [placement, lineId]);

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
  const onBlur = (event: FocusEvent<HTMLDivElement>): void => {
    const container = event.currentTarget;
    // Le focus passe d'un bouton de la bulle à un autre : rien ne reprend.
    if (!container.contains(event.relatedTarget as Node | null)) resume(container);
  };

  // « parole » (DESIGN.md, Motion) : 350 ms.
  const enter = still ? { duration: 0 } : { duration: 0.35, ease: EASE_OUT };
  const leave = still ? { duration: 0 } : { duration: 0.12, ease: EASE_OUT };

  const body = (current: BubbleLine) => (
    <>
      <p ref={textRef} className="izy-bubble__text" title={clamped ? current.text : undefined}>
        {current.text}
      </p>
      {current.runId || current.toInbox ? (
        <p className="izy-bubble__action">
          {current.runId ? (
            <Link to={runPath(current.runId)}>{current.event === 'run_lance' ? 'Suivre le run' : 'Ouvrir le CR'}</Link>
          ) : (
            <Link to={dashboardPath()}>Ouvrir la boîte</Link>
          )}
        </p>
      ) : null}
      <button type="button" className="izy-bubble__close" aria-label="Fermer la bulle d’iZy" onClick={() => closeRef.current()}>
        <CloseIcon />
      </button>
    </>
  );

  const handlers = {
    ref,
    'aria-live': 'off' as const,
    'aria-label': 'iZy dit',
    role: 'group',
    onPointerEnter: pause,
    onPointerLeave: (event: { currentTarget: HTMLDivElement }) => resume(event.currentTarget),
    onFocus: pause,
    onBlur,
    onClickCapture,
  };

  const inBand = line !== null && placement.mode === 'band';
  const onShelf = line !== null && placement.mode === 'shelf';
  const bandStyle =
    placement.mode === 'band' ? ({ maxWidth: placement.maxWidth } as CSSProperties) : undefined;
  const shelfStyle = placement.mode === 'shelf' ? ({ '--bubble-tail': `${placement.tail}px` } as CSSProperties) : undefined;

  const shelf = (
    <AnimatePresence>
      {onShelf ? (
        <motion.div
          key="tablette"
          className="izy-shelf"
          initial={{ height: 0 }}
          animate={{ height: 'auto', transition: enter }}
          exit={{ height: 0, transition: leave }}
        >
          <div className="izy-shelf__inner">
            <motion.div
              className="izy-bubble izy-bubble--shelf"
              data-event={line.event}
              style={shelfStyle}
              {...handlers}
              initial={{ opacity: 0, y: still ? 0 : -8 }}
              animate={{ opacity: 1, y: 0, transition: enter }}
              exit={{ opacity: 0, transition: leave }}
            >
              {body(line)}
            </motion.div>
          </div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );

  return (
    <>
      <span ref={anchor} className="izy-bubble__anchor" aria-hidden="true" />
      <AnimatePresence>
        {inBand ? (
          <motion.div
            key="bandeau"
            className="izy-bubble izy-bubble--band"
            data-event={line.event}
            style={bandStyle}
            {...handlers}
            initial={{ opacity: 0, x: still ? 0 : 8 }}
            animate={{ opacity: 1, x: 0, transition: enter }}
            exit={{ opacity: 0, transition: leave }}
          >
            {body(line)}
          </motion.div>
        ) : null}
      </AnimatePresence>
      {topbar ? createPortal(shelf, topbar) : null}
    </>
  );
}
