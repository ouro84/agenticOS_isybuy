// Routage minimal sans dépendance (navigation à quatre onglets, ADR-0058) : `/` (Accueil), `/actions` (Lancer : liste des
// actions) et `/actions/:id` (formulaire de lancement), `/runs` (liste des runs, avec query string) et `/runs/:id`, `/sujets`.
// Anciennes adresses gardées pour les liens déjà écrits (toasts, CR, favoris) : `/historique` mène à `/runs` (même query
// string), `/dashboard` à `/`, `/decider` au filtre « À décider » de Runs (`/runs?view=a-decider`, `?run=` gardé).
import { useSyncExternalStore } from 'react';
import { decidePath } from './decideModel.ts';
import { isUserScroll, planRestore, readScrollY, withScrollY } from './scrollRestore.ts';

export type Route =
  | { name: 'home' }
  | { name: 'runs' }
  | { name: 'run'; id: string }
  | { name: 'actions' }
  | { name: 'action'; id: string }
  | { name: 'subjects' }
  | { name: 'subject'; id: string }
  | { name: 'subject-followup'; id: string; version: string | null }
  | { name: 'quality'; action: string | null }
  /** Ancienne adresse : l'écran remplace l'URL par `to` (sans entrée d'historique en plus) et n'affiche rien d'ici là. */
  | { name: 'redirect'; to: string }
  | { name: 'not-found' };

/** Écran Runs (onglet Runs, ADR-0058) : la liste des runs, et la file de décision sous `view=a-decider`. */
export const HISTORY_PATH = '/runs';
/** Ancienne adresse de la liste des runs, redirigée vers `HISTORY_PATH` avec sa query string. */
export const LEGACY_HISTORY_PATH = '/historique';
/** Ancien accueil (#48, D332), fondu dans l'Accueil (ADR-0058) : redirigé vers `/`. */
export const LEGACY_DASHBOARD_PATH = '/dashboard';
/** Ancien écran Décider (ADR-0038), devenu le filtre « À décider » de Runs : redirigé vers `decidePath`, `?run=` gardé. */
const LEGACY_DECIDE_PATH = '/decider';
export const ACTIONS_PATH = '/actions';
export const SUBJECTS_PATH = '/sujets';
export const QUALITY_PATH = '/qualite';

function segment(raw: string): string | null {
  try {
    return decodeURIComponent(raw);
  } catch {
    return null;
  }
}

/** Valeur de `?<key>=<id>` ; null sans paramètre, vide ou mal encodé (l'écran s'ouvre alors sans élément visé). */
function paramFromSearch(search: string, key: string): string | null {
  const query = search.startsWith('?') ? search.slice(1) : search;
  for (const pair of query.split('&')) {
    const eq = pair.indexOf('=');
    if ((eq < 0 ? pair : pair.slice(0, eq)) !== key) continue;
    const id = eq < 0 ? '' : segment(pair.slice(eq + 1).replace(/\+/g, ' '));
    return id === null || id === '' ? null : id;
  }
  return null;
}

/** Id du run de `?run=<id>`. */
export const runFromSearch = (search: string): string | null => paramFromSearch(search, 'run');

/**
 * `pathname` peut porter sa query string (`/decider?run=x`, la clé de `useLocationKey`) ou la recevoir à part (`search`).
 * Seules les routes `quality` (`action`), `subject-followup` (`livraison`) et les redirections de `/decider` (`run`) et de
 * `/historique` (gardée entière) la lisent ; l'écran Runs lit la sienne lui-même (filters.ts).
 */
