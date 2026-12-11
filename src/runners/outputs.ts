// Fichiers produits par un run : globs `outputs` de l'action, relatifs à son cwd (R14), plus ceux des racines déclarées par
// une valeur de poste (`Action.outputRoots`, #250). Aucune autre racine : rien n'est cherché ailleurs.

import { globSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import type { Action } from '../registry/schema.ts';

/** Marge d'horloge entre le début du run et l'horodatage du système de fichiers (et, en rattrapage, sa fin). */
const CLOCK_MARGIN_MS = 2_000;
const MAX_OUTPUTS = 50;

function isInside(dir: string, file: string): boolean {
  const relative = path.relative(dir, file);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

/** Chemin réel, `null` si le chemin n'existe pas (ou plus). */
function realOf(target: string): string | null {
  try {
    return realpathSync(target);
  } catch {
    return null;
  }
}

/** Fichiers d'une racine qui correspondent aux globs, dans la fenêtre de temps, triés. Un lien qui sort de la racine n'est pas suivi. */
function collectUnder(root: string, patterns: readonly string[], since: number, until: number): string[] {
  const realRoot = realOf(root);
  if (realRoot === null) return [];
  const found = new Set<string>();
  for (const pattern of patterns) {
    for (const match of globSync(pattern, { cwd: root })) {
      const file = path.resolve(root, match);
      // Défense en profondeur : le registre refuse déjà les globs qui sortent de la racine.
      if (!isInside(root, file)) continue;
      try {
        const stats = statSync(file);
        if (!stats.isFile() || !(stats.mtimeMs >= since) || stats.mtimeMs > until) continue;
        const real = realOf(file);
        if (real === null || !isInside(realRoot, real)) continue;
        found.add(file);
      } catch {
        // Fichier supprimé entre le glob et le stat.
      }
    }
  }
  return [...found].sort();
}

/**
 * Fichiers correspondant aux globs et modifiés depuis le début du run, 50 au plus : ceux du `cwd` (triés), puis ceux de
 * chaque racine déclarée dans l'ordre du registre (triés), un fichier vu deux fois une seule fois.
 * `endedAt` (facultatif, rattrapage d'un run terminé) borne la fenêtre par le haut, avec la même marge d'horloge ; sans lui
 * rien n'est borné par le haut (relevé de fin de run, comportement historique).
 */
export function collectOutputs(action: Action, startedAt: string, endedAt?: string): string[] {
  const since = Date.parse(startedAt) - CLOCK_MARGIN_MS;
  const until = endedAt === undefined ? Number.POSITIVE_INFINITY : Date.parse(endedAt) + CLOCK_MARGIN_MS;
  const ordered = new Set<string>(collectUnder(action.cwd, action.outputs, since, until));
  for (const entry of action.outputRoots ?? []) {
    for (const file of collectUnder(entry.root, [entry.glob], since, until)) ordered.add(file);
  }
  return [...ordered].slice(0, MAX_OUTPUTS);
}
