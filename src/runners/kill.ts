// Arrêt d'un process et de toute sa descendance (timeout, puis Stop en M2).

import { spawnSync } from 'node:child_process';
import path from 'node:path';

const TASKKILL = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'taskkill.exe');

export function killTree(pid: number): void {
  if (process.platform === 'win32') {
    spawnSync(TASKKILL, ['/PID', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    return;
  }
  try {
    process.kill(-pid, 'SIGKILL');
  } catch {
    // Process déjà terminé.
  }
}
