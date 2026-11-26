// Squelettes de chargement (#78, D139, D141) : quand un squelette paraît et combien de temps il reste.
// Machine pure, sans React ni DOM : les minuteurs sont injectés pour la tester à horloge manuelle.

import type { LinkState } from './events.ts';

/** Rien ne s'affiche avant ce délai : une réponse rapide n'a jamais de squelette. */
export const SKELETON_DELAY_MS = 150;
/** Une fois visible, le squelette reste au moins ce temps : pas de clignotement. */
export const SKELETON_MIN_MS = 300;

export interface GateTimers {
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
}

export interface SkeletonGate {
  /** `waiting` : l'écran attend l'API pour la première fois (voir `isWaiting`). */
  update(waiting: boolean): void;
  /** Annule les minuteurs ; plus aucun appel de `onChange` ensuite. */
  dispose(): void;
}

/**
 * Appelle `onChange(true)` quand le squelette doit paraître (attente d'au moins 150 ms), `onChange(false)` quand il
 * doit partir (l'attente est finie et il est visible depuis 300 ms au moins). N'appelle rien tant que rien ne change.
 */
export function createSkeletonGate(onChange: (visible: boolean) => void, timers: GateTimers): SkeletonGate {
  let visible = false;
  let shownAt = 0;
  let delayTimer: unknown = null;
  let holdTimer: unknown = null;
  let disposed = false;

  const clear = (id: unknown): null => {
    if (id !== null) timers.clearTimeout(id);
    return null;
  };
  const set = (next: boolean): void => {
    if (disposed || visible === next) return;
    visible = next;
    onChange(next);
  };

  return {
    update(waiting) {
      if (disposed) return;
      if (waiting) {
        // On attend de nouveau pendant le maintien : le squelette reste, sans clignoter.
        holdTimer = clear(holdTimer);
        if (!visible && delayTimer === null) {
          delayTimer = timers.setTimeout(() => {
            delayTimer = null;
            shownAt = timers.now();
            set(true);
          }, SKELETON_DELAY_MS);
        }
        return;
      }
      delayTimer = clear(delayTimer);
      if (!visible || holdTimer !== null) return;
      const left = SKELETON_MIN_MS - (timers.now() - shownAt);
      if (left <= 0) {
        set(false);
      } else {
        holdTimer = timers.setTimeout(() => {
          holdTimer = null;
          set(false);
        }, left);
      }
    },
    dispose() {
      disposed = true;
      delayTimer = clear(delayTimer);
      holdTimer = clear(holdTimer);
    },
  };
}

/**
 * Le premier chargement attend l'API : en cours, aucune donnée, aucune erreur (l'erreur de l'écran remplace le
 * squelette, D140), lien pas hors ligne (l'état hors ligne suffit, D141). Un rechargement garde l'ancienne vue.
 */
export const isWaiting = (loading: boolean, data: unknown, error: unknown, link: LinkState): boolean =>
  loading && !data && !error && link !== 'offline';

/**
 * Le contenu arrive en fondu seulement quand un squelette était visible et vient de partir, hors mouvement réduit.
 * Décidé pendant le rendu qui monte le contenu (jamais après coup : le contenu serait monté deux fois).
 */
export const fadesOnExit = (wasVisible: boolean, visible: boolean, reducedMotion: boolean): boolean => wasVisible && !visible && !reducedMotion;
