// Annonciateur de l'accueil sous 820 px (#101, D205) : quatre voyants (chiffre en tête, libellé court dessous), puis
// « Prochain passage » en bandeau pleine largeur (heure, action, délai). Au-delà de 820 px, la rangée de cinq ne change pas.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { nextPassLabel } from '../web/src/components/nextPassLabel.ts';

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
  it('délai en minutes sous une heure', () => {
    assert.deepEqual(nextPassLabel({ time: '14:30', actionLabel: 'Brief matinal', inMinutes: 20 }), {
      time: '14:30',
      action: 'Brief matinal',
      delay: 'dans 20 min',
    });
  });
  it('délai en heures, minutes seulement si non nulles', () => {
    assert.equal(nextPassLabel({ time: '16:00', actionLabel: 'x', inMinutes: 120 })?.delay, 'dans 2 h');
    assert.equal(nextPassLabel({ time: '16:00', actionLabel: 'x', inMinutes: 88 })?.delay, 'dans 1 h 28');
  });
  it('délai en jours au-delà de 24 h', () => {
    assert.equal(nextPassLabel({ time: '08:00', actionLabel: 'x', inMinutes: 3 * 24 * 60 })?.delay, 'dans 3 j');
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
    for (const short of ['En cours', 'Relire', 'Valider', 'Pannes 24 h']) assert.ok(tsx.includes(`short="${short}"`), short);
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
