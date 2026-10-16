import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { before, describe, it } from 'node:test';
import { loadRegistry } from '../src/registry/load.ts';
import { launchRun } from '../src/runs/launch.ts';
import { acquireQueueLock } from '../src/runs/lock.ts';
import type { RunMeta } from '../src/runs/store.ts';
import { isAlive } from '../src/runs/store.ts';
import { waitFor } from './fixtures/runs/setup.ts';

const root = path.join(import.meta.dirname, '..');
const cli = path.join(root, 'src', 'cli.ts');
const scripts = path.join(import.meta.dirname, 'fixtures', 'scripts');
const registry = path.join(scripts, 'actions.yaml');
let runsDir: string;
let lockDir: string;

function env() {
  return { ...process.env, AGENTICOS_RUNS_DIR: runsDir, AGENTICOS_LOCK_DIR: lockDir };
}

/** Lance le CLI depuis un dossier sans rapport avec le projet, comme une tâche planifiée. */
function run(...args: string[]) {
  const result = spawnSync(process.execPath, [cli, ...args], { cwd: tmpdir(), encoding: 'utf8', env: env() });
  const id = /^Run (\S+)/m.exec(result.stdout)?.[1];
  return { code: result.status, stdout: result.stdout, stderr: result.stderr, id };
}

const meta = (id: string): RunMeta => JSON.parse(readFileSync(path.join(runsDir, id, 'meta.json'), 'utf8'));
const file = (id: string, name: string) => readFileSync(path.join(runsDir, id, name), 'utf8');

async function waitFinal(id: string, timeoutMs = 20_000): Promise<RunMeta> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const result = spawnSync(process.execPath, [cli, 'show', id], { encoding: 'utf8', env: env() });
    const current = JSON.parse(result.stdout.slice(0, result.stdout.indexOf('\n}') + 2)) as RunMeta;
    if (current.status !== 'EN_COURS') return current;
    await sleep(300);
  }
  throw new Error(`run ${id} toujours EN_COURS`);
}

before(() => {
  runsDir = mkdtempSync(path.join(tmpdir(), 'agenticos-run-cli-'));
  lockDir = mkdtempSync(path.join(tmpdir(), 'agenticos-run-cli-lock-'));
});

