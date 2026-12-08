import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, afterEach, beforeEach, describe, it } from 'node:test';
import { stateDir } from '../src/runs/store.ts';
import { RunIndex } from '../src/server/index.ts';
import { MarksStore } from '../src/server/marks.ts';
import { copyRunsFixture } from './fixtures/runs/setup.ts';
import type { RunsFixture } from './fixtures/runs/setup.ts';

const OK_RUN = '20261014-100000-essai-a1b2';
const NOW = Date.parse('2026-10-15T08:00:00.000Z');

const roots: string[] = [];
let fixture: RunsFixture;
let state: string;
let index: RunIndex;

function store(now = NOW): MarksStore {
  return new MarksStore({ index, now: () => now });
}

beforeEach(() => {
  fixture = copyRunsFixture();
  roots.push(fixture.root);
  // Hermétisme : jamais le state/ de la racine.
  state = path.join(fixture.root, 'state');
  process.env.AGENTICOS_STATE_DIR = state;
  index = new RunIndex({ watch: false });
  index.start();
});

afterEach(() => {
  index.stop();
});

after(() => {
  for (const root of roots) {
    try {
      rmSync(root, { recursive: true, force: true });
    } catch {
      // EBUSY et consorts ignorés.
    }
  }
});

describe('stateDir', () => {
  it('suit AGENTICOS_STATE_DIR à chaque appel', () => {
    const other = mkdtempSync(path.join(tmpdir(), 'agenticos-state-'));
    roots.push(other);
    process.env.AGENTICOS_STATE_DIR = other;
    assert.equal(stateDir(), path.resolve(other));
    process.env.AGENTICOS_STATE_DIR = state;
    assert.equal(stateDir(), path.resolve(state));
  });
});

describe('MarksStore — runs AgenticOS', () => {
  it('écrit marks.json, met à jour IndexedRun.marks et émet updated dans le même tour', () => {
    const marks = store();
    const events: string[] = [];
    index.on('updated', (id) => events.push(id));
    const result = marks.markRun(OK_RUN, true);
    assert.deepEqual(result, { ok: true, readAt: new Date(NOW).toISOString() });
    assert.equal(index.get(OK_RUN)!.marks.readAt, new Date(NOW).toISOString());
    assert.deepEqual(events, [OK_RUN]);
    assert.notEqual(index.get(OK_RUN)!.marksStat, null);
    // Le rescan suivant ne voit aucun changement.
    events.length = 0;
    index.rescan();
    assert.deepEqual(events, []);
  });

  it('échec d’écriture : mémoire inchangée, erreur marks:<id>', () => {
    const marks = store();
    rmSync(path.join(fixture.runs, OK_RUN), { recursive: true });
    const result = marks.markRun(OK_RUN, true);
    assert.equal(result.ok, false);
    assert.equal(index.get(OK_RUN)!.marks.readAt, null);
    assert.ok(marks.errors().some((error) => error.id === `marks:${OK_RUN}`));
  });
});

describe('MarksStore — remettre non lu un run lu d’office (#217, ADR-0061)', () => {
  const marksFile = () => path.join(fixture.runs, OK_RUN, 'marks.json');
  const onDisk = () => JSON.parse(readFileSync(marksFile(), 'utf8'));
  const AT = new Date(NOW).toISOString();

  it('DELETE écrit `unreadAt` (date gardée au second DELETE) ; POST l’efface et marque lu', () => {
    const marks = store();
    assert.deepEqual(marks.markRun(OK_RUN, false, true), { ok: true, readAt: null });
    assert.deepEqual(onDisk(), { readAt: null, unreadAt: AT });
    assert.equal(index.get(OK_RUN)!.marks.unreadAt, AT);
    new MarksStore({ index, now: () => NOW + 60_000 }).markRun(OK_RUN, false, true);
    assert.deepEqual(onDisk(), { readAt: null, unreadAt: AT });
    const later = new Date(NOW + 120_000).toISOString();
    assert.deepEqual(new MarksStore({ index, now: () => NOW + 120_000 }).markRun(OK_RUN, true, true), { ok: true, readAt: later });
    assert.deepEqual(onDisk(), { readAt: later });
  });

  it('un run hors règle : DELETE d’un run non lu n’écrit toujours rien', () => {
    assert.deepEqual(store().markRun(OK_RUN, false), { ok: true, readAt: null });
    assert.equal(existsSync(marksFile()), false);
  });

  it('les autres champs de marks.json sont gardés', () => {
    writeFileSync(marksFile(), JSON.stringify({ readAt: '2026-10-12T09:00:00.000Z', notifiedAt: 'x' }));
    index.rescan();
    store().markRun(OK_RUN, false, true);
    assert.deepEqual(onDisk(), { readAt: null, notifiedAt: 'x', unreadAt: AT });
  });
});

