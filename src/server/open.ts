// Ouvrir un fichier du cockpit : le fichier source d'une question (#29) et les fichiers produits par les runs (#40,
// ADR-0033). Le `source` d'une question vient du CR d'un agent et `meta.outputs` d'un `meta.json` relu : données non
// fiables (ADR-0015). On n'ouvre qu'un document, sous les dossiers que le registre déclare, par l'application par défaut
// de Windows ou en le sélectionnant dans l'explorateur. Une extension exécutable (.ps1, .exe, .bat) s'exécuterait à
// l'ouverture : seule une liste blanche passe.

import { spawn } from 'node:child_process';
import { closeSync, fstatSync, lstatSync, openSync, readlinkSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { isInside } from '../paths.ts';
import type { Action } from '../registry/schema.ts';
import { IZY_OS_ROOT, type RunMeta } from '../runs/store.ts';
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

/** Identité d'un fichier sur le disque (volume et numéro) : deux chemins qui la partagent désignent le même fichier. */
export interface FileId {
  dev: number | bigint;
  ino: number | bigint;
}

/**
 * Accès au système de fichiers de `resolveUnderRoots` et de l'ouverture vérifiée, remplaçable en test (preuve qu'un refus
 * n'y touche pas). Les membres facultatifs servent le parcours des liens (`lstat`, `readlink`) et l'ouverture vérifiée
 * (`openRead`, `fstat`, `stat`, `close`) ; un faux système de fichiers qui les omet reçoit ceux du vrai (`withRealDefaults`).
 */
export interface OpenFs {
  realpath: (file: string) => string;
  isFile: (file: string) => boolean;
  lstat?: (file: string) => { isSymbolicLink: () => boolean };
  readlink?: (file: string) => string;
  openRead?: (file: string) => number;
  fstat?: (fd: number) => FileId;
  stat?: (file: string) => FileId;
  close?: (fd: number) => void;
}

const realFs: Required<OpenFs> = {
  realpath: (file) => realpathSync(file),
  isFile: (file) => statSync(file).isFile(),
  lstat: (file) => lstatSync(file),
  readlink: (file) => readlinkSync(file),
  openRead: (file) => openSync(file, 'r'),
  fstat: (fd) => fstatSync(fd, { bigint: true }),
  stat: (file) => statSync(file, { bigint: true }),
  close: (fd) => closeSync(fd),
};

/** Les membres du faux système de fichiers, complétés par ceux du vrai. */
const withRealDefaults = (fs: OpenFs): Required<OpenFs> => ({ ...realFs, ...fs });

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

/** Cible de lien qui mène à un hôte réseau ou à un appareil (UNC, `\\?\`, `\\.\`, `\??\`) : on ne la suit jamais. */
const isNetworkOrDeviceTarget = (target: string) => /^[\\/]{2}/.test(target) || /^\\\?\?\\/.test(target);

/** Liens suivis au plus, tous parcours confondus : au-delà (boucle, chaîne démesurée), le chemin est refusé. */
const MAX_LINK_HOPS = 16;

/**
 * Vrai si un composant du chemin, sous la racine puis le long des liens rencontrés, est un lien symbolique ou une
 * jonction dont la cible est un hôte réseau ou un appareil. Chaque composant passe par `lstat` (qui ne suit pas le lien),
 * jamais par `realpath` ni `stat` : suivre le lien ferait déjà contacter l'hôte (NTLM). Un lien local est suivi à son
 * tour, composant par composant. Un composant absent arrête le parcours (le `realpath` suivant dira `missing`).
 * Trop de liens (boucle) : refusé.
 */
function leadsToNetwork(candidate: string, root: string, fs: Required<OpenFs>): boolean {
  let hops = 0;
  const walk = (target: string, from: string): boolean => {
    const parts = path.relative(from, target).split(path.sep).filter((part) => part !== '');
    let current = from;
    for (const part of parts) {
      current = path.join(current, part);
      let isLink: boolean;
      try {
        isLink = fs.lstat(current).isSymbolicLink();
      } catch {
        return false;
      }
      if (!isLink) continue;
      if (++hops > MAX_LINK_HOPS) return true;
      let link: string;
      try {
        link = fs.readlink(current);
      } catch {
        return false;
      }
      if (isNetworkOrDeviceTarget(link)) return true;
      const next = path.resolve(path.dirname(current), link);
      if (walk(next, path.parse(next).root)) return true;
    }
    return false;
  };
  return walk(candidate, root);
}

/**
 * Chemin réel d'un fichier sous les racines, ou le motif du refus. Avant le moindre appel au système de fichiers sur le
 * fichier, le chemin résolu doit être lexicalement sous l'une des racines telles que configurées (sinon `outside`) : un
 * chemin UNC (deux barres obliques ou inverses, puis hôte) ou d'appareil (préfixe `\\?\` ou `\\.\`) ferait contacter un hôte réseau (NTLM) dès le stat.
 * Un `:` après la lettre de lecteur (flux de données alterné `x.exe:s.md`) est refusé en `extension`. Puis, avant tout
 * realpath, les composants sous la racine sont parcourus par `lstat` et `readlink` : un lien symbolique ou une jonction
 * qui mène à un UNC ou à un appareil est refusé (`outside`) sans être suivi (`leadsToNetwork`). Ensuite :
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
  const home = roots.map((root) => path.resolve(root)).find((root) => isInside(root, candidate));
  if (home !== undefined && leadsToNetwork(candidate, home, withRealDefaults(fs))) return { ok: false, reason: 'outside' };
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
 * Racines des pièces produites d'une action du REGISTRE (#250) : son `cwd`, puis les dossiers déclarés par une valeur de
 * poste en tête d'un glob d'`outputs` (`Action.outputRoots`). Jamais lues d'un meta.json, dont l'instantané n'en porte pas
 * (ADR-0015). Une action sans `outputRoots` (doublure de test) n'a que son `cwd`.
 */
export function rootsOf(action: Action): string[] {
  return [action.cwd, ...(action.outputRoots ?? []).map((entry) => entry.root)];
}

/**
 * Fichier produit désigné par un run et une position `n` dans `meta.outputs` (jamais par un chemin du client) :
 *  1. `n` au motif `^\d{1,3}$`, inférieur au nombre d'entrées, entrée de la bonne forme (sinon `unknown`) ;
 *  2. l'action du REGISTRE (absente ou `cwd` vide : `action-absente`) ; racines : son `cwd` et ses racines déclarées
 *     (`rootsOf`, là où `collectOutputs` cherche), jamais un dossier du `meta.json` ;
 *  3. `resolveUnderRoots` (UNC, appareil, flux alterné, sortie des racines, liens et jonctions, extension), mêmes gardes
 *     sur chaque racine.
 * `folder` : dossier du fichier relatif à la racine réelle qui le contient (`''` à la racine), `null` si aucune.
 * `realRootOf` : `realRootCache` d'une requête qui résout une série de fichiers, pour ne passer qu'une fois par racine
 * (le même appel sert à la vérification des racines et au dossier) ; absent, un mémo local résout chaque racine une fois.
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
  const roots = rootsOf(action);
  const resolved = resolveUnderRoots(entry, roots, fs, MAX_OUTPUT_PATH_LENGTH, realRootOf);
  if (!resolved.ok) return { ok: false, reason: resolved.reason === 'missing' ? 'absent' : resolved.reason };
  // Dossier relatif à la première racine (cwd d'abord) qui contient le fichier.
  let folder: string | null = null;
  for (const root of roots) {
    const realRoot = realRootOf(root);
    if (realRoot === null) continue;
    const relative = path.relative(realRoot, path.dirname(resolved.file));
    if (relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative))) {
      folder = relative;
      break;
    }
  }
  return { ok: true, file: resolved.file, folder };
}

/** Ouvre un fichier déjà résolu et validé avec son application par défaut. Remplaçable en test. */
/** `extraEnv` : variables ajoutées à l'environnement du script (jamais le chemin, qui a sa variable propre). */
export type FileOpener = (file: string, extraEnv?: Record<string, string>) => void;

/**
 * Lance un script fixe de `scripts/` sans fenêtre, le chemin dans la variable d'environnement `variable` (jamais en
 * argument, ADR-0015). Une erreur de lancement asynchrone n'a nulle part où remonter : elle est ignorée.
 *
 * Jamais `detached: true` (vérifié le 27 novembre 2026) : le serveur tourne sous la tâche planifiée, derrière
 * `conhost.exe --headless`. Un powershell détaché n'y a pas de console, sort aussitôt avec le code 0 sans exécuter le
 * script, et la route répond 202 : les boutons Ouvrir et Afficher dans l'explorateur ne faisaient rien. Sans `detached`,
 * le script tourne ; `unref()` suffit à ne pas retenir le serveur. `spawnFn` : tests.
 */
export function launchScript(script: string, variable: string, file: string, spawnFn: typeof spawn = spawn, extraEnv?: Record<string, string>): void {
  const system = process.env.SystemRoot || process.env.SYSTEMROOT || 'C:\\Windows';
  const child = spawnFn(
    path.win32.join(system, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.win32.join(IZY_OS_ROOT, 'scripts', script)],
    { env: { ...process.env, ...extraEnv, [variable]: file }, windowsHide: true, stdio: 'ignore' },
  );
  child.on('error', () => {});
  child.unref();
}

/** Ouvreur réel : `scripts/Open-File.ps1`, le chemin dans `IZY_OS_OPEN_PATH`. */
export const openWithDefaultApp: FileOpener = (file) => launchScript('Open-File.ps1', 'IZY_OS_OPEN_PATH', file);

/** Révélateur réel : `scripts/Show-InExplorer.ps1` sélectionne le fichier dans l'explorateur, chemin dans `IZY_OS_REVEAL_PATH`. */
export const revealInExplorer: FileOpener = (file, extraEnv) => launchScript('Show-InExplorer.ps1', 'IZY_OS_REVEAL_PATH', file, spawn, extraEnv);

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
export function safeDisplayName(displayName: string): string {
  const base = path.win32.basename(displayName).replace(/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/gu, '?');
  return [...(base === '' ? '?' : base)].slice(0, 200).join('');
}

export function servedHeaders(file: string, displayName: string): Record<string, string> {
  const name = safeDisplayName(displayName);
  const encoded = encodeURIComponent(name).replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
  const inlineType = INLINE_TYPES[path.extname(file).toLowerCase()];
  return {
    'Content-Type': inlineType ?? 'application/octet-stream',
    'Content-Disposition': `${inlineType === undefined ? 'attachment' : 'inline'}; filename*=UTF-8''${encoded}`,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store',
    // En profondeur : jamais embarqué ni chargé depuis une autre origine ; un texte ou une image ne s'exécute pas s'il est ouvert seul.
    'Cross-Origin-Resource-Policy': 'same-origin',
    'X-Frame-Options': 'DENY',
    ...(inlineType !== undefined && inlineType !== 'application/pdf' && { 'Content-Security-Policy': "default-src 'none'; sandbox" }),
  };
}

/**
 * Descripteur ouvert en lecture sur un fichier produit déjà validé par `resolveRunOutput`, ou `null` (404 absent). Ferme la
 * course entre la vérification et la lecture : on ouvre d'abord, puis on refait `realpath` du fichier, on exige qu'il reste
 * sous une racine réelle et que le descripteur ouvert (`fstat`) désigne le même fichier (volume et numéro) que le chemin
 * revalidé (`stat`). Un lien ou un dossier échangé entre-temps donne un autre fichier : le descripteur est alors fermé.
 * L'appelant lit ensuite dans ce descripteur, jamais par le chemin. `roots` : dossiers du registre, résolus par `realRootOf`.
 */
export function openVerified(
  file: string, roots: readonly string[], fs: OpenFs = realFs, realRootOf: RealRootOf = realRootCache(fs),
): { fd: number; close: () => void } | null {
  const io = withRealDefaults(fs);
  let fd: number;
  try {
    fd = io.openRead(file);
  } catch {
    return null;
  }
  const close = () => {
    try {
      io.close(fd);
    } catch {
      // déjà fermé
    }
  };
  try {
    const again = io.realpath(file);
    const real = roots.map((root) => realRootOf(root)).filter((root): root is string => root !== null);
    // Le chemin revalidé doit rester le fichier validé : un dernier composant devenu lien vers un autre fichier sous la racine
    // passerait sinon (le descripteur et `again` désigneraient ensemble ce même autre fichier).
    const sameFile = process.platform === 'win32' ? again.toLowerCase() === file.toLowerCase() : again === file;
    if (!sameFile || !real.some((root) => isInside(root, again))) {
      close();
      return null;
    }
    const opened = io.fstat(fd);
    const named = io.stat(again);
    if (BigInt(opened.dev) !== BigInt(named.dev) || BigInt(opened.ino) !== BigInt(named.ino)) {
      close();
      return null;
    }
  } catch {
    close();
    return null;
  }
  return { fd, close };
}
