// Source unique de la boîte CR : l'écran `/` et le compteur de l'en-tête lisent la même requête, tenue par le store des
// lectures en direct (`liveStore.ts`, #198). Rechargée sur les événements du flux (tous sauf `steps`), au plus une fois
// par 500 ms, et sur le `tick` de repli quand le flux est coupé.
import { createContext, useContext, useMemo, useRef } from 'react';
import type { ReactNode, RefObject } from 'react';
import { fetchInbox } from './api.ts';
import type { InboxResponse } from './api.ts';
import { useLiveQuery } from './liveStore.ts';
import type { LiveQuerySpec } from './liveStore.ts';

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
  /** Relit tout de suite. */
  refresh: () => void;
  /** Vrai une fois l'animation d'inbox zero jouée ; tenu ici pour survivre aux changements d'écran, retombe quand la boîte se remplit. */
  zeroPlayed: RefObject<boolean>;
}

const InboxContext = createContext<InboxContextValue | null>(null);

export function InboxProvider({ children }: { children: ReactNode }) {
  const zeroPlayed = useRef(false);
  const spec = useMemo<LiveQuerySpec<InboxResponse>>(
    () => ({
      load: (signal) => fetchInbox(signal),
      relevant: (event) => event.type !== 'steps',
      // Écart E7 (#198) : la boîte relance aussi après un 404 ou un 400 (pas de test `isPermanent`), gardé tel quel.
      retry: 'always',
      onSuccess: (data) => {
        if (data.total > 0) zeroPlayed.current = false;
      },
    }),
    [],
  );
  // Un écran enfant peut demander une relecture avant que la boîte soit abonnée (ses effets passent d'abord) : sans
  // effet, la première lecture part à l'abonnement.
  const query = useLiveQuery<InboxResponse>('inbox', spec);
  const refresh = query.reload;
  const state = useMemo<InboxState>(() => ({ data: query.data, error: query.error, loading: query.loading }), [query]);
  const value = useMemo(() => ({ state, refresh, zeroPlayed }), [state, refresh]);
  return <InboxContext.Provider value={value}>{children}</InboxContext.Provider>;
}

export function useInbox(): InboxContextValue {
  const value = useContext(InboxContext);
  if (!value) throw new Error('useInbox hors de InboxProvider');
  return value;
}
