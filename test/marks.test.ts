import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, afterEach, beforeEach, describe, it } from 'node:test';
import type { LegacyEntry } from '../src/providers/agentpo-journal.ts';
import { stateDir } from '../src/runs/store.ts';
import { RunIndex } from '../src/server/index.ts';
import { legacyKey, MarksStore } from '../src/server/marks.ts';
import { copyRunsFixture } from './fixtures/runs/setup.ts';
import type { RunsFixture } from './fixtures/runs/setup.ts';

const OK_RUN = '20261014-100000-essai-a1b2';
const NOW = Date.parse('2026-10-15T08:00:00.000Z');
const FIRST = '2026-10-10T00:00:00.000Z';

const roots: string[] = [];
let fixture: RunsFixture;
let state: string;
let index: RunIndex;

const entry = (at: string, endedAt: string | null = at, status = 'OK'): LegacyEntry => ({
  id: `legacy:${at}|hygiene|${endedAt === null ? 'DEBUT' : status}`,
  legacy: true, provider: 'AgentPO', routine: 'hygiene', rawStatus: status, actionId: 'audit-hygiene', actionKnown: true,
  status: 'OK', cause: null, startedAt: new Date(at).toISOString(), endedAt: endedAt === null ? null : new Date(endedAt).toISOString(),
  durationMs: null, reportPath: null,
});
const OLD = entry('2026-10-02T12:08:35Z');
const NEW = entry('2026-10-13T14:31:13Z');
const OLD_DEBUT = entry('2026-10-09T09:22:54Z', null);

const stateFile = (name: string) => path.join(state, name);
const writeState = (name: string, value: unknown) => writeFileSync(stateFile(name), typeof value === 'string' ? value : JSON.stringify(value));
const readState = (name: string) => JSON.parse(readFileSync(stateFile(name), 'utf8'));

