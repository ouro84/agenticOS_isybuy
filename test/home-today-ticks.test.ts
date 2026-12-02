// Accueil, carte « En cours » étroite (correctif du 2 décembre 2026) : la frise « Aujourd'hui » choisit le pas de ses
// graduations selon la durée montrée (au plus 11, alignées sur l'heure ronde), et la carte se mesure elle-même pour
// rétrécir iZy et ne plus laisser « Équipement » de la Dernière action passer sur son âge.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { hm, timelineTicks } from '../web/src/homeData.ts';

const HOUR = 3_600_000;
const midnight = new Date(2026, 11, 2).getTime();
const at = (h: number, m = 0): number => midnight + h * HOUR + m * 60_000;
const labels = (start: number, end: number): string[] => timelineTicks(start, end, midnight).map(hm);

describe('frise « Aujourd’hui » : pas des graduations', () => {
  it('garde la demi-heure sur une courte durée', () => {
    assert.deepEqual(labels(at(9), at(12)), ['09:00', '09:30', '10:00', '10:30', '11:00', '11:30', '12:00']);
  });

  it('passe à l’heure sur une journée de bureau', () => {
    assert.deepEqual(labels(at(9), at(17)), ['09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00', '17:00']);
  });

  it('passe à deux heures, sur les heures paires, après un run de nuit', () => {
    assert.deepEqual(labels(at(0), at(17)), ['00:00', '02:00', '04:00', '06:00', '08:00', '10:00', '12:00', '14:00', '16:00']);
  });

  it('aligne le pas sur l’heure ronde quand la frise commence à la demi-heure', () => {
    assert.deepEqual(labels(at(0, 30), at(17)), ['02:00', '04:00', '06:00', '08:00', '10:00', '12:00', '14:00', '16:00']);
  });

  it('ne dépasse jamais 11 graduations, même sur 24 heures', () => {
    for (let h = 3; h <= 24; h++) {
      const ticks = timelineTicks(at(0), at(h), midnight);
      assert.ok(ticks.length <= 11, `${h} h : ${ticks.length} graduations`);
      assert.ok(ticks.length >= 2, `${h} h : ${ticks.length} graduations`);
      assert.ok(ticks.every((t) => t >= at(0) && t <= at(h)));
    }
  });
});

describe('carte « En cours » étroite (home.css)', () => {
  const css = readFileSync(join(import.meta.dirname, '..', 'web', 'src', 'home.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

  it('la carte est un conteneur nommé', () => {
    assert.match(css, /\.home-running\s*\{[^}]*container:\s*running\s*\/\s*inline-size/);
  });

  it('iZy rétrécit sous 480 px de carte, puis passe au-dessus de sa bulle sous 400 px', () => {
    assert.match(css, /@container running \(max-width: 480px\)\s*\{\s*\.running-top\s*\{[^}]*--home-izy-col:\s*150px/);
    assert.match(css, /@container running \(max-width: 400px\)\s*\{\s*\.running-top\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\)/);
  });
});
