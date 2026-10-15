import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { before, describe, it } from 'node:test';
import type { RunMeta } from '../src/runs/store.ts';
import { isAlive } from '../src/runs/store.ts';

const root = path.join(import.meta.dirname, '..');
const cli = path.join(root, 'src', 'cli.ts');
const scripts = path.join(import.meta.dirname, 'fixtures', 'scripts');
const registry = path.join(scripts, 'actions.yaml');
let runsDir: string;

function env() {
  return { ...process.env, AGENTICOS_RUNS_DIR: runsDir };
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
    assert.match(file(id!, 'report.md'), /a dépassé 2s/);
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

    const launch = () => new Promise<string>((resolve) => {
      const child = spawn(process.execPath, [cli, 'run', 'ok', '--detach', '--registry', registry], { env: env() });
      let out = '';
      child.stdout.on('data', (chunk) => (out += chunk));
      child.on('close', () => resolve(/^Run (\S+)/m.exec(out)![1]));
    });
    const [a, b] = await Promise.all([launch(), launch()]);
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
