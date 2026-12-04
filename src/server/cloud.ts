// Runs cloud vus du serveur (#7, ADR-0056) : avertissements de santé et routine d'une action, tirés des fichiers des runs
// (dernier rapatriement réussi et son `cloud.json`). Rien n'est gardé qu'on ne puisse relire (ADR-0003).

import { readFileSync, statSync } from 'node:fs';
import type { Action } from '../registry/schema.ts';
import { packPath } from '../cloud/pack.ts';
import { isIsoInstant } from '../cloud/run-cloud.ts';
import type { RunStatus } from '../runs/status.ts';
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

/**
 * Dernier rapatriement réussi qui a lu les routines (`cloud.json` présent) : un matin où `RemoteTrigger` a échoué ne
 * fait pas oublier les routines lues la veille. Dix rapatriements au plus sont regardés.
 */
export function lastRoutineRead(
  runs: readonly IndexedRun[], actionId: string, readCloud: (id: string) => CloudFile | null,
): { run: IndexedRun; file: CloudFile } | null {
  const done = runs
    .filter((entry) => entry.meta.actionId === actionId && (entry.meta.status === 'OK' || entry.meta.status === 'PARTIEL'))
    .sort((a, b) => (a.meta.createdAt < b.meta.createdAt ? 1 : a.meta.createdAt > b.meta.createdAt ? -1 : 0));
  for (const run of done.slice(0, 10)) {
    const file = readCloud(run.folder);
    if (file !== null) return { run, file };
  }
  return null;
}

/** Lecteur de `cloud.json` mis en cache par run (écrit avant l'issue du run, il ne change plus une fois le run fini). */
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
  const file = lastRoutineRead(runs, retrieval.id, readCloud)?.file ?? null;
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
  const read = lastRoutineRead(runs, retrievalId, readCloud);
  if (read === null) return null;
  return { luLe: read.file.luLe, routine: read.file.routines.find((item) => item.action === actionId) ?? null, runId: read.run.folder };
}

/** Un run de rapatriement tel que l'Historique et la fiche d'action le montrent. */
export interface RetrievalRunRef {
  id: string;
  status: RunStatus;
  createdAt: string;
  endedAt: string | null;
}

/**
 * État du rapatriement pour le bouton « Rapatrier » (ADR-0056) : l'action qui rapatrie, son dernier run (quel que soit son
 * statut : un run EN_COURS montre « Vérification… »), la fin du dernier run réussi et le nombre de runs qu'il a rapatriés.
 */
export interface RetrievalView {
  actionId: string;
  label: string;
  last: RetrievalRunRef | null;
  verifieLe: string | null;
  verifieRun: string | null;
  rapatries: number;
}

const retrievalRef = (entry: IndexedRun): RetrievalRunRef => ({
  id: entry.folder, status: entry.meta.status, createdAt: entry.meta.createdAt, endedAt: entry.meta.endedAt,
});

/** Action de rapatriement (`fournit: depots`) du registre, seulement si le déport est actif et qu'une action `cloud: true` existe. */
export function retrievalAction(actions: readonly Action[], dropPage: string | null): Action | null {
  if (dropPage === null) return null;
  if (!actions.some((action) => action.runner === 'claude' && action.cloud === true)) return null;
  return actions.find((action) => action.runner === 'claude' && action.provides === 'depots') ?? null;
}

export function retrievalView(actions: readonly Action[], runs: readonly IndexedRun[], dropPage: string | null): RetrievalView | null {
  const action = retrievalAction(actions, dropPage);
  if (action === null) return null;
  let last: IndexedRun | null = null;
  for (const entry of runs) {
    if (entry.meta.actionId === action.id && (last === null || entry.meta.createdAt > last.meta.createdAt)) last = entry;
  }
  const ok = lastRetrieval(runs, action.id);
  const rapatries = ok === null ? 0 : runs.filter((entry) => entry.meta.cloud?.rapatrieDe === ok.folder).length;
  return {
    actionId: action.id, label: action.label, last: last === null ? null : retrievalRef(last),
    verifieLe: ok?.meta.endedAt ?? null, verifieRun: ok?.folder ?? null, rapatries,
  };
}

