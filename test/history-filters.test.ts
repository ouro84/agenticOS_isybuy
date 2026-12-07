/// <reference lib="dom" />
// Ces tests importent du code de web/src, écrit pour le navigateur : la directive donne au `tsc` racine (sans lib DOM) les types qu'il attend.
// Filtres de l'écran Runs (refonte « Le QG d'iZy », épurée par #131) : URL, filtrage local, comptes des tuiles, groupe
// « À décider » aligné sur la file de décision, runs de maintenance masqués par défaut, vue « À décider ».

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { RunDecision, RunStatus, RunSummary } from '../web/src/api.ts';
import {
  EMPTY_FILTERS,
  FAILURE_STATUSES,
  FILTER_STATUSES,
  HISTORY_LIMIT,
  HISTORY_WINDOW_DAYS,
  STATUS_GROUPS,
  groupByAction,
  groupCounts,
  inWindow,
  isActive,
  localDate,
  maintenanceHidden,
  matchesFilters,
  parseFilters,
  periodOf,
  periodPatch,
  pressedPeriod,
  statusCounts,
  statusGroupOf,
  toApiFilters,
  toSearch,
  WINDOW_LIFTED,
  windowApplies,
  windowExtra,
  windowStart,
} from '../web/src/filters.ts';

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

const refused: RunDecision = { outcome: 'refused', at: '2026-11-20T11:00:00.000Z' };
const authorized: RunDecision = { outcome: 'authorized', at: '2026-11-20T11:00:00.000Z', runId: 'r2', allowed: [1], refused: [], tools: ['Bash(ls)'] };

describe('Groupes de statut', () => {
  it('cinq groupes, dans l’ordre du tableau de l’ADR', () => {
    assert.deepEqual(
      STATUS_GROUPS.map((g) => g.key),
      ['a-traiter', 'pannes', 'partiel', 'ok', 'en-cours'],
    );
    assert.deepEqual(
      STATUS_GROUPS.map((g) => g.label),
      ['À décider', 'Pannes', 'Partiel', 'OK', 'En cours'],
    );
    assert.deepEqual([...FAILURE_STATUSES], ['PANNE', 'ECHEC', 'TIMEOUT', 'ARRETE', 'INCONNU']);
  });

  it('les 10 statuts tombent chacun dans un groupe', () => {
    const expected: Record<RunStatus, string> = {
      A_VALIDER: 'a-traiter',
      A_REPONDRE: 'a-traiter',
      PANNE: 'pannes',
      ECHEC: 'pannes',
      TIMEOUT: 'pannes',
      ARRETE: 'pannes',
      INCONNU: 'pannes',
      PARTIEL: 'partiel',
      OK: 'ok',
      EN_COURS: 'en-cours',
    };
    assert.equal(FILTER_STATUSES.length, 10);
    for (const status of FILTER_STATUSES) assert.equal(statusGroupOf({ status, decision: null }), expected[status], status);
  });

  it('A_VALIDER sans décision (null ou absente) : à traiter ; décidé (refusé ou autorisé) : OK', () => {
    assert.equal(statusGroupOf({ status: 'A_VALIDER', decision: null }), 'a-traiter');
    assert.equal(statusGroupOf({ status: 'A_VALIDER' }), 'a-traiter');
    assert.equal(statusGroupOf({ status: 'A_VALIDER', decision: refused }), 'ok');
    assert.equal(statusGroupOf({ status: 'A_VALIDER', decision: authorized }), 'ok');
  });

  it('A_REPONDRE reste à traiter, même classé sans réponse', () => {
    assert.equal(statusGroupOf({ status: 'A_REPONDRE', decision: refused }), 'a-traiter');
  });

  it('la file (EN_COURS en attente) est « en cours »', () => {
    assert.equal(statusGroupOf(run('q', { status: 'EN_COURS', queued: true })), 'en-cours');
  });
});

