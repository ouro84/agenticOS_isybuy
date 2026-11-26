/// <reference lib="dom" />
// Ces tests importent du code de web/src, écrit pour le navigateur : la directive donne au `tsc` racine (sans lib DOM) les types qu’il attend.
// Neige de Noël (#82, ADR-0035, lot D1) : quand rejouer la neige, et quand la retirer.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { SNOW_MS, snowflakes } from '../web/src/izy/season.ts';
import { SNOW_CLEANUP_MARGIN_MS, snowKeyAfter, snowTimeoutMs } from '../web/src/izy/snowModel.ts';

describe('snowKeyAfter : la clé monte quand la boîte passe à l’affichage vide', () => {
  it('première lecture vide : +1', () => {
    assert.equal(snowKeyAfter(null, true, 0), 1);
    assert.equal(snowKeyAfter(null, true, 4), 5);
  });
  it('première lecture non vide : inchangé', () => {
    assert.equal(snowKeyAfter(null, false, 0), 0);
  });
  it('non vide puis vide : +1', () => {
    assert.equal(snowKeyAfter(false, true, 2), 3);
  });
  it('vide puis vide (relecture toutes les 5 s) : inchangé', () => {
    assert.equal(snowKeyAfter(true, true, 3), 3);
  });
  it('vide puis non vide : inchangé', () => {
    assert.equal(snowKeyAfter(true, false, 3), 3);
  });
  it('non vide puis non vide : inchangé', () => {
    assert.equal(snowKeyAfter(false, false, 3), 3);
  });
  it('boîte pas encore lue (null) : inchangé, quel que soit l’état précédent', () => {
    assert.equal(snowKeyAfter(null, null, 0), 0);
    assert.equal(snowKeyAfter(true, null, 1), 1);
    assert.equal(snowKeyAfter(false, null, 1), 1);
  });
});

describe('snowTimeoutMs : un seul minuteur par chute', () => {
  it('plus longue chute des flocons + marge, plafonnée à SNOW_MS', () => {
    for (const count of [20, 30]) {
      const flakes = snowflakes(count);
      const longest = Math.max(...flakes.map((flake) => flake.delay + flake.duration));
      assert.equal(snowTimeoutMs(flakes), Math.min(longest, SNOW_MS) + SNOW_CLEANUP_MARGIN_MS);
      assert.ok(snowTimeoutMs(flakes) <= SNOW_MS + SNOW_CLEANUP_MARGIN_MS);
    }
  });
  it('la marge est de 50 ms', () => {
    assert.equal(SNOW_CLEANUP_MARGIN_MS, 50);
  });
  it('aucun flocon : la marge seule', () => {
    assert.equal(snowTimeoutMs([]), SNOW_CLEANUP_MARGIN_MS);
  });
  it('une chute plus longue que SNOW_MS est plafonnée', () => {
    const [flake] = snowflakes(1);
    assert.equal(snowTimeoutMs([{ ...flake, delay: 3000, duration: 3000 }]), SNOW_MS + SNOW_CLEANUP_MARGIN_MS);
  });
});
