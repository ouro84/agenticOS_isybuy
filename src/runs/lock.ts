// Verrou de la file (ADR-0011, amendement du 16 octobre 2026) : un named pipe Windows ouvert en serveur par le porteur.
// libuv crée la première instance du pipe en exclusif : un second `listen`, d'un autre process comme du même, échoue
// en EADDRINUSE. Le système libère le nom à la mort du process : ni fichier, ni jeton, ni péremption, ni cassage.
// Hors Windows, repli sur une socket Unix dans le dossier du verrou.

import { createHash } from 'node:crypto';
import { mkdirSync, realpathSync, rmSync } from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { subjectsDir } from '../subjects/store.ts';
import { runsDir } from './store.ts';

/** Attente maximale du verrou par le CLI ; sous le délai de 30 s du serveur (ADR-0011). */
export const LOCK_WAIT_MS = 20_000;
export const PIPE_PREFIX = 'agenticos-queue-';
/** Verrous nommés : la file (ADR-0011) et la passe de rétention (ADR-0028) ; même empreinte de dossier, noms distincts. */
export type LockName = 'queue' | 'prune' | 'subjects' | 'schedule';
const LOCK_LABELS: Record<LockName, string> = {
  queue: 'verrou de la file', prune: 'verrou de la passe de rétention', subjects: 'verrou des sujets', schedule: 'verrou de la planification',
};

export class LockTimeoutError extends Error {
  constructor(waitMs: number, name: LockName = 'queue') {
    super(`${LOCK_LABELS[name]} non obtenu en ${Math.round(waitMs / 1000)} s`);
    this.name = 'LockTimeoutError';
  }
}

/** Empreinte d'un dossier : 16 caractères hex du sha256 de son chemin réel en minuscules. Crée le dossier. */
export function lockFingerprint(dir: string): string {
  // realpathSync.native lève ENOENT sur un dossier absent (premier run, dossier de test neuf).
  mkdirSync(dir, { recursive: true });
  const real = realpathSync.native(dir).toLowerCase();
  return createHash('sha256').update(real).digest('hex').slice(0, 16);
}

/**
 * Adresse du verrou. L'empreinte vient de `dir` (option des tests), sinon de AGENTICOS_LOCK_DIR (tests), sinon du
 * dossier runs/. Exception, le verrou `subjects` : `dir` sinon le dossier des sujets (`subjectsDir()`), jamais
 * AGENTICOS_LOCK_DIR, et hors Windows sa socket n'est jamais posée dans le dossier des sujets. Windows : `\\.\pipe\agenticos-<nom>-<empreinte>` (`agenticos-queue-…` pour la file), rien n'est écrit
 * sur disque hors du dossier empreinté. Ailleurs : socket `<nom>.sock` dans ce dossier de test, ou dans
 * `$LOCALAPPDATA|tmpdir/AgenticOS/locks/<empreinte>`.
 */
export function queueLockPath(env: NodeJS.ProcessEnv = process.env, dir?: string, name: LockName = 'queue'): string {
  // Le nom entre tel quel dans l'adresse du pipe : seuls les verrous connus passent.
  if (name !== 'queue' && name !== 'prune' && name !== 'subjects' && name !== 'schedule') throw new Error(`nom de verrou inconnu : ${JSON.stringify(name)}`);
  // Le verrou des sujets porte l'empreinte du dossier des sujets (jamais celle de AGENTICOS_LOCK_DIR, qui nomme la file) ;
  // hors Windows, sa socket n'est jamais posée dans le dossier des sujets lui-même.
  const explicit = name === 'subjects' ? dir : dir ?? (env.AGENTICOS_LOCK_DIR ? path.resolve(env.AGENTICOS_LOCK_DIR) : undefined);
  const fingerprint = lockFingerprint(explicit ?? (name === 'subjects' ? subjectsDir() : runsDir()));
  const prefix = name === 'queue' ? PIPE_PREFIX : `agenticos-${name}-`;
  if (process.platform === 'win32') return `\\\\.\\pipe\\${prefix}${fingerprint}`;
  const socketDir = name !== 'subjects' && explicit ? explicit : path.join(env.LOCALAPPDATA || tmpdir(), 'AgenticOS', 'locks', fingerprint);
  mkdirSync(socketDir, { recursive: true });
  return path.join(socketDir, `${name}.sock`);
}

