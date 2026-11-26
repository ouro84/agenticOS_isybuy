// Ouvrir un fichier du cockpit : le fichier source d'une question (#29) et les fichiers produits par les runs (#40,
// ADR-0033). Le `source` d'une question vient du CR d'un agent et `meta.outputs` d'un `meta.json` relu : données non
// fiables (ADR-0015). On n'ouvre qu'un document, sous les dossiers que le registre déclare, par l'application par défaut
// de Windows ou en le sélectionnant dans l'explorateur. Une extension exécutable (.ps1, .exe, .bat) s'exécuterait à
// l'ouverture : seule une liste blanche passe.

import { spawn } from 'node:child_process';
import { realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { isInside } from '../paths.ts';
import type { Action } from '../registry/schema.ts';
import { AGENTICOS_ROOT, type RunMeta } from '../runs/store.ts';
// Une seule définition de la forme d'une entrée de `meta.outputs`, partagée avec le calcul des documents (ADR-0033).
import { isOutputPathShape, MAX_OUTPUT_PATH } from '../subjects/documents.ts';

/**
 * Liste blanche des extensions ouvrables, comparée sans casse. Les scripts `Open-File.ps1` et `Show-InExplorer.ps1`
 * portent la même liste (un test vérifie qu'elles concordent). Les formats à macros (.docm, .xlsm, .pptm), .svg, .htm,
 * .hta, .lnk, .url et tout exécutable restent refusés.
 */
export const OPENABLE_EXTENSIONS = [
  '.md', '.txt', '.json', '.yaml', '.yml', '.csv', '.html', '.pdf', '.docx', '.xlsx', '.pptx', '.png', '.jpg', '.jpeg',
] as const;

/** Extensions dont le texte peut être lu en aperçu : sous-ensemble de la liste blanche. */
export const PREVIEW_EXTENSIONS = ['.md', '.txt', '.json'] as const;

/**
 * Un fichier produit par un run en `.html` n'est jamais ouvert dans l'application par défaut (décision d'Arnaud,
 * sécurité) : un agent piégé peut y mettre une ressource distante que le navigateur irait chercher. Il reste visible et
 * révélable dans l'explorateur. Ne concerne pas le `source` d'une question (`resolveOpenable`, #29). Casse ignorée.
 */
export function isOpenBlockedOutput(file: string): boolean {
  return path.extname(file).toLowerCase() === '.html';
}

/** Taille maximale d'un aperçu : 1 Mo. */
export const MAX_PREVIEW_BYTES = 1_048_576;

/** Longueur maximale d'un `source` une fois l'ancre retirée. */
const MAX_SOURCE_LENGTH = 500;

/** Longueur maximale d'un chemin de fichier produit (la limite d'`Open-File.ps1`). */
const MAX_OUTPUT_PATH_LENGTH = MAX_OUTPUT_PATH;

export type OpenRefusal = 'outside' | 'extension' | 'missing' | 'not-file';

/** Motifs de refus d'un fichier produit (ADR-0033) : `missing` de `OpenRefusal` y devient `absent`. */
export type DocumentRefusal = 'unknown' | 'action-absente' | 'absent' | 'not-file' | 'outside' | 'extension';

/** Accès au système de fichiers de `resolveUnderRoots`, remplaçable en test (preuve qu'un refus n'y touche pas). */
export interface OpenFs {
  realpath: (file: string) => string;
  isFile: (file: string) => boolean;
}

const realFs: OpenFs = { realpath: (file) => realpathSync(file), isFile: (file) => statSync(file).isFile() };

/** Chemin réel d'une racine, `null` si elle n'existe pas. */
export type RealRootOf = (root: string) => string | null;

/**
 * Mémo de `fs.realpath` pour les racines d'une même requête : une série de fichiers sous le même `cwd` ne le résout
 * qu'une fois (un échec aussi est mémorisé). À créer par requête, jamais conservé : un lien peut changer entre deux requêtes.
 */
export function realRootCache(fs: OpenFs = realFs): RealRootOf {
  const known = new Map<string, string | null>();
  return (root) => {
    if (known.has(root)) return known.get(root) as string | null;
    let real: string | null;
    try {
      real = fs.realpath(root);
    } catch {
      real = null;
    }
    known.set(root, real);
    return real;
  };
}

/**
 * Chemin réel d'un fichier sous les racines, ou le motif du refus. Avant TOUT appel au système de fichiers, le chemin
 * résolu doit être lexicalement sous l'une des racines telles que configurées (sinon `outside`) : un chemin UNC
 * (deux barres obliques ou inverses, puis hôte) ou d'appareil (préfixe `\\?\` ou `\\.\`) ferait contacter un hôte réseau (NTLM) dès le stat.
 * Un `:` après la lettre de lecteur (flux de données alterné `x.exe:s.md`) est refusé en `extension`. Ensuite :
 * realpath (absent : `missing`), fichier ordinaire (`not-file`), sous une racine passée par realpath (`outside`,
 * liens symboliques et jonctions résolus), extension de la liste blanche sans casse (`extension`).
 * Aucun retrait d'ancre `#` : un nom de fichier produit peut en contenir un. `raw` n'est pas rogné non plus.
 * `roots` : dossiers du registre, jamais ceux d'un meta.json. `fs` : tests. `realRootOf` : résolution des racines
 * mémorisée par l'appelant (`realRootCache`) pour une série de fichiers ; elle n'est appelée qu'après les contrôles
 * lexicaux, donc jamais pour un chemin refusé d'avance. Absente, chaque racine est résolue ici par `fs.realpath`.
 */
export function resolveUnderRoots(
  raw: string,
  roots: readonly string[],
  fs: OpenFs = realFs,
  maxLength: number = MAX_SOURCE_LENGTH,
  realRootOf?: RealRootOf,
): { ok: true; file: string } | { ok: false; reason: OpenRefusal } {
  if (raw === '' || raw.length > maxLength || raw.includes('\u0000')) return { ok: false, reason: 'missing' };
  const base = roots[0];
  if (base === undefined) return { ok: false, reason: 'missing' };
  const isUnc = (value: string) => /^[\\/]{2}/.test(value);
  if (isUnc(raw) && !roots.some(isUnc)) return { ok: false, reason: 'outside' };
  const candidate = path.resolve(base, raw);
  if (!roots.some((root) => isInside(path.resolve(root), candidate))) return { ok: false, reason: 'outside' };
  if (candidate.indexOf(':', 2) !== -1) return { ok: false, reason: 'extension' };
  const real: string[] = [];
  const realOf = realRootOf ?? realRootCache(fs);
  for (const root of roots) {
    const resolved = realOf(root);
    // Racine absente : elle ne donne accès à rien.
    if (resolved !== null) real.push(resolved);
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

/**
 * Chemin réel à ouvrir pour le `source` d'une question (#29) : l'ancre `#…` est coupée, le texte rogné et borné à
 * 500 caractères, puis `resolveUnderRoots`. `roots` : `cwd` puis `addDirs` littéraux de l'action du registre.
 */
export function resolveOpenable(
  source: string,
  roots: readonly string[],
  fs: OpenFs = realFs,
): { ok: true; file: string } | { ok: false; reason: OpenRefusal } {
  const hash = source.indexOf('#');
  const raw = (hash === -1 ? source : source.slice(0, hash)).trim();
  return resolveUnderRoots(raw, roots, fs, MAX_SOURCE_LENGTH);
}

/**
 * Fichier produit désigné par un run et une position `n` dans `meta.outputs` (jamais par un chemin du client) :
 *  1. `n` au motif `^\d{1,3}$`, inférieur au nombre d'entrées, entrée de la bonne forme (sinon `unknown`) ;
 *  2. l'action du REGISTRE (absente ou `cwd` vide : `action-absente`) ; seule racine : son `cwd` (`collectOutputs` ne
 *     cherche que là), jamais un dossier du `meta.json` ;
 *  3. `resolveUnderRoots` (UNC, appareil, flux alterné, sortie des racines, liens et jonctions, extension).
 * `folder` : dossier du fichier relatif au `cwd` réel de l'action (`''` à la racine), `null` si hors racine.
 * `realRootOf` : `realRootCache` d'une requête qui résout une série de fichiers, pour ne passer qu'une fois par `cwd`
 * (le même appel sert à la vérification des racines et au dossier) ; absent, un mémo local résout le `cwd` une fois.
 * Le chemin absolu ne doit pas quitter le serveur : l'appelant n'en cite jamais dans une réponse.
 */
export function resolveRunOutput(
  meta: Pick<RunMeta, 'actionId' | 'outputs'>,
  n: string,
  action: Action | undefined,
  fs: OpenFs = realFs,
  realRootOf: RealRootOf = realRootCache(fs),
): { ok: true; file: string; folder: string | null } | { ok: false; reason: DocumentRefusal } {
  const outputs: readonly unknown[] = Array.isArray(meta.outputs) ? meta.outputs : [];
  if (typeof n !== 'string' || !/^\d{1,3}$/.test(n)) return { ok: false, reason: 'unknown' };
  const index = Number(n);
  if (index >= outputs.length) return { ok: false, reason: 'unknown' };
  const entry = outputs[index];
  if (!isOutputPathShape(entry)) return { ok: false, reason: 'unknown' };
  if (action === undefined || typeof action.cwd !== 'string' || action.cwd === '') return { ok: false, reason: 'action-absente' };
  const resolved = resolveUnderRoots(entry, [action.cwd], fs, MAX_OUTPUT_PATH_LENGTH, realRootOf);
  if (!resolved.ok) return { ok: false, reason: resolved.reason === 'missing' ? 'absent' : resolved.reason };
  let folder: string | null = null;
  const realRoot = realRootOf(action.cwd);
  if (realRoot !== null) {
    const relative = path.relative(realRoot, path.dirname(resolved.file));
    folder = relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative)) ? relative : null;
  }
  return { ok: true, file: resolved.file, folder };
}

/** Ouvre un fichier déjà résolu et validé avec son application par défaut. Remplaçable en test. */
export type FileOpener = (file: string) => void;

/**
 * Lance un script fixe de `scripts/` en process détaché, sans fenêtre, le chemin dans la variable d'environnement
 * `variable` (jamais en argument, ADR-0015). Une erreur de lancement asynchrone n'a nulle part où remonter : elle est ignorée.
 */
function launchDetached(script: string, variable: string, file: string): void {
  const system = process.env.SystemRoot || process.env.SYSTEMROOT || 'C:\\Windows';
  const child = spawn(
    path.win32.join(system, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.win32.join(AGENTICOS_ROOT, 'scripts', script)],
    { env: { ...process.env, [variable]: file }, detached: true, windowsHide: true, stdio: 'ignore' },
  );
  child.on('error', () => {});
  child.unref();
}

/** Ouvreur réel : `scripts/Open-File.ps1`, le chemin dans `AGENTICOS_OPEN_PATH`. */
export const openWithDefaultApp: FileOpener = (file) => launchDetached('Open-File.ps1', 'AGENTICOS_OPEN_PATH', file);

/** Révélateur réel : `scripts/Show-InExplorer.ps1` sélectionne le fichier dans l'explorateur, chemin dans `AGENTICOS_REVEAL_PATH`. */
export const revealInExplorer: FileOpener = (file) => launchDetached('Show-InExplorer.ps1', 'AGENTICOS_REVEAL_PATH', file);

/** Types servis par `GET /api/runs/:id/outputs/:n` : lisibles en ligne (texte brut, PDF, images) ou en téléchargement forcé. */
const INLINE_TYPES: Readonly<Record<string, string>> = {
  '.md': 'text/plain; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.json': 'text/plain; charset=utf-8',
  '.yaml': 'text/plain; charset=utf-8', '.yml': 'text/plain; charset=utf-8', '.csv': 'text/plain; charset=utf-8',
  '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
};

/**
 * En-têtes d'un fichier produit servi (#98). Jamais de type exécutable par le navigateur : `.html` et les formats Office
 * sortent en `application/octet-stream` avec `attachment`. `displayName` vient d'un `meta.json` relu : on n'en garde que
 * la base, contrôles et caractères de format remplacés par `?`, 200 caractères au plus, encodée en `filename*`.
 * Une extension hors liste blanche n'arrive jamais ici (refusée en 403 par `resolveRunOutput`).
 */
export function servedHeaders(file: string, displayName: string): Record<string, string> {
  const base = path.win32.basename(displayName).replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '?');
  const name = [...(base === '' ? '?' : base)].slice(0, 200).join('');
  const encoded = encodeURIComponent(name).replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
  const inlineType = INLINE_TYPES[path.extname(file).toLowerCase()];
  return {
    'Content-Type': inlineType ?? 'application/octet-stream',
    'Content-Disposition': `${inlineType === undefined ? 'attachment' : 'inline'}; filename*=UTF-8''${encoded}`,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store',
  };
}
