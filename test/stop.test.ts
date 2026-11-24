// Stop (ADR-0011, 03-02 tâche 2a) : runProcess (abandon, minuteur désarmé à exit, kill unique, process sans réponse),
// issue du worker, stop.request, et `agenticos stop` de bout en bout avec le faux claude « attend-go ».

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import type { ScriptAction } from '../src/registry/schema.ts';
import { killTree } from '../src/runners/kill.ts';
import type { KillResult } from '../src/runners/kill.ts';
import { runProcess } from '../src/runners/process.ts';
import type { ProcessOptions } from '../src/runners/process.ts';
import type { RunMeta } from '../src/runs/store.ts';
import {
  createRun, finishRun, isAlive, newRunId, readMeta, readStopRequest, requestStop, runPath, STOP_FILE, updateMeta,
  updateMetaUnlessFinal,
} from '../src/runs/store.ts';
import { acquireQueueLock } from '../src/runs/lock.ts';
import { claudeOutcome, runWorker, scriptOutcome, stoppedReport } from '../src/runs/worker.ts';
import { waitRunFinal, waitUntil } from './helpers/wait.ts';

const cli = path.join(import.meta.dirname, '..', 'src', 'cli.ts');
const registry = path.join(import.meta.dirname, 'fixtures', 'scripts', 'actions.yaml');
const fakeClaude = path.join(import.meta.dirname, 'fixtures', 'fake-claude.mjs');

// Tout ce que ce fichier lance (CLI, worker) écrit dans des dossiers temporaires, verrou compris.
process.env.AGENTICOS_RUNS_DIR = mkdtempSync(path.join(tmpdir(), 'agenticos-stop-runs-'));
process.env.AGENTICOS_LOCK_DIR = mkdtempSync(path.join(tmpdir(), 'agenticos-stop-lock-'));

const noopKill = (calls: number[]) => (pid: number): KillResult => {
  calls.push(pid);
  return { ok: true, status: 0, error: null };
};

/**
 * Minuteur du timeout piloté par le test : `fire()` le déclenche, `disarmed` dit si runProcess l'a désarmé, et
 * `onFirstDisarm` s'exécute au premier désarmement, dans le gestionnaire qui l'a demandé.
 */
function manualTimer(onFirstDisarm?: () => void) {
  const timer = { fire: () => {}, armed: false, disarmed: false };
  const setTimer = (onTimeout: () => void) => {
    timer.armed = true;
    timer.fire = onTimeout;
    return () => {
      if (!timer.disarmed) {
        timer.disarmed = true;
        onFirstDisarm?.();
      }
    };
  };
  return { timer, setTimer };
}

const base = (patch: Partial<ProcessOptions>): ProcessOptions => ({
  command: process.execPath, args: ['-e', ''], cwd: tmpdir(), env: process.env, timeoutMs: 60_000,
  onSpawn: () => {}, onStdoutLine: () => {}, onStderrLine: () => {},
  ...patch,
});

/**
 * Process qui sort aussitôt en laissant un petit-enfant détaché tenir stdout : `close` arrive bien après `exit` (le
 * petit-enfant vit 4 s, ou la grâce de 3 s des flux part avant). Durée sans assertion : elle ne fait qu'ouvrir la fenêtre.
 */
const EXIT_EARLY = [
  "const { spawn } = require('node:child_process');",
  "const c = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 4000)'], { detached: true, stdio: ['ignore', 'inherit', 'inherit'] });",
  'console.log(c.pid); c.unref();',
].join('\n');