describe('agenticos run (runner script)', () => {
  it('AC-1 : run réussi, CR complet, code 0', () => {
    const { code, id } = run('run', 'ok', '--registry', registry);
    assert.equal(code, 0);
    assert.ok(id);
    const m = meta(id);
    assert.equal(m.status, 'OK');
    assert.equal(m.exitCode, 0);
    assert.equal(m.actionId, 'ok');
    assert.ok(m.startedAt && m.endedAt && m.durationMs !== null && m.pid);
    assert.equal(m.schemaVersion, 1);

    const events = file(id, 'transcript.jsonl').trim().split('\n').map((line) => JSON.parse(line));
    assert.deepEqual(events.map((event) => [event.stream, event.line]), [
      ['stdout', 'Première ligne'],
      ['stdout', 'Deuxième ligne — accentuée'],
    ]);
    assert.ok(events.every((event) => !Number.isNaN(Date.parse(event.t))));

    const report = file(id, 'report.md');
    for (const key of ['action', 'params', 'statut', 'cause', 'debut', 'duree', 'cout', 'session_id', 'run_parent']) {
      assert.match(report, new RegExp(`^${key}:`, 'm'));
    }
    assert.match(report, /---\n\nPremière ligne\nDeuxième ligne — accentuée\n$/);
  });

  it('AC-2 : ligne STATUT, code non nul sans STATUT', () => {
    const partiel = run('run', 'partiel', '--registry', registry);
    assert.equal(partiel.code, 3);
    assert.equal(meta(partiel.id!).status, 'PARTIEL');
    assert.equal(meta(partiel.id!).cause, 'une source manque');

    const code4 = run('run', 'code4', '--registry', registry);
    assert.equal(code4.code, 1);
    assert.equal(meta(code4.id!).status, 'ECHEC');
    assert.equal(meta(code4.id!).cause, 'code de sortie 4');
    assert.match(file(code4.id!, 'report.md'), /## Erreurs[\s\S]*erreur détaillée/);
  });

  it('AC-3 : timeout, arbre de process tué', () => {
    const { code, id } = run('run', 'long', '--registry', registry);
    assert.equal(code, 1);
    assert.equal(meta(id!).status, 'TIMEOUT');
    // 10 s : sous la charge de la suite, PowerShell 5.1 peut mettre plus de 4 s à démarrer et à écrire ses pids.
    assert.match(file(id!, 'report.md'), /a dépassé 10s/);
    const pids = [...file(id!, 'transcript.jsonl').matchAll(/"(?:ENFANT|SCRIPT):(\d+)"/g)].map((match) => Number(match[1]));
    assert.equal(pids.length, 2);
    for (const pid of pids) assert.equal(isAlive(pid), false, `pid ${pid} a survécu`);
  });

  it('AC-4 : --detach rend la main tout de suite, le run continue', async () => {
    const start = Date.now();
    const { code, id } = run('run', 'cinq', '--detach', '--registry', registry);
    // Le démarrage de node compte dans ce délai ; le run, lui, dure 5 s.
    assert.ok(Date.now() - start < 2_500, `retour en ${Date.now() - start} ms`);
    assert.equal(code, 0);
    assert.equal(meta(id!).status, 'EN_COURS');
    assert.equal((await waitFinal(id!)).status, 'OK');
  });

  it('AC-4 : tuer le CLI qui attend ne tue pas le worker', async () => {
    const parent = spawn(process.execPath, [cli, 'run', 'cinq', '--registry', registry], { env: env(), stdio: ['ignore', 'pipe', 'ignore'] });
    let output = '';
    parent.stdout.on('data', (chunk) => (output += chunk));
    const deadline = Date.now() + 10_000;
    let id: string | undefined;
    while (!id && Date.now() < deadline) {
      await sleep(100);
      id = /^Run (\S+)/m.exec(output)?.[1];
    }
    assert.ok(id);
    while (meta(id).pid === null) await sleep(100);
    parent.kill();
    assert.equal((await waitFinal(id)).status, 'OK');
  });

  it('AC-5 : paramètres résolus et substitués, refus avant création', () => {
    const before = readdirSync(runsDir).length;
    assert.equal(run('run', 'echo', '--registry', registry).code, 2);
    assert.equal(run('run', 'echo', '--registry', registry, '--dossier', 'x', '--couleur', 'y').code, 2);
    assert.equal(run('run', 'inconnue', '--registry', registry).code, 2);
    assert.equal(run('run', '--registry', registry).code, 2);
    assert.equal(readdirSync(runsDir).length, before, 'aucun run créé sur erreur d’usage');

    const { code, id } = run('run', 'echo', '--registry', registry, '--dossier', 'specs');
    assert.equal(code, 0);
    assert.deepEqual(meta(id!).params, { dossier: path.join(tmpdir(), 'specs'), mode: 'complet' });
    assert.match(file(id!, 'report.md'), new RegExp(`\\[${path.join(tmpdir(), 'specs').replace(/\\/g, '\\\\')}\\]\n\\[complet\\]\n\\[\\]\nn=3`));
  });

  it('AC-6 : dossier absent, extension inconnue, action en lecture seule', () => {
    for (const action of ['cwd-absent', 'extension', 'brief']) {
      const { code, id } = run('run', action, '--registry', registry);
      assert.equal(code, 1, action);
      assert.equal(meta(id!).status, 'ECHEC', action);
      assert.ok(existsSync(path.join(runsDir, id!, 'report.md')), action);
    }
  });

  it('AC-9 : paramètre piégé reçu à l’identique', () => {
    const piege = "it’s ‘a’ ; $(calc) `n \"q\" 'x'";
    const { code, id } = run('run', 'echo', '--registry', registry, '--dossier', '.', '--valeur', piege);
    assert.equal(code, 0);
    assert.ok(file(id!, 'report.md').includes(`[${piege}]\nn=3`), file(id!, 'report.md'));
  });

  it('AC-10 : run sans pid trop ancien, runs parallèles distincts', async () => {
    const id = '20200101-000000-orphelin-0000';
    mkdirSync(path.join(runsDir, id));
    const stale = { ...meta(run('run', 'ok', '--registry', registry).id!), id, status: 'EN_COURS', pid: null, createdAt: new Date(Date.now() - 120_000).toISOString(), startedAt: null };
    writeFileSync(path.join(runsDir, id, 'meta.json'), JSON.stringify(stale));
    const shown = await waitFinal(id);
    assert.equal(shown.status, 'ECHEC');
    assert.equal(shown.cause, 'worker jamais démarré');

    // Paramètres différents : deux lancements identiques simultanés seraient un doublon (ADR-0011).
    const launch = (valeur: string) => new Promise<string>((resolve) => {
      const args = [cli, 'run', 'echo', '--dossier', '.', '--valeur', valeur, '--detach', '--registry', registry];
      const child = spawn(process.execPath, args, { env: env() });
      let out = '';
      child.stdout.on('data', (chunk) => (out += chunk));
      child.on('close', () => resolve(/^Run (\S+)/m.exec(out)![1]));
    });
    const [a, b] = await Promise.all([launch('a'), launch('b')]);
    assert.notEqual(a, b);
    assert.equal((await waitFinal(a)).status, 'OK');
    assert.equal((await waitFinal(b)).status, 'OK');
  });

  it('AC-11 : le worker exécute l’instantané, pas le registre modifié', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'agenticos-snapshot-'));
    const changing = path.join(dir, 'actions.yaml');
    const declare = (script: string) => writeFileSync(changing, `actions:\n  - { id: change, label: Change, runner: script, command: '${path.join(scripts, script)}' }\n`);
    declare('cinq-secondes.ps1');
    const { id } = run('run', 'change', '--detach', '--registry', changing);
    declare('code4.ps1');
    const final = await waitFinal(id!);
    assert.equal(final.status, 'OK');
    assert.ok(final.action.runner === 'script' && final.action.command.endsWith('cinq-secondes.ps1'));
    assert.deepEqual(final.invocation.argv.slice(0, 3), ['run', 'change', '--detach']);
    assert.equal(final.invocation.detached, true);
    assert.equal(final.invocation.cwd, tmpdir());
  });
});

