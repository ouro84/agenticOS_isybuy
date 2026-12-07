// Store unique des lectures en direct (#198) : une requête par clé, partagée par tous les composants qui la lisent et
// relue quand le flux annonce un changement. Deux composants qui lisent la même clé partagent une requête, un état et
// une boucle de relecture.
//
// Deux couches, comme signals.ts :
//   1. `createLiveStore(deps)` : le store, sans React ni DOM. Bus, état du lien, horloge et minuteurs sont injectés ;
//      c'est ce que `test/live-store.test.ts` couvre.
//   2. `useLiveQuery(key, spec, enabled)` : l'adapter React par `useSyncExternalStore`, sur le singleton du navigateur.
//
// La politique de relecture n'est écrite qu'ici :
//   - première lecture au premier abonné d'une clé ; les suivants partagent la requête en cours et son résultat ;
//   - relecture quand le flux annonce un changement (`spec.relevant`), au plus une fois par 500 ms (`throttleMs`) ;
//     hors connexion, le bus émet un `tick` toutes les 10 s : c'est l'interrogation de repli ;
//   - une lecture nouvelle abandonne celle en vol ; une réponse identique à la précédente (JSON) ne change pas l'état,
//     donc aucun rendu ;
//   - une erreur garde les données précédentes ; nouvel essai à 10 s si le lien se croit connecté (hors ligne ou en
//     pause, le `tick` de repli ou la reprise du flux relance), sauf refus permanent (404, 400) selon `spec.retry` ;
//   - au départ du dernier abonné, la boucle s'arrête au tour suivant de la boucle d'événements : un écran qui en
//     remplace un autre dans le même rendu reprend la clé (et la relit, comme à un montage) sans perdre l'état.
//     L'arrêt abandonne la lecture en vol, rend minuteurs et abonnement au bus, et oublie l'entrée : un abonné
//     suivant repart d'un premier chargement.
import { useCallback, useMemo, useRef, useSyncExternalStore } from 'react';
import { getLinkState, subscribe as subscribeBus, throttle } from './events.ts';
import type { BusEvent, LinkState, ThrottleClock } from './events.ts';
import { ApiError } from './transport.ts';

/** Plafond de rechargements d'une même requête quand le flux enchaîne les événements. */
export const RELOAD_THROTTLE_MS = 500;
/** Nouvelle tentative après une erreur réseau alors que le flux se croit connecté. */
export const ERROR_RETRY_MS = 10_000;

export interface LiveState<T> {
  data: T | null;
  /** Erreur de la dernière tentative ; les données précédentes restent affichées. */
  error: Error | null;
  /** Premier chargement en cours, sans réponse encore. */
  loading: boolean;
}

export interface LiveQuery<T> extends LiveState<T> {
  /** Relit la requête tout de suite (après une écriture dont on attend l'effet). */
  reload: () => void;
}

/**
 * Nouvel essai après une erreur : `transient` (défaut) sauf refus permanent (404, 400) ; `always` relance aussi un
 * refus permanent (écart E7 de #198 : la boîte et la file à décider le font, gardé tel quel) ; `never` jamais.
 */
export type RetryPolicy = 'transient' | 'always' | 'never';

export interface LiveQuerySpec<T> {
  load: (signal: AbortSignal) => Promise<T>;
  /** Vrai si l'événement du flux demande une relecture. */
  relevant: (event: BusEvent) => boolean;
  retry?: RetryPolicy;
  /** Plafond de relecture sur événement, 500 ms par défaut ; 0 : chaque événement relit tout de suite. */
  throttleMs?: number;
  /** Chaque lecture réussie, même identique à la précédente. */
  onSuccess?: (data: T) => void;
  /** Chaque échec (hors abandon), avec l'erreur brute. */
  onError?: (error: unknown) => void;
}

export interface LiveStoreDeps extends ThrottleClock {
  subscribeBus(listener: (event: BusEvent) => void): () => void;
  getLink(): LinkState;
}

export interface LiveStore {
  /** Abonne `notify` aux changements d'état de `key` ; le premier abonné lance la boucle. Rend le désabonnement. */
  subscribe<T>(key: string, spec: LiveQuerySpec<T>, notify: () => void): () => void;
  /** État courant de `key` ; même objet tant qu'il ne change pas. Sans entrée : premier chargement. */
  snapshot<T>(key: string): LiveState<T>;
  /** Relit `key` tout de suite ; rien si aucune boucle ne tourne pour elle. */
  reload(key: string): void;
  /** Clés dont la boucle tourne (tests). */
  keys(): string[];
}

/** Une requête refusée (404, 400) ne se corrigera pas en la répétant. */
const isPermanent = (err: unknown): boolean => err instanceof ApiError && (err.status === 404 || err.status === 400);

const INITIAL: LiveState<never> = Object.freeze({ data: null, error: null, loading: true });

interface Entry {
  spec: LiveQuerySpec<unknown>;
  state: LiveState<unknown>;
  /** Un jeton par abonnement : la même fonction abonnée deux fois compte deux fois. */
  listeners: Set<{ notify: () => void }>;
  lastJson: string;
  /** Vrai quand l'état affiché est une réponse réussie : seule une réponse identique alors n'a rien à rendre. */
  settled: boolean;
  current: AbortController | null;
  retry: unknown;
  retryPending: boolean;
  grace: unknown;
  gracePending: boolean;
  throttled: { call: () => void; cancel: () => void };
  unsubscribeBus: () => void;
  stopped: boolean;
}

