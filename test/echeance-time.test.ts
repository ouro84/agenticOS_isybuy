// Échéance au jour et à l'heure (#250, ADR-0071) : `AAAA-MM-JJ_HHMM` relie une réunion à son run exact. `echeanceOf` rend
// toujours le jour seul ; `echeanceTimeOf` rend l'heure. Valeur relue de `meta.params` : donnée modifiable (ADR-0015).

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { echeanceOf, echeanceTimeOf } from '../src/server/decide.ts';

const action = { echeance: 'quand' };
const params = (value: unknown) => ({ quand: value });

describe('echeanceOf : jour + heure', () => {
  it('rend le jour d’une valeur AAAA-MM-JJ_HHMM ; le jour seul reste inchangé', () => {
    assert.equal(echeanceOf(action, params('2026-12-14_1000')), '2026-12-14');
    assert.equal(echeanceOf(action, params('2026-12-14_0000')), '2026-12-14');
    assert.equal(echeanceOf(action, params('2026-12-14_2359')), '2026-12-14');
    assert.equal(echeanceOf(action, params('2026-12-14')), '2026-12-14');
  });

  it('heure ou date fausse, forme tronquée ou suffixée : null', () => {
    for (const bad of ['2026-12-14_2561', '2026-12-14_2400', '2026-12-14_1060', '2026-12-14_10', '2026-12-14_100', '2026-12-14_10000',
      '2026-02-30_1000', '2026-12-14-1000', '2026-12-14_1000\n', '2026-12-14_10:00', '2026-12-14_', '_1000', ' 2026-12-14_1000', 1000, null]) {
      assert.equal(echeanceOf(action, params(bad)), null, String(bad));
    }
  });

  it('action sans echeance, action absente, paramètre absent ou hérité du prototype : null', () => {
    assert.equal(echeanceOf(undefined, params('2026-12-14_1000')), null);
    assert.equal(echeanceOf({}, params('2026-12-14_1000')), null);
    assert.equal(echeanceOf(action, {}), null);
    assert.equal(echeanceOf({ echeance: 'toString' }, {}), null);
    assert.equal(echeanceOf(action, null), null);
  });
});

describe('echeanceTimeOf', () => {
  it('HHMM d’une valeur jour + heure réelles ; null pour le jour seul et pour toute valeur fausse', () => {
    assert.equal(echeanceTimeOf(action, params('2026-12-14_1000')), '1000');
    assert.equal(echeanceTimeOf(action, params('2026-12-14_0905')), '0905');
    assert.equal(echeanceTimeOf(action, params('2026-12-14')), null);
    assert.equal(echeanceTimeOf(action, params('2026-12-14_2561')), null);
    assert.equal(echeanceTimeOf(action, params('2026-02-30_1000')), null);
    assert.equal(echeanceTimeOf(undefined, params('2026-12-14_1000')), null);
    assert.equal(echeanceTimeOf(action, {}), null);
    assert.equal(echeanceTimeOf(action, null), null);
  });
});
