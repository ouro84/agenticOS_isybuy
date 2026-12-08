// Modèle à l'écran (#81, ADR-0042) : nom court d'un identifiant de modèle, options du sélecteur « Modèle » au
// lancement, détail du coût par modèle d'un run. Fonctions pures : le formulaire, le CR et l'historique les partagent.

import type { ModelDefault } from './api.ts';
import { modelOf } from '../../src/contract/run-facts.ts';
import { formatCost } from './format.ts';

/** Choix proposés au lancement, du moins cher au plus cher ; le serveur et le CLI revérifient la liste. */
export const MODEL_CHOICES = ['haiku', 'sonnet', 'opus'] as const;
export type ModelChoice = typeof MODEL_CHOICES[number];

const NBSP = ' ';
const FAMILIES: Record<string, string> = { haiku: 'Haiku', sonnet: 'Sonnet', opus: 'Opus', fable: 'Fable' };
/** `claude-<famille>-<majeure>[-<mineure>][-<date>][[contexte]]`, ou l'alias seul. */
const MODEL_ID = /^(?:claude-)?(haiku|sonnet|opus|fable)(?:-(\d{1,2})(?:-(\d{1,2}))?)?(?:-\d{8})?(?:\[[^\]]*\])?$/;

/** Nom court : « Sonnet 5.5 » pour `claude-sonnet-5-5`, « Opus » pour l'alias ; un identifiant inconnu reste tel quel. */
export function modelLabel(id: string): string {
  const match = MODEL_ID.exec(id.toLowerCase());
  if (!match) return id;
  const [, family, major, minor] = match;
  const version = major === undefined ? '' : ` ${major}${minor === undefined ? '' : `.${minor}`}`;
  return `${FAMILIES[family!]}${version}`;
}

export interface ModelOption {
  /** null : défaut de l'action, aucun `model` envoyé. */
  value: ModelChoice | null;
  label: string;
  note: string | null;
}

/**
 * Options du sélecteur : le défaut de l'action en tête (manifeste ou `defaultModel`, fiche d'agent, Claude Code), puis
 * les alias qui en diffèrent. Sans `modelDefault` (ancien serveur, action non claude), aucune option : pas de sélecteur.
 */
export function modelOptions(fallback: ModelDefault | null | undefined): ModelOption[] {
  if (!fallback) return [];
  const label = fallback.kind === 'named' ? modelLabel(fallback.name) : fallback.kind === 'agent' ? 'Fiche d’agent' : 'Claude Code';
  const same = fallback.kind === 'named' ? fallback.name : null;
  return [
    { value: null, label, note: 'défaut' },
    ...MODEL_CHOICES.filter((choice) => choice !== same).map((choice) => ({ value: choice, label: modelLabel(choice), note: null })),
  ];
}

/**
 * Modèle affiché d'un run : celui relevé dans `system/init`, sinon celui demandé par l'action (`facts.requestedModel`,
 * projeté par le serveur, ADR-0060) ; null sinon.
 */
export function shownModelLabel(model: string | null | undefined, requested: string | null | undefined): string | null {
  if (typeof model === 'string' && model !== '') return modelLabel(model);
  return typeof requested === 'string' && requested.trim() !== '' ? modelLabel(requested) : null;
}

/** Même lecture à partir d'un meta (avant ADR-0060) : gardée pour ses tests, l'écran passe par `shownModelLabel`. */
export function runModelLabel(model: string | null | undefined, meta: Record<string, unknown> | null): string | null {
  return shownModelLabel(model, modelOf(meta));
}

/** Une ligne par modèle (« Sonnet 5.5 : 0,42 $ »), du plus cher au moins cher, à partir de deux modèles ; sinon rien. */
export function costByModelLines(costByModel: Record<string, number> | null | undefined): string[] {
  if (!costByModel) return [];
  const entries = Object.entries(costByModel).filter(([, cost]) => Number.isFinite(cost));
  if (entries.length < 2) return [];
  return entries.sort(([, a], [, b]) => b - a).map(([model, cost]) => `${modelLabel(model)}${NBSP}: ${formatCost(cost)}`);
}