describe('Groupe « À décider » aligné sur la file de décision (#131)', () => {
  // Avant #131, la tuile comptait tous les A_VALIDER sans décision et tous les A_REPONDRE (45) quand la file en avait 0.
  const queue = new Set(['dans-la-file', 'recette-ok']);

  it('un run de la file est « À décider », quel que soit son statut (une recette OK aussi)', () => {
    assert.equal(statusGroupOf(run('dans-la-file', { status: 'A_VALIDER', decision: null }), queue), 'a-traiter');
    assert.equal(statusGroupOf(run('recette-ok', { status: 'OK' }), queue), 'a-traiter');
  });

  it('un A_VALIDER ou A_REPONDRE absent de la file (décidé, classé, répondu) compte dans « OK »', () => {
    assert.equal(statusGroupOf(run('hors', { status: 'A_VALIDER', decision: null }), queue), 'ok');
    assert.equal(statusGroupOf(run('hors', { status: 'A_REPONDRE' }), queue), 'ok');
    assert.equal(statusGroupOf(run('hors', { status: 'A_REPONDRE', decision: refused }), queue), 'ok');
  });

  it('les autres statuts gardent leur groupe ; sans file lue, repli sur le run seul', () => {
    assert.equal(statusGroupOf(run('p', { status: 'PANNE' }), queue), 'pannes');
    assert.equal(statusGroupOf(run('x', { status: 'PARTIEL' }), queue), 'partiel');
    assert.equal(statusGroupOf(run('hors', { status: 'A_REPONDRE' }), null), 'a-traiter');
  });

  it('les comptes suivent la file : 0 « À décider » quand elle est vide, comme la pastille de l’onglet', () => {
    const now = Date.parse('2026-11-20T12:00:00.000Z');
    const runs = [
      run('v1', { status: 'A_VALIDER', decision: null }),
      run('v2', { status: 'A_REPONDRE' }),
      run('v3', { status: 'A_REPONDRE', decision: refused }),
    ];
    assert.equal(groupCounts(runs, EMPTY_FILTERS, { found: null, now, queue: new Set() }).get('a-traiter'), undefined);
    assert.equal(groupCounts(runs, EMPTY_FILTERS, { found: null, now, queue: new Set(['v2']) }).get('a-traiter'), 1);
    assert.equal(groupCounts(runs, EMPTY_FILTERS, { found: null, now }).get('a-traiter'), 3, 'repli sans file');
    const keep = runs.filter((r) => matchesFilters(r, { ...EMPTY_FILTERS, groups: ['a-traiter'] }, { found: null, now, queue: new Set(['v2']) }));
    assert.deepEqual(keep.map((r) => r.id), ['v2']);
  });
});

describe('Runs de maintenance (#131)', () => {
  const now = Date.parse('2026-11-20T12:00:00.000Z');
  const maintenance = (r: RunSummary): boolean => r.provider === 'AgenticOS';
  const runs = [
    run('m1', { provider: 'AgenticOS', actionId: 'sante' }),
    run('m2', { provider: 'AgenticOS', actionId: 'sante', status: 'PANNE' }),
    run('w1', { provider: 'AgentPO' }),
  ];
  const ids = (filters: typeof EMPTY_FILTERS): string[] => runs.filter((r) => matchesFilters(r, filters, { found: null, now, maintenance })).map((r) => r.id);

  it('masqués par défaut, comptés à part', () => {
    assert.deepEqual(ids(EMPTY_FILTERS), ['w1']);
    assert.equal(maintenanceHidden(runs, EMPTY_FILTERS, { found: null, now, maintenance }), 2);
    assert.equal(maintenanceHidden(runs, { ...EMPTY_FILTERS, groups: ['pannes'] }, { found: null, now, maintenance }), 1);
  });

  it('« Afficher la maintenance » (maintenance=1) les montre ; plus rien de masqué', () => {
    assert.deepEqual(ids({ ...EMPTY_FILTERS, maintenance: true }), ['m1', 'm2', 'w1']);
    assert.equal(maintenanceHidden(runs, { ...EMPTY_FILTERS, maintenance: true }, { found: null, now, maintenance }), 0);
  });

  it('une action choisie l’emporte : le filtre Action ne ment pas', () => {
    assert.deepEqual(ids({ ...EMPTY_FILTERS, action: 'sante' }), ['m1', 'm2']);
  });

  it('les tuiles ne comptent pas la maintenance masquée', () => {
    assert.equal(groupCounts(runs, EMPTY_FILTERS, { found: null, now, maintenance }).get('pannes'), undefined);
  });

  it('URL : maintenance=1 aller-retour, écrite après group ; un filtre actif', () => {
    const state = parseFilters('?group=pannes&maintenance=1');
    assert.equal(state.maintenance, true);
    assert.equal(toSearch(state), 'group=pannes&maintenance=1');
    assert.equal(isActive({ ...EMPTY_FILTERS, maintenance: true }), true);
  });
});

