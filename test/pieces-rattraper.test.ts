import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, beforeEach, describe, it } from 'node:test';
import type { Registry, ScriptAction } from '../src/registry/schema.ts';
import { rattraperPieces } from '../src/runs/rattraper.ts';
import { createRun, readMeta, runPath, updateMeta } from '../src/runs/store.ts';
import type { RunMeta } from '../src/runs/store.ts';

const cli = path.join(import.meta.dirname, '..', 'src', 'cli.ts');
const T0 = Date.parse('2026-12-14T09:00:00.000Z');
const iso = (ms: number): string => new Date(ms).toISOString();

let base: string;
let cwdDir: string;
let rootDir: string;
let saved: { runs: string | undefined; lock: string | undefined };
let action: ScriptAction;
let registryFile: string;

const registryOf = (...actions: ScriptAction[]): Registry => ({ actions, errors: [], warnings: [] });
const invocation = { argv: ['run', 'essai'], cwd: tmpdir(), detached: false };

/** Écrit un fichier daté de `at` (millisecondes depuis l'époque). */
function touch(dir: string, name: string, at: number): string {
  const file = path.join(dir, name);
  writeFileSync(file, 'x', 'utf8');
  utimesSync(file, new Date(at), new Date(at));
  return file;
}

/** Run terminé, fenêtre T0 → T0 + 60 s, sans pièce enregistrée. */
function finishedRun(patch: Partial<RunMeta> = {}): string {
  const meta = createRun(action, {}, invocation);
  updateMeta(meta.id, { status: 'OK', startedAt: iso(T0), endedAt: iso(T0 + 60_000), outputs: null, ...patch });
  return meta.id;
}

before(() => {
  saved = { runs: process.env.IZY_OS_RUNS_DIR, lock: process.env.IZY_OS_LOCK_DIR };
  base = mkdtempSync(path.join(tmpdir(), 'izy-os-rattraper-'));
  process.env.IZY_OS_RUNS_DIR = path.join(base, 'runs');
  process.env.IZY_OS_LOCK_DIR = path.join(base, 'lock');
  mkdirSync(process.env.IZY_OS_RUNS_DIR);
  mkdirSync(process.env.IZY_OS_LOCK_DIR);
  cwdDir = path.join(base, 'cwd');
  rootDir = path.join(base, 'racine');
  mkdirSync(cwdDir);
  mkdirSync(rootDir);
  action = {
    id: 'essai', label: 'Essai', runner: 'script', provider: 'Test', cwd: cwdDir, params: [], timeoutMs: 60_000, allowedTools: [],
    outputs: ['*.txt'], outputRoots: [{ root: rootDir, glob: '*.pptx' }], command: 'x.ps1', args: [], source: { file: 'test', line: 1 },
  };
  registryFile = path.join(base, 'actions.yaml');
  writeFileSync(registryFile, [
    'provider: Test',
    'actions:',
    `  - { id: essai, label: Essai, runner: script, command: ${JSON.stringify(process.execPath)}, args: ["-v"], cwd: ${JSON.stringify(cwdDir)}, outputs: ["*.txt"] }`,
  ].join('\n'), 'utf8');
});

after(() => {
  for (const [name, value] of [['IZY_OS_RUNS_DIR', saved.runs], ['IZY_OS_LOCK_DIR', saved.lock]] as const) {
    if (value === undefined) delete process.env[name]; else process.env[name] = value;
  }
  rmSync(base, { recursive: true, force: true });
});

beforeEach(() => {
  for (const dir of [cwdDir, rootDir]) {
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir);
  }
});

describe('rattraperPieces : refus', () => {
  const refused = (id: string, registry: Registry = registryOf(action)): string => {
    const result = rattraperPieces(id, registry);
    assert.equal(result.ok, false);
    return (result as { reason: string }).reason;
  };

  it('refuse un id de forme invalide ou un id legacy', () => {
    for (const id of ['legacy:abc', '..', 'a/b', 'a\\b', '', '.cache', 'x..y']) assert.match(refused(id), /id de run invalide/, id);
  });

  it('refuse un run introuvable', () => {
    assert.match(refused('2026-01-01-inexistant'), /introuvable/);
  });

  it('refuse un run non final, sans rien écrire', () => {
    const id = finishedRun({ status: 'EN_COURS' });
    touch(rootDir, 'a.pptx', T0 + 30_000);
    const before = readFileSync(runPath(id, 'meta.json'), 'utf8');
    assert.match(refused(id), /pas terminé/);
    assert.equal(readFileSync(runPath(id, 'meta.json'), 'utf8'), before);
  });

  it('refuse une action absente du registre', () => {
    const id = finishedRun();
    assert.match(refused(id, registryOf()), /absente du registre/);
  });

  it('refuse un début ou une fin manquant ou illisible (jamais une fenêtre ouverte)', () => {
    touch(rootDir, 'a.pptx', T0 + 30_000);
    for (const patch of [{ startedAt: null }, { endedAt: null }, { startedAt: 'pas une date' }, { endedAt: 'hier' }, { endedAt: '' }] as Partial<RunMeta>[]) {
      const id = finishedRun(patch);
      const before = readFileSync(runPath(id, 'meta.json'), 'utf8');
      assert.match(refused(id), /début ou fin/, JSON.stringify(patch));
      assert.equal(readFileSync(runPath(id, 'meta.json'), 'utf8'), before);
    }
  });

  it('refuse un run qui a déjà des pièces, sans les écraser', () => {
    const id = finishedRun({ outputs: [path.join(rootDir, 'deja.pptx')] });
    touch(rootDir, 'a.pptx', T0 + 30_000);
    assert.match(refused(id), /déjà des pièces/);
    assert.deepEqual(readMeta(id).outputs, [path.join(rootDir, 'deja.pptx')]);
  });
});

