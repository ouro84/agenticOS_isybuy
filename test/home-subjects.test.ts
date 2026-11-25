// Bande « Sujets récents » de l'accueil (#37) : choix et ordre des sujets, « Ensuite » (règle D18), CR à relire.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { RunStatus, SubjectItem, SubjectStep } from '../web/src/api.ts';
import { bandCase, followedCount, recentSubjects, tileOf } from '../web/src/homeSubjects.ts';
import type { SubjectWithRun } from '../web/src/homeSubjects.ts';

const step = (id: string, label: string, actionId: string | null, status: RunStatus | null): SubjectStep => ({
  id, label, kind: actionId ? 'action' : 'jalon', action: actionId ? { id: actionId, label } : null, declaredAction: null, reason: null, after: [],
  runs: status ? 1 : 0, lastRun: status ? { id: `r-${id}`, status, createdAt: '2026-11-25T10:00:00.000Z' } : null,
});

const subject = (id: string, over: Partial<SubjectItem> = {}): SubjectItem => ({
  id, title: `Sujet ${id}`, status: 'actif', journeyId: 'produit', journey: null, notion: null, jira: [], createdAt: null, runs: 1, lastRun: null,
  prefill: {}, steps: [], unread: 0, warnings: [], ...over,
});
const run = (actionId: string, status: RunStatus, startedAt: string | null, createdAt = '2026-11-25T08:00:00.000Z') => ({ id: 'r', actionId, status, createdAt, startedAt });

describe('recentSubjects', () => {
  it('actifs avec run seulement, dernier run le plus récent d’abord (début, sinon création), quatre au plus', () => {
    const items = [
      subject('a', { lastRun: run('x', 'OK', '2026-11-25T09:00:00.000Z') }),
      subject('b', { lastRun: run('x', 'OK', null, '2026-11-25T11:00:00.000Z') }),
      subject('c'),
      subject('d', { status: 'clos', lastRun: run('x', 'OK', '2026-11-25T12:00:00.000Z') }),
      subject('e', { lastRun: run('x', 'OK', '2026-11-25T10:00:00.000Z') }),
      subject('f', { lastRun: run('x', 'OK', '2026-11-24T10:00:00.000Z') }),
      subject('g', { lastRun: run('x', 'OK', '2026-11-23T10:00:00.000Z') }),
    ];
    assert.deepEqual(recentSubjects(items).map((entry) => entry.id), ['b', 'e', 'a', 'f']);
    assert.deepEqual(recentSubjects(items, 6).map((entry) => entry.id), ['b', 'e', 'a', 'f', 'g']);
  });
});

describe('bandCase / followedCount', () => {
  it('aucun sujet suivi (les clos ne comptent pas), sujets sans run, ou liste', () => {
    assert.equal(bandCase([]), 'none');
    assert.equal(bandCase([subject('a', { status: 'clos', lastRun: run('x', 'OK', null) })]), 'none');
    assert.equal(bandCase([subject('a'), subject('b')]), 'norun');
    assert.equal(followedCount([subject('a'), subject('b'), subject('c', { status: 'clos' })]), 2);
    assert.equal(bandCase([subject('a'), subject('b', { lastRun: run('x', 'OK', null) })]), 'list');
  });
});

describe('tileOf', () => {
  const steps = (last: RunStatus | null) => [step('cad', 'Cadrage', null, null), step('spec', 'Spécification', 'spec', last), step('rec', 'Recette', 'rec', null)];
  const tile = (over: Partial<SubjectItem>) => tileOf(subject('a', over) as SubjectWithRun);

  it('dernière étape = étape de l’action du dernier run ; « Ensuite » = première étape à action après le repère', () => {
    const result = tile({ lastRun: run('spec', 'OK', '2026-11-25T09:00:00.000Z'), steps: steps('OK'), unread: 2 });
    assert.equal(result.stepLabel, 'Spécification');
    assert.deepEqual(result.next, { kind: 'step', label: 'Recette' });
    assert.equal(result.unread, 2);
    assert.equal(result.when, '2026-11-25T09:00:00.000Z');
  });

  it('dernier run en échec : l’étape se reprend, elle est proposée (D18)', () => {
    assert.deepEqual(tile({ lastRun: run('spec', 'ECHEC', null), steps: steps('ECHEC') }).next, { kind: 'step', label: 'Spécification' });
  });

  it('dernier run en cours : « à la fin de ce run » ; parcours fini : « parcours terminé »', () => {
    assert.deepEqual(tile({ lastRun: run('spec', 'EN_COURS', null), steps: steps('EN_COURS') }).next, { kind: 'running' });
    const done = [step('spec', 'Spécification', 'spec', 'OK'), step('rec', 'Recette', 'rec', 'A_VALIDER')];
    assert.deepEqual(tile({ lastRun: run('rec', 'A_VALIDER', null), steps: done }).next, { kind: 'done' });
  });

  it('run en cours hors parcours : « à la fin de ce run » seulement sur une étape du parcours, sinon l’étape suivante (D18)', () => {
    assert.deepEqual(tile({ lastRun: run('autre', 'EN_COURS', null), steps: steps('OK') }).next, { kind: 'step', label: 'Recette' });
    assert.deepEqual(tile({ lastRun: run('autre', 'EN_COURS', null), steps: steps(null) }).next, { kind: 'step', label: 'Spécification' });
  });

  it('parcours inconnu (sans étapes) ou action hors parcours : pas d’étape ni d’« Ensuite »', () => {
    const unknown = tile({ lastRun: run('spec', 'OK', null), steps: [] });
    assert.equal(unknown.stepLabel, null);
    assert.equal(unknown.next, null);
    assert.equal(tile({ lastRun: run('autre', 'OK', null), steps: steps('OK') }).stepLabel, null);
    assert.equal(tile({ lastRun: run('spec', 'EN_COURS', null), steps: [] }).next, null);
  });
});
