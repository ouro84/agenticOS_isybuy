// Modèle de l'encart « Fichiers produits » groupé par run d'origine (#250). Pur, sans DOM : le serveur donne les pièces du
// run (`outputs`) et celles de ses ancêtres (`ancestorOutputs`) ; le web les met en groupes et adresse chaque geste au run
// d'origine de la ligne, `(runId, n)`, comme les routes existantes (ADR-0033). Jamais de chemin.
import type { RunDetail, RunOutput } from './api.ts';
import type { DecideKind } from './decideApi.ts';
import { formatDate } from './format.ts';

/** Pièces d'un run d'origine : `own` pour le run affiché, faux pour un ancêtre. */
export interface OutputGroup {
  runId: string;
  /** « Action · date » d'un ancêtre ; vide pour le run affiché. */
  label: string;
  own: boolean;
  actionId: string;
  createdAt: string;
  outputs: RunOutput[];
}

/**
 * Groupes de l'encart : le run affiché d'abord (s'il a des pièces), puis un groupe par ancêtre, dans l'ordre du serveur
 * (le plus proche d'abord). Aucun groupe vide. `labelOf` donne le libellé d'une action ; à défaut, son id.
 */
export function outputGroupsOf(run: RunDetail, labelOf: (actionId: string) => string | null = () => null): OutputGroup[] {
  const groups: OutputGroup[] = [];
  if (run.outputs.length > 0) groups.push({ runId: run.id, label: '', own: true, actionId: run.actionId, createdAt: run.createdAt, outputs: run.outputs });
  for (const ancestor of run.ancestorOutputs ?? []) {
    if (ancestor.outputs.length === 0) continue;
    groups.push({
      runId: ancestor.runId,
      label: `${labelOf(ancestor.actionId) ?? ancestor.actionId} · ${formatDate(ancestor.createdAt)}`,
      own: false,
      actionId: ancestor.actionId,
      createdAt: ancestor.createdAt,
      outputs: ancestor.outputs,
    });
  }
  return groups;
}

export const totalOutputs = (groups: readonly OutputGroup[]): number => groups.reduce((sum, group) => sum + group.outputs.length, 0);

/** Id du bouton « nom » d'une pièce : le focus y revient à la fermeture de l'aperçu. */
export const outputNameId = (runId: string, n: number): string => `run-file-${runId}-${n}`;

/** Geste d'une ligne : ouvrir dans l'application, afficher dans l'explorateur (même type que `DocumentGesture` du composant d'aperçu). */
export type OutputGestureKind = 'open' | 'reveal';

/** Geste demandé sur une ligne : toujours sur le run d'origine de son groupe. */
export interface OutputGestureCall {
  kind: OutputGestureKind;
  runId: string;
  n: number;
}

export const outputGesture = (group: OutputGroup, output: RunOutput, kind: OutputGestureKind): OutputGestureCall => ({ kind, runId: group.runId, n: output.n });

export interface OutputGestureHandlers {
  open: (runId: string, n: number) => Promise<unknown>;
  reveal: (runId: string, n: number) => Promise<unknown>;
}

export const performOutputGesture = async (call: OutputGestureCall, handlers: OutputGestureHandlers): Promise<void> => {
  await (call.kind === 'open' ? handlers.open : handlers.reveal)(call.runId, call.n);
};

const DECIDE_WITH_OUTPUTS: readonly DecideKind[] = ['brouillon', 'revision', 'recette'];

/** L'item « À décider » montre l'encart sous le CR : brouillon, révision, recette, et seulement s'il y a une pièce. */
export const outputsShownInDecide = (kind: DecideKind, run: RunDetail): boolean => DECIDE_WITH_OUTPUTS.includes(kind) && outputGroupsOf(run).length > 0;
