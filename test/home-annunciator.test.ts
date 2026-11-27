// Annonciateur de l'accueil sous 820 px (#101, D205) : quatre voyants (chiffre en tête, libellé court dessous), puis
// « Prochain passage » en bandeau pleine largeur (heure, action, délai). Au-delà de 820 px, la rangée de cinq ne change pas.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { relIn } from '../web/src/homeData.ts';
import { nextBandEmpty, nextPassLabel } from '../web/src/components/nextPassLabel.ts';

const WEB = join(import.meta.dirname, '..', 'web', 'src');
const bare = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, '');
const css = bare(readFileSync(join(WEB, 'home.css'), 'utf8'));
const tsx = readFileSync(join(WEB, 'components', 'HomeAnnunciator.tsx'), 'utf8');

/** Corps du bloc `@media (max-width: 820px) { … }` (accolades équilibrées). */
function mediaBody(source: string, query: string): string {
  const start = source.indexOf(`@media (${query})`);
  assert.ok(start >= 0, `bloc @media (${query}) absent`);
  const open = source.indexOf('{', start);
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}' && --depth === 0) return source.slice(open + 1, i);
  }
  throw new Error('accolades non équilibrées');
}
/** Déclarations d'une règle dont le sélecteur est exactement `selector`, dans `source`. */
function rule(source: string, selector: string): string | null {
  for (const m of source.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (m[1].trim() === selector) return m[2];
  }
  return null;
}

describe('nextPassLabel', () => {
  it('rend null sans routine', () => {
    assert.equal(nextPassLabel(null), null);
  });
  it('structure : heure, action, délai', () => {
    assert.deepEqual(nextPassLabel({ time: '14:30', actionLabel: 'Brief matinal', inMinutes: 20 }), {
      time: '14:30',
      action: 'Brief matinal',
      delay: relIn(20 * 60_000, 0),
    });
  });
  it('le délai est exactement celui de relIn (insécables, « passé », « 2 h 00 », jours)', () => {
    for (const inMinutes of [-5, 0, 20, 59, 60, 88, 120, 600, 3 * 24 * 60]) {
      const now = 1_000_000_000_000;
      assert.equal(nextPassLabel({ time: 'x', actionLabel: 'x', inMinutes })?.delay, relIn(now + inMinutes * 60_000, now), `${inMinutes} min`);
    }
    assert.equal(nextPassLabel({ time: 'x', actionLabel: 'x', inMinutes: -5 })?.delay, 'passé');
    assert.match(nextPassLabel({ time: 'x', actionLabel: 'x', inMinutes: 120 })?.delay ?? '', /^dans\s2\sh\s00$/);
  });
});

describe('annonciateur sous 820 px (D205)', () => {
  const compact = mediaBody(css, 'max-width: 820px');

  it('quatre colonnes, au lieu de cinq', () => {
    assert.match(rule(compact, '.annun') ?? '', /grid-template-columns:\s*repeat\(4,/);
    assert.doesNotMatch(compact, /repeat\(5,/);
  });
  it('« Prochain passage » devient un bandeau pleine largeur (.annunciator__next)', () => {
    assert.match(rule(compact, '.annunciator__next') ?? '', /grid-column:\s*1\s*\/\s*-1/);
    assert.match(tsx, /annunciator__next/);
  });
  it('voyant : le chiffre précède le libellé court', () => {
    const areas = (rule(compact, '.ann__link') ?? '').match(/grid-template-areas:\s*([^;]+);/)?.[1] ?? '';
    const rows = [...areas.matchAll(/'([^']+)'/g)].map((m) => m[1].trim().split(/\s+/));
    assert.ok(rows.length >= 2, 'deux rangées attendues');
    assert.ok(rows[0].includes('v'), 'chiffre en première rangée');
    assert.ok(rows[1].every((a) => a === 'k'), 'libellé seul en seconde rangée');
  });
  it('le bandeau montre le libellé réel, l’action et le délai', () => {
    const strip = compact.slice(compact.indexOf('.annunciator__next'));
    assert.match(strip, /\.annunciator__next \.ann__label\s*,?[^{]*\{[^}]*display:\s*(inline|block)/);
    assert.match(strip, /\.annunciator__next \.ann__s\s*\{[^}]*display:\s*block/);
    assert.match(strip, /\.annunciator__next \.ann__short\s*\{[^}]*display:\s*none/);
  });
  it('sans routine, aucun bandeau vide', () => {
    assert.match(rule(compact, '.annunciator__next[data-empty]') ?? '', /display:\s*none/);
    assert.match(tsx, /data-empty/);
  });
  it('libellés courts présents dans la source', () => {
    for (const short of ['En cours', 'Relire', 'Valider', 'Pannes']) assert.ok(tsx.includes(`short="${short}"`), short);
  });
  it('libellé court « Pannes » (« Pannes 24 h » ne tient pas à 375 px) ; l’aria garde les 24 h', () => {
    assert.ok(!tsx.includes('short="Pannes 24 h"'));
    assert.match(tsx, /depuis 24 h/);
  });
  it('« Prochain passage » reste le libellé réel dans le DOM', () => {
    assert.ok(tsx.includes('label="Prochain passage"'));
  });
});

describe('annonciateur au-delà de 820 px : inchangé', () => {
  const wide = css.replace(mediaBody(css, 'max-width: 820px'), '');
  it('rangée de cinq voyants, libellé court masqué', () => {
    assert.match(rule(wide, '.annun') ?? '', /repeat\(5,/);
    assert.match(rule(wide, '.ann__short') ?? '', /display:\s*none/);
  });
  it('aucune règle du bandeau hors du bloc compact', () => {
    assert.doesNotMatch(wide, /annunciator__next/);
  });
});

describe('bandeau « Prochain passage » pendant le chargement (revue finale #101, point 6)', () => {
  it('vide seulement quand les données disent qu’il n’y a pas de routine', () => {
    assert.equal(nextBandEmpty(null, true), false);
    assert.equal(nextBandEmpty(null, false), true);
    assert.equal(nextBandEmpty({ at: 1 }, false), false);
    assert.equal(nextBandEmpty({ at: 1 }, true), false);
  });
  it('l’annonciateur reçoit l’état de chargement des routines', () => {
    assert.match(tsx, /nextBandEmpty\(/);
    assert.match(tsx, /nextPending/);
  });
});
