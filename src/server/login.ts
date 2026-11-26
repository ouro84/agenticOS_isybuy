// Sonde du login claude.ai (#34, D6) : `claude auth status --json`, sans inférence, rejouée au plus toutes les 5 minutes.
//
// Les runs `mcp: claudeai` (connecteurs Notion, Jira, Outlook) prennent le login de `~\.claude`, jamais le jeton
// `CLAUDE_CODE_OAUTH_TOKEN` (ADR-0020) : la sonde le retire aussi, pour lire le même login qu'eux. La route
// /api/health ne bloque jamais : elle lit le dernier résultat et relance la sonde en arrière-plan s'il a vieilli
// (process asynchrone, délai de 15 s, une seule sonde en vol). De la réponse, seuls `loggedIn`, `authMethod` et
// `loginExpiresAt` sont gardés : ni email, ni organisation ne sortent par l'API.

import { spawn } from 'node:child_process';
import { renameSync, statSync } from 'node:fs';
import path from 'node:path';
import { currentConfig } from '../config.ts';
import { claudeCommand, isDebugFileArg } from '../runners/claude.ts';
import { LaunchError } from '../runners/process.ts';
import { stateDir } from '../runs/store.ts';

/** Durée de validité d'un résultat. */
export const LOGIN_TTL_MS = 5 * 60_000;
/** Au-delà, la sonde est tuée et compte comme en échec. */
export const LOGIN_TIMEOUT_MS = 15_000;
/** Avertissement quand le login expire dans moins de 3 jours. */
export const LOGIN_WARN_MS = 3 * 24 * 60 * 60_000;
/** Journal de débogage de la sonde (#85, `claudeDebugLog`), dans le dossier d'état ; claude y ajoute chaque sonde. */
export const LOGIN_DEBUG_FILE = 'claude-auth-debug.log';
/** Au-delà, le journal de la sonde passe en `.old` (remplacé) avant la sonde suivante : deux fichiers au plus. */
export const LOGIN_DEBUG_MAX_BYTES = 1024 * 1024;
/** Sortie lue au plus : la réponse attendue tient en quelques centaines d'octets. */
const MAX_OUTPUT_BYTES = 64 * 1024;

/** Commande de réparation, à taper dans un terminal Windows ouvert hors de l'app desktop Claude (paquet MSIX, ADR-0020). */
export const LOGIN_FIX = 'claude auth login';
const OUTSIDE_APP = 'La commande de réparation se lance dans un terminal Windows ouvert hors de l’app desktop Claude (son login est à part).';
const AUTH_METHOD = /^[A-Za-z0-9._-]{1,40}$/;

/** Ce que la sonde garde de `claude auth status --json`. */
export interface AuthStatus {
  loggedIn: boolean;
  authMethod: string | null;
  loginExpiresAt: string | null;
}

export type LoginOutcome =
  | { kind: 'status'; status: AuthStatus }
  /** claude introuvable : l'erreur `claude` de /api/health le dit déjà, la sonde n'ajoute rien. */
  | { kind: 'missing' }
  | { kind: 'failed'; reason: string };

export interface LoginHealthError {
  id: string;
  message: string;
  fix: string;
  at: string;
  level?: 'warning';
}

/** Lance une sonde ; ne lève jamais. `signal` abandonné : process tué (arrêt du serveur). Injectable pour les tests. */
export type AuthStatusRunner = (signal: AbortSignal) => Promise<LoginOutcome>;

/**
 * Lit la sortie de `claude auth status --json` : objet JSON dont `loggedIn` est un booléen. Les champs d'identité
 * (email, orgId, orgName) sont ignorés ; une méthode d'authentification hors forme simple devient « inconnue ».
 */
