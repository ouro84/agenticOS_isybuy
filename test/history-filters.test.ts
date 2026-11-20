/// <reference lib="dom" />
// Ces tests importent du code de web/src, écrit pour le navigateur : la directive donne au `tsc` racine (sans lib DOM) les types qu'il attend.
// Filtres de l'Historique (refonte « Le QG d'iZy ») : URL, filtrage local, comptes des tuiles, colonnes du relevé.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { RunSummary } from '../web/src/api.ts';
import {
  EMPTY_FILTERS,
  HISTORY_LIMIT,
  isActive,
  localDate,
  matchesFilters,
  parseFilters,
  periodOf,
  periodPatch,
  releveColumns,
  statusCounts,
  toApiFilters,
  toSearch,
  weekKey,
} from '../web/src/filters.ts';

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
    readAt: '2026-11-20T10:00:00.000Z',
    hasTranscript: false,
    outputsCount: 0,
    queued: false,
    ...overrides,
  } as RunSummary;
}

describe('URL des filtres', () => {
  it('relit et réécrit fournisseur, non lus et période 24 h', () => {
    const state = parseFilters('?provider=AgentPO&unread=1&period=24h&status=PANNE,OK');
    assert.equal(state.provider, 'AgentPO');
    assert.equal(state.unread, true);
    assert.equal(state.last24h, true);
    assert.deepEqual(state.status, ['PANNE', 'OK']);
    assert.equal(toSearch(state), 'provider=AgentPO&status=PANNE,OK&period=24h&unread=1');
  });

  it('garde les anciennes URL (q, action, status, from, to)', () => {
    const search = 'q=jira&action=brief&status=ECHEC&from=2026-11-01&to=2026-11-15';
    assert.equal(toSearch(parseFilters(`?${search}`)), search);
  });

  it('« 24 h » écarte des dates écrites à la main dans la même URL', () => {
    const state = parseFilters('?period=24h&from=2026-11-01');
    assert.equal(state.from, '');
    assert.equal(periodOf(state), '24h');
  });

  it('aucun filtre : query string vide', () => {
    assert.equal(toSearch(EMPTY_FILTERS), '');
    assert.equal(isActive(EMPTY_FILTERS), false);
    assert.equal(isActive({ ...EMPTY_FILTERS, unread: true }), true);
  });

  it('le serveur ne reçoit que la recherche, avec le plafond de lecture', () => {
    assert.deepEqual(toApiFilters({ ...EMPTY_FILTERS, q: 'jira', provider: 'AgentPO', status: ['OK'] }), {
      q: 'jira',
      limit: HISTORY_LIMIT,
    });
  });
});

describe('Périodes', () => {
  const now = new Date(2026, 10, 20, 12);
  it('chaque bouton pose ses bornes et se relit', () => {
    for (const period of ['all', '24h', '7d', '30d'] as const) {
      const state = { ...EMPTY_FILTERS, ...periodPatch(period, now) };
      assert.equal(periodOf(state, now), period);
    }
    assert.equal(periodPatch('7d', now).from, localDate(6, now));
  });
});

describe('Filtrage local', () => {
  const now = Date.parse('2026-11-20T12:00:00.000Z');
  const runs = [
    run('a', { status: 'PANNE', readAt: null }),
    run('b', { provider: 'brief-matinal' }),
    run('c', { status: 'EN_COURS', readAt: null, startedAt: '2026-11-18T09:00:00.000Z' }),
    run('d', { status: 'PANNE', startedAt: '2026-11-10T09:00:00.000Z' }),
  ];
  const keep = (filters = EMPTY_FILTERS, found: ReadonlySet<string> | null = null) =>
    runs.filter((r) => matchesFilters(r, filters, { found, now })).map((r) => r.id);

  it('statut, fournisseur, non lus (EN_COURS jamais non lu)', () => {
    assert.deepEqual(keep({ ...EMPTY_FILTERS, status: ['PANNE'] }), ['a', 'd']);
    assert.deepEqual(keep({ ...EMPTY_FILTERS, provider: 'brief-matinal' }), ['b']);
    assert.deepEqual(keep({ ...EMPTY_FILTERS, unread: true }), ['a']);
  });

  it('24 h glissantes, dates incluses jour entier', () => {
    assert.deepEqual(keep({ ...EMPTY_FILTERS, last24h: true }), ['a', 'b']);
    assert.deepEqual(keep({ ...EMPTY_FILTERS, from: '2026-11-18', to: '2026-11-18' }), ['c']);
  });

  it('recherche : seuls les ids trouvés par le serveur', () => {
    assert.deepEqual(keep(EMPTY_FILTERS, new Set(['b', 'd'])), ['b', 'd']);
  });

  it('les tuiles se comptent selon les autres filtres, sans le leur', () => {
    const counts = statusCounts(runs, { ...EMPTY_FILTERS, status: ['OK'], last24h: true }, { found: null, now });
    assert.equal(counts.get('PANNE'), 1);
    assert.equal(counts.get('OK'), 1);
    assert.equal(counts.get('EN_COURS'), undefined);
  });
});

describe('Relevé', () => {
  it('une colonne par jour d’activité, du plus ancien au plus récent, runs dans le filtre comptés', () => {
    const runs = [
      run('x', { startedAt: '2026-11-20T09:00:00.000Z' }),
      run('y', { startedAt: '2026-11-18T09:00:00.000Z' }),
      run('z', { startedAt: '2026-11-20T08:00:00.000Z' }),
    ];
    const columns = releveColumns(runs, new Set(['x']), false);
    assert.equal(columns.length, 2);
    assert.deepEqual(columns[1]?.runs.map((r) => r.id), ['z', 'x']);
    assert.equal(columns[1]?.inFilter, 1);
    assert.equal(columns[0]?.inFilter, 0);
  });

  it('par semaine : clé du lundi', () => {
    assert.equal(weekKey(new Date(2026, 10, 20, 12)), '2026-11-16');
    assert.equal(weekKey(new Date(2026, 10, 16, 12)), '2026-11-16');
    assert.equal(weekKey(new Date(2026, 10, 22, 12)), '2026-11-16');
  });
});
