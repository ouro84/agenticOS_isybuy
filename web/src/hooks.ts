import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, fetchRun, fetchRuns } from './api.ts';
import type { RunDetail, RunSummary } from './api.ts';

export const REFRESH_MS = 5000;

export interface Poll<T> {
  data: T | null;
  /** Erreur de la dernière tentative ; les données précédentes restent affichées. */
  error: ApiError | Error | null;
  loading: boolean;
}

/**
 * Interroge `load` toutes les `REFRESH_MS`. Une réponse identique à la précédente
 * ne change pas l'état : pas de rendu inutile, donc pas de scintillement.
 */
function usePoll<T>(load: (signal: AbortSignal) => Promise<T>, key: string, keepPolling: (d: T) => boolean): Poll<T> {
  const [state, setState] = useState<Poll<T>>({ data: null, error: null, loading: true });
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
      return !(err instanceof ApiError && err.status === 404);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    lastJson.current = '';
    settled.current = false;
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
  }, [key, run]);

  return state;
}

export const useRuns = (): Poll<RunSummary[]> =>
  usePoll<RunSummary[]>((signal) => fetchRuns(signal), 'runs', () => true);

/** Détail d'un run : on ne relit que tant qu'il est en cours (ou après une erreur réseau). */
export const useRun = (id: string): Poll<RunDetail> =>
  usePoll<RunDetail>((signal) => fetchRun(id, signal), `run:${id}`, (d) => d.status === 'EN_COURS');
