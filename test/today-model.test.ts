// Modèle de l'Accueil (ADR-0059 ; #48, ADR-0055) : « Ce qui bloque » (problèmes du poste, pannes récentes, décisions en
// une ligne), « À relire » hors file et hors pannes, dernier run fini, agenda (route du jour, jour suivant, fraîcheur en
// infobulle, bloc masqué sans source), « Ensuite » replié, relecture d'un cache de la veille (D339), et la route
// `/dashboard` fondue dans l'Accueil.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { AgendaView, HealthError, MeetingView, RunSummary } from '../web/src/api.ts';
import type { DecideItem, DecideKind, DecideQueue } from '../web/src/decideApi.ts';
import { SERVER_UNREACHABLE_ID } from '../web/src/health.ts';
import { LEGACY_DASHBOARD_PATH, dashboardPath, homePath, parseRoute } from '../web/src/routes.ts';
import {
  agendaShown,
  blockRows,
  blockingIssues,
  daysBetween,
  decisionsText,
  durationLabel,
  ensuiteSummary,
  failuresText,
  freshnessOf,
  lastFinished,
  nextDayLabel,
  nextDayOf,
  nextDaySummary,
  nowIndex,
  readFailureOf,
  recentFailures,
  rereadItems,
  sinceDayLabel,
  sinceLabel,
  sortedAttentes,
  stopsOf,
  wantsDayRefresh,
  watchIssues,
} from '../web/src/todayModel.ts';

const NBSP = ' ';

function item(id: string, kind: DecideKind, waitingSince: string, echeance: string | null = null): DecideItem {
  return {
    kind,
    run: { id, label: `Action ${id}` } as DecideItem['run'],
    decideOn: id,
    waitingSince,
    echeance,
    subject: null,
  };
}

const queueOf = (items: DecideItem[]): DecideQueue => ({ items, total: items.length, byKind: {} as DecideQueue['byKind'] });

const health = (id: string, level?: 'warning'): HealthError => ({ id, message: `Panne ${id}`, at: '2026-12-04T07:58:00Z', ...(level ? { level } : {}) });

function run(id: string, status: RunSummary['status'], endedAt: string | null, over: Partial<RunSummary> = {}): RunSummary {
  return {
    id,
    actionId: id,
    label: `Action ${id}`,
    provider: 'p',
    runner: 'claude',
    status,
    cause: null,
    createdAt: endedAt ?? '2026-12-04T00:00:00Z',
    startedAt: null,
    endedAt,
    readAt: null,
    replayOf: null,
    ...over,
  } as RunSummary;
}

function meeting(start: string, end: string, title: string, day = '2026-12-04', support: NonNullable<MeetingView['prep']>['support'] = null): MeetingView {
  return { start, end, title, url: null, day, prep: support ? { actionId: 'prep', label: 'Préparation', param: 'date', value: day, launchable: true, support } : null };
}

const feed = (over: Partial<{ readAt: string | null; runningRunId: string | null; lastFailure: { runId: string; at: string; status: string } | null }> = {}) => ({
  available: true as const,
  actionId: 'agenda',
  readAt: '2026-12-04T07:02:00Z',
  cacheRunId: 'r0',
  runningRunId: null,
  runningSince: null,
  lastFailure: null,
  ...over,
});

