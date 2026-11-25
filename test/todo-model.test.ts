// Modèle pur de la to-do Notion côté web (#37, ADR-0030) : groupes, état du bandeau, âge, recherche de la palette.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { TodoItemView, TodoReadyView } from '../web/src/api.ts';
import {
  COLLAPSED_LANE_SHOWN, TODO_STALE_MS, bandState, groupTodo, hasList, matchFollowItems, matchesRefreshCommand, readAgeMinutes, readoutOf,
  refreshIsPrimary, safeHref, journeySummary, stripLineOf,
} from '../web/src/todoModel.ts';

const NOW = Date.parse('2026-11-25T14:50:00.000Z');
const minutesAgo = (n: number): string => new Date(NOW - n * 60_000).toISOString();

const item = (title: string, horizon: TodoItemView['horizon'], extra: Partial<TodoItemView> = {}): TodoItemView => ({
  title, url: `https://www.notion.so/${encodeURIComponent(title)}`, status: 'Idée', horizon, jiraUrl: null, jiraKey: null, subjectId: null, ...extra,
});

const view = (over: Partial<TodoReadyView> = {}): TodoReadyView => ({
  available: true, actionId: 'notion-todo', items: [item('A', 'Now')], truncated: false, readAt: minutesAgo(3), cacheRunId: 'run-1',
  runningRunId: null, runningSince: null, lastFailure: null, journeys: [{ id: 'produit', label: 'Produit', stepCount: 5, first: 'Cadrage', last: 'Recette' }], ...over,
});

describe('groupTodo', () => {
  it('range par horizon, garde l’ordre du cache, montre Now, Next et Later même vides', () => {
    const lanes = groupTodo([item('a', 'Later'), item('b', 'Now'), item('c', 'Now')]);
    assert.deepEqual(lanes.map((lane) => [lane.id, lane.items.map((entry) => entry.title)]), [
      ['now', ['b', 'c']],
      ['next', []],
      ['later', ['a']],
    ]);
  });

  it('ajoute « Sans horizon » seulement s’il a des lignes', () => {
    assert.equal(groupTodo([item('a', 'Now')]).some((lane) => lane.id === 'none'), false);
    const lanes = groupTodo([item('a', null), item('b', 'Next')]);
    assert.deepEqual(lanes.map((lane) => lane.label), ['Now', 'Next', 'Later', 'Sans horizon']);
    assert.equal(lanes[3]?.items[0]?.title, 'a');
  });

  it('replie les couloirs au-delà de deux lignes (constante partagée avec le composant)', () => {
    assert.equal(COLLAPSED_LANE_SHOWN, 2);
  });
});

describe('âge de la lecture', () => {
  it('arrondit à la minute inférieure, jamais négatif, null sans date lisible', () => {
    assert.equal(readAgeMinutes(minutesAgo(42), NOW), 42);
    assert.equal(readAgeMinutes(new Date(NOW + 5 * 60_000).toISOString(), NOW), 0);
    assert.equal(readAgeMinutes(null, NOW), null);
    assert.equal(readAgeMinutes('pas une date', NOW), null);
  });

  it('Rafraîchir est primaire au-delà de 30 minutes ou sans lecture, pas avant', () => {
    assert.equal(refreshIsPrimary(view({ readAt: minutesAgo(30) }), NOW), false);
    assert.equal(refreshIsPrimary(view({ readAt: new Date(NOW - TODO_STALE_MS - 1).toISOString() }), NOW), true);
    assert.equal(refreshIsPrimary(view({ readAt: null }), NOW), true);
    assert.equal(refreshIsPrimary(view({ readAt: minutesAgo(3) }), NOW), false);
  });
});

describe('état du bandeau', () => {
  it('frais, ancienne, tronquée, vide, jamais lue', () => {
    assert.equal(bandState(view(), NOW), 'fresh');
    assert.equal(bandState(view({ readAt: minutesAgo(42) }), NOW), 'stale');
    assert.equal(bandState(view({ truncated: true }), NOW), 'truncated');
    assert.equal(bandState(view({ items: [] }), NOW), 'empty');
    assert.equal(bandState(view({ items: [], readAt: null, cacheRunId: null }), NOW), 'never');
  });

  it('lecture en cours et échec passent avant les autres, et la liste reste montrée', () => {
    const reading = view({ runningRunId: 'run-2', readAt: minutesAgo(90), truncated: true, lastFailure: { runId: 'run-0', at: minutesAgo(1), status: 'PANNE' } });
    assert.equal(bandState(reading, NOW), 'reading');
    assert.equal(hasList(reading), true);
    const failed = view({ lastFailure: { runId: 'run-3', at: minutesAgo(1), status: 'PANNE' } });
    assert.equal(bandState(failed, NOW), 'failed');
    assert.equal(hasList(failed), true);
  });

  it('échec sans liste gardée : l’état reste « échec », sans liste', () => {
    const failed = view({ items: [], readAt: null, cacheRunId: null, lastFailure: { runId: 'run-3', at: minutesAgo(1), status: 'ECHEC' } });
    assert.equal(bandState(failed, NOW), 'failed');
    assert.equal(hasList(failed), false);
    assert.equal(readoutOf(failed, 'failed', NOW).detail, 'aucune liste gardée ·');
  });

  it('le relevé renvoie au run en cours ou au CR de l’échec', () => {
    const reading = view({ runningRunId: 'run-2' });
    assert.deepEqual(readoutOf(reading, 'reading', NOW).link, { label: 'voir le run', runId: 'run-2' });
    const failed = view({ lastFailure: { runId: 'run-3', at: minutesAgo(1), status: 'PANNE' } });
    const readout = readoutOf(failed, 'failed', NOW);
    assert.equal(readout.glyph, 'ECHEC');
    assert.deepEqual(readout.link, { label: 'voir le CR', runId: 'run-3' });
    assert.equal(readoutOf(view(), 'fresh', NOW).link, null);
  });

  it('une lecture ancienne dit son âge, une liste tronquée dit son nombre de lignes', () => {
    assert.match(readoutOf(view({ readAt: minutesAgo(42) }), 'stale', NOW).value, /42/);
    assert.equal(readoutOf(view({ truncated: true, items: [item('a', 'Now'), item('b', 'Now')] }), 'truncated', NOW).detail, '2 lignes, liste tronquée');
    assert.equal(readoutOf(view({ items: [], readAt: null }), 'never', NOW).detail, 'jamais lue');
  });
});

