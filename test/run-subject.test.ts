// Rattachement d'un run à un sujet (ADR-0029, issue #36) : --sujet, héritage par Rejouer et Continuer, run sans sujet inchangé.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { normalizeMeta } from '../src/runs/store.ts';
import type { RunMeta } from '../src/runs/store.ts';
import { waitRunFinal } from './helpers/wait.ts';

const root = path.join(import.meta.dirname, '..');
const cli = path.join(root, 'src', 'cli.ts');
const fakeClaude = path.join(import.meta.dirname, 'fixtures', 'fake-claude.mjs');
const registry = path.join(import.meta.dirname, 'fixtures', 'registry', 'parcours', 'actions.yaml');
const SID = '0f8e2c1a-2222-4333-8444-555566667777';

let scratch: string;
let runsDir: string;
let subjectsDir: string;
let configDir: string;

before(() => {
  scratch = mkdtempSync(path.join(tmpdir(), 'agenticos-run-subject-'));
  runsDir = path.join(scratch, 'runs');
  subjectsDir = path.join(scratch, 'sujets');
  configDir = path.join(scratch, 'claude-config');
  mkdirSync(path.join(scratch, 'lock'));
  mkdirSync(path.join(configDir, 'projects', 'C--fixtures'), { recursive: true });
  writeFileSync(path.join(configDir, 'projects', 'C--fixtures', `${SID}.jsonl`), '{}\n');
  writeFileSync(path.join(scratch, 'config.yaml'), '');
  subject('actif', 'actif');
  subject('ferme', 'clos');
  mkdirSync(path.join(subjectsDir, 'casse'));
  writeFileSync(path.join(subjectsDir, 'casse', 'sujet.yaml'), 'titre: [\n');
});
after(() => rmSync(scratch, { recursive: true, force: true }));

function subject(id: string, status: string): void {
  mkdirSync(path.join(subjectsDir, id), { recursive: true });
  writeFileSync(path.join(subjectsDir, id, 'sujet.yaml'), `titre: Sujet ${id}\nparcours: produit\nstatut: ${status}\njira: [IDT-5]\n`);
}

function cliRun(args: string[], input?: string) {
  const result = spawnSync(process.execPath, [cli, ...args], {
    cwd: tmpdir(), encoding: 'utf8', timeout: 60_000, ...(input !== undefined && { input }),
    env: {
      ...process.env,
      AGENTICOS_CONFIG: path.join(scratch, 'config.yaml'),
      AGENTICOS_RUNS_DIR: runsDir,
      AGENTICOS_SUBJECTS_DIR: subjectsDir,
      AGENTICOS_LOCK_DIR: path.join(scratch, 'lock'),
      AGENTICOS_CLAUDE: fakeClaude,
      CLAUDE_CONFIG_DIR: configDir,
      FAKE_CLAUDE_SESSION_ID: SID,
    },
  });
  return { code: result.status, stdout: result.stdout, stderr: result.stderr, id: /^Run (\S+)/m.exec(result.stdout)?.[1] };
}
const rawMeta = (id: string) => JSON.parse(readFileSync(path.join(runsDir, id, 'meta.json'), 'utf8')) as Record<string, unknown>;
const runCount = () => (existsSync(runsDir) ? readdirSync(runsDir).length : 0);
const run = (...args: string[]) => cliRun(['run', ...args, '--registry', registry]);

