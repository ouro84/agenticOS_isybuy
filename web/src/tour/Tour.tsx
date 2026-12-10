// Tour guidé du premier lancement (#226, D520 à D529 ; brief de design dans `.paul/phases/11-partage/226-grilling.md`).
//
// Monté une fois dans App ; ne rend rien tant que le tour ne tourne pas. Pour chaque arrêt : aller sur son écran, attendre
// que l'élément visé (`data-tour`) apparaisse (1,5 s au plus, le temps qu'un écran charge), le faire défiler au centre,
// puis découper le voile autour de lui, poser les quatre crochets et la carte. Élément absent ou vide : carte centrée,
// sans découpe, avec le texte `absent` (D524).
//
// Le calque prend tous les clics : la page ne réagit pas pendant le tour (D521) ; la molette fait toujours défiler la page,
// et la découpe la suit. Clavier, en capture sur `window` pour passer avant la palette : `→` et `Entrée` (sur la carte)
// avancent, `←` recule, `Échap` quitte (vaut « vu », D527), `Ctrl K` est retenu, `Tab` tourne dans la carte.
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { IzyFigure } from '../izy/IzyFigure.tsx';
import { navigate } from '../routes.ts';
import { cutout, NARROW_BELOW, placeCard } from './placement.ts';
import type { Box, CardPlacement, TargetRect } from './placement.ts';
import { TOUR_STEPS, tourTarget } from './steps.ts';
import { tourStore, useTour } from './tourState.ts';
import './tour.css';

/** Délai laissé à un écran pour afficher l'élément visé ; passé ce délai, l'arrêt s'affiche « absent ». */
const FIND_MS = 1500;
/** Après ce délai, l'élément est encore guetté à ce rythme : un écran lent le montre parfois plus tard. */
const LATE_LOOK_MS = 400;
/** En deçà, l'élément est vide (bloc sans contenu sur ce poste) : il compte comme absent. */
const MIN_SIZE = 4;

const reducedMotion = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

function findTarget(selector: string | null): HTMLElement | null {
  if (!selector) return null;
  const element = document.querySelector<HTMLElement>(selector);
  if (!element) return null;
  const rect = element.getBoundingClientRect();
  return rect.width >= MIN_SIZE && rect.height >= MIN_SIZE ? element : null;
}

const viewport = () => ({ width: document.documentElement.clientWidth, height: window.innerHeight });
/** Même seuil que la feuille de style, qui compte la barre de défilement. */
const narrowWindow = (): boolean => window.innerWidth < NARROW_BELOW;
/** Touches du tour : sans modificateur, pour laisser `Alt+←` (retour) et les autres raccourcis au navigateur. */
const plain = (event: KeyboardEvent): boolean => !event.altKey && !event.ctrlKey && !event.metaKey;

export function Tour() {
  const tour = useTour();
  // Fin du tour : le focus revient au titre de l'écran (passage de « en cours » à « fini », pas au démontage).
  const wasRunning = useRef(false);
  useEffect(() => {
    if (wasRunning.current && !tour.running) {
      requestAnimationFrame(() => document.querySelector<HTMLElement>('main h1[tabindex="-1"]')?.focus({ preventScroll: true }));
    }
    wasRunning.current = tour.running;
  }, [tour.running]);
  if (!tour.running || typeof document === 'undefined') return null;
  return createPortal(<TourLayer index={tour.step} />, document.body);
}

