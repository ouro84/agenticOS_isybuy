// `agenticos sujet marquer` et markStep (ADR-0032, issue #39 lot B) : contrôles, écriture, concurrence, sorties du CLI.

import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { acquireQueueLock } from '../src/runs/lock.ts';
import { markStep } from '../src/subjects/mark-step.ts';
import { readStepMarks } from '../src/subjects/marks.ts';

const cli = path.join(import.meta.dirname, '..', 'src', 'cli.ts');
const registry = path.join(import.meta.dirname, 'fixtures', 'registry', 'parcours', 'actions.yaml');
let scratch: string;
let dir: string;
let config: string;

before(() => {
  scratch = mkdtempSync(path.join(tmpdir(), 'agenticos-marquer-'));
  dir = path.join(scratch, 'sujets');
  config = path.join(scratch, 'config.yaml');
  writeFileSync(config, '');
});
after(() => rmSync(scratch, { recursive: true, force: true }));

function subject(id: string, status = 'actif', journey = 'produit') {
  mkdirSync(path.join(dir, id), { recursive: true });
  writeFileSync(path.join(dir, id, 'sujet.yaml'), `titre: Sujet ${id}\nparcours: ${journey}\nstatut: ${status}\n`);
}
const marksFile = (id: string) => path.join(dir, id, 'etapes.json');
const has = (_journey: string, step: string) => ['spec', 'refinement', 'maquette'].includes(step) || /^s\d+$/.test(step);
const mark = (id: string, stepId: string, state: 'fait' | 'sans-objet' | null, extra: object = {}) => markStep({ id, stepId, state, journeyHas: has, dir, ...extra });

function sujet(...args: string[]) {
  const result = spawnSync(process.execPath, [cli, 'sujet', ...args], {
    cwd: tmpdir(), encoding: 'utf8', env: { ...process.env, AGENTICOS_CONFIG: config, AGENTICOS_SUBJECTS_DIR: dir },
  });
  return { code: result.status, stdout: result.stdout, stderr: result.stderr };
}

