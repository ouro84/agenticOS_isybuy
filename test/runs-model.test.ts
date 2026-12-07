/// <reference lib="dom" />
// Ces tests importent du code de web/src, écrit pour le navigateur : la directive donne au `tsc` racine (sans lib DOM) les types qu'il attend.
// Écran Runs (#131, ADR-0058) : runs en cours épinglés, filtres rapides, maintenance reconnue par le registre.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import type { RunSummary, Step } from '../web/src/api.ts';
import { EMPTY_FILTERS } from '../web/src/filters.ts';
import { elapsedClock, lastStepOf, listsRunning, maintenanceTest, pinnedRuns, pressedQuick, quickPatch } from '../web/src/runsModel.ts';

const WEB = join(import.meta.dirname, '..', 'web', 'src');
const read = (...parts: string[]): string => readFileSync(join(WEB, ...parts), 'utf8');

function run(id: string, overrides: Partial<RunSummary> = {}): RunSummary {
  return {
    id,
    actionId: 'brief',
    label: 'Brief',
    provider: 'AgentPO',
    runner: 'claude',
    status: 'OK',
    cause: null,
    createdAt: '2026-11-20T09:00:00.000Z',
    startedAt: '2026-11-20T09:00:00.000Z',
    endedAt: null,
    durationMs: null,
    costUsd: null,
    sessionId: null,
    parentRunId: null,
    readAt: null,
    hasTranscript: false,
    outputsCount: 0,
    queued: false,
    queuePosition: null,
    stopRequestedAt: null,
    ...overrides,
  } as RunSummary;
}

describe('maintenanceTest : données du registre, jamais le nom d’une action (ADR-0001)', () => {
  const test = maintenanceTest([
    { id: 'sante-connecteurs', provider: 'AgenticOS', stateOf: null },
    { id: 'brief-etat', provider: 'brief-matinal', stateOf: 'brief' },
    { id: 'brief', provider: 'brief-matinal', stateOf: null },
  ]);

  it('fournisseur d’iZy OS, ou action qui lit l’état d’une autre (`state_of`)', () => {
    assert.equal(test(run('a', { actionId: 'sante-connecteurs', provider: 'AgenticOS' })), true);
    assert.equal(test(run('b', { actionId: 'brief-etat', provider: 'brief-matinal' })), true);
    assert.equal(test(run('c', { actionId: 'brief', provider: 'brief-matinal' })), false);
  });

  it('action absente du registre : seul son fournisseur relevé dans le run compte', () => {
    assert.equal(test(run('d', { actionId: 'disparue', provider: 'AgenticOS' })), true);
    assert.equal(test(run('e', { actionId: 'disparue', provider: 'AgentPO' })), false);
    assert.equal(maintenanceTest([])(run('f', { actionId: 'cloud-x', provider: 'AgentPO' })), false, 'aucun nom d’action ne suffit');
  });

  it('la source ne cite aucun id d’action', () => {
    const source = read('runsModel.ts');
    for (const id of ['sante-connecteurs', 'cloud-rapatrier', 'prune-runs', 'brief-etat']) assert.ok(!source.includes(id), id);
  });
});

describe('pinnedRuns : runs en cours épinglés en tête', () => {
  it('ceux qui tournent du plus ancien départ au plus récent, puis la file dans l’ordre de départ ; rien d’autre', () => {
    const items = [
      run('ok', { status: 'OK' }),
      run('late', { status: 'EN_COURS', startedAt: '2026-11-20T10:00:00.000Z' }),
      run('q2', { status: 'EN_COURS', queued: true, queuePosition: 2, startedAt: null }),
      run('early', { status: 'EN_COURS', startedAt: '2026-11-20T09:00:00.000Z' }),
      run('q1', { status: 'EN_COURS', queued: true, queuePosition: 1, startedAt: null }),
    ];
    assert.deepEqual(pinnedRuns(items).map((r) => r.id), ['early', 'late', 'q1', 'q2']);
    assert.deepEqual(pinnedRuns([run('x')]), []);
  });

  it('la liste ne les répète que si le filtre les demande (groupe « En cours » ou statut EN_COURS)', () => {
    assert.equal(listsRunning(EMPTY_FILTERS), false);
    assert.equal(listsRunning({ ...EMPTY_FILTERS, groups: ['en-cours'] }), true);
    assert.equal(listsRunning({ ...EMPTY_FILTERS, status: ['EN_COURS'] }), true);
  });

  it('chrono : minutes et secondes, puis heures ; 0:00 pour un écart illisible ou négatif', () => {
    assert.equal(elapsedClock(724_000), '12:04');
    assert.equal(elapsedClock(5_000), '0:05');
    assert.equal(elapsedClock(3_724_000), '1:02:04');
    assert.equal(elapsedClock(-1), '0:00');
    assert.equal(elapsedClock(Number.NaN), '0:00');
  });
});