describe('Ce qui bloque (ADR-0059)', () => {
  const now = Date.parse('2026-12-04T10:00:00Z');

  it('pannes récentes : PANNE, ECHEC, TIMEOUT de moins de 24 h, non lues, non rejouées ; la plus récente d’abord', () => {
    const runs = [
      run('old', 'PANNE', '2026-12-03T09:00:00Z'),
      run('read', 'ECHEC', '2026-12-04T08:00:00Z', { readAt: '2026-12-04T08:30:00Z' }),
      run('replayed', 'TIMEOUT', '2026-12-04T07:00:00Z'),
      run('replay', 'OK', '2026-12-04T07:30:00Z', { replayOf: 'replayed' }),
      run('ok', 'OK', '2026-12-04T09:00:00Z'),
      run('a', 'PANNE', '2026-12-04T06:00:00Z'),
      run('b', 'TIMEOUT', '2026-12-04T09:30:00Z'),
    ];
    assert.deepEqual(recentFailures(runs, now).map((r) => r.id), ['b', 'a']);
  });

  it('problèmes du poste : seulement ce qui bloque un geste ; « iZy OS ne répond plus » remplace la liste', () => {
    assert.deepEqual(
      blockingIssues([health('connecteur:outlook'), health('claude-lent'), health('login', 'warning')], null).map((i) => i.error.id),
      ['connecteur:outlook'],
    );
    const down = blockingIssues([health('connecteur:outlook')], '2026-12-04T09:58:00Z');
    assert.deepEqual(down.map((i) => i.error.id), [SERVER_UNREACHABLE_ID]);
    assert.equal(down[0].headline, 'iZy OS ne répond plus.');
  });

  it('points à surveiller : le reste de la santé, repliés à part ; aucun quand le serveur ne répond plus', () => {
    const errors = [health('connecteur:outlook'), health('claude-lent'), health('login', 'warning')];
    assert.deepEqual(watchIssues(errors, null).map((i) => i.error.id), ['claude-lent', 'login']);
    assert.deepEqual(watchIssues(errors, '2026-12-04T09:58:00Z'), []);
  });

  it('pannes en une ligne : la cause d’une panne seule, les actions de plusieurs', () => {
    const one = failuresText([run('a', 'TIMEOUT', 'x', { label: 'Relevé Datadog', cause: 'délai de 30 min dépassé' })]);
    assert.equal(one.title, '« Relevé Datadog » a dépassé son délai.');
    assert.equal(one.text, 'délai de 30 min dépassé.');
    assert.equal(failuresText([run('a', 'PANNE', 'x', { label: 'X' })]).text, 'Le CR ne dit pas la cause.');
    const many = failuresText([run('a', 'PANNE', 'x', { label: 'Sonde' }), run('b', 'ECHEC', 'x', { label: 'Relevé' }), run('c', 'PANNE', 'x', { label: 'Sonde' })]);
    assert.equal(many.title, `3${NBSP}runs ont échoué depuis 24${NBSP}h.`);
    assert.equal(many.text, 'Sonde (2) et Relevé.');
  });

  it('décisions en une ligne : le total, puis la file résumée par nature, deux actions nommées au plus', () => {
    const queue = queueOf([
      item('b', 'brouillon', '2026-12-04T08:00:00Z'),
      item('p1', 'proposition', '2026-11-29T08:00:00Z'),
      item('p2', 'proposition', '2026-12-02T08:00:00Z'),
      item('p3', 'proposition', '2026-12-02T09:00:00Z'),
      item('q', 'question', '2026-12-03T08:00:00Z'),
    ]);
    const text = decisionsText(queue)!;
    assert.equal(text.title, `5${NBSP}décisions vous attendent`);
    assert.equal(
      text.text,
      `1${NBSP}run attend vos réponses (Action q), 3${NBSP}runs proposent des écritures (Action p1, Action p2, …) et 1${NBSP}brouillon à relire (Action b).`,
    );
    assert.equal(text.oldest, '2026-11-29T08:00:00.000Z');
    assert.equal(decisionsText(queueOf([item('q', 'question', 'x')]))!.title, `1${NBSP}décision vous attend`);
    assert.equal(decisionsText(queueOf([])), null);
    assert.equal(decisionsText(null), null);
  });

  it('ordre : problèmes, pannes en une ligne, décisions en une ligne ; rien sinon', () => {
    const rows = blockRows(blockingIssues([health('claude')], null), [run('a', 'PANNE', 'x')], queueOf([item('q', 'question', 'x')]));
    assert.deepEqual(rows.map((row) => row.key), ['h:claude', 'failures', 'decisions']);
    assert.deepEqual(blockRows([], [], queueOf([])), []);
    assert.deepEqual(blockRows([], [], null), []);
  });
});

