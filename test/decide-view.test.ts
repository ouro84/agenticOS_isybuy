// Logique pure de l'écran « À décider » (#41) : groupes, retard, sélection, déplacement J et K, lien profond.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { DecideItem, DecideKind } from '../web/src/decideApi.ts';
import { decidedInfo, findWanted, launchedMark, GROUP_TITLES, gestureButtonSelector, nextAfter, typingTarget, viewedAfterOpen, checkState, flatten, groupQueue, headCounts, itemTitle, kindChip, lateDays, lateLabel, neighbour, toggleGroup } from '../web/src/decideView.ts';

const NOW = Date.parse('2026-11-27T12:00:00Z');
const DAY = 86_400_000;

function item(id: string, kind: DecideKind, daysAgo: number, extra: Partial<DecideItem> = {}): DecideItem {
  const since = new Date(NOW - daysAgo * DAY).toISOString();
  return { kind, decideOn: id, waitingSince: since, subject: null, run: { id, label: 'product-spec', paramPreview: null } as unknown as DecideItem['run'], ...extra };
}

describe('groupQueue', () => {
  const items = [item('r1', 'recette', 1), item('q2', 'question', 1), item('q1', 'question', 5), item('p1', 'proposition', 2)];
  it('suit l’ordre des groupes, le plus ancien d’abord, et omet un groupe vide', () => {
    const groups = groupQueue(items);
    assert.deepEqual(groups.map((g) => g.title), ['Questions', 'Propositions', 'Recettes']);
    assert.deepEqual(groups[0]?.items.map((i) => i.run.id), ['q1', 'q2']);
    assert.deepEqual(flatten(groups).map((i) => i.run.id), ['q1', 'q2', 'p1', 'r1']);
  });
  it('écarte les éléments déjà décidés', () => {
    assert.deepEqual(flatten(groupQueue(items, new Set(['q1', 'p1']))).map((i) => i.run.id), ['q2', 'r1']);
  });
});

describe('groupe « Pièces à trier » (#77)', () => {
  it('vient après les recettes ; la puce dit les pièces et les sujets', () => {
    const items = [item('c1', 'pieces', 1, { pieces: { total: 5, subjects: 3 } }), item('r1', 'recette', 1), item('q1', 'question', 1)];
    const groups = groupQueue(items);
    assert.deepEqual(groups.map((g) => g.title), ['Questions', 'Recettes', 'Pièces à trier']);
    assert.equal(kindChip(items[0]!), '5\u00a0pièces · 3\u00a0sujets');
    assert.equal(kindChip(item('c2', 'pieces', 1, { pieces: { total: 1, subjects: 1 } })), '1\u00a0pièce · 1\u00a0sujet');
    assert.equal(kindChip(item('c3', 'pieces', 1)), null);
  });
  it('une collecte tranchée sort de la file avec sa trace, sans annulation', () => {
    assert.deepEqual(decidedInfo('pieces-decided'), { verb: 'Pièces tranchées', cancel: null, follow: false });
  });
  it('les pièces à trier précèdent les brouillons (#46, #77)', () => {
    const groups = groupQueue([item('b1', 'brouillon', 1), item('c1', 'pieces', 1), item('r1', 'recette', 1)]);
    assert.deepEqual(groups.map((g) => g.title), ['Recettes', 'Pièces à trier', 'Brouillons']);
  });
});

