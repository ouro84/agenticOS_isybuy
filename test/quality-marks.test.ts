// MarksStore.recordQuality / clearQuality (#42, ADR-0039) : marque `qualite` du marks.json d'un run, posée par le serveur seul.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, afterEach, beforeEach, describe, it } from 'node:test';
import type { QualityMark } from '../src/quality/mark.ts';
import { RunIndex } from '../src/server/index.ts';
import { MarksStore } from '../src/server/marks.ts';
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
const telQuel: QualityMark = { verdict: 'tel-quel', geste: 'autoriser', at: AT };

beforeEach(() => {
  fixture = copyRunsFixture();
  roots.push(fixture.root);
  const state = mkdtempSync(path.join(tmpdir(), 'agenticos-marks-quality-'));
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

describe('MarksStore.recordQuality', () => {
  it('pose la marque en gardant readAt, decision, notifiedAt, recette et une clé inconnue', () => {
    const before = {
      readAt: '2026-11-24T10:00:00.000Z',
      decision: { outcome: 'refused', at: '2026-11-24T11:00:00.000Z' },
      notifiedAt: 'x',
      recette: { doneAt: '2026-11-24T12:00:00.000Z' },
      autre: { a: 1 },
    };
    writeFileSync(marksFile(), JSON.stringify(before));
    assert.deepEqual(marks.recordQuality(RUN, telQuel), { ok: true, quality: telQuel });
    assert.deepEqual(read(), { ...before, qualite: telQuel });
    assert.deepEqual(index.get(RUN)?.marks.qualite, telQuel);
  });

  it('crée marks.json quand il manque, avec readAt null', () => {
    marks.recordQuality(RUN, telQuel);
    assert.equal(read().readAt, null);
    assert.deepEqual(read().qualite, telQuel);
  });

  it('remplace une marque précédente', () => {
    marks.recordQuality(RUN, telQuel);
    const refus: QualityMark = { verdict: 'rejete', geste: 'refuser', motif: 'inexact', texte: 'faux', at: '2026-11-27T09:00:00.000Z' };
    assert.deepEqual(marks.recordQuality(RUN, refus), { ok: true, quality: refus });
    assert.deepEqual(read().qualite, refus);
  });

  it('idempotent : marque identique, aucune écriture (mtime inchangé)', async () => {
    marks.recordQuality(RUN, telQuel);
    const mtime = statSync(marksFile()).mtimeMs;
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.deepEqual(marks.recordQuality(RUN, { ...telQuel }), { ok: true, quality: telQuel });
    assert.equal(statSync(marksFile()).mtimeMs, mtime);
  });

  it('marks.json illisible : jamais écrasé, erreur qualite:<id>, puis erreur purgée à la réussite', () => {
    writeFileSync(marksFile(), '{ pas du json');
    const result = marks.recordQuality(RUN, telQuel);
    assert.equal(result.ok, false);
    assert.equal(readFileSync(marksFile(), 'utf8'), '{ pas du json');
    assert.ok(marks.errors().some((e) => e.id === `qualite:${RUN}`));
    writeFileSync(marksFile(), JSON.stringify({ readAt: null }));
    assert.equal(marks.recordQuality(RUN, telQuel).ok, true);
    assert.equal(marks.errors().some((e) => e.id === `qualite:${RUN}`), false);
  });

  it('run disparu : l’erreur qualite:<id> est purgée', () => {
    let present = true;
    const gone = new MarksStore({ index: { get: (id: string) => (present ? index.get(id) : undefined), list: () => index.list(), setMarks: (id: string, m: never) => index.setMarks(id, m), errors: () => [] } as never, now: () => NOW, dir: path.dirname(fixture.root) });
    writeFileSync(marksFile(), '{ pas du json');
    gone.recordQuality(RUN, telQuel);
    assert.ok(gone.errors().some((e) => e.id === `qualite:${RUN}`));
    present = false;
    assert.equal(gone.errors().some((e) => e.id === `qualite:${RUN}`), false);
  });
});

describe('MarksStore.clearQuality', () => {
  it('retire un refus quand le geste est dans la liste, en gardant les autres champs', () => {
    writeFileSync(marksFile(), JSON.stringify({ readAt: null, notifiedAt: 'x', qualite: { verdict: 'rejete', geste: 'refuser', at: AT } }));
    assert.deepEqual(marks.clearQuality(RUN, ['refuser', 'valider-revision']), { ok: true, quality: null });
    assert.deepEqual(read(), { readAt: null, notifiedAt: 'x' });
  });

  it('laisse une marque autoriser quand elle n’est pas dans la liste', () => {
    marks.recordQuality(RUN, telQuel);
    const mtime = statSync(marksFile()).mtimeMs;
    assert.deepEqual(marks.clearQuality(RUN, ['refuser', 'valider-revision']), { ok: true, quality: telQuel });
    assert.deepEqual(read().qualite, telQuel);
    assert.equal(statSync(marksFile()).mtimeMs, mtime);
  });

  it('aucune marque : rien à retirer, aucune écriture', () => {
    assert.deepEqual(marks.clearQuality(RUN, ['recette']), { ok: true, quality: null });
  });

  it('marks.json illisible : jamais écrasé, erreur qualite:<id>', () => {
    writeFileSync(marksFile(), '{ pas du json');
    assert.equal(marks.clearQuality(RUN, ['refuser']).ok, false);
    assert.equal(readFileSync(marksFile(), 'utf8'), '{ pas du json');
    assert.ok(marks.errors().some((e) => e.id === `qualite:${RUN}`));
  });
});

describe('MarksStore : aucun chemin dans les erreurs de qualité (/api/health)', () => {
  it('écriture impossible (EISDIR) : message et erreur ne portent que le code système', () => {
    writeFileSync(marksFile(), JSON.stringify({ readAt: null, qualite: { verdict: 'rejete', geste: 'refuser', at: AT } }));
    mkdirSync(`${marksFile()}.${process.pid}.qualite.tmp`);
    for (const result of [marks.recordQuality(RUN, telQuel), marks.clearQuality(RUN, ['refuser'])]) {
      assert.equal(result.ok, false);
      if (!result.ok) {
        assert.ok(!result.error.includes(fixture.runs), result.error);
        assert.match(result.error, /EISDIR|EPERM|EACCES/);
      }
    }
    const messages = marks.errors().filter((e) => e.id === `qualite:${RUN}`).map((e) => e.message);
    assert.ok(messages.length > 0);
    for (const message of messages) assert.ok(!message.includes(fixture.runs), message);
  });
});

describe('MarksStore.reportQualityError', () => {
  it('signale une mesure perdue dans errors() ; la marque écrite ensuite l’efface', () => {
    marks.reportQualityError(RUN, 'mesure de qualité non enregistrée : essai');
    assert.ok(marks.errors().some((e) => e.id === `qualite:${RUN}` && e.message.includes('essai')));
    assert.equal(marks.recordQuality(RUN, telQuel).ok, true);
    assert.equal(marks.errors().some((e) => e.id === `qualite:${RUN}`), false);
  });
});