describe('À relire et En cours', () => {
  it('à relire : la boîte hors file et hors pannes déjà dans « Ce qui bloque », le plus ancien d’abord', () => {
    const inbox = [
      run('new', 'OK', '2026-12-04T09:00:00Z'),
      run('queued', 'A_VALIDER', '2026-12-01T09:00:00Z'),
      run('fail', 'PANNE', '2026-12-04T08:00:00Z'),
      run('old', 'PARTIEL', '2026-12-02T09:00:00Z'),
    ];
    const queue = queueOf([item('queued', 'proposition', 'x')]);
    assert.deepEqual(rereadItems(inbox, queue, new Set(['fail']))!.map((r) => r.id), ['old', 'new']);
    assert.deepEqual(rereadItems(inbox, null, new Set())!.map((r) => r.id), ['queued', 'old', 'fail', 'new'], 'sans file lue : toute la boîte');
    assert.equal(rereadItems(null, queue, new Set()), null);
  });

  it('dernier run fini : le plus récent par sa fin, jamais un run en cours', () => {
    const runs = [run('a', 'OK', '2026-12-04T08:00:00Z'), run('live', 'EN_COURS', null), run('b', 'PANNE', '2026-12-04T09:00:00Z')];
    assert.equal(lastFinished(runs)?.id, 'b');
    assert.equal(lastFinished([run('live', 'EN_COURS', null)]), null);
    assert.equal(lastFinished([]), null);
  });
});

describe('lectures de l’agenda et des attentes', () => {
  it('lecture échouée : seulement sans relecture en cours ; une source absente n’échoue jamais', () => {
    const lastFailure = { runId: 'rf', at: '2026-12-04T07:02:00Z', status: 'PANNE' };
    assert.equal(readFailureOf('agenda', feed()), null);
    assert.equal(readFailureOf('agenda', feed({ lastFailure, runningRunId: 'r2' })), null);
    assert.equal(readFailureOf('agenda', { available: false }), null);
    assert.equal(readFailureOf('agenda', null), null);
    assert.deepEqual(readFailureOf('attentes', feed({ lastFailure })), {
      kind: 'attentes',
      runId: 'rf',
      at: lastFailure.at,
      status: 'PANNE',
      lastValid: '2026-12-04T07:02:00Z',
    });
  });

  it('fraîcheur en infobulle : lue, en cours, échouée, ancienne, jamais lue', () => {
    const at = (iso: string): string => `à ${iso.slice(11, 16)}`;
    const dayOf = (iso: string): string => iso.slice(0, 10);
    assert.deepEqual(freshnessOf('agenda', feed(), '2026-12-04', at, dayOf), { text: 'Agenda lu à 07:02', stale: false });
    assert.deepEqual(freshnessOf('agenda', feed({ runningRunId: 'r' }), '2026-12-04', at, dayOf), { text: 'Lecture en cours…', stale: false });
    assert.deepEqual(
      freshnessOf('attentes', feed({ lastFailure: { runId: 'f', at: '2026-12-04T08:00:00Z', status: 'PANNE' } }), '2026-12-04', at, dayOf),
      { text: 'Lecture échouée à 08:00 · attentes lues à 07:02', stale: true },
    );
    assert.equal(freshnessOf('agenda', feed(), '2026-12-05', at, dayOf).stale, true, 'lue la veille');
    assert.deepEqual(freshnessOf('agenda', feed({ readAt: null }), '2026-12-04', at, dayOf), { text: 'Agenda pas encore lu', stale: false });
    assert.deepEqual(freshnessOf('attentes', null, '2026-12-04', at, dayOf), { text: 'Attentes pas encore lues', stale: false });
  });
});

