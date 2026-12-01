// Forme et lecture défensive des pièces choisies au lancement (#133, ADR-0045).
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { describe, it } from 'node:test';
import { createRun, normalizeMeta } from '../src/runs/store.ts';
import { isPieceShape, MAX_PIECES, readPieces } from '../src/subjects/pieces.ts';
import type { Action } from '../src/registry/schema.ts';

describe('isPieceShape', () => {
  it('accepte pj:<nom> et lien:<url http(s)>', () => {
    assert.equal(MAX_PIECES, 50);
    for (const entry of ['pj:cahier.pdf', 'pj:mon rapport (v2).docx', 'lien:https://a.example/x?y=1#z', 'lien:http://a.example/']) {
      assert.equal(isPieceShape(entry), true, entry);
    }
  });
  it('refuse chemin, jeu de contrôles, autre protocole, URL à espace, préfixe inconnu, non-texte', () => {
    const bad = [
      '', 'pj:', 'pj:.', 'pj:..', 'pj:../x', 'pj:..\\x', 'pj:a/b', 'pj:a\nb', 'pj:a\u202eb', 'lien:', 'lien:javascript:alert(1)', 'lien:file:///c:/x',
      'lien:ftp://a.example/', 'lien:https://a.example/ x', 'lien:not a url', 'autre:x', 'a.pdf', `pj:${'n'.repeat(3000)}`,
    ];
    for (const entry of bad) assert.equal(isPieceShape(entry), false, JSON.stringify(entry.slice(0, 40)));
    for (const entry of [null, undefined, 3, {}, ['pj:a']]) assert.equal(isPieceShape(entry), false);
  });
});

describe('readPieces', () => {
  it('non-liste : liste vide ; entrées hors forme et doublons écartés ; 50 au plus', () => {
    assert.deepEqual(readPieces(undefined), []);
    assert.deepEqual(readPieces('pj:a'), []);
    assert.deepEqual(readPieces({ 0: 'pj:a' }), []);
    assert.deepEqual(readPieces(['pj:a', 'pj:a', 'x', 3, 'lien:https://a.example/']), ['pj:a', 'lien:https://a.example/']);
    assert.equal(readPieces(Array.from({ length: 80 }, (_, i) => `pj:f${i}`)).length, 50);
  });
});

describe('meta.json : subjectPieces', () => {
  it('normalizeMeta relit une liste revérifiée ; clé absente : clé absente', () => {
    const base = { schemaVersion: 1, id: 'r', actionId: 'a', status: 'OK', createdAt: '2026-12-01T10:00:00.000Z' };
    assert.equal(Object.hasOwn(normalizeMeta({ ...base })!, 'subjectPieces'), false);
    assert.deepEqual(normalizeMeta({ ...base, subjectPieces: ['pj:a', '..\\x', 7] })!.subjectPieces, ['pj:a']);
    assert.deepEqual(normalizeMeta({ ...base, subjectPieces: 'pj:a' })!.subjectPieces, []);
  });
  it('createRun écrit subjectPieces seulement s’il n’est pas vide', () => {
    const action = { id: 'a', label: 'A', provider: 'P', runner: 'claude', cwd: '.', params: [], timeoutMs: 1000, allowedTools: [], outputs: [], prompt: 'x', source: { file: 'f', line: 1 } } as unknown as Action;
    const invocation = { argv: [], cwd: '.', detached: true };
    const previous = process.env.AGENTICOS_RUNS_DIR;
    const dir = `${process.env.TEMP ?? process.env.TMPDIR ?? '.'}/agenticos-pieces-${process.pid}`;
    process.env.AGENTICOS_RUNS_DIR = dir;
    try {
      const empty = createRun(action, {}, invocation, { subjectId: 's1', subjectPieces: [] });
      assert.equal(Object.hasOwn(empty, 'subjectPieces'), false);
      const full = createRun(action, {}, invocation, { subjectId: 's1', subjectPieces: ['pj:a.pdf'] });
      assert.deepEqual(full.subjectPieces, ['pj:a.pdf']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
      if (previous === undefined) delete process.env.AGENTICOS_RUNS_DIR;
      else process.env.AGENTICOS_RUNS_DIR = previous;
    }
  });
});