describe('markStep', () => {
  it('marque fait puis relit : at ISO ; remarquer rafraîchit at', async () => {
    subject('a');
    const first = await mark('a', 'spec', 'fait', { now: () => new Date('2026-11-01T10:00:00.000Z') });
    assert.deepEqual(first, { ok: true, mark: { state: 'fait', at: '2026-11-01T10:00:00.000Z' } });
    const read = readStepMarks('a', dir);
    assert.ok(read.ok);
    assert.deepEqual(read.marks, { spec: { state: 'fait', at: '2026-11-01T10:00:00.000Z' } });
    const again = await mark('a', 'spec', 'sans-objet', { now: () => new Date('2026-11-02T10:00:00.000Z') });
    assert.deepEqual(again, { ok: true, mark: { state: 'sans-objet', at: '2026-11-02T10:00:00.000Z' } });
    const reread = readStepMarks('a', dir);
    assert.ok(reread.ok && reread.marks.spec.at === '2026-11-02T10:00:00.000Z');
  });

  it('--annuler sans marque : ok, fichier absent reste absent ; fichier présent inchangé', async () => {
    subject('b');
    assert.deepEqual(await mark('b', 'spec', null), { ok: true, mark: null });
    assert.equal(existsSync(marksFile('b')), false);
    await mark('b', 'refinement', 'fait');
    const before = readFileSync(marksFile('b'), 'utf8');
    assert.deepEqual(await mark('b', 'spec', null), { ok: true, mark: null });
    assert.equal(readFileSync(marksFile('b'), 'utf8'), before);
    assert.deepEqual(await mark('b', 'refinement', null), { ok: true, mark: null });
    const read = readStepMarks('b', dir);
    assert.ok(read.ok);
    assert.deepEqual(read.marks, {});
  });

  it('sujet clos : refus 2 « Marquage impossible : », --annuler compris, rien écrit', async () => {
    subject('c', 'clos');
    for (const state of ['fait', null] as const) {
      const result = await mark('c', 'spec', state);
      assert.ok(!result.ok);
      assert.equal(result.code, 2);
      assert.match(result.message, /^Marquage impossible : /);
    }
    assert.equal(existsSync(marksFile('c')), false);
  });

  it('sujet introuvable ou illisible, étape hors parcours : 2 et rien écrit', async () => {
    const missing = await mark('absent', 'spec', 'fait');
    assert.ok(!missing.ok && missing.code === 2 && /^Marquage impossible : /.test(missing.message));
    mkdirSync(path.join(dir, 'casse'), { recursive: true });
    writeFileSync(path.join(dir, 'casse', 'sujet.yaml'), 'titre: [\n');
    const broken = await mark('casse', 'spec', 'fait');
    assert.ok(!broken.ok && broken.code === 2);
    subject('d');
    const unknown = await mark('d', 'inconnue', 'fait');
    assert.ok(!unknown.ok && unknown.code === 2 && /^Marquage impossible : /.test(unknown.message));
    assert.equal(existsSync(marksFile('d')), false);
  });

  it('étape « constructor » : le plafond de marques tient (pas de clé héritée du prototype)', async () => {
    subject('p');
    const full = Object.fromEntries(Array.from({ length: 100 }, (_, i) => [`s${i}`, { state: 'fait', at: '2026-11-01T10:00:00.000Z' }]));
    writeFileSync(marksFile('p'), `${JSON.stringify({ schemaVersion: 1, marks: full })}
`);
    const refused = await mark('p', 'constructor', 'fait', { journeyHas: () => true });
    assert.ok(!refused.ok && refused.code === 2 && /100 marques au plus/.test(refused.message));
    const unmarked = await mark('p', 'constructor', null, { journeyHas: () => true });
    assert.deepEqual(unmarked, { ok: true, mark: null });
    const read = readStepMarks('p', dir);
    assert.ok(read.ok && Object.keys(read.marks).length === 100);
  });

  it('formes invalides : 2', async () => {
    subject('e');
    for (const result of [await mark('E!', 'spec', 'fait'), await mark('e', 'Spec', 'fait'), await mark('e', 'spec', 'termine' as 'fait')]) {
      assert.ok(!result.ok && result.code === 2);
    }
  });

  it('point de revue 3 : fichier illisible ou schemaVersion 2 refusé (2), intact à l\'octet', async () => {
    subject('f');
    for (const content of ['{ pas du json', '{"schemaVersion":2,"marks":{"spec":{"state":"fait","at":"2026-11-01T10:00:00.000Z"}}}\n']) {
      writeFileSync(marksFile('f'), content);
      for (const state of ['fait', null] as const) {
        const result = await mark('f', 'spec', state);
        assert.ok(!result.ok);
        assert.equal(result.code, 2);
        assert.match(result.message, /^Marquage impossible : /);
        assert.equal(readFileSync(marksFile('f'), 'utf8'), content);
      }
    }
  });

  it('101e étape : refus 2 ; une étape déjà marquée se remarque à 100', async () => {
    subject('g');
    const full: Record<string, object> = {};
    for (let index = 0; index < 100; index++) full[`s${index}`] = { state: 'fait', at: '2026-11-01T10:00:00.000Z' };
    writeFileSync(marksFile('g'), JSON.stringify({ schemaVersion: 1, marks: full }));
    const over = await mark('g', 'spec', 'fait');
    assert.ok(!over.ok && over.code === 2 && /100/.test(over.message));
    assert.deepEqual((await mark('g', 's5', 'sans-objet')).ok, true);
    const read = readStepMarks('g', dir);
    assert.ok(read.ok);
    assert.equal(Object.keys(read.marks).length, 100);
    assert.equal(read.marks.s5.state, 'sans-objet');
  });

  it('marque d\'étape inconnue du parcours conservée, entrée mal formée retirée', async () => {
    subject('h');
    writeFileSync(marksFile('h'), JSON.stringify({
      schemaVersion: 1,
      marks: { 'etape-retiree': { state: 'fait', at: '2026-10-01T00:00:00.000Z' }, cassee: { state: 'peut-etre', at: 'x' } },
    }));
    assert.equal((await mark('h', 'spec', 'fait')).ok, true);
    const text = readFileSync(marksFile('h'), 'utf8');
    const data = JSON.parse(text) as { schemaVersion: number; marks: Record<string, { state: string; at: string }> };
    assert.equal(data.schemaVersion, 1);
    assert.deepEqual(Object.keys(data.marks), ['etape-retiree', 'spec']);
    assert.deepEqual(data.marks['etape-retiree'], { state: 'fait', at: '2026-10-01T00:00:00.000Z' });
    assert.ok(text.endsWith('}\n'));
  });

  it('deux markStep concurrents sur deux étapes : les deux marques présentes', async () => {
    subject('i');
    const results = await Promise.all([mark('i', 'spec', 'fait'), mark('i', 'refinement', 'sans-objet'), mark('i', 'maquette', 'fait')]);
    assert.ok(results.every((result) => result.ok));
    const read = readStepMarks('i', dir);
    assert.ok(read.ok);
    assert.deepEqual(Object.keys(read.marks).sort(), ['maquette', 'refinement', 'spec']);
  });

  it('verrou des sujets tenu : code 1 après lockWaitMs, rien écrit', async () => {
    subject('j');
    const held = await acquireQueueLock({ name: 'subjects', lockDir: dir });
    try {
      const result = await mark('j', 'spec', 'fait', { lockWaitMs: 150 });
      assert.ok(!result.ok);
      assert.equal(result.code, 1);
      assert.match(result.message, /verrou des sujets non obtenu/);
    } finally {
      held.release();
    }
    assert.equal(existsSync(marksFile('j')), false);
    assert.equal((await mark('j', 'spec', 'fait')).ok, true);
  });
});

