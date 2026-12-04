// Runs cloud vus du serveur (#7, ADR-0056) : avertissements de santé et routine d'une action, tirés des fichiers des runs
// (dernier rapatriement réussi et son `cloud.json`). Rien n'est gardé qu'on ne puisse relire (ADR-0003).

import type { Action } from '../registry/schema.ts';
import { readCloudFile } from '../cloud/retrieve.ts';
import type { CloudFile } from '../cloud/retrieve.ts';
import type { HealthEntry } from './health.ts';
import type { IndexedRun } from './index.ts';

/** Sans rapatriement réussi depuis 48 h, les runs cloud ne reviennent plus : avertissement `cloud-rapatriement`. */
export const RETRIEVAL_STALE_MS = 48 * 3_600_000;

export type CloudRoutineView = CloudFile['routines'][number];

/** Dernier run OK ou PARTIEL de l'action de rapatriement (`fournit: depots`), ou null. */
export function lastRetrieval(runs: readonly IndexedRun[], actionId: string): IndexedRun | null {
  let latest: IndexedRun | null = null;
  for (const entry of runs) {
    if (entry.meta.actionId !== actionId || (entry.meta.status !== 'OK' && entry.meta.status !== 'PARTIEL')) continue;
    if (latest === null || entry.meta.createdAt > latest.meta.createdAt) latest = entry;
  }
  return latest;
}

/** Lecteur de `cloud.json` mis en cache par run (le fichier ne change plus une fois le run fini). */
export function cloudFileReader(read: (id: string) => CloudFile | null = readCloudFile): (id: string) => CloudFile | null {
  let cached: { id: string; file: CloudFile | null } | null = null;
  return (id) => {
    if (cached?.id !== id) cached = { id, file: read(id) };
    return cached.file;
  };
}

/**
 * Avertissements des runs cloud, seulement si le déport est actif (`cloudDropPage`) et qu'une action `cloud: true` existe :
 * aucun rapatriement réussi depuis 48 h (`cloud-rapatriement`), action sans routine ou routine désactivée d'après le dernier
 * `cloud.json` (`cloud-routine:<action>`). Pure, hors lecture de `cloud.json`.
 */
export function cloudHealth(
  actions: readonly Action[], runs: readonly IndexedRun[], now: number, dropPage: string | null, readCloud: (id: string) => CloudFile | null,
): HealthEntry[] {
  if (dropPage === null) return [];
  const cloud = actions.filter((action) => action.runner === 'claude' && action.cloud === true);
  if (cloud.length === 0) return [];
  const at = new Date(now).toISOString();
  const retrieval = actions.find((action) => action.runner === 'claude' && action.provides === 'depots');
  if (retrieval === undefined) {
    return [{ id: 'cloud-rapatriement', level: 'warning', at, message: 'Aucune action ne rapatrie les runs cloud (fournit: depots) : ils ne reviendront pas.' }];
  }
  const latest = lastRetrieval(runs, retrieval.id);
  const entries: HealthEntry[] = [];
  const endedAt = latest?.meta.endedAt ?? null;
  if (latest === null || endedAt === null || now - Date.parse(endedAt) > RETRIEVAL_STALE_MS) {
    entries.push({
      id: 'cloud-rapatriement', level: 'warning', at,
      message: latest === null
        ? 'Aucun rapatriement des runs cloud réussi pour l’instant : lancer « Rapatrier ».'
        : 'Aucun rapatriement des runs cloud réussi depuis 48 h : les runs faits sur claude.ai ne reviennent pas. Lancer « Rapatrier ».',
      ...(latest !== null && { runId: latest.folder }),
    });
  }
  const file = latest === null ? null : readCloud(latest.folder);
  if (file === null) return entries;
  for (const action of cloud) {
    const routine = file.routines.find((item) => item.action === action.id);
    if (routine === undefined) {
      entries.push({ id: `cloud-routine:${action.id}`, level: 'warning', at, message: `« ${action.label} » : aucune routine « iZy OS · ${action.id} » sur claude.ai, l’action ne tourne pas poste éteint.` });
    } else if (routine.active === false) {
      entries.push({ id: `cloud-routine:${action.id}`, level: 'warning', at, message: `« ${action.label} » : la routine claude.ai est désactivée.` });
    }
  }
  return entries;
}

/** Routine d'une action cloud d'après le dernier rapatriement réussi : `luLe` et la routine, ou `routine: null` si elle manque. */
export function routineOf(
  actionId: string, retrievalId: string | null, runs: readonly IndexedRun[], readCloud: (id: string) => CloudFile | null,
): { luLe: string; routine: CloudRoutineView | null; runId: string } | null {
  if (retrievalId === null) return null;
  const latest = lastRetrieval(runs, retrievalId);
  if (latest === null) return null;
  const file = readCloud(latest.folder);
  if (file === null) return null;
  return { luLe: file.luLe, routine: file.routines.find((item) => item.action === actionId) ?? null, runId: latest.folder };
}
