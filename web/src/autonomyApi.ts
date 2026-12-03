// Échelle d'autonomie (#44, ADR-0047) : lecture de `GET /api/autonomy` et réglages par `POST /api/autonomy/...`.
// Le serveur n'écrit rien : il lance `agenticos autonomie`, seul écrivain de `state/autonomie.json`, puis relit le fichier.

import { ApiError } from './api.ts';
import type { BusEvent } from './events.ts';

/** Événements du flux qui font relire l'état d'autonomie : ceux des listes, et `autonomy` (pastille et bandeau d'accord, #45). */
export const autonomyRelevant = (event: BusEvent): boolean =>
  event.type === 'autonomy' || ['hello', 'tick', 'run', 'removed', 'end', 'rescan'].includes(event.type);

export type AutonomyLevel = 'demander' | 'apres-5' | 'automatique';

export const AUTONOMY_LEVELS: readonly AutonomyLevel[] = ['demander', 'apres-5', 'automatique'];

export const levelLabel = (level: AutonomyLevel): string =>
  level === 'demander' ? 'Demander' : level === 'apres-5' ? 'Après 5' : 'Automatique';

export interface AutonomyGrant {
  /** Nom MCP complet, chaîne du registre. */
  outil: string;
  /** Date de l'accord ; null pour un outil proposable sans accord. */
  at: string | null;
  /** Accord enregistré. */
  accorde: boolean;
  /** Outil encore proposable au registre (un accord sur un outil retiré ne joue pas). */
  proposable: boolean;
}

export interface ActionAutonomy {
  niveau: AutonomyLevel;
  /** Date du passage en automatique ; null hors niveau automatique. */
  depuis: string | null;
  /** Le geste automatique joue maintenant (niveau, suspension, pause et fichier lisible compris). */
  effectif: boolean;
  /** Deux décisions d'affilée retouchées ou rejetées après `depuis`. */
  suspendue: { at: string; runIds: string[] } | null;
  /** Outils proposables du registre et accords (y compris sur un outil qui n'est plus proposable). */
  accords: AutonomyGrant[];
  /** Série « d'affilée » (mêmes règles que /api/quality). */
  streak: number;
  /** Gestes automatiques sur 30 jours. */
  gestes30: number;
}

export interface AutonomyState {
  /** Fichier lisible ; sinon rien d'automatique (échec fermé) et `error` le dit. */
  readable: boolean;
  error: string | null;
  pause: { active: boolean; at: string | null };
  /** Actions du registre, par id. Une action absente du fichier est « apres-5 ». */
  actions: Record<string, ActionAutonomy>;
  /** Gestes automatiques du jour local, toutes actions. */
  gestesToday: number;
  /** Actions au niveau automatique et non suspendues. */
  activeCount: number;
  /** Départs de déclencheur du jour local et plafond par jour (#45, ADR-0050). Absent d'un ancien serveur. */
  declenches?: { today: number; cap: number };
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === 'string';
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const strOrNull = (v: unknown): boolean => v === null || isStr(v);
const isLevel = (v: unknown): v is AutonomyLevel => v === 'demander' || v === 'apres-5' || v === 'automatique';

function isGrant(v: unknown): v is AutonomyGrant {
  return isObject(v) && isStr(v.outil) && strOrNull(v.at) && typeof v.accorde === 'boolean' && typeof v.proposable === 'boolean';
}

function isActionAutonomy(v: unknown): v is ActionAutonomy {
  if (!isObject(v)) return false;
  const s = v.suspendue;
  return (
    isLevel(v.niveau) && strOrNull(v.depuis) && typeof v.effectif === 'boolean' &&
    (s === null || (isObject(s) && isStr(s.at) && Array.isArray(s.runIds) && s.runIds.every(isStr))) &&
    Array.isArray(v.accords) && v.accords.every(isGrant) && isNum(v.streak) && isNum(v.gestes30)
  );
}

export function isAutonomyState(v: unknown): v is AutonomyState {
  if (!isObject(v)) return false;
  const pause = v.pause;
  return (
    typeof v.readable === 'boolean' && strOrNull(v.error) &&
    isObject(pause) && typeof pause.active === 'boolean' && strOrNull(pause.at) &&
    isObject(v.actions) && Object.values(v.actions).every(isActionAutonomy) &&
    isNum(v.gestesToday) && isNum(v.activeCount) &&
    (v.declenches === undefined || (isObject(v.declenches) && isNum(v.declenches.today) && isNum(v.declenches.cap)))
  );
}

const UNREACHABLE = 'Le serveur iZy OS ne répond pas. Vérifier que « agenticos serve » tourne.';

async function errorOf(res: Response): Promise<ApiError> {
  let message = `Erreur ${res.status}`;
  try {
    const body: unknown = await res.json();
    if (isObject(body) && isStr(body.error) && body.error !== '') message = body.error;
    // Refus motivé du CLI (409 `cli-refused`) : la raison dit quoi corriger (« outil absent des proposable_tools… »).
    if (isObject(body) && isStr(body.reason) && body.reason !== '') message = `${message} : ${body.reason}`;
  } catch {
    // corps illisible : le message générique reste
  }
  return new ApiError(res.status, message);
}

/** GET /api/autonomy. Échec réseau : ApiError(0) ; corps de mauvaise forme : ApiError(502). */
export async function fetchAutonomy(signal?: AbortSignal): Promise<AutonomyState> {
  let res: Response;
  try {
    res = await fetch('/api/autonomy', { signal, headers: { Accept: 'application/json' } });
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new ApiError(0, UNREACHABLE);
  }
  if (!res.ok) throw await errorOf(res);
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    throw new ApiError(502, 'Réponse de /api/autonomy illisible.');
  }
  if (!isAutonomyState(body)) throw new ApiError(502, 'Réponse de /api/autonomy inattendue : version du serveur différente de l’interface ?');
  return body;
}

async function post(url: string, payload: Record<string, unknown>, signal?: AbortSignal): Promise<AutonomyState> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      signal,
      headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'X-AgenticOS': '1' },
      body: JSON.stringify(payload),
    });
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new ApiError(0, UNREACHABLE);
  }
  if (!res.ok) throw await errorOf(res);
  const body: unknown = await res.json();
  if (!isAutonomyState(body)) throw new ApiError(502, 'Réponse de /api/autonomy inattendue.');
  return body;
}

/** Change le niveau d'une action. `automatique` pose une nouvelle date (lève une suspension). */
export const setLevel = (actionId: string, niveau: AutonomyLevel, signal?: AbortSignal) =>
  post(`/api/autonomy/${encodeURIComponent(actionId)}`, { niveau }, signal);

/** Accorde un outil proposable à l'action (second clic du dialogue). */
export const grantTool = (actionId: string, outil: string, signal?: AbortSignal) =>
  post(`/api/autonomy/${encodeURIComponent(actionId)}`, { accorder: outil }, signal);

/** Retire l'accord d'un outil. */
export const revokeTool = (actionId: string, outil: string, signal?: AbortSignal) =>
  post(`/api/autonomy/${encodeURIComponent(actionId)}`, { retirer: outil }, signal);

/** Pause autonome globale. */
export const setPause = (active: boolean, signal?: AbortSignal) => post('/api/autonomy/pause', { active }, signal);

/** Nom court d'un outil MCP (`mcp__serveur__outil` → `outil`). */
export const toolShortName = (tool: string): string => {
  const parts = tool.split('__');
  return parts.length >= 3 ? parts.slice(2).join('__') : tool;
};
