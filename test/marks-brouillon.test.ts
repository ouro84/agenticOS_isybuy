// MarksStore.brouillon (#46, ADR-0052, D293) : marque `brouillon` du marks.json d'un run, posée par le serveur seul.
import assert from 'node:assert/strict';
import { readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { after, afterEach, beforeEach, describe, it } from 'node:test';
import { RunIndex } from '../src/server/index.ts';
import { brouillonMarkOf, MarksStore } from '../src/server/marks.ts';
import { copyRunsFixture } from './fixtures/runs/setup.ts';
import type { RunsFixture } from './fixtures/runs/setup.ts';

const RUN = '20261014-100000-essai-a1b2';
const NOW = Date.parse('2026-12-03T08:00:00.000Z');
const AT = '2026-12-03T08:00:00.000Z';
const roots: string[] = [];
let fixture: RunsFixture;
let index: RunIndex;
let marks: MarksStore;

const marksFile = () => path.join(fixture.runs, RUN, 'marks.json');
const read = () => JSON.parse(readFileSync(marksFile(), 'utf8'));

beforeEach(() => {
  fixture = copyRunsFixture();
  roots.push(fixture.root);
  index = new RunIndex({ watch: false });
  index.start();
  marks = new MarksStore({ index, now: () => NOW });
});
afterEach(() => index.stop());
after(() => {
  for (const dir of roots) rmSync(dir, { recursive: true, force: true });
});

describe('MarksStore.brouillon', () => {
  it('pose { outcome, at } en gardant readAt, decision, recette et une clé inconnue', () => {
    const before = { readAt: '2026-12-01T10:00:00.000Z', decision: { outcome: 'refused', at: AT }, recette: { doneAt: AT }, autre: { a: 1 } };
    writeFileSync(marksFile(), JSON.stringify(before));
    assert.deepEqual(marks.brouillon(RUN, 'relu'), { ok: true, brouillon: { outcome: 'relu', at: AT } });
    assert.deepEqual(read(), { ...before, brouillon: { outcome: 'relu', at: AT } });
  });

  it('crée marks.json quand il manque, avec readAt null', () => {
    assert.deepEqual(marks.brouillon(RUN, 'classe'), { ok: true, brouillon: { outcome: 'classe', at: AT } });
    assert.equal(read().readAt, null);
  });

  it('idempotent : même issue déjà posée, aucune écriture', async () => {
    marks.brouillon(RUN, 'relu');
    const mtime = statSync(marksFile()).mtimeMs;
    await new Promise((resolve) => setTimeout(resolve, 20));
    const later = new MarksStore({ index, now: () => NOW + 60_000 });
    assert.deepEqual(later.brouillon(RUN, 'relu'), { ok: true, brouillon: { outcome: 'relu', at: AT } });
    assert.equal(statSync(marksFile()).mtimeMs, mtime);
  });

  it('une issue posée remplace l\'autre ; null retire la clé seule, sans écrire quand il n\'y a rien à retirer', async () => {
    marks.brouillon(RUN, 'relu');
    assert.deepEqual(marks.brouillon(RUN, 'classe'), { ok: true, brouillon: { outcome: 'classe', at: AT } });
    assert.deepEqual(marks.brouillon(RUN, null), { ok: true, brouillon: null });
    assert.equal('brouillon' in read(), false);
    const mtime = statSync(marksFile()).mtimeMs;
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.deepEqual(marks.brouillon(RUN, null), { ok: true, brouillon: null });
    assert.equal(statSync(marksFile()).mtimeMs, mtime);
  });

  it('une marque de forme invalide est remplacée par la pose, retirée par null', () => {
    writeFileSync(marksFile(), JSON.stringify({ readAt: null, brouillon: { outcome: 'relu' } }));
    assert.deepEqual(marks.brouillon(RUN, 'relu'), { ok: true, brouillon: { outcome: 'relu', at: AT } });
    writeFileSync(marksFile(), JSON.stringify({ readAt: null, brouillon: 'oui' }));
    assert.deepEqual(marks.brouillon(RUN, null), { ok: true, brouillon: null });
    assert.equal('brouillon' in read(), false);
  });

  it('marks.json illisible : ok false, fichier intact, erreur signalée', () => {
    writeFileSync(marksFile(), '{ pas du json');
    for (const outcome of ['relu', 'classe', null] as const) {
      assert.equal(marks.brouillon(RUN, outcome).ok, false);
      assert.equal(readFileSync(marksFile(), 'utf8'), '{ pas du json');
    }
    assert.ok(marks.errors().some((error) => error.id === `marks:${RUN}`));
  });
});

describe('brouillonMarkOf', () => {
  it('accepte exactement outcome (relu ou classe) et at (date ISO valide)', () => {
    assert.deepEqual(brouillonMarkOf({ outcome: 'relu', at: AT }), { outcome: 'relu', at: AT });
    assert.deepEqual(brouillonMarkOf({ at: AT, outcome: 'classe' }), { outcome: 'classe', at: AT });
  });
  it('refuse une issue inconnue, une date invalide, une clé en plus ou en moins, un autre type', () => {
    for (const bad of [
      { outcome: 'done', at: AT }, { outcome: 'relu', at: 'hier' }, { outcome: 'relu', at: '2026-13-45T99:00:00Z' }, { outcome: 'relu' },
      { outcome: 'relu', at: AT, extra: 1 }, { doneAt: AT }, 'oui', [{ outcome: 'relu', at: AT }], null, undefined, {},
    ]) assert.equal(brouillonMarkOf(bad), null, JSON.stringify(bad));
  });
});
