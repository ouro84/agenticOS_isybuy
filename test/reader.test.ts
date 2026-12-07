// Lecture de `runs/` (#188) : un meta.json normalisé (BOM retiré), la décision de marks.json lue d'une seule façon, et le
// balayage de `runs/` avec la politique d'échec choisie par l'appelant (échec fermé, run sauté, comptage busy/corrupt).

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import {
  BUSY_RETRIES, closedReason, FAIL_CLOSED, listRuns, readDecision, readJsonFile, readMetaFile, runIdTime, RunsSnapshot, scanRuns,
  SKIP_UNREADABLE,
} from '../src/runs/reader.ts';
import type { ReadPolicy } from '../src/runs/reader.ts';

let root: string;

const meta = (id: string, over: Record<string, unknown> = {}) => ({
  schemaVersion: 1, id, actionId: 'spec', provider: 'Test', runner: 'claude', status: 'OK', cause: null, params: {},
  createdAt: '2026-12-01T10:00:00.000Z', action: { id: 'spec' }, ...over,
});

function runDir(dir: string, name: string, content: unknown): void {
  mkdirSync(path.join(dir, name), { recursive: true });
  writeFileSync(path.join(dir, name, 'meta.json'), typeof content === 'string' ? content : JSON.stringify(content), 'utf8');
}

const COUNT: ReadPolicy = { retryBusy: true, unreadable: 'count', corrupt: 'count', idMatchesFolder: false };

before(() => {
  root = mkdtempSync(path.join(tmpdir(), 'agenticos-reader-'));
});
after(() => rmSync(root, { recursive: true, force: true }));

describe('readMetaFile et readJsonFile', () => {
  it('BOM retiré, meta normalisé ; absent, invalide ou incomplet → null', () => {
    const dir = path.join(root, 'meta');
    runDir(dir, 'bom', `﻿${JSON.stringify(meta('bom'))}`);
    runDir(dir, 'json', '{ pas du json');
    runDir(dir, 'incomplet', { id: 'incomplet' });
    assert.equal(readMetaFile(path.join(dir, 'bom', 'meta.json'))?.id, 'bom');
    assert.equal(readMetaFile(path.join(dir, 'json', 'meta.json')), null);
    assert.equal(readMetaFile(path.join(dir, 'incomplet', 'meta.json')), null);
    assert.equal(readMetaFile(path.join(dir, 'absent', 'meta.json')), null);
  });

  it('readJsonFile : absent ≠ illisible', () => {
    const dir = path.join(root, 'json');
    runDir(dir, 'ok', '﻿{"a":1}');
    runDir(dir, 'ko', '{');
    mkdirSync(path.join(dir, 'dossier', 'meta.json'), { recursive: true });
    assert.deepEqual(readJsonFile(path.join(dir, 'ok', 'meta.json')), { ok: true, value: { a: 1 } });
    assert.deepEqual(readJsonFile(path.join(dir, 'absent', 'meta.json')), { ok: false, missing: true });
    assert.deepEqual(readJsonFile(path.join(dir, 'ko', 'meta.json')), { ok: false, missing: false, error: 'contenu invalide' });
    assert.deepEqual(readJsonFile(path.join(dir, 'dossier', 'meta.json')), { ok: false, missing: false, error: 'EISDIR' });
  });
});

describe('readDecision', () => {
  it('une seule lecture : objet présent, refus daté ou non, marque datée', () => {
    assert.deepEqual(readDecision(undefined), { present: false, refused: false, mark: null });
    assert.deepEqual(readDecision(['refused']), { present: false, refused: false, mark: null });
    assert.deepEqual(readDecision({ outcome: 'classe' }), { present: true, refused: false, mark: null });
    assert.deepEqual(readDecision({ outcome: 'refused' }), { present: true, refused: true, mark: null });
    assert.deepEqual(readDecision({ outcome: 'refused', at: 'hier' }), { present: true, refused: true, mark: null });
    assert.deepEqual(readDecision({ outcome: 'accepted', at: '2026-12-01T10:00:00.000Z' }), {
      present: true, refused: false, mark: { outcome: 'accepted', at: '2026-12-01T10:00:00.000Z' },
    });
    assert.deepEqual(readDecision({ outcome: 'refused', at: '2026-12-01T10:00:00+01:00' }).mark, { outcome: 'refused', at: '2026-12-01T10:00:00+01:00' });
  });
});

