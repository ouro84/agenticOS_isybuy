// État d'ouverture de la palette Ctrl+K : un petit magasin de module, pour que le bouton de l'en-tête
// et le raccourci clavier pilotent la même palette sans passer par un contexte.
import { useSyncExternalStore } from 'react';

let opened = false;
/** Élément qui avait le focus à l'ouverture : Radix n'a pas de déclencheur à qui le rendre, on le garde ici. */
let origin: HTMLElement | null = null;
const listeners = new Set<() => void>();

function set(next: boolean): void {
  if (opened === next) return;
  if (next) origin = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  opened = next;
  for (const listener of listeners) listener();
}

export const openPalette = (): void => set(true);
export const closePalette = (): void => set(false);
export const togglePalette = (): void => set(!opened);

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Rend le focus à l'élément d'origine s'il est toujours dans la page. */
export function restoreOriginFocus(): void {
  if (origin?.isConnected) origin.focus({ preventScroll: true });
  origin = null;
}

export const usePaletteOpen = (): boolean => useSyncExternalStore(subscribe, () => opened, () => false);

/** Libellé du raccourci selon la plateforme : « Ctrl K » ou « ⌘K ». */
export function shortcutHint(): { keys: string[]; label: string } {
  const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.userAgent);
  return mac ? { keys: ['⌘', 'K'], label: 'Cmd+K' } : { keys: ['Ctrl', 'K'], label: 'Ctrl+K' };
}
