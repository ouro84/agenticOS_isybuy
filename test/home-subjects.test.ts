// Bande « Sujets récents » de l'accueil (#37, #39) : choix et ordre des sujets, « Ensuite » mis en phrase depuis `next`
// (calculé par le serveur, ADR-0032), CR à relire.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { NextItem, RunStatus, SubjectItem, TimelineNext } from '../web/src/api.ts';
import { bandCase, followedCount, recentSubjects, tileOf } from '../web/src/homeSubjects.ts';
import type { SubjectWithRun } from '../web/src/homeSubjects.ts';

const subject = (id: string, over: Partial<SubjectItem> = {}): SubjectItem => ({
  id, title: `Sujet ${id}`, status: 'actif', journeyId: 'produit', journey: null, notion: null, jira: [], createdAt: null, runs: 1, lastRun: null,
  prefill: {}, next: null, unread: 0, warnings: [], currentStep: null, toResume: [], ...over,
});
const run = (actionId: string, status: RunStatus, startedAt: string | null, createdAt = '2026-11-25T08:00:00.000Z', stepId: string | null = null, stepLabel: string | null = null) => ({
  id: 'r', actionId, stepId, stepLabel, status, createdAt, startedAt,
});
const item = (stepId: string, label: string, gesture: NextItem['gesture'] = 'lancer'): NextItem => ({ stepId, label, state: 'a-faire', gesture });
const next = (over: Partial<TimelineNext> = {}): TimelineNext => ({ anchor: null, principal: null, secondary: [], returns: [], running: [], end: null, ...over });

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
  const tile = (over: Partial<SubjectItem>) => tileOf(subject('a', over) as SubjectWithRun);

  it('« Ensuite » = l’étape principale du serveur, mise en phrase', () => {
    const result = tile({
      lastRun: run('spec', 'OK', '2026-11-25T09:00:00.000Z', undefined, 'spec'),
      next: next({ principal: item('recette', 'Recette'), secondary: [item('autre', 'Autre')] }),
      unread: 2,
    });
    assert.deepEqual(result.next, { kind: 'step', label: 'Recette' });
    assert.equal(result.unread, 2);
    assert.equal(result.when, '2026-11-25T09:00:00.000Z');
  });

  it('étape en cours : « en cours », qu’elle soit principale ou non', () => {
    assert.deepEqual(tile({ lastRun: run('spec', 'EN_COURS', null, undefined, 'spec'), next: next({ running: ['spec'], principal: item('spec', 'Spec', 'attendre') }) }).next, { kind: 'running' });
    assert.deepEqual(tile({ lastRun: run('spec', 'OK', null), next: next({ running: ['recette'], principal: item('autre', 'Autre') }) }).next, { kind: 'running' });
  });

  it('parcours terminé, fin du chemin, sujet clos', () => {
    assert.deepEqual(tile({ lastRun: run('rec', 'A_VALIDER', null), next: next({ end: 'complete' }) }).next, { kind: 'done' });
    assert.deepEqual(tile({ lastRun: run('rec', 'OK', null), next: next({ end: 'end-of-path' }) }).next, { kind: 'end' });
    assert.deepEqual(tile({ status: 'clos', lastRun: run('rec', 'OK', null), next: next({ end: 'closed' }) }).next, { kind: 'closed' });
  });

  it('dernière étape : libellé donné par le serveur, son identifiant seulement s’il est null ; null hors parcours', () => {
    assert.equal(tile({ lastRun: run('spec', 'OK', null, undefined, 'spec', 'Spécification') }).stepLabel, 'Spécification');
    assert.equal(tile({ lastRun: run('x', 'OK', null, undefined, 'maquette', null) }).stepLabel, 'maquette');
    assert.equal(tile({ lastRun: run('autre', 'OK', null) }).stepLabel, null, 'action hors parcours');
  });

  it('parcours inconnu (next null) : pas d’« Ensuite »', () => {
    const unknown = tile({ lastRun: run('spec', 'OK', null), next: null });
    assert.equal(unknown.stepLabel, null);
    assert.equal(unknown.next, null);
  });
});
