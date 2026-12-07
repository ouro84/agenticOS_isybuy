/// <reference lib="dom" />
// Entrées vers l'écran Qualité (#42, lot 10, D200, D211) : route `/qualite` (avec `?action=`), onglet Actions allumé dessus.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ACTIONS_PATH, QUALITY_PATH, isActionsTab, parseRoute, qualityPath } from '../web/src/routes.ts';

describe('parseRoute /qualite', () => {
  it('le chemin seul ouvre l’écran sans action dépliée, avec ou sans barre finale', () => {
    assert.deepEqual(parseRoute('/qualite'), { name: 'quality', action: null });
    assert.deepEqual(parseRoute('/qualite/'), { name: 'quality', action: null });
    assert.equal(QUALITY_PATH, '/qualite');
  });

  it('?action=<id> est lu, par la query string collée ou séparée', () => {
    assert.deepEqual(parseRoute('/qualite?action=specs-reader'), { name: 'quality', action: 'specs-reader' });
    assert.deepEqual(parseRoute('/qualite', '?action=x'), { name: 'quality', action: 'x' });
  });

  it('relit ce que qualityPath écrit, id encodé compris', () => {
    assert.equal(qualityPath(), '/qualite');
    for (const id of ['a b', 'a&b=c', 'é/ü', 'agentpo.digest']) {
      assert.deepEqual(parseRoute(qualityPath(id)), { name: 'quality', action: id }, id);
    }
  });

  it('id mal encodé, vide ou autre paramètre : action null', () => {
    assert.deepEqual(parseRoute('/qualite?action=%zz'), { name: 'quality', action: null });
    assert.deepEqual(parseRoute('/qualite?action='), { name: 'quality', action: null });
    assert.deepEqual(parseRoute('/qualite?run=x'), { name: 'quality', action: null });
  });

  it('les autres routes sont inchangées', () => {
    assert.deepEqual(parseRoute('/qualite-autre'), { name: 'not-found' });
    assert.deepEqual(parseRoute('/decider?run=x'), { name: 'redirect', to: '/runs?view=a-decider&run=x' });
    assert.deepEqual(parseRoute(ACTIONS_PATH), { name: 'actions' });
  });
});

describe('onglet Actions (D211)', () => {
  it('allumé sur la liste, la fiche et l’écran Qualité, pas ailleurs', () => {
    assert.equal(isActionsTab(parseRoute('/actions')), true);
    assert.equal(isActionsTab(parseRoute('/actions/x')), true);
    assert.equal(isActionsTab(parseRoute('/qualite')), true);
    assert.equal(isActionsTab(parseRoute('/qualite?action=x')), true);
    for (const path of ['/', '/decider', '/historique', '/sujets', '/runs/a']) assert.equal(isActionsTab(parseRoute(path)), false, path);
  });
});
