// Fichiers produits par un run : globs outputs de l'action, relatifs à son cwd (R14).

import { globSync, statSync } from 'node:fs';
import path from 'node:path';
import type { Action } from '../registry/schema.ts';

/** Marge d'horloge entre le début du run et l'horodatage du système de fichiers. */
const CLOCK_MARGIN_MS = 2_000;
const MAX_OUTPUTS = 50;

function isInside(dir: string, file: string): boolean {
  const relative = path.relative(dir, file);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

/** Fichiers correspondant aux globs et modifiés depuis le début du run, triés, 50 au plus. */
export function collectOutputs(action: Action, startedAt: string): string[] {
  const since = Date.parse(startedAt) - CLOCK_MARGIN_MS;
  const found = new Set<string>();
  for (const pattern of action.outputs) {
    for (const match of globSync(pattern, { cwd: action.cwd })) {
      const file = path.resolve(action.cwd, match);
      // Défense en profondeur : le registre refuse déjà les globs qui sortent du cwd.
      if (!isInside(action.cwd, file)) continue;
      try {
        const stats = statSync(file);
        if (stats.isFile() && stats.mtimeMs >= since) found.add(file);
      } catch {
        // Fichier supprimé entre le glob et le stat.
      }
    }
  }
  return [...found].sort().slice(0, MAX_OUTPUTS);
}
