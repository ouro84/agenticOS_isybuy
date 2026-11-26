import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { SUBJECT_ID_PATTERN } from '../src/registry/schema.ts';
import { idCandidates } from '../src/subjects/new-id.ts';

const TODAY = new Date(2026, 10, 27, 10, 0, 0);

describe('idCandidates', () => {
  it('donne le slug puis -2 à -9', () => {
    const ids = idCandidates('Facturation électronique', TODAY);
    assert.equal(ids.length, 9);
    assert.deepEqual(ids, ['facturation-electronique', ...[2, 3, 4, 5, 6, 7, 8, 9].map((n) => `facturation-electronique-${n}`)]);
  });

  it('titre sans slug (emoji seul) : sujet-AAAAMMJJ puis suffixes', () => {
    const ids = idCandidates('🚀', TODAY);
    assert.equal(ids[0], 'sujet-20261127');
    assert.equal(ids[1], 'sujet-20261127-2');
    assert.equal(ids[8], 'sujet-20261127-9');
  });

  it('date locale sur deux chiffres pour mois et jour', () => {
    assert.equal(idCandidates('', new Date(2026, 0, 5))[0], 'sujet-20260105');
  });

  it('nom de périphérique : repli sur la date', () => {
    assert.equal(idCandidates('con', TODAY)[0], 'sujet-20261127');
    assert.equal(idCandidates('COM1', TODAY)[0], 'sujet-20261127');
  });

  it('titre de 64 lettres : suffixe compris, 64 au plus, sans tiret final', () => {
    const ids = idCandidates('a'.repeat(64), TODAY);
    assert.equal(ids[0], 'a'.repeat(64));
    for (const id of ids) assert.ok(id.length <= 64, id);
    assert.equal(ids[1], `${'a'.repeat(62)}-2`);
  });

  it('retire le tiret laissé par la coupe avant le suffixe', () => {
    const title = `${'a'.repeat(61)} b`; // slug : 61 a, tiret, b (63)
    const ids = idCandidates(`${title}cd`, TODAY); // 61 a - bcd = 65 -> coupé à 64 : 61 a - bc
    assert.ok(ids.every((id) => !id.includes('--') && !/-$/.test(id)));
    const tight = idCandidates(`${'a'.repeat(62)} b`, TODAY); // slug 62 a, - , b = 64
    assert.equal(tight[1], `${'a'.repeat(62)}-2`);
  });

  it('tous les ids passent SUBJECT_ID_PATTERN', () => {
    for (const title of ['Facturation électronique', '🚀', 'con', 'a'.repeat(200), 'Œuvre & ß']) {
      for (const id of idCandidates(title, TODAY)) assert.match(id, SUBJECT_ID_PATTERN);
    }
  });
});
