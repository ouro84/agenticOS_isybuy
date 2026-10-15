// Routage minimal sans dépendance : `/` (boîte), `/historique` (avec query string) et `/runs/:id`.
import { useSyncExternalStore } from 'react';

export type Route = { name: 'home' } | { name: 'history' } | { name: 'run'; id: string } | { name: 'not-found' };

export const HISTORY_PATH = '/historique';

export function parseRoute(pathname: string): Route {
  if (pathname === '/' || pathname === '') return { name: 'home' };
  if (pathname === HISTORY_PATH || pathname === `${HISTORY_PATH}/`) return { name: 'history' };
  const match = /^\/runs\/([^/]+)\/?$/.exec(pathname);
  if (match?.[1]) {
    try {
      return { name: 'run', id: decodeURIComponent(match[1]) };
    } catch {
      return { name: 'not-found' };
    }
  }
  return { name: 'not-found' };
}

export const homePath = (): string => '/';
export const historyPath = (search = ''): string => `${HISTORY_PATH}${search}`;
export const runPath = (id: string): string => `/runs/${encodeURIComponent(id)}`;

const NAV_EVENT = 'agenticos:navigate';

export function navigate(path: string): void {
  if (path === location.pathname + location.search) return;
  history.pushState(null, '', path);
  window.dispatchEvent(new Event(NAV_EVENT));
  window.scrollTo(0, 0);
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
