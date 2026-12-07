/// <reference lib="dom" />
// Ancienne route `/decider` (#41, ADR-0038) : depuis ADR-0058, la file de décision est le filtre « À décider » de l'écran
// Runs (`/runs?view=a-decider`). `/decider` et `/decider?run=<id>` redirigent vers cette adresse, `?run=` gardé ; un id mal
// encodé ouvre la file sans élément visé. `/historique` et `/dashboard` sont aussi des redirections.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DECIDE_PATH, decidePath } from '../web/src/decideModel.ts';
import { DECIDE_VIEW, parseFilters } from '../web/src/filters.ts';
import { HISTORY_PATH, dashboardPath, historyPath, isActionsTab, isRunsTab, isSubjectsTab, parseRoute, runFromSearch, runsPath } from '../web/src/routes.ts';

describe('decidePath : le filtre « À décider » de Runs', () => {
  it('sans run : /runs?view=a-decider, la même adresse que HISTORY_PATH et DECIDE_VIEW', () => {
    assert.equal(decidePath(), '/runs?view=a-decider');
    assert.equal(DECIDE_PATH, `${HISTORY_PATH}?view=${DECIDE_VIEW}`);
  });

  it('avec un run : ?run= encodé, relu par runFromSearch, et le filtre reste « À décider »', () => {
    for (const id of ['a b', 'a&b=c', 'é/ü', '20261127-abc']) {
      const path = decidePath(id);
      const search = path.slice(path.indexOf('?'));
      assert.equal(runFromSearch(search), id, id);
      assert.equal(parseFilters(search).decide, true, id);
      assert.deepEqual(parseRoute(path), { name: 'runs' }, id);
    }
  });
});

describe('ancienne adresse /decider : redirection vers le filtre', () => {
  it('le chemin seul, avec ou sans barre finale', () => {
    assert.deepEqual(parseRoute('/decider'), { name: 'redirect', to: '/runs?view=a-decider' });
    assert.deepEqual(parseRoute('/decider/'), { name: 'redirect', to: '/runs?view=a-decider' });
  });

  it('?run=<id> est gardé, encodé, dans la query string ou à part', () => {
    assert.deepEqual(parseRoute('/decider?run=x'), { name: 'redirect', to: '/runs?view=a-decider&run=x' });
    assert.deepEqual(parseRoute('/decider/?run=x'), { name: 'redirect', to: '/runs?view=a-decider&run=x' });
    assert.deepEqual(parseRoute('/decider', '?run=x'), { name: 'redirect', to: '/runs?view=a-decider&run=x' });
    assert.deepEqual(parseRoute('/decider?run=a%20b'), { name: 'redirect', to: decidePath('a b') });
  });

  it('id mal encodé, vide ou absent : la file seule', () => {
    for (const path of ['/decider?run=%E0%A4%A', '/decider?run=%zz', '/decider?run=', '/decider?autre=1']) {
      assert.deepEqual(parseRoute(path), { name: 'redirect', to: '/runs?view=a-decider' }, path);
    }
  });

  it('les autres routes sont inchangées, query string comprise', () => {
    assert.deepEqual(parseRoute('/'), { name: 'home' });
    assert.deepEqual(parseRoute('/runs?status=PANNE'), { name: 'runs' });
    assert.deepEqual(parseRoute('/runs?view=a-decider&run=x'), { name: 'runs' });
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
});

describe('onglets allumés (ADR-0058)', () => {
  it('Runs : liste (filtre « À décider » compris) et détail d’un run ; rien d’autre', () => {
    for (const path of ['/runs', '/runs?status=OK', '/runs?view=a-decider', '/runs/x']) assert.equal(isRunsTab(parseRoute(path)), true, path);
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
