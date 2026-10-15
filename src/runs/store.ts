// Stockage d'un run : runs/<id>/ avec meta.json, transcript.jsonl et report.md (ADR-0003).
// meta.json a un seul écrivain, le worker ; markOrphan est le seul autre, et seulement worker mort (ADR-0010).

import { randomBytes } from 'node:crypto';
import { appendFileSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { uptime } from 'node:os';
import path from 'node:path';
import type { Action } from '../registry/schema.ts';
import type { ParamValues } from './params.ts';
import { appendixSections, renderReport } from './report.ts';
import { TECHNICAL_STATES, VERDICTS, isFinal } from './status.ts';
import type { RunStatus } from './status.ts';

/** Racine d'AgenticOS, déduite de l'emplacement du code et non du dossier courant (ADR-0009). */
export const AGENTICOS_ROOT = path.resolve(import.meta.dirname, '..', '..');

/** Délai au-delà duquel un run sans pid de worker est considéré comme jamais démarré. */
export const WORKER_START_GRACE_MS = 60_000;

/** Écriture atomique : tentatives sur EPERM, EBUSY, EACCES (OneDrive tient les fichiers neufs, ADR-0010). */
export const WRITE_ATTEMPTS = 20;
export const WRITE_RETRY_MS = 250;

/** Version du format de meta.json ; un lecteur tolère les champs absents des runs antérieurs. */
export const META_SCHEMA_VERSION = 1;

/** Marge entre l'heure de boot calculée et le début d'un run (ADR-0010). */
export const BOOT_MARGIN_MS = 30_000;

export interface RunInvocation {
  argv: string[];
  cwd: string;
  detached: boolean;
}

export interface RunMeta {
  /** 1 depuis ADR-0010 ; 0 pour un meta.json antérieur, sans le champ. */
  schemaVersion: number;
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
  /** pid du worker détaché, écrit par le worker lui-même (ADR-0010). */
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

/** Dossier d'état du serveur (marques héritées, premier démarrage) ; lu à chaque appel, jamais mis en cache. */
export function stateDir(): string {
  const override = process.env.AGENTICOS_STATE_DIR;
  return override ? path.resolve(override) : path.join(AGENTICOS_ROOT, 'state');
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

/** Écrit dans un fichier temporaire puis renomme : un lecteur ne voit jamais un fichier à moitié écrit. */
export function writeTextAtomic(file: string, text: string): void {
  const temp = `${file}.${process.pid}.tmp`;
  for (let attempt = 1; ; attempt++) {
    try {
      writeFileSync(temp, text, 'utf8');
      renameSync(temp, file);
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      // OneDrive ou un lecteur peut tenir le fichier ouvert un instant.
      if (attempt < WRITE_ATTEMPTS && (code === 'EPERM' || code === 'EBUSY' || code === 'EACCES')) {
        sleepSync(WRITE_RETRY_MS);
        continue;
      }
      rmSync(temp, { force: true });
      throw error;
    }
  }
}

export function writeJsonAtomic(file: string, data: unknown): void {
  writeTextAtomic(file, JSON.stringify(data, null, 2) + '\n');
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
      schemaVersion: META_SCHEMA_VERSION,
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

const RUN_STATUSES: readonly string[] = [...VERDICTS, ...TECHNICAL_STATES];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const text = (value: unknown): string | null => (typeof value === 'string' ? value : null);
const finite = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);

/** Complète un meta.json lu tel quel : champs absents à null (ou valeur neutre), champs inconnus non repris. */
function fillMeta(raw: Record<string, unknown>): RunMeta {
  const id = text(raw.id) ?? '';
  const actionId = text(raw.actionId) ?? '';
  const snapshot = isRecord(raw.action) ? raw.action : null;
  const provider = text(raw.provider) ?? text(snapshot?.provider) ?? '';
  const runner = (text(raw.runner) ?? text(snapshot?.runner) ?? 'script') as Action['runner'];
  const action = (snapshot ?? {
    id: actionId, label: actionId, provider, runner, cwd: '', params: [], timeoutMs: 0, allowedTools: [], outputs: [],
    source: { file: '', line: 0 },
  }) as unknown as Action;
  const invocation = isRecord(raw.invocation)
    ? (raw.invocation as unknown as RunInvocation)
    : { argv: [], cwd: '', detached: false };
  return {
    schemaVersion: finite(raw.schemaVersion) ?? 0,
    id, actionId, provider, runner,
    params: isRecord(raw.params) ? (raw.params as ParamValues) : {},
    action, invocation,
    status: (RUN_STATUSES.includes(raw.status as string) ? raw.status : 'INCONNU') as RunStatus,
    cause: text(raw.cause),
    createdAt: text(raw.createdAt) ?? '',
    startedAt: text(raw.startedAt),
    endedAt: text(raw.endedAt),
    durationMs: finite(raw.durationMs),
    exitCode: finite(raw.exitCode),
    pid: finite(raw.pid),
    childPid: finite(raw.childPid),
    costUsd: finite(raw.costUsd),
    sessionId: text(raw.sessionId),
    parentRunId: text(raw.parentRunId),
    permissionDenials: Array.isArray(raw.permissionDenials) ? raw.permissionDenials : null,
    outputs: Array.isArray(raw.outputs) ? raw.outputs.filter((item): item is string => typeof item === 'string') : null,
  };
}

/**
 * Meta complet à partir d'un meta.json lu tel quel (schéma M0 compris), ou null s'il manque
 * id, actionId, status ou createdAt, ou si status n'est pas un statut de l'ADR-0005.
 */
export function normalizeMeta(raw: unknown): RunMeta | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.id !== 'string' || raw.id === '') return null;
  if (typeof raw.actionId !== 'string' || raw.actionId === '') return null;
  if (typeof raw.status !== 'string' || !RUN_STATUSES.includes(raw.status)) return null;
  if (typeof raw.createdAt !== 'string' || Number.isNaN(Date.parse(raw.createdAt))) return null;
  return fillMeta(raw);
}

/** Meta complété sans perdre de champ inconnu : sert aux écritures sur un meta.json antérieur. */
function completeMeta(raw: unknown): RunMeta {
  const record = isRecord(raw) ? raw : {};
  return { ...record, ...fillMeta(record) };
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
  const current = { ...completeMeta(readMeta(id)), ...extra };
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
  writeTextAtomic(runPath(id, 'report.md'), renderReport(final, appendix ? `${body.trimEnd()}\n\n${appendix}` : body));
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

/** Heure de démarrage du système, sur l'horloge réelle : jamais déduite d'un `now` injecté (ADR-0010). */
export function bootTime(): number {
  return Date.now() - uptime() * 1000;
}

/**
 * Marque ECHEC un run EN_COURS dont le worker a disparu, n'a jamais démarré, ou a commencé avant le boot
 * (après un redémarrage, le pid a pu être réattribué : il ne prouve plus rien).
 */
export function markOrphan(id: string, now = Date.now(), boot = bootTime()): RunMeta {
  const meta = readMeta(id);
  if (isFinal(meta.status)) return meta;
  // Règle du boot d'abord : elle couvre les deux branches, pid présent ou absent.
  if (Date.parse(meta.startedAt ?? meta.createdAt) < boot - BOOT_MARGIN_MS) {
    const cause = 'worker disparu avant le redémarrage';
    return finishRun(id, { status: 'ECHEC', cause }, `Run en échec : ${cause}.`);
  }
  if (meta.pid !== null && meta.pid !== undefined) {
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

/**
 * Marques posées par le serveur, à part de meta.json (ADR-0010). Un run sans marks.json est non lu.
 * Les champs inconnus (notifiedAt en M5, décision en M3) sont conservés tels quels.
 */
export interface RunMarks {
  readAt: string | null;
  [key: string]: unknown;
}

/** Parse le contenu de marks.json en gardant tous ses champs ; un readAt qui n'est pas une date texte donne null. */
export function parseMarks(raw: unknown): RunMarks {
  return isRecord(raw) ? { ...raw, readAt: text(raw.readAt) } : { readAt: null };
}

/**
 * Lecture stricte de marks.json : null si absent, exception s'il est illisible ou n'est pas un objet JSON
 * (une écriture ne doit pas écraser un fichier qu'on n'a pas su lire).
 */
export function loadMarks(id: string): RunMarks | null {
  let content: string;
  try {
    content = readFileSync(runPath(id, 'marks.json'), 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
  const raw: unknown = JSON.parse(content.charCodeAt(0) === 0xfeff ? content.slice(1) : content);
  if (!isRecord(raw)) throw new Error('marks.json n’est pas un objet JSON');
  return parseMarks(raw);
}

/** Ne lève jamais : fichier absent ou illisible → non lu. */
export function readMarks(id: string): RunMarks {
  try {
    return loadMarks(id) ?? { readAt: null };
  } catch {
    return { readAt: null };
  }
}

/** Écrit marks.json ; le serveur en est le seul écrivain, par MarksStore (src/server/marks.ts). */
export function writeMarks(id: string, marks: RunMarks): void {
  writeJsonAtomic(runPath(id, 'marks.json'), marks);
}