describe('listRuns', () => {
  it('filtres : forme, action, fenêtre par date d’id, dossiers seulement, tri', () => {
    const dir = path.join(root, 'list');
    for (const name of ['20261201-100000-spec-aaaa', '20261130-090000-spec-bbbb', '20261201-110000-autre-cccc', 'pas-un-id']) runDir(dir, name, meta(name));
    writeFileSync(path.join(dir, '20261201-120000-spec-ffff'), 'fichier', 'utf8');
    const since = runIdTime('20261201-000000-x-0000')!;
    const all = listRuns({ dir, actionId: 'spec', sorted: true, listError: 'fail' });
    assert.deepEqual(all, { ok: true, names: ['20261130-090000-spec-bbbb', '20261201-100000-spec-aaaa', '20261201-120000-spec-ffff'] });
    assert.deepEqual(listRuns({ dir, actionId: 'spec', directoriesOnly: true, since, listError: 'fail' }), { ok: true, names: ['20261201-100000-spec-aaaa'] });
  });

  it('dossier absent : vide quelle que soit la politique ; illisible : vide, échec ou exception', () => {
    const absent = path.join(root, 'absent');
    for (const listError of ['empty', 'fail', 'throw'] as const) assert.deepEqual(listRuns({ dir: absent, listError }), { ok: true, names: [] });
    const file = path.join(root, 'fichier-runs');
    writeFileSync(file, 'x', 'utf8');
    assert.deepEqual(listRuns({ dir: file, listError: 'empty' }), { ok: true, names: [] });
    assert.deepEqual(listRuns({ dir: file, listError: 'fail' }), { ok: false, code: 'ENOTDIR' });
    assert.throws(() => listRuns({ dir: file, listError: 'throw' }), { code: 'ENOTDIR' });
  });
});