describe('brouillon (#46)', () => {
  it('le groupe « Brouillons » suit « Recettes »', () => {
    const groups = groupQueue([item('b1', 'brouillon', 1), item('r1', 'recette', 1), item('q1', 'question', 1)]);
    assert.deepEqual(groups.map((g) => g.title), ['Questions', 'Recettes', 'Brouillons']);
    assert.equal(GROUP_TITLES.brouillon, 'Brouillons');
  });
  it('aucune puce de nature : la marque « Lancé par » et le sujet disent le reste', () => {
    assert.equal(kindChip(item('b', 'brouillon', 1)), null);
  });
  it('« Relu » et « Classer » s’annulent par la route brouillon, sans suite', () => {
    assert.deepEqual(decidedInfo('brouillon-read'), { verb: 'Brouillon relu', cancel: 'brouillon', follow: false });
    assert.deepEqual(decidedInfo('brouillon-classified'), { verb: 'Brouillon classé', cancel: 'brouillon', follow: false });
  });
  const withRun = (over: Record<string, unknown>) => item('b', 'brouillon', 1, { run: { id: 'b', label: 'x', paramPreview: null, ...over } as unknown as DecideItem['run'] });
  it('launchedMark : la source d’un déclencheur, jamais la clé', () => {
    assert.equal(launchedMark(withRun({ automatic: 'declencheur', automaticSource: 'sonde-jira' })), 'sonde-jira');
  });
  it('launchedMark : source illisible, « auto » ; run manuel ou geste, rien', () => {
    assert.equal(launchedMark(withRun({ automatic: 'declencheur', automaticSource: '<b>x</b>' })), 'auto');
    assert.equal(launchedMark(withRun({ automatic: 'declencheur', automaticSource: null })), 'auto');
    assert.equal(launchedMark(withRun({ automatic: 'geste', automaticSource: null })), null);
    assert.equal(launchedMark(withRun({})), null);
  });
});

describe('retard', () => {
  it('au-delà du seuil seulement, en jours entiers', () => {
    assert.equal(lateDays(item('a', 'question', 3), NOW, 3), null);
    assert.equal(lateDays(item('a', 'question', 4.5), NOW, 3), 4);
  });
  it('libellé au singulier et au pluriel', () => {
    assert.equal(lateLabel(1), 'en retard depuis 1 jour');
    assert.equal(lateLabel(4), 'en retard depuis 4 jours');
  });
  it('compte les éléments et les retards', () => {
    assert.deepEqual(headCounts([item('a', 'question', 9), item('b', 'question', 1)], NOW, 3), { total: 2, late: 1 });
  });
});

describe('lignes', () => {
  it('titre : paramètre principal, sinon action', () => {
    assert.deepEqual(itemTitle(item('a', 'question', 1)), { title: 'product-spec', action: null });
    const withParam = item('a', 'question', 1);
    withParam.run = { ...withParam.run, paramPreview: { name: 'ticket', value: ' IDT-1 ', truncated: false, others: 0 } };
    assert.deepEqual(itemTitle(withParam), { title: 'IDT-1', action: 'product-spec' });
  });
  it('puce de nature : questions et propositions seulement', () => {
    assert.equal(kindChip(item('a', 'question', 1, { questions: { total: 4, blocking: 1 } })), '4 questions');
    assert.equal(kindChip(item('a', 'proposition', 1, { proposals: { total: 1, grantable: 1, authorizable: true, tools: [] } })), '1 proposition');
    assert.equal(kindChip(item('a', 'recette', 1)), null);
  });
});

describe('sélection', () => {
  const items = [item('a', 'question', 1), item('b', 'question', 2)];
  it('état de la case de groupe', () => {
    assert.equal(checkState(items, new Set()), 'none');
    assert.equal(checkState(items, new Set(['a'])), 'some');
    assert.equal(checkState(items, new Set(['a', 'b'])), 'all');
  });
  it('coche tout, puis décoche tout', () => {
    const all = toggleGroup(items, new Set(['a']));
    assert.deepEqual([...all].sort(), ['a', 'b']);
    assert.equal(toggleGroup(items, all).size, 0);
  });
});

describe('J et K, lien profond', () => {
  const items = [item('a', 'question', 1), item('b', 'question', 2), item('c', 'recette', 3)];
  it('avance, recule, reste aux bords', () => {
    assert.equal(neighbour(items, 'a', 1), 'b');
    assert.equal(neighbour(items, 'a', -1), 'a');
    assert.equal(neighbour(items, 'c', 1), 'c');
  });
  it('sans élément ouvert, J prend le premier et K le dernier', () => {
    assert.equal(neighbour(items, null, 1), 'a');
    assert.equal(neighbour(items, null, -1), 'c');
    assert.equal(neighbour([], null, 1), null);
  });
});