export function parseRoute(pathname: string, search = ''): Route {
  const cut = pathname.indexOf('?');
  if (cut >= 0) {
    search = search || pathname.slice(cut);
    pathname = pathname.slice(0, cut);
  }
  if (pathname === LEGACY_DECIDE_PATH || pathname === `${LEGACY_DECIDE_PATH}/`) return { name: 'redirect', to: decidePath(runFromSearch(search) ?? undefined) };
  if (pathname === QUALITY_PATH || pathname === `${QUALITY_PATH}/`) return { name: 'quality', action: paramFromSearch(search, 'action') };
  if (pathname === '/' || pathname === '') return { name: 'home' };
  if (pathname === LEGACY_DASHBOARD_PATH || pathname === `${LEGACY_DASHBOARD_PATH}/`) return { name: 'redirect', to: homePath() };
  if (pathname === LEGACY_HISTORY_PATH || pathname === `${LEGACY_HISTORY_PATH}/`) return { name: 'redirect', to: historyPath(search) };
  if (pathname === HISTORY_PATH || pathname === `${HISTORY_PATH}/`) return { name: 'runs' };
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
  const followup = /^\/sujets\/([^/]+)\/suivi\/?$/.exec(pathname);
  if (followup?.[1]) {
    const id = segment(followup[1]);
    return id === null ? { name: 'not-found' } : { name: 'subject-followup', id, version: paramFromSearch(search, 'livraison') };
  }
  const subject = /^\/sujets\/([^/]+)\/?$/.exec(pathname);
  if (subject?.[1]) {
    const id = segment(subject[1]);
    return id === null ? { name: 'not-found' } : { name: 'subject', id };
  }
  return { name: 'not-found' };
}

export function homePath(): string {
  return '/';
}
/** @deprecated Le Dashboard est fondu dans l'Accueil (ADR-0058) : mène à `/`. Écrire `homePath()`. */
export const dashboardPath = (): string => homePath();
/** `/runs`, avec la query string des filtres de la liste (`?status=…`, voir `filters.ts`) quand on en passe une. */
export function historyPath(search = ''): string {
  return `${HISTORY_PATH}${search}`;
}
/** Même chemin que `historyPath`, sous le nom de l'onglet. */
export const runsPath = (search = ''): string => historyPath(search);
export const runPath = (id: string): string => `/runs/${encodeURIComponent(id)}`;
export const actionsPath = (): string => ACTIONS_PATH;
/** `/qualite`, avec `?action=<id>` pour ouvrir l'écran sur cette action dépliée. */
export const qualityPath = (action?: string): string => (action ? `${QUALITY_PATH}?action=${encodeURIComponent(action)}` : QUALITY_PATH);
export const actionPath = (id: string): string => `${ACTIONS_PATH}/${encodeURIComponent(id)}`;

/** `/sujets`, avec la query string des filtres de la liste (`?statut=…`, voir `subjectFilters.ts`) quand on en passe une. */
export const subjectsPath = (search = ''): string => `${SUBJECTS_PATH}${search}`;
export const subjectPath = (id: string): string => `${SUBJECTS_PATH}/${encodeURIComponent(id)}`;
/** `/sujets/<id>/suivi` (#159), avec `?livraison=<id de version>` pour ouvrir une livraison précise. */
export const subjectFollowupPath = (id: string, version?: string): string =>
  `${subjectPath(id)}/suivi${version ? `?livraison=${encodeURIComponent(version)}` : ''}`;

const NAV_EVENT = 'agenticos:navigate';

/** Rend vrai quand l'URL a changé (faux : déjà sur cette page, rien ne s'est passé). */
export function navigate(path: string): boolean {
  if (path === location.pathname + location.search) return false;
  const wasRestoring = restoring;
  cancelRestore();
  // La position de la page quittée reste dans son entrée, pour le retour arrière ; pas pendant une
  // restauration inachevée : la position partielle (souvent 0) écraserait la cible.
  if (wasRestoring) clearTimeout(saveTimer);
  else saveScrollNow();
  history.pushState(null, '', path);
  window.dispatchEvent(new Event(NAV_EVENT));
  window.scrollTo(0, 0);
  return true;
}

/** Remplace l'adresse sans nouvelle entrée d'historique (un lien profond traité) ; l'écran relit la route. */
export function replaceRoute(path: string): void {
  if (path === location.pathname + location.search) return;
  history.replaceState(history.state, '', path);
  window.dispatchEvent(new Event(NAV_EVENT));
}

// --- défilement rendu au retour arrière (#101, D178) ---------------------------------------------
// `scrollY` est écrit dans `history.state` de l'entrée courante (état existant conservé) ; au `popstate`,
// on le rend une fois la page assez haute (contenu chargé après le squelette), abandon au bout de 2 s ou
// si l'utilisateur défile. Saut direct, jamais animé. Logique pure : `scrollRestore.ts`.

