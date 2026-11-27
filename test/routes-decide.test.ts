/// <reference lib="dom" />
// Route `/decider` (#41, ADR-0038, lot H) : `parseRoute` lit le chemin et le paramètre `run` de la query string ; un id mal
// encodé donne `run: null` (on ouvre l'écran, sans élément visé). Les routes existantes ne changent pas.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { decidePath } from '../web/src/decideModel.ts';
import { parseRoute } from '../web/src/routes.ts';

describe('parseRoute /decider', () => {
  it('le chemin seul ouvre l\'écran sans élément visé, avec ou sans barre finale', () => {
    assert.deepEqual(parseRoute('/decider'), { name: 'decide', run: null });
    assert.deepEqual(parseRoute('/decider/'), { name: 'decide', run: null });
  });

  it('?run=<id> est lu dans la query string', () => {
    assert.deepEqual(parseRoute('/decider?run=x'), { name: 'decide', run: 'x' });
    assert.deepEqual(parseRoute('/decider/?run=x'), { name: 'decide', run: 'x' });
    assert.deepEqual(parseRoute('/decider', '?run=x'), { name: 'decide', run: 'x' });
  });

  it('relit ce que decidePath écrit, id encodé compris', () => {
    for (const id of ['a b', 'a&b=c', 'é/ü', '20261127-abc']) {
      assert.deepEqual(parseRoute(decidePath(id)), { name: 'decide', run: id }, id);
    }
  });

  it('id mal encodé, vide ou absent : run null', () => {
    assert.deepEqual(parseRoute('/decider?run=%E0%A4%A'), { name: 'decide', run: null });
    assert.deepEqual(parseRoute('/decider?run=%zz'), { name: 'decide', run: null });
    assert.deepEqual(parseRoute('/decider?run='), { name: 'decide', run: null });
    assert.deepEqual(parseRoute('/decider?autre=1'), { name: 'decide', run: null });
  });

  it('les autres routes sont inchangées, query string comprise', () => {
    assert.deepEqual(parseRoute('/'), { name: 'home' });
    assert.deepEqual(parseRoute('/historique?status=PANNE'), { name: 'history' });
    assert.deepEqual(parseRoute('/runs/a%20b'), { name: 'run', id: 'a b' });
    assert.deepEqual(parseRoute('/decider-autre'), { name: 'not-found' });
  });
});
