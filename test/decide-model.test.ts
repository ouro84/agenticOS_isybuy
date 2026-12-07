/// <reference lib="dom" />
// Modèle de la file « À décider » (#41) : comptes par geste, retard, « à relire », élément suivant.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { RunSummary } from '../web/src/api.ts';
import type { DecideItem, DecideKind, DecideQueue } from '../web/src/decideApi.ts';
import { DECIDE_PATH, decidePath, gestureTargets, isOverdue, nextOpen, outsideQueue, rereadOutsideQueue } from '../web/src/decideModel.ts';

function run(id: string): RunSummary {
  return {
    id, actionId: 'a', label: 'A', provider: 'p', runner: 'claude', status: 'OK', cause: null,
    createdAt: '2026-11-20T08:00:00.000Z', startedAt: null, endedAt: '2026-11-20T09:00:00.000Z', durationMs: null, costUsd: null,
    sessionId: null, parentRunId: null, readAt: null, hasTranscript: true, outputsCount: 0, queued: false, queuePosition: null,
    stopRequestedAt: null,
  };
}
function item(kind: DecideKind, id: string, over: Partial<DecideItem> = {}): DecideItem {
  return { kind, run: run(id), decideOn: id, waitingSince: '2026-11-20T09:00:00.000Z', subject: null, ...over };
}
const prop = (id: string, over: Partial<NonNullable<DecideItem['proposals']>> = {}) =>
  item('proposition', id, { proposals: { total: 2, grantable: 2, authorizable: true, tools: ['mcp__n__a'], ...over } });

const MAQUETTE: DecideItem[] = [
  item('question', 'q1', { questions: { total: 2, blocking: 1 } }),
  prop('p1'),
  prop('p2'),
  item('recette', 'r1'),
];

const ids = (xs: DecideItem[]) => xs.map((x) => x.run.id);

describe('gestureTargets : brouillon (#46)', () => {
  it('se classe, ne se refuse pas et n’a pas de « Relu » groupé', () => {
    const list = [item('brouillon', 'b1'), item('recette', 'r1'), item('question', 'q1')];
    assert.deepEqual(ids(gestureTargets(list, 'classify')), ['b1', 'r1', 'q1']);
    assert.deepEqual(ids(gestureTargets(list, 'authorize')), ['r1']);
    assert.deepEqual(ids(gestureTargets(list, 'refuse')), []);
  });
  it('nextOpen passe d’un brouillon à son voisin', () => {
    assert.equal(nextOpen([item('brouillon', 'b1'), item('brouillon', 'b2')], 'b1'), 'b2');
  });
});

describe('gestureTargets : comptes de la maquette', () => {
  it('1 question, 2 propositions, 1 recette : autoriser 3, refuser 2, classer 2', () => {
    assert.deepEqual(ids(gestureTargets(MAQUETTE, 'authorize')), ['p1', 'p2', 'r1']);
    assert.deepEqual(ids(gestureTargets(MAQUETTE, 'refuse')), ['p1', 'p2']);
    assert.deepEqual(ids(gestureTargets(MAQUETTE, 'classify')), ['q1', 'r1']);
  });
  it('une collecte de pièces se classe (tout écarter), ne s\'autorise pas et ne se refuse pas (#77)', () => {
    const items = [item('pieces', 'c1', { pieces: { total: 5, subjects: 3 } }), item('recette', 'r1')];
    assert.deepEqual(ids(gestureTargets(items, 'classify')), ['c1', 'r1']);
    assert.deepEqual(ids(gestureTargets(items, 'authorize')), ['r1']);
    assert.deepEqual(ids(gestureTargets(items, 'refuse')), []);
  });
  it('une proposition non autorisable sort d\'« authorize » mais reste refusable', () => {
    const items = [prop('p1', { authorizable: false }), prop('p2')];
    assert.deepEqual(ids(gestureTargets(items, 'authorize')), ['p2']);
    assert.deepEqual(ids(gestureTargets(items, 'refuse')), ['p1', 'p2']);
  });
  it('une proposition sans proposition accordable sort d\'« authorize »', () => {
    assert.deepEqual(ids(gestureTargets([prop('p1', { grantable: 0 })], 'authorize')), []);
  });
  it('une proposition sans bloc de propositions n\'est pas autorisable', () => {
    assert.deepEqual(ids(gestureTargets([item('proposition', 'p1')], 'authorize')), []);
  });
  it('une révision non validable sort d\'« authorize » mais se classe', () => {
    const items = [item('revision', 'v1', { validatable: false }), item('revision', 'v2', { validatable: true })];
    assert.deepEqual(ids(gestureTargets(items, 'authorize')), ['v2']);
    assert.deepEqual(ids(gestureTargets(items, 'classify')), ['v1', 'v2']);
  });
  it('une proposition ne se classe pas', () => {
    assert.deepEqual(gestureTargets([prop('p1')], 'classify'), []);
  });
  it('une question ne s\'autorise ni ne se refuse', () => {
    const q = item('question', 'q1');
    assert.deepEqual(gestureTargets([q], 'authorize'), []);
    assert.deepEqual(gestureTargets([q], 'refuse'), []);
  });
  it('garde l\'ordre reçu', () => {
    assert.deepEqual(ids(gestureTargets([item('recette', 'z'), item('recette', 'a')], 'authorize')), ['z', 'a']);
  });
});

