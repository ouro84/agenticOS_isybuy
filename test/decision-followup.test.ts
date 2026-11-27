// Suite d'une décision réussie (#41) : avec un rappel du parent (la file), le composant ne navigue ni ne recharge ; sans lui, geste d'origine.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { afterDecision } from '../web/src/decisionFollowUp.ts';

describe('afterDecision', () => {
  it('sans rappel : le geste d\'origine (naviguer ou recharger)', () => {
    assert.equal(afterDecision(false, 'navigate'), 'navigate');
    assert.equal(afterDecision(false, 'reload'), 'reload');
  });
  it('avec un rappel : rien, le parent décide', () => {
    assert.equal(afterDecision(true, 'navigate'), 'none');
    assert.equal(afterDecision(true, 'reload'), 'none');
  });
});
