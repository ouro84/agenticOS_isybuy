// Thème clair ou sombre (DESIGN.md, « Barre haute » et « Palette Ctrl+K ») : un réglage de ce navigateur.
//
// Par défaut la page suit le système (`prefers-color-scheme`). Le bouton de la barre haute et la palette forcent
// l'autre thème ; la palette permet aussi de revenir au système. Le choix est gardé dans `localStorage`
// (`agenticos:theme`, valeur `light` ou `dark`), lu défensivement comme `prefs.ts` : stockage absent ou bloqué,
// la page suit le système et le choix tient pour la session.
//
// Deux attributs sur <html> :
//   - `data-theme="light|dark"` : seulement quand un thème est forcé ; tokens.css change alors `color-scheme` ;
//   - `data-scheme="light|dark"` : toujours, le thème effectif. Les feuilles de composant l'emploient pour une règle
//     propre au sombre (`:root[data-scheme='dark'] .x`), sans dupliquer le couple « média + attribut ».
//
// Exports : ThemeChoice, Scheme, THEME_KEY, getTheme(), getScheme(), subscribeTheme(listener), setTheme(choice),
// toggleTheme(), applyTheme() (à appeler au démarrage, avant le premier rendu).
import { useSyncExternalStore } from 'react';

export type Scheme = 'light' | 'dark';
/** `null` : suivre le système. */
export type ThemeChoice = Scheme | null;

export const THEME_KEY = 'agenticos:theme';

const DARK_QUERY = '(prefers-color-scheme: dark)';
const listeners = new Set<() => void>();

function readChoice(): ThemeChoice {
  try {
    const raw = globalThis.localStorage?.getItem(THEME_KEY);
    return raw === 'light' || raw === 'dark' ? raw : null;
  } catch {
    return null;
  }
}

let choice: ThemeChoice = readChoice();

function systemScheme(): Scheme {
  return typeof matchMedia === 'function' && matchMedia(DARK_QUERY).matches ? 'dark' : 'light';
}

let scheme: Scheme = choice ?? systemScheme();

export const getTheme = (): ThemeChoice => choice;
export const getScheme = (): Scheme => scheme;

/** Pose les deux attributs sur <html> d'après le choix et le système. */
export function applyTheme(): void {
  scheme = choice ?? systemScheme();
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (choice) root.dataset.theme = choice;
  else delete root.dataset.theme;
  root.dataset.scheme = scheme;
}

function emit(): void {
  applyTheme();
  for (const listener of listeners) listener();
}

export function subscribeTheme(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setTheme(next: ThemeChoice): void {
  choice = next;
  try {
    if (next) globalThis.localStorage?.setItem(THEME_KEY, next);
    else globalThis.localStorage?.removeItem(THEME_KEY);
  } catch {
    // Stockage bloqué : le choix tient pour cette session.
  }
  emit();
}

/** Passe au thème opposé du thème effectif. */
export const toggleTheme = (): void => setTheme(scheme === 'dark' ? 'light' : 'dark');

/** `{ choice, scheme }` à jour, pour un composant React. */
export function useTheme(): { choice: ThemeChoice; scheme: Scheme } {
  const current = useSyncExternalStore(subscribeTheme, () => choice, () => null);
  const effective = useSyncExternalStore(subscribeTheme, () => scheme, () => 'light' as Scheme);
  return { choice: current, scheme: effective };
}

// Le système change de thème pendant que la page suit le système : on le suit.
if (typeof matchMedia === 'function') {
  matchMedia(DARK_QUERY).addEventListener('change', () => {
    if (choice === null) emit();
  });
}
// Un autre onglet change le choix.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key !== THEME_KEY && event.key !== null) return;
    choice = readChoice();
    emit();
  });
}
