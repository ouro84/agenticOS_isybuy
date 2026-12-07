// Source unique de la file « À décider » (#41, ADR-0038) : le filtre « À décider » de Runs (`/runs?view=a-decider`) et les compteurs lisent la même
// requête. Rechargée sur les événements du flux (run, removed, rescan, hello), au plus une fois par 500 ms, et sur le
// `tick` de repli quand le flux est coupé : même mécanique que `inbox.tsx`.
// Le lot en cours (envoi en série, D190) vit ici, pas dans l'écran : changer d'écran ne le coupe pas, et son résultat
// reste lisible au retour.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { runBatch } from './decideBatch.ts';
import type { BatchLine, BatchStep } from './decideBatch.ts';
import { fetchDecide, liveBatchApi } from './decideApi.ts';
import type { DecideKind, DecideQueue } from './decideApi.ts';
import { getLinkState, subscribe, throttle } from './events.ts';
import type { Gesture } from './decideModel.ts';

const RELOAD_THROTTLE_MS = 500;
const ERROR_RETRY_MS = 10_000;

export interface DecideState {
  /** Dernière réponse réussie ; gardée pendant une panne. */
  data: DecideQueue | null;
  error: Error | null;
  /** Premier appel en cours, sans aucune réponse encore. */
  loading: boolean;
}

/** Ce que le résultat d'un lot doit savoir d'une ligne, figé au lancement (la file bouge pendant l'envoi). */
export interface BatchMeta {
  label: string;
  kind: DecideKind;
  /** Id qui reçoit le geste et son annulation. */
  decideOn: string;
}

export interface BatchState {
  gesture: Gesture;
  phase: 'running' | 'done';
  startedAt: number;
  total: number;
  lines: BatchLine[];
  meta: Record<string, BatchMeta>;
  /** Lignes dont le geste a été annulé depuis le résultat. */
  cancelled: string[];
}

interface DecideContextValue {
  state: DecideState;
  /** Relit tout de suite. */
  refresh: () => void;
  batch: BatchState | null;
  /** Envoie le lot en série. Rend vrai quand il est parti (faux : un lot est déjà en cours). */
  startBatch: (gesture: Gesture, steps: readonly BatchStep[]) => boolean;
  /** Arrête l'envoi : les lignes qui restent passent à « non lancée ». */
  abortBatch: () => void;
  /** Ferme le résultat. */
  dismissBatch: () => void;
  markCancelled: (runId: string) => void;
}

const DecideContext = createContext<DecideContextValue | null>(null);

const labelOf = (step: BatchStep): string => step.item.run.paramPreview?.value.trim() || step.item.run.label;

export function DecideProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<DecideState>({ data: null, error: null, loading: true });
  const [batch, setBatch] = useState<BatchState | null>(null);
  const controller = useRef<AbortController | null>(null);
  const retry = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const lastJson = useRef('');
  const settled = useRef(false);
  const started = useRef(false);
  const running = useRef<AbortController | null>(null);

  const load = useCallback(async (): Promise<void> => {
    started.current = true;
    clearTimeout(retry.current);
    controller.current?.abort();
    const mine = new AbortController();
    controller.current = mine;
    try {
      const data = await fetchDecide(mine.signal);
      if (mine.signal.aborted) return;
      const json = JSON.stringify(data);
      const unchanged = json === lastJson.current && settled.current;
      lastJson.current = json;
      settled.current = true;
      if (!unchanged) setState({ data, error: null, loading: false });
    } catch (err) {
      if (mine.signal.aborted) return;
      settled.current = false;
      setState((prev) => ({ data: prev.data, error: err instanceof Error ? err : new Error(String(err)), loading: false }));
      // Lien hors ligne ou en pause : le `tick` de repli (ou la reprise du flux) relance la lecture, pas de second minuteur.
      const link = getLinkState();
      if (link !== 'offline' && link !== 'paused') retry.current = setTimeout(() => void load(), ERROR_RETRY_MS);
    }
  }, []);

  useEffect(() => {
    if (!started.current) void load();
    const reload = throttle(() => void load(), RELOAD_THROTTLE_MS);
    const unsubscribe = subscribe((event) => {
      if (event.type !== 'steps') reload.call();
    });
    return () => {
      started.current = false;
      unsubscribe();
      reload.cancel();
      clearTimeout(retry.current);
      controller.current?.abort();
    };
  }, [load]);

  const refresh = useCallback(() => void load(), [load]);

  const startBatch = useCallback(
    (gesture: Gesture, steps: readonly BatchStep[]): boolean => {
      if (running.current) return false;
      const abort = new AbortController();
      running.current = abort;
      const meta: Record<string, BatchMeta> = {};
      for (const step of steps) meta[step.item.run.id] = { label: labelOf(step), kind: step.item.kind, decideOn: step.item.decideOn };
      setBatch({ gesture, phase: 'running', startedAt: Date.now(), total: steps.length, lines: [], meta, cancelled: [] });
      void runBatch(steps, liveBatchApi, abort.signal).then((lines) => {
        running.current = null;
        setBatch((prev) => (prev ? { ...prev, phase: 'done', lines } : prev));
        void load();
      });
      return true;
    },
    [load],
  );

  const abortBatch = useCallback(() => running.current?.abort(), []);
  const dismissBatch = useCallback(() => setBatch((prev) => (prev?.phase === 'done' ? null : prev)), []);
  const markCancelled = useCallback(
    (runId: string) => setBatch((prev) => (prev && !prev.cancelled.includes(runId) ? { ...prev, cancelled: [...prev.cancelled, runId] } : prev)),
    [],
  );

  const value = useMemo(
    () => ({ state, refresh, batch, startBatch, abortBatch, dismissBatch, markCancelled }),
    [state, refresh, batch, startBatch, abortBatch, dismissBatch, markCancelled],
  );
  return <DecideContext.Provider value={value}>{children}</DecideContext.Provider>;
}

export function useDecide(): DecideContextValue {
  const value = useContext(DecideContext);
  if (!value) throw new Error('useDecide hors de DecideProvider');
  return value;
}