describe('Vue « À décider » (view=a-decider, ADR-0059)', () => {
  it('URL : lue et réécrite en dernier ; seule, elle n’est pas un filtre de la liste', () => {
    const state = parseFilters('?view=a-decider');
    assert.equal(state.decide, true);
    assert.equal(toSearch(state), 'view=a-decider');
    assert.equal(isActive(state), false);
    assert.equal(toSearch({ ...state, unread: true }), 'unread=1&view=a-decider');
    assert.equal(parseFilters('?view=autre').decide, false);
  });
});

describe('URL : subject et group', () => {
  it('aller-retour, écrits après unread (subject puis group)', () => {
    const search = 'q=jira&provider=AgentPO&status=PANNE&unread=1&subject=ticket-12&group=a-traiter,pannes';
    const state = parseFilters(`?${search}`);
    assert.equal(state.subject, 'ticket-12');
    assert.deepEqual(state.groups, ['a-traiter', 'pannes']);
    assert.equal(toSearch(state), search);
  });

  it('anciennes URL à 8 clés lues et réécrites à l’identique, sans subject ni group', () => {
    const search = 'q=jira&action=brief&provider=AgentPO&status=ECHEC&period=24h&unread=1';
    const state = parseFilters(`?${search}`);
    assert.equal(state.subject, '');
    assert.deepEqual(state.groups, []);
    assert.equal(toSearch(state), search);
    const dated = 'q=jira&action=brief&status=ECHEC&from=2026-11-01&to=2026-11-15';
    assert.equal(toSearch(parseFilters(`?${dated}`)), dated);
  });

  it('valeurs de group inconnues ignorées, ordre canonique, doublons et clés répétées fusionnés', () => {
    assert.deepEqual(parseFilters('?group=pannes,zz,a-traiter').groups, ['a-traiter', 'pannes']);
    assert.deepEqual(parseFilters('?group=ok&group=en-cours,ok').groups, ['ok', 'en-cours']);
    assert.deepEqual(parseFilters('?group=zz').groups, []);
    assert.equal(toSearch(parseFilters('?group=zz')), '');
  });

  it('subject hors motif ignoré (chemin, majuscules, trop long, vide)', () => {
    for (const bad of ['../x', 'A-B', 'a b', '-x', 'a'.repeat(65), '']) {
      assert.equal(parseFilters(`?subject=${encodeURIComponent(bad)}`).subject, '', bad);
    }
    assert.equal(parseFilters(`?subject=${'a'.repeat(64)}`).subject, 'a'.repeat(64));
  });

  it('isActive couvre subject et group', () => {
    assert.equal(isActive({ ...EMPTY_FILTERS, subject: 's1' }), true);
    assert.equal(isActive({ ...EMPTY_FILTERS, groups: ['ok'] }), true);
    assert.equal(isActive(EMPTY_FILTERS), false);
  });

  it('EMPTY_FILTERS porte subject vide et aucun groupe', () => {
    assert.equal(EMPTY_FILTERS.subject, '');
    assert.deepEqual(EMPTY_FILTERS.groups, []);
  });
});

