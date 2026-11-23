// Clignement d'iZy (DESIGN.md, « iZy » et « Motion »), rétabli le 23 novembre 2026 : un geste bref qui donne de la vie,
// pas une animation CSS en boucle.
//
// Une seule horloge pour tous les dessins : la miniature de la barre haute, le grand iZy de l'accueil et la carte du
// run s'y abonnent (`<IzyFigure blink>`) et clignent ensemble, sans minuteur en double. L'horloge ne tourne que tant
// qu'un dessin est abonné.
//
//   - au repos : une fois toutes les 12 à 30 s (intervalle tiré au hasard), yeux ramenés à 10 % de hauteur pendant
//     140 ms ; seulement onglet visible, bulle et menu d'iZy fermés (`setBlinkHeld`, posé par `Izy.tsx`). Le dessin ne
//     le joue que dans les états calme et au travail ;
//   - au début d'une réplique (`blinkTwice`, appelé par `Izy.tsx`) : un double clignement, dans tous les états sauf
//     hors ligne (yeux éteints) ;
//   - rien sous `prefers-reduced-motion: reduce`.
import { useSyncExternalStore } from 'react';

export const BLINK_MS = 140;
const BLINK_GAP_MS = 110;
const BLINK_MIN_MS = 12_000;
const BLINK_SPAN_MS = 18_000;

/** `idle` : clignement de repos ; `double` : double clignement d'une réplique ; null : yeux ouverts. */
export type BlinkKind = 'idle' | 'double' | null;

let closed: BlinkKind = null;
let held = false;
let next: ReturnType<typeof setTimeout> | undefined;
let gestures: ReturnType<typeof setTimeout>[] = [];
const listeners = new Set<() => void>();

const reducedMotion = (): boolean =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const visible = (): boolean => typeof document === 'undefined' || document.visibilityState === 'visible';

function set(kind: BlinkKind): void {
  if (closed === kind) return;
  closed = kind;
  for (const listener of listeners) listener();
}

function clearGestures(): void {
  for (const timer of gestures) clearTimeout(timer);
  gestures = [];
}

function stop(): void {
  clearTimeout(next);
  next = undefined;
  clearGestures();
  set(null);
}

/** Pose le prochain clignement de repos, si un dessin regarde et que rien ne le retient. */
function schedule(): void {
  clearTimeout(next);
  next = undefined;
  if (listeners.size === 0 || held) return;
  next = setTimeout(() => {
    if (visible() && !reducedMotion() && closed === null) {
      set('idle');
      gestures = [setTimeout(() => set(null), BLINK_MS)];
    }
    schedule();
  }, BLINK_MIN_MS + Math.random() * BLINK_SPAN_MS);
}

/** Bulle affichée ou menu ouvert : pas de clignement de repos. */
export function setBlinkHeld(value: boolean): void {
  if (held === value) return;
  held = value;
  if (held) {
    clearTimeout(next);
    next = undefined;
    if (closed === 'idle') {
      clearGestures();
      set(null);
    }
  } else {
    schedule();
  }
}

/** Double clignement au début d'une réplique. */
export function blinkTwice(): void {
  if (reducedMotion() || !visible()) return;
  clearGestures();
  set('double');
  gestures = [
    setTimeout(() => set(null), BLINK_MS),
    setTimeout(() => set('double'), BLINK_MS + BLINK_GAP_MS),
    setTimeout(() => set(null), BLINK_MS * 2 + BLINK_GAP_MS),
  ];
}

function subscribeBlink(listener: () => void): () => void {
  listeners.add(listener);
  if (listeners.size === 1) schedule();
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) stop();
  };
}

const getBlink = (): BlinkKind => closed;
const getOpen = (): BlinkKind => null;
const noSubscribe = (): (() => void) => () => undefined;

/** Clignement en cours pour un dessin ; `enabled` faux : jamais (aucun abonnement). */
export function useBlink(enabled: boolean): BlinkKind {
  return useSyncExternalStore(enabled ? subscribeBlink : noSubscribe, enabled ? getBlink : getOpen, getOpen);
}
