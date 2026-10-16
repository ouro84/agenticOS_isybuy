import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ApiError, fetchActions, fetchRun, fetchRuns, markRead, markUnread } from './api.ts';
import type { ActionSummary, RunDetail, RunFilters, RunsResponse } from './api.ts';
import { getLinkState, subscribe, subscribeLinkState, throttle } from './events.ts';
import type { BusEvent, LinkState } from './events.ts';
import { useInbox } from './inbox.tsx';

/** Durée d'affichage d'un CR avant qu'il soit marqué lu. */
export const MARK_DELAY_MS = 1500;
/** Plafond de rechargements d'une même requête quand le flux enchaîne les événements. */
export const RELOAD_THROTTLE_MS = 500;
/** Nouvelle tentative après une erreur réseau alors que le flux se croit connecté. */
const ERROR_RETRY_MS = 10_000;

export interface Poll<T> {
  data: T | null;
  /** Erreur de la dernière tentative ; les données précédentes restent affichées. */
  error: ApiError | Error | null;
  loading: boolean;
}

/** Une requête refusée (404, 400) ne se corrigera pas en la répétant. */
export const isPermanent = (err: unknown): boolean => err instanceof ApiError && (err.status === 404 || err.status === 400);

/** État de la connexion au flux, pour afficher une panne. */
export const useLinkState = (): LinkState => useSyncExternalStore(subscribeLinkState, getLinkState, () => 'idle');

/**
 * Lit `load` une fois, puis la relit chaque fois que le flux annonce un changement (`relevant`),
 * au plus une fois par 500 ms : jamais de fusion locale, on recharge la requête courante.
 * Hors connexion, le bus émet un `tick` toutes les 10 s : c'est l'interrogation de repli.
 * Une réponse identique à la précédente ne change pas l'état : pas de rendu inutile.
 * `enabled` à faux suspend tout.
 */
function useLiveQuery<T>(
  load: (signal: AbortSignal) => Promise<T>,
  key: string,
  relevant: (event: BusEvent) => boolean,
  enabled = true,
): Poll<T> {
  const [state, setState] = useState<Poll<T>>({ data: null, error: null, loading: enabled });
  const loadRef = useRef(load);
  loadRef.current = load;
  const relevantRef = useRef(relevant);
  relevantRef.current = relevant;

  useEffect(() => {
    if (!enabled) {
      setState({ data: null, error: null, loading: false });
      return undefined;
    }
    let lastJson = '';
    /** Vrai quand l'état affiché est une réponse réussie : seule une réponse identique alors n'a rien à rendre. */
    let settled = false;
    let current: AbortController | null = null;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let disposed = false;
    setState({ data: null, error: null, loading: true });

    const run = async (): Promise<void> => {
      clearTimeout(retry);
      current?.abort();
      const mine = new AbortController();
      current = mine;
      try {
        const data = await loadRef.current(mine.signal);
        if (mine.signal.aborted) return;
        const json = JSON.stringify(data);
        const unchanged = json === lastJson && settled;
        lastJson = json;
        settled = true;
        if (!unchanged) setState({ data, error: null, loading: false });
      } catch (err) {
        if (mine.signal.aborted) return;
        settled = false;
        setState((prev) => ({ data: prev.data, error: err instanceof Error ? err : new Error(String(err)), loading: false }));
        // Lien hors ligne ou en pause : le `tick` de repli (ou la reprise du flux) relance la lecture, pas de second minuteur.
        const link = getLinkState();
        if (!isPermanent(err) && !disposed && link !== 'offline' && link !== 'paused') retry = setTimeout(() => void run(), ERROR_RETRY_MS);
      }
    };

    const reload = throttle(() => void run(), RELOAD_THROTTLE_MS);
    void run();
    const unsubscribe = subscribe((event) => {
      if (relevantRef.current(event)) reload.call();
    });

    return () => {
      disposed = true;
      unsubscribe();
      reload.cancel();
      clearTimeout(retry);
      current?.abort();
    };
  }, [key, enabled]);

  return state;
}