describe('MarksStore — décision d’un run A_VALIDER (ADR-0015)', () => {
  const marksFile = () => path.join(fixture.runs, OK_RUN, 'marks.json');
  const onDisk = () => JSON.parse(readFileSync(marksFile(), 'utf8'));

  it('refus puis annulation : marks.json réécrit en gardant ses autres champs, mémoire et événements à jour', () => {
    writeFileSync(marksFile(), JSON.stringify({ readAt: '2026-10-12T09:00:00.000Z', notifiedAt: 'x' }));
    index.rescan();
    const marks = store();
    const events: string[] = [];
    index.on('updated', (id) => events.push(id));
    const refused = marks.decide(OK_RUN, true);
    assert.deepEqual(refused, { ok: true, decision: { outcome: 'refused', at: new Date(NOW).toISOString() } });
    assert.deepEqual(onDisk(), { readAt: '2026-10-12T09:00:00.000Z', notifiedAt: 'x', decision: { outcome: 'refused', at: new Date(NOW).toISOString() } });
    assert.deepEqual(index.get(OK_RUN)!.decision, { outcome: 'refused', at: new Date(NOW).toISOString() });
    assert.deepEqual(events, [OK_RUN]);

    const cancelled = marks.decide(OK_RUN, false);
    assert.deepEqual(cancelled, { ok: true, decision: null });
    assert.deepEqual(onDisk(), { readAt: '2026-10-12T09:00:00.000Z', notifiedAt: 'x', decision: null });
    assert.equal(index.get(OK_RUN)!.decision, null);
    assert.equal(index.get(OK_RUN)!.marks.readAt, '2026-10-12T09:00:00.000Z');
  });

  it('idempotent : refus déjà posé et annulation d’un run sans refus n’écrivent rien', () => {
    const marks = store();
    assert.deepEqual(marks.decide(OK_RUN, false), { ok: true, decision: null });
    assert.equal(existsSync(marksFile()), false, 'rien à annuler : aucun fichier créé');
    const first = marks.decide(OK_RUN, true);
    const mtime = statSync(marksFile()).mtimeMs;
    const later = new MarksStore({ index, now: () => NOW + 60_000 });
    const second = later.decide(OK_RUN, true);
    assert.deepEqual(second, first, 'le refus garde sa date d’origine');
    assert.equal(statSync(marksFile()).mtimeMs, mtime);
  });

  it('marks.json illisible : rien n’est écrasé, erreur marks:<id>', () => {
    writeFileSync(marksFile(), '{ pas du json');
    const marks = store();
    const result = marks.decide(OK_RUN, true);
    assert.equal(result.ok, false);
    assert.equal(readFileSync(marksFile(), 'utf8'), '{ pas du json');
    assert.ok(marks.errors().some((error) => error.id === `marks:${OK_RUN}`));
  });

  it('un refus mal formé sur disque n’est pas un refus : POST le réécrit, DELETE l’efface', () => {
    writeFileSync(marksFile(), JSON.stringify({ readAt: null, decision: { outcome: 'autre', at: 'hier' } }));
    index.rescan();
    const marks = store();
    assert.equal(index.get(OK_RUN)!.decision, null);
    assert.deepEqual(marks.decide(OK_RUN, false), { ok: true, decision: null });
    assert.equal(onDisk().decision, null);
  });

  it('échec d’écriture : mémoire inchangée, erreur marks:<id>', () => {
    const marks = store();
    rmSync(path.join(fixture.runs, OK_RUN), { recursive: true });
    const result = marks.decide(OK_RUN, true);
    assert.equal(result.ok, false);
    assert.equal(index.get(OK_RUN)!.decision ?? null, null);
    assert.ok(marks.errors().some((error) => error.id === `marks:${OK_RUN}`));
  });
});
