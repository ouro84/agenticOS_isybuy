// État de l'échelle d'autonomie servi par `GET /api/autonomy` (#44, ADR-0047). Pur : le fichier lu, le registre, les runs
// de l'index et l'horloge sont injectés. Le serveur n'écrit jamais `autonomie.json` : il lance `agenticos autonomie`.

import { consentPath } from '../federation/consent-file.ts';
import { statSync } from 'node:fs';
import { dayStart } from '../quality/calendar.ts';
import { DEFAULT_AUTO_RUNS_PER_DAY } from '../config.ts';
import type { QualityMark } from '../quality/mark.ts';
import { autonomyPath } from '../autonomy/file.ts';
import type { AutonomyLevel, AutonomyRead } from '../autonomy/file.ts';
import { autonomyStateOf } from '../autonomy/rules.ts';
import type { MeasuredDecision } from '../autonomy/rules.ts';

export interface AutonomyRunInput {
  id: string;
  actionId: string;
  createdAt: string;
  /** Marque déjà passée par `parseQualityMark`. */
  quality: QualityMark | null;
  /** La suite porte un champ `auto` valide : c'est un geste automatique. */
  auto: boolean;
  /** Le run porte un champ `declencheur` (valide ou non : un champ mal formé compte, ADR-0050) : départ d'un déclencheur d'événement. */
  declenche?: boolean;
}

export interface AutonomyGrantView { outil: string; at: string | null; accorde: boolean; proposable: boolean }

export interface ActionAutonomyView {
  niveau: AutonomyLevel;
  depuis: string | null;
  effectif: boolean;
  suspendue: { at: string; runIds: string[] } | null;
  accords: AutonomyGrantView[];
  streak: number;
  gestes30: number;
}

export interface AutonomyView {
  readable: boolean;
  error: string | null;
  pause: { active: boolean; at: string | null };
  actions: Record<string, ActionAutonomyView>;
  gestesToday: number;
  activeCount: number;
  /** Départs de déclencheur du jour local et plafond `autoRunsPerDay` (#45, ADR-0050). */
  declenches: { today: number; cap: number };
}

const DAY_MS = 86_400_000;

/** « D'affilée » : tel quel de suite jusqu'à la dernière décision (mêmes règles que `/api/quality`, ADR-0039). */
export function streakOf(decisions: readonly MeasuredDecision[]): number {
  const sorted = [...decisions].sort((a, b) => Date.parse(a.mark.at) - Date.parse(b.mark.at) || (a.runId < b.runId ? -1 : a.runId > b.runId ? 1 : 0));
  let streak = 0;
  for (let i = sorted.length - 1; i >= 0 && sorted[i]!.mark.verdict === 'tel-quel'; i--) streak += 1;
  return streak;
}

export function buildAutonomyView(input: {
  read: AutonomyRead;
  /** Actions claude valides du registre courant, avec leurs `proposable_tools`. */
  actions: ReadonlyArray<{ id: string; proposableTools: readonly string[] }>;
  runs: readonly AutonomyRunInput[];
  now: number;
  /** `autoRunsPerDay` de la configuration. */
  cap?: number;
}): AutonomyView {
  const { read, now } = input;
  const decisionsByAction = new Map<string, MeasuredDecision[]>();
  const gesturesByAction = new Map<string, number>();
  const todayFrom = dayStart(now);
  const monthFrom = now - 30 * DAY_MS;
  const tomorrow = dayStart(now, 1);
  let gestesToday = 0;
  let declenchesToday = 0;
  for (const run of input.runs) {
    if (run.quality !== null) {
      const list = decisionsByAction.get(run.actionId) ?? [];
      list.push({ runId: run.id, mark: run.quality });
      decisionsByAction.set(run.actionId, list);
    }
    if (run.declenche === true) {
      const created = Date.parse(run.createdAt);
      if (!Number.isNaN(created) && created >= todayFrom && created < tomorrow) declenchesToday += 1;
    }
    if (run.auto) {
      const created = Date.parse(run.createdAt);
      if (!Number.isNaN(created) && created >= monthFrom && created <= now) {
        gesturesByAction.set(run.actionId, (gesturesByAction.get(run.actionId) ?? 0) + 1);
      }
      if (!Number.isNaN(created) && created >= todayFrom && created <= now) gestesToday += 1;
    }
  }

  const actions: Record<string, ActionAutonomyView> = {};
  let activeCount = 0;
  for (const action of input.actions) {
    const decisions = decisionsByAction.get(action.id) ?? [];
    const state = autonomyStateOf(read, action.id, decisions);
    const granted = new Map(state.accords.map((accord) => [accord.outil, accord.at]));
    const tools = [...action.proposableTools, ...[...granted.keys()].filter((tool) => !action.proposableTools.includes(tool))];
    if (state.effective) activeCount += 1;
    actions[action.id] = {
      niveau: state.niveau,
      depuis: state.depuis,
      effectif: state.effective,
      suspendue: state.suspended,
      accords: tools.map((outil) => ({
        outil, at: granted.get(outil) ?? null, accorde: granted.has(outil), proposable: action.proposableTools.includes(outil),
      })),
      streak: streakOf(decisions),
      gestes30: gesturesByAction.get(action.id) ?? 0,
    };
  }
  const pause = read.state === 'invalid' ? null : read.file.pause;
  return {
    readable: read.state !== 'invalid',
    error: read.state === 'invalid' ? read.error : null,
    pause: { active: pause?.active === true, at: pause?.at ?? null },
    actions,
    gestesToday,
    activeCount,
    declenches: { today: declenchesToday, cap: input.cap ?? DEFAULT_AUTO_RUNS_PER_DAY },
  };
}

/**
 * Sonde de `autonomie.json` pour le hub SSE : vrai quand `mtime` ou la taille changent depuis l'appel précédent (le premier

 * mémorise seulement), fichier apparu ou disparu compris. Aucune lecture du contenu.
 */
export function autonomyFileProbe(file: () => string = autonomyPath): () => boolean {
  let last: string | null = null;
  return () => {
    let signature: string;
    try {
      const stat = statSync(file());
      signature = `${stat.mtimeMs}:${stat.size}`;
    } catch (error) {
      signature = `absent:${(error as NodeJS.ErrnoException).code ?? 'erreur'}`;
    }
    const changed = last !== null && signature !== last;
    last = signature;
    return changed;
  };
}

/** Sonde de `fournisseurs.json` (#11), même règle que `autonomyFileProbe` : `mtime:size`, jamais de lecture du contenu. */
export const providersFileProbe = (): (() => boolean) => autonomyFileProbe(consentPath);