describe('scanRuns : politique d’échec de l’appelant', () => {
  const dir = () => path.join(root, 'scan');
  before(() => {
    runDir(dir(), '20261201-100000-spec-aaaa', meta('20261201-100000-spec-aaaa'));
    runDir(dir(), '20261201-110000-spec-bbbb', `﻿${JSON.stringify(meta('20261201-110000-spec-bbbb'))}`);
    mkdirSync(path.join(dir(), '20261201-120000-spec-cccc'), { recursive: true });
  });

  it('tout lisible (BOM compris), dossier sans meta.json sauté', () => {
    for (const policy of [FAIL_CLOSED, SKIP_UNREADABLE, COUNT]) {
      const scan = scanRuns({ dir: dir(), sorted: true, listError: 'fail', policy });
      assert.equal(scan.ok, true);
      if (scan.ok) assert.deepEqual(scan.runs.map((run) => run.name), ['20261201-100000-spec-aaaa', '20261201-110000-spec-bbbb']);
    }
  });

  it('id ≠ dossier : corrompu si l’id du dossier fait foi, lu sinon', () => {
    const local = path.join(root, 'id');
    runDir(local, '20261201-100000-spec-aaaa', meta('20261201-100000-spec-zzzz'));
    assert.deepEqual(scanRuns({ dir: local, listError: 'fail', policy: FAIL_CLOSED }), {
      ok: false, failure: { kind: 'corrupt', name: '20261201-100000-spec-aaaa', detail: 'forme invalide' },
    });
    const skipped = scanRuns({ dir: local, listError: 'fail', policy: SKIP_UNREADABLE });
    assert.equal(skipped.ok && skipped.runs.length, 0);
    const counted = scanRuns({ dir: local, listError: 'fail', policy: COUNT });
    assert.equal(counted.ok && counted.runs[0].meta.id, '20261201-100000-spec-zzzz');
  });

  it('JSON invalide : « contenu invalide » en échec fermé, compté corrupt, ou sauté', () => {
    const local = path.join(root, 'json-ko');
    runDir(local, '20261201-100000-spec-aaaa', '{');
    runDir(local, '20261201-110000-spec-bbbb', { id: '20261201-110000-spec-bbbb' });
    const closed = scanRuns({ dir: local, sorted: true, listError: 'fail', policy: FAIL_CLOSED });
    assert.equal(!closed.ok && closedReason(closed.failure, ''), 'meta.json de 20261201-100000-spec-aaaa (contenu invalide)');
    const counted = scanRuns({ dir: local, listError: 'fail', policy: COUNT });
    assert.equal(counted.ok && counted.corrupt, 2);
    const skipped = scanRuns({ dir: local, listError: 'fail', policy: SKIP_UNREADABLE });
    assert.deepEqual(skipped, { ok: true, runs: [], corrupt: 0, busy: [] });
  });

  it('lecture tenue : relancée 3 fois, puis échec, run sauté ou compté busy', () => {
    const calls = new Map<string, number>();
    const busyName = '20261201-100000-spec-aaaa';
    const read = (file: string) => {
      const name = path.basename(path.dirname(file));
      calls.set(name, (calls.get(name) ?? 0) + 1);
      if (name === busyName) throw Object.assign(new Error('tenu'), { code: 'EBUSY' });
      return readFileSync(file, 'utf8');
    };
    const closed = scanRuns({ dir: dir(), sorted: true, listError: 'fail', policy: FAIL_CLOSED, readFile: read });
    assert.equal(!closed.ok && closedReason(closed.failure, ''), `meta.json de ${busyName} (EBUSY)`);
    assert.equal(calls.get(busyName), BUSY_RETRIES + 1);
    calls.clear();
    const counted = scanRuns({ dir: dir(), listError: 'fail', policy: COUNT, readFile: read });
    assert.deepEqual(counted.ok && counted.busy, [{ id: busyName, code: 'EBUSY' }]);
    calls.clear();
    const skipped = scanRuns({ dir: dir(), listError: 'fail', policy: SKIP_UNREADABLE, readFile: read });
    assert.equal(skipped.ok && skipped.runs.length, 1);
    assert.equal(calls.get(busyName), 1, 'sans relance');
  });

  it('plafond avant toute lecture, dossier illisible en échec fermé', () => {
    let reads = 0;
    const capped = scanRuns({ dir: dir(), listError: 'fail', max: 2, policy: FAIL_CLOSED, readFile: () => String(++reads) });
    assert.deepEqual(capped, { ok: false, failure: { kind: 'cap', count: 3 } });
    assert.equal(reads, 0);
    assert.equal(closedReason({ kind: 'cap', count: 3 }, 'plus de 2 runs'), 'plus de 2 runs');
    const file = path.join(root, 'fichier-scan');
    writeFileSync(file, 'x', 'utf8');
    const listed = scanRuns({ dir: file, listError: 'fail', policy: FAIL_CLOSED });
    assert.equal(!listed.ok && closedReason(listed.failure, ''), 'dossier des runs (ENOTDIR)');
  });
});

