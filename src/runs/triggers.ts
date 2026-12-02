// Lecture de `runs/` pour les garde-fous des départs automatiques (#45, ADR-0050). Échec fermé, comme ADR-0047 : un dossier
// illisible, un meta.json présent mais illisible ou mal formé, ou plus de 5 000 runs dans la fenêtre rendent `unreadable`
// et rien ne part. Seuls les dossiers dont l'id est daté dans la fenêtre de 90 jours sont lus. Appelé sous le verrou de la
// file par `launchRun`, jamais ailleurs.

import { readdirSync } from 'node:fs';
import path from 'node:path';
import { DEDUP_WINDOW_DAYS } from '../autonomy/triggers.ts';
import type { TriggerRun } from '../autonomy/triggers.ts';
import { MAX_AUTO_SCAN_RUNS, readJsonFile } from './auto.ts';
import { runIdTime } from './queue.ts';
import { isRunIdShape, normalizeMeta, runsDir } from './store.ts';
import type { RunMeta } from './store.ts';

const DAY_MS = 86_400_000;

export interface TriggerScan {
  runs: TriggerRun[];
  unreadable: string | null;
}

/**
 * Runs des 90 derniers jours (un jour de marge sur l'id, daté en heure locale), avec leur champ `declencheur` revalidé
 * par `normalizeMeta` : absent = run sans déclencheur, `null` = champ mal formé.
 */
export function collectTriggerRuns(now: number, dir: string = runsDir()): TriggerScan {
  const closed = (reason: string): TriggerScan => ({ runs: [], unreadable: `runs/ illisible : ${reason} : rien d’automatique` });
  let names: string[];
  try {
    names = readdirSync(dir).filter(isRunIdShape);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code ?? '';
    if (code !== 'ENOENT') return closed(`dossier des runs (${code || 'erreur'})`);
    names = [];
  }
  const from = now - (DEDUP_WINDOW_DAYS + 1) * DAY_MS;
  names = names.filter((name) => {
    const time = runIdTime(name);
    return time !== null && time >= from;
  });
  if (names.length > MAX_AUTO_SCAN_RUNS) return closed(`plus de ${MAX_AUTO_SCAN_RUNS} runs dans les ${DEDUP_WINDOW_DAYS} derniers jours`);
  const runs: TriggerRun[] = [];
  for (const name of names) {
    const read = readJsonFile(path.join(dir, name, 'meta.json'));
    if (!read.ok && read.missing) continue;
    if (!read.ok) return closed(`meta.json de ${name} (${read.error})`);
    let meta: RunMeta | null;
    try {
      meta = normalizeMeta(read.value);
    } catch {
      meta = null;
    }
    if (meta === null || meta.id !== name) return closed(`meta.json de ${name} (forme invalide)`);
    runs.push({ id: meta.id, actionId: meta.actionId, createdAt: meta.createdAt, ...(meta.declencheur !== undefined && { declencheur: meta.declencheur }) });
  }
  return { runs, unreadable: null };
}