describe('decidePath (filtre « À décider » de Runs, ADR-0058)', () => {
  it('sans run : /runs?view=a-decider', () => {
    assert.equal(DECIDE_PATH, '/runs?view=a-decider');
    assert.equal(decidePath(), '/runs?view=a-decider');
  });
  it('encode l\'identifiant', () => {
    assert.equal(decidePath('a b'), '/runs?view=a-decider&run=a%20b');
    assert.equal(decidePath('a&b=c'), '/runs?view=a-decider&run=a%26b%3Dc');
  });
  it('un identifiant vide donne la file seule', () => {
    assert.equal(decidePath(''), '/runs?view=a-decider');
  });
});

describe('rereadOutsideQueue', () => {
  const queue = (...runs: DecideItem[]): DecideQueue => ({
    items: runs, total: runs.length, byKind: { question: 0, proposition: 0, revision: 0, recette: 0, pieces: 0, brouillon: 0 },
  });
  it('boîte CR moins la file, par id de run', () => {
    assert.equal(rereadOutsideQueue([{ id: 'a' }, { id: 'b' }, { id: 'c' }], queue(prop('b'))), 2);
  });
  it('un élément de la file absent de la boîte ne retire rien', () => {
    assert.equal(rereadOutsideQueue([{ id: 'a' }], queue(item('recette', 'z'))), 1);
  });
  it('compare l\'id du run affiché, pas decideOn', () => {
    assert.equal(rereadOutsideQueue([{ id: 'suite' }, { id: 'racine' }], queue(item('revision', 'suite', { decideOn: 'racine' }))), 1);
  });
  it('boîte vide, file vide', () => {
    assert.equal(rereadOutsideQueue([], queue()), 0);
  });
});

describe('outsideQueue', () => {
  const queue = (...runs: DecideItem[]): DecideQueue => ({
    items: runs, total: runs.length, byKind: { question: 0, proposition: 0, revision: 0, recette: 0, pieces: 0, brouillon: 0 },
  });
  it('garde les éléments de la boîte hors file, dans l’ordre', () => {
    assert.deepEqual(outsideQueue([{ id: 'a' }, { id: 'b' }, { id: 'c' }], queue(prop('b'))).map((i) => i.id), ['a', 'c']);
  });
  it('file inconnue (null) : la boîte entière', () => {
    assert.equal(outsideQueue([{ id: 'a' }, { id: 'b' }], null).length, 2);
  });
  it('rereadOutsideQueue en est la longueur', () => {
    assert.equal(rereadOutsideQueue([{ id: 'a' }, { id: 'b' }], queue(prop('a'))), outsideQueue([{ id: 'a' }, { id: 'b' }], queue(prop('a'))).length);
  });
});

describe('isOverdue', () => {
  const DAY = 86_400_000;
  const since = Date.parse('2026-11-20T09:00:00.000Z');
  const it1 = item('recette', 'r');
  it('au seuil exact : pas en retard (« plus de n jours »)', () => {
    assert.equal(isOverdue(it1, since + 3 * DAY, 3), false);
  });
  it('une milliseconde de plus : en retard', () => {
    assert.equal(isOverdue(it1, since + 3 * DAY + 1, 3), true);
  });
  it('avant le seuil : pas en retard', () => {
    assert.equal(isOverdue(it1, since + DAY, 3), false);
  });
  it('date illisible : jamais en retard', () => {
    assert.equal(isOverdue({ ...it1, waitingSince: 'pas une date' }, since + 99 * DAY, 3), false);
  });
});

describe('nextOpen', () => {
  const list = [item('question', 'a'), prop('b'), item('recette', 'c')];
  it('l\'élément suivant', () => {
    assert.equal(nextOpen(list, 'a'), 'b');
    assert.equal(nextOpen(list, 'b'), 'c');
  });
  it('sinon le précédent', () => {
    assert.equal(nextOpen(list, 'c'), 'b');
  });
  it('seul ou liste vide : null', () => {
    assert.equal(nextOpen([item('recette', 'a')], 'a'), null);
    assert.equal(nextOpen([], 'a'), null);
  });
  it('id absent de la liste : null', () => {
    assert.equal(nextOpen(list, 'zzz'), null);
  });
  it('reconnaît une révision par son decideOn', () => {
    const l = [item('revision', 'suite', { decideOn: 'racine' }), item('recette', 'r')];
    assert.equal(nextOpen(l, 'racine'), 'r');
    assert.equal(nextOpen(l, 'suite'), 'r');
  });
});
