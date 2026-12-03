import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseArrayBlock } from '../src/runs/blocks.ts';

const F = '```';
const limits = { maxBytes: 1024, maxItems: 3 };
const wrap = (body: string, name = 'evenements'): string => `Texte.\n\n${F}${name}\n${body}\n${F}\n`;

describe('parseArrayBlock', () => {
  it('lit un tableau d\'objets', () => {
    const r = parseArrayBlock(wrap('[{"a":1},{"a":2}]'), 'evenements', limits);
    assert.equal(r.absent, false);
    assert.equal(r.error, null);
    assert.deepEqual(r.items, [{ a: 1 }, { a: 2 }]);
    assert.deepEqual(r.warnings, []);
  });

  it('bloc absent : pas une erreur', () => {
    const r = parseArrayBlock(wrap('[]', 'autre'), 'evenements', limits);
    assert.deepEqual(r, { absent: true, items: [], error: null, warnings: [] });
  });

  it('tableau vide : bloc présent, aucune entrée', () => {
    const r = parseArrayBlock(wrap('[]'), 'evenements', limits);
    assert.equal(r.absent, false);
    assert.equal(r.error, null);
    assert.deepEqual(r.items, []);
  });

  it('deux blocs du même nom : erreur, items vides', () => {
    const r = parseArrayBlock(`${wrap('[{"a":1}]')}\n${wrap('[{"a":2}]')}`, 'evenements', limits);
    assert.match(r.error ?? '', /2 blocs/);
    assert.deepEqual(r.items, []);
  });

  it('bloc non fermé : erreur', () => {
    const r = parseArrayBlock(`${F}evenements\n[{"a":1}]\n`, 'evenements', limits);
    assert.match(r.error ?? '', /pas fermé/);
  });

  it('bloc indenté ou dans un bloc de code ordinaire : ignoré', () => {
    const r = parseArrayBlock(`${F}text\n${F}evenements\n[{"a":1}]\n${F}\n${F}\n  ${F}evenements\n[]\n  ${F}\n`, 'evenements', limits);
    assert.equal(r.absent, true);
  });

  it('JSON invalide : erreur', () => {
    const r = parseArrayBlock(wrap('[{"a":'), 'evenements', limits);
    assert.match(r.error ?? '', /JSON valide/);
    assert.deepEqual(r.items, []);
  });

  it('JSON qui n\'est pas un tableau : erreur', () => {
    for (const body of ['{"a":1}', '"x"', '3', 'null']) {
      assert.match(parseArrayBlock(wrap(body), 'evenements', limits).error ?? '', /tableau JSON/);
    }
  });

  it('trop gros : erreur', () => {
    const big = JSON.stringify([{ a: 'x'.repeat(2000) }]);
    const r = parseArrayBlock(wrap(big), 'evenements', limits);
    assert.match(r.error ?? '', /dépasse 1 Ko/);
    assert.deepEqual(r.items, []);
  });

  it('entrée non objet écartée avec avertissement', () => {
    const r = parseArrayBlock(wrap('[{"a":1},"x",null,[1],{"a":2}]'), 'evenements', limits);
    assert.equal(r.error, null);
    assert.deepEqual(r.items, [{ a: 1 }, { a: 2 }]);
    assert.equal(r.warnings.length, 3);
    assert.match(r.warnings[0], /Entrée 2 écartée/);
  });

  it('trop d\'entrées : coupé avec avertissement', () => {
    const r = parseArrayBlock(wrap('[{"a":1},{"a":2},{"a":3},{"a":4},{"a":5}]'), 'evenements', limits);
    assert.equal(r.error, null);
    assert.equal(r.items.length, 3);
    assert.equal(r.warnings.length, 1);
    assert.match(r.warnings[0], /3 premières/);
  });

  it('accepte CRLF et BOM', () => {
    const r = parseArrayBlock(`${F}evenements\r\n﻿[{"a":1}]\r\n${F}\r\n`, 'evenements', limits);
    assert.equal(r.error, null);
    assert.deepEqual(r.items, [{ a: 1 }]);
  });

  it('ne lève pas sur une entrée qui n\'est pas une chaîne', () => {
    const r = parseArrayBlock(undefined as unknown as string, 'evenements', limits);
    assert.ok(r.error);
  });
});