export interface LockOptions {
  /** Attente maximale avant LockTimeoutError (défaut 20 s). */
  waitMs?: number;
  /** Dossier dont l'empreinte nomme le verrou (tests) ; défaut AGENTICOS_LOCK_DIR, sinon runs/. */
  lockDir?: string;
  /** Verrou visé : la file (défaut), la passe de rétention ou les sujets (`lockDir` nomme alors le dossier des sujets). */
  name?: LockName;
}

export interface QueueLock {
  /** Adresse du pipe (ou de la socket) tenu. */
  address: string;
  /** Ferme le serveur : le nom redevient libre. Idempotent. */
  release(): void;
}

const codeOf = (error: unknown) => (error as NodeJS.ErrnoException).code ?? '';

/** Ouvre le serveur sur l'adresse ; null si elle est déjà tenue. */
function tryListen(address: string): Promise<net.Server | null> {
  return new Promise((resolve, reject) => {
    // Un client qui se connecte (sonde d'orpheline, curieux) est congédié : le pipe ne sert qu'à exister.
    const server = net.createServer((socket) => socket.destroy());
    const onError = (error: Error) => {
      server.removeListener('listening', onListening);
      // EACCES : nom tenu par un autre contexte de sécurité ; on attend comme pour EADDRINUSE.
      if (codeOf(error) === 'EADDRINUSE' || codeOf(error) === 'EACCES') resolve(null);
      else reject(error);
    };
    const onListening = () => {
      server.removeListener('error', onError);
      server.on('error', () => {});
      // Un verrou tenu ne garde pas le process en vie ; sa mort libère le nom.
      server.unref();
      resolve(server);
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(address);
  });
}

/** Socket Unix restée d'un porteur mort : supprimée seulement si personne n'y répond. Rend true si supprimée. */
function removeOrphanSocket(address: string): Promise<boolean> {
  return new Promise((resolve) => {
    const probe = net.connect(address);
    probe.once('connect', () => {
      probe.destroy();
      resolve(false);
    });
    probe.once('error', (error) => {
      if (codeOf(error) === 'ECONNREFUSED' || codeOf(error) === 'ENOENT') {
        rmSync(address, { force: true });
        resolve(true);
      } else {
        resolve(false);
      }
    });
  });
}

const pause = (remainingMs: number) => sleep(Math.max(1, Math.min(remainingMs, 10 + Math.floor(Math.random() * 31))));

/** Prend le verrou de la file ; attente asynchrone (nouvel essai toutes les 10 à 40 ms), jamais bloquante. */
export async function acquireQueueLock(options: LockOptions = {}): Promise<QueueLock> {
  const waitMs = options.waitMs ?? LOCK_WAIT_MS;
  const address = queueLockPath(process.env, options.lockDir, options.name ?? 'queue');
  const deadline = Date.now() + waitMs;
  for (;;) {
    const server = await tryListen(address);
    if (server) {
      let released = false;
      return {
        address,
        release: () => {
          if (released) return;
          released = true;
          server.close();
        },
      };
    }
    if (process.platform !== 'win32' && (await removeOrphanSocket(address))) continue;
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new LockTimeoutError(waitMs, options.name ?? 'queue');
    await pause(remaining);
  }
}

/**
 * Exécute `fn` sous le verrou de la file. `fn` est synchrone : aucune attente dans la section critique, qui reste
 * bornée (balayage de runs/, une ou deux écritures atomiques). Échec de prise : LockTimeoutError.
 */
export async function withQueueLock<T>(fn: () => T, options: LockOptions = {}): Promise<T> {
  const lock = await acquireQueueLock(options);
  try {
    const result = fn();
    if (result instanceof Promise) throw new Error('withQueueLock : la section critique doit être synchrone');
    return result;
  } finally {
    lock.release();
  }
}