describe('rattraperPieces : succès', () => {
  for (const empty of [null, []] as (string[] | null)[]) {
    it(`remplit meta.outputs (${JSON.stringify(empty)}) avec les fichiers de la fenêtre, le reste du meta intact`, () => {
      const inside = touch(rootDir, 'support.pptx', T0 + 30_000);
      const insideCwd = touch(cwdDir, 'notes.txt', T0 + 10_000);
      touch(rootDir, 'apres.pptx', T0 + 600_000);
      touch(rootDir, 'avant.pptx', T0 - 600_000);
      const id = finishedRun({ outputs: empty });
      const before = JSON.parse(readFileSync(runPath(id, 'meta.json'), 'utf8')) as Record<string, unknown>;

      const result = rattraperPieces(id, registryOf(action));
      assert.deepEqual(result, { ok: true, count: 2 });

      const after = JSON.parse(readFileSync(runPath(id, 'meta.json'), 'utf8')) as Record<string, unknown>;
      assert.deepEqual(after.outputs, [insideCwd, inside]);
      assert.deepEqual({ ...after, outputs: null }, { ...before, outputs: null });
      assert.deepEqual(Object.keys(after), Object.keys(before));
    });
  }

  it('une seconde exécution refuse (déjà des pièces)', () => {
    touch(rootDir, 'support.pptx', T0 + 30_000);
    const id = finishedRun();
    assert.deepEqual(rattraperPieces(id, registryOf(action)), { ok: true, count: 1 });
    const second = rattraperPieces(id, registryOf(action));
    assert.equal(second.ok, false);
    assert.match((second as { reason: string }).reason, /déjà des pièces/);
  });

  it('aucun fichier dans la fenêtre : 0 pièce, meta.json inchangé', () => {
    touch(rootDir, 'apres.pptx', T0 + 600_000);
    const id = finishedRun();
    const before = readFileSync(runPath(id, 'meta.json'), 'utf8');
    assert.deepEqual(rattraperPieces(id, registryOf(action)), { ok: true, count: 0 });
    assert.equal(readFileSync(runPath(id, 'meta.json'), 'utf8'), before);
  });
});

describe('izy-os pieces rattraper (CLI)', () => {
  const env = (): NodeJS.ProcessEnv => ({ ...process.env });
  const run = (...args: string[]) => {
    const result = spawnSync(process.execPath, [cli, ...args], { cwd: tmpdir(), encoding: 'utf8', env: env() });
    return { code: result.status, stdout: result.stdout, stderr: result.stderr };
  };

  it('rattrape les pièces, id passé après --, et dit le compte', () => {
    touch(cwdDir, 'notes.txt', T0 + 5_000);
    const id = finishedRun();
    const result = run('pieces', 'rattraper', '--registry', registryFile, '--', id);
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /Pièces rattrapées : 1/);
    assert.deepEqual(readMeta(id).outputs, [path.join(cwdDir, 'notes.txt')]);
  });

  it('refuse en code 2 avec « Rattrapage impossible : <raison> », sans écrire', () => {
    touch(cwdDir, 'notes.txt', T0 + 5_000);
    const id = finishedRun({ outputs: [path.join(cwdDir, 'notes.txt')] });
    const result = run('pieces', 'rattraper', '--registry', registryFile, id);
    assert.equal(result.code, 2);
    assert.match(result.stderr, /Rattrapage impossible : .*déjà des pièces/);
    const missing = run('pieces', 'rattraper', '--registry', registryFile, '2026-01-01-inexistant');
    assert.equal(missing.code, 2);
    assert.match(missing.stderr, /Rattrapage impossible : .*introuvable/);
  });

  it('erreur d’usage en code 2 : id manquant, en trop, id invalide, sous-commande inconnue', () => {
    for (const args of [['pieces', 'rattraper'], ['pieces', 'rattraper', 'a', 'b'], ['pieces', 'rattraper', 'legacy:abc'], ['pieces', 'inconnue'], ['pieces']]) {
      const result = run(...args, '--registry', registryFile);
      assert.equal(result.code, 2, args.join(' '));
    }
  });
});
