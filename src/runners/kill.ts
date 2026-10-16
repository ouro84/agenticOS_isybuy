// Arrêt d'un process et de toute sa descendance (timeout et Stop, ADR-0011) : taskkill borné, code lu.

import { spawnSync } from 'node:child_process';
import path from 'node:path';

const TASKKILL = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'taskkill.exe');

/** Au-delà, taskkill est abandonné : l'appelant le consigne et attend quand même l'événement `exit`. */
export const KILL_TIMEOUT_MS = 10_000;

/** Statut de taskkill quand le process n'existe plus : il est sorti de lui-même entre-temps. */
const TASKKILL_NOT_FOUND = 128;

export interface KillResult {
  /** Vrai si l'arbre est arrêté ou déjà sorti ; faux si taskkill a échoué ou n'a pas répondu à temps. */
  ok: boolean;
  /** Code de sortie de taskkill (win32), null sinon ou s'il n'a pas rendu de code. */
  status: number | null;
  /** Message lisible pour le transcript : échec, délai dépassé, ou process déjà sorti. */
  error: string | null;
  /** Le process n'existait plus au moment du kill. */
  gone?: boolean;
}

export function killTree(pid: number): KillResult {
  if (process.platform === 'win32') {
    const result = spawnSync(TASKKILL, ['/PID', String(pid), '/T', '/F'], {
      windowsHide: true, stdio: 'ignore', timeout: KILL_TIMEOUT_MS,
    });
    if (result.error) {
      const timedOut = (result.error as NodeJS.ErrnoException).code === 'ETIMEDOUT';
      return {
        ok: false, status: result.status,
        error: timedOut ? `taskkill sans réponse en ${KILL_TIMEOUT_MS / 1000} s` : `taskkill impossible : ${result.error.message}`,
      };
    }
    if (result.status === 0) return { ok: true, status: 0, error: null };
    if (result.status === TASKKILL_NOT_FOUND) return { ok: true, status: result.status, error: 'process introuvable : déjà sorti', gone: true };
    return { ok: false, status: result.status, error: `taskkill a échoué (code ${result.status ?? 'inconnu'})` };
  }
  try {
    process.kill(-pid, 'SIGKILL');
    return { ok: true, status: null, error: null };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ESRCH') return { ok: true, status: null, error: 'process introuvable : déjà sorti', gone: true };
    return { ok: false, status: null, error: `kill impossible : ${(error as Error).message}` };
  }
}
