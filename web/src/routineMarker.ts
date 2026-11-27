// Voyant d'une carte de routine (D179) : un mot et un ton, à la place de l'ancienne bande d'accent.
// « En cours » l'emporte sur « Prochain » : un seul mot par carte.

export interface RoutineMarker {
  word: 'Prochain' | 'En cours';
  tone: 'teal' | 'running';
}

export function routineMarker(state: { soon: boolean; running: boolean }): RoutineMarker | null {
  if (state.running) return { word: 'En cours', tone: 'running' };
  if (state.soon) return { word: 'Prochain', tone: 'teal' };
  return null;
}

/** Une routine est en cours quand un run AgenticOS tourne, ou quand le Planificateur la dit `Running` (routine héritée, sans run). */
export function runningNow(hasLiveRun: boolean, plannedState: string | undefined): boolean {
  return hasLiveRun || plannedState === 'Running';
}