const listChanged = (event: BusEvent): boolean =>
  event.type === 'hello' ||
  event.type === 'tick' ||
  event.type === 'run' ||
  event.type === 'removed' ||
  event.type === 'end' ||
  event.type === 'rescan';

export const useRuns = (filters: RunFilters, enabled = true): Poll<RunsResponse> =>
  useLiveQuery<RunsResponse>((signal) => fetchRuns(filters, signal), `runs:${JSON.stringify(filters)}`, listChanged, enabled);

/**
 * Actions du registre avec l'état lu par leurs lecteurs : relues avec la liste des runs (`run`, `rescan`, `hello`).
 * `enabled` à faux : aucune lecture ni abonnement au flux (la palette fermée).
 */
export const useActions = (enabled = true): Poll<{ items: ActionSummary[] }> =>
  useLiveQuery<{ items: ActionSummary[] }>((signal) => fetchActions(signal), 'actions', listChanged, enabled);

/** Détail d'un run : rechargé sur un `run` ou un `end` de son id, et après chaque (re)connexion. */
export const useRun = (id: string): Poll<RunDetail> =>
  useLiveQuery<RunDetail>(
    (signal) => fetchRun(id, signal),
    `run:${id}`,
    (event) =>
      event.type === 'hello' ||
      event.type === 'tick' ||
      ((event.type === 'run' || event.type === 'end' || event.type === 'removed') && event.id === id),
  );

/** Vrai tant que l'onglet est visible. */
function useTabVisible(): boolean {
  const [visible, setVisible] = useState(() => document.visibilityState === 'visible');
  useEffect(() => {
    const onChange = (): void => setVisible(document.visibilityState === 'visible');
    document.addEventListener('visibilitychange', onChange);
    return () => document.removeEventListener('visibilitychange', onChange);
  }, []);
  return visible;
}

export interface ReadControl {
  /** Heure de lecture, null si non lu. */
  readAt: string | null;
  /** Le CR peut être marqué : run final. */
  markable: boolean;
  busy: boolean;
  error: string | null;
  read: () => void;
  unread: () => void;
}

/**
 * Marquage de lecture d'un run. La minuterie de 1,5 s court seulement quand le run est chargé
 * et final, sans erreur de lecture, pas encore lu, et l'onglet visible ; elle est annulée au
 * démontage et au changement d'id (le composant est remonté par id), repart de zéro au retour
 * d'un onglet masqué, ne marque qu'une fois par visite, et reste coupée après « Marquer non lu ».
 * Un échec du POST s'affiche sans nouvelle tentative.
 */
export function useReadControl(id: string, run: RunDetail | null, fetchFailed: boolean): ReadControl {
  const { refresh } = useInbox();
  const visible = useTabVisible();
  const [override, setOverride] = useState<string | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** `done` : un marquage a déjà été tenté pendant cette visite. `disabled` : Arnaud a choisi « non lu ». */
  const visit = useRef({ done: false, disabled: false });

  const markable = run !== null && run.status !== 'EN_COURS';
  const readAt = override !== undefined ? override : (run?.readAt ?? null);
  const eligible = markable && !fetchFailed && readAt === null && visible;

  const apply = useCallback(
    async (kind: 'read' | 'unread'): Promise<void> => {
      setBusy(true);
      setError(null);
      try {
        const result = kind === 'read' ? await markRead(id) : await markUnread(id);
        setOverride(result.readAt);
        refresh();
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setBusy(false);
      }
    },
    [id, refresh],
  );

  useEffect(() => {
    if (!eligible || visit.current.done || visit.current.disabled) return undefined;
    const timer = setTimeout(() => {
      visit.current.done = true;
      void apply('read');
    }, MARK_DELAY_MS);
    return () => clearTimeout(timer);
  }, [eligible, apply]);

  return {
    readAt,
    markable,
    busy,
    error,
    read: () => {
      visit.current.done = true;
      void apply('read');
    },
    unread: () => {
      visit.current.disabled = true;
      void apply('unread');
    },
  };
}
