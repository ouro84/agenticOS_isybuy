// Pile de toasts de fin de run (M4, lot H2) : coin bas droit, trois au plus, le plus récent en bas.
// Anatomie dans DESIGN.md (« Toast de fin de run »), règles dans le plan M4 (section 2) ; décisions dans `useFinish.ts`.
//
// - Le toast entier est un lien vers le run (ou la boîte) ; le bouton de fermeture est séparé, cible de 32 px.
// - Le survol ou le focus clavier dans la pile suspend la disparition de tous les toasts ; elle reprend là où elle en était.
// - Région `role="status"` (`aria-live="polite"`), y compris pour une panne : pas d'alerte qui interrompt une lecture.
// - Raccourcis : `Alt+O` ouvre le dernier toast ; `Échap` ferme le toast qui a le focus.
// - Mouvement : « entrer » (200 ms), « sortir » (120 ms), « glisser » (ressort) ; Motion retire les déplacements
//   sous `prefers-reduced-motion` (`MotionConfig reducedMotion="user"` dans App.tsx), l'opacité reste.
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import type { FocusEvent, KeyboardEvent as ReactKeyboardEvent, MouseEvent } from 'react';
import { useInbox } from '../inbox.tsx';
import { navigate } from '../routes.ts';
import { StatusBadge } from '../components/StatusBadge.tsx';
import { useFinish } from './useFinish.ts';
import type { Toast } from './useFinish.ts';
import './toast.css';

const ENTER = { duration: 0.2, ease: [0.16, 1, 0.3, 1] } as const;
const EXIT = { duration: 0.12, ease: [0.16, 1, 0.3, 1] } as const;
const SLIDE = { type: 'spring', stiffness: 380, damping: 34 } as const;

function CloseIcon() {
  return (
    <svg className="toast__close-icon" viewBox="0 0 12 12" aria-hidden="true" focusable="false">
      <path d="M2.5 2.5l7 7M9.5 2.5l-7 7" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

interface ToastItemProps {
  toast: Toast;
  paused: boolean;
  onExpire: (id: string) => void;
  onClose: (id: string) => void;
  onOpen: (toast: Toast, event: MouseEvent<HTMLAnchorElement>) => void;
}

function ToastItem({ toast, paused, onExpire, onClose, onOpen }: ToastItemProps) {
  // Temps restant : consommé seulement hors pause ; remis à la durée entière quand le toast est mis à jour sur place.
  const remaining = useRef(toast.durationMs);
  const stamp = useRef(toast.stamp);
  if (stamp.current !== toast.stamp) {
    stamp.current = toast.stamp;
    remaining.current = toast.durationMs;
  }
  useEffect(() => {
    if (paused) return;
    const startedAt = Date.now();
    const timer = setTimeout(() => onExpire(toast.id), remaining.current);
    return () => {
      clearTimeout(timer);
      remaining.current = Math.max(0, remaining.current - (Date.now() - startedAt));
    };
  }, [paused, toast.id, toast.stamp, onExpire]);

  return (
    <motion.li
      className="toast"
      data-status={toast.status ?? undefined}
      data-kind={toast.kind}
      data-toast={toast.id}
      layout="position"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0, transition: { opacity: ENTER, y: ENTER, layout: SLIDE } }}
      exit={{ opacity: 0, transition: EXIT }}
      transition={{ layout: SLIDE }}
    >
      <a className="toast__body" href={toast.href} onClick={(event) => onOpen(toast, event)}>
        {toast.status !== null ? <StatusBadge status={toast.status} still /> : null}
        <span className="toast__title">{toast.title}</span>
        {toast.meta !== '' ? <span className="toast__meta">{toast.meta}</span> : null}
        <span className="toast__cta">{toast.cta}</span>
      </a>
      <button type="button" className="toast__close" aria-label={`Fermer : ${toast.title}`} onClick={() => onClose(toast.id)}>
        <CloseIcon />
      </button>
    </motion.li>
  );
}

export function Toasts() {
  const { state } = useInbox();
  const { toasts, dismiss } = useFinish(state.data);
  const region = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState(false);
  const [focusWithin, setFocusWithin] = useState(false);
  const toastsRef = useRef(toasts);
  toastsRef.current = toasts;

  // Fermer depuis le clavier ne doit pas perdre le focus : il passe au toast voisin, s'il y en a un.
  const close = (id: string): void => {
    const root = region.current;
    if (root !== null && root.contains(document.activeElement)) {
      const links = Array.from(root.querySelectorAll<HTMLElement>('.toast'));
      const index = links.findIndex((li) => li.contains(document.activeElement));
      const next = links[index + 1] ?? links[index - 1];
      next?.querySelector<HTMLElement>('.toast__body')?.focus();
    }
    dismiss(id);
  };
  const closeRef = useRef(close);
  closeRef.current = close;

  const open = (toast: Toast, event: MouseEvent<HTMLAnchorElement>): void => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    dismiss(toast.id);
    navigate(toast.href);
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.altKey && !event.ctrlKey && !event.metaKey && event.key.toLowerCase() === 'o') {
        const last = toastsRef.current[toastsRef.current.length - 1];
        if (last === undefined) return;
        event.preventDefault();
        dismiss(last.id);
        navigate(last.href);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dismiss]);

  const onKeyDown = (event: ReactKeyboardEvent): void => {
    if (event.key !== 'Escape') return;
    const id = (event.target as HTMLElement).closest<HTMLElement>('.toast')?.dataset.toast;
    if (id === undefined) return;
    event.preventDefault();
    closeRef.current(id);
  };

  const onBlur = (event: FocusEvent<HTMLDivElement>): void => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocusWithin(false);
  };

  return (
    <div
      ref={region}
      className="toasts"
      role="status"
      aria-live="polite"
      aria-relevant="additions"
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onFocus={() => setFocusWithin(true)}
      onBlur={onBlur}
      onKeyDown={onKeyDown}
    >
      <ul className="toasts__list">
        <AnimatePresence initial={false} mode="popLayout">
          {toasts.map((toast) => (
            <ToastItem key={toast.id} toast={toast} paused={hover || focusWithin} onExpire={dismiss} onClose={close} onOpen={open} />
          ))}
        </AnimatePresence>
      </ul>
    </div>
  );
}