describe('Filtrage : groupe, statut, sujet', () => {
  const now = Date.parse('2026-11-20T12:00:00.000Z');
  const runs = [
    run('val', { status: 'A_VALIDER', decision: null }),
    run('valdec', { status: 'A_VALIDER', decision: refused }),
    run('panne', { status: 'PANNE' }),
    run('echec', { status: 'ECHEC' }),
    run('ok', { status: 'OK' }),
    run('part', { status: 'PARTIEL' }),
    run('cours', { status: 'EN_COURS', readAt: null }),
  ];
  const keep = (filters: Partial<typeof EMPTY_FILTERS>) =>
    runs.filter((r) => matchesFilters(r, { ...EMPTY_FILTERS, ...filters }, { found: null, now })).map((r) => r.id);

  it('sans groupe ni statut, tout passe', () => {
    assert.equal(keep({}).length, runs.length);
  });

  it('un groupe seul', () => {
    assert.deepEqual(keep({ groups: ['a-traiter'] }), ['val']);
    assert.deepEqual(keep({ groups: ['pannes'] }), ['panne', 'echec']);
    assert.deepEqual(keep({ groups: ['ok'] }), ['valdec', 'ok']);
  });

  it('union groupe ou statut', () => {
    assert.deepEqual(keep({ groups: ['pannes'], status: ['PARTIEL'] }), ['panne', 'echec', 'part']);
    assert.deepEqual(keep({ groups: ['en-cours'], status: ['ECHEC'] }), ['echec', 'cours']);
  });

  it('un statut seul garde son comportement', () => {
    assert.deepEqual(keep({ status: ['PANNE'] }), ['panne']);
  });

  it('le sujet : explicite ou déduit, sans autre', () => {
    const withSubjects = [
      run('e', { subjectId: 'ticket-1', subjectInferred: false }),
      run('d', { subjectId: 'ticket-1', subjectInferred: true }),
      run('o', { subjectId: 'ticket-2' }),
      run('n', { subjectId: null }),
      run('u'),
    ];
    const ids = withSubjects.filter((r) => matchesFilters(r, { ...EMPTY_FILTERS, subject: 'ticket-1' }, { found: null, now })).map((r) => r.id);
    assert.deepEqual(ids, ['e', 'd']);
  });

  it('statusCounts ignore le statut mais aussi le groupe', () => {
    const counts = statusCounts(runs, { ...EMPTY_FILTERS, groups: ['pannes'], status: ['OK'] }, { found: null, now });
    assert.equal(counts.get('A_VALIDER'), 2);
    assert.equal(counts.get('PANNE'), 1);
  });
});

describe('Compteurs de groupe', () => {
  const now = Date.parse('2026-11-20T12:00:00.000Z');
  const runs = [
    run('v1', { status: 'A_VALIDER', decision: null }),
    run('v2', { status: 'A_REPONDRE' }),
    run('v3', { status: 'A_VALIDER', decision: authorized }),
    run('p1', { status: 'PANNE', provider: 'brief-matinal' }),
    run('p2', { status: 'TIMEOUT' }),
    run('o1', { status: 'OK' }),
    run('old', { status: 'PANNE', startedAt: '2026-01-02T09:00:00.000Z', createdAt: '2026-01-02T09:00:00.000Z' }),
  ];

  it('compte tous les groupes sur le reste du filtre', () => {
    const counts = groupCounts(runs, EMPTY_FILTERS, { found: null, now });
    assert.equal(counts.get('a-traiter'), 2);
    assert.equal(counts.get('pannes'), 3);
    assert.equal(counts.get('ok'), 2);
    assert.equal(counts.get('partiel'), undefined);
  });

  it('ignore groupe et statut sélectionnés, respecte les autres filtres', () => {
    const counts = groupCounts(runs, { ...EMPTY_FILTERS, groups: ['ok'], status: ['PANNE'], provider: 'brief-matinal' }, { found: null, now });
    assert.equal(counts.get('pannes'), 1);
    assert.equal(counts.get('ok'), undefined);
  });

  it('ignore la fenêtre de 14 jours (un run de janvier compte)', () => {
    const counts = groupCounts(runs, EMPTY_FILTERS, { found: null, now });
    assert.equal(counts.get('pannes'), 3);
  });
});