describe('lien Notion', () => {
  it('ne rend un lien que pour une adresse http(s)', () => {
    assert.equal(safeHref('https://www.notion.so/x'), 'https://www.notion.so/x');
    assert.equal(safeHref('javascript:alert(1)'), null);
    assert.equal(safeHref('data:text/html,x'), null);
  });
});

describe('palette', () => {
  const items = [
    item('Facture – Rapprochement automatique', 'Now', { jiraKey: 'IDT-1287', status: 'Engagé' }),
    item('Achat – Validation multi-niveaux', 'Now', { subjectId: 'achat-validation' }),
    item('Budget – Alerte de dépassement', 'Next'),
    item('Inventaire – Comptage tournant', 'Later'),
    item('Veille – Facture électronique', null),
  ];

  it('la commande de lecture répond à son libellé et à ses mots-clés, toujours sans texte', () => {
    assert.equal(matchesRefreshCommand(''), true);
    assert.equal(matchesRefreshCommand('notion'), true);
    assert.equal(matchesRefreshCommand('rafraichir'), true);
    assert.equal(matchesRefreshCommand('lecture todo'), true);
    assert.equal(matchesRefreshCommand('budget'), false);
  });

  it('aucune ligne « Suivre » sans texte ; jamais une ligne déjà suivie', () => {
    assert.deepEqual(matchFollowItems(items, ''), []);
    assert.equal(matchFollowItems(items, 'achat').length, 0);
  });

  it('un mot-clé du groupe montre les lignes non suivies, Now d’abord', () => {
    const titles = matchFollowItems(items, 'notion').map((entry) => entry.title);
    assert.deepEqual(titles, ['Facture – Rapprochement automatique', 'Budget – Alerte de dépassement', 'Inventaire – Comptage tournant', 'Veille – Facture électronique']);
  });

  it('un texte filtre par titre, statut, horizon et clé Jira, sans accents ni casse ; « suivre » ne filtre rien', () => {
    assert.deepEqual(matchFollowItems(items, 'suivre fact').map((entry) => entry.title), ['Facture – Rapprochement automatique', 'Veille – Facture électronique']);
    assert.deepEqual(matchFollowItems(items, 'idt-1287').map((entry) => entry.title), ['Facture – Rapprochement automatique']);
    assert.deepEqual(matchFollowItems(items, 'later').map((entry) => entry.title), ['Inventaire – Comptage tournant']);
    assert.deepEqual(matchFollowItems(items, 'engage').map((entry) => entry.title), ['Facture – Rapprochement automatique']);
    assert.deepEqual(matchFollowItems(items, 'DEPASSEMENT').map((entry) => entry.title), ['Budget – Alerte de dépassement']);
  });
});

describe('bande d’accueil et résumé des parcours', () => {
  it('une lecture en cours dit son heure de début ; sans date, « En cours »', () => {
    const withSince = readoutOf(view({ runningRunId: 'run-2', runningSince: minutesAgo(2) }), 'reading', NOW);
    assert.equal(withSince.label, 'Lecture en cours depuis');
    assert.match(withSince.value, /^\d{2}:\d{2}$/);
    const without = readoutOf(view({ runningRunId: 'run-2' }), 'reading', NOW);
    assert.equal(without.label, 'Lecture en cours');
    assert.equal(without.value, 'En cours');
  });

  it('journeySummary : N étapes de A à B, une étape, aucune', () => {
    assert.equal(journeySummary({ stepCount: 5, first: 'Cadrage', last: 'Recette' }), '5 étapes · de Cadrage à Recette');
    assert.equal(journeySummary({ stepCount: 1, first: 'Cadrage', last: 'Cadrage' }), '1 étape · Cadrage');
    assert.equal(journeySummary({ stepCount: 0, first: null, last: null }), 'aucune étape');
  });

  it('stripLineOf : une phrase par état, avec le lien du run ou du CR', () => {
    const reading = stripLineOf(view({ runningRunId: 'run-2', runningSince: minutesAgo(1) }), 'reading', NOW);
    assert.equal(reading.glyph, 'EN_COURS');
    assert.deepEqual(reading.link, { label: 'voir le run', runId: 'run-2' });
    assert.equal(reading.parts[0]!.text, 'Lecture en cours');
    const failed = stripLineOf(view({ lastFailure: { runId: 'run-3', at: minutesAgo(1), status: 'PANNE' } }), 'failed', NOW);
    assert.equal(failed.tone, 'fail');
    assert.deepEqual(failed.link, { label: 'voir le CR', runId: 'run-3' });
    assert.match(stripLineOf(view({ readAt: minutesAgo(42) }), 'stale', NOW).parts[0]!.text, /^Lu il y a.*42/);
    assert.equal(stripLineOf(view({ readAt: null, items: [] }), 'never', NOW).parts[0]!.text, 'Jamais lue');
    assert.equal(stripLineOf(view(), 'fresh', NOW).link, null);
  });
});
