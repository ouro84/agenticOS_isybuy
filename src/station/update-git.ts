// État git d'un dépôt pour la mise à jour (#50, D505, D511). Le fetch est la seule écriture (dans `.git`) ; il ne pose
// aucune question (une invite de connexion bloquerait une session non interactive) et a un délai. L'avance rapide est la
// seule façon de tirer : une branche divergente ou modifiée localement n'est jamais écrasée.

import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

/** Délai d'un fetch : réseau lent, mais jamais d'attente sans fin. */
export const FETCH_TIMEOUT_MS = 60_000;
const LOCAL_TIMEOUT_MS = 30_000;
/** git status sur une copie OneDrive (fichiers à la demande) peut être long. */
const STATUS_TIMEOUT_MS = 5 * 60_000;
/** Modifications locales rendues au plus. */
const CHANGES_SHOWN = 20;
const CHANGELOG = 'CHANGELOG.md';
/** Mise à jour tirée mais pas encore servie : dans le dossier git du clone (un par worktree), jamais suivie. */
export const PENDING_FILE = 'izy-os-mise-a-jour.json';

export interface RepoState {
  racine: string;
  /** `.git` présent à la racine. */
  clone: boolean;
  /** Commit installé (HEAD), ou null. */
  head: string | null;
  /** Amont de la branche courante (`origin/main`), ou null sans amont. */
  amont: string | null;
  /** Commit de l'amont tel que le dernier fetch l'a vu. */
  distant: string | null;
  enRetard: number;
  enAvance: number;
  /** Lignes de `git status --porcelain` (fichiers non suivis compris), au plus CHANGES_SHOWN. */
  modifications: string[];
  /** Nombre total de modifications locales. */
  nbModifications: number;
  fetch: { ok: boolean; erreur: string | null };
  /** CHANGELOG.md au commit installé et à l'amont ; null s'il n'existe pas. */
  journal: { installe: string | null; amont: string | null };
  /** Une commande git en échec (HEAD, retard, status) : le dépôt est illisible, rien ne se juge dessus. */
  erreur: string | null;
}

export interface Pending {
  avant: string;
  apres: string;
}

interface GitResult {
  code: number;
  out: string;
  err: string;
}

