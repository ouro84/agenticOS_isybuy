// Pièces partagées par la section « À faire dans Notion » de `/sujets` et la bande de l'accueil (#37, ADR-0030) : le
// pictogramme de Rafraîchir, la couleur d'angle par état, le texte d'une erreur, la logique de rafraîchissement et le
// bandeau d'échec. Un seul endroit : les deux écrans disent la même chose de la même façon.
import { useState } from 'react';
import { ApiError, refreshTodo } from '../api.ts';
import type { BandState } from '../todoModel.ts';
import type { Tick } from './Hud.tsx';
import { StatusGlyph } from './StatusGlyph.tsx';

export const RefreshIcon = () => (
  <svg className="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <path d="M4 12a8 8 0 1 0 2.4-5.7M4 4v4.5h4.5" />
  </svg>
);

/** Intervalle de rafraîchissement de l'heure : l'âge de la lecture et le passage à « ancienne » se voient sans événement. */
export const NOW_TICK_MS = 30_000;

export const TICKS: Record<BandState, Tick> = {
  fresh: 'accent',
  reading: 'EN_COURS',
  failed: 'ECHEC',
  stale: 'TIMEOUT',
  truncated: 'TIMEOUT',
  empty: 'accent',
  never: 'accent',
};

export function errorText(err: unknown): string {
  return err instanceof ApiError || err instanceof Error ? err.message : 'Échec inattendu.';
}

/** Rafraîchir : lance la lecture (ou rejoint celle qui tourne), relit la vue ; un échec se garde dans `problem`. */
export function useTodoRefresh(reload: () => void, reading: boolean) {
  const [refreshing, setRefreshing] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const refresh = async (): Promise<void> => {
    if (reading || refreshing) return;
    setRefreshing(true);
    setProblem(null);
    try {
      await refreshTodo();
      reload();
    } catch (err) {
      setProblem(errorText(err));
    } finally {
      setRefreshing(false);
    }
  };

  return { refreshing, problem, setProblem, refresh };
}

/** Échec d'une action de la to-do (Rafraîchir, Suivre) : bandeau d'avertissement, comme sur `/sujets`. */
export function TodoProblem({ problem }: { problem: string | null }) {
  if (!problem) return null;
  return (
    <div className="formalert" data-status="warn" role="alert">
      <strong className="formalert__title">
        <StatusGlyph status="TIMEOUT" />
        Action impossible
      </strong>
      <span>{problem}</span>
    </div>
  );
}
