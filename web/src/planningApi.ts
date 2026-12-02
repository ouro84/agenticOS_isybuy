// Planification d'une action (#75, ADR-0051) : forme du champ `planning` de /api/actions et réglages par
// `POST /api/schedule/:actionId`. Le serveur n'écrit rien lui-même : il lance `agenticos schedule`, seul écrivain du
// Planificateur, relit le Planificateur et rend la planification de l'action.

import { ApiError } from './api.ts';
import type { Frequency } from '../../src/schedule/models.ts';

export type ReadOnlyReason = 'non-planifiable' | 'heritee' | 'hors-modeles' | 'commande';

export interface PlanningTask {
  /** Chemin de la tâche, ex. `\AgenticOS\audit-hygiene`. */
  path: string;
  state: string;
  enabled: boolean;
  nextRunAt: string | null;
  lastRunAt: string | null;
  modifiable: boolean;
  reason: ReadOnlyReason | null;
  /** Texte de la raison (libellé du déclencheur lu pour `hors-modeles`). */
  detail: string | null;
  frequency: Frequency | null;
  label: string;
  /** Jour d'ancrage du déclencheur reconnu (`YYYY-MM-DD`). */
  startDate: string | null;
  /** Paramètres écrits dans la commande de la tâche, hors défauts. */
  params: Record<string, string>;
  reprisable: boolean;
}

export interface ChoosableParam {
  name: string;
  pattern: string;
  default: string | null;
}

export interface PlanningView {
  scheduleFolder: string;
  /** Pourquoi la planification est indisponible (dossier hors `taskFolders`), sinon null. */
  unavailable: string | null;
  planifiable: boolean;
  reason: string | null;
  choosable: ChoosableParam[];
  task: PlanningTask | null;
  /** Autres tâches du même nom dans d'autres dossiers lus. */
  others: string[];
}

export type ScheduleChange =
  | { op: 'set'; modele: Frequency; params?: Record<string, string> }
  | { op: 'enable' | 'disable' | 'delete' | 'reprendre' };

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === 'string';
const strOrNull = (v: unknown): boolean => v === null || isStr(v);
const REASONS: readonly unknown[] = ['non-planifiable', 'heritee', 'hors-modeles', 'commande'];

function isTask(v: unknown): v is PlanningTask {
  return (
    isObject(v) && isStr(v.path) && isStr(v.state) && typeof v.enabled === 'boolean' && strOrNull(v.nextRunAt) && strOrNull(v.lastRunAt) &&
    typeof v.modifiable === 'boolean' && (v.reason === null || REASONS.includes(v.reason)) && strOrNull(v.detail) &&
    (v.frequency === null || isObject(v.frequency)) && isStr(v.label) && strOrNull(v.startDate) && isObject(v.params) && typeof v.reprisable === 'boolean'
  );
}

/** Forme de `planning` : un serveur plus ancien ne l'envoie pas (undefined), l'interface n'affiche alors rien. */
export function isPlanningView(v: unknown): v is PlanningView {
  return (
    isObject(v) && isStr(v.scheduleFolder) && strOrNull(v.unavailable) && typeof v.planifiable === 'boolean' && strOrNull(v.reason) &&
    Array.isArray(v.choosable) && v.choosable.every((p) => isObject(p) && isStr(p.name) && isStr(p.pattern) && strOrNull(p.default)) &&
    (v.task === null || isTask(v.task)) && Array.isArray(v.others) && v.others.every(isStr)
  );
}

const UNREACHABLE = 'Le serveur iZy OS ne répond pas. Vérifier que « agenticos serve » tourne.';

async function errorOf(res: Response): Promise<ApiError> {
  let message = `Erreur ${res.status}`;
  try {
    const body: unknown = await res.json();
    if (isObject(body) && isStr(body.error) && body.error !== '') message = body.error;
    // Refus motivé du CLI (409 `cli-refused`) ou échec du Planificateur (503) : la raison dit quoi corriger.
    if (isObject(body) && isStr(body.reason) && body.reason !== '') message = `${message} : ${body.reason}`;
  } catch {
    // corps illisible : le message générique reste
  }
  return new ApiError(res.status, message);
}

/** POST /api/schedule/:actionId. Rend la planification relue après l'écriture. */
export async function postSchedule(actionId: string, change: ScheduleChange, signal?: AbortSignal): Promise<PlanningView> {
  let res: Response;
  try {
    res = await fetch(`/api/schedule/${encodeURIComponent(actionId)}`, {
      method: 'POST',
      signal,
      headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'X-AgenticOS': '1' },
      body: JSON.stringify(change),
    });
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new ApiError(0, UNREACHABLE);
  }
  if (!res.ok) throw await errorOf(res);
  const body: unknown = await res.json();
  if (!isObject(body) || !isPlanningView(body.planning)) throw new ApiError(502, 'Réponse de /api/schedule inattendue.');
  return body.planning;
}