/** Environnement d'un git sans invite : ni terminal ni Git Credential Manager interactif. */
function quietEnv(): NodeJS.ProcessEnv {
  return { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', GIT_ASKPASS: '', SSH_ASKPASS: '' };
}

export function runGit(root: string, args: string[], timeoutMs = LOCAL_TIMEOUT_MS): Promise<GitResult> {
  return new Promise((resolve) => {
    execFile('git', ['-C', root, ...args], { encoding: 'utf8', timeout: timeoutMs, windowsHide: true, maxBuffer: 8 * 1024 * 1024, env: quietEnv() }, (error, stdout, stderr) => {
      const code = error === null ? 0 : typeof error.code === 'number' ? error.code : 1;
      resolve({ code, out: stdout ?? '', err: (stderr ?? '') || (error?.message ?? '') });
    });
  });
}

function firstLine(text: string): string {
  return text.split(/\r?\n/).map((line) => line.trim()).find((line) => line !== '')?.slice(0, 300) ?? '';
}

const sha = (text: string) => (/^[0-9a-f]{40}$/.test(text.trim()) ? text.trim() : null);

/**
 * Empreinte d'une racine (16 hex du sha256 du chemin résolu, en minuscules, sans séparateur final) : /api/health la rend
 * au lieu du chemin, qu'il ne publie jamais. Elle dit si le serveur qui répond sert bien ce clone.
 */
export function rootFingerprint(root: string): string {
  const resolved = path.resolve(root).replace(/[\\/]+$/, '').toLowerCase();
  return createHash('sha256').update(resolved, 'utf8').digest('hex').slice(0, 16);
}

/** Le serveur sert ce clone ; un serveur d'avant #50 ne donne pas d'empreinte et est pris pour celui-ci. */
export function servesRoot(empreinte: string | null, root: string): boolean {
  return empreinte === null || empreinte === rootFingerprint(root);
}

function readText(file: string): string | null {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

/** Dossier git du clone (`.git`, ou celui que désigne le fichier `.git` d'un worktree) et dossier commun ; null sinon. */
function gitDirs(root: string): { gitDir: string; commonDir: string } | null {
  const dotGit = path.join(path.resolve(root), '.git');
  let gitDir: string;
  try {
    if (statSync(dotGit).isDirectory()) {
      gitDir = dotGit;
    } else {
      const pointer = /^gitdir:\s*(.+?)\s*$/m.exec(readText(dotGit) ?? '');
      if (!pointer) return null;
      gitDir = path.resolve(path.dirname(dotGit), pointer[1]!);
    }
  } catch {
    return null;
  }
  const common = readText(path.join(gitDir, 'commondir'));
  return { gitDir, commonDir: common === null ? gitDir : path.resolve(gitDir, common.trim()) };
}

const REF = /^refs\/[A-Za-z0-9._\/-]+$/;

/**
 * HEAD d'un clone, ou null (pas un clone, HEAD illisible). Lu dans les fichiers de `.git`, sans lancer git : le serveur
 * le lit à son démarrage (D507) depuis une tâche planifiée dont le PATH n'a pas forcément git. Ne lève pas.
 */
export async function headCommit(root: string): Promise<string | null> {
  const dirs = gitDirs(root);
  if (dirs === null) return null;
  const head = (readText(path.join(dirs.gitDir, 'HEAD')) ?? '').trim();
  const direct = sha(head);
  if (direct !== null) return direct;
  const ref = /^ref:\s*(\S+)$/.exec(head)?.[1];
  if (ref === undefined || !REF.test(ref) || ref.includes('..')) return null;
  for (const dir of [dirs.gitDir, dirs.commonDir]) {
    const loose = readText(path.join(dir, ...ref.split('/')));
    if (loose !== null) return sha(loose);
  }
  for (const line of (readText(path.join(dirs.commonDir, 'packed-refs')) ?? '').split(/\r?\n/)) {
    const [commit, name] = line.trim().split(' ');
    if (name === ref) return sha(commit ?? '');
  }
  return null;
}

/**
 * Date du dernier fetch réussi (#225, D535) : celle de FETCH_HEAD, que git n'écrit qu'après avoir reçu l'amont. ISO, ou
 * null (pas un clone, aucun fetch encore). Lue dans les fichiers, comme HEAD : le serveur la relit sans état à lui.
 */
export function fetchedAt(root: string): string | null {
  const dirs = gitDirs(root);
  if (dirs === null) return null;
  for (const dir of [dirs.gitDir, dirs.commonDir]) {
    try {
      return statSync(path.join(dir, 'FETCH_HEAD')).mtime.toISOString();
    } catch {
      // Absent ici : essayer le dossier commun d'un worktree.
    }
  }
  return null;
}

/**
 * CHANGELOG.md à un commit donné (un sha complet, jamais une option ni un nom de ref). null : le commit existe sans
 * journal (tout le journal actuel est nouveau) ; undefined : lecture impossible (pas un sha, commit absent, git en
 * échec), que l'appelant ne doit pas lire comme un journal vide (#225).
 */
export async function changelogAt(root: string, commit: string): Promise<string | null | undefined> {
  if (sha(commit) === null) return undefined;
  const racine = path.resolve(root);
  const exists = await runGit(racine, ['cat-file', '-e', `${commit}^{commit}`]);
  if (exists.code !== 0) return undefined;
  const has = await runGit(racine, ['cat-file', '-e', `${commit}:${CHANGELOG}`]);
  if (has.code !== 0) return null;
  const shown = await runGit(racine, ['show', `${commit}:${CHANGELOG}`]);
  return shown.code === 0 ? shown.out : undefined;
}

function pendingPath(root: string): string | null {
  const dirs = gitDirs(root);
  return dirs === null ? null : path.join(dirs.gitDir, PENDING_FILE);
}

/** Mise à jour tirée et pas encore servie ; null si absente ou abîmée (le fichier est relu comme une donnée). */
export async function readPending(root: string): Promise<Pending | null> {
  const file = pendingPath(root);
  if (file === null) return null;
  try {
    const value = JSON.parse(readText(file) ?? 'null') as { avant?: unknown; apres?: unknown } | null;
    const avant = typeof value?.avant === 'string' ? sha(value.avant) : null;
    const apres = typeof value?.apres === 'string' ? sha(value.apres) : null;
    return avant === null || apres === null ? null : { avant, apres };
  } catch {
    return null;
  }
}

/** Seul écrivain : `izy-os mise-a-jour appliquer` (après le pull) ; `redemarrer` l'efface une fois HEAD servi. */
export async function writePending(root: string, pending: Pending): Promise<void> {
  const file = pendingPath(root);
  if (file !== null) await writeFile(file, JSON.stringify({ avant: pending.avant, apres: pending.apres }) + '\n', 'utf8');
}

export async function clearPending(root: string): Promise<void> {
  const file = pendingPath(root);
  if (file !== null) await rm(file, { force: true });
}

/** Lit l'état du dépôt ; avec `fetch`, interroge d'abord le dépôt distant de l'amont. Ne lève pas. */
export async function readRepo(root: string, options: { fetch: boolean }): Promise<RepoState> {
  const racine = path.resolve(root);
  const state: RepoState = {
    racine, clone: existsSync(path.join(racine, '.git')), head: null, amont: null, distant: null, enRetard: 0, enAvance: 0,
    modifications: [], nbModifications: 0, fetch: { ok: !options.fetch, erreur: null }, journal: { installe: null, amont: null },
    erreur: null,
  };
  if (!state.clone) return state;
  const fail = (command: string, result: GitResult) => {
    state.erreur ??= `git ${command} : ${firstLine(result.err) || `code ${result.code}`}`;
  };
  const head = await runGit(racine, ['rev-parse', 'HEAD']);
  state.head = sha(head.out);
  if (head.code !== 0 || state.head === null) fail('rev-parse HEAD', head);
  const upstream = await runGit(racine, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}']);
  state.amont = upstream.code === 0 ? firstLine(upstream.out) || null : null;
  if (options.fetch && state.amont !== null) {
    const fetched = await runGit(racine, ['fetch', '--quiet', '--no-auto-gc'], FETCH_TIMEOUT_MS);
    state.fetch = fetched.code === 0 ? { ok: true, erreur: null } : { ok: false, erreur: firstLine(fetched.err) || `git fetch : code ${fetched.code}` };
  } else if (options.fetch) {
    state.fetch = { ok: false, erreur: 'branche sans amont : rien à comparer' };
  }
  if (state.amont !== null) {
    state.distant = sha((await runGit(racine, ['rev-parse', '@{u}'])).out);
    const counts = await runGit(racine, ['rev-list', '--left-right', '--count', 'HEAD...@{u}']);
    const match = /^(\d+)\s+(\d+)/.exec(counts.out.trim());
    if (counts.code === 0 && match) {
      state.enAvance = Number(match[1]);
      state.enRetard = Number(match[2]);
    } else {
      fail('rev-list', counts);
    }
    const upstreamLog = await runGit(racine, ['show', `@{u}:${CHANGELOG}`]);
    state.journal.amont = upstreamLog.code === 0 ? upstreamLog.out : null;
  }
  const installedLog = await runGit(racine, ['show', `HEAD:${CHANGELOG}`]);
  state.journal.installe = installedLog.code === 0 ? installedLog.out : null;
  const status = await runGit(racine, ['--no-optional-locks', 'status', '--porcelain'], STATUS_TIMEOUT_MS);
  if (status.code !== 0) fail('status', status);
  const lines = status.out.split(/\r?\n/).filter((line) => line.trim() !== '');
  state.nbModifications = lines.length;
  state.modifications = lines.slice(0, CHANGES_SHOWN);
  return state;
}

/**
 * Avance rapide sur l'amont déjà lu par le fetch. Une divergence est refusée par git, sans rien changer. Sans délai : tuer
 * git au milieu de l'écriture de l'arbre laisserait un clone à moitié mis à jour.
 */
export async function fastForward(root: string): Promise<{ ok: true } | { ok: false; erreur: string }> {
  const merged = await runGit(path.resolve(root), ['merge', '--ff-only', '--quiet', '@{u}'], 0);
  return merged.code === 0 ? { ok: true } : { ok: false, erreur: firstLine(merged.err) || `git merge : code ${merged.code}` };
}
