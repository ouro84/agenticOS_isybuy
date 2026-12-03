// Garde-fous des départs automatiques (issue #45, ADR-0050) : règles pures. Ni E/S ni horloge : le fichier d'autonomie lu,
// les runs récents lus (par `src/runs/triggers.ts`), l'heure et le plafond sont injectés.
// `agenticos run <action> --declencheur <source> --evenement <clé>` passe par `triggerDecision` sous le verrou de la file,
// avant `createRun` ; un run sans `--declencheur` n'entre jamais ici.

import { dayStart } from '../quality/calendar.ts';
import type { AutonomyRead } from './file.ts';

/** Nom d'un déclencheur : `sonde-jira`. */
export const SOURCE_PATTERN = /^[a-z0-9][a-z0-9-]{0,39}$/;
/** Clé d'événement : `jira:IDT-123:recette`. JavaScript n'accepte pas de saut de ligne avant `$` (≠ PowerShell). */
export const KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9:._-]{0,119}$/;
/** Fenêtre d'unicité d'une clé pour une action, et de lecture de `runs/`, en jours. */
export const DEDUP_WINDOW_DAYS = 90;
/** Rang maximal écrit : le plafond de la configuration est borné à 100. */
export const MAX_RANG = 100;

const DAY_MS = 86_400_000;
const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/;

/** Trace d'un départ de déclencheur, écrite une fois par `createRun` dans `meta.json`. */
export interface RunTrigger {
  source: string;
  cle: string;
  at: string;
  /** Numéro du départ dans la journée locale (1 à `autoRunsPerDay`). */
  rang: number;
}

/**
 * Ce que la décision lit d'un run : `declencheur` absent = run sans déclencheur ; `null` = champ présent mais mal formé
 * (compte dans le plafond, ne correspond à aucune clé).
 */
export interface TriggerRun {
  id: string;
  actionId: string;
  createdAt: string;
  declencheur?: RunTrigger | null;
}

export const sourceProblem = (value: string): string | null =>
  SOURCE_PATTERN.test(value) ? null : '--declencheur : nom de 1 à 40 caractères (minuscules, chiffres, tiret) attendu, par exemple sonde-jira';
export const keyProblem = (value: string): string | null =>
  KEY_PATTERN.test(value) ? null : '--evenement : clé de 1 à 120 caractères (lettres, chiffres, : . _ -) attendue, par exemple jira:IDT-123:recette';

/** Champ `declencheur` d'un meta.json relu (donnée synchronisée, donc modifiable) : forme stricte, sinon null. */
export function readRunTrigger(raw: unknown): RunTrigger | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const { source, cle, at, rang } = raw as Record<string, unknown>;
  if (typeof source !== 'string' || !SOURCE_PATTERN.test(source)) return null;
  if (typeof cle !== 'string' || !KEY_PATTERN.test(cle)) return null;
  if (typeof at !== 'string' || !ISO_INSTANT.test(at) || Number.isNaN(Date.parse(at))) return null;
  if (typeof rang !== 'number' || !Number.isInteger(rang) || rang < 1 || rang > MAX_RANG) return null;
  return { source, cle, at, rang };
}

export interface TriggerInput {
  now: number;
  pause: AutonomyRead;
  actionId: string;
  key: string;
  /** `autoRunsPerDay` de la configuration. */
  cap: number;
  /** Runs créés dans la fenêtre de 90 jours, tels que relus. */
  runs: readonly TriggerRun[];
  /** Raison d'une lecture incomplète de `runs/`, ou null. */
  unreadable: string | null;
}

export type TriggerDecision = { ok: true; rang: number } | { ok: false; code: 4 | 5; reason: string; duplicateOf?: string };

/**
 * Contrôles dans l'ordre de l'ADR-0050 : pause (illisible compris, échec fermé), lecture incomplète de `runs/` (une clé ou un
 * compte lus sur une lecture partielle ne prouveraient rien), clé déjà vue pour cette action, plafond du jour local. Un refus n'écrit rien : la clé n'est consommée qu'à la création du run.
 */
export function triggerDecision(input: TriggerInput): TriggerDecision {
  const { now, pause, actionId, key, cap, runs, unreadable } = input;
  if (pause.state === 'invalid') return { ok: false, code: 5, reason: `${pause.error} : rien d’automatique` };
  if (pause.file.pause?.active === true) return { ok: false, code: 5, reason: 'pause autonome active' };

  if (unreadable !== null) return { ok: false, code: 5, reason: unreadable };

  const windowStart = now - DEDUP_WINDOW_DAYS * DAY_MS;
  for (const run of runs) {
    if (run.actionId !== actionId || !run.declencheur || run.declencheur.cle !== key) continue;
    const created = Date.parse(run.createdAt);
    if (Number.isNaN(created) || created < windowStart) continue;
    return { ok: false, code: 4, reason: `l’événement ${key} a déjà lancé ${actionId} (run ${run.id})`, duplicateOf: run.id };
  }

  const todayFrom = dayStart(now);
  const todayTo = dayStart(now, 1);
  let today = 0;
  for (const run of runs) {
    if (run.declencheur === undefined) continue;
    const created = Date.parse(run.createdAt);
    if (!Number.isNaN(created) && created >= todayFrom && created < todayTo) today += 1;
  }
  if (today >= cap) {
    return { ok: false, code: 5, reason: cap === 0 ? 'plafond de départs automatiques à 0 : tout départ d’événement est coupé' : `plafond de ${cap} départs automatiques atteint aujourd’hui` };
  }

  return { ok: true, rang: today + 1 };
}
