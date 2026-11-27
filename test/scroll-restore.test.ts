// Défilement rendu au retour arrière (#101, lot 6, D178) : logique pure de `web/src/scrollRestore.ts`.
// La position vit dans `history.state` ; la page est rendue une fois assez haute, abandon au bout de 2 s.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isUserScroll, planRestore, readScrollY, withScrollY } from '../web/src/scrollRestore.ts';

describe('withScrollY', () => {
  it('crée un objet quand il n\'y a pas d\'état', () => {
    assert.deepEqual(withScrollY(null, 120), { scrollY: 120 });
    assert.deepEqual(withScrollY(undefined, 0), { scrollY: 0 });
  });

  it('conserve les clés étrangères de l\'état existant', () => {
    assert.deepEqual(withScrollY({ autre: 'x', n: 2 }, 300), { autre: 'x', n: 2, scrollY: 300 });
  });

  it('remplace un ancien scrollY sans muter l\'état d\'origine', () => {
    const before = { scrollY: 10, k: 1 };
    assert.deepEqual(withScrollY(before, 50), { scrollY: 50, k: 1 });
    assert.equal(before.scrollY, 10);
  });

  it('ignore un état qui n\'est pas un objet', () => {
    assert.deepEqual(withScrollY('texte', 5), { scrollY: 5 });
    assert.deepEqual(withScrollY(42, 5), { scrollY: 5 });
    assert.deepEqual(withScrollY([1, 2], 5), { scrollY: 5 });
  });
});

describe('readScrollY', () => {
  it('lit un entier positif ou nul', () => {
    assert.equal(readScrollY({ scrollY: 0 }), 0);
    assert.equal(readScrollY({ scrollY: 480 }), 480);
  });

  it('rend null sans état ou sans clé', () => {
    assert.equal(readScrollY(null), null);
    assert.equal(readScrollY(undefined), null);
    assert.equal(readScrollY({}), null);
    assert.equal(readScrollY('x'), null);
  });

  it('refuse négatif, NaN, infini, non numérique', () => {
    assert.equal(readScrollY({ scrollY: -1 }), null);
    assert.equal(readScrollY({ scrollY: Number.NaN }), null);
    assert.equal(readScrollY({ scrollY: Number.POSITIVE_INFINITY }), null);
    assert.equal(readScrollY({ scrollY: '40' }), null);
  });

  it('arrondit un décimal à l\'entier inférieur', () => {
    assert.equal(readScrollY({ scrollY: 12.7 }), 12);
  });
});

describe('planRestore', () => {
  const tall = { scrollHeight: 2000, viewport: 800 };
  const short = { scrollHeight: 900, viewport: 800 };

  it('applique quand la page est assez haute', () => {
    assert.equal(planRestore(1200, tall, 0, false), 'apply');
    assert.equal(planRestore(1200, { scrollHeight: 2000, viewport: 800 }, 10, false), 'apply');
  });

  it('attend tant que la page est trop courte', () => {
    assert.equal(planRestore(1200, short, 0, false), 'wait');
    assert.equal(planRestore(1200, short, 2000, false), 'wait');
  });

  it('passe de wait à apply quand le contenu arrive', () => {
    assert.equal(planRestore(1200, short, 300, false), 'wait');
    assert.equal(planRestore(1200, tall, 600, false), 'apply');
  });

  it('abandonne au-delà de 2 s', () => {
    assert.equal(planRestore(1200, short, 2001, false), 'giveup');
  });

  it('abandonne si l\'utilisateur a défilé', () => {
    assert.equal(planRestore(1200, short, 100, true), 'giveup');
  });

  it('userMoved prime sur une page assez haute', () => {
    assert.equal(planRestore(1200, tall, 0, true), 'giveup');
  });

  it('une page assez haute l\'emporte sur le délai', () => {
    assert.equal(planRestore(1200, tall, 5000, false), 'apply');
  });
});

describe('isUserScroll (revue finale #101, point 4)', () => {
  it('une molette verticale est un geste de l’utilisateur', () => {
    assert.equal(isUserScroll({ deltaX: 0, deltaY: 40 }), true);
    assert.equal(isUserScroll({ deltaX: 5, deltaY: -40 }), true);
  });
  it('un balayage horizontal (« Précédent » du pavé tactile) n’abandonne pas la restauration', () => {
    assert.equal(isUserScroll({ deltaX: 60, deltaY: 3 }), false);
    assert.equal(isUserScroll({ deltaX: -60, deltaY: 0 }), false);
  });
});