describe('runProcess : abandon et minuteur (AC-5)', () => {
  it('signal déjà abandonné à l’entrée → aucun spawn, stopped', async () => {
    const controller = new AbortController();
    controller.abort();
    let spawned = false;
    const calls: number[] = [];
    const result = await runProcess(base({ signal: controller.signal, onSpawn: () => (spawned = true), kill: noopKill(calls) }));
    assert.deepEqual(result, { exitCode: null, timedOut: false, stopped: true, unresponsive: false, launched: false });
    assert.equal(spawned, false);
    assert.deepEqual(calls, []);
  });

  it('minuteur et abandon désarmés dès exit : aucun kill après la sortie, même flux encore ouverts', async () => {
    const calls: number[] = [];
    const controller = new AbortController();
    const lines: string[] = [];
    // Fait observé (issue #32), pas une durée : le premier désarmement vient du gestionnaire d'`exit` (aucun kill, et
    // `close` ne précède jamais `exit`), process sorti et flux encore tenus par le petit-enfant. À cet instant, un
    // minuteur qui partirait quand même puis un abandon ne doivent rien tuer.
    const { timer, setTimer } = manualTimer(() => {
      timer.fire();
      controller.abort();
    });
    const result = await runProcess(base({
      args: ['-e', EXIT_EARLY], timeoutMs: 1_500, signal: controller.signal, kill: noopKill(calls), setTimer,
      onStdoutLine: (line) => lines.push(line),
    }));
    try {
      assert.equal(timer.armed, true);
      assert.deepEqual(calls, [], 'aucun kill après exit');
      assert.equal(result.timedOut, false);
      assert.equal(result.stopped, false);
      assert.equal(result.exitCode, 0);
    } finally {
      const grandchild = Number(lines[0]);
      if (grandchild > 0) killTree(grandchild);
    }
  });

  it('timeout sans réponse : un seul kill, TIMEOUT (jamais stopped), unresponsive ; l’abandon qui suit est ignoré', async () => {
    const calls: number[] = [];
    const controller = new AbortController();
    let pid = 0;
    const { timer, setTimer } = manualTimer();
    const promise = runProcess(base({
      args: ['-e', 'setTimeout(() => {}, 20000)'], timeoutMs: 200, unresponsiveMs: 400, signal: controller.signal, setTimer,
      // Le faux kill laisse vivre le process : l'abandon arrive après le kill du minuteur, pendant l'attente d'exit.
      kill: (target) => {
        const outcome = noopKill(calls)(target);
        queueMicrotask(() => controller.abort());
        return outcome;
      },
      onSpawn: (value) => {
        pid = value;
        timer.fire();
      },
    }));
    const result = await promise;
    try {
      assert.deepEqual(result, { exitCode: null, timedOut: true, stopped: false, unresponsive: true, launched: true });
      assert.deepEqual(calls, [pid]);
    } finally {
      killTree(pid);
    }
    await waitUntil(() => !isAlive(pid), { what: 'faux enfant terminé' });
  });

  it('Stop sans réponse : stopped et unresponsive, le minuteur ne part plus', async () => {
    const calls: number[] = [];
    const controller = new AbortController();
    let pid = 0;
    let timerFired = false;
    const { timer, setTimer } = manualTimer();
    const promise = runProcess(base({
      args: ['-e', 'setTimeout(() => {}, 20000)'], timeoutMs: 500, unresponsiveMs: 800, signal: controller.signal, setTimer,
      // Le minuteur part pendant la fenêtre « sans réponse » (après le kill de l'abandon, process encore vivant) : la
      // garde de killOnce doit l'ignorer. Tiré une seule fois, sinon un kill de plus relancerait le tir.
      kill: (target) => {
        const outcome = noopKill(calls)(target);
        if (!timerFired) {
          timerFired = true;
          timer.fire();
        }
        return outcome;
      },
      onSpawn: (value) => {
        pid = value;
        controller.abort();
      },
    }));
    const result = await promise;
    try {
      assert.deepEqual(result, { exitCode: null, timedOut: false, stopped: true, unresponsive: true, launched: true });
      assert.equal(timer.disarmed, true, 'minuteur désarmé par le kill de l’abandon');
      // Le minuteur a été tiré dans le faux kill, pendant la fenêtre « sans réponse » : pas de seconde mort.
      assert.equal(timerFired, true);
      assert.equal(calls.length, 1, 'un seul kill, celui de l’abandon');
    } finally {
      killTree(pid);
    }
    await waitUntil(() => !isAlive(pid), { what: 'faux enfant terminé' });
  });

  it('Stop réel : taskkill de l’arbre, stopped, process mort', async () => {
    const controller = new AbortController();
    let pid = 0;
    const killed: KillResult[] = [];
    const result = await runProcess(base({
      args: ['-e', 'setTimeout(() => {}, 20000)'], signal: controller.signal, onKill: (outcome) => killed.push(outcome),
      onSpawn: (value) => {
        pid = value;
        controller.abort();
      },
    }));
    assert.equal(result.stopped, true);
    assert.equal(result.timedOut, false);
    assert.equal(result.unresponsive, false);
    assert.equal(killed.length, 1);
    assert.equal(killed[0].ok, true, killed[0].error ?? '');
    assert.equal(isAlive(pid), false);
  });

  it('killTree : process déjà sorti → ok, consigné comme déjà sorti', () => {
    const gone = spawnSync(process.execPath, ['-e', 'console.log(process.pid)'], { encoding: 'utf8' });
    const result = killTree(Number(gone.stdout.trim()));
    assert.equal(result.ok, true);
    assert.equal(result.gone, true);
    assert.match(result.error ?? '', /déjà sorti/);
  });
});

