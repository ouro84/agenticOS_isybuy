// Pièces réelles de `izy-os mise-a-jour` (#50) : runs relus pour la fenêtre, Planificateur, /api/health, tâche serveur,
// dépendances et build. Rien ici ne décide : `update.ts` juge et enchaîne.

import { execFile, spawn } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { hostname } from 'node:os';
import path from 'node:path';
import { isAlive } from '../runs/store.ts';
import { SKIP_UNREADABLE, scanRuns } from '../runs/reader.ts';
import type { ScheduledTask } from '../server/schedule.ts';
import { parseHealth, psQuote } from './diagnose.ts';
import { changelogAt, clearPending, fastForward, headCommit, readPending, readRepo, writePending } from './update-git.ts';
import type { UpdateDeps } from './update.ts';
import { SERVER_TASK, UPDATE_MARGIN_MS, judgeWindow } from './update-window.ts';
import type { WindowResult, WindowRun } from './update-window.ts';

/** Runs relus pour la fenêtre : créés depuis 7 jours (le plus long délai d'un run tient dedans). */
const WINDOW_LOOKBACK_MS = 7 * 24 * 3_600_000;
const POWERSHELL_TIMEOUT_MS = 60_000;

/** node_modules absent, ou plus ancien que package-lock.json : même règle que le contrôle `node-modules` du diagnostic. */
export function modulesStale(root: string): boolean {
  const lock = path.join(root, 'package-lock.json');
  const hidden = path.join(root, 'node_modules', '.package-lock.json');
  if (!existsSync(hidden)) return true;
  return existsSync(lock) && statSync(lock).mtimeMs > statSync(hidden).mtimeMs;
}

/** Runs récents, avec les champs que la fenêtre juge. Un meta illisible est sauté. */
export function windowRuns(dir: string, now: number): WindowRun[] {
  const scan = scanRuns({ dir, directoriesOnly: true, since: now - WINDOW_LOOKBACK_MS, listError: 'empty', policy: SKIP_UNREADABLE });
  if (!scan.ok) return [];
  return scan.runs.map(({ meta }) => ({
    id: meta.id, status: meta.status, createdAt: meta.createdAt, startedAt: meta.startedAt ?? null, pid: meta.pid ?? null,
    host: meta.host ?? null, action: meta.action ?? null,
  }));
}

function powershell(command: string): Promise<{ code: number; err: string }> {
  const exe = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  return new Promise((resolve) => {
    execFile(exe, ['-NoProfile', '-NonInteractive', '-Command', command], { timeout: POWERSHELL_TIMEOUT_MS, windowsHide: true, encoding: 'utf8' }, (error, _out, err) => {
      resolve({ code: error === null ? 0 : typeof error.code === 'number' ? error.code : 1, err: err || error?.message || '' });
    });
  });
}

/** Lance une commande et rend son code ; sa sortie va sur la sortie d'erreur (la sortie standard reste au JSON). */
function runVisible(file: string, args: string[], cwd: string): Promise<number> {
  return new Promise((resolve) => {
    const child = spawn(file, args, { cwd, stdio: ['ignore', 2, 2], windowsHide: true });
    child.on('error', () => resolve(1));
    child.on('exit', (code) => resolve(code ?? 1));
  });
}

export interface SystemOptions {
  root: string;
  port: number;
  scheduleFolder: string;
  runsDir: string;
  providers: () => { nom: string; dossier: string }[];
  /** Tâches des dossiers lus ; lève si le Planificateur est illisible. */
  readTasks: () => Promise<ScheduledTask[]>;
  /** Problème du dossier de planification (hors des dossiers lus), ou null. */
  folderProblem: string | null;
  dashboardState: () => 'absent' | 'perime' | 'ok';
  attendreMs: number;
  json: boolean;
  log: (line: string) => void;
}

/** Dépendances réelles de `izy-os mise-a-jour`. */
export function systemUpdateDeps(options: SystemOptions): UpdateDeps {
  const taskCommand = (verb: 'Stop' | 'Start') => `${verb}-ScheduledTask -TaskPath ${psQuote(options.scheduleFolder)} -TaskName ${psQuote(SERVER_TASK)}`;
  return {
    root: options.root,
    readRepo, fastForward,
    providers: options.providers,
    window: async (): Promise<WindowResult> => {
      const now = Date.now();
      let tasks: ScheduledTask[] = [];
      const blocked: string[] = [];
      // Sans la liste des tâches, un départ planifié passerait inaperçu : la fenêtre n'est pas libre.
      if (options.folderProblem !== null) blocked.push(options.folderProblem);
      else {
        try {
          tasks = await options.readTasks();
        } catch (error) {
          blocked.push(`Planificateur illisible (${error instanceof Error ? error.message.slice(0, 200) : 'erreur'})`);
        }
      }
      const result = judgeWindow({ now, host: hostname(), isAlive, runs: windowRuns(options.runsDir, now), tasks, scheduleFolder: options.scheduleFolder, margeMs: UPDATE_MARGIN_MS });
      return blocked.length === 0 ? result : { ...result, libre: false, raisons: [...result.raisons, ...blocked] };
    },
    modulesStale: () => modulesStale(options.root),
    dashboardState: options.dashboardState,
    installDependencies: () => runVisible(
      path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(options.root, 'scripts', 'Install-Dependencies.ps1'), '-Root', options.root],
      options.root,
    ),
    // npm.cmd passe par cmd.exe : Node refuse de lancer un .cmd sans interpréteur.
    build: () => runVisible(process.env.ComSpec ?? 'cmd.exe', ['/d', '/s', '/c', 'npm.cmd run build'], options.root),
    server: async () => {
      try {
        const response = await fetch(`http://127.0.0.1:${options.port}/api/health`, { signal: AbortSignal.timeout(5000) });
        if (!response.ok) return null;
        const health = parseHealth(await response.json());
        return health === null ? null : { commit: health.commit, empreinte: health.empreinte };
      } catch {
        return null;
      }
    },
    stopServer: async () => {
      const result = await powershell(taskCommand('Stop'));
      if (result.code !== 0) options.log(`Arrêt de la tâche serveur : code ${result.code} ${result.err.split(/\r?\n/)[0]?.slice(0, 200) ?? ''}`);
    },
    startServer: async () => {
      const result = await powershell(taskCommand('Start'));
      if (result.code !== 0) options.log(`Démarrage de la tâche serveur : code ${result.code} ${result.err.split(/\r?\n/)[0]?.slice(0, 200) ?? ''}`);
    },
    pending: {
      read: () => readPending(options.root),
      write: (pending) => writePending(options.root, pending),
      clear: () => clearPending(options.root),
    },
    changelogAt,
    head: () => headCommit(options.root),
    now: Date.now,
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    attendreMs: options.attendreMs,
    json: options.json,
    log: options.log,
  };
}
