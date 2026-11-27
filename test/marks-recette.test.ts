// MarksStore.recette (#41, ADR-0038, D191, D216) : marque `recette` du marks.json d'un run, posée par le serveur seul.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, afterEach, beforeEach, describe, it } from 'node:test';
import { RunIndex } from '../src/server/index.ts';
import { MarksStore, recetteMarkOf } from '../src/server/marks.ts';
import { copyRunsFixture } from './fixtures/runs/setup.ts';
import type { RunsFixture } from './fixtures/runs/setup.ts';

const RUN = '20261014-100000-essai-a1b2';
const NOW = Date.parse('2026-11-27T08:00:00.000Z');
const AT = '2026-11-27T08:00:00.000Z';
const roots: string[] = [];
let fixture: RunsFixture;
let index: RunIndex;
let marks: MarksStore;

const marksFile = () => path.join(fixture.runs, RUN, 'marks.json');
const read = () => JSON.parse(readFileSync(marksFile(), 'utf8'));

beforeEach(() => {
  fixture = copyRunsFixture();
  roots.push(fixture.root);
  const state = mkdtempSync(path.join(tmpdir(), 'agenticos-marks-recette-'));
  roots.push(state);
  index = new RunIndex({ watch: false });
  index.start();
  marks = new MarksStore({ index, now: () => NOW, dir: state });
  marks.start();
});
afterEach(() => index.stop());
after(() => {
  for (const dir of roots) rmSync(dir, { recursive: true, force: true });
});

describe('MarksStore.recette', () => {
  it('pose doneAt en gardant readAt, decision, notifiedAt et une clé inconnue', () => {
    const before = { readAt: '2026-11-24T10:00:00.000Z', decision: { outcome: 'refused', at: '2026-11-24T11:00:00.000Z' }, notifiedAt: 'x', autre: { a: 1 } };
    writeFileSync(marksFile(), JSON.stringify(before));
    assert.deepEqual(marks.recette(RUN, 'done'), { ok: true, recette: { doneAt: AT } });
    assert.deepEqual(read(), { ...before, recette: { doneAt: AT } });
  });

  it('crée marks.json quand il manque, avec readAt null', () => {
    assert.deepEqual(marks.recette(RUN, 'classed'), { ok: true, recette: { classedAt: AT } });
    assert.equal(read().readAt, null);
    assert.deepEqual(read().recette, { classedAt: AT });
  });

  it('idempotent : même issue déjà posée, aucune écriture (mtime inchangé)', async () => {
    marks.recette(RUN, 'done');
    const mtime = statSync(marksFile()).mtimeMs;
    await new Promise((resolve) => setTimeout(resolve, 20));
    const later = new MarksStore({ index, now: () => NOW + 60_000, dir: path.dirname(fixture.root) });
    assert.deepEqual(later.recette(RUN, 'done'), { ok: true, recette: { doneAt: AT } });
    assert.equal(statSync(marksFile()).mtimeMs, mtime);
    assert.equal(read().recette.doneAt, AT);
  });

  it('une issue posée remplace l’autre, dans les deux sens', () => {
    marks.recette(RUN, 'done');
    assert.deepEqual(marks.recette(RUN, 'classed'), { ok: true, recette: { classedAt: AT } });
    assert.deepEqual(read().recette, { classedAt: AT });
    assert.deepEqual(marks.recette(RUN, 'done'), { ok: true, recette: { doneAt: AT } });
    assert.deepEqual(read().recette, { doneAt: AT });
  });

  it('null retire la clé seule, et ne réécrit rien quand il n’y a rien à retirer', async () => {
    writeFileSync(marksFile(), JSON.stringify({ readAt: '2026-11-24T10:00:00.000Z', notifiedAt: 'x' }));
    const mtime = statSync(marksFile()).mtimeMs;
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.deepEqual(marks.recette(RUN, null), { ok: true, recette: null });
    assert.equal(statSync(marksFile()).mtimeMs, mtime);
    marks.recette(RUN, 'done');
    assert.deepEqual(marks.recette(RUN, null), { ok: true, recette: null });
    assert.deepEqual(read(), { readAt: '2026-11-24T10:00:00.000Z', notifiedAt: 'x' });
  });

  it('une marque de forme invalide est remplacée par la pose, et retirée par null', () => {
    writeFileSync(marksFile(), JSON.stringify({ readAt: null, recette: { doneAt: AT, classedAt: AT } }));
    assert.deepEqual(marks.recette(RUN, 'done'), { ok: true, recette: { doneAt: AT } });
    writeFileSync(marksFile(), JSON.stringify({ readAt: null, recette: 'oui' }));
    assert.deepEqual(marks.recette(RUN, null), { ok: true, recette: null });
    assert.equal('recette' in read(), false);
  });

  it('marks.json illisible : ok false, fichier intact, erreur signalée', () => {
    writeFileSync(marksFile(), '{ pas du json');
    for (const outcome of ['done', 'classed', null] as const) {
      assert.equal(marks.recette(RUN, outcome).ok, false);
      assert.equal(readFileSync(marksFile(), 'utf8'), '{ pas du json');
    }
    assert.ok(marks.errors().some((error) => error.id === `marks:${RUN}`));
  });
});

describe('recetteMarkOf', () => {
  it('accepte exactement une des deux clés avec une date ISO valide', () => {
    assert.deepEqual(recetteMarkOf({ doneAt: AT }), { doneAt: AT });
    assert.deepEqual(recetteMarkOf({ classedAt: '2026-11-27T10:00:00+01:00' }), { classedAt: '2026-11-27T10:00:00+01:00' });
  });

  it('refuse deux clés, une date invalide, une chaîne, un tableau, null, une clé en plus', () => {
    assert.equal(recetteMarkOf({ doneAt: AT, classedAt: AT }), null);
    assert.equal(recetteMarkOf({ doneAt: 'hier' }), null);
    assert.equal(recetteMarkOf({ doneAt: '2026-13-45T99:00:00Z' }), null);
    assert.equal(recetteMarkOf({ doneAt: 12 }), null);
    assert.equal(recetteMarkOf('oui'), null);
    assert.equal(recetteMarkOf([{ doneAt: AT }]), null);
    assert.equal(recetteMarkOf(null), null);
    assert.equal(recetteMarkOf(undefined), null);
    assert.equal(recetteMarkOf({}), null);
    assert.equal(recetteMarkOf({ doneAt: AT, extra: 1 }), null);
  });
});
