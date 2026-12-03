import assert from 'node:assert/strict';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  acquireQueueLock, LOCK_WAIT_MS, lockFingerprint, LockTimeoutError, PIPE_PREFIX, queueLockPath, withQueueLock,
} from '../src/runs/lock.ts';
import { isAlive } from '../src/runs/store.ts';
import { WAIT_CEILING_MS, waitUntil } from './helpers/wait.ts';

const freshDir = () => mkdtempSync(path.join(tmpdir(), 'agenticos-lock-'));
const contender = path.join(import.meta.dirname, 'fixtures', 'lock-contender.mjs');
const isWindows = process.platform === 'win32';

/** Porteur sorti avant d'avoir pris le verrou : définitif, à relever tout de suite (pas « pas encore »). */
class HolderExitedError extends Error {}

/** Un process qui prend le verrou et le garde jusqu'à sa mort ; rendu une fois son fichier « verrou pris » écrit. */
async function holder(dir: string): Promise<ChildProcess> {
  const taken = path.join(mkdtempSync(path.join(tmpdir(), 'agenticos-lock-pris-')), 'verrou-pris');
  const child = spawn(process.execPath, [contender, 'hold', dir, taken], { stdio: ['ignore', 'ignore', 'inherit'] });
  let exitCode: number | null | undefined;
  child.once('exit', (code) => (exitCode = code));
  await waitUntil(() => {
    if (exitCode !== undefined) throw new HolderExitedError(`porteur sorti en ${exitCode} avant d'avoir pris le verrou`);
    return existsSync(taken);
  }, { what: 'verrou pris par le porteur', failFast: (error) => error instanceof HolderExitedError }).catch((error) => {
    child.kill('SIGKILL');
    throw error;
  });
  return child;
}

const exited = (child: ChildProcess) => new Promise<void>((resolve) => {
  if (child.exitCode !== null || child.signalCode !== null) resolve();
  else child.once('exit', () => resolve());
});

