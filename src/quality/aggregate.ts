// Agrégats de la mesure de qualité (issue #42, ADR-0039) : comptes, coût, temps machine, temps de décision.
// Pur : aucune lecture de disque, aucune horloge. L'entrée est construite par l'appelant depuis l'index en mémoire.

import type { QualityMark } from './mark.ts';
import type { Range } from './calendar.ts';

export interface QualityRun {
  id: string;
  actionId: string;
  providerId: string | null;
  status: string;
  endedAt: string | null;
  durationMs: number | null;
  /** Différentiel pour une suite (ADR-0012). */
  costUsd: number | null;
  /** Déjà passée par `parseQualityMark`. */
  quality: QualityMark | null;
  /** Fin de référence du temps de décision (fin du run décidé ; pour une révision, du dernier run de la chaîne). */
  decidedEndAt: string | null;
}

export interface RunCounts { total: number; ok: number; partial: number; failed: number; stopped: number }

/** `okRate` : pourcentage 0 à 100, une décimale ; null sans run. */
export interface DayFigures {
  runs: RunCounts;
  okRate: number | null;
  costUsd: number;
  machineMs: number;
  decisions: number;
  decisionMedianMs: number | null;
}

/** D222 : A_VALIDER et A_REPONDRE comptent OK ; ARRETE à part. Un statut inconnu n'entre que dans `total`. */
const OK_STATUSES = new Set(['OK', 'A_VALIDER', 'A_REPONDRE']);
const FAILED_STATUSES = new Set(['ECHEC', 'TIMEOUT']);

const toMs = (iso: string | null): number | null => {
  if (iso === null) return null;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : t;
};

/** Instant de fin d'un run fini, ou null. */
export const endedMs = (run: QualityRun): number | null => toMs(run.endedAt);

const within = (t: number | null, range: Range): t is number => t !== null && t >= range.from && t < range.to;

/** Runs finis dont la fin tombe dans `range` ([from, to[). */
export const runsEndedIn = (runs: readonly QualityRun[], range: Range): QualityRun[] =>
  runs.filter((run) => within(endedMs(run), range));

/** Médiane ; moyenne des deux du milieu pour un nombre pair ; null si vide. */
export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

export function countRuns(runs: readonly QualityRun[]): RunCounts {
  const counts: RunCounts = { total: runs.length, ok: 0, partial: 0, failed: 0, stopped: 0 };
  for (const run of runs) {
    if (OK_STATUSES.has(run.status)) counts.ok += 1;
    else if (run.status === 'PARTIEL') counts.partial += 1;
    else if (FAILED_STATUSES.has(run.status)) counts.failed += 1;
    else if (run.status === 'ARRETE') counts.stopped += 1;
  }
  return counts;
}

export interface Decision { run: QualityRun; mark: QualityMark; at: number }

/** Décisions (runs portant une marque) dont le `quality.at` tombe dans `range`. */
export function decisionsIn(runs: readonly QualityRun[], range: Range): Decision[] {
  const out: Decision[] = [];
  for (const run of runs) {
    if (run.quality === null) continue;
    const at = toMs(run.quality.at);
    if (within(at, range)) out.push({ run, mark: run.quality, at });
  }
  return out;
}

/** Temps de décision en ms : `at − decidedEndAt`, gardé s'il est ≥ 0. */
export function decisionTimes(decisions: readonly Decision[]): number[] {
  const times: number[] = [];
  for (const { run, at } of decisions) {
    const end = toMs(run.decidedEndAt);
    if (end !== null && at - end >= 0) times.push(at - end);
  }
  return times;
}

/** Un coût négatif (suite moins chère que son parent) compte pour 0. */
export const sumCost = (runs: readonly QualityRun[]): number => runs.reduce((sum, run) => sum + Math.max(0, run.costUsd ?? 0), 0);
export const sumMachine = (runs: readonly QualityRun[]): number => runs.reduce((sum, run) => sum + (run.durationMs ?? 0), 0);

/** Chiffres d'une fenêtre : runs par fin, décisions par `quality.at`. */
export function figuresIn(runs: readonly QualityRun[], range: Range): DayFigures {
  const ended = runsEndedIn(runs, range);
  const decisions = decisionsIn(runs, range);
  return {
    runs: countRuns(ended),
    okRate: okRateOf(countRuns(ended)),
    costUsd: sumCost(ended),
    machineMs: sumMachine(ended),
    decisions: decisions.length,
    decisionMedianMs: median(decisionTimes(decisions)),
  };
}

/** Arrondi à une décimale (frontière du contrat). */
export const round1 = (x: number): number => Math.round(x * 10) / 10;

/** Taux OK en pourcentage 0 à 100, une décimale ; null sans run. */
export const okRateOf = (counts: RunCounts): number | null => (counts.total === 0 ? null : round1((counts.ok / counts.total) * 100));
