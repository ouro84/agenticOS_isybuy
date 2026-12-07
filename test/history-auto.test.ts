/// <reference lib="dom" />
// Ces tests importent du code de web/src, écrit pour le navigateur : la directive donne au `tsc` racine (sans lib DOM) les types qu’il attend.
// Historique (#45, ADR-0050, maquette docs/design/garde-fous-45) : puce « auto » sur la ligne d'un run parti sans clic,
// filtre « Auto » dans la barre d'outils et dans l'URL (`auto=1`).

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import type { ActionRef, RunSummary } from '../web/src/api.ts';
import { EMPTY_FILTERS, isActive, matchesFilters, parseFilters, toSearch } from '../web/src/filters.ts';
import { autoChip, launchedByText } from '../web/src/historyRow.ts';
import { activeFilterChips, activeFilterCount, clearFilterPatch } from '../web/src/historyToolbar.ts';

const WEB = join(import.meta.dirname, '..', 'web', 'src');
const read = (...parts: string[]): string => readFileSync(join(WEB, ...parts), 'utf8');
const bare = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, '');

const run = (id: string, over: Partial<RunSummary> = {}): RunSummary => ({
  id, actionId: 'brief', label: 'Brief', provider: 'AgentPO', runner: 'claude', status: 'OK', cause: null,
  createdAt: '2026-12-02T09:00:00.000Z', startedAt: '2026-12-02T09:00:00.000Z', endedAt: '2026-12-02T09:05:00.000Z',
  durationMs: 300_000, costUsd: null, sessionId: null, parentRunId: null, readAt: null, hasTranscript: false, outputsCount: 0,
  queued: false, ...over,
}) as RunSummary;

describe('autoChip : la puce « auto » d’une ligne', () => {
  it('run d’un déclencheur : « Lancé par <source> »', () => {
    assert.deepEqual(autoChip(run('a', { automatic: 'declencheur', automaticSource: 'sonde-jira' })), { text: 'auto', title: 'Lancé par sonde-jira' });
  });
  it('déclencheur sans source lisible : libellé générique', () => {
    assert.equal(autoChip(run('a', { automatic: 'declencheur', automaticSource: null }))?.title, 'Lancé par un déclencheur');
  });
  it('suite d’un geste automatique : « Décidé par iZy OS »', () => {
    assert.deepEqual(autoChip(run('a', { automatic: 'geste' })), { text: 'auto', title: 'Décidé par iZy OS' });
  });
  it('run manuel, planifié, ancien serveur : aucune puce', () => {
    assert.equal(autoChip(run('a')), null);
    assert.equal(autoChip(run('a', { automatic: null })), null);
  });
  it('une source hors motif venue d’un serveur trompeur n’entre pas dans l’infobulle', () => {
    assert.equal(autoChip(run('a', { automatic: 'declencheur', automaticSource: '<b>x</b>' }))?.title, 'Lancé par un déclencheur');
  });
});

describe('filtre « Auto » : état, URL, filtrage', () => {
  it('par défaut éteint ; auto=1 dans l’URL l’allume', () => {
    assert.equal(EMPTY_FILTERS.auto, false);
    assert.equal(parseFilters('?auto=1').auto, true);
    assert.equal(parseFilters('?auto=0').auto, false);
    assert.equal(parseFilters('?auto=oui').auto, false);
    assert.equal(parseFilters('').auto, false);
  });

  it('toSearch écrit auto=1 après unread, avant subject ; aller-retour', () => {
    const search = 'provider=AgentPO&unread=1&auto=1&subject=ticket-12';
    const state = parseFilters(`?${search}`);
    assert.equal(state.auto, true);
    assert.equal(toSearch(state), search);
    assert.equal(toSearch({ ...EMPTY_FILTERS, auto: true }), 'auto=1');
  });

  it('un filtre actif', () => {
    assert.equal(isActive({ ...EMPTY_FILTERS, auto: true }), true);
  });

  it('garde les runs de déclencheur et de geste, écarte les autres', () => {
    const runs = [run('a', { automatic: 'declencheur', automaticSource: 'sonde-jira' }), run('b', { automatic: 'geste' }), run('c'), run('d', { automatic: null })];
    const kept = runs.filter((r) => matchesFilters(r, { ...EMPTY_FILTERS, auto: true }, { found: null })).map((r) => r.id);
    assert.deepEqual(kept, ['a', 'b']);
    assert.equal(runs.filter((r) => matchesFilters(r, EMPTY_FILTERS, { found: null })).length, 4);
  });

  it('se combine avec les autres filtres', () => {
    const runs = [run('a', { automatic: 'declencheur', status: 'PANNE' }), run('b', { automatic: 'geste' })];
    const kept = runs.filter((r) => matchesFilters(r, { ...EMPTY_FILTERS, auto: true, status: ['PANNE'] }, { found: null })).map((r) => r.id);
    assert.deepEqual(kept, ['a']);
  });
});