describe('correction 1 : focus, vu, saisie', () => {
  const items = [item('a', 'question', 1), item('b', 'question', 2), item('c', 'recette', 3), item('d', 'recette', 4)];
  it('nextAfter : le suivant dans la liste hors éléments retirés, sinon le précédent, sinon null', () => {
    assert.equal(nextAfter(items, new Set(['b'])), 'c');
    assert.equal(nextAfter(items, new Set(['b', 'c'])), 'd');
    assert.equal(nextAfter(items, new Set(['c', 'd'])), 'b');
    assert.equal(nextAfter(items, new Set(['a', 'b', 'c', 'd'])), null);
    assert.equal(nextAfter(items, new Set(['a', 'c'])), 'b');
  });
  it('viewedAfterOpen : seule une ouverture par geste compte', () => {
    assert.equal(viewedAfterOpen(new Set(), 'a', 'auto').has('a'), false);
    assert.equal(viewedAfterOpen(new Set(), 'a', 'user').has('a'), true);
    assert.equal(viewedAfterOpen(new Set(['b']), 'a', 'auto').has('b'), true);
  });
  it('typingTarget : J et K passent sur une case, un radio ou un bouton, pas sur un champ de texte', () => {
    assert.equal(typingTarget({ tag: 'input', type: 'checkbox', editable: false }), false);
    assert.equal(typingTarget({ tag: 'input', type: 'radio', editable: false }), false);
    assert.equal(typingTarget({ tag: 'input', type: 'button', editable: false }), false);
    assert.equal(typingTarget({ tag: 'input', type: 'text', editable: false }), true);
    assert.equal(typingTarget({ tag: 'textarea', type: null, editable: false }), true);
    assert.equal(typingTarget({ tag: 'select', type: null, editable: false }), true);
    assert.equal(typingTarget({ tag: 'div', type: null, editable: true }), true);
    assert.equal(typingTarget({ tag: 'button', type: null, editable: false }), false);
  });
});

describe('revue finale : trace par geste, lien profond, focus du récapitulatif', () => {
  it('decidedInfo : classer sans répondre se trace « Questions classées », annulable, sans « Voir la suite » (point 1)', () => {
    assert.deepEqual(decidedInfo('questions-classified'), { verb: 'Questions classées', cancel: 'decision', follow: false });
    assert.deepEqual(decidedInfo('questions-sent'), { verb: 'Questions traitées', cancel: null, follow: true });
  });
  it('decidedInfo : les autres gestes gardent leur trace', () => {
    assert.deepEqual(decidedInfo('authorized'), { verb: 'Autorisée', cancel: null, follow: true });
    assert.deepEqual(decidedInfo('refused'), { verb: 'Refusée', cancel: 'decision', follow: false });
    assert.deepEqual(decidedInfo('revision-classified'), { verb: 'Révision classée', cancel: 'decision', follow: false });
    assert.deepEqual(decidedInfo('revision-validated'), { verb: 'Révision validée', cancel: 'decision', follow: false });
    assert.deepEqual(decidedInfo('recette-classified'), { verb: 'Recette classée', cancel: 'recette', follow: false });
    assert.deepEqual(decidedInfo('recette-done'), { verb: 'Recette faite', cancel: 'recette', follow: false });
  });
  it('findWanted : l’id du run affiché ou celui qui reçoit le geste (decideOn) ouvre la ligne (point 3)', () => {
    const rev = { ...item('shown', 'revision', 1), decideOn: 'root' };
    const items = [item('a', 'question', 1), rev];
    assert.equal(findWanted(items, 'a'), 'a');
    assert.equal(findWanted(items, 'shown'), 'shown');
    assert.equal(findWanted(items, 'root'), 'shown');
    assert.equal(findWanted(items, 'absent'), null);
  });
  it('gestureButtonSelector : retrouve le bouton de geste qui a armé le récapitulatif (point 4)', () => {
    assert.equal(gestureButtonSelector('authorize'), '[data-gesture="authorize"]');
    assert.equal(gestureButtonSelector('classify'), '[data-gesture="classify"]');
    assert.equal(gestureButtonSelector('refuse'), '[data-gesture="refuse"]');
  });
});
