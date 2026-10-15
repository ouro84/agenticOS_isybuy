// Source unique de la boîte CR : l'écran `/` et le compteur de l'en-tête lisent la même interrogation.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import { fetchInbox } from './api.ts';
import type { InboxResponse } from './api.ts';

const REFRESH_MS = 5000;

export interface InboxState {
  /** Dernière réponse réussie ; gardée pendant une panne. */
  data: InboxResponse | null;
  /** Erreur de la dernière tentative. */
  error: Error | null;
  /** Premier appel en cours, sans aucune réponse encore. */
  loading: boolean;
}

interface InboxContextValue {
  state: InboxState;
  /** Relit tout de suite, puis reprend le rythme de 5 s. */
  refresh: () => void;
  /** Vrai une fois l'animation d'inbox zero jouée ; tenu ici pour survivre aux changements d'écran, retombe quand la boîte se remplit. */
  zeroPlayed: RefObject<boolean>;
}

const InboxContext = createContext<InboxContextValue | null>(null);

export function InboxProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<InboxState>({ data: null, error: null, loading: true });
  const controller = useRef<AbortController | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const lastJson = useRef('');
  const settled = useRef(false);
  const started = useRef(false);
  const zeroPlayed = useRef(false);

  const load = useCallback(async (): Promise<void> => {
    started.current = true;
    clearTimeout(timer.current);
    controller.current?.abort();
    const mine = new AbortController();
    controller.current = mine;
    try {
      const data = await fetchInbox(mine.signal);
      const json = JSON.stringify(data);
      const unchanged = json === lastJson.current && settled.current;
      lastJson.current = json;
      if (data.total > 0) zeroPlayed.current = false;
      settled.current = true;
      if (!unchanged) setState({ data, error: null, loading: false });
    } catch (err) {
      if (mine.signal.aborted) return;
      settled.current = false;
      setState((prev) => ({ data: prev.data, error: err instanceof Error ? err : new Error(String(err)), loading: false }));
    }
    if (!mine.signal.aborted) timer.current = setTimeout(() => void load(), REFRESH_MS);
  }, []);

  useEffect(() => {
    // Un écran enfant a pu lancer la première lecture avant nous (ses effets passent d'abord).
    if (!started.current) void load();
    return () => {
      started.current = false;
      clearTimeout(timer.current);
      controller.current?.abort();
    };
  }, [load]);

  const refresh = useCallback(() => void load(), [load]);
  const value = useMemo(() => ({ state, refresh, zeroPlayed }), [state, refresh]);
  return <InboxContext.Provider value={value}>{children}</InboxContext.Provider>;
}

export function useInbox(): InboxContextValue {
  const value = useContext(InboxContext);
  if (!value) throw new Error('useInbox hors de InboxProvider');
  return value;
}
