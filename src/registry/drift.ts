// Dérive (R3, ADR-0013) : consignes d'un dossier qu'aucune action du registre ne déclare.
// Parcours borné et maison : aucun lien ni jonction suivi, 8 niveaux, 2 000 entrées lues ; seuls des noms et des stat
// sont lus, jamais le contenu d'une consigne.

import { lstatSync, readdirSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { isInside } from '../paths.ts';
import type { DriftConfig, PromptRef, RegistryIssue, SourceLocation } from './schema.ts';

export const DRIFT_MAX_DEPTH = 8;
export const DRIFT_MAX_ENTRIES = 2_000;

export interface DriftEntry {
  /** Chemin réel de la consigne. */
  file: string;
  /** Chemin sous `dir`, séparé par `/`. */
  relative: string;
  /** Dossier déclaré par le bloc `drift`. */
  dir: string;
  state: 'non-declaree' | 'action-invalide';
  /** Déclaration invalide qui la cite (état « action-invalide »). */
  action?: SourceLocation;
}

/** Dossier parcouru et son mtime (null s'il est introuvable) : sa modification recharge le registre. */
export interface ScannedDir {
  path: string;
  mtimeMs: number | null;
}

export interface DriftScan {
  undeclared: DriftEntry[];
  errors: RegistryIssue[];
  dirs: ScannedDir[];
}

/** mtime d'un dossier, ou null : jamais d'exception. */
export function dirMtime(dir: string): number | null {
  try {
    return statSync(dir).mtimeMs;
  } catch {
    return null;
  }
}

/** Clé de comparaison d'un chemin : réel s'il existe, résolu sinon ; sans casse. */
function pathKey(file: string): string {
  let resolved: string;
  try {
    resolved = realpathSync.native(file);
  } catch {
    resolved = path.resolve(file);
  }
  return resolved.toLowerCase();
}

/** Motif `ignore` : sans `/`, sur le nom du fichier à toute profondeur ; avec `/`, sur le chemin relatif. */
function ignored(relative: string, name: string, patterns: readonly string[]): boolean {
  return patterns.some((pattern) => (pattern.includes('/') ? path.win32.matchesGlob(relative, pattern) : path.win32.matchesGlob(name, pattern)));
}

export function scanDrift(configs: readonly DriftConfig[] = [], refs: readonly PromptRef[] = []): DriftScan {
  const result: DriftScan = { undeclared: [], errors: [], dirs: [] };
  const declared = new Map<string, PromptRef[]>();
  for (const ref of refs) {
    const key = pathKey(ref.path);
    declared.set(key, [...(declared.get(key) ?? []), ref]);
  }

  for (const config of configs) {
    const issue = (message: string) => result.errors.push({ file: config.source.file, line: config.source.line, field: 'drift', message });
    let root: string;
    try {
      root = realpathSync.native(config.dir);
      if (!statSync(root).isDirectory()) throw Object.assign(new Error('pas un dossier'), { code: 'ENOTDIR' });
    } catch (error) {
      result.dirs.push({ path: config.dir, mtimeMs: null });
      issue(`dossier de dérive introuvable ou illisible : ${config.dir} (${(error as NodeJS.ErrnoException).code ?? (error as Error).message})`);
      continue;
    }

    let read = 0;
    let truncated = false;
    const walk = (dir: string, relative: string, depth: number): void => {
      if (truncated) return;
      result.dirs.push({ path: dir, mtimeMs: dirMtime(dir) });
      let entries;
      try {
        entries = readdirSync(dir, { withFileTypes: true });
      } catch (error) {
        issue(`dossier illisible : ${dir} (${(error as NodeJS.ErrnoException).code ?? (error as Error).message})`);
        return;
      }
      for (const entry of entries) {
        if (++read > DRIFT_MAX_ENTRIES) {
          truncated = true;
          return;
        }
        const full = path.join(dir, entry.name);
        // Liens symboliques et jonctions : jamais suivis.
        if (entry.isSymbolicLink()) continue;
        try {
          if (lstatSync(full).isSymbolicLink()) continue;
        } catch {
          continue;
        }
        const rel = relative ? `${relative}/${entry.name}` : entry.name;
        if (entry.isDirectory()) {
          if (depth + 1 <= DRIFT_MAX_DEPTH) walk(full, rel, depth + 1);
          continue;
        }
        if (!entry.isFile() || !path.win32.matchesGlob(rel, config.glob) || ignored(rel, entry.name, config.ignore)) continue;
        let real: string;
        try {
          real = realpathSync.native(full);
        } catch {
          continue;
        }
        if (!isInside(root, real)) continue;
        const citing = declared.get(real.toLowerCase()) ?? [];
        if (citing.some((ref) => ref.valid)) continue;
        result.undeclared.push({
          file: real, relative: rel, dir: config.dir,
          ...(citing.length > 0 ? { state: 'action-invalide' as const, action: citing[0]!.source } : { state: 'non-declaree' as const }),
        });
      }
    };
    walk(root, '', 0);
    if (truncated) issue(`dossier trop grand, liste tronquée (${DRIFT_MAX_ENTRIES} entrées lues) : ${config.dir}`);
  }
  result.undeclared.sort((a, b) => a.dir.localeCompare(b.dir) || a.relative.localeCompare(b.relative));
  return result;
}
