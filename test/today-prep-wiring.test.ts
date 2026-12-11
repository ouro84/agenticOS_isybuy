// Câblage de l'agenda de l'écran « Aujourd'hui » (#250, ADR-0071), lu dans les sources : les .tsx ne se chargent pas sous
// `node --test`. La logique pure est testée dans today-model.test.ts.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';

const WEB = join(import.meta.dirname, '..', 'web', 'src');
const read = (...parts: string[]): string => readFileSync(join(WEB, ...parts), 'utf8').replace(/\r\n/g, '\n');

describe('« Préparer » envoie la valeur jour + heure', () => {
  const today = read('components', 'TodayView.tsx');
  it('le lancement passe prep.value, jamais le seul jour de la réunion', () => {
    assert.match(today, /launchRun\(prep\.actionId, \{ \[prep\.param\]: prep\.value \}\)/);
    assert.doesNotMatch(today, /\[prep\.param\]: meeting\.day/);
  });
  it('le type miroir porte value', () => {
    assert.match(read('api.ts'), /prep: \{ actionId: string; label: string; param: string; value: string;/);
  });
});