describe('sujet marquer (CLI)', () => {
  it('marque : code 0, ligne « Marque <id> <etape> fait » ; annule : « annulée »', () => {
    subject('k');
    const done = sujet('marquer', '--registry', registry, 'k', 'spec', 'fait');
    assert.equal(done.code, 0, done.stderr);
    assert.equal(done.stdout.trim(), 'Marque k spec fait');
    const skipped = sujet('marquer', '--registry', registry, '--', 'k', 'refinement', 'sans-objet');
    assert.equal(skipped.stdout.trim(), 'Marque k refinement sans-objet');
    const cancelled = sujet('marquer', '--annuler', '--registry', registry, 'k', 'spec');
    assert.equal(cancelled.code, 0, cancelled.stderr);
    assert.equal(cancelled.stdout.trim(), 'Marque k spec annulée');
    const read = readStepMarks('k', dir);
    assert.ok(read.ok);
    assert.deepEqual(Object.keys(read.marks), ['refinement']);
    // annuler une marque absente : 0, même ligne
    assert.equal(sujet('marquer', '--annuler', '--registry', registry, 'k', 'spec').code, 0);
  });

  it('refus de précondition : code 2 « Marquage impossible : », rien écrit', () => {
    subject('l', 'clos');
    const closed = sujet('marquer', '--registry', registry, 'l', 'spec', 'fait');
    assert.equal(closed.code, 2);
    assert.match(closed.stderr, /^Marquage impossible : /);
    assert.equal(sujet('marquer', '--annuler', '--registry', registry, 'l', 'spec').code, 2);
    subject('m');
    const outside = sujet('marquer', '--registry', registry, 'm', 'inconnue', 'fait');
    assert.equal(outside.code, 2);
    assert.match(outside.stderr, /^Marquage impossible : /);
    assert.equal(sujet('marquer', '--registry', registry, 'absent', 'spec', 'fait').code, 2);
    assert.equal(existsSync(marksFile('l')) || existsSync(marksFile('m')), false);
  });

  const usage: [string, string[], RegExp][] = [
    ['état manquant', ['k', 'spec'], /argument manquant/],
    ['état inconnu', ['k', 'spec', 'termine'], /état attendu/],
    ['état avec --annuler', ['--annuler', 'k', 'spec', 'fait'], /argument en trop : fait/],
    ['argument en trop', ['k', 'spec', 'fait', 'x'], /argument en trop : x/],
    ['id invalide', ['K!', 'spec', 'fait'], /id de sujet invalide/],
    ['étape invalide', ['k', 'Spec', 'fait'], /id d'étape invalide/],
    ['option inconnue', ['--couleur', 'k', 'spec', 'fait'], /couleur/],
  ];
  for (const [label, args, message] of usage) {
    it(`usage : ${label} : code 2`, () => {
      const result = sujet('marquer', ...args);
      assert.equal(result.code, 2);
      assert.match(result.stderr, message);
    });
  }

  it('etapes.json illisible : code 2, intact', () => {
    subject('n');
    writeFileSync(marksFile('n'), '{ casse');
    const result = sujet('marquer', '--registry', registry, 'n', 'spec', 'fait');
    assert.equal(result.code, 2);
    assert.match(result.stderr, /^Marquage impossible : /);
    assert.equal(readFileSync(marksFile('n'), 'utf8'), '{ casse');
  });

  it('l\'aide cite sujet marquer', () => {
    assert.match(sujet().stderr, /sujet marquer \[--annuler\]/);
  });
});

describe('sujet marquer (CLI) : registre et concurrence entre process', () => {
  it('registre sans parcours ou illisible : code 2 « Marquage impossible : registre inutilisable », rien écrit', () => {
    subject('r');
    const empty = path.join(scratch, 'vide.yaml');
    writeFileSync(empty, 'actions: []\n');
    for (const file of [empty, path.join(scratch, 'absent.yaml')]) {
      const result = sujet('marquer', '--registry', file, 'r', 'spec', 'fait');
      assert.equal(result.code, 2, result.stderr);
      assert.match(result.stderr, /^Marquage impossible : registre inutilisable/);
    }
    assert.equal(existsSync(marksFile('r')), false);
  });

  it('deux process CLI lancés ensemble sur deux étapes du même sujet : les deux marques, JSON valide', async () => {
    const run = (...args: string[]) => new Promise<{ code: number | null; stderr: string }>((resolve) => {
      const child = spawn(process.execPath, [cli, 'sujet', ...args], {
        cwd: tmpdir(), env: { ...process.env, AGENTICOS_CONFIG: config, AGENTICOS_SUBJECTS_DIR: dir }, stdio: ['ignore', 'ignore', 'pipe'],
      });
      let stderr = '';
      child.stderr.on('data', (chunk) => (stderr += chunk));
      child.on('close', (code) => resolve({ code, stderr }));
    });
    for (let round = 0; round < 3; round++) {
      const id = `p${round}`;
      subject(id);
      const results = await Promise.all([
        run('marquer', '--registry', registry, id, 'spec', 'fait'),
        run('marquer', '--registry', registry, id, 'refinement', 'sans-objet'),
      ]);
      for (const result of results) assert.equal(result.code, 0, result.stderr);
      const data = JSON.parse(readFileSync(marksFile(id), 'utf8')) as { schemaVersion: number; marks: Record<string, { state: string }> };
      assert.equal(data.schemaVersion, 1);
      assert.deepEqual(Object.keys(data.marks), ['refinement', 'spec']);
      assert.equal(data.marks.spec.state, 'fait');
      assert.equal(data.marks.refinement.state, 'sans-objet');
    }
  });
});