export function createLiveStore(deps: LiveStoreDeps): LiveStore {
  const entries = new Map<string, Entry>();

  function set(entry: Entry, next: LiveState<unknown>): void {
    entry.state = next;
    for (const listener of [...entry.listeners]) listener.notify();
  }

  function clearRetry(entry: Entry): void {
    if (entry.retryPending) deps.clearTimeout(entry.retry);
    entry.retryPending = false;
  }

  function shouldRetry(entry: Entry, err: unknown): boolean {
    const policy = entry.spec.retry ?? 'transient';
    if (entry.stopped || policy === 'never') return false;
    if (policy === 'transient' && isPermanent(err)) return false;
    const link = deps.getLink();
    return link !== 'offline' && link !== 'paused';
  }

  async function run(entry: Entry): Promise<void> {
    clearRetry(entry);
    entry.current?.abort();
    const mine = new AbortController();
    entry.current = mine;
    try {
      const data = await entry.spec.load(mine.signal);
      if (mine.signal.aborted) return;
      const json = JSON.stringify(data);
      const unchanged = json === entry.lastJson && entry.settled;
      entry.lastJson = json;
      entry.settled = true;
      entry.spec.onSuccess?.(data);
      if (!unchanged) set(entry, { data, error: null, loading: false });
    } catch (err) {
      if (mine.signal.aborted) return;
      entry.settled = false;
      set(entry, { data: entry.state.data, error: err instanceof Error ? err : new Error(String(err)), loading: false });
      entry.spec.onError?.(err);
      if (shouldRetry(entry, err)) {
        entry.retryPending = true;
        entry.retry = deps.setTimeout(() => {
          entry.retryPending = false;
          void run(entry);
        }, ERROR_RETRY_MS);
      }
    }
  }

  function create(spec: LiveQuerySpec<unknown>): Entry {
    const entry: Entry = {
      spec,
      state: INITIAL,
      listeners: new Set(),
      lastJson: '',
      settled: false,
      current: null,
      retry: undefined,
      retryPending: false,
      grace: undefined,
      gracePending: false,
      throttled: { call: () => undefined, cancel: () => undefined },
      unsubscribeBus: () => undefined,
      stopped: false,
    };
    entry.throttled = throttle(() => void run(entry), spec.throttleMs ?? RELOAD_THROTTLE_MS, deps);
    entry.unsubscribeBus = deps.subscribeBus((event) => {
      if (entry.spec.relevant(event)) entry.throttled.call();
    });
    return entry;
  }

  function stop(key: string, entry: Entry): void {
    entry.stopped = true;
    if (entries.get(key) === entry) entries.delete(key);
    entry.unsubscribeBus();
    entry.throttled.cancel();
    clearRetry(entry);
    entry.current?.abort();
  }

  return {
    subscribe<T>(key: string, spec: LiveQuerySpec<T>, notify: () => void): () => void {
      const token = { notify };
      const typed = spec as LiveQuerySpec<unknown>;
      let entry = entries.get(key);
      if (!entry) {
        entry = create(typed);
        entries.set(key, entry);
        entry.listeners.add(token);
        void run(entry);
      } else {
        entry.spec = typed;
        entry.listeners.add(token);
        if (entry.gracePending) {
          // Abonné revenu avant l'arrêt (écran remplacé dans le même rendu, double montage) : relu comme à un montage.
          deps.clearTimeout(entry.grace);
          entry.gracePending = false;
          void run(entry);
        }
      }
      const mine = entry;
      let released = false;
      return () => {
        if (released) return;
        released = true;
        mine.listeners.delete(token);
        if (mine.listeners.size > 0 || mine.gracePending || mine.stopped) return;
        mine.gracePending = true;
        mine.grace = deps.setTimeout(() => {
          mine.gracePending = false;
          if (mine.listeners.size === 0) stop(key, mine);
        }, 0);
      };
    },
    snapshot<T>(key: string): LiveState<T> {
      return (entries.get(key)?.state ?? INITIAL) as LiveState<T>;
    },
    reload(key: string): void {
      const entry = entries.get(key);
      if (entry && !entry.stopped) void run(entry);
    },
    keys: () => [...entries.keys()],
  };
}

let shared: LiveStore | null = null;
/** Singleton du navigateur, créé à la première lecture. */
export const liveStore = (): LiveStore =>
  (shared ??= createLiveStore({
    now: () => Date.now(),
    setTimeout: (callback, ms) => setTimeout(callback, ms),
    clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
    subscribeBus,
    getLink: getLinkState,
  }));

const DISABLED: LiveState<never> = Object.freeze({ data: null, error: null, loading: false });
const noop = (): void => undefined;

/**
 * Lit `key` dans le store : premier chargement, relecture sur le flux, erreurs, tout suit la politique du store.
 * `spec` décrit la requête de la clé (le dernier abonné la fixe) ; `enabled` à faux : ni lecture ni abonnement, état vide.
 */
export function useLiveQuery<T>(key: string, spec: LiveQuerySpec<T>, enabled = true): LiveQuery<T> {
  const store = liveStore();
  const specRef = useRef(spec);
  specRef.current = spec;
  const target = useRef({ key, enabled });
  target.current = { key, enabled };
  const subscribe = useCallback(
    (notify: () => void) => (enabled ? store.subscribe(key, specRef.current, notify) : noop),
    [store, key, enabled],
  );
  const getSnapshot = (): LiveState<T> => (enabled ? store.snapshot<T>(key) : DISABLED);
  const state = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const reload = useCallback(() => {
    if (target.current.enabled) store.reload(target.current.key);
  }, [store]);
  return useMemo(() => ({ ...state, reload }), [state, reload]);
}
