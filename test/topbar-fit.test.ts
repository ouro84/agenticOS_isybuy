// Barre haute sans débordement horizontal (#158) : au-dessus de 880 px, la barre se resserre par paliers cumulatifs tant
// que ses outils dépassent son bord intérieur, au lieu de seuils fixes en largeur de fenêtre (la barre de défilement
// verticale et la pastille d'autonomie faisaient déborder la barre à 1440, 1600, 1680 et 1940 px).

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { TOPBAR_FIT_MAX, chooseFitLevel, fitClassNames } from '../web/src/topbarFit.ts';

const WEB = join(import.meta.dirname, '..', 'web', 'src');
const bare = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, '').replaceAll('\r\n', '\n');
const styles = bare(readFileSync(join(WEB, 'styles.css'), 'utf8'));
const autonomy = bare(readFileSync(join(WEB, 'autonomy.css'), 'utf8'));
const header = readFileSync(join(WEB, 'components', 'Header.tsx'), 'utf8');

describe('chooseFitLevel : premier palier qui tient', () => {
  it('rend 0 quand rien ne dépasse', () => {
    assert.equal(chooseFitLevel(() => false), 0);
  });
  it('rend le premier palier sans débordement, en les essayant dans l’ordre', () => {
    const tried: number[] = [];
    const level = chooseFitLevel((l) => {
      tried.push(l);
      return l < 4;
    });
    assert.equal(level, 4);
    assert.deepEqual(tried, [0, 1, 2, 3, 4]);
  });
  it('s’arrête au dernier palier même si la barre dépasse encore', () => {
    assert.equal(chooseFitLevel(() => true), TOPBAR_FIT_MAX);
  });
  it('les classes sont cumulatives : le palier 3 porte les paliers 1 à 3', () => {
    assert.deepEqual(fitClassNames(0), []);
    assert.deepEqual(fitClassNames(3), ['topbar__inner--fit1', 'topbar__inner--fit2', 'topbar__inner--fit3']);
    assert.equal(fitClassNames(TOPBAR_FIT_MAX).length, TOPBAR_FIT_MAX);
  });
});

describe('feuilles : plus de seuil fixe en largeur de fenêtre au-dessus de 880 px pour la barre', () => {
  for (const width of ['1939px', '1669px', '1599px', '1429px', '1120px', '1560px']) {
    it(`aucune règle @media à ${width}`, () => {
      assert.doesNotMatch(styles + autonomy, new RegExp(`max-width:\\s*${width}`));
    });
  }
  it('chaque palier a sa règle, sous (width > 880px), complément exact de max-width: 880px', () => {
    for (let level = 1; level <= TOPBAR_FIT_MAX; level++) {
      assert.match(styles + autonomy, new RegExp(`\\.topbar__inner--fit${level}\\b`), `palier ${level}`);
    }
    assert.match(styles, /@media \(width > 880px\)/);
  });
  it('sous 881 px, compteurs, libellés longs et « Commandes » restent masqués comme avant', () => {
    const small = styles.slice(styles.indexOf('@media (max-width: 880px)'));
    for (const sel of ['.topbar__counters', '.topbar__counter-label', '.nav__long', '.topbar__cmd-label']) {
      assert.ok(small.includes(sel), sel);
    }
  });
  it('la barre haute branche le hook sur son conteneur intérieur', () => {
    assert.match(header, /useTopbarFit\(/);
    assert.match(header, /ref=\{innerRef\}/);
  });
});
