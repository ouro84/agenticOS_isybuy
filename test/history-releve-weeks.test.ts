/// <reference lib="dom" />
// Ces tests importent du code de web/src, écrit pour le navigateur : la directive donne au `tsc` racine (sans lib DOM) les types qu’il attend.
// Relevé daté par semaine (#101, lot 7, D203) et ligne d’Historique sans `hideSubject` (D176).

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { releveUnit, weekAxisLabel } from '../web/src/historyRow.ts';

const WEB = join(import.meta.dirname, '..', 'web', 'src');
const read = (name: string): string => readFileSync(join(WEB, name), 'utf8');
/** Sans commentaires, pour ne pas lire une règle citée en prose. */
const bare = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, '');

describe('weekAxisLabel (D203, forme R2)', () => {
  it('jour et mois courts du lundi', () => {
    assert.deepEqual(weekAxisLabel('2026-11-23'), { day: '23', month: 'nov.' });
  });

  it('lundi d’un autre mois ou d’une autre année : le mois suit le lundi', () => {
    assert.deepEqual(weekAxisLabel('2026-12-28'), { day: '28', month: 'déc.' });
    assert.deepEqual(weekAxisLabel('2027-01-04'), { day: '4', month: 'janv.' });
  });

  it('indépendant du fuseau du poste (UTC fixé)', () => {
    const before = process.env.TZ;
    try {
      process.env.TZ = 'Pacific/Kiritimati';
      assert.deepEqual(weekAxisLabel('2026-11-23'), { day: '23', month: 'nov.' });
      process.env.TZ = 'Pacific/Pago_Pago';
      assert.deepEqual(weekAxisLabel('2026-12-28'), { day: '28', month: 'déc.' });
    } finally {
      if (before === undefined) delete process.env.TZ;
      else process.env.TZ = before;
    }
  });
});

describe('légende du relevé', () => {
  it('par semaine : dit une fois que chaque semaine est datée de son lundi', () => {
    assert.match(releveUnit(8, true), /chaque semaine est datée de son lundi/);
    assert.match(releveUnit(8, true), /8\s+semaines d’activité/);
  });

  it('par jour : pas de mention du lundi', () => {
    assert.doesNotMatch(releveUnit(3, false), /lundi/);
    assert.match(releveUnit(3, false), /3\s+jours d’activité/);
  });
});

describe('colonnes du relevé à 375 px (D203)', () => {
  const tsx = read('components/HistoryReleve.tsx');
  const css = bare(read('history.css'));

  it('le pied de colonne rend le jour puis le mois, sans « sem. »', () => {
    assert.doesNotMatch(tsx, /'sem\. '/);
    assert.match(tsx, /weekAxisLabel\(/);
    assert.match(tsx, /history-releve__dnum/);
  });

  it('jour et mois sont empilés, sans retour à la ligne ni troncature', () => {
    assert.match(css, /\.history-releve__day\s*\{[^}]*flex-direction:\s*column/);
    assert.match(css, /\.history-releve__day\s*\{[^}]*white-space:\s*nowrap/);
  });

  it('sous 820 px la colonne fait la cible tactile', () => {
    assert.match(css, /\.history-releve__col\s*\{[^}]*flex-basis:\s*var\(--touch\)/);
  });
});

describe('HistoryRow sans hideSubject (D176)', () => {
  it('ni la prop, ni data-subject, ni --history-cols-bare', () => {
    const row = read('components/HistoryRow.tsx');
    const css = read('history.css');
    for (const [name, text] of [['HistoryRow.tsx', row], ['history.css', css]] as const) {
      assert.doesNotMatch(text, /hideSubject/, `${name} : hideSubject`);
      assert.doesNotMatch(text, /data-subject/, `${name} : data-subject`);
      assert.doesNotMatch(text, /history-cols-bare/, `${name} : --history-cols-bare`);
    }
  });
});