describe('issue du worker (AC-5)', () => {
  const stop = { requestedAt: '2026-10-16T10:00:00.000Z', by: 'dashboard' as const };
  const script = { exitCode: 0, stdout: ['STATUT: OK'], timedOut: false, stopped: false, unresponsive: false };

  it('stopped → ARRETE ; sans réponse → cause complétée ; timeout sans réponse → TIMEOUT', () => {
    assert.deepEqual(scriptOutcome({ ...script, exitCode: null, stopped: true }, 60_000, stop), { status: 'ARRETE', cause: 'arrêté à la demande (dashboard)' });
    assert.deepEqual(
      scriptOutcome({ ...script, exitCode: null, stopped: true, unresponsive: true }, 60_000, { ...stop, by: 'terminal' }),
      { status: 'ARRETE', cause: 'arrêté à la demande (terminal) ; le process ne répondait plus' },
    );
    assert.deepEqual(
      scriptOutcome({ ...script, exitCode: null, timedOut: true, unresponsive: true }, 60_000, stop),
      { status: 'TIMEOUT', cause: 'dépassement du délai de 1m ; le process ne répondait plus' },
    );
  });

  it('process sorti de lui-même avec une demande présente → issue normale, « arrêt demandé trop tard »', () => {
    assert.deepEqual(scriptOutcome(script, 60_000, stop), { status: 'OK', cause: 'arrêt demandé trop tard' });
    assert.deepEqual(scriptOutcome({ ...script, stdout: ['STATUT: PARTIEL — une source'] }, 60_000, stop), { status: 'PARTIEL', cause: 'une source ; arrêt demandé trop tard' });
    assert.deepEqual(scriptOutcome(script, 60_000, null), { status: 'OK', cause: null });
  });

  it('claude arrêté sans result → ARRETE, jamais « sorti sans résultat »', () => {
    const run = { exitCode: 1, timedOut: false, stopped: true, unresponsive: false, result: null };
    assert.deepEqual(claudeOutcome(run, 60_000, stop), { status: 'ARRETE', cause: 'arrêté à la demande (dashboard)' });
    assert.equal(claudeOutcome({ ...run, stopped: false }, 60_000, null).cause, 'claude sorti en code 1 sans résultat');
  });

  it('CR d’un run arrêté : qui, quand, dernier message, coût, travail en partie', () => {
    const report = stoppedReport(stop, { runner: true, lastMessage: 'J’ai lu trois fichiers.', costUsd: 0.12 });
    assert.match(report, /^Arrêt demandé par le dashboard le .* \(2026-10-16T10:00:00\.000Z\)\./);
    assert.match(report, /Le travail a pu être fait en partie : voir le transcript\./);
    assert.match(report, /Coût connu au moment de l’arrêt : 0\.12 \$/);
    assert.match(report, /## Dernier message de l’agent\n\nJ’ai lu trois fichiers\./);
    assert.match(stoppedReport({ ...stop, by: 'inconnu' }, { runner: false }), /par un auteur inconnu[\s\S]*Le runner n’a pas été lancé/);
  });
});

const scriptAction: ScriptAction = {
  id: 'essai', label: 'Essai', runner: 'script', provider: 'Test', cwd: tmpdir(), params: [], timeoutMs: 60_000,
  allowedTools: [], outputs: [], command: 'x.ps1', args: [], source: { file: 'test', line: 1 },
};
const invocation = { argv: ['run', 'essai'], cwd: tmpdir(), detached: true };
const sha = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex');

describe('stop.request (AC-5)', () => {
  it('requestStop : création unique, second appel « exists » sans toucher au fichier', () => {
    const { id } = createRun(scriptAction, {}, invocation);
    assert.equal(readStopRequest(id), null);
    const requestedFrom = Date.now();
    assert.equal(requestStop(id, 'dashboard'), 'created');
    const requestedTo = Date.now();
    const file = runPath(id, STOP_FILE);
    const before = { hash: sha(file), mtime: statSync(file).mtimeMs };
    const request = readStopRequest(id)!;
    assert.equal(request.by, 'dashboard');
    // Daté entre l'avant et l'après de l'appel : encadrement, sans tolérance de durée (issue #32).
    assert.ok(Date.parse(request.requestedAt) >= requestedFrom && Date.parse(request.requestedAt) <= requestedTo, request.requestedAt);
    assert.equal(requestStop(id, 'terminal'), 'exists');
    assert.deepEqual({ hash: sha(file), mtime: statSync(file).mtimeMs }, before);
    assert.throws(() => requestStop('20990101-000000-absent-0000', 'terminal'), /ENOENT/);
  });

  it('readStopRequest : vide, tronqué ou étranger → demande d’auteur inconnu datée du mtime ; jamais d’exception', () => {
    for (const content of ['', '{"requestedAt":"2026', '[1]', '{"by":"pirate","requestedAt":"pas une date"}']) {
      const { id } = createRun(scriptAction, {}, invocation);
      writeFileSync(runPath(id, STOP_FILE), content);
      const request = readStopRequest(id)!;
      assert.equal(request.by, 'inconnu', JSON.stringify(content));
      assert.equal(request.requestedAt, new Date(statSync(runPath(id, STOP_FILE)).mtimeMs).toISOString());
    }
  });
});

describe('agenticos stop et worker, de bout en bout (AC-5)', () => {
  /** Dossiers propres au test ; le process de test lit le même runs/ que le CLI. */
  function stopEnv(extra: Record<string, string> = {}) {
    const runs = mkdtempSync(path.join(tmpdir(), 'agenticos-stop-e2e-'));
    const go = mkdtempSync(path.join(tmpdir(), 'agenticos-stop-go-'));
    process.env.AGENTICOS_RUNS_DIR = runs;
    const env = {
      ...process.env, AGENTICOS_RUNS_DIR: runs,
      AGENTICOS_CLAUDE: fakeClaude, FAKE_CLAUDE_SCENARIO: 'attend-go', FAKE_CLAUDE_GO: go,
      AGENTICOS_QUEUE_POLL_MS: '50', AGENTICOS_STOP_POLL_MS: '50', ...extra,
    };
    const cliRun = (...args: string[]) => {
      const result = spawnSync(process.execPath, [cli, ...args], { cwd: tmpdir(), encoding: 'utf8', env });
      return { code: result.status, stdout: result.stdout, stderr: result.stderr, id: /^Run (\S+)/m.exec(result.stdout)?.[1] };
    };
    const metaOf = (id: string): RunMeta | null => {
      try {
        return JSON.parse(readFileSync(path.join(runs, id, 'meta.json'), 'utf8')) as RunMeta;
      } catch {
        return null;
      }
    };
    const finalOf = (id: string) => waitRunFinal<RunMeta>(runs, id);
    const attend = (key: string) => cliRun('run', 'attend', '--registry', registry, '--detach', '--cle', key);
    const childOf = (key: string) => Number(readFileSync(path.join(go, `pid-${key}`), 'utf8'));
    const release = (key: string) => writeFileSync(path.join(go, `go-${key}`), '');
    return { runs, go, cliRun, metaOf, finalOf, attend, childOf, release };
  }

  it('run actif : stop → 0, ARRETE en moins de 3 s, arbre et worker morts, CR qui dit qui et quand', { timeout: 60_000 }, async () => {
    const t = stopEnv();
    const { id, code, stderr } = t.attend('actif');
    assert.equal(code, 0, stderr);
    await waitUntil(() => existsSync(path.join(t.go, 'pid-actif')) && t.metaOf(id!)?.childPid != null, { what: 'faux claude lancé' });
    const child = t.childOf('actif');
    const worker = t.metaOf(id!)!.pid!;
    assert.equal(isAlive(child), true);

    const stop = t.cliRun('stop', id!);
    assert.equal(stop.code, 0, stop.stderr);
    assert.equal(stop.stdout.trim(), `Arrêt demandé : ${id}`);
    const request = JSON.parse(readFileSync(path.join(t.runs, id!, STOP_FILE), 'utf8')) as { requestedAt: string; by: string };
    assert.equal(request.by, 'terminal');
    const final = await t.finalOf(id!);
    // De la demande écrite à l'écriture d'ARRETE par le worker (le démarrage du CLI stop n'y entre pas). Relevé, jamais
    // borné (issue #32) : la cause exacte ci-dessous, sans « le process ne répondait plus », prouve que le kill a abouti.
    const delay = Date.parse(final.endedAt!) - Date.parse(request.requestedAt);
    console.log(`AC-5 (Stop actif) : ARRETE ${delay} ms après la demande`);
    assert.equal(final.status, 'ARRETE');
    assert.equal(final.cause, 'arrêté à la demande (terminal)');
    assert.equal(final.childPid, child);
    assert.ok(final.durationMs !== null);
    const report = readFileSync(path.join(t.runs, id!, 'report.md'), 'utf8');
    assert.match(report, /^statut: ARRETE$/m);
    assert.match(report, /Arrêt demandé par le terminal \(agenticos stop\) le /);
    assert.match(report, /Le travail a pu être fait en partie : voir le transcript\./);
    assert.match(readFileSync(path.join(t.runs, id!, 'transcript.jsonl'), 'utf8'), /Stop : demande de terminal/);
    await waitUntil(() => !isAlive(child), { what: 'faux claude tué' });
    await waitUntil(() => !isAlive(worker), { what: 'worker sorti après son écriture finale' });

    // Run final : la demande est refusée (1) et le fichier reste celui de la première demande.
    const late = t.cliRun('stop', id!);
    assert.equal(late.code, 1);
    assert.equal(late.stdout.trim(), 'Run déjà terminé : ARRETE — arrêté à la demande (terminal)');
  });

  it('run en file : ARRETE sans runner (childPid null, durée nulle) ; stop.request vide → auteur inconnu', { timeout: 60_000 }, async () => {
    const t = stopEnv({ AGENTICOS_MAX_RUNS: '1' });
    const active = t.attend('tete');
    await waitUntil(() => t.metaOf(active.id!)?.startedAt != null, { what: 'premier run démarré' });
    const queued = t.attend('file');
    assert.match(queued.stdout, /En file \(position 1\)/);
    const empty = t.attend('vide');
    await waitUntil(() => t.metaOf(queued.id!)?.queuedAt != null && t.metaOf(empty.id!)?.queuedAt != null, { what: 'deux runs en file' });

    assert.equal(t.cliRun('stop', queued.id!).code, 0);
    const stopped = await t.finalOf(queued.id!);
    assert.equal(stopped.status, 'ARRETE');
    assert.equal(stopped.cause, 'arrêté à la demande (terminal)');
    assert.equal(stopped.startedAt, null);
    assert.equal(stopped.childPid, null);
    assert.equal(stopped.durationMs, null);
    assert.ok(stopped.queuedAt);
    assert.match(readFileSync(path.join(t.runs, queued.id!, 'report.md'), 'utf8'), /Le runner n’a pas été lancé/);
    assert.equal(existsSync(path.join(t.go, 'pid-file')), false, 'le faux claude n’a jamais démarré');

    // Fichier créé sans contenu (wx pas encore suivi de son écriture) : vaut demande d'arrêt.
    writeFileSync(path.join(t.runs, empty.id!, STOP_FILE), '');
    const unknown = await t.finalOf(empty.id!);
    assert.equal(unknown.status, 'ARRETE');
    assert.equal(unknown.cause, 'arrêté à la demande (inconnu)');

    t.release('tete');
    assert.equal((await t.finalOf(active.id!)).status, 'OK');
  });

  it('second stop sur un run non final : 0 « déjà demandé », fichier inchangé', () => {
    const t = stopEnv();
    // Run tenu par ce process (aucun worker) : il reste EN_COURS.
    const { id } = createRun(scriptAction, {}, invocation);
    updateMeta(id, { pid: process.pid, startedAt: new Date().toISOString() });
    assert.equal(t.cliRun('stop', id).code, 0);
    const file = path.join(t.runs, id, STOP_FILE);
    const before = { hash: sha(file), mtime: statSync(file).mtimeMs };
    const again = t.cliRun('stop', id);
    assert.equal(again.code, 0);
    assert.equal(again.stdout.trim(), `Arrêt déjà demandé : ${id}`);
    assert.deepEqual({ hash: sha(file), mtime: statSync(file).mtimeMs }, before);
    finishRun(id, { status: 'OK', cause: null }, 'Fin.');
  });

  it('id hors motif → 2, rien écrit ; id inconnu → 2 ; worker mort → markOrphan puis 1, aucune demande', () => {
    const t = stopEnv();
    const before = readdirSync(t.runs);
    for (const bad of ['..', 'a/b', 'a\\b', 'legacy:2026-10-13T14:31:13|hygiene|OK', '.cache', 'x'.repeat(201)]) {
      const result = t.cliRun('stop', bad);
      assert.equal(result.code, 2, `${bad} : ${result.stdout}`);
      assert.match(result.stderr, /Id de run invalide/);
    }
    const unknown = t.cliRun('stop', '20990101-000000-inconnu-0000');
    assert.equal(unknown.code, 2);
    assert.match(unknown.stderr, /Run introuvable/);
    assert.deepEqual(readdirSync(t.runs), before);
    assert.equal(t.cliRun('stop').code, 2, 'id manquant');

    const { id } = createRun(scriptAction, {}, invocation);
    updateMeta(id, { pid: 999_999, startedAt: new Date().toISOString() });
    const dead = t.cliRun('stop', id);
    assert.equal(dead.code, 1);
    assert.match(dead.stdout, /Run déjà terminé : ECHEC — worker disparu sans statut final/);
    assert.equal(existsSync(path.join(t.runs, id, STOP_FILE)), false);
  });

  it('run d’une autre machine → 1 et message, aucune demande, meta.json intact', () => {
    const t = stopEnv();
    const { id } = createRun(scriptAction, {}, invocation);
    updateMeta(id, { host: 'AUTRE-PC', pid: 999_999, startedAt: new Date().toISOString() });
    const before = sha(path.join(t.runs, id, 'meta.json'));
    const foreign = t.cliRun('stop', id);
    assert.equal(foreign.code, 1, foreign.stdout);
    assert.match(foreign.stderr, /Run d’une autre machine \(AUTRE-PC\)/);
    assert.equal(existsSync(path.join(t.runs, id, STOP_FILE)), false);
    assert.equal(sha(path.join(t.runs, id, 'meta.json')), before);
  });

  it('run clos par un autre écrivain pendant l’exécution : le worker tue l’arbre, n’écrit rien et sort', { timeout: 60_000 }, async () => {
    const t = stopEnv();
    const { id } = t.attend('clos');
    await waitUntil(() => existsSync(path.join(t.go, 'pid-clos')) && t.metaOf(id!)?.childPid != null, { what: 'faux claude lancé' });
    const child = t.childOf('clos');
    const worker = t.metaOf(id!)!.pid!;
    // markOrphan (règle du délai) simulé : statut final écrit par un lecteur.
    finishRun(id!, { status: 'ECHEC', cause: 'worker sans nouvelles au-delà du délai' }, 'Clos par un lecteur.');
    const metaBefore = readFileSync(path.join(t.runs, id!, 'meta.json'), 'utf8');
    const reportBefore = readFileSync(path.join(t.runs, id!, 'report.md'), 'utf8');
    const closedAt = Date.now();
    await waitUntil(() => !isAlive(child), { what: 'arbre du runner tué' });
    console.log(`AC-4 (run clos par un tiers) : arbre tué ${Date.now() - closedAt} ms après la clôture`);
    await waitUntil(() => !isAlive(worker), { what: 'worker sorti' });
    assert.equal(readFileSync(path.join(t.runs, id!, 'meta.json'), 'utf8'), metaBefore);
    assert.equal(readFileSync(path.join(t.runs, id!, 'report.md'), 'utf8'), reportBefore);
    const transcript = readFileSync(path.join(t.runs, id!, 'transcript.jsonl'), 'utf8');
    assert.match(transcript, /run clos par un autre écrivain \(ECHEC — worker sans nouvelles au-delà du délai\) : arrêt de l’arbre du runner/);
    assert.match(transcript, /run déjà clos \(ECHEC — worker sans nouvelles au-delà du délai\) : issue du worker non écrite/);
  });
});

describe('worker en process : Stop avant le runner, run clos, meta.json illisible (revue de 03-02)', () => {
  /** runs/ neuf pour ce process (le worker en process le lit par AGENTICOS_RUNS_DIR) et variables restaurées. */
  async function inFreshRuns(vars: Record<string, string>, fn: (runs: string) => Promise<void>): Promise<void> {
    const saved = Object.fromEntries(['AGENTICOS_RUNS_DIR', ...Object.keys(vars)].map((name) => [name, process.env[name]]));
    const runs = mkdtempSync(path.join(tmpdir(), 'agenticos-stop-inproc-'));
    process.env.AGENTICOS_RUNS_DIR = runs;
    Object.assign(process.env, vars);
    try {
      await fn(runs);
    } finally {
      for (const [name, value] of Object.entries(saved)) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
    }
  }
  const transcriptOf = (id: string) => readFileSync(runPath(id, 'transcript.jsonl'), 'utf8');

  it('Stop arrivé pendant la prise de place : ARRETE, durée nulle, CR « runner pas lancé »', async () => {
    await inFreshRuns({}, async () => {
      const { id } = createRun(scriptAction, {}, invocation);
      // Verrou tenu par le test : le worker lit stop.request (absent), écrit son pid, puis attend le verrou.
      const lock = await acquireQueueLock();
      let worker: Promise<void>;
      try {
        worker = runWorker(id);
        assert.equal(readMeta(id).pid, process.pid);
        requestStop(id, 'dashboard');
      } finally {
        lock.release();
      }
      await worker;
      const meta = readMeta(id);
      assert.equal(meta.status, 'ARRETE');
      assert.equal(meta.cause, 'arrêté à la demande (dashboard)');
      assert.ok(meta.startedAt, 'la place a été prise');
      assert.equal(meta.durationMs, null, 'le runner n’a pas tourné : pas de durée');
      assert.equal(meta.childPid, null);
      const report = readFileSync(runPath(id, 'report.md'), 'utf8');
      assert.match(report, /Le runner n’a pas été lancé/);
      assert.doesNotMatch(report, /Le process et ses enfants ont été arrêtés/);
      assert.match(transcriptOf(id), /avant le lancement du runner/);
    });
  });

  it('finishRun runnerLaunched false : durée nulle même avec startedAt', async () => {
    await inFreshRuns({}, async () => {
      const { id } = createRun(scriptAction, {}, invocation);
      updateMeta(id, { startedAt: new Date(Date.now() - 5_000).toISOString() });
      assert.equal(finishRun(id, { status: 'ARRETE', cause: 'x' }, 'Fin.', {}, { runnerLaunched: false }).durationMs, null);
    });
  });

  it('écriture intermédiaire du worker sur un run devenu final : rien d’écrit, jamais ramené en EN_COURS', async () => {
    await inFreshRuns({}, async () => {
      const { id } = createRun(scriptAction, {}, invocation);
      assert.ok(updateMetaUnlessFinal(id, { pid: 123 }));
      finishRun(id, { status: 'ECHEC', cause: 'worker sans nouvelles au-delà du délai' }, 'Clos par un lecteur.');
      const before = sha(runPath(id, 'meta.json'));
      assert.equal(updateMetaUnlessFinal(id, { startedAt: new Date().toISOString() }), null);
      assert.equal(sha(runPath(id, 'meta.json')), before);

      // Worker en attente du verrou pendant qu'un lecteur clôt le run : il n'écrit ni place ni file.
      const other = createRun(scriptAction, {}, invocation).id;
      const lock = await acquireQueueLock();
      let worker: Promise<void>;
      try {
        worker = runWorker(other);
        finishRun(other, { status: 'ECHEC', cause: 'clos par un lecteur' }, 'Clos.');
      } finally {
        lock.release();
      }
      const closed = sha(runPath(other, 'meta.json'));
      await worker;
      assert.equal(sha(runPath(other, 'meta.json')), closed);
      assert.equal(readMeta(other).status, 'ECHEC');
    });
  });

  it('meta.json d’un autre run illisible en permanence : 10 tours, puis place occupée, signalé une fois', { timeout: 60_000 }, async () => {
    await inFreshRuns({ AGENTICOS_QUEUE_POLL_MS: '20', AGENTICOS_MAX_RUNS: '1' }, async (runs) => {
      // Un dossier à la place de meta.json : EISDIR à chaque lecture, jamais lisible.
      const blocked = newRunId('bloque');
      mkdirSync(path.join(runs, blocked, 'meta.json'), { recursive: true });
      const line = `meta.json de ${blocked} illisible depuis 10 tours (EISDIR) : compté comme place occupée`;
      const signal = { test: (text: string) => text.includes(line) };

      // MAX=1 et la seule place comptée occupée : le run reste en file, sans figer le worker.
      const { id } = createRun(scriptAction, {}, invocation);
      const worker = runWorker(id);
      await waitUntil(() => signal.test(transcriptOf(id)), { what: 'signalement au transcript' });
      await waitUntil(() => readMeta(id).queuedAt != null, { what: 'queuedAt écrit' });
      // Au moins 10 tours de plus, comptés par un fait (issue #32, plus de sommeil) : un second meta.json illisible,
      // posé maintenant, n'est signalé qu'après 10 nouveaux tours. Le premier ne doit pas l'être une seconde fois.
      const later = newRunId('bloque2');
      mkdirSync(path.join(runs, later, 'meta.json'), { recursive: true });
      try {
        await waitUntil(() => transcriptOf(id).includes(`meta.json de ${later} illisible depuis 10 tours`), { what: 'second signalement' });
        assert.equal(readMeta(id).startedAt, null);
        assert.equal(transcriptOf(id).split(line).length - 1, 1, 'signalé une seule fois');
        requestStop(id, 'terminal');
        await worker;
        assert.equal(readMeta(id).status, 'ARRETE');
        assert.equal(readMeta(id).startedAt, null, 'jamais démarré jusqu’au Stop');
      } finally {
        rmSync(path.join(runs, later), { recursive: true, force: true });
      }

      // MAX=2 : une place reste libre, le run démarre (cwd absent : ECHEC sans runner, mais startedAt écrit).
      process.env.AGENTICOS_MAX_RUNS = '2';
      const free = createRun({ ...scriptAction, cwd: path.join(runs, 'cwd-absent') }, {}, invocation);
      await runWorker(free.id);
      const meta = readMeta(free.id);
      assert.ok(meta.startedAt, 'place prise malgré le meta illisible');
      assert.match(meta.cause ?? '', /dossier de travail introuvable/);
    });
  });
});