describe('Fenêtre de 14 jours', () => {
  it('HISTORY_WINDOW_DAYS vaut 14', () => {
    assert.equal(HISTORY_WINDOW_DAYS, 14);
  });

  it('windowStart : minuit local d’aujourd’hui moins 13 jours, moins 14 par extension', () => {
    const now = new Date(2026, 10, 20, 15, 30).getTime();
    assert.equal(windowStart(now, 0), new Date(2026, 10, 7, 0, 0, 0, 0).getTime());
    assert.equal(windowStart(now, 1), new Date(2026, 9, 24, 0, 0, 0, 0).getTime());
    assert.equal(windowStart(now, 2), new Date(2026, 9, 10, 0, 0, 0, 0).getTime());
  });

  it('windowStart : le jour d’un changement d’heure, la borne reste un minuit local', () => {
    // 29 mars 2026 (passage à l’heure d’été en Europe) et 25 octobre 2026 (retour à l’heure d’hiver).
    const spring = new Date(2026, 2, 29, 12).getTime();
    assert.equal(windowStart(spring, 0), new Date(2026, 2, 16, 0, 0, 0, 0).getTime());
    const autumn = new Date(2026, 9, 25, 12).getTime();
    assert.equal(windowStart(autumn, 0), new Date(2026, 9, 12, 0, 0, 0, 0).getTime());
    const after = new Date(2026, 2, 30, 0, 30).getTime();
    assert.equal(windowStart(after, 1), new Date(2026, 2, 3, 0, 0, 0, 0).getTime());
    assert.equal(new Date(windowStart(spring, 0)).getHours(), 0);
  });

  it('windowApplies : faux avec période (24 h, dates) ou recherche', () => {
    assert.equal(windowApplies(EMPTY_FILTERS), true);
    assert.equal(windowApplies({ ...EMPTY_FILTERS, provider: 'AgentPO', unread: true, groups: ['ok'], subject: 's' }), true);
    assert.equal(windowApplies({ ...EMPTY_FILTERS, last24h: true }), false);
    assert.equal(windowApplies({ ...EMPTY_FILTERS, from: '2026-11-01' }), false);
    assert.equal(windowApplies({ ...EMPTY_FILTERS, to: '2026-11-01' }), false);
    assert.equal(windowApplies({ ...EMPTY_FILTERS, q: 'jira' }), false);
  });

  it('inWindow : borne incluse, plus ancien exclu, date illisible jamais cachée', () => {
    const start = Date.parse('2026-11-07T00:00:00.000Z');
    assert.equal(inWindow(run('a', { startedAt: '2026-11-07T00:00:00.000Z' }), start), true);
    assert.equal(inWindow(run('b', { startedAt: '2026-11-06T23:59:59.000Z' }), start), false);
    assert.equal(inWindow(run('c', { startedAt: null, createdAt: '2026-11-10T00:00:00.000Z' }), start), true);
    assert.equal(inWindow(run('d', { startedAt: 'pas une date', createdAt: 'non plus' }), start), true);
  });
});

describe('Fenêtre levée par « Tout »', () => {
  it('windowStart : une fenêtre levée n’a pas de borne et ne cache aucun run', () => {
    const now = new Date(2026, 10, 20, 15, 30).getTime();
    assert.equal(windowStart(now, WINDOW_LIFTED), Number.NEGATIVE_INFINITY);
    assert.equal(inWindow(run('vieux', { startedAt: '2019-01-01T00:00:00.000Z' }), windowStart(now, WINDOW_LIFTED)), true);
  });

  it('windowExtra : le recul vaut pour la query string où il a été posé, 0 ailleurs', () => {
    assert.equal(windowExtra({ search: '', extra: 2 }, '', false), 2);
    assert.equal(windowExtra({ search: 'unread=1', extra: 1 }, 'unread=1', false), 1);
    assert.equal(windowExtra({ search: '', extra: 2 }, 'q=jira', false), 0);
    assert.equal(windowExtra({ search: 'from=2026-11-01', extra: 1 }, '', false), 0);
  });

  it('windowExtra : « Tout » lève la fenêtre pour tous les filtres suivants, quel que soit le recul posé', () => {
    assert.equal(windowExtra({ search: '', extra: 0 }, '', true), WINDOW_LIFTED);
    assert.equal(windowExtra({ search: '', extra: 3 }, 'unread=1&group=pannes', true), WINDOW_LIFTED);
  });

  it('pressedPeriod : tant que la fenêtre de 14 jours borne la liste, aucun segment n’est pressé (pas « Tout »)', () => {
    assert.equal(pressedPeriod('all', { windowOn: true, extra: 0 }), null);
    // « Afficher 14 jours de plus » recule la fenêtre sans la lever
    assert.equal(pressedPeriod('all', { windowOn: true, extra: 2 }), null);
  });

  it('pressedPeriod : « Tout » n’est pressé qu’une fois la fenêtre levée, ou quand elle ne s’applique pas', () => {
    assert.equal(pressedPeriod('all', { windowOn: true, extra: WINDOW_LIFTED }), 'all');
    // vue par action, recherche ou période : pas de fenêtre, la liste montre tout le filtre
    assert.equal(pressedPeriod('all', { windowOn: false, extra: 0 }), 'all');
  });

  it('pressedPeriod : les autres périodes se pressent telles quelles', () => {
    for (const period of ['24h', '7d', '30d', 'custom'] as const) {
      assert.equal(pressedPeriod(period, { windowOn: false, extra: 0 }), period);
      assert.equal(pressedPeriod(period, { windowOn: true, extra: 0 }), period);
    }
  });
});