const SCROLL_SAVE_DEBOUNCE_MS = 150;
let saveTimer: ReturnType<typeof setTimeout> | undefined;
let restoreFrame = 0;
let restoring = false;
let removeUser: (() => void) | undefined;

function saveScrollNow(): void {
  clearTimeout(saveTimer);
  saveTimer = undefined;
  if (restoring) return; // la page n'a pas encore sa hauteur : ne pas écraser la cible avec un 0
  history.replaceState(withScrollY(history.state, Math.max(0, Math.round(window.scrollY))), '');
}

function cancelRestore(): void {
  if (restoreFrame !== 0) cancelAnimationFrame(restoreFrame);
  restoreFrame = 0;
  restoring = false;
  removeUser?.();
  removeUser = undefined;
}

function jumpTo(y: number): void {
  window.scrollTo({ top: y, left: 0, behavior: 'instant' });
}

function restoreFromState(): void {
  cancelRestore();
  clearTimeout(saveTimer); // un enregistrement en attente écrirait la position de l'autre page dans cette entrée
  saveTimer = undefined;
  const target = readScrollY(history.state);
  if (target === null) return;
  restoring = true;
  let userMoved = false;
  const onUser = (event: Event): void => {
    if (event.type === 'wheel' && !isUserScroll(event as WheelEvent)) return; // balayage « Précédent » du pavé tactile
    userMoved = true;
  };
  const events = ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const;
  for (const name of events) window.addEventListener(name, onUser, { passive: true });
  removeUser = () => {
    for (const name of events) window.removeEventListener(name, onUser);
  };
  const startedAt = performance.now();
  const step = (): void => {
    const doc = document.documentElement;
    const plan = planRestore(target, { scrollHeight: doc.scrollHeight, viewport: window.innerHeight }, performance.now() - startedAt, userMoved);
    if (plan === 'wait') {
      restoreFrame = requestAnimationFrame(step);
      return;
    }
    restoreFrame = 0;
    restoring = false;
    removeUser?.();
    removeUser = undefined;
    if (plan === 'apply') jumpTo(target);
    else if (!userMoved) jumpTo(Math.max(0, doc.scrollHeight - window.innerHeight)); // délai écoulé : le maximum possible
  };
  restoreFrame = requestAnimationFrame(step);
}

// Posés une fois à l'import, côté navigateur seulement (jamais pendant les tests, qui n'ont pas de `window`).
if (typeof window !== 'undefined' && typeof history !== 'undefined') {
  history.scrollRestoration = 'manual'; // le navigateur restaurerait trop tôt, avant les données
  window.addEventListener(
    'scroll',
    () => {
      if (restoring) return;
      clearTimeout(saveTimer);
      saveTimer = setTimeout(saveScrollNow, SCROLL_SAVE_DEBOUNCE_MS);
    },
    { passive: true },
  );
  window.addEventListener('popstate', restoreFromState);
  restoreFromState(); // rechargement : avec 'manual', le navigateur ne restaure plus rien lui-même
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
const snapshot = (): string => {
  const name = parseRoute(location.pathname).name;
  return name === 'runs' || name === 'redirect' || name === 'quality' || name === 'subject-followup'
    ? location.pathname + location.search
    : location.pathname;
};

/** L'onglet « Lancer » reste allumé sur la fiche d'une action et sur l'écran Qualité, qui s'ouvre depuis elles (D211). */
export const isActionsTab = (route: Route): boolean => route.name === 'actions' || route.name === 'action' || route.name === 'quality';

/** L'onglet « Runs » reste allumé sur un run ; « À décider » est un filtre de la liste (`/runs?view=a-decider`, ADR-0058). */
export const isRunsTab = (route: Route): boolean => route.name === 'runs' || route.name === 'run';

/** L'onglet « Sujets » reste allumé sur la fiche d'un sujet et sur son écran de suivi. */
export const isSubjectsTab = (route: Route): boolean => route.name === 'subjects' || route.name === 'subject' || route.name === 'subject-followup';

export function useLocationKey(): string {
  return useSyncExternalStore(subscribe, snapshot, () => '/');
}

export function useRoute(): Route {
  const key = useLocationKey();
  return parseRoute(key);
}
