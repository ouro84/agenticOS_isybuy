// Paquet cloud (#7, ADR-0056, R192, D366) : ce qu'une routine claude.ai télécharge du OneDrive pour faire le run d'une
// action. Seul écrivain : `agenticos cloud paquet`. La consigne est composée par le code de runClaude, à l'octet ; la
// consigne et les fichiers du skill sont lus sur la branche principale du fournisseur, jamais sur sa branche de travail.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cloudConnectorsOf, cloudProblem } from './eligibility.ts';
import { currentConfig } from '../config.ts';
import type { Action, ClaudeAction, ClaudeSnapshot, Registry } from '../registry/schema.ts';
import { composeClaudeInput } from '../runners/claude.ts';
import { withResolvedModel } from '../runs/launch.ts';
import { resolveParams, snapshotAction, type SourceReader } from '../runs/params.ts';
import { stateDir, writeJsonAtomic } from '../runs/store.ts';
import { activeSubjectsBlock } from '../subjects/active-context.ts';

export const PACK_SCHEMA_VERSION = 1;
/** Bornes du paquet : il passe par un connecteur et se déballe dans le cloud. */
export const MAX_PACK_FILES = 200;
export const MAX_PACK_BYTES = 4 * 1024 * 1024;
const GIT_TIMEOUT_MS = 60_000;
const NOW_PLACEHOLDER = /\{\{\s*now\s*\}\}/;

export interface PackFile {
  /** Chemin relatif au dossier de travail du cloud, barres obliques, sans `..`. */
  chemin: string;
  contenu: string;
  sha256: string;
}

export interface CloudPack {
  schemaVersion: typeof PACK_SCHEMA_VERSION;
  action: string;
  construitLe: string;
  /** D'où viennent la consigne et les fichiers : branche principale du fournisseur, ou copie de travail hors git. */
  source: { ref: string; commit: string } | { ref: null; commit: null; horsGit: true };
  /** Alias du modèle (haiku, sonnet, opus) ; l'identifiant complet est dans le corps de la routine. */
  modele: string;
  stdin: string;
  systemPrompt: string | null;
  /** Outils que la consigne nomme (`mcp__claude_ai_X__y`) et leur nom dans le cloud (`mcp__X__y`). */
  outils: Array<{ local: string; cloud: string }>;
  fichiers: PackFile[];
  avertissements: string[];
}

export const sha256 = (text: string | Buffer) => createHash('sha256').update(text).digest('hex');

/** Fichier du paquet d'une action dans le dossier d'état. */
export function packPath(actionId: string, dir: string = stateDir()): string {
  return path.join(dir, 'cloud', `${actionId}.json`);
}

/** Lecture git d'un dépôt de fournisseur : racine, référence principale, commit. Injectable (tests). */
export interface GitSource {
  /** Racine du dépôt qui contient `dir`, ou null hors git. */
  root(dir: string): string | null;
  /** Rafraîchit `origin` ; rend le message d'échec ou null. */
  fetch(root: string): string | null;
  /** Branche principale distante (`origin/main`), ou null. */
  mainRef(root: string): string | null;
  commit(root: string, ref: string): string;
  /** Contenu d'un fichier suivi à `ref` (chemin relatif, barres obliques) ; lève s'il est absent. */
  show(root: string, ref: string, file: string): Buffer;
  /** Fichiers suivis à `ref` sous un dossier relatif. */
  list(root: string, ref: string, dir: string): string[];
}

/**
 * git sur le dépôt d'un fournisseur, lancé hors de ce dépôt (`-C`) : ni hook (`core.hooksPath` vers un dossier absent) ni
 * fsmonitor, qu'une configuration locale du dépôt synchronisé pourrait faire exécuter.
 */
const NO_HOOKS = path.join(os.tmpdir(), 'agenticos-no-git-hooks');
const git = (repo: string, args: string[]) => execFileSync(
  'git', ['-C', repo, '-c', `core.hooksPath=${NO_HOOKS}`, '-c', 'core.fsmonitor=false', ...args],
  { cwd: os.tmpdir(), timeout: GIT_TIMEOUT_MS, windowsHide: true, maxBuffer: MAX_PACK_BYTES * 2, stdio: ['ignore', 'pipe', 'pipe'] },
);

