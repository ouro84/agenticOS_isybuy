/// <reference lib="dom" />
// Bonnet de Noël d'iZy (#82, ADR-0035 § 3, D108 et D123) : table des ancres par état et centre du pompon, sur le module
// pur `web/src/izy/hat.ts` (ni DOM ni React). Aucune assertion d'évitement des pastilles : D123 accepte les
// recouvrements (losange de « à valider » sur la pointe, « ! » sur le cône, goutte sur le liseré, cordon de la prise).

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { HAT_ANCHORS, hatPompomPoint } from '../web/src/izy/hat.ts';
import type { HatAnchor, HatState } from '../web/src/izy/hat.ts';

const STATES: readonly HatState[] = ['calme', 'travail', 'a_valider', 'inquiet', 'content', 'hors_ligne'];

const close = (actual: number, expected: number, message?: string): void =>
  assert.ok(Math.abs(actual - expected) <= 0.01, `${message ?? ''} ${actual} != ${expected} (à 0,01 près)`);

describe('HAT_ANCHORS (D123)', () => {
  it('a exactement les six clés de IzyState (états d\'IzyFigure.tsx)', () => {
    assert.deepEqual(Object.keys(HAT_ANCHORS).sort(), [...STATES].sort());
  });

  it('porte les valeurs définitives de la table, échelle 1 partout', () => {
    const standard: HatAnchor = { x: 100, y: 66, angle: 4, scale: 1 };
    assert.deepEqual(HAT_ANCHORS.calme, standard);
    assert.deepEqual(HAT_ANCHORS.travail, standard);
    assert.deepEqual(HAT_ANCHORS.a_valider, standard);
    assert.deepEqual(HAT_ANCHORS.content, standard);
    assert.deepEqual(HAT_ANCHORS.inquiet, { x: 100, y: 68, angle: 4, scale: 1 });
    assert.deepEqual(HAT_ANCHORS.hors_ligne, { x: 100, y: 66, angle: 0, scale: 1 });
    for (const state of STATES) assert.equal(HAT_ANCHORS[state].scale, 1, state);
  });

  it('hors_ligne est droit, inquiet est enfoncé de 2 unités (D86), les quatre autres sont à y 66 et +4°', () => {
    assert.equal(HAT_ANCHORS.hors_ligne.angle, 0);
    assert.equal(HAT_ANCHORS.inquiet.y, 68);
    for (const state of ['calme', 'travail', 'a_valider', 'content'] as const) {
      assert.equal(HAT_ANCHORS[state].y, 66, state);
      assert.equal(HAT_ANCHORS[state].angle, 4, state);
    }
  });
});

describe('hatPompomPoint', () => {
  it('applique l\'ancre au point (-38, -55) : sans angle, hors_ligne donne (62, 11)', () => {
    assert.deepEqual(hatPompomPoint(HAT_ANCHORS.hors_ligne), { x: 62, y: 11 });
  });

  it('avec +4° : calme (65,93 ; 8,48) et inquiet (65,93 ; 10,48)', () => {
    const calme = hatPompomPoint(HAT_ANCHORS.calme);
    close(calme.x, 65.93, 'calme x');
    close(calme.y, 8.48, 'calme y');
    const inquiet = hatPompomPoint(HAT_ANCHORS.inquiet);
    close(inquiet.x, 65.93, 'inquiet x');
    close(inquiet.y, 10.48, 'inquiet y');
  });

  it('prend l\'échelle (1 par défaut) avant la rotation puis la translation', () => {
    assert.deepEqual(hatPompomPoint({ x: 100, y: 66, angle: 0 }), { x: 62, y: 11 });
    assert.deepEqual(hatPompomPoint({ x: 100, y: 66, angle: 0, scale: 2 }), { x: 24, y: -44 });
  });

  it('reste dans la boîte 200×210 pour les six états', () => {
    for (const state of STATES) {
      const { x, y } = hatPompomPoint(HAT_ANCHORS[state]);
      assert.ok(x >= 0 && x <= 200, `${state} x ${x}`);
      assert.ok(y >= 0 && y <= 210, `${state} y ${y}`);
    }
  });
});
