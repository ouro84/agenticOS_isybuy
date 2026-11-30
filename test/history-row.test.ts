/// <reference lib="dom" />
// Ces tests importent du code de web/src, écrit pour le navigateur : la directive donne au `tsc` racine (sans lib DOM) les types qu’il attend.
// Ligne d’historique (#79, ADR-0034 §1 et §4) : texte du paramètre principal, puce du sujet, résumé du relevé.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { RunsSubjectRef, RunSummary } from '../web/src/api.ts';
import { modelChip, paramText, releveSummary, subjectChip } from '../web/src/historyRow.ts';

const NBSP = ' ';

function run(id: string, overrides: Partial<RunSummary> = {}): RunSummary {
  return {
    id,
    legacy: false,
    actionId: 'brief',
    label: 'Brief',
    provider: 'AgentPO',
    runner: 'claude',
    status: 'OK',
    cause: null,
    createdAt: '2026-11-20T09:00:00.000Z',
    startedAt: '2026-11-20T09:00:00.000Z',
    endedAt: '2026-11-20T09:05:00.000Z',
    durationMs: 300_000,
    costUsd: null,
    sessionId: null,
    parentRunId: null,
    readAt: null,
    hasTranscript: false,
    outputsCount: 0,
    queued: false,
    ...overrides,
  } as RunSummary as RunSummary;
}

describe('paramText', () => {
  it('une clé de ticket reste nue', () => {
    assert.deepEqual(paramText({ name: 'ticket', value: 'IDT-1234', truncated: false, others: 0 }), { text: 'IDT-1234', more: null });
  });

  it('un texte avec espace est cité entre « » (espaces insécables)', () => {
    const { text, more } = paramText({ name: 'text', value: 'rédiger la spec', truncated: false, others: 0 });
    assert.equal(text, `«${NBSP}rédiger la spec${NBSP}»`);
    assert.equal(more, null);
  });

  it('« +n » quand d’autres paramètres sont retenus', () => {
    assert.equal(paramText({ name: 'ticket', value: 'IDT-1', truncated: false, others: 2 }).more, '+2');
    assert.equal(paramText({ name: 'ticket', value: 'IDT-1', truncated: false, others: 1 }).more, '+1');
    assert.equal(paramText({ name: 'ticket', value: 'IDT-1', truncated: false, others: 0 }).more, null);
  });

  it('une valeur coupée garde son « … » et se cite si elle a une espace', () => {
    assert.equal(paramText({ name: 'text', value: 'un long texte…', truncated: true, others: 0 }).text, `«${NBSP}un long texte…${NBSP}»`);
    assert.equal(paramText({ name: 'text', value: 'abcdefghij…', truncated: true, others: 0 }).text, 'abcdefghij…');
  });

  it('texte brut : aucun échappement ni interprétation', () => {
    assert.equal(paramText({ name: 'x', value: '<b>&amp;</b>', truncated: false, others: 0 }).text, '<b>&amp;</b>');
    assert.equal(paramText({ name: 'x', value: '**gras** [a](b)', truncated: false, others: 0 }).text, `«${NBSP}**gras** [a](b)${NBSP}»`);
  });
});

describe('subjectChip', () => {
  const subjects: RunsSubjectRef[] = [
    { id: 'ticket-1', title: 'Refonte du panier', status: 'actif' },
    { id: 'ticket-2', title: '', status: 'clos' },
  ];

  it('sujet explicite : titre, non déduit', () => {
    assert.deepEqual(subjectChip(run('a', { subjectId: 'ticket-1', subjectInferred: false }), subjects), { id: 'ticket-1', label: 'Refonte du panier', inferred: false });
  });

  it('sujet déduit : marqué déduit', () => {
    assert.deepEqual(subjectChip(run('a', { subjectId: 'ticket-1', subjectInferred: true }), subjects), { id: 'ticket-1', label: 'Refonte du panier', inferred: true });
  });

  it('sujet absent de la liste (supprimé, illisible) : id brut', () => {
    assert.deepEqual(subjectChip(run('a', { subjectId: 'disparu', subjectInferred: false }), subjects), { id: 'disparu', label: 'disparu', inferred: false });
    assert.deepEqual(subjectChip(run('a', { subjectId: 'disparu' }), []), { id: 'disparu', label: 'disparu', inferred: false });
  });

  it('titre vide : id brut', () => {
    assert.equal(subjectChip(run('a', { subjectId: 'ticket-2' }), subjects)?.label, 'ticket-2');
  });

  it('sans sujet (null, absent, vide) : null', () => {
    assert.equal(subjectChip(run('a', { subjectId: null }), subjects), null);
    assert.equal(subjectChip(run('a'), subjects), null);
    assert.equal(subjectChip(run('a', { subjectId: '' }), subjects), null);
  });
});