function TourLayer({ index }: { index: number }) {
  const step = TOUR_STEPS[index];
  const total = TOUR_STEPS.length;
  const last = index === total - 1;
  const titleId = useId();
  const textId = useId();
  const card = useRef<HTMLElement>(null);
  // Arrêt résolu : l'élément trouvé (ou null), pour l'arrêt `index` seulement.
  const [found, setFound] = useState<{ index: number; element: HTMLElement | null } | null>(null);
  // Relance de la recherche quand la cible quitte la page (écran remonté après chargement).
  const [attempt, setAttempt] = useState(0);
  const [rect, setRect] = useState<TargetRect | null>(null);
  const [placed, setPlaced] = useState<{ index: number; place: CardPlacement } | null>(null);
  const resolved = found?.index === index;
  const target = resolved ? found.element : null;

  // Aller sur l'écran de l'arrêt, puis chercher l'élément.
  useEffect(() => {
    if (location.pathname !== step.path) navigate(step.path);
    const selector = tourTarget(step);
    const started = performance.now();
    let frame = 0;
    let late: ReturnType<typeof setInterval> | undefined;
    const show = (element: HTMLElement): void => {
      element.scrollIntoView({ block: 'center', inline: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' });
      setFound({ index, element });
    };
    const look = (): void => {
      const element = findTarget(selector);
      if (element) return show(element);
      if (!selector) return setFound({ index, element: null });
      if (performance.now() - started <= FIND_MS) {
        frame = requestAnimationFrame(look);
        return;
      }
      // Pas encore là : l'arrêt se dit absent, et l'élément reste guetté tant que l'arrêt dure.
      setFound({ index, element: null });
      late = setInterval(() => {
        const element = findTarget(selector);
        if (!element) return;
        clearInterval(late);
        show(element);
      }, LATE_LOOK_MS);
    };
    frame = requestAnimationFrame(look);
    return () => {
      cancelAnimationFrame(frame);
      clearInterval(late);
    };
  }, [index, step, attempt]);

  // Mesurer la cible à chaque défilement, redimensionnement ou changement de taille.
  useEffect(() => {
    if (!target) {
      setRect(null);
      return;
    }
    let frame = 0;
    const measure = (): void => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (!target.isConnected) {
          setRect(null);
          setAttempt((n) => n + 1);
          return;
        }
        const r = target.getBoundingClientRect();
        // Même boîte : pas de nouvel état, la carte ne se recalcule pas à chaque image du défilement.
        setRect((prev) =>
          prev && prev.left === r.left && prev.top === r.top && prev.width === r.width && prev.height === r.height
            ? prev
            : { left: r.left, top: r.top, width: r.width, height: r.height, right: r.right, bottom: r.bottom },
        );
      });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(target);
    window.addEventListener('scroll', measure, true);
    window.addEventListener('resize', measure);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('scroll', measure, true);
      window.removeEventListener('resize', measure);
    };
  }, [target]);

  // Poser la carte une fois sa taille connue.
  useLayoutEffect(() => {
    // Cible trouvée mais pas encore mesurée : la carte attend, pour ne pas sauter du centre à sa place.
    if (!resolved || !card.current || (target && !rect)) return;
    const node = card.current;
    const compute = (): void =>
      setPlaced({ index, place: placeCard({ target: rect, viewport: viewport(), narrow: narrowWindow(), card: { width: node.offsetWidth, height: node.offsetHeight } }) });
    compute();
    window.addEventListener('resize', compute);
    return () => window.removeEventListener('resize', compute);
  }, [resolved, target, rect, index]);

  // Le focus va sur la carte à chaque arrêt, une fois posée (cachée, elle ne le prendrait pas) : le lecteur d'écran lit
  // son titre et son texte.
  const posed = placed?.index === index;
  useEffect(() => {
    if (posed) card.current?.focus({ preventScroll: true });
  }, [posed, index]);

  // Le focus ne quitte pas la carte : la palette fermée rend le focus à son ouvreur, un écran chargé à son titre ;
  // tous deux le reprendraient pendant le tour.
  useEffect(() => {
    const onFocus = (event: FocusEvent): void => {
      const node = card.current;
      if (node && event.target instanceof Node && !node.contains(event.target)) node.focus({ preventScroll: true });
    };
    document.addEventListener('focusin', onFocus, true);
    return () => document.removeEventListener('focusin', onFocus, true);
  }, []);

  // La page sous le voile est inerte : ni le lecteur d'écran ni le clavier n'y entrent (`aria-modal` ne le fait pas
  // seul). Le retour arrière du navigateur quitte le tour, noté vu : l'écran changerait sous la carte.
  useEffect(() => {
    const root = document.getElementById('root');
    root?.setAttribute('inert', '');
    const onPop = (): void => tourStore().skip();
    window.addEventListener('popstate', onPop);
    return () => {
      root?.removeAttribute('inert');
      window.removeEventListener('popstate', onPop);
    };
  }, []);

  const next = useCallback(() => tourStore().next(), []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const store = tourStore();
      // Touche tenue enfoncée : un seul pas, pour ne pas traverser le tour (et le marquer vu) sans le lire.
      const once = !event.repeat;
      if (event.key === 'Escape' && plain(event)) {
        if (once) store.skip();
      } else if (event.key === 'ArrowRight' && plain(event)) {
        if (once) store.next();
      } else if (event.key === 'ArrowLeft' && plain(event)) {
        if (once) store.previous();
      } else if (event.key === 'Enter' && plain(event) && (document.activeElement === card.current || event.repeat)) {
        if (once) store.next();
      }
      else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        // La palette attendra la fin du tour.
      } else if (event.key === 'Tab') {
        const node = card.current;
        if (!node) return;
        const items = [...node.querySelectorAll<HTMLElement>('button:not([disabled])')];
        if (items.length === 0) return;
        const first = items[0];
        const end = items[items.length - 1];
        const active = document.activeElement;
        if (!node.contains(active)) first.focus();
        else if (event.shiftKey && (active === first || active === node)) end.focus();
        else if (!event.shiftKey && active === end) first.focus();
        else return;
      } else return;
      event.preventDefault();
      event.stopPropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  const hole: Box | null = rect ? cutout(rect, viewport()) : null;
  const absent = resolved && !target;
  const place = placed?.index === index ? placed.place : null;
  const style = place && place.mode !== 'dock' ? { left: place.left, top: place.top } : undefined;

  return (
    <div className="tour" data-resolved={resolved ? '' : undefined}>
      {hole ? (
        <div className="tour__hole" key={`hole-${index}`} style={{ left: hole.left, top: hole.top, width: hole.width, height: hole.height }} aria-hidden="true">
          <span className="tour__corner" data-c="tl" />
          <span className="tour__corner" data-c="tr" />
          <span className="tour__corner" data-c="bl" />
          <span className="tour__corner" data-c="br" />
        </div>
      ) : (
        <div className="tour__veil" aria-hidden="true" />
      )}
      <section
        ref={card}
        className="panel panel--raised tour-card"
        data-tick="accent"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={textId}
        tabIndex={-1}
        data-mode={place?.mode ?? 'pending'}
        data-absent={absent ? '' : undefined}
        style={style}
        key={`card-${index}`}
      >
        <header className="tour-card__head">
          <h2 className="tour-card__title" id={titleId}>
            {step.title}
          </h2>
          <span className="tour-card__count num">
            {index + 1}
            <span aria-hidden="true"> / </span>
            <span className="visually-hidden"> sur </span>
            {total}
          </span>
        </header>
        <div className="tour-card__body" id={textId}>
          <div className="tour-card__izy">
            <IzyFigure state="calme" size="36px" className="tour-card__fig" />
            <p className="tour-card__said">{step.izy}</p>
          </div>
          <p className="tour-card__geste">{absent && step.absent ? step.absent : step.geste}</p>
        </div>
        <ol className="tour-card__gauge" aria-hidden="true">
          {TOUR_STEPS.map((s, i) => (
            <li key={s.id} className="tour-card__case" data-on={i <= index ? '' : undefined} data-now={i === index ? '' : undefined} />
          ))}
        </ol>
        <footer className="tour-card__foot">
          <button type="button" className="btn btn--ghost tour-card__skip" onClick={() => tourStore().skip()}>
            Passer le tour
          </button>
          <span className="tour-card__nav">
            <button type="button" className="btn" onClick={() => tourStore().previous()} disabled={index === 0}>
              Précédent
            </button>
            <button type="button" className="btn btn--primary" onClick={next}>
              {last ? 'Terminer' : 'Suivant'}
            </button>
          </span>
        </footer>
      </section>
    </div>
  );
}
