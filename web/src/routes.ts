// Routage minimal sans dépendance : `/` et `/runs/:id` (history.pushState + popstate).
import { useSyncExternalStore } from 'react';

export type Route = { name: 'home' } | { name: 'run'; id: string } | { name: 'not-found' };

export function parseRoute(pathname: string): Route {
  if (pathname === '/' || pathname === '') return { name: 'home' };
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

const snapshot = (): string => location.pathname;

export function useRoute(): Route {
  const pathname = useSyncExternalStore(subscribe, snapshot, () => '/');
  return parseRoute(pathname);
}