describe('RunsSnapshot : un instantané par section critique (#189)', () => {
  const NOW = new Date(2026, 11, 2, 12, 0, 0).getTime();
  const ids = ['20261202-100000-spec-aaaa', '20261202-110000-spec-bbbb', '20261202-113000-autre-cccc'];
  const dir = () => path.join(root, 'instantane');
  before(() => {
    for (const id of ids) runDir(dir(), id, meta(id, { actionId: id.slice(16, -5), createdAt: new Date(NOW - 3_600_000).toISOString() }));
  });

  function counting() {
    const reads = new Map<string, number>();
    const readFile = (file: string) => {
      const name = path.basename(path.dirname(file));
      reads.set(name, (reads.get(name) ?? 0) + 1);
      return readFileSync(file, 'utf8');
    };
    return { reads, readFile };
  }

  it('toutes les gardes d’une section lisent chaque meta.json une fois, sur un seul readdir', async () => {
    const { collectTriggerRuns } = await import('../src/runs/triggers.ts');
    const { findImported } = await import('../src/cloud/depot.ts');
    const { scanRecentRuns } = await import('../src/runs/queue.ts');
    const { collectAutoContext } = await import('../src/runs/auto.ts');
    const { sweepAuthorizedSuites } = await import('../src/runs/authorize.ts');
    const { readSendViewsFromFiles } = await import('../src/runs/send-guard.ts');
    const { reads, readFile } = counting();
    const runs = new RunsSnapshot(dir(), readFile);
    // Un run créé après l'instantané n'est vu par aucune garde de la section.
    runDir(dir(), '20261202-115900-spec-dddd', meta('20261202-115900-spec-dddd'));
    try {
      assert.equal(collectTriggerRuns(NOW, 'ignoré', runs).runs.length, 3);
      assert.deepEqual(findImported(NOW, 'spec', 'depot:x', 'ignoré', runs), { duplicateOf: null, unreadable: null });
      assert.equal(scanRecentRuns(NOW, { snapshot: runs }).metas.length, 3);
      assert.equal(collectAutoContext({ id: ids[1], actionId: 'spec' }, NOW, 'ignoré', runs).unreadable, null);
      assert.deepEqual(sweepAuthorizedSuites({ id: ids[0], actionId: 'spec', createdAt: new Date(NOW).toISOString() }, { snapshot: runs }), { ok: true, suites: [] });
      assert.deepEqual(readSendViewsFromFiles(dir(), ids[0], { snapshot: runs }), []);
      assert.deepEqual([...reads.entries()].sort(), ids.map((id) => [id, 1]));
    } finally {
      rmSync(path.join(dir(), '20261202-115900-spec-dddd'), { recursive: true, force: true });
    }
  });

  it('forget : un meta.json réécrit dans la section est relu', () => {
    const { reads, readFile } = counting();
    const runs = new RunsSnapshot(dir(), readFile);
    const scan = () => scanRuns({ snapshot: runs, listError: 'fail', policy: FAIL_CLOSED });
    scan();
    runs.forget(ids[0]);
    scan();
    assert.equal(reads.get(ids[0]), 2);
    assert.equal(reads.get(ids[1]), 1);
  });

  it('lecture tenue : un appelant sans relance la voit refusée, un appelant qui relance reprend les tentatives', () => {
    let attempts = 0;
    const runs = new RunsSnapshot(dir(), (file) => {
      if (path.basename(path.dirname(file)) === ids[0] && ++attempts < 3) throw Object.assign(new Error('tenu'), { code: 'EBUSY' });
      return readFileSync(file, 'utf8');
    });
    const skipped = scanRuns({ snapshot: runs, listError: 'fail', policy: SKIP_UNREADABLE });
    assert.equal(skipped.ok && skipped.runs.some((run) => run.name === ids[0]), false);
    assert.equal(attempts, 1);
    const closed = scanRuns({ snapshot: runs, listError: 'fail', policy: FAIL_CLOSED });
    assert.equal(closed.ok && closed.runs.some((run) => run.name === ids[0]), true);
    assert.equal(attempts, 3);
  });

  it('readdir en échec : chaque appelant garde sa politique', () => {
    const file = path.join(root, 'fichier-instantane');
    writeFileSync(file, 'x', 'utf8');
    const runs = new RunsSnapshot(file);
    assert.deepEqual(listRuns({ snapshot: runs, listError: 'empty' }), { ok: true, names: [] });
    assert.deepEqual(listRuns({ snapshot: runs, listError: 'fail' }), { ok: false, code: 'ENOTDIR' });
    assert.throws(() => listRuns({ snapshot: runs, listError: 'throw' }), { code: 'ENOTDIR' });
  });
});