describe('releveSummary', () => {
  const now = new Date(2026, 10, 20, 12).getTime();
  const at = (daysAgo: number): string => new Date(2026, 10, 20 - daysAgo, 10).toISOString();

  it('compte les runs des 30 derniers jours et les pannes', () => {
    const runs = [
      run('a', { startedAt: at(0) }),
      run('b', { startedAt: at(3), status: 'PANNE' }),
      run('c', { startedAt: at(10), status: 'ECHEC' }),
      run('d', { startedAt: at(29), status: 'TIMEOUT' }),
      run('e', { startedAt: at(30), status: 'PANNE' }),
      run('f', { startedAt: at(90), status: 'OK' }),
    ];
    assert.equal(releveSummary(runs, now), `Relevé · 4${NBSP}runs sur 30 jours, 3${NBSP}pannes`);
  });

  it('les pannes sont les statuts de panne seuls (ni partiel, ni à valider)', () => {
    const runs = [
      run('a', { startedAt: at(1), status: 'PARTIEL' }),
      run('b', { startedAt: at(1), status: 'A_VALIDER' }),
      run('c', { startedAt: at(1), status: 'ARRETE' }),
      run('d', { startedAt: at(1), status: 'INCONNU' }),
    ];
    assert.equal(releveSummary(runs, now), `Relevé · 4${NBSP}runs sur 30 jours, 2${NBSP}pannes`);
  });

  it('un seul run, une seule panne : singulier', () => {
    assert.equal(releveSummary([run('a', { startedAt: at(1), status: 'PANNE' })], now), `Relevé · 1${NBSP}run sur 30 jours, 1${NBSP}panne`);
  });

  it('aucun run : zéro', () => {
    assert.equal(releveSummary([], now), `Relevé · 0${NBSP}run sur 30 jours, 0${NBSP}panne`);
  });

  it('date illisible : le run n’est pas compté', () => {
    assert.equal(releveSummary([run('a', { startedAt: 'x', createdAt: 'y' })], now), `Relevé · 0${NBSP}run sur 30 jours, 0${NBSP}panne`);
  });
});

describe('modelChip (#81, ADR-0042)', () => {
  it('modèle relevé et coût : nom court puis coût ; le détail par modèle va dans le title', () => {
    const chip = modelChip(run('m', { model: 'claude-sonnet-5-5', costUsd: 0.45, costByModel: { 'claude-sonnet-5-5': 0.42, 'claude-haiku-5-5': 0.03 } }));
    assert.equal(chip?.text, `Sonnet 5.5 · 0,45${NBSP}$`);
    assert.equal(chip?.title, `Modèle du run. Sonnet 5.5${NBSP}: 0,42${NBSP}$ · Haiku 5.5${NBSP}: 0,03${NBSP}$`);
  });

  it('modèle sans coût mesuré : nom seul', () => {
    assert.deepEqual(modelChip(run('m', { model: 'claude-opus-5-5', costUsd: null })), { text: 'Opus 5.5', title: 'Modèle du run' });
  });

  it('sans modèle relevé (run d’avant #81, entrée héritée, run en file) : aucune puce, même avec un coût', () => {
    assert.equal(modelChip(run('m', { costUsd: 1.2 })), null);
    assert.equal(modelChip(run('m', { model: null, costUsd: 1.2 })), null);
  });
});