/** Paquet d'une action tel que la fiche le montre : date de construction et commit du fournisseur (null hors git). */
export interface PackInfo {
  construitLe: string;
  commit: string | null;
}

/** Taille au-delà de laquelle le paquet n'est pas analysé : 4 Mo de fichiers, plus l'enveloppe JSON. */
const MAX_PACK_FILE_BYTES = 6 * 1024 * 1024;

/**
 * Lecteur du paquet `state/cloud/<action>.json` (jusqu'à 4 Mo) : relu seulement quand sa taille ou sa date changent. Fichier
 * absent ou mal formé : null. Donnée synchronisée : seules la date et un commit hexadécimal en sortent.
 */
export function packInfoReader(pathOf: (actionId: string) => string = (actionId) => packPath(actionId)): (actionId: string) => PackInfo | null {
  const cache = new Map<string, { key: string; info: PackInfo | null }>();
  return (actionId) => {
    const file = pathOf(actionId);
    let key: string;
    try {
      const stat = statSync(file);
      key = `${stat.size}:${stat.mtimeMs}`;
    } catch {
      cache.delete(actionId);
      return null;
    }
    const cached = cache.get(actionId);
    if (cached?.key === key) return cached.info;
    let info: PackInfo | null = null;
    try {
      if (Number(key.split(':')[0]) > MAX_PACK_FILE_BYTES) throw new Error('paquet trop gros');
      const raw = JSON.parse(readFileSync(file, 'utf8')) as { construitLe?: unknown; source?: { commit?: unknown } | null };
      if (isIsoInstant(raw.construitLe)) {
        const commit = raw.source?.commit;
        info = { construitLe: raw.construitLe, commit: typeof commit === 'string' && /^[0-9a-f]{7,64}$/.test(commit) ? commit.slice(0, 12) : null };
      }
    } catch {
      info = null;
    }
    cache.set(actionId, { key, info });
    return info;
  };
}

/** Bloc « Routine cloud » de la fiche d'une action `cloud: true` (ADR-0056, maquette docs/design/cloud-7). */
export interface ActionCloudView {
  /** Fin du rapatriement qui a lu les routines ; null : jamais lues (aucun rapatriement réussi, ou `cloud.json` absent). */
  luLe: string | null;
  /** Routine lue à ce moment ; null si elle n'existait pas (ou jamais lue). Ni l'id de la routine ni ses passages. */
  routine: { nom: string; horaire: string | null; active: boolean | null; prochain: string | null } | null;
  /** Dernier run rapatrié de l'action : départ dans le cloud et statut. */
  dernier: { id: string; status: RunStatus; debut: string } | null;
  paquet: PackInfo | null;
  retrieval: RetrievalView;
}

export function actionCloudView(
  action: Action, retrieval: RetrievalView | null, runs: readonly IndexedRun[], readCloud: (id: string) => CloudFile | null,
  readPack: (actionId: string) => PackInfo | null,
): ActionCloudView | null {
  if (retrieval === null || action.runner !== 'claude' || action.cloud !== true) return null;
  const read = routineOf(action.id, retrieval.actionId, runs, readCloud);
  let latest: IndexedRun | null = null;
  const startOf = (entry: IndexedRun) => entry.meta.cloud?.debut ?? entry.meta.createdAt;
  for (const entry of runs) {
    if (entry.meta.actionId !== action.id || !entry.meta.cloud) continue;
    if (latest === null || startOf(entry) > startOf(latest)) latest = entry;
  }
  const routine = read?.routine ?? null;
  return {
    luLe: read?.luLe ?? null,
    routine: routine === null ? null : { nom: routine.nom, horaire: routine.horaire, active: routine.active, prochain: routine.prochain },
    dernier: latest === null ? null : { id: latest.folder, status: latest.meta.status, debut: startOf(latest) },
    paquet: readPack(action.id),
    retrieval,
  };
}