describe('lastStepOf : la dernière action dite en clair', () => {
  const step = (kind: Step['kind'], extra: Partial<Step> = {}): Step => ({ kind, o: 0, i: 0, at: '2026-11-20T09:00:00.000Z', ...extra });
  it('dernier appel d’outil, refus ou message non vide ; les résultats et la fin ne comptent pas', () => {
    assert.equal(lastStepOf([step('tool', { name: 'Read' }), step('result')])?.name, 'Read');
    assert.equal(lastStepOf([step('tool', { name: 'Read' }), step('text', { text: 'Je lis.' }), step('end')])?.text, 'Je lis.');
    assert.equal(lastStepOf([step('tool', { name: 'Read' }), step('text', { text: '  ' })])?.name, 'Read');
    assert.equal(lastStepOf([step('denied', { name: 'Bash' })])?.kind, 'denied');
    assert.equal(lastStepOf([step('init')]), null);
  });
});

describe('filtres rapides : Tous, Non lus, À décider, Pannes', () => {
  it('« Tous » est pressé sans non-lus, groupe ni statut ; « À décider » est seul pressé', () => {
    assert.deepEqual([...pressedQuick(EMPTY_FILTERS)], ['tous']);
    assert.deepEqual([...pressedQuick({ ...EMPTY_FILTERS, unread: true, groups: ['pannes'] })].sort(), ['non-lus', 'pannes']);
    assert.deepEqual([...pressedQuick({ ...EMPTY_FILTERS, status: ['OK'] })], []);
    assert.deepEqual([...pressedQuick({ ...EMPTY_FILTERS, decide: true, unread: true })], ['a-decider']);
  });

  it('« Tous » retire non-lus, groupes et statuts, et quitte « À décider »', () => {
    assert.deepEqual(quickPatch('tous', { ...EMPTY_FILTERS, decide: true, unread: true, groups: ['ok'], status: ['PANNE'] }), {
      decide: false,
      unread: false,
      groups: [],
      status: [],
    });
  });

  it('« Non lus » bascule et ramène à la liste ; depuis « À décider », il s’allume', () => {
    assert.deepEqual(quickPatch('non-lus', EMPTY_FILTERS), { decide: false, unread: true });
    assert.deepEqual(quickPatch('non-lus', { ...EMPTY_FILTERS, unread: true }), { decide: false, unread: false });
    assert.deepEqual(quickPatch('non-lus', { ...EMPTY_FILTERS, decide: true, unread: true }), { decide: false, unread: true });
  });

  it('« Pannes » bascule le groupe, dans l’ordre canonique de l’URL, sans toucher aux autres groupes', () => {
    assert.deepEqual(quickPatch('pannes', { ...EMPTY_FILTERS, groups: ['a-traiter', 'ok'] }), { decide: false, groups: ['a-traiter', 'pannes', 'ok'] });
    assert.deepEqual(quickPatch('pannes', { ...EMPTY_FILTERS, groups: ['pannes', 'ok'] }), { decide: false, groups: ['ok'] });
    assert.deepEqual(quickPatch('pannes', { ...EMPTY_FILTERS, decide: true, groups: ['pannes'] }), { decide: false, groups: ['pannes'] });
  });

  it('« À décider » bascule la vue', () => {
    assert.deepEqual(quickPatch('a-decider', EMPTY_FILTERS), { decide: true });
    assert.deepEqual(quickPatch('a-decider', { ...EMPTY_FILTERS, decide: true }), { decide: false });
  });
});

describe('écran Runs : branchements (#131)', () => {
  const view = read('components', 'HistoryView.tsx');
  const row = read('components', 'HistoryRow.tsx');
  it('titre « Runs », runs en cours épinglés avant les filtres ; ni relevé ni Rapatrier', () => {
    assert.match(view, />\s*Runs\s*<\/h1>/);
    assert.ok(view.indexOf('<RunsPinned') < view.indexOf('<HistoryToolbar'));
    for (const gone of ['HistoryReleve', 'Rapatrier', 'FoldBand']) assert.ok(!view.includes(gone), gone);
  });
  it('« À décider » compte le total de la file, la même source que la pastille de l’onglet', () => {
    assert.match(view, /decide: decideQueue \? decideQueue\.total : null/);
  });
  it('maintenance masquée par défaut, comptée et réaffichable', () => {
    assert.match(view, /maintenanceTest\(/);
    assert.match(view, /runs de maintenance masqués/);
    assert.match(view, /patch\(\{ maintenance: true \}\)/);
  });
  it('ligne allégée : ni fournisseur, ni modèle et coût, ni barre de durée (infobulle technique)', () => {
    for (const gone of ['hrow__prov', 'history-tag--model', 'history-dbar', 'longest']) assert.ok(!row.includes(gone), gone);
    assert.match(row, /title=\{techTitle\(run\)\}/);
  });
});
