/// <reference lib="dom" />
// Ces tests importent du code de web/src, écrit pour le navigateur : la directive donne au `tsc` racine (sans lib DOM) les types qu’il attend.
// Tour guidé (#226, D521, D524, D528) : où se pose la carte, et la découpe du voile autour de la cible.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { cutout, NARROW_BELOW, placeCard } from '../web/src/tour/placement.ts';

const VIEW = { width: 1440, height: 900 };
const CARD = { width: 400, height: 240 };
const rect = (left: number, top: number, width: number, height: number) => ({ left, top, width, height, right: left + width, bottom: top + height });

describe('placeCard', () => {
  it('centre la carte quand la cible manque (D524)', () => {
    assert.deepEqual(placeCard({ target: null, viewport: VIEW, card: CARD }), { mode: 'center', left: 520, top: 330 });
  });

  it('colle la carte en bas sous 820 px, cible ou pas (D528)', () => {
    assert.equal(NARROW_BELOW, 820);
    const narrow = { width: 700, height: 900 };
    assert.deepEqual(placeCard({ target: rect(20, 100, 300, 80), viewport: narrow, card: CARD }), { mode: 'dock' });
    assert.deepEqual(placeCard({ target: null, viewport: narrow, card: CARD }), { mode: 'dock' });
  });

  it('suit `narrow` quand il est donné : la largeur de fenêtre du CSS, barre de défilement comprise', () => {
    // 830 px de fenêtre, 813 px sans la barre : le CSS ne colle pas la carte, le placement ne doit pas le faire non plus.
    const view = { width: 813, height: 900 };
    assert.equal(placeCard({ target: null, viewport: view, card: CARD, narrow: false }).mode, 'center');
    assert.deepEqual(placeCard({ target: null, viewport: { width: 900, height: 900 }, card: CARD, narrow: true }), { mode: 'dock' });
  });

  it('pose la carte sous la cible quand elle y tient, alignée à gauche sur elle', () => {
    assert.deepEqual(placeCard({ target: rect(100, 80, 500, 60), viewport: VIEW, card: CARD }), { mode: 'beside', left: 100, top: 156 });
  });

  it('au-dessus quand le bas manque de place', () => {
    assert.deepEqual(placeCard({ target: rect(100, 600, 500, 200), viewport: VIEW, card: CARD }), { mode: 'beside', left: 100, top: 344 });
  });

  it('à droite, puis à gauche, quand ni le bas ni le haut ne suffisent', () => {
    assert.deepEqual(placeCard({ target: rect(40, 200, 600, 600), viewport: VIEW, card: CARD }), { mode: 'beside', left: 656, top: 200 });
    assert.deepEqual(placeCard({ target: rect(800, 200, 600, 600), viewport: VIEW, card: CARD }), { mode: 'beside', left: 384, top: 200 });
  });

  it('dans le coin bas droit quand la cible prend toute la place', () => {
    assert.deepEqual(placeCard({ target: rect(16, 20, 1408, 860), viewport: VIEW, card: CARD }), { mode: 'beside', left: 1024, top: 644 });
  });

  it('ne sort jamais de la fenêtre : bords à 16 px au moins', () => {
    const right = placeCard({ target: rect(1300, 80, 120, 40), viewport: VIEW, card: CARD });
    assert.deepEqual(right, { mode: 'beside', left: 1024, top: 136 });
    const tall = placeCard({ target: rect(40, 700, 600, 100), viewport: VIEW, card: { width: 400, height: 240 } });
    assert.equal(tall.mode, 'beside');
    if (tall.mode === 'beside') assert.ok(tall.top >= 16 && tall.top + 240 <= 900 - 16);
  });
});

describe('cutout', () => {
  it('élargit la cible de 8 px et la garde dans la fenêtre', () => {
    assert.deepEqual(cutout(rect(100, 80, 500, 60), VIEW), { left: 92, top: 72, width: 516, height: 76 });
    assert.deepEqual(cutout(rect(0, -40, 1440, 1000), VIEW), { left: 0, top: 0, width: 1440, height: 900 });
  });
});
