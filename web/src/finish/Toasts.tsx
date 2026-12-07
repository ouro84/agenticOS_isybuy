// Pile de toasts de fin de run (M4, lot H2 ; restylé « Le QG d'iZy », DESIGN.md, « Toasts ») : coin bas droit,
// 520 px au plus, trois au plus, le plus récent en haut (la pile est retournée en CSS). Règles et décisions dans
// `useFinish.ts` (durées, regroupement « + n autres »), inchangées.
//
// - Toast compact : iZy 40 px dans l'état de l'événement, pastille et titre sur une ligne, cause ou méta sur une
//   ligne, bouton d'action (« Ouvrir le CR », « Décider », « Voir les CR à relire ») et fermeture (cible de 32 px).
// - Le survol ou le focus clavier dans la pile suspend la disparition de tous les toasts ; elle reprend là où elle en était.
// - Région `role="status"` (`aria-live="polite"`), y compris pour une panne : pas d'alerte qui interrompt une lecture
//   (décision d'Arnaud du 23 novembre 2026, DESIGN.md « Toasts »).
// - Raccourcis : `Alt+O` ouvre le dernier toast ; `Échap` ferme le toast qui a le focus.
// - Mouvement : entrée (24 px vers le haut, 350 ms), sortie (300 ms) ; Motion retire les déplacements sous
//   `prefers-reduced-motion` (`MotionConfig reducedMotion="user"` dans App.tsx), le fondu reste.
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import type { FocusEvent, KeyboardEvent as ReactKeyboardEvent, MouseEvent } from 'react';
import { useInbox } from '../inbox.tsx';
import { navigate } from '../routes.ts';
import { CloseIcon } from '../components/Icons.tsx';
import { StatusBadge } from '../components/StatusBadge.tsx';
import { IzyFigure } from '../izy/IzyFigure.tsx';
import type { IzyState } from '../izy/IzyFigure.tsx';
import type { RunStatus } from '../api.ts';
import { useFinish } from './useFinish.ts';
import type { Toast } from './useFinish.ts';
import './toast.css';

const ENTER = { duration: 0.35, ease: [0.2, 0.8, 0.2, 1] } as const;
const EXIT = { duration: 0.3, ease: 'easeIn' } as const;
const SLIDE = { type: 'spring', stiffness: 380, damping: 34 } as const;

/** État d'iZy pour l'événement d'un toast : content pour OK, attentif pour A_VALIDER, inquiet pour une panne, calme sinon. */
function izyFor(status: RunStatus | null): IzyState {
  if (status === 'OK') return 'content';
  if (status === 'A_VALIDER' || status === 'A_REPONDRE') return 'a_valider';
  if (status === 'PANNE' || status === 'ECHEC' || status === 'TIMEOUT') return 'inquiet';
  return 'calme';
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
      initial={{ opacity: 0, y: 24 }}
      animate={{ opacity: 1, y: 0, transition: { opacity: ENTER, y: ENTER, layout: SLIDE } }}
      exit={{ opacity: 0, y: 24, transition: EXIT }}
      transition={{ layout: SLIDE }}
    >
      <IzyFigure state={izyFor(toast.status)} size="var(--izy-size-toast)" />
      <div className="toast__body">
        <p className="toast__head">
          {toast.status !== null ? <StatusBadge status={toast.status} /> : null}
          <b className="toast__title">{toast.title}</b>
        </p>
        {toast.meta !== '' ? (
          <p className="toast__meta" data-resume={toast.metaIsResume ? '' : undefined} title={toast.metaIsResume ? toast.meta : undefined}>
            {toast.meta}
          </p>
        ) : null}
      </div>
      <div className="toast__actions">
        <a className="btn btn--sm toast__cta" href={toast.href} onClick={(event) => onOpen(toast, event)}>
          {toast.cta}
        </a>
        <button type="button" className="btn btn--sm btn--ghost btn--icon toast__close" aria-label={`Fermer : ${toast.title}`} onClick={() => onClose(toast.id)}>
          <CloseIcon />
        </button>
      </div>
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
      next?.querySelector<HTMLElement>('.toast__cta')?.focus();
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