describe('route du jour (D336, D347)', () => {
  const day = [
    meeting('2026-12-04T09:30:00+01:00', '2026-12-04T09:45:00+01:00', 'Daily'),
    meeting('2026-12-04T10:00:00+01:00', '2026-12-04T11:00:00+01:00', 'Suivi QA'),
    meeting('2026-12-04T11:30:00+01:00', '2026-12-04T12:00:00+01:00', 'Client'),
    meeting('2026-12-05T09:30:00+01:00', '2026-12-05T09:45:00+01:00', 'Demain', '2026-12-05'),
  ];

  it('passée, en cours, la prochaine, plus tard ; seulement les réunions du jour', () => {
    const stops = stopsOf(day, '2026-12-04', Date.parse('2026-12-04T10:15:00+01:00'));
    assert.deepEqual(stops.map((stop) => [stop.meeting.title, stop.when]), [['Daily', 'past'], ['Suivi QA', 'now'], ['Client', 'next']]);
    assert.equal(nowIndex(stops), 2);
  });

  it('trait « maintenant » en tête avant la journée, en fin de route après', () => {
    assert.equal(nowIndex(stopsOf(day, '2026-12-04', Date.parse('2026-12-04T08:00:00+01:00'))), 0);
    assert.equal(nowIndex(stopsOf(day, '2026-12-04', Date.parse('2026-12-04T18:00:00+01:00'))), 3);
  });

  it('durée lisible, vide si incohérente', () => {
    assert.equal(durationLabel('2026-12-04T09:30:00Z', '2026-12-04T09:45:00Z'), `15${NBSP}min`);
    assert.equal(durationLabel('2026-12-04T10:00:00Z', '2026-12-04T11:00:00Z'), `1${NBSP}h`);
    assert.equal(durationLabel('2026-12-04T14:00:00Z', '2026-12-04T15:30:00Z'), `1${NBSP}h${NBSP}30`);
    assert.equal(durationLabel('2026-12-04T15:00:00Z', '2026-12-04T14:00:00Z'), '');
  });
});

describe('prochain jour, replié (D343, ADR-0059)', () => {
  const agenda: AgendaView = {
    ...feed(),
    truncated: false,
    days: ['2026-12-04', '2026-12-08', '2026-12-05'],
    today: '2026-12-04',
    meetings: [
      meeting('2026-12-05T09:30:00+01:00', '2026-12-05T09:45:00+01:00', 'Daily', '2026-12-05'),
      meeting('2026-12-05T10:00:00+01:00', '2026-12-05T11:00:00+01:00', 'Planning', '2026-12-05', { state: 'ready', runId: 'r', at: 'x', output: null, pending: false }),
    ],
  };

  it('le premier jour lu après aujourd’hui, ses réunions et ses supports prêts', () => {
    const next = nextDayOf(agenda, '2026-12-04')!;
    assert.equal(next.day, '2026-12-05');
    assert.equal(next.meetings.length, 2);
    assert.equal(nextDaySummary(next), `2${NBSP}réunions · 1${NBSP}support prêt`);
    assert.equal(nextDayLabel('2026-12-05', '2026-12-04'), 'Demain');
    assert.equal(nextDayLabel('2026-12-08', '2026-12-04'), 'Mar. 8 déc.');
  });

  it('aucun jour après aujourd’hui ou pas de source : rien ; jour sans réunion : « Aucune réunion »', () => {
    assert.equal(nextDayOf({ available: false }, '2026-12-04'), null);
    assert.equal(nextDayOf({ ...agenda, days: ['2026-12-04'] }, '2026-12-04'), null);
    assert.equal(nextDaySummary(nextDayOf({ ...agenda, meetings: [] }, '2026-12-04')!), 'Aucune réunion');
  });

  it('bloc masqué sans source, ou sans réunion aujourd’hui ni jour suivant lu', () => {
    assert.equal(agendaShown({ available: false }, '2026-12-04'), false);
    assert.equal(agendaShown(null, '2026-12-04'), false);
    assert.equal(agendaShown({ ...agenda, days: ['2026-12-04'], meetings: [] }, '2026-12-04'), false);
    assert.equal(agendaShown(agenda, '2026-12-04'), true, 'rien aujourd’hui, mais un jour suivant lu');
    assert.equal(agendaShown({ ...agenda, days: ['2026-12-04'], meetings: [meeting('a', 'b', 'Daily')] }, '2026-12-04'), true);
  });
});

