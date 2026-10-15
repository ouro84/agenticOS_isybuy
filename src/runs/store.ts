// Stockage d'un run : runs/<id>/ avec meta.json, transcript.jsonl et report.md (ADR-0003).

import { randomBytes } from 'node:crypto';
import { appendFileSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Action } from '../registry/schema.ts';
import type { ParamValues } from './params.ts';
import { appendixSections, renderReport } from './report.ts';
import { isFinal } from './status.ts';
import type { RunStatus } from './status.ts';

/** Racine d'AgenticOS, déduite de l'emplacement du code et non du dossier courant (ADR-0009). */
export const AGENTICOS_ROOT = path.resolve(import.meta.dirname, '..', '..');

/** Délai au-delà duquel un run sans pid de worker est considéré comme jamais démarré. */
export const WORKER_START_GRACE_MS = 60_000;

export interface RunInvocation {
  argv: string[];
  cwd: string;
  detached: boolean;
}

export interface RunMeta {
  id: string;
  actionId: string;
  provider: string;
  runner: Action['runner'];
  params: ParamValues;
  /** Instantané de l'action exécutée, arguments substitués. */
  action: Action;
  invocation: RunInvocation;
  status: RunStatus;
  cause: string | null;
  createdAt: string;
  startedAt: string | null;
  endedAt: string | null;
  durationMs: number | null;
  exitCode: number | null;
  /** pid du worker détaché. */
  pid: number | null;
  /** pid du process lancé par le runner (script, claude). */
  childPid: number | null;
  costUsd: number | null;
  sessionId: string | null;
  parentRunId: string | null;
  /** Écritures tentées par l'agent et refusées par les permissions (result.permission_denials). */
  permissionDenials: unknown[] | null;
  /** Fichiers produits pendant le run, d'après les globs outputs de l'action (R14). */
  outputs: string[] | null;
}

export function runsDir(): string {
  const override = process.env.AGENTICOS_RUNS_DIR;
  return override ? path.resolve(override) : path.join(AGENTICOS_ROOT, 'runs');
}

export function runPath(id: string, file?: string): string {
  return file ? path.join(runsDir(), id, file) : path.join(runsDir(), id);
}

const pad = (value: number, length = 2) => String(value).padStart(length, '0');

/** AAAAMMJJ-HHmmss-<action>-<4 hex>, en heure locale : triable par date. */
export function newRunId(actionId: string, date = new Date()): string {
  const day = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`;
  const time = `${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
  return `${day}-${time}-${actionId}-${randomBytes(2).toString('hex')}`;
}

function sleepSync(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/** Écrit dans un fichier temporaire puis renomme : un lecteur ne voit jamais un JSON à moitié écrit. */
export function writeJsonAtomic(file: string, data: unknown): void {
  const temp = `${file}.${process.pid}.tmp`;
  writeFileSync(temp, JSON.stringify(data, null, 2) + '\n', 'utf8');
  for (let attempt = 1; ; attempt++) {
    try {
      renameSync(temp, file);
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      // OneDrive ou un lecteur peut tenir le fichier ouvert un court instant.
      if (attempt < 5 && (code === 'EPERM' || code === 'EBUSY' || code === 'EACCES')) {
        sleepSync(100);
        continue;
      }
      rmSync(temp, { force: true });
      throw error;
    }
  }
}

/** Crée runs/<id>/ et son meta.json en EN_COURS. */
export function createRun(action: Action, params: ParamValues, invocation: RunInvocation): RunMeta {
  mkdirSync(runsDir(), { recursive: true });
  for (let attempt = 1; ; attempt++) {
    const id = newRunId(action.id);
    try {
      mkdirSync(runPath(id));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST' && attempt < 5) continue;
      throw error;
    }
    const meta: RunMeta = {
      id, actionId: action.id, provider: action.provider, runner: action.runner, params, action, invocation,
      status: 'EN_COURS', cause: null,
      createdAt: new Date().toISOString(), startedAt: null, endedAt: null, durationMs: null, exitCode: null,
      pid: null, childPid: null, costUsd: null, sessionId: null, parentRunId: null,
      permissionDenials: null, outputs: null,
    };
    writeJsonAtomic(runPath(id, 'meta.json'), meta);
    // Présent même si le run n'écrit rien : un run a toujours ses trois fichiers (R12).
    writeFileSync(runPath(id, 'transcript.jsonl'), '', 'utf8');
    return meta;
  }
}

export function readMeta(id: string): RunMeta {
  return JSON.parse(readFileSync(runPath(id, 'meta.json'), 'utf8')) as RunMeta;
}

export function updateMeta(id: string, patch: Partial<RunMeta>): RunMeta {
  const meta = { ...readMeta(id), ...patch };
  writeJsonAtomic(runPath(id, 'meta.json'), meta);
  return meta;
}

/** Ligne de transcript : texte brut d'un flux, ou événement stream-json de claude. */
export type TranscriptEvent =
  | { stream: 'stdout' | 'stderr' | 'system'; line: string }
  | { stream: 'claude'; event: unknown };

export function appendTranscript(id: string, event: TranscriptEvent): void {
  appendFileSync(runPath(id, 'transcript.jsonl'), JSON.stringify({ t: new Date().toISOString(), ...event }) + '\n', 'utf8');
}

/**
 * Termine un run : report.md d'abord, puis le statut final dans meta.json (un lecteur qui voit le statut trouve le CR).
 * `extra` complète meta.json (coût, session, refus, fichiers produits) ; les sections annexes du CR en découlent.
 */
export function finishRun(
  id: string,
  result: { status: RunStatus; cause: string | null; exitCode?: number | null },
  body: string,
  extra: Partial<Pick<RunMeta, 'costUsd' | 'sessionId' | 'permissionDenials' | 'outputs'>> = {},
): RunMeta {
  const current = { ...readMeta(id), ...extra };
  const endedAt = new Date();
  const start = Date.parse(current.startedAt ?? current.createdAt);
  const final: RunMeta = {
    ...current,
    status: result.status,
    cause: result.cause,
    exitCode: result.exitCode ?? current.exitCode,
    endedAt: endedAt.toISOString(),
    durationMs: endedAt.getTime() - start,
  };
  const appendix = appendixSections(final);
  writeFileSync(runPath(id, 'report.md'), renderReport(final, appendix ? `${body.trimEnd()}\n\n${appendix}` : body), 'utf8');
  writeJsonAtomic(runPath(id, 'meta.json'), final);
  return final;
}

export function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM : le process existe mais appartient à un autre contexte.
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/** Marque ECHEC un run EN_COURS dont le worker a disparu ou n'a jamais démarré. */
export function markOrphan(id: string, now = Date.now()): RunMeta {
  const meta = readMeta(id);
  if (isFinal(meta.status)) return meta;
  if (meta.pid !== null) {
    if (isAlive(meta.pid)) return meta;
    // Le worker a pu écrire son statut final entre les deux lectures.
    const latest = readMeta(id);
    if (isFinal(latest.status)) return latest;
    const cause = 'worker disparu sans statut final';
    return finishRun(id, { status: 'ECHEC', cause }, `Run en échec : ${cause} (pid ${meta.pid}).`);
  }
  if (now - Date.parse(meta.createdAt) > WORKER_START_GRACE_MS) {
    const cause = 'worker jamais démarré';
    return finishRun(id, { status: 'ECHEC', cause }, `Run en échec : ${cause}.`);
  }
  return meta;
}
