// Attentes partagées des tests (issue #32, décision D10). Règle : un test attend un fait observable (fichier,
// statut, événement), jamais une durée. Le plafond ne sert qu'à ne pas pendre : il est large (30 s par défaut),
// et le dépasser est un échec, pas une mesure. Aucun test ne doit asserter une borne haute sur un temps écoulé.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

/** Plafond par défaut d'une attente : assez large pour une machine chargée ou un runner CI partagé. */
export const WAIT_CEILING_MS = 30_000;

export interface WaitOptions {
  /** Plafond anti-blocage, pas une exigence de performance. */
  ceilingMs?: number;
  /** Pas de relecture. */
  stepMs?: number;
  /** Ce qu'on attend, pour le message d'échec. */
  what?: string;
  /**
   * Par défaut une exception de `probe` compte comme « pas encore » (fichier absent, JSON partiel). Si `failFast`
   * rend vrai pour l'erreur, `waitUntil` la relève aussitôt au lieu de la masquer jusqu'au plafond : pour un fait
   * définitif (process sorti, run en échec) qu'attendre ne changera pas.
   */
  failFast?: (error: unknown) => boolean;
}

/**
 * Relit `probe` jusqu'à ce qu'il rende une valeur différente de `undefined`, `null` et `false`, puis la rend.
 * Une exception de `probe` (fichier absent, JSON partiel) compte comme « pas encore ».
 */
export async function waitUntil<T>(probe: () => T | undefined | null | false | Promise<T | undefined | null | false>, options: WaitOptions = {}): Promise<T> {
  const ceilingMs = options.ceilingMs ?? WAIT_CEILING_MS;
  const stepMs = options.stepMs ?? 50;
  const start = Date.now();
  let lastError: unknown = null;
  for (;;) {
    try {
      const value = await probe();
      if (value !== undefined && value !== null && value !== false) return value as T;
      lastError = null;
    } catch (error) {
      if (options.failFast?.(error)) throw error;
      lastError = error;
    }
    if (Date.now() - start > ceilingMs) {
      const cause = lastError instanceof Error ? ` (dernière erreur : ${lastError.message})` : '';
      throw new Error(`attente non aboutie après ${ceilingMs} ms : ${options.what ?? 'condition'}${cause}`);
    }
    await sleep(stepMs);
  }
}

/** Lit `runs/<id>/meta.json` ; lève si absent ou partiel. */
export function readRunMeta<T = { status: string }>(runsDir: string, id: string): T {
  return JSON.parse(readFileSync(path.join(runsDir, id, 'meta.json'), 'utf8')) as T;
}

/** Attend qu'un run quitte EN_COURS en relisant son meta.json (écrit atomiquement par le worker). */
export function waitRunFinal<T extends { status: string } = { status: string }>(runsDir: string, id: string, options: WaitOptions = {}): Promise<T> {
  return waitUntil(
    () => {
      const meta = readRunMeta<T>(runsDir, id);
      return meta.status !== 'EN_COURS' ? meta : undefined;
    },
    { what: `run ${id} final`, ...options },
  );
}