describe('Ensuite : attentes ailleurs, replié', () => {
  const base = { source: 'Jira', title: 't', author: null, excerpt: null };

  it('attentes : la plus ancienne d’abord, sans date en dernier, ordre du serveur à date égale', () => {
    const sorted = sortedAttentes([
      { ...base, url: 'u1', since: null },
      { ...base, url: 'u2', since: '2026-12-03' },
      { ...base, url: 'u3', since: '2026-12-01' },
      { ...base, url: 'u4', since: '2026-12-03' },
    ]);
    assert.deepEqual(sorted.map((it) => it.url), ['u3', 'u2', 'u4', 'u1']);
  });

  it('la ligne repliée dit le compte et l’ancienneté', () => {
    assert.equal(
      ensuiteSummary([{ ...base, url: 'a', since: '2026-11-07' }, { ...base, url: 'b', since: null }], '2026-12-04'),
      `2${NBSP}attentes ailleurs, la plus ancienne depuis 27${NBSP}j`,
    );
    assert.equal(ensuiteSummary([{ ...base, url: 'a', since: '2026-12-01' }], '2026-12-04'), `1${NBSP}attente ailleurs, elle attend depuis 3${NBSP}j`);
    assert.equal(ensuiteSummary([{ ...base, url: 'a', since: null }], '2026-12-04'), `1${NBSP}attente ailleurs`);
  });
});

describe('libellés de durée', () => {
  const now = Date.parse('2026-12-04T10:00:00Z');
  it('depuis minutes, heures, jours', () => {
    assert.equal(sinceLabel('2026-12-04T09:20:00Z', now), `depuis 40${NBSP}min`);
    assert.equal(sinceLabel('2026-12-04T08:00:00Z', now), `depuis 2${NBSP}h`);
    assert.equal(sinceLabel('2026-12-01T09:00:00Z', now), `depuis 3${NBSP}j`);
    assert.equal(sinceLabel('pas une date', now), '—');
    assert.equal(sinceDayLabel('2026-12-01', '2026-12-04'), `depuis 3${NBSP}j`);
    assert.equal(sinceDayLabel('2026-12-04', '2026-12-04'), 'aujourd’hui');
    assert.equal(sinceDayLabel(null, '2026-12-04'), null);
    assert.equal(daysBetween('2026-11-30', '2026-12-01'), 1);
  });
});

describe('relecture d’un cache de la veille (D339)', () => {
  const dayOf = (iso: string): string => iso.slice(0, 10);
  it('cache d’un jour précédent ou absent : relire ; du jour, en cours ou échec du jour : non', () => {
    assert.equal(wantsDayRefresh(feed({ readAt: '2026-12-03T17:00:00Z' }), '2026-12-04', dayOf), true);
    assert.equal(wantsDayRefresh(feed({ readAt: null }), '2026-12-04', dayOf), true);
    assert.equal(wantsDayRefresh(feed(), '2026-12-04', dayOf), false);
    assert.equal(wantsDayRefresh(feed({ readAt: '2026-12-03T17:00:00Z', runningRunId: 'r' }), '2026-12-04', dayOf), false);
    assert.equal(
      wantsDayRefresh(feed({ readAt: '2026-12-03T17:00:00Z', lastFailure: { runId: 'f', at: '2026-12-04T07:00:00Z', status: 'PANNE' } }), '2026-12-04', dayOf),
      false,
      'pas de relance en boucle après un échec du jour',
    );
    assert.equal(wantsDayRefresh({ available: false }, '2026-12-04', dayOf), false);
  });
});

describe('routes (D332, ADR-0059)', () => {
  it('`/` est l’Accueil ; `/dashboard`, fondu dedans, y redirige', () => {
    assert.deepEqual(parseRoute('/'), { name: 'home' });
    assert.deepEqual(parseRoute(LEGACY_DASHBOARD_PATH), { name: 'redirect', to: '/' });
    assert.deepEqual(parseRoute('/dashboard/'), { name: 'redirect', to: '/' });
    assert.equal(homePath(), '/');
    assert.equal(dashboardPath(), '/');
  });
});
