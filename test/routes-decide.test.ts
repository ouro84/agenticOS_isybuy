/// <reference lib="dom" />
// Route `/decider` (#41, ADR-0038, lot H) : `parseRoute` lit le chemin et le paramètre `run` de la query string ; un id mal
// encodé donne `run: null` (on ouvre l'écran, sans élément visé). Navigation à quatre onglets (ADR-0058) : `/runs` est la
// liste des runs, `/historique` et `/dashboard` deviennent des redirections, l'onglet Runs reste allumé sur `/decider`.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { decidePath } from '../web/src/decideModel.ts';
import { dashboardPath, historyPath, isActionsTab, isRunsTab, isSubjectsTab, parseRoute, runsPath } from '../web/src/routes.ts';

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
    assert.deepEqual(parseRoute('/runs?status=PANNE'), { name: 'runs' });
    assert.deepEqual(parseRoute('/runs/a%20b'), { name: 'run', id: 'a b' });
    assert.deepEqual(parseRoute('/decider-autre'), { name: 'not-found' });
  });
});

describe('liste des runs et anciennes adresses (ADR-0058)', () => {
  it('/runs, avec ou sans barre finale, est la liste ; historyPath et runsPath y mènent', () => {
    assert.deepEqual(parseRoute('/runs'), { name: 'runs' });
    assert.deepEqual(parseRoute('/runs/'), { name: 'runs' });
    assert.equal(historyPath(), '/runs');
    assert.equal(runsPath('?status=OK'), '/runs?status=OK');
    assert.equal(historyPath('?q=x'), runsPath('?q=x'));
  });
  it('/historique redirige vers /runs en gardant la query string', () => {
    assert.deepEqual(parseRoute('/historique'), { name: 'redirect', to: '/runs' });
    assert.deepEqual(parseRoute('/historique/'), { name: 'redirect', to: '/runs' });
    assert.deepEqual(parseRoute('/historique?status=PANNE,ECHEC&period=24h'), { name: 'redirect', to: '/runs?status=PANNE,ECHEC&period=24h' });
    assert.deepEqual(parseRoute('/historique', '?q=a%20b'), { name: 'redirect', to: '/runs?q=a%20b' });
  });
  it('/dashboard redirige vers l’Accueil ; dashboardPath y mène directement', () => {
    assert.deepEqual(parseRoute('/dashboard'), { name: 'redirect', to: '/' });
    assert.deepEqual(parseRoute('/dashboard/?x=1'), { name: 'redirect', to: '/' });
    assert.equal(dashboardPath(), '/');
  });
  it('/decider reste l’écran de décision (futur filtre de Runs)', () => {
    assert.deepEqual(parseRoute('/decider?run=x'), { name: 'decide', run: 'x' });
  });
});

describe('onglets allumés (ADR-0058)', () => {
  it('Runs : liste, détail d’un run et /decider ; rien d’autre', () => {
    for (const path of ['/runs', '/runs?status=OK', '/runs/x', '/decider', '/decider?run=x']) assert.equal(isRunsTab(parseRoute(path)), true, path);
    for (const path of ['/', '/actions', '/sujets', '/qualite']) assert.equal(isRunsTab(parseRoute(path)), false, path);
  });
  it('Lancer : liste, fiche d’une action et Qualité', () => {
    for (const path of ['/actions', '/actions/x', '/qualite']) assert.equal(isActionsTab(parseRoute(path)), true, path);
    assert.equal(isActionsTab(parseRoute('/runs')), false);
  });
  it('Sujets : liste, fiche et suivi', () => {
    for (const path of ['/sujets', '/sujets/x', '/sujets/x/suivi']) assert.equal(isSubjectsTab(parseRoute(path)), true, path);
    assert.equal(isSubjectsTab(parseRoute('/runs')), false);
  });
});
