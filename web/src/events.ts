// Flux d'événements du serveur (GET /api/events) : module singleton, un seul EventSource par onglet.
//
// Les écrans ne créent jamais de connexion : ils s'abonnent au bus (`subscribe`) et déclarent les runs dont
// ils veulent les étapes (`watch`). Les deux fonctionnent par compteur de références ; la connexion se
// recalcule 50 ms après le dernier changement, ce qui absorbe le double montage de StrictMode et les
// changements de route (démontage de l'ancien écran, montage du suivant). Le `watch` change : on ferme puis
// on rouvre le flux avec les ids suivis.
//
// Panne : `onerror` lance une interrogation de repli (un événement `tick` toutes les 10 s) ; si l'EventSource
// est CLOSED (réponse HTTP en erreur, 503), il est recréé après 2 s, 5 s, 10 s, puis toutes les 30 s. Le
// `hello` arrête l'interrogation et remet l'attente à zéro. Onglet caché depuis 30 s : flux fermé ; retour
// visible : flux rouvert. Exception (D9) : tant que la préférence « son actif » est vraie (`prefs.ts`), le flux reste
// ouvert en arrière-plan, pour que la fin d'un run long s'entende pendant qu'on est ailleurs ; elle change onglet
// caché : le flux se rouvre ou la minuterie de 30 s repart aussitôt.
import type { RunSummary, StepsMessage } from './api.ts';
import { getPrefs, subscribePrefs } from './prefs.ts';

export type BusEvent =
  | { type: 'hello'; resync: boolean }
  | { type: 'run'; id: string; run: RunSummary }
  | { type: 'removed'; id: string }
  | { type: 'rescan' }
  | { type: 'steps'; msg: StepsMessage }
  | { type: 'end'; id: string }
  /** `persona.yaml` a changé sur le serveur : le client relit /api/persona (pas de rechargement des listes). */
  | { type: 'persona' }
  /** `autonomie.json` a changé (réglage du dashboard ou `agenticos autonomie` en CLI) : la pastille et le bandeau se relisent. */
  | { type: 'autonomy' }
  /** `fournisseurs.json` a changé (accord du dashboard ou `agenticos fournisseur` en CLI) : l'écran Actions se relit (#11). */
  | { type: 'providers' }
  /** Repli hors connexion : l'abonné relit sa requête courante. */
  | { type: 'tick' };

export type Listener = (event: BusEvent) => void;

/** Événements qui font relire une liste (runs, sujets, santé…) : partagés par les lectures en direct. */
export const listChanged = (event: BusEvent): boolean =>
  event.type === 'hello' ||
  event.type === 'tick' ||
  event.type === 'run' ||
  event.type === 'removed' ||
  event.type === 'end' ||
  event.type === 'rescan';
export type LinkState = 'idle' | 'connecting' | 'open' | 'offline' | 'paused';

const MAX_WATCHED = 8;
const RECONCILE_MS = 50;
const FALLBACK_MS = 10_000;
const HIDDEN_CLOSE_MS = 30_000;
const BACKOFF_MS = [2_000, 5_000, 10_000];
const BACKOFF_LAST_MS = 30_000;

const listeners = new Set<Listener>();
const watched = new Map<string, number>();
const statusListeners = new Set<() => void>();

let source: EventSource | null = null;
let sourceKey = '';
let status: LinkState = 'idle';
let attempt = 0;
let reconnectPending = false;
let paused = false;
let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
let reconcileTimer: ReturnType<typeof setTimeout> | undefined;
let hiddenTimer: ReturnType<typeof setTimeout> | undefined;
let fallbackTimer: ReturnType<typeof setInterval> | undefined;
let visibilityBound = false;
let everVisible = false;

function setStatus(next: LinkState): void {
  if (status === next) return;
  status = next;
  for (const notify of statusListeners) notify();
}

export const getLinkState = (): LinkState => status;

export function subscribeLinkState(notify: () => void): () => void {
  statusListeners.add(notify);
  return () => {
    statusListeners.delete(notify);
  };
}

function emit(event: BusEvent): void {
  for (const listener of [...listeners]) {
    try {
      listener(event);
    } catch (err) {
      console.error('abonné du flux en erreur', err);
    }
  }
}

function parse<T>(raw: Event): T | null {
  try {
    const data: unknown = JSON.parse((raw as MessageEvent<string>).data);
    return data && typeof data === 'object' ? (data as T) : null;
  } catch {
    return null;
  }
}

const watchKey = (): string => [...watched.keys()].sort().slice(0, MAX_WATCHED).join(',');

function closeSource(): void {
  source?.close();
  source = null;
}

function stopFallback(): void {
  if (fallbackTimer !== undefined) clearInterval(fallbackTimer);
  fallbackTimer = undefined;
}

function startFallback(): void {
  if (fallbackTimer !== undefined) return;
  fallbackTimer = setInterval(() => {
    if (document.visibilityState === 'visible') emit({ type: 'tick' });
  }, FALLBACK_MS);
}

function cancelReconnect(): void {
  clearTimeout(reconnectTimer);
  reconnectPending = false;
}

function scheduleReconnect(): void {
  cancelReconnect();
  const delay = BACKOFF_MS[attempt] ?? BACKOFF_LAST_MS;
  attempt += 1;
  reconnectPending = true;
  reconnectTimer = setTimeout(() => {
    reconnectPending = false;
    if (listeners.size > 0 && !paused) open();
  }, delay);
}