describe('verrou de la file : named pipe (ADR-0011 amendée)', () => {
  it('constante d’ADR-0011 : 20 s d’attente', () => {
    assert.equal(LOCK_WAIT_MS, 20_000);
  });

  it('prend et libère : tenu, un second preneur attend ; libéré, il le prend', async () => {
    const dir = freshDir();
    const lock = await acquireQueueLock({ lockDir: dir });
    await assert.rejects(acquireQueueLock({ lockDir: dir, waitMs: 100 }), LockTimeoutError);
    lock.release();
    lock.release(); // idempotent
    // Plafond anti-blocage, pas une mesure : le nom se libère à la fermeture du serveur.
    (await acquireQueueLock({ lockDir: dir, waitMs: WAIT_CEILING_MS })).release();
  });

  it('aucun fichier : le dossier empreinté reste vide, aucun queue.lock', async () => {
    const dir = freshDir();
    await withQueueLock(() => {
      if (isWindows) assert.deepEqual(readdirSync(dir), []);
    }, { lockDir: dir });
    assert.deepEqual(readdirSync(dir).filter((name) => name !== 'queue.sock'), []);
  });

  it('libère aussi quand la section critique lève', async () => {
    const dir = freshDir();
    await assert.rejects(withQueueLock(() => { throw new Error('boum'); }, { lockDir: dir }), /boum/);
    (await acquireQueueLock({ lockDir: dir, waitMs: WAIT_CEILING_MS })).release();
  });

  it('refuse une section critique asynchrone, et libère', async () => {
    const dir = freshDir();
    await assert.rejects(withQueueLock(async () => 1, { lockDir: dir }), /synchrone/);
    (await acquireQueueLock({ lockDir: dir, waitMs: WAIT_CEILING_MS })).release();
  });

  it('deux acquire dans le même process : sérialisés', async () => {
    const dir = freshDir();
    const first = await acquireQueueLock({ lockDir: dir });
    let secondResolved = false;
    const second = acquireQueueLock({ lockDir: dir, waitMs: WAIT_CEILING_MS }).then((lock) => {
      secondResolved = true;
      return lock;
    });
    // Un troisième preneur échoue sur le verrou tenu : pendant toute son attente, le second réessayait aussi.
    await assert.rejects(acquireQueueLock({ lockDir: dir, waitMs: 200 }), LockTimeoutError);
    assert.equal(secondResolved, false, 'le second a pris un verrou tenu');
    first.release();
    (await second).release();

    // 20 prises lancées dans le même tour, chacune tenue 5 ms (le temps que les autres réessaient) : jamais deux porteurs.
    let holders = 0;
    let maxHolders = 0;
    await Promise.all(Array.from({ length: 20 }, async () => {
      const lock = await acquireQueueLock({ lockDir: dir, waitMs: WAIT_CEILING_MS });
      holders++;
      maxHolders = Math.max(maxHolders, holders);
      await new Promise((resolve) => setTimeout(resolve, 5));
      holders--;
      lock.release();
    }));
    assert.equal(maxHolders, 1);
  });

  it('attente au-delà de waitMs face à un porteur vivant : LockTimeoutError', async () => {
    const dir = freshDir();
    const child = await holder(dir);
    try {
      const start = Date.now();
      await assert.rejects(withQueueLock(() => 1, { lockDir: dir, waitMs: 300 }), LockTimeoutError);
      const elapsed = Date.now() - start;
      // Borne basse seulement (issue #32) : l'abandon n'arrive pas avant waitMs ; sa durée au-delà dépend de la charge.
      assert.ok(elapsed >= 300, `${elapsed} ms`);
    } finally {
      child.kill('SIGKILL');
      await exited(child);
    }
  });

  for (const [label, kill] of [
    ['process.kill', (child: ChildProcess) => child.kill('SIGKILL')],
    ['taskkill /F', (child: ChildProcess) => (isWindows
      ? spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', timeout: 10_000 })
      : child.kill('SIGKILL'))],
  ] as const) {
    it(`porteur tué brutalement (${label}) : verrou repris par l'attendant`, async () => {
      const dir = freshDir();
      const child = await holder(dir);
      await assert.rejects(acquireQueueLock({ lockDir: dir, waitMs: 100 }), LockTimeoutError);
      // Plafond anti-blocage seulement : le système libère le pipe à la mort du porteur, sans péremption (ADR-0011
      // amendée). Le délai de reprise est relevé, jamais borné (issue #32).
      const waiting = acquireQueueLock({ lockDir: dir, waitMs: WAIT_CEILING_MS });
      kill(child);
      await exited(child);
      const start = Date.now();
      const lock = await waiting;
      console.log(`verrou repris ${Date.now() - start} ms après la mort du porteur (${label})`);
      lock.release();
    });
  }
});

