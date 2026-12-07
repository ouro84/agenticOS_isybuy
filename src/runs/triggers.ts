// Lecture de `runs/` pour les garde-fous des départs automatiques (#45, ADR-0050). Échec fermé, comme ADR-0047 : un dossier
// illisible, un meta.json présent mais illisible ou mal formé, ou plus de 5 000 runs dans la fenêtre rendent `unreadable`
// et rien ne part. Seuls les dossiers dont l'id est daté dans la fenêtre de 90 jours sont lus. Appelé sous le verrou de la
// file par `launchRun`, jamais ailleurs.

import { DEDUP_WINDOW_DAYS } from '../autonomy/triggers.ts';
import type { TriggerRun } from '../autonomy/triggers.ts';
import { closedReason, FAIL_CLOSED, MAX_AUTO_SCAN_RUNS, scanRuns } from './reader.ts';
import type { RunsSnapshot } from './reader.ts';
import { isRunIdShape, runsDir } from './store.ts';
import type { RunMeta } from './store.ts';

const DAY_MS = 86_400_000;

export interface TriggerScan {
  runs: TriggerRun[];
  unreadable: string | null;
}

/**
 * Runs des 90 derniers jours (un jour de marge sur l'id, daté en heure locale), en échec fermé : la raison d'une lecture
 * incomplète (sans préfixe ni suite), sinon les meta.json normalisés, l'id du dossier faisant foi. Partagé par les
 * départs de déclencheur (`collectTriggerRuns`) et les runs rapatriés (`importedCloudKeys`, ADR-0056). `snapshot` :
 * l'instantané de la section critique (#189), qui remplace `dir`.
 */
export function scanDedupWindow(
  now: number, dir: string = runsDir(), snapshot?: RunsSnapshot,
): { metas: RunMeta[]; unreadable: null } | { metas: null; unreadable: string } {
  const scan = scanRuns({
    dir, ...(snapshot && { snapshot }), accept: isRunIdShape, since: now - (DEDUP_WINDOW_DAYS + 1) * DAY_MS, listError: 'fail', max: MAX_AUTO_SCAN_RUNS, policy: FAIL_CLOSED,
  });
  if (!scan.ok) return { metas: null, unreadable: closedReason(scan.failure, `plus de ${MAX_AUTO_SCAN_RUNS} runs dans les ${DEDUP_WINDOW_DAYS} derniers jours`) };
  return { metas: scan.runs.map((run) => run.meta), unreadable: null };
}

/**
 * Runs des 90 derniers jours (un jour de marge sur l'id, daté en heure locale), avec leur champ `declencheur` revalidé
 * par `normalizeMeta` : absent = run sans déclencheur, `null` = champ mal formé. `snapshot` : instantané de la section
 * critique (#189).
 */
export function collectTriggerRuns(now: number, dir: string = runsDir(), snapshot?: RunsSnapshot): TriggerScan {
  const scan = scanDedupWindow(now, dir, snapshot);
  if (scan.metas === null) return { runs: [], unreadable: `runs/ illisible : ${scan.unreadable} : rien d’automatique` };
  return {
    runs: scan.metas.map((meta) => ({ id: meta.id, actionId: meta.actionId, createdAt: meta.createdAt, ...(meta.declencheur !== undefined && { declencheur: meta.declencheur }) })),
    unreadable: null,
  };
}