export const realGit: GitSource = {
  root(dir) {
    try {
      return path.resolve(git(dir, ['rev-parse', '--show-toplevel']).toString('utf8').trim());
    } catch {
      return null;
    }
  },
  fetch(root) {
    try {
      git(root, ['fetch', '--quiet', 'origin']);
      return null;
    } catch (error) {
      return (error as Error).message.split('\n')[0].slice(0, 200);
    }
  },
  mainRef(root) {
    try {
      const head = git(root, ['symbolic-ref', '--quiet', 'refs/remotes/origin/HEAD']).toString('utf8').trim();
      if (/^refs\/remotes\/origin\/[A-Za-z0-9._/-]+$/.test(head)) return head.replace(/^refs\/remotes\//, '');
    } catch { /* origin/HEAD absent : essayer main puis master */ }
    for (const ref of ['origin/main', 'origin/master']) {
      try {
        git(root, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]);
        return ref;
      } catch { /* suivante */ }
    }
    return null;
  },
  commit: (root, ref) => git(root, ['rev-parse', `${ref}^{commit}`]).toString('utf8').trim(),
  show: (root, ref, file) => git(root, ['show', `${ref}:${file}`]),
  list: (root, ref, dir) => git(root, ['ls-tree', '-r', '--name-only', ref, '--', dir]).toString('utf8').split('\n').filter(Boolean),
};

/** Fichier ou dossier caché (`.git`, `.env`…) : il n'entre pas dans le paquet. */
const hidden = (relative: string): boolean => relative.split('/').some((segment) => segment.startsWith('.'));

/** Chemin relatif sûr (barres obliques, ni `..` ni absolu), ou null. */
function relativeInside(root: string, file: string): string | null {
  const relative = path.relative(root, path.resolve(file));
  if (relative === '' || relative.startsWith('..') || path.isAbsolute(relative)) return null;
  return relative.split(path.sep).join('/');
}

/** Texte UTF-8 strict d'un fichier, ou lève : le paquet ne porte que du texte. */
function utf8(bytes: Buffer, label: string): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new Error(`${label} : fichier non texte (UTF-8 attendu)`);
  }
}

export interface PackOptions {
  git?: GitSource;
  now?: Date;
  /** Bloc des sujets actifs (ADR-0053) ; par défaut calculé depuis le dossier des sujets. */
  activeSubjects?: () => string | null;
  env?: NodeJS.ProcessEnv;
}

/**
 * Construit le paquet d'une action (sans l'écrire). Lève avec la raison si l'action n'est pas éligible, si sa consigne
 * garde `{{now}}` (l'instant serait celui de la construction), ou si un fichier manque sur la branche principale.
 */
export function buildPack(action: Action, options: PackOptions = {}): CloudPack {
  const problem = cloudProblem(action);
  if (problem !== null) throw new Error(`« ${action.id} » inéligible au cloud : ${problem}`);
  const claude = action as ClaudeAction;
  const gitSource = options.git ?? realGit;
  const warnings: string[] = [];
  const root = gitSource.root(claude.cwd);
  let ref: string | null = null;
  if (root !== null) {
    const fetchProblem = gitSource.fetch(root);
    if (fetchProblem !== null) warnings.push(`git fetch en échec, dernière branche principale connue : ${fetchProblem}`);
    ref = gitSource.mainRef(root);
    if (ref === null) throw new Error(`« ${action.id} » : branche principale introuvable (origin/HEAD, origin/main, origin/master) dans le dépôt du fournisseur`);
  } else {
    warnings.push('fournisseur hors git : consigne et fichiers lus dans la copie de travail');
  }
  const readAt = (file: string, label: string): string => {
    if (root === null || ref === null) return utf8(readFileSync(file), label);
    const relative = relativeInside(root, file);
    if (relative === null) throw new Error(`${label} hors du dépôt du fournisseur`);
    let bytes: Buffer;
    try {
      bytes = gitSource.show(root, ref, relative);
    } catch {
      throw new Error(`${label} absent de ${ref} (${relative}) : fusionner la consigne avant de construire le paquet`);
    }
    return utf8(bytes, label);
  };
  const reader: SourceReader = (kind, file) => {
    const text = readAt(file, kind);
    if (NOW_PLACEHOLDER.test(text)) throw new Error(`« ${action.id} » : la consigne garde {{now}}, l'instant serait celui de la construction du paquet`);
    return text;
  };
  if ((claude.prompt !== undefined && NOW_PLACEHOLDER.test(claude.prompt)) || (claude.skillArgs !== undefined && NOW_PLACEHOLDER.test(claude.skillArgs))) {
    throw new Error(`« ${action.id} » : la consigne garde {{now}}, l'instant serait celui de la construction du paquet`);
  }

  const resolved = withResolvedModel(claude, null) as ClaudeAction;
  // Paramètres : leurs défauts seuls (une routine part sans personne pour les remplir, cloudProblem refuse un obligatoire sans défaut).
  const params = resolveParams(resolved, {}, claude.cwd);
  if ('error' in params) throw new Error(`« ${action.id} » : ${params.error}`);
  const snapshot = snapshotAction(resolved, params.values, options.now ?? new Date(), reader) as ClaudeSnapshot;
  const block = claude.activeSubjectsContext === true ? (options.activeSubjects ?? (() => activeSubjectsBlock(null)))() : null;
  const composed = composeClaudeInput(snapshot, { env: options.env ?? process.env, ...(block !== null && { activeSubjects: { block } }) });

  const files = skillFiles(claude, root, ref, gitSource, readAt);
  const total = files.reduce((sum, file) => sum + Buffer.byteLength(file.contenu), 0) + Buffer.byteLength(composed.stdin);
  if (files.length > MAX_PACK_FILES) throw new Error(`« ${action.id} » : ${files.length} fichiers, ${MAX_PACK_FILES} au plus`);
  if (total > MAX_PACK_BYTES) throw new Error(`« ${action.id} » : paquet de ${total} octets, ${MAX_PACK_BYTES} au plus`);

  const outils = cloudConnectorsOf(claude).flatMap(({ connector, tools }) => tools.map((tool) => ({
    local: `mcp__claude_ai_${connector}__${tool}`, cloud: `mcp__${connector}__${tool}`,
  })));
  return {
    schemaVersion: PACK_SCHEMA_VERSION,
    action: claude.id,
    construitLe: (options.now ?? new Date()).toISOString(),
    source: root !== null && ref !== null ? { ref, commit: gitSource.commit(root, ref) } : { ref: null, commit: null, horsGit: true },
    modele: typeof composed.action.model === 'string' ? composed.action.model : 'sonnet',
    stdin: composed.stdin,
    systemPrompt: composed.systemPrompt,
    outils,
    fichiers: files,
    avertissements: warnings,
  };
}