describe('verrou de la file : adresse et empreinte', () => {
  it('verrous nommés : file et passe de rétention distincts, tout autre nom refusé ; message du délai selon le verrou', async () => {
    const dir = freshDir();
    assert.notEqual(queueLockPath({}, dir, 'prune'), queueLockPath({}, dir, 'queue'));
    assert.equal(queueLockPath({}, dir), queueLockPath({}, dir, 'queue'));
    for (const name of ['autre', 'queue\\..\\x', '', 'prune/x']) {
      assert.throws(() => queueLockPath({}, dir, name as 'queue'), /nom de verrou inconnu/);
    }
    assert.equal(new LockTimeoutError(20_000).message, 'verrou de la file non obtenu en 20 s');
    assert.equal(new LockTimeoutError(20_000, 'prune').message, 'verrou de la passe de rétention non obtenu en 20 s');
    // Verrou de la planification (#75) : nom propre, distinct de la file et de la rétention, qui ne se gênent pas.
    assert.equal(new LockTimeoutError(20_000, 'schedule').message, 'verrou de la planification non obtenu en 20 s');
    assert.notEqual(queueLockPath({}, dir, 'schedule'), queueLockPath({}, dir, 'queue'));
    assert.notEqual(queueLockPath({}, dir, 'schedule'), queueLockPath({}, dir, 'prune'));
    const planning = await acquireQueueLock({ lockDir: dir, name: 'schedule', waitMs: 5_000 });
    try {
      await assert.rejects(acquireQueueLock({ lockDir: dir, name: 'schedule', waitMs: 0 }), /verrou de la planification non obtenu/);
      (await acquireQueueLock({ lockDir: dir, waitMs: 5_000 })).release();
    } finally {
      planning.release();
    }
    const held = await acquireQueueLock({ lockDir: dir, name: 'prune', waitMs: 5_000 });
    try {
      await assert.rejects(acquireQueueLock({ lockDir: dir, name: 'prune', waitMs: 0 }), /verrou de la passe de rétention non obtenu/);
      // Le verrou de la file reste libre : les deux noms ne se gênent pas.
      (await acquireQueueLock({ lockDir: dir, waitMs: 5_000 })).release();
    } finally {
      held.release();
    }
  });

  it('verrou des sujets : nom distinct de la file, empreinte du dossier des sujets, tenus en même temps', async () => {
    const dir = freshDir();
    const other = freshDir();
    assert.notEqual(queueLockPath({}, dir, 'subjects'), queueLockPath({}, dir, 'queue'));
    assert.notEqual(queueLockPath({}, dir, 'subjects'), queueLockPath({}, dir, 'prune'));
    assert.notEqual(queueLockPath({}, dir, 'subjects'), queueLockPath({}, other, 'subjects'));
    // AGENTICOS_LOCK_DIR nomme la file, jamais le verrou des sujets.
    assert.equal(queueLockPath({ AGENTICOS_LOCK_DIR: other }, dir, 'subjects'), queueLockPath({}, dir, 'subjects'));
    if (isWindows) assert.equal(queueLockPath({}, dir, 'subjects'), `\\\\.\\pipe\\agenticos-subjects-${lockFingerprint(dir)}`);
    assert.equal(queueLockPath({}, dir, 'queue'), queueLockPath({}, dir));
    if (isWindows) assert.equal(queueLockPath({}, dir, 'queue'), `\\\\.\\pipe\\agenticos-queue-${lockFingerprint(dir)}`);
    // Sans dir : empreinte du dossier des sujets de l'environnement, pas de AGENTICOS_LOCK_DIR ni de runs/.
    const saved = process.env.AGENTICOS_SUBJECTS_DIR;
    try {
      process.env.AGENTICOS_SUBJECTS_DIR = other;
      assert.equal(queueLockPath({ AGENTICOS_LOCK_DIR: dir }, undefined, 'subjects'), queueLockPath({}, other, 'subjects'));
    } finally {
      if (saved === undefined) delete process.env.AGENTICOS_SUBJECTS_DIR;
      else process.env.AGENTICOS_SUBJECTS_DIR = saved;
    }
    assert.equal(new LockTimeoutError(5_000, 'subjects').message, 'verrou des sujets non obtenu en 5 s');
    const subjects = await acquireQueueLock({ lockDir: dir, name: 'subjects', waitMs: 5_000 });
    const queue = await acquireQueueLock({ lockDir: dir, waitMs: 5_000 });
    try {
      await assert.rejects(acquireQueueLock({ lockDir: dir, name: 'subjects', waitMs: 100 }), /verrou des sujets non obtenu/);
      await assert.rejects(acquireQueueLock({ lockDir: dir, waitMs: 100 }), LockTimeoutError);
    } finally {
      subjects.release();
      queue.release();
    }
  });

  it('deux graphies du même dossier (casse, séparateurs, ..) donnent la même empreinte', () => {
    const dir = freshDir();
    const reference = lockFingerprint(dir);
    assert.match(reference, /^[0-9a-f]{16}$/);
    assert.equal(lockFingerprint(dir.replaceAll('\\', '/')), reference);
    assert.equal(lockFingerprint(path.join(dir, 'sous', '..')), reference);
    if (isWindows) assert.equal(lockFingerprint(dir.toUpperCase()), reference);
    assert.notEqual(lockFingerprint(freshDir()), reference);
  });

  it('runs/ absent au premier run : créé avant le calcul de l’empreinte', () => {
    const absent = path.join(freshDir(), 'jamais', 'runs');
    assert.match(lockFingerprint(absent), /^[0-9a-f]{16}$/);
    assert.ok(existsSync(absent));
  });

  it('adresse : empreinte de AGENTICOS_LOCK_DIR, sinon de runs/ ; rien créé sous LOCALAPPDATA (Windows)', () => {
    const base = freshDir();
    const override = path.join(base, 'verrou');
    const viaEnv = queueLockPath({ AGENTICOS_LOCK_DIR: override });
    const saved = process.env.AGENTICOS_RUNS_DIR;
    const runs = path.join(base, 'runs-neuf');
    const appdata = path.join(base, 'appdata');
    try {
      process.env.AGENTICOS_RUNS_DIR = runs;
      const viaRuns = queueLockPath({ LOCALAPPDATA: appdata });
      if (isWindows) {
        assert.equal(viaEnv, `\\\\.\\pipe\\${PIPE_PREFIX}${lockFingerprint(override)}`);
        assert.equal(viaRuns, `\\\\.\\pipe\\${PIPE_PREFIX}${lockFingerprint(runs)}`);
        assert.equal(existsSync(appdata), false);
      } else {
        assert.equal(viaEnv, path.join(override, 'queue.sock'));
        assert.equal(viaRuns, path.join(appdata, 'AgenticOS', 'locks', lockFingerprint(runs), 'queue.sock'));
      }
      assert.ok(existsSync(runs));
    } finally {
      if (saved === undefined) delete process.env.AGENTICOS_RUNS_DIR;
      else process.env.AGENTICOS_RUNS_DIR = saved;
    }
  });
});