describe('Vue par action', () => {
  const at = (day: number, hour = 9): string => `2026-11-${String(day).padStart(2, '0')}T${String(hour).padStart(2, '0')}:00:00.000Z`;

  it('un groupe par action, triés par run le plus récent, runs du plus récent au plus ancien', () => {
    const runs = [
      run('a1', { actionId: 'a', label: 'Action A', provider: 'P1', startedAt: at(10) }),
      run('b1', { actionId: 'b', label: 'Action B', provider: 'P2', startedAt: at(18) }),
      run('a2', { actionId: 'a', label: 'Action A', provider: 'P1', startedAt: at(19) }),
      run('c1', { actionId: 'c', label: 'Action C', provider: 'P1', startedAt: at(5) }),
    ];
    const groups = groupByAction(runs);
    assert.deepEqual(groups.map((g) => g.actionId), ['a', 'b', 'c']);
    assert.deepEqual(groups[0]?.runs.map((r) => r.id), ['a2', 'a1']);
    assert.equal(groups[0]?.label, 'Action A');
    assert.equal(groups[0]?.provider, 'P1');
    assert.equal(groups[1]?.provider, 'P2');
  });

  it('compte tous les runs du groupe, hors fenêtre de 14 jours compris, et ne perd rien', () => {
    const runs = [
      run('n', { actionId: 'a', startedAt: at(19) }),
      run('o', { actionId: 'a', startedAt: '2026-01-02T09:00:00.000Z', createdAt: '2026-01-02T09:00:00.000Z' }),
    ];
    const [group] = groupByAction(runs);
    assert.equal(group?.runs.length, 2);
  });

  it('« dernier » : run fini le plus récent hors suites, en cours et suites écartés', () => {
    const runs = [
      run('cours', { actionId: 'a', status: 'EN_COURS', startedAt: at(20), endedAt: null, readAt: null }),
      run('suite', { actionId: 'a', status: 'PANNE', startedAt: at(19), endedAt: at(19, 10), parentRunId: 'racine', rootRunId: 'racine' }),
      run('racine', { actionId: 'a', status: 'OK', startedAt: at(18), endedAt: at(18, 10) }),
      run('vieux', { actionId: 'a', status: 'ECHEC', startedAt: at(10), endedAt: at(10, 10) }),
    ];
    const [group] = groupByAction(runs);
    assert.deepEqual(group?.last, { id: 'racine', status: 'OK', at: at(18, 10) });
    assert.equal(group?.runs.length, 4);
  });

  it('« dernier » : date de fin, sinon création ; nul quand rien n’est fini', () => {
    const [noEnd] = groupByAction([run('x', { actionId: 'a', status: 'ARRETE', endedAt: null, createdAt: at(12) })]);
    assert.equal(noEnd?.last?.at, at(12));
    const [running] = groupByAction([run('y', { actionId: 'a', status: 'EN_COURS', endedAt: null, readAt: null })]);
    assert.equal(running?.last, null);
  });

  it('les suites restent dans le groupe de leur action (groupRuns les range sous la racine)', () => {
    const runs = [
      run('s', { actionId: 'a', parentRunId: 'r', rootRunId: 'r', startedAt: at(19) }),
      run('r', { actionId: 'a', startedAt: at(18) }),
    ];
    const [group] = groupByAction(runs);
    assert.deepEqual(group?.runs.map((r) => r.id), ['s', 'r']);
  });

  it('liste vide : aucun groupe ; date illisible : le run reste dans son groupe', () => {
    assert.deepEqual(groupByAction([]), []);
    const [group] = groupByAction([run('bad', { actionId: 'a', startedAt: 'x', createdAt: 'y' }), run('good', { actionId: 'a', startedAt: at(19) })]);
    assert.deepEqual(group?.runs.map((r) => r.id), ['good', 'bad']);
  });
});