describe('run --sujet', () => {
  it('écrit subjectId dans meta.json (A4)', () => {
    const result = run('ok', '--sujet', 'actif');
    assert.equal(result.code, 0, result.stderr);
    assert.equal(rawMeta(result.id!).subjectId, 'actif');
    assert.equal(rawMeta(run('ok', '--sujet=actif').id!).subjectId, 'actif');
  });

  it('sans --sujet : aucune clé subjectId, les mêmes clés qu\'avant #36 (A4)', () => {
    const result = run('ok');
    assert.equal(result.code, 0, result.stderr);
    const meta = rawMeta(result.id!);
    assert.ok(!Object.hasOwn(meta, 'subjectId'));
    // Clés d'un meta.json d'avant #36 (createRun de 290ed44) ; le worker ne fait que remplir ces champs, jamais en ajouter ici.
    assert.deepEqual(Object.keys(meta), [
      'schemaVersion', 'id', 'actionId', 'provider', 'runner', 'params', 'action', 'invocation',
      'status', 'cause', 'createdAt', 'startedAt', 'queuedAt', 'host',
      'endedAt', 'durationMs', 'exitCode',
      'pid', 'childPid', 'costUsd', 'reportedCostUsd', 'sessionId',
      'parentRunId', 'rootRunId', 'resumeSessionId',
      'replayOf',
      'permissionDenials', 'outputs',
      'proposals', 'proposalsError', 'authorization',
    ]);
    assert.equal(meta.schemaVersion, 1);
    assert.equal(normalizeMeta(meta)?.subjectId, undefined);
  });

  const refused: [string, string[], RegExp][] = [
    ['sujet absent', ['--sujet', 'absent'], /^Sujet introuvable : absent/],
    ['sujet clos', ['--sujet', 'ferme'], /^Sujet clos : ferme/],
    ['sujet illisible', ['--sujet', 'casse'], /^Sujet illisible : casse \(/],
    ['id hors motif', ['--sujet', '../x'], /^--sujet : id de sujet invalide/],
    ['id en majuscules', ['--sujet', 'Actif'], /^--sujet : id de sujet invalide/],
    ['--sujet donné deux fois', ['--sujet', 'actif', '--sujet', 'actif'], /--sujet donné deux fois/],
  ];
  for (const [label, args, message] of refused) {
    it(`${label} : code 2, aucun run créé (A5)`, () => {
      const before = runCount();
      const result = run('ok', ...args);
      assert.equal(result.code, 2);
      assert.match(result.stderr, message);
      assert.equal(runCount(), before);
    });
  }

  it('valeur manquante : code 2', () => {
    assert.equal(run('ok', '--sujet').code, 2);
  });
});

describe('héritage par Rejouer et Continuer', () => {
  it('Rejouer d\'un run rattaché : même sujet, sans --sujet (A6)', () => {
    const origin = run('simple', '--cle', 'IDT-5', '--sujet', 'actif');
    assert.equal(origin.code, 0, origin.stderr);
    const replay = run('simple', '--cle', 'IDT-5', '--replay-of', origin.id!);
    assert.equal(replay.code, 0, replay.stderr);
    assert.equal(replay.stderr, '');
    const meta = rawMeta(replay.id!);
    assert.equal(meta.subjectId, 'actif');
    assert.equal(meta.replayOf, origin.id);
  });

  it('un --sujet explicite l\'emporte sur l\'héritage', () => {
    const origin = run('ok', '--sujet', 'actif');
    subject('autre', 'actif');
    const replay = run('ok', '--replay-of', origin.id!, '--sujet', 'autre');
    assert.equal(rawMeta(replay.id!).subjectId, 'autre');
  });

  it('Rejouer d\'un run sans sujet : aucune clé subjectId', () => {
    const origin = run('ok');
    const replay = run('ok', '--replay-of', origin.id!);
    assert.equal(replay.code, 0);
    assert.ok(!Object.hasOwn(rawMeta(replay.id!), 'subjectId'));
  });

  it('Rejouer : sujet supprimé entre-temps, run non rattaché avec avertissement, code inchangé (A6)', () => {
    subject('ephemere', 'actif');
    const origin = run('ok', '--sujet', 'ephemere');
    rmSync(path.join(subjectsDir, 'ephemere'), { recursive: true });
    const replay = run('ok', '--replay-of', origin.id!);
    assert.equal(replay.code, 0, replay.stderr);
    assert.match(replay.stderr, /Avertissement : sujet ephemere du run d'origine introuvable : run non rattaché/);
    assert.ok(!Object.hasOwn(rawMeta(replay.id!), 'subjectId'));
  });

  it('Rejouer : subjectId trafiqué dans le meta.json d\'origine (hors motif) : ignoré, rien dans la ligne de commande', () => {
    const origin = run('ok', '--sujet', 'actif');
    const file = path.join(runsDir, origin.id!, 'meta.json');
    writeFileSync(file, JSON.stringify({ ...rawMeta(origin.id!), subjectId: '../../etc' }));
    const replay = run('ok', '--replay-of', origin.id!);
    assert.equal(replay.code, 0, replay.stderr);
    assert.ok(!Object.hasOwn(rawMeta(replay.id!), 'subjectId'));
    assert.equal(replay.stderr, '');
  });

  it('Rejouer d\'un run dont le sujet est clos : hérité', () => {
    subject('bientot-clos', 'actif');
    const origin = run('ok', '--sujet', 'bientot-clos');
    subject('bientot-clos', 'clos');
    assert.equal(rawMeta(run('ok', '--replay-of', origin.id!).id!).subjectId, 'bientot-clos');
  });

  it('Continuer : la suite reprend le sujet du parent (A6) ; sujet disparu : non rattachée, avertissement', async () => {
    subject('suivi', 'actif');
    const parent = run('simple', '--cle', 'IDT-6', '--sujet', 'suivi');
    assert.equal(parent.code, 0, parent.stderr);
    assert.equal(((await waitRunFinal<RunMeta>(runsDir, parent.id!)) as RunMeta).status, 'OK');
    const next = cliRun(['continue', parent.id!, '--registry', registry], 'Suite.');
    assert.equal(next.code, 0, next.stderr);
    const suite = rawMeta(next.id!);
    assert.equal(suite.subjectId, 'suivi');
    assert.equal(suite.parentRunId, parent.id);

    rmSync(path.join(subjectsDir, 'suivi'), { recursive: true });
    const orphan = cliRun(['continue', parent.id!, '--registry', registry], 'Encore.');
    assert.equal(orphan.code, 0, orphan.stderr);
    assert.match(orphan.stderr, /Avertissement : sujet suivi du run d'origine introuvable : run non rattaché/);
    assert.ok(!Object.hasOwn(rawMeta(orphan.id!), 'subjectId'));
  });

  it('Continuer un run sans sujet : aucune clé subjectId', async () => {
    const parent = run('simple', '--cle', 'IDT-7');
    assert.equal(parent.code, 0, parent.stderr);
    const next = cliRun(['continue', parent.id!, '--registry', registry], 'Suite.');
    assert.equal(next.code, 0, next.stderr);
    assert.ok(!Object.hasOwn(rawMeta(next.id!), 'subjectId'));
  });
});

describe('normalizeMeta : subjectId', () => {
  const base = (extra: Record<string, unknown>) => ({ id: 'x', actionId: 'a', status: 'OK', createdAt: '2026-11-24T10:00:00.000Z', ...extra });

  it('absent : pas de clé ; valeur valide gardée ; hors motif ou non texte : null (A10)', () => {
    assert.ok(!Object.hasOwn(normalizeMeta(base({}))!, 'subjectId'));
    assert.equal(normalizeMeta(base({ subjectId: 'mon-sujet' }))!.subjectId, 'mon-sujet');
    for (const bad of ['../x', 'A', '', 12, ['a'], { id: 'a' }, true, null]) {
      assert.equal(normalizeMeta(base({ subjectId: bad }))!.subjectId, null, JSON.stringify(bad));
    }
  });
});