export function parseAuthStatus(stdout: string): AuthStatus | null {
  let value: unknown;
  try {
    value = JSON.parse(stdout.replace(/^﻿/, ''));
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  if (typeof raw.loggedIn !== 'boolean') return null;
  const method = typeof raw.authMethod === 'string' ? raw.authMethod : null;
  const expires = typeof raw.loginExpiresAt === 'string' && !Number.isNaN(Date.parse(raw.loginExpiresAt)) ? raw.loginExpiresAt : null;
  return {
    loggedIn: raw.loggedIn,
    authMethod: method === null ? null : AUTH_METHOD.test(method) ? method : 'inconnue',
    loginExpiresAt: expires,
  };
}

const DATE_FORMAT = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long', timeStyle: 'short' });
const when = (iso: string) => DATE_FORMAT.format(new Date(iso));

/**
 * Erreurs de santé d'un résultat de sonde, à l'heure `now`. Pure. `failures` : nombre d'échecs techniques d'affilée
 * (délai dépassé, sortie illisible) ; le premier ne donne qu'un avertissement, le deuxième une erreur. Un résultat
 * explicite (non connecté, expiré) reste une erreur tout de suite.
 */
export function loginHealthErrors(outcome: LoginOutcome, checkedAt: number, now: number, failures = 1): LoginHealthError[] {
  const at = new Date(checkedAt).toISOString();
  const error = (message: string, level?: 'warning'): LoginHealthError[] => [{
    id: 'login', message: `${message} ${OUTSIDE_APP} Pour réparer : ${LOGIN_FIX}`, fix: LOGIN_FIX, at, ...(level && { level }),
  }];
  if (outcome.kind === 'missing') return [];
  if (outcome.kind === 'failed') {
    return error(
      `sonde du login claude.ai en échec (${outcome.reason}) : l’état du login est inconnu, à vérifier par claude auth status.`,
      failures < 2 ? 'warning' : undefined,
    );
  }
  const { status } = outcome;
  const impact = 'les runs à connecteurs claude.ai (mcp: claudeai) tourneront sans Notion, Jira ni Outlook.';
  if (!status.loggedIn) return error(`claude n’est connecté à aucun compte claude.ai : ${impact}`);
  if (status.authMethod !== 'claude.ai') {
    return error(`claude est connecté par « ${status.authMethod ?? 'méthode inconnue'} » et non par claude.ai : ${impact}`);
  }
  if (status.loginExpiresAt === null) return [];
  const expires = Date.parse(status.loginExpiresAt);
  if (expires <= now) return error(`login claude.ai expiré depuis le ${when(status.loginExpiresAt)} : ${impact}`);
  if (expires - now < LOGIN_WARN_MS) {
    return error(`login claude.ai expirant le ${when(status.loginExpiresAt)} : à renouveler avant, sinon ${impact}`, 'warning');
  }
  return [];
}

export interface AuthStatusOptions {
  /** Environnement de départ (celui du serveur) ; `CLAUDE_CODE_OAUTH_TOKEN` en est retiré. */
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
  /** Abandon (arrêt du serveur) : le process est tué, la sonde rend `failed`. */
  signal?: AbortSignal;
  /** Journal de débogage de claude (#85) : `--debug-file`, placé avant `auth` (la sous-commande ne l'accepte pas). */
  debugFile?: string;
}

/** Fait passer un journal de la sonde trop gros en `.old`. Jamais d'exception : un échec laisse le journal grossir. */
function rotateDebugFile(file: string): void {
  try {
    if (statSync(file).size > LOGIN_DEBUG_MAX_BYTES) renameSync(file, `${file}.old`);
  } catch {
    // Absent, ou tenu par OneDrive ou l'antivirus : la sonde part quand même.
  }
}

/** Options de la sonde par défaut : journal de débogage dans le dossier d'état si la configuration le demande. */
function defaultDebugFile(): Pick<AuthStatusOptions, 'debugFile'> {
  return currentConfig().values.claudeDebugLog ? { debugFile: path.join(stateDir(), LOGIN_DEBUG_FILE) } : {};
}

/**
 * Lance `claude auth status --json` par le chemin que trouve `findClaude` (claudePath de la configuration compris),
 * sans shell ni entrée standard, sans `CLAUDE_CODE_OAUTH_TOKEN`. Rend le statut, `missing` si claude est introuvable,
 * `failed` sinon (délai dépassé, process en erreur, réponse illisible). Ne lève jamais.
 */
export function runAuthStatus(options: AuthStatusOptions = {}): Promise<LoginOutcome> {
  const env = { ...(options.env ?? process.env) };
  delete env.CLAUDE_CODE_OAUTH_TOKEN;
  const timeoutMs = options.timeoutMs ?? LOGIN_TIMEOUT_MS;
  let command: { command: string; prefix: string[] };
  try {
    command = claudeCommand(env);
  } catch (error) {
    if (error instanceof LaunchError) return Promise.resolve({ kind: 'missing' });
    return Promise.resolve({ kind: 'failed', reason: 'recherche de claude impossible' });
  }
  if (options.signal?.aborted) return Promise.resolve({ kind: 'failed', reason: 'sonde abandonnée' });
  const debug: string[] = [];
  if (options.debugFile !== undefined) {
    if (!isDebugFileArg(options.debugFile)) return Promise.resolve({ kind: 'failed', reason: 'journal de débogage invalide' });
    rotateDebugFile(options.debugFile);
    debug.push('--debug-file', options.debugFile);
  }
  return new Promise((resolve) => {
    let settled = false;
    const settle = (outcome: LoginOutcome) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', onAbort);
      resolve(outcome);
    };
    const onAbort = () => {
      child?.kill();
      settle({ kind: 'failed', reason: 'sonde abandonnée' });
    };
    let child: ReturnType<typeof spawn> | undefined;
    let timer: NodeJS.Timeout | undefined;
    try {
      child = spawn(command.command, [...command.prefix, ...debug, 'auth', 'status', '--json'], {
        env, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'],
      });
    } catch (error) {
      settle({ kind: 'failed', reason: `lancement impossible (${(error as NodeJS.ErrnoException).code ?? 'erreur'})` });
      return;
    }
    options.signal?.addEventListener('abort', onAbort, { once: true });
    timer = setTimeout(() => {
      child?.kill();
      settle({ kind: 'failed', reason: `pas de réponse en ${Math.round(timeoutMs / 1000)} s` });
    }, timeoutMs);
    timer.unref();
    const chunks: Buffer[] = [];
    let size = 0;
    child.stdout?.on('data', (chunk: Buffer) => {
      if (size >= MAX_OUTPUT_BYTES) return;
      chunks.push(chunk);
      size += chunk.length;
    });
    child.once('error', (error: NodeJS.ErrnoException) => settle({ kind: 'failed', reason: `lancement impossible (${error.code ?? 'erreur'})` }));
    child.once('close', (code) => {
      // Le code de sortie ne suffit pas : déconnecté, claude peut sortir en erreur avec une réponse lisible.
      const status = parseAuthStatus(Buffer.concat(chunks).subarray(0, MAX_OUTPUT_BYTES).toString('utf8').trim());
      settle(status ? { kind: 'status', status } : { kind: 'failed', reason: `réponse illisible, code ${code ?? 'inconnu'}` });
    });
  });
}