/**
 * Fichiers du skill (D366) : le dossier d'un `skill_file`, ou `<cwd>/.claude/skills/<nom>/` d'un skill nommé, rangés
 * sous `skills/<nom>/` dans le paquet. Aucun pour une consigne simple.
 */
function skillFiles(action: ClaudeAction, root: string | null, ref: string | null, gitSource: GitSource, readAt: (file: string, label: string) => string): PackFile[] {
  let dir: string;
  let name: string;
  if (action.skillFile !== undefined) {
    dir = path.dirname(action.skillFile);
    name = path.basename(dir);
  } else if (action.skill !== undefined) {
    name = action.skill;
    dir = path.join(action.cwd, '.claude', 'skills', name);
  } else {
    return [];
  }
  if (!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/.test(name)) throw new Error(`nom de skill « ${name.slice(0, 64)} » refusé dans le paquet`);
  let relatives: string[];
  if (root !== null && ref !== null) {
    const base = relativeInside(root, dir);
    if (base === null) throw new Error(`skill « ${name} » hors du dépôt du fournisseur`);
    relatives = gitSource.list(root, ref, base).map((file) => file.slice(base.length + 1)).filter((file) => !hidden(file));
    if (relatives.length === 0) throw new Error(`skill « ${name} » absent de ${ref} (${base})`);
  } else {
    if (!existsSync(dir)) throw new Error(`skill « ${name} » introuvable`);
    relatives = walk(dir);
  }
  return relatives.sort().map((relative) => {
    if (relative.split('/').some((segment) => segment === '..' || segment === '')) throw new Error(`chemin refusé dans le skill : ${relative}`);
    const contenu = readAt(path.join(dir, ...relative.split('/')), `fichier ${relative} du skill ${name}`);
    return { chemin: `skills/${name}/${relative}`, contenu, sha256: sha256(contenu) };
  });
}

/** Fichiers d'un dossier, chemins relatifs à barres obliques (copie de travail hors git). */
function walk(dir: string, prefix = ''): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.name.startsWith('.')) continue;
    if (entry.isDirectory()) out.push(...walk(path.join(dir, entry.name), relative));
    else if (entry.isFile()) out.push(relative);
  }
  return out;
}

export interface PackResult {
  action: string;
  ok: boolean;
  file?: string;
  message: string;
}

/**
 * Construit et écrit le paquet de chaque action `cloud: true` du registre (ou d'une seule). Sans `cloudDropPage`, rien.
 * Un échec sur une action laisse son ancien paquet en place et n'empêche pas les autres.
 */
export function writePacks(registry: Registry, only: string | null, options: PackOptions & { dir?: string } = {}): PackResult[] {
  if (currentConfig().values.cloudDropPage === null) return [];
  const targets = registry.actions.filter((action) => action.runner === 'claude' && action.cloud === true && (only === null || action.id === only));
  const dir = options.dir ?? stateDir();
  mkdirSync(path.join(dir, 'cloud'), { recursive: true });
  return targets.map((action) => {
    try {
      const pack = buildPack(action, options);
      const file = packPath(action.id, dir);
      writeJsonAtomic(file, pack);
      const size = statSync(file).size;
      return { action: action.id, ok: true, file, message: `paquet écrit (${size} octets, ${pack.fichiers.length} fichier(s)${pack.source.ref ? `, ${pack.source.ref} ${pack.source.commit.slice(0, 7)}` : ''})${pack.avertissements.map((warning) => ` ; ${warning}`).join('')}` };
    } catch (error) {
      return { action: action.id, ok: false, message: (error as Error).message };
    }
  });
}
