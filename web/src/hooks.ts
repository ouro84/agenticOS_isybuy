import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, fetchRun, fetchRuns, markRead, markUnread } from './api.ts';
import type { RunDetail, RunFilters, RunsResponse } from './api.ts';
import { useInbox } from './inbox.tsx';

export const REFRESH_MS = 5000;
/** Durée d'affichage d'un CR avant qu'il soit marqué lu. */
export const MARK_DELAY_MS = 1500;

export interface Poll<T> {
  data: T | null;
  /** Erreur de la dernière tentative ; les données précédentes restent affichées. */
  error: ApiError | Error | null;
  loading: boolean;
}

/** Une requête refusée (404, 400) ne se corrigera pas en la répétant. */
export const isPermanent = (err: unknown): boolean => err instanceof ApiError && (err.status === 404 || err.status === 400);

/**
 * Interroge `load` toutes les `REFRESH_MS`. Une réponse identique à la précédente
 * ne change pas l'état : pas de rendu inutile, donc pas de scintillement.
 * `enabled` à faux suspend tout : ni requête, ni minuterie.
 */
function usePoll<T>(
  load: (signal: AbortSignal) => Promise<T>,
  key: string,
  keepPolling: (d: T) => boolean,
  enabled = true,
): Poll<T> {
  const [state, setState] = useState<Poll<T>>({ data: null, error: null, loading: enabled });
  const lastJson = useRef<string>('');
  /** Vrai quand l'état affiché est une réponse réussie : seule une réponse identique alors n'a rien à rendre. */
  const settled = useRef(false);
  const loadRef = useRef(load);
  loadRef.current = load;
  const keepRef = useRef(keepPolling);
  keepRef.current = keepPolling;

  const run = useCallback(async (signal: AbortSignal): Promise<boolean> => {
    try {
      const data = await loadRef.current(signal);
      const json = JSON.stringify(data);
      const unchanged = json === lastJson.current && settled.current;
      lastJson.current = json;
      settled.current = true;
      if (!unchanged) setState({ data, error: null, loading: false });
      return keepRef.current(data);
    } catch (err) {
      if (signal.aborted) return false;
      settled.current = false;
      setState((prev) => ({ data: prev.data, error: err instanceof Error ? err : new Error(String(err)), loading: false }));
      return !isPermanent(err);
    }
  }, []);

  useEffect(() => {
    lastJson.current = '';
    settled.current = false;
    if (!enabled) {
      setState({ data: null, error: null, loading: false });
      return undefined;
    }
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    setState({ data: null, error: null, loading: true });

    const tick = async (): Promise<void> => {
      const again = await run(controller.signal);
      if (again && !controller.signal.aborted) timer = setTimeout(() => void tick(), REFRESH_MS);
    };
    void tick();

    return () => {
      controller.abort();
      if (timer) clearTimeout(timer);
    };
  }, [key, run, enabled]);

  return state;
}

export const useRuns = (filters: RunFilters, enabled = true): Poll<RunsResponse> =>
  usePoll<RunsResponse>((signal) => fetchRuns(filters, signal), `runs:${JSON.stringify(filters)}`, () => true, enabled);

/** Détail d'un run : on ne relit que tant qu'il est en cours (ou après une erreur réseau). */
export const useRun = (id: string): Poll<RunDetail> =>
  usePoll<RunDetail>((signal) => fetchRun(id, signal), `run:${id}`, (d) => d.status === 'EN_COURS');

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