describe('agenticos run : file, limite et doublon (ADR-0011)', () => {
  const fakeClaude = path.join(import.meta.dirname, 'fixtures', 'fake-claude.mjs');

  /** runs/, verrou et dossier des fichiers go propres au test ; faux claude « attend-go ». */
  function queueEnv(extra: Record<string, string> = {}) {
    const runs = mkdtempSync(path.join(tmpdir(), 'agenticos-queue-runs-'));
    const go = mkdtempSync(path.join(tmpdir(), 'agenticos-queue-go-'));
    const environment = {
      ...process.env,
      AGENTICOS_RUNS_DIR: runs,
      AGENTICOS_LOCK_DIR: mkdtempSync(path.join(tmpdir(), 'agenticos-queue-lock-')),
      AGENTICOS_CLAUDE: fakeClaude, FAKE_CLAUDE_SCENARIO: 'attend-go', FAKE_CLAUDE_GO: go,
      AGENTICOS_QUEUE_POLL_MS: '50', AGENTICOS_STOP_POLL_MS: '50',
      ...extra,
    };
    return { runs, go, env: environment };
  }
  type QueueEnv = ReturnType<typeof queueEnv>;

  const runIn = (q: QueueEnv, ...args: string[]) => {
    const result = spawnSync(process.execPath, [cli, ...args], { cwd: tmpdir(), encoding: 'utf8', env: q.env });
    return { code: result.status, stdout: result.stdout, stderr: result.stderr, id: /^Run (\S+)/m.exec(result.stdout)?.[1] };
  };
  const launchAsync = (q: QueueEnv, ...args: string[]) => new Promise<{ code: number | null; stdout: string; stderr: string; id?: string }>((resolve) => {
    const child = spawn(process.execPath, [cli, ...args], { cwd: tmpdir(), env: q.env });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => (stdout += chunk));
    child.stderr.on('data', (chunk) => (stderr += chunk));
    child.on('close', (code) => resolve({ code, stdout, stderr, id: /^Run (\S+)/m.exec(stdout)?.[1] }));
  });
  /** meta.json lu directement ; null s'il est absent ou tenu un instant (renommage atomique sous Windows). */
  const metaIn = (q: QueueEnv, id: string): RunMeta | null => {
    try {
      return JSON.parse(readFileSync(path.join(q.runs, id, 'meta.json'), 'utf8')) as RunMeta;
    } catch {
      return null;
    }
  };
  const go = (q: QueueEnv, key: string) => writeFileSync(path.join(q.go, `go-${key}`), '');
  const finalIn = async (q: QueueEnv, id: string, timeoutMs = 20_000): Promise<RunMeta> => {
    await waitFor(() => { const m = metaIn(q, id); return m !== null && m.status !== 'EN_COURS'; }, timeoutMs, `fin de ${id}`);
    return metaIn(q, id)!;
  };
  const attend = (key: string, ...extra: string[]) => ['run', 'attend', '--registry', registry, '--detach', '--cle', key, ...extra];

  it('AC-1 : 3 actifs, le 4e en file (position 1), démarre dès qu’une place se libère', { timeout: 60_000 }, async () => {
    const started = Date.now();
    const q = queueEnv({ AGENTICOS_MAX_RUNS: '3' });
    const ids: string[] = [];
    for (const key of ['a', 'b', 'c']) {
      const result = runIn(q, ...attend(key));
      assert.equal(result.code, 0, result.stderr);
      assert.doesNotMatch(result.stdout, /En file/);
      ids.push(result.id!);
    }
    await waitFor(() => ids.every((id) => metaIn(q, id)?.startedAt), 20_000, '3 runs démarrés');

    const fourth = runIn(q, ...attend('d'));
    assert.equal(fourth.code, 0, fourth.stderr);
    assert.match(fourth.stdout, /^Run \S+\r?\nEn file \(position 1\)\r?\n/);
    const id4 = fourth.id!;
    await waitFor(() => metaIn(q, id4)?.queuedAt != null, 15_000, 'queuedAt du 4e');
    const queued = metaIn(q, id4)!;
    assert.equal(queued.status, 'EN_COURS');
    assert.equal(queued.startedAt, null);
    assert.ok(queued.pid);
    for (const id of ids) assert.equal(metaIn(q, id)!.queuedAt, null, 'une place libre : jamais de queuedAt');

    go(q, 'a');
    const first = await finalIn(q, ids[0]);
    assert.equal(first.status, 'OK');
    await waitFor(() => metaIn(q, id4)?.startedAt != null, 15_000, 'démarrage du 4e');
    const delay = Date.parse(metaIn(q, id4)!.startedAt!) - Date.parse(first.endedAt!);
    console.log(`AC-1 (file) : 4e démarré ${delay} ms après la fin du 1er`);
    // Sondage de la file à 50 ms : quelques centaines de ms au calme. La borne de 6 s absorbe l'ordonnancement sous
    // --test-concurrency=4 et garde son sens : b, c et d ne sont libérés qu'après ce contrôle, seule la place de a a
    // pu servir, et le défaut de sondage (1 s) comme l'attente maximale en file sont hors de cause.
    assert.ok(delay >= 0 && delay < 6_000, `4e démarré ${delay} ms après la fin du 1er`);

    for (const key of ['b', 'c', 'd']) go(q, key);
    const finals = await Promise.all([...ids.slice(1), id4].map((id) => finalIn(q, id)));
    for (const final of finals) assert.equal(final.status, 'OK');
    const last = finals[2];
    assert.equal(last.durationMs, Date.parse(last.endedAt!) - Date.parse(last.startedAt!));
    assert.ok(last.durationMs! < Date.parse(last.endedAt!) - Date.parse(last.createdAt), 'durée depuis startedAt, pas createdAt');
    console.log(`AC-1 (file) : ${Date.now() - started} ms`);
  });

  it('AC-2 : MAX=1, 5 CLI simultanés, jamais deux actifs ensemble', { timeout: 60_000 }, async () => {
    const started = Date.now();
    const q = queueEnv({ AGENTICOS_MAX_RUNS: '1' });
    const keys = ['p1', 'p2', 'p3', 'p4', 'p5'];
    const launched = await Promise.all(keys.map((key) => launchAsync(q, ...attend(key))));
    const keyOf = new Map<string, string>();
    launched.forEach((result, index) => {
      assert.equal(result.code, 0, result.stderr);
      keyOf.set(result.id!, keys[index]);
    });
    const ids = [...keyOf.keys()];
    const released = new Set<string>();
    let observations = 0;
    const deadline = Date.now() + 50_000;
    for (;;) {
      const metas = ids.map((id) => metaIn(q, id));
      const active = metas.filter((m) => m && m.startedAt && m.status === 'EN_COURS') as RunMeta[];
      observations++;
      assert.ok(active.length <= 1, `deux actifs ensemble : ${active.map((m) => m.id).join(', ')}`);
      // Le go d'un run n'est créé qu'après l'avoir observé seul actif.
      if (active.length === 1 && !released.has(active[0].id)) {
        released.add(active[0].id);
        go(q, keyOf.get(active[0].id)!);
      }
      if (metas.every((m) => m && m.status !== 'EN_COURS')) break;
      assert.ok(Date.now() < deadline, 'les 5 runs ne finissent pas');
      await sleep(50);
    }
    const finals = queueOrderByStart(ids.map((id) => metaIn(q, id)!));
    for (const final of finals) assert.equal(final.status, 'OK', final.cause ?? '');
    for (let index = 1; index < finals.length; index++) {
      assert.ok(
        Date.parse(finals[index].startedAt!) >= Date.parse(finals[index - 1].endedAt!),
        `${finals[index].id} démarré avant la fin de ${finals[index - 1].id}`,
      );
    }
    assert.equal(released.size, 5);
    console.log(`AC-2 (contention) : ${Date.now() - started} ms, ${observations} relevés`);
  });

  it('AC-3 : doublon refusé (code 4, aucun run créé) sur les paramètres résolus', { timeout: 60_000 }, async () => {
    const started = Date.now();
    const q = queueEnv();
    const original = runIn(q, ...attend('d1', '--dossier', 'specs'));
    assert.equal(original.code, 0, original.stderr);
    const count = () => readdirSync(q.runs).length;
    const before = count();
    const specs = path.join(tmpdir(), 'specs');
    const variants = [
      ['--dossier', specs],
      ['--dossier', 'specs', '--mode', 'complet'],
      ['--dossier', 'specs', '--note', ''],
      ...(process.platform === 'win32' ? [['--dossier', specs.toUpperCase()]] : []),
    ];
    for (const variant of variants) {
      const result = runIn(q, ...attend('d1', ...variant));
      assert.equal(result.code, 4, `${variant.join(' ')} : ${result.stdout} ${result.stderr}`);
      assert.equal(result.stdout.trim(), `Doublon ${original.id}`);
      assert.match(result.stderr, /Doublon : attend tourne déjà avec les mêmes paramètres/);
    }
    assert.equal(count(), before, 'aucun dossier créé pour un doublon');

    // Un text reste sensible à la casse ; des paramètres différents donnent un nouveau run.
    const upper = runIn(q, ...attend('d1', '--dossier', 'specs', '--note', 'Abc'));
    const lower = runIn(q, ...attend('d1', '--dossier', 'specs', '--note', 'abc'));
    assert.equal(upper.code, 0);
    assert.equal(lower.code, 0);
    const again = runIn(q, ...attend('d1', '--dossier', 'specs', '--note', 'Abc'));
    assert.equal(again.code, 4);
    assert.equal(again.stdout.trim(), `Doublon ${upper.id}`);

    go(q, 'd1');
    for (const id of [original.id!, upper.id!, lower.id!]) assert.equal((await finalIn(q, id)).status, 'OK');
    // Final : ne fait plus doublon.
    const after = runIn(q, ...attend('d1', '--dossier', 'specs'));
    assert.equal(after.code, 0);
    assert.equal((await finalIn(q, after.id!)).status, 'OK');
    console.log(`AC-3 (doublon) : ${Date.now() - started} ms`);
  });

  it('AC-3 : deux CLI identiques simultanés → un seul run, l’autre sort en 4', { timeout: 60_000 }, async () => {
    const q = queueEnv();
    const [a, b] = await Promise.all([launchAsync(q, ...attend('s1')), launchAsync(q, ...attend('s1'))]);
    assert.deepEqual([a.code, b.code].sort(), [0, 4], `${a.stderr} ${b.stderr}`);
    const created = a.code === 0 ? a : b;
    const refused = a.code === 0 ? b : a;
    assert.equal(readdirSync(q.runs).length, 1);
    assert.equal(refused.stdout.trim(), `Doublon ${created.id}`);
    go(q, 's1');
    assert.equal((await finalIn(q, created.id!)).status, 'OK');
  });

  it('AC-3 : ni un run d’une autre machine ni un run au worker mort ne font doublon', { timeout: 60_000 }, async () => {
    const q = queueEnv();
    go(q, 'h1');
    const first = runIn(q, ...attend('h1'));
    const second = runIn(q, ...attend('h1', '--note', 'x'));
    await finalIn(q, first.id!);
    await finalIn(q, second.id!);
    // Le premier redevient EN_COURS sur une autre machine (pid étranger), le second EN_COURS local au worker mort.
    const rewrite = (id: string, patch: Record<string, unknown>) => {
      const file = path.join(q.runs, id, 'meta.json');
      writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), status: 'EN_COURS', endedAt: null, ...patch }));
    };
    rewrite(first.id!, { host: 'AUTRE-PC', pid: 999_999 });
    const { host: _host, ...legacy } = metaIn(q, second.id!)!;
    writeFileSync(path.join(q.runs, second.id!, 'meta.json'), JSON.stringify({ ...legacy, status: 'EN_COURS', endedAt: null, pid: 999_999 }));

    const foreign = runIn(q, ...attend('h1'));
    assert.equal(foreign.code, 0, foreign.stdout);
    assert.equal(metaIn(q, first.id!)!.status, 'EN_COURS', 'un run d’une autre machine n’est pas jugé');
    const dead = runIn(q, ...attend('h1', '--note', 'x'));
    assert.equal(dead.code, 0, dead.stdout);
    assert.equal(metaIn(q, second.id!)!.cause, 'worker disparu sans statut final');
    await finalIn(q, foreign.id!);
    await finalIn(q, dead.id!);
  });

  it('AC-4 : verrou non obtenu → code 1, aucun id, aucun run créé', { timeout: 60_000 }, async (t) => {
    const runs = mkdtempSync(path.join(tmpdir(), 'agenticos-lock-cli-runs-'));
    const lock = mkdtempSync(path.join(tmpdir(), 'agenticos-lock-cli-'));
    const saved = { runs: process.env.AGENTICOS_RUNS_DIR, lock: process.env.AGENTICOS_LOCK_DIR };
    process.env.AGENTICOS_RUNS_DIR = runs;
    process.env.AGENTICOS_LOCK_DIR = lock;
    // Le pipe du verrou est tenu par ce process : le lanceur (même process) n'obtient pas le sien.
    const held = await acquireQueueLock();
    t.after(() => held.release());
    const out: string[] = [];
    const err: string[] = [];
    t.mock.method(console, 'log', (line: string) => out.push(line));
    t.mock.method(console, 'error', (line: string) => err.push(line));
    try {
      const action = loadRegistry(registry).actions.find((candidate) => candidate.id === 'ok')!;
      const code = await launchRun(action, {}, { argv: ['run', 'ok'], cwd: tmpdir(), detached: true }, { lockWaitMs: 300 });
      assert.equal(code, 1);
      assert.deepEqual(out, []);
      assert.match(err.join('\n'), /file d'attente occupée : verrou non obtenu/);
      assert.deepEqual(readdirSync(runs), []);
    } finally {
      for (const [name, value] of [['AGENTICOS_RUNS_DIR', saved.runs], ['AGENTICOS_LOCK_DIR', saved.lock]] as const) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
    }
  });
});

/** Runs triés par début du runner. */
function queueOrderByStart(metas: RunMeta[]): RunMeta[] {
  return [...metas].sort((a, b) => Date.parse(a.startedAt!) - Date.parse(b.startedAt!));
}
