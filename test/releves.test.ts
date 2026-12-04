// Bloc `releves` d'un compte rendu (#159, ADR-0057) : extraction, bornes, relecture du résumé de meta.json.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MAX_RELEVES, parseReleves, readReleves } from '../src/runs/releves.ts';

const fence = (body: string) => `Compte rendu.\n\n\`\`\`releves\n${body}\n\`\`\`\n`;

describe('parseReleves', () => {
  it('absent : pas une erreur', () => {
    const r = parseReleves('Rien.');
    assert.equal(r.absent, true);
    assert.equal(r.error, null);
  });
  it('tableau d\'objets ; entrée non objet écartée avec avertissement', () => {
    const r = parseReleves(fence('[{"sujet":"a"}, 3]'));
    assert.deepEqual(r.entries, [{ sujet: 'a' }]);
    assert.equal(r.warnings.length, 1);
  });
  it('20 entrées au plus', () => {
    const r = parseReleves(fence(JSON.stringify(Array.from({ length: 25 }, () => ({ sujet: 'a' })))));
    assert.equal(r.entries.length, MAX_RELEVES);
  });
  it('plus de 128 Ko, JSON invalide, deux blocs, bloc non fermé : erreur', () => {
    assert.match(parseReleves(fence(`[{"x":"${'a'.repeat(130 * 1024)}"}]`)).error ?? '', /128 Ko/);
    assert.match(parseReleves(fence('[oups')).error ?? '', /JSON/);
    assert.match(parseReleves(fence('[]') + fence('[]')).error ?? '', /un seul/);
    assert.match(parseReleves('```releves\n[]').error ?? '', /fermé/);
  });
  it('bloc indenté ignoré (colonne 0 seulement)', () => {
    assert.equal(parseReleves('  ```releves\n[]\n  ```').absent, true);
  });
});

describe('readReleves', () => {
  const good = { enregistres: 1, ecartes: 0, avertissements: ['x'], bilans: 0, suivis: [{ sujet: 'a-b', version: '12', semaines: 3, ouvert: true, bilan: false, attente: false }] };
  it('forme valide rendue', () => {
    assert.deepEqual(readReleves(good), good);
  });
  it('forme fausse : null', () => {
    for (const bad of [null, [], { ...good, enregistres: -1 }, { ...good, avertissements: Array(21).fill('x') }, { ...good, suivis: [{ ...good.suivis[0], sujet: '../x' }] },
      { ...good, suivis: [{ ...good.suivis[0], semaines: 13 }] }, { ...good, bilans: 'a' }]) {
      assert.equal(readReleves(bad), null);
    }
  });
});
