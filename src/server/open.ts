// Ouvrir le fichier source d'une question (#29). Le `source` vient du CR d'un agent : donnée non fiable (ADR-0015).
// Il n'ouvre qu'un document, sous les dossiers que le registre déclare pour l'action, par l'application par défaut de
// Windows. Une extension exécutable (.ps1, .exe, .bat) s'exécuterait à l'ouverture : seule une liste blanche passe.

import { spawn } from 'node:child_process';
import { realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { isInside } from '../paths.ts';
import { AGENTICOS_ROOT } from '../runs/store.ts';

export const OPENABLE_EXTENSIONS = ['.md', '.txt', '.json', '.yaml', '.yml', '.csv', '.html', '.pdf'] as const;

/** Longueur maximale d'un `source` une fois l'ancre retirée. */
const MAX_SOURCE_LENGTH = 500;

export type OpenRefusal = 'outside' | 'extension' | 'missing' | 'not-file';

/** Accès au système de fichiers de `resolveOpenable`, remplaçable en test (preuve qu'un refus n'y touche pas). */
export interface OpenFs {
  realpath: (file: string) => string;
  isFile: (file: string) => boolean;
}

const realFs: OpenFs = { realpath: (file) => realpathSync(file), isFile: (file) => statSync(file).isFile() };

/**
 * Chemin réel à ouvrir pour un `source`, ou le motif du refus. Avant TOUT appel au système de fichiers, le chemin
 * résolu doit être lexicalement sous l'une des racines telles que configurées (sinon `outside`) : un chemin UNC
 * (deux barres obliques ou inverses, puis hôte) ou d'appareil (préfixe `\\?\` ou `\\.\`) ferait contacter un hôte réseau (NTLM) dès le stat.
 * Un `:` après la lettre de lecteur (flux de données alterné `x.exe:s.md`) est refusé en `extension`. Ensuite :
 * realpath (absent : `missing`), fichier ordinaire (`not-file`), sous une racine passée par realpath (`outside`,
 * jonctions résolues), extension de la liste blanche sans casse (`extension`).
 * `roots` : `cwd` puis `addDirs` littéraux de l'action du registre, jamais ceux d'un meta.json. `fs` : tests.
 */
export function resolveOpenable(
  source: string,
  roots: readonly string[],
  fs: OpenFs = realFs,
): { ok: true; file: string } | { ok: false; reason: OpenRefusal } {
  const hash = source.indexOf('#');
  const raw = (hash === -1 ? source : source.slice(0, hash)).trim();
  if (raw === '' || raw.length > MAX_SOURCE_LENGTH || raw.includes('\u0000')) return { ok: false, reason: 'missing' };
  const base = roots[0];
  if (base === undefined) return { ok: false, reason: 'missing' };
  const isUnc = (value: string) => /^[\\/]{2}/.test(value);
  if (isUnc(raw) && !roots.some(isUnc)) return { ok: false, reason: 'outside' };
  const candidate = path.resolve(base, raw);
  if (!roots.some((root) => isInside(path.resolve(root), candidate))) return { ok: false, reason: 'outside' };
  if (candidate.indexOf(':', 2) !== -1) return { ok: false, reason: 'extension' };
  const real: string[] = [];
  for (const root of roots) {
    try {
      real.push(fs.realpath(root));
    } catch {
      // Racine absente : elle ne donne accès à rien.
    }
  }
  let file: string;
  try {
    file = fs.realpath(candidate);
    if (!fs.isFile(file)) return { ok: false, reason: 'not-file' };
  } catch {
    return { ok: false, reason: 'missing' };
  }
  if (!real.some((root) => isInside(root, file))) return { ok: false, reason: 'outside' };
  const extension = path.extname(file).toLowerCase();
  if (!(OPENABLE_EXTENSIONS as readonly string[]).includes(extension)) return { ok: false, reason: 'extension' };
  return { ok: true, file };
}

/** Ouvre un fichier déjà résolu et validé avec son application par défaut. Remplaçable en test. */
export type FileOpener = (file: string) => void;

/**
 * Ouvreur réel : `scripts/Open-File.ps1` détaché, le chemin dans `AGENTICOS_OPEN_PATH` (jamais en argument, ADR-0015).
 * Une erreur de lancement asynchrone n'a nulle part où remonter : elle est ignorée.
 */
export const openWithDefaultApp: FileOpener = (file) => {
  const system = process.env.SystemRoot || process.env.SYSTEMROOT || 'C:\\Windows';
  const child = spawn(
    path.win32.join(system, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.win32.join(AGENTICOS_ROOT, 'scripts', 'Open-File.ps1')],
    { env: { ...process.env, AGENTICOS_OPEN_PATH: file }, detached: true, windowsHide: true, stdio: 'ignore' },
  );
  child.on('error', () => {});
  child.unref();
};