describe('barre sous 820 px : puce, compte et retrait du filtre « Auto »', () => {
  const context = { subjects: [], actions: [] as ActionRef[] };
  it('une puce « Auto », compte un de plus, retrait par clearFilterPatch', () => {
    const form = { ...EMPTY_FILTERS, auto: true };
    assert.deepEqual(activeFilterChips(form, context), [{ key: 'auto', text: 'Auto' }]);
    assert.equal(activeFilterCount(form), 1);
    assert.deepEqual(clearFilterPatch('auto'), { auto: false });
    assert.equal(activeFilterCount({ ...form, unread: true }), 2);
  });
  it('ordre des puces : Non lus puis Auto', () => {
    const chips = activeFilterChips({ ...EMPTY_FILTERS, unread: true, auto: true }, context).map((c) => c.key);
    assert.deepEqual(chips, ['unread', 'auto']);
  });
});

describe('composants et CSS', () => {
  const toolbar = read('components', 'HistoryToolbar.tsx');
  const rowTsx = read('components', 'HistoryRow.tsx');
  const css = bare(read('history.css'));

  it('le bouton « Auto » est rangé dans « Plus de filtres » (#131), partagé par la barre large et le panneau compact', () => {
    const more = read('components', 'HistoryMoreFilters.tsx');
    assert.match(more, /history-auto/);
    assert.match(more, /aria-pressed=\{form\.auto\}/);
    assert.match(more, /onChange\(\{ auto: !form\.auto \}\)/);
    assert.ok(!toolbar.includes('history-auto'), 'plus dans la ligne d’outils');
    assert.equal((toolbar.match(/<MoreFiltersPanel/g) ?? []).length, 2, 'panneau monté dans la barre large et dans la compacte');
  });

  it('la ligne porte la puce, avec infobulle ; la puce du modèle a quitté la ligne (#131)', () => {
    assert.match(rowTsx, /autoChip\(run\)/);
    assert.match(rowTsx, /history-tag history-tag--auto/);
    assert.ok(!rowTsx.includes('history-tag--model'));
  });

  it('CSS : puce en plaque nuit, jamais une couleur de statut ; pictogramme du filtre', () => {
    const block = /\.history-tag--auto\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
    assert.match(block, /background:\s*var\(--color-plate\)/);
    assert.match(block, /color:\s*var\(--color-on-plate\)/);
    assert.ok(!/status-/.test(block));
    assert.match(css, /\.history-auto\[aria-pressed='true'\] \.glyph\s*\{[^}]*fill:\s*currentColor/);
  });
});

describe('launchedByText : « Lancé par <source> · événement <clé> » dans la fiche du run', () => {
  it('source et clé valides', () => {
    assert.equal(launchedByText('sonde-jira', 'jira:IDT-1:recette'), 'Lancé par sonde-jira · événement jira:IDT-1:recette');
  });
  it('sans clé : la source seule ; source ou clé hors motif : jamais affichées', () => {
    assert.equal(launchedByText('sonde-jira', null), 'Lancé par sonde-jira');
    assert.equal(launchedByText('Sonde <b>', 'a b'), 'Lancé par un déclencheur');
    assert.equal(launchedByText(null, undefined), 'Lancé par un déclencheur');
  });
});