export interface LoginProbeOptions {
  run?: AuthStatusRunner;
  /** Horloge (règle #32) : heure du résultat et âge du cache. */
  now?: () => number;
  ttlMs?: number;
}

/**
 * Cache de la sonde. `healthErrors()` est synchrone : il rend les erreurs du dernier résultat (aucune tant que la
 * première sonde n'a pas répondu) et relance une sonde si ce résultat a plus de 5 minutes. Une seule sonde en vol.
 */
export class LoginProbe {
  private readonly run: AuthStatusRunner;
  private readonly now: () => number;
  private readonly ttlMs: number;
  private last: { at: number; outcome: LoginOutcome } | null = null;
  private inFlight: Promise<void> | null = null;
  /** Échecs techniques d'affilée (remis à zéro par tout résultat explicite). */
  private failures = 0;
  private readonly abort = new AbortController();
  private stopped = false;

  constructor(options: LoginProbeOptions = {}) {
    this.run = options.run ?? ((signal) => runAuthStatus({ signal, ...defaultDebugFile() }));
    this.now = options.now ?? Date.now;
    this.ttlMs = options.ttlMs ?? LOGIN_TTL_MS;
  }

  /** Lance une sonde, ou rend celle en vol. */
  refresh(): Promise<void> {
    if (this.stopped) return Promise.resolve();
    this.inFlight ??= (async () => {
      let outcome: LoginOutcome;
      try {
        outcome = await this.run(this.abort.signal);
      } catch {
        outcome = { kind: 'failed', reason: 'erreur interne de la sonde' };
      }
      if (!this.stopped) {
        this.last = { at: this.now(), outcome };
        this.failures = outcome.kind === 'failed' ? this.failures + 1 : 0;
      }
    })().finally(() => {
      this.inFlight = null;
    });
    return this.inFlight;
  }

  healthErrors(): LoginHealthError[] {
    const now = this.now();
    if (this.last === null || now - this.last.at >= this.ttlMs) void this.refresh();
    return this.last ? loginHealthErrors(this.last.outcome, this.last.at, now, this.failures) : [];
  }

  /** Arrêt du serveur : la sonde en vol est tuée, aucune autre ne part. */
  stop(): void {
    this.stopped = true;
    this.abort.abort();
  }
}
