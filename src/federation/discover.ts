// Découverte des fournisseurs (#11, D388) : sous chaque racine de `providerRoots`, l'OS ne lit que
// `<racine>/<enfant>/.agenticos/actions.yaml`, un seul niveau, nom de fichier fixe. Seuls des noms et des stat sont lus ;
// aucun lien ni jonction n'est suivi ; 200 enfants au plus par racine. Ne lève jamais.

import { readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { dirMtime } from '../registry/drift.ts';

export const MAX_DISCOVERED_DIRS = 200;
/** Chemin du manifeste sous un dossier de fournisseur. */
export const PROVIDER_MANIFEST = path.join('.agenticos', 'actions.yaml');

/** Entrée de dossier, telle que `readdirSync(…, { withFileTypes: true })` la rend. */
export interface DiscoverEntry {
  name: string;
  isDirectory(): boolean;
  isSymbolicLink(): boolean;
}
/** Accès au disque, injectable (tests). */
export interface DiscoverFs {
  readdir(dir: string): DiscoverEntry[];
  isFile(file: string): boolean;
}

const realFs: DiscoverFs = {
  readdir: (dir) => readdirSync(dir, { withFileTypes: true }),
  isFile: (file) => {
    try {
      return statSync(file).isFile();
    } catch {
      return false;
    }
  },
};

/** Clé d'identité d'un chemin : résolu, sans casse sous Windows. */
export function pathIdentity(file: string, platform: NodeJS.Platform = process.platform): string {
  const resolved = path.resolve(file);
  return platform === 'win32' ? resolved.toLowerCase() : resolved;
}

/** Dossier d'un fournisseur : celui qui porte `.agenticos`, sinon le dossier du manifeste. */
export function providerDir(manifest: string): string {
  const parent = path.dirname(manifest);
  return path.basename(parent) === '.agenticos' ? path.dirname(parent) : parent;
}

/** Tri des noms d'enfants : sans tenir compte de la casse, puis ordre binaire pour départager. */
const byName = (a: string, b: string): number => a.localeCompare(b, 'en', { sensitivity: 'accent' }) || (a < b ? -1 : a > b ? 1 : 0);

export interface DiscoveredDirs {
  /** Dossiers enfants candidats, racines dans l'ordre donné, enfants triés ; chacun avec le chemin de son manifeste. */
  dirs: { manifest: string; dir: string }[];
  /** Racines lues et leur mtime pris avant la lecture : un dossier nouveau sous une racine relit le registre. */
  roots: { path: string; mtimeMs: number | null }[];
  /** Racines dont seuls les `MAX_DISCOVERED_DIRS` premiers enfants ont été lus. */
  truncated: string[];
}

/**
 * Dossiers enfants des racines, manifeste présent ou non (le chargeur signe aussi les manifestes absents, pour qu'un
 * manifeste nouveau relise le registre). Une racine absente ou illisible ne donne rien ; une racine répétée est lue une fois.
 */
export function discoverDirs(roots: readonly string[], fs: DiscoverFs = realFs): DiscoveredDirs {
  const result: DiscoveredDirs = { dirs: [], roots: [], truncated: [] };
  const seenRoots = new Set<string>();
  const seenDirs = new Set<string>();
  for (const root of roots) {
    const rootKey = pathIdentity(root);
    if (seenRoots.has(rootKey)) continue;
    seenRoots.add(rootKey);
    const resolved = path.resolve(root);
    result.roots.push({ path: resolved, mtimeMs: dirMtime(resolved) });
    let entries: DiscoverEntry[];
    try {
      entries = fs.readdir(resolved);
    } catch {
      continue;
    }
    const names = entries.filter((entry) => entry.isDirectory() && !entry.isSymbolicLink()).map((entry) => entry.name).sort(byName);
    if (names.length > MAX_DISCOVERED_DIRS) result.truncated.push(resolved);
    for (const name of names.slice(0, MAX_DISCOVERED_DIRS)) {
      const dir = path.join(resolved, name);
      const key = pathIdentity(dir);
      if (seenDirs.has(key)) continue;
      seenDirs.add(key);
      result.dirs.push({ manifest: path.join(dir, PROVIDER_MANIFEST), dir });
    }
  }
  return result;
}

/** Manifestes présents sous les racines ; `dir` est l'enfant qui porte `.agenticos`. */
export function discoverManifests(roots: readonly string[], fs: DiscoverFs = realFs): { manifest: string; dir: string }[] {
  return discoverDirs(roots, fs).dirs.filter((found) => fs.isFile(found.manifest));
}
