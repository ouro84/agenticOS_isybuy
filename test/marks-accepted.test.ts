// MarksStore.accept (#30, ADR-0031) : marque `accepted` de la racine d'une chaîne cible.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, afterEach, beforeEach, describe, it } from 'node:test';
import { RunIndex } from '../src/server/index.ts';
import { MarksStore } from '../src/server/marks.ts';
import { copyRunsFixture } from './fixtures/runs/setup.ts';
import type { RunsFixture } from './fixtures/runs/setup.ts';

const RUN = '20261014-100000-essai-a1b2';
const NOW = Date.parse('2026-11-25T08:00:00.000Z');
const roots: string[] = [];
let fixture: RunsFixture;
let index: RunIndex;
let marks: MarksStore;

const marksFile = () => path.join(fixture.runs, RUN, 'marks.json');
const read = () => JSON.parse(readFileSync(marksFile(), 'utf8'));

beforeEach(() => {
  fixture = copyRunsFixture();
  roots.push(fixture.root);
  const state = mkdtempSync(path.join(tmpdir(), 'agenticos-marks-accepted-'));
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

describe('MarksStore.accept', () => {
  it('écrit accepted en gardant readAt, idempotent, sans réécriture', () => {
    writeFileSync(marksFile(), JSON.stringify({ readAt: '2026-11-24T10:00:00.000Z', notifiedAt: 'x' }));
    const first = marks.accept(RUN);
    assert.deepEqual(first, { ok: true, decision: { outcome: 'accepted', at: '2026-11-25T08:00:00.000Z' } });
    assert.deepEqual(read(), { readAt: '2026-11-24T10:00:00.000Z', notifiedAt: 'x', decision: { outcome: 'accepted', at: '2026-11-25T08:00:00.000Z' } });
    const again = new MarksStore({ index, now: () => NOW + 60_000, dir: path.dirname(fixture.root) });
    assert.deepEqual(again.accept(RUN), first);
    assert.equal(read().decision.at, '2026-11-25T08:00:00.000Z');
  });

  it('un refus posé est refusé, et un refus ne remplace pas une validation', () => {
    assert.equal(marks.decide(RUN, true).ok, true);
    assert.equal(marks.accept(RUN).ok, false);
    assert.equal(read().decision.outcome, 'refused');
    assert.equal(marks.decide(RUN, false).ok, true);
    assert.equal(marks.accept(RUN).ok, true);
    assert.equal(marks.decide(RUN, true).ok, false);
    assert.equal(read().decision.outcome, 'accepted');
  });

  it('decide(false) retire toute marque, y compris accepted', () => {
    marks.accept(RUN);
    assert.deepEqual(marks.decide(RUN, false), { ok: true, decision: null });
    assert.equal(read().decision, null);
  });

  it('marks.json illisible : rien n’est écrit', () => {
    writeFileSync(marksFile(), '{ pas du json');
    assert.equal(marks.accept(RUN).ok, false);
    assert.equal(readFileSync(marksFile(), 'utf8'), '{ pas du json');
  });
});