function store(now = NOW): MarksStore {
  const marks = new MarksStore({ index, now: () => now });
  marks.start();
  return marks;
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

describe('MarksStore — state/server.json', () => {
  it('premier démarrage : créé à now(), sans avertissement, puis jamais réécrit', () => {
    const marks = store();
    assert.deepEqual(readState('server.json'), { firstStartedAt: new Date(NOW).toISOString() });
    assert.equal(marks.firstStartedAt, new Date(NOW).toISOString());
    assert.deepEqual(marks.warnings(), []);
    const mtime = statSync(stateFile('server.json')).mtimeMs;
    const again = store(NOW + 86_400_000);
    again.rescan();
    assert.equal(again.firstStartedAt, new Date(NOW).toISOString());
    assert.equal(statSync(stateFile('server.json')).mtimeMs, mtime);
  });

  for (const [label, prepare] of [
    ['JSON invalide', () => writeState('server.json', '{ pas du json')],
    ['firstStartedAt non ISO', () => writeState('server.json', { firstStartedAt: '15/10/2026' })],
    ['firstStartedAt absent', () => writeState('server.json', {})],
    ['illisible (dossier)', () => mkdirSync(stateFile('server.json'))],
  ] as const) {
    it(`illisible (${label}) : jamais réécrit, aucune lecture implicite, erreur courante`, () => {
      mkdirSync(state, { recursive: true });
      prepare();
      const before = statSync(stateFile('server.json')).mtimeMs;
      const marks = store();
      assert.equal(marks.firstStartedAt, null);
      assert.equal(marks.legacyReadAt(OLD), null);
      assert.ok(marks.errors().some((error) => error.id === 'state:server'));
      marks.rescan();
      assert.equal(statSync(stateFile('server.json')).mtimeMs, before, 'jamais réécrit');
    });
  }

  it('relu au rescan une fois redevenu lisible', () => {
    mkdirSync(state, { recursive: true });
    writeState('server.json', '{');
    const marks = store();
    assert.equal(marks.firstStartedAt, null);
    writeState('server.json', { firstStartedAt: FIRST });
    marks.rescan();
    assert.equal(marks.firstStartedAt, FIRST);
    assert.ok(!marks.errors().some((error) => error.id === 'state:server'));
    assert.equal(marks.legacyReadAt(OLD), FIRST);
  });

  it('perdu alors qu’un marks.json existe : recréé au plus ancien readAt, avec avertissement', () => {
    writeFileSync(path.join(fixture.runs, OK_RUN, 'marks.json'), JSON.stringify({ readAt: '2026-10-12T09:00:00.000Z' }));
    index.rescan();
    mkdirSync(state, { recursive: true });
    writeState('legacy-marks.json', { [legacyKey(NEW)]: { readAt: '2026-10-14T09:00:00.000Z' } });
    const marks = store();
    assert.deepEqual(readState('server.json'), { firstStartedAt: '2026-10-12T09:00:00.000Z' });
    assert.equal(marks.warnings().length, 1);
    assert.match(marks.warnings()[0], /state\/server\.json recréé/);
  });
});

describe('MarksStore — marques existantes illisibles', () => {
  it('legacy-marks.json invalide et server.json absent : aucun server.json, création différée au rescan', () => {
    mkdirSync(state, { recursive: true });
    writeState('legacy-marks.json', '{ pas du json');
    const marks = store();
    assert.equal(existsSync(stateFile('server.json')), false);
    assert.equal(marks.firstStartedAt, null);
    assert.ok(marks.errors().some((error) => error.id === 'state:server' && /création différée/.test(error.message)));
    marks.rescan();
    assert.equal(existsSync(stateFile('server.json')), false, 'toujours illisible');

    writeState('legacy-marks.json', { [legacyKey(NEW)]: { readAt: '2026-10-14T09:00:00.000Z' } });
    marks.rescan();
    assert.deepEqual(readState('server.json'), { firstStartedAt: '2026-10-14T09:00:00.000Z' });
    assert.equal(marks.firstStartedAt, '2026-10-14T09:00:00.000Z');
    assert.equal(marks.warnings().length, 1);
    assert.ok(!marks.errors().some((error) => error.id === 'state:server'));
  });

  it('marks.json de run illisible et server.json absent : création différée jusqu’à sa réparation', () => {
    const file = path.join(fixture.runs, OK_RUN, 'marks.json');
    writeFileSync(file, '{ cassé');
    index.rescan();
    const marks = store();
    assert.equal(existsSync(stateFile('server.json')), false);
    assert.ok(marks.errors().some((error) => error.id === 'state:server'));

    writeFileSync(file, JSON.stringify({ readAt: '2026-10-12T09:00:00.000Z' }));
    index.rescan();
    marks.rescan();
    assert.deepEqual(readState('server.json'), { firstStartedAt: '2026-10-12T09:00:00.000Z' });
    assert.equal(marks.warnings().length, 1);
  });
});

describe('MarksStore — entrées héritées', () => {
  it('relecture illisible avec une Map valide en mémoire : Map gardée, 503, marques explicites servies', () => {
    mkdirSync(state, { recursive: true });
    writeState('server.json', { firstStartedAt: FIRST });
    writeState('legacy-marks.json', { [legacyKey(OLD)]: { readAt: null } });
    const marks = store();
    assert.equal(marks.legacyReadAt(OLD), null, 'marque explicite null contre la règle implicite');
    writeState('legacy-marks.json', '{ cassé');
    const refused = marks.markLegacy(NEW, true);
    assert.equal(refused.ok, false);
    assert.equal(marks.readOnlyLegacy, true);
    assert.equal(marks.legacyReadAt(OLD), null, 'la Map valide reste servie');
    assert.equal(readFileSync(stateFile('legacy-marks.json'), 'utf8'), '{ cassé');
  });


  it('règle : marque explicite (null comprise) > endedAt ?? startedAt < firstStartedAt > null', () => {
    mkdirSync(state, { recursive: true });
    writeState('server.json', { firstStartedAt: FIRST });
    const marks = store();
    assert.equal(marks.legacyReadAt(OLD), FIRST);
    assert.equal(marks.legacyReadAt(OLD_DEBUT), FIRST, 'DEBUT orphelin : startedAt');
    assert.equal(marks.legacyReadAt(NEW), null);

    assert.deepEqual(marks.markLegacy(OLD, false), { ok: true, readAt: null });
    assert.deepEqual(readState('legacy-marks.json'), { [legacyKey(OLD)]: { readAt: null } });
    assert.equal(marks.legacyReadAt(OLD), null, 'la marque nulle explicite l’emporte');

    assert.deepEqual(marks.markLegacy(NEW, true), { ok: true, readAt: new Date(NOW).toISOString() });
    assert.equal(marks.legacyReadAt(NEW), new Date(NOW).toISOString());
    assert.deepEqual(Object.keys(readState('legacy-marks.json')).sort(), [legacyKey(OLD), legacyKey(NEW)].sort());
  });

  it('idempotence sans écriture : POST implicite ou déjà lu, DELETE déjà non lu', () => {
    mkdirSync(state, { recursive: true });
    writeState('server.json', { firstStartedAt: FIRST });
    const marks = store();
    assert.deepEqual(marks.markLegacy(OLD, true), { ok: true, readAt: FIRST });
    assert.deepEqual(marks.markLegacy(NEW, false), { ok: true, readAt: null });
    assert.equal(existsSync(stateFile('legacy-marks.json')), false);
  });

  it('legacy-marks.json illisible : vide, 503 sans écrire, relu au rescan puis inscriptible', () => {
    mkdirSync(state, { recursive: true });
    writeState('server.json', { firstStartedAt: FIRST });
    writeState('legacy-marks.json', '[1, 2]');
    const marks = store();
    assert.equal(marks.readOnlyLegacy, true);
    assert.equal(marks.legacyReadAt(NEW), null);
    assert.ok(marks.errors().some((error) => error.id === 'state:legacy-marks'));
    const refused = marks.markLegacy(NEW, true);
    assert.equal(refused.ok, false);
    assert.equal(readFileSync(stateFile('legacy-marks.json'), 'utf8'), '[1, 2]');

    writeState('legacy-marks.json', { [legacyKey(NEW)]: { readAt: '2026-10-14T00:00:00.000Z', decision: 'x' } });
    marks.rescan();
    assert.equal(marks.readOnlyLegacy, false);
    assert.equal(marks.legacyReadAt(NEW), '2026-10-14T00:00:00.000Z');
    assert.ok(!marks.errors().some((error) => error.id === 'state:legacy-marks'));
    assert.deepEqual(marks.markLegacy(NEW, false), { ok: true, readAt: null });
    assert.deepEqual(readState('legacy-marks.json'), { [legacyKey(NEW)]: { readAt: null, decision: 'x' } }, 'champ inconnu conservé');
  });

  it('écriture impossible : erreur, mémoire inchangée', () => {
    mkdirSync(state, { recursive: true });
    writeState('server.json', { firstStartedAt: FIRST });
    const marks = store();
    mkdirSync(stateFile(`legacy-marks.json.${process.pid}.tmp`));
    assert.equal(marks.markLegacy(NEW, true).ok, false);
    assert.equal(marks.legacyReadAt(NEW), null);
    assert.ok(marks.errors().some((error) => error.id === 'state:legacy-marks'));
    rmSync(stateFile(`legacy-marks.json.${process.pid}.tmp`), { recursive: true });
    assert.equal(marks.markLegacy(NEW, true).ok, true);
    assert.ok(!marks.errors().some((error) => error.id === 'state:legacy-marks'));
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
    later.start();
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
