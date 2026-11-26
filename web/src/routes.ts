// Routage minimal sans dépendance : `/` (boîte), `/historique` (avec query string), `/runs/:id`,
// `/actions` (liste des actions lançables) et `/actions/:id` (formulaire de lancement).
import { useSyncExternalStore } from 'react';

export type Route =
  | { name: 'home' }
  | { name: 'history' }
  | { name: 'run'; id: string }
  | { name: 'actions' }
  | { name: 'action'; id: string }
  | { name: 'subjects' }
  | { name: 'subject'; id: string }
  | { name: 'not-found' };

export const HISTORY_PATH = '/historique';
export const ACTIONS_PATH = '/actions';
export const SUBJECTS_PATH = '/sujets';

function segment(raw: string): string | null {
  try {
    return decodeURIComponent(raw);
  } catch {
    return null;
  }
}

export function parseRoute(pathname: string): Route {
  if (pathname === '/' || pathname === '') return { name: 'home' };
  if (pathname === HISTORY_PATH || pathname === `${HISTORY_PATH}/`) return { name: 'history' };
  if (pathname === ACTIONS_PATH || pathname === `${ACTIONS_PATH}/`) return { name: 'actions' };
  if (pathname === SUBJECTS_PATH || pathname === `${SUBJECTS_PATH}/`) return { name: 'subjects' };
  const run = /^\/runs\/([^/]+)\/?$/.exec(pathname);
  if (run?.[1]) {
    const id = segment(run[1]);
    return id === null ? { name: 'not-found' } : { name: 'run', id };
  }
  const action = /^\/actions\/([^/]+)\/?$/.exec(pathname);
  if (action?.[1]) {
    const id = segment(action[1]);
    return id === null ? { name: 'not-found' } : { name: 'action', id };
  }
  const subject = /^\/sujets\/([^/]+)\/?$/.exec(pathname);
  if (subject?.[1]) {
    const id = segment(subject[1]);
    return id === null ? { name: 'not-found' } : { name: 'subject', id };
  }
  return { name: 'not-found' };
}

export const homePath = (): string => '/';
export const historyPath = (search = ''): string => `${HISTORY_PATH}${search}`;
export const runPath = (id: string): string => `/runs/${encodeURIComponent(id)}`;
export const actionsPath = (): string => ACTIONS_PATH;
export const actionPath = (id: string): string => `${ACTIONS_PATH}/${encodeURIComponent(id)}`;

/** `/sujets`, avec la query string des filtres de la liste (`?statut=…`, voir `subjectFilters.ts`) quand on en passe une. */
export const subjectsPath = (search = ''): string => `${SUBJECTS_PATH}${search}`;
export const subjectPath = (id: string): string => `${SUBJECTS_PATH}/${encodeURIComponent(id)}`;

const NAV_EVENT = 'agenticos:navigate';

/** Rend vrai quand l'URL a changé (faux : déjà sur cette page, rien ne s'est passé). */
export function navigate(path: string): boolean {
  if (path === location.pathname + location.search) return false;
  history.pushState(null, '', path);
  window.dispatchEvent(new Event(NAV_EVENT));
  window.scrollTo(0, 0);
  return true;
}

// --- focus du titre de l'écran atteint -------------------------------------------------------
// Après un lancement ou une ouverture depuis la palette, l'écran d'arrivée n'est pas toujours monté
// (le détail d'un run attend sa réponse) : on pose une demande, que le premier titre d'écran monté honore.

const TITLE_FOCUS_WINDOW_MS = 5_000;
let titleFocusAskedAt = 0;

/** Le prochain titre d'écran monté (dans les 5 s) prend le focus. */
export function requestTitleFocus(): void {
  titleFocusAskedAt = Date.now();
}

/**
 * Ref à poser sur le `<h1>` de chaque écran, avec `tabIndex={-1}` : fournit la cible du focus après navigation.
 * Fonction de module (identité stable) : React ne la rappelle qu'au montage et au démontage du titre.
 */
export function screenTitleRef(element: HTMLElement | null): void {
  if (element === null || titleFocusAskedAt === 0) return;
  const fresh = Date.now() - titleFocusAskedAt < TITLE_FOCUS_WINDOW_MS;
  titleFocusAskedAt = 0;
  if (fresh) element.focus({ preventScroll: true });
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener('popstate', onChange);
  window.addEventListener(NAV_EVENT, onChange);
  return () => {
    window.removeEventListener('popstate', onChange);
    window.removeEventListener(NAV_EVENT, onChange);
  };
}

/**
 * Instantané de la route : le chemin, plus la query string sur l'historique, pour qu'un
 * changement de filtres par lien interne ou par précédent/suivant redéclenche le rendu.
 */
const snapshot = (): string =>
  parseRoute(location.pathname).name === 'history' ? location.pathname + location.search : location.pathname;

export function useLocationKey(): string {
  return useSyncExternalStore(subscribe, snapshot, () => '/');
}

export function useRoute(): Route {
  const key = useLocationKey();
  return parseRoute(key.split('?')[0] ?? '/');
}