function open(): void {
  cancelReconnect();
  closeSource();
  sourceKey = watchKey();
  const query = sourceKey ? `?watch=${sourceKey.split(',').map(encodeURIComponent).join(',')}` : '';
  const es = new EventSource(`/api/events${query}`);
  source = es;
  if (status !== 'offline') setStatus('connecting');

  es.addEventListener('hello', (raw) => {
    if (source !== es) return;
    const data = parse<{ resync?: boolean }>(raw);
    attempt = 0;
    cancelReconnect();
    stopFallback();
    setStatus('open');
    emit({ type: 'hello', resync: data?.resync === true });
  });
  es.addEventListener('run', (raw) => {
    const run = parse<RunSummary>(raw);
    if (source === es && run) emit({ type: 'run', id: run.id, run });
  });
  es.addEventListener('removed', (raw) => {
    const data = parse<{ id: string }>(raw);
    if (source === es && data) emit({ type: 'removed', id: data.id });
  });
  es.addEventListener('rescan', () => {
    if (source === es) emit({ type: 'rescan' });
  });
  es.addEventListener('steps', (raw) => {
    const msg = parse<StepsMessage>(raw);
    if (source === es && msg && Array.isArray(msg.steps)) emit({ type: 'steps', msg });
  });
  es.addEventListener('end', (raw) => {
    const data = parse<{ id: string }>(raw);
    if (source === es && data) emit({ type: 'end', id: data.id });
  });
  es.addEventListener('persona', () => {
    if (source === es) emit({ type: 'persona' });
  });
  es.addEventListener('autonomy', () => {
    if (source === es) emit({ type: 'autonomy' });
  });
  es.addEventListener('providers', () => {
    if (source === es) emit({ type: 'providers' });
  });
  es.onerror = () => {
    if (source !== es) return;
    startFallback();
    setStatus('offline');
    // CONNECTING : la reconnexion native (retry du serveur) suit son cours. CLOSED : on la reprend nous-mêmes.
    if (es.readyState === EventSource.CLOSED) {
      closeSource();
      scheduleReconnect();
    }
  };
}

function teardown(): void {
  cancelReconnect();
  closeSource();
  stopFallback();
  clearTimeout(hiddenTimer);
  paused = false;
  attempt = 0;
  setStatus('idle');
}

function reconcile(): void {
  clearTimeout(reconcileTimer);
  reconcileTimer = setTimeout(() => {
    if (listeners.size === 0) {
      teardown();
      return;
    }
    if (document.visibilityState === 'visible') everVisible = true;
    else if (!everVisible && !paused && !source) {
      // Onglet ouvert en arrière-plan : pas de flux tant qu'il n'a jamais été visible ; le premier passage
      // à « visible » l'ouvre (voir bindVisibility). Le `tick` de repli ne part pas non plus tant que l'onglet est caché.
      paused = true;
      setStatus('paused');
    }
    if (paused) return;
    if (!source) {
      if (!reconnectPending) open();
    } else if (watchKey() !== sourceKey) {
      open();
    }
  }, RECONCILE_MS);
}

/** Le son est actif : le flux reste ouvert onglet caché (D9). */
const keepOpenHidden = (): boolean => getPrefs().son.actif;

function resume(): void {
  clearTimeout(hiddenTimer);
  if (paused) {
    paused = false;
    attempt = 0;
    if (listeners.size > 0) open();
  }
}

function startHiddenTimer(): void {
  clearTimeout(hiddenTimer);
  hiddenTimer = setTimeout(() => {
    if (listeners.size === 0 || keepOpenHidden()) return;
    paused = true;
    cancelReconnect();
    closeSource();
    stopFallback();
    setStatus('paused');
  }, HIDDEN_CLOSE_MS);
}

function bindVisibility(): void {
  if (visibilityBound) return;
  visibilityBound = true;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      if (!keepOpenHidden()) startHiddenTimer();
      return;
    }
    everVisible = true;
    resume();
  });
  // Le son se coupe ou s'active pendant que l'onglet est caché (autre onglet, `storage`) : la règle s'applique tout de suite.
  subscribePrefs(() => {
    if (document.visibilityState !== 'hidden') return;
    if (keepOpenHidden()) resume();
    else if (!paused) startHiddenTimer();
  });
}

/** S'abonne aux événements ; la connexion existe tant qu'au moins un abonné est là. */
export function subscribe(listener: Listener): () => void {
  bindVisibility();
  listeners.add(listener);
  reconcile();
  return () => {
    listeners.delete(listener);
    reconcile();
  };
}

/** Demande les étapes d'un run (`watch`). Compteur de références par id. */
export function watch(id: string): () => void {
  watched.set(id, (watched.get(id) ?? 0) + 1);
  reconcile();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const count = (watched.get(id) ?? 1) - 1;
    if (count <= 0) watched.delete(id);
    else watched.set(id, count);
    reconcile();
  };
}

/** Horloge et minuteurs d'un `throttle` : ceux du navigateur par défaut, factices dans les tests (liveStore). */
export interface ThrottleClock {
  now(): number;
  setTimeout(callback: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

const browserClock: ThrottleClock = {
  now: () => Date.now(),
  setTimeout: (callback, ms) => setTimeout(callback, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

/** Appel immédiat puis au plus un par `ms` (appel de fin garanti). */
export function throttle(fn: () => void, ms: number, clock: ThrottleClock = browserClock): { call: () => void; cancel: () => void } {
  let last = Number.NEGATIVE_INFINITY;
  let timer: unknown;
  let pending = false;
  return {
    call() {
      if (pending) return;
      const wait = last + ms - clock.now();
      if (wait <= 0) {
        last = clock.now();
        fn();
        return;
      }
      pending = true;
      timer = clock.setTimeout(() => {
        pending = false;
        last = clock.now();
        fn();
      }, wait);
    },
    cancel() {
      if (pending) clock.clearTimeout(timer);
      pending = false;
    },
  };
}
