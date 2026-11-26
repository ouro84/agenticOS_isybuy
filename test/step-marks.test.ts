// Marques d'étape (ADR-0032, issue #39) : lecture, validation et sérialisation d'etapes.json.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { MAX_STEP_MARKS, MAX_STEP_MARKS_BYTES, parseStepMarks, readStepMarks, serializeStepMarks, STEP_MARKS_FILE } from '../src/subjects/marks.ts';

let root: string;
let counter = 0;
before(() => {
  root = mkdtempSync(path.join(tmpdir(), 'agenticos-marks-'));
});
after(() => rmSync(root, { recursive: true, force: true }));

const freshDir = () => {
  const dir = path.join(root, `d${++counter}`);
  mkdirSync(dir, { recursive: true });
  return dir;
};
const put = (dir: string, id: string, content: string | Buffer) => {
  mkdirSync(path.join(dir, id), { recursive: true });
  writeFileSync(path.join(dir, id, STEP_MARKS_FILE), content);
};
const doc = (marks: unknown, schemaVersion: unknown = 1) => JSON.stringify({ schemaVersion, marks });
const AT = '2026-11-26T10:00:00.000Z';

describe('parseStepMarks', () => {
  it('forme valide, BOM accepté', () => {
    const text = doc({ spec: { state: 'fait', at: AT }, release: { state: 'sans-objet', at: AT } });
    assert.deepEqual(parseStepMarks(text), { ok: true, marks: { spec: { state: 'fait', at: AT }, release: { state: 'sans-objet', at: AT } }, warnings: [] });
    assert.equal(parseStepMarks('\uFEFF' + text).ok, true);
  });

  it('schemaVersion 2, racine ou marks mal formés, JSON illisible : ok false', () => {
    for (const text of [doc({}, 2), doc({}, '1'), doc([]), doc(null), '[]', '{', JSON.stringify({ marks: {} })]) {
      assert.equal(parseStepMarks(text).ok, false, text);
    }
  });

  it('état inconnu, date illisible, clé hors motif, entrée non objet : ignorés avec un avertissement chacun', () => {
    const read = parseStepMarks(doc({
      bon: { state: 'fait', at: AT },
      inconnu: { state: 'termine', at: AT },
      date: { state: 'fait', at: 'hier' },
      sansdate: { state: 'fait' },
      'Mauvaise Clé': { state: 'fait', at: AT },
      texte: 'fait',
    }));
    assert.ok(read.ok);
    assert.deepEqual(Object.keys(read.marks), ['bon']);
    assert.equal(read.warnings.length, 5);
  });

  it('at doit être une date ISO complète : "2026" et une date en toutes lettres sont ignorées', () => {
    const read = parseStepMarks(doc({ a: { state: 'fait', at: '2026' }, b: { state: 'fait', at: 'Nov 5 2026' }, c: { state: 'fait', at: '2026-11-26' }, d: { state: 'fait', at: '2026-11-26T10:00:00+01:00' } }));
    assert.ok(read.ok);
    assert.deepEqual(Object.keys(read.marks), ['d']);
    assert.equal(read.warnings.length, 3);
  });

  it('101 entrées : ok false ; 100 : ok', () => {
    const many = (count: number) => Object.fromEntries(Array.from({ length: count }, (_, i) => [`e${i}`, { state: 'fait', at: AT }]));
    assert.equal(parseStepMarks(doc(many(MAX_STEP_MARKS + 1))).ok, false);
    const hundred = parseStepMarks(doc(many(MAX_STEP_MARKS)));
    assert.ok(hundred.ok);
    assert.equal(Object.keys(hundred.marks).length, MAX_STEP_MARKS);
  });

  it('plus de 16 Ko : ok false', () => {
    assert.equal(parseStepMarks(doc({}) + ' '.repeat(MAX_STEP_MARKS_BYTES)).ok, false);
  });
});

describe('serializeStepMarks', () => {
  it('clés triées, saut de ligne final, aller-retour sans perte', () => {
    const marks = { zeta: { state: 'fait' as const, at: AT }, alpha: { state: 'sans-objet' as const, at: AT } };
    const text = serializeStepMarks(marks);
    assert.ok(text.endsWith('}\n'));
    assert.ok(text.indexOf('"alpha"') < text.indexOf('"zeta"'));
    assert.equal(JSON.parse(text).schemaVersion, 1);
    assert.deepEqual(parseStepMarks(text), { ok: true, marks, warnings: [] });
  });
});

describe('readStepMarks', () => {
  it('fichier ou dossier absent : aucune marque', () => {
    const dir = freshDir();
    assert.deepEqual(readStepMarks('absent', dir), { ok: true, marks: {}, warnings: [] });
    mkdirSync(path.join(dir, 'vide'));
    assert.deepEqual(readStepMarks('vide', dir), { ok: true, marks: {}, warnings: [] });
  });

  it('lit un fichier valide', () => {
    const dir = freshDir();
    put(dir, 's', doc({ spec: { state: 'fait', at: AT } }));
    assert.deepEqual(readStepMarks('s', dir), { ok: true, marks: { spec: { state: 'fait', at: AT } }, warnings: [] });
  });

  it('id hors motif : ok false', () => {
    assert.equal(readStepMarks('../x', freshDir()).ok, false);
  });

  it('UTF-16 refusé avec un message, UTF-8 invalide refusé', () => {
    const dir = freshDir();
    put(dir, 'u16', Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(doc({}), 'utf16le')]));
    const utf16 = readStepMarks('u16', dir);
    assert.ok(!utf16.ok);
    assert.match(utf16.error, /UTF-16/);
    put(dir, 'bad', Buffer.from([0x7b, 0xc3, 0x28, 0x7d]));
    assert.equal(readStepMarks('bad', dir).ok, false);
  });

  it('taille bornée avant lecture', () => {
    const dir = freshDir();
    put(dir, 'gros', doc({}) + ' '.repeat(MAX_STEP_MARKS_BYTES + 1));
    const read = readStepMarks('gros', dir);
    assert.ok(!read.ok);
    assert.match(read.error, /trop grand/);
  });

  it('fichier ou dossier lien symbolique refusé', (t) => {
    const dir = freshDir();
    mkdirSync(path.join(dir, 'l'));
    const target = path.join(dir, 'cible.json');
    writeFileSync(target, doc({}));
    try {
      symlinkSync(target, path.join(dir, 'l', STEP_MARKS_FILE));
    } catch {
      t.skip('lien symbolique non permis sur ce poste');
      return;
    }
    const file = readStepMarks('l', dir);
    assert.ok(!file.ok);
    assert.match(file.error, /lien refusé/);
    mkdirSync(path.join(dir, 'vrai'));
    symlinkSync(path.join(dir, 'vrai'), path.join(dir, 'lien'), 'junction');
    const folder = readStepMarks('lien', dir);
    assert.ok(!folder.ok);
    assert.match(folder.error, /lien refusé/);
  });

  it('schemaVersion 2 : ok false', () => {
    const dir = freshDir();
    put(dir, 'v2', doc({}, 2));
    assert.equal(readStepMarks('v2', dir).ok, false);
  });
});