describe('verrou de la file : exclusion mutuelle multi-process', () => {
  it('8 process × 50 prises : compteur 400, intervalles mesurés sans chevauchement', { timeout: 120_000 }, async () => {
    const dir = freshDir();
    const work = freshDir();
    const witness = path.join(work, 'temoin');
    const counter = path.join(work, 'compteur');
    writeFileSync(counter, '0');
    const start = Date.now();
    const pids: number[] = [];
    const files = Array.from({ length: 8 }, (_, index) => path.join(work, `intervalles-${index}.json`));
    const results = await Promise.all(files.map((file) => new Promise<{ code: number | null; out: string }>((resolve) => {
      const child = spawn(process.execPath, [contender, 'take', dir, witness, counter, '50', file], { stdio: ['ignore', 'pipe', 'inherit'] });
      pids.push(child.pid!);
      let out = '';
      child.stdout.on('data', (chunk) => (out += chunk));
      child.on('close', (code) => resolve({ code, out }));
    })));
    const elapsed = Date.now() - start;
    for (const { code, out } of results) {
      assert.equal(code, 0, out);
      assert.equal(JSON.parse(out).overlaps, 0);
    }
    assert.equal(readFileSync(counter, 'utf8'), '400');
    assert.equal(existsSync(witness), false);

    const sections = files.flatMap((file) => {
      const { pid, intervals } = JSON.parse(readFileSync(file, 'utf8')) as { pid: number; intervals: [string, string][] };
      return intervals.map(([enter, exit]) => ({ pid, enter: BigInt(enter), exit: BigInt(exit) }));
    });
    assert.equal(sections.length, 400);
    sections.sort((a, b) => (a.enter < b.enter ? -1 : a.enter > b.enter ? 1 : 0));
    for (let index = 1; index < sections.length; index++) {
      const [previous, current] = [sections[index - 1], sections[index]];
      assert.ok(current.enter > previous.exit, `chevauchement : ${previous.pid} [${previous.enter}, ${previous.exit}] et ${current.pid} entré à ${current.enter}`);
    }
    for (const pid of pids) assert.equal(isAlive(pid), false, `pid ${pid} vivant`);
    console.log(`exclusion mutuelle : 400 prises en ${elapsed} ms`);
  });
});
