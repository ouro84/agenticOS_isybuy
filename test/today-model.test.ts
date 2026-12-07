// Modèle de l'écran « Aujourd'hui » (#48, ADR-0055) : bande « Ce qui bloque » et son plafond (D335, D349), route du jour
// (D336, D347), répartition de la file (D337), prochain jour (D343), relecture d'un cache de la veille (D339), et la route
// `/dashboard` qui garde l'ancien accueil (D332).

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { AgendaView, HealthError, MeetingView } from '../web/src/api.ts';
import type { DecideItem, DecideKind } from '../web/src/decideApi.ts';
import { LEGACY_DASHBOARD_PATH, dashboardPath, homePath, parseRoute } from '../web/src/routes.ts';
import {
  BLOCK_CAP,
  blockBand,
  carriedRunIds,
  daysBetween,
  durationLabel,
  nextDayLabel,
  nextDayOf,
  nextDaySummary,
  nowIndex,
  planQueue,
  readFailureOf,
  sinceDayLabel,
  sinceLabel,
  sortedAttentes,
  stopsOf,
  wantsDayRefresh,
} from '../web/src/todayModel.ts';

const NBSP = ' ';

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

const health = (id: string): HealthError => ({ id, message: `Panne ${id}`, at: '2026-12-04T07:58:00Z' });

function meeting(start: string, end: string, title: string, day = '2026-12-04', support: NonNullable<MeetingView['prep']>['support'] = null): MeetingView {
  return { start, end, title, url: null, day, prep: support ? { actionId: 'prep', label: 'Préparation', param: 'date', launchable: true, support } : null };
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

describe('Ce qui bloque (D335, D349)', () => {
  it('santé et lectures d’abord, puis questions et propositions, la plus ancienne d’abord ; révisions et brouillons exclus', () => {
    const queue = [
      item('q2', 'question', '2026-12-04T08:00:00Z'),
      item('rev', 'revision', '2026-12-01T08:00:00Z'),
      item('p1', 'proposition', '2026-12-03T08:00:00Z'),
      item('b', 'brouillon', '2026-12-02T08:00:00Z'),
    ];
    const failure = readFailureOf('agenda', feed({ lastFailure: { runId: 'rf', at: '2026-12-04T07:02:00Z', status: 'PANNE' } }))!;
    const band = blockBand([health('login')], [failure], queue);
    assert.deepEqual(band.rows.map((row) => row.key), ['h:login', 'r:agenda', 'd:p1', 'd:q2']);
    assert.equal(band.total, 4);
    assert.equal(band.more, 0);
  });

  it('plafond de cinq : les questions et propositions en trop sont comptées, la santé n’est jamais coupée', () => {
    const queue = Array.from({ length: 9 }, (_, i) => item(`q${i}`, i % 2 ? 'proposition' : 'question', `2026-12-0${1 + (i % 3)}T0${i}:00:00Z`));
    const band = blockBand([health('a')], [], queue);
    assert.equal(BLOCK_CAP, 5);
    assert.equal(band.rows.length, 5);
    assert.equal(band.total, 10);
    assert.equal(band.more, 5);
    const many = blockBand(['a', 'b', 'c', 'd', 'e', 'f'].map(health), [], queue);
    assert.equal(many.rows.length, 6, 'six erreurs de santé, aucune coupée');
    assert.equal(many.more, 9);
  });

  it('lecture échouée : seulement sans relecture en cours ; une source absente n’échoue jamais', () => {
    const lastFailure = { runId: 'rf', at: '2026-12-04T07:02:00Z', status: 'PANNE' };
    assert.equal(readFailureOf('agenda', feed()), null);
    assert.equal(readFailureOf('agenda', feed({ lastFailure, runningRunId: 'r2' })), null);
    assert.equal(readFailureOf('agenda', { available: false }), null);
    assert.equal(readFailureOf('agenda', null), null);
    assert.deepEqual(readFailureOf('todo', feed({ lastFailure })), { kind: 'todo', runId: 'rf', at: lastFailure.at, status: 'PANNE', lastValid: '2026-12-04T07:02:00Z' });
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

describe('répartition de la file (D336, D337)', () => {
  it('brouillon du jour porté par une réunion : ni « Aussi pour aujourd’hui » ni « Ensuite » ; sinon il va dans la route', () => {
    const queue = [
      item('q', 'question', '2026-12-04T08:00:00Z'),
      item('carried', 'brouillon', '2026-12-04T07:00:00Z', '2026-12-04'),
      item('orphan', 'brouillon', '2026-12-04T06:00:00Z', '2026-12-04'),
      item('later', 'brouillon', '2026-12-03T06:00:00Z', '2026-12-08'),
      item('rev', 'revision', '2026-12-03T06:00:00Z'),
      // Brouillon plus ancien de la même préparation : une relance a suivi, la réunion le porte encore.
      { ...item('older', 'brouillon', '2026-12-04T05:00:00Z', '2026-12-04'), run: { id: 'older', label: 'x', actionId: 'prep' } as DecideItem['run'] },
      // Même action, autre jour : pas portée.
      { ...item('other-day', 'brouillon', '2026-12-04T05:30:00Z', '2026-12-08'), run: { id: 'other-day', label: 'x', actionId: 'prep' } as DecideItem['run'] },
    ];
    const carried = carriedRunIds([meeting('a', 'b', 'Suivi', '2026-12-04', { state: 'running', runId: 'relance', since: 'x' }), meeting('c', 'd', 'Autre', '2026-12-04', { state: 'ready', runId: 'carried', at: 'x', output: null, pending: true })]);
    const plan = planQueue(queue, '2026-12-04', carried);
    assert.deepEqual(plan.today.map((it) => it.run.id), ['orphan']);
    assert.deepEqual(plan.next.map((it) => it.run.id), ['later', 'rev', 'other-day']);
  });

  it('attentes : la plus ancienne d’abord, sans date en dernier, ordre du serveur à date égale', () => {
    const base = { source: 'Jira', title: 't', author: null, excerpt: null };
    const sorted = sortedAttentes([
      { ...base, url: 'u1', since: null },
      { ...base, url: 'u2', since: '2026-12-03' },
      { ...base, url: 'u3', since: '2026-12-01' },
      { ...base, url: 'u4', since: '2026-12-03' },
    ]);
    assert.deepEqual(sorted.map((it) => it.url), ['u3', 'u2', 'u4', 'u1']);
  });
});

describe('prochain jour (D343)', () => {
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
    assert.equal(nextDayLabel('2026-12-05', '2026-12-04'), 'Demain, sam. 5 déc.');
    assert.equal(nextDayLabel('2026-12-08', '2026-12-04'), 'Mar. 8 déc.');
  });

  it('aucun jour après aujourd’hui ou pas de source : rien ; jour sans réunion : « Aucune réunion »', () => {
    assert.equal(nextDayOf({ available: false }, '2026-12-04'), null);
    assert.equal(nextDayOf({ ...agenda, days: ['2026-12-04'] }, '2026-12-04'), null);
    assert.equal(nextDaySummary(nextDayOf({ ...agenda, meetings: [] }, '2026-12-04')!), 'Aucune réunion');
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

describe('routes (D332, ADR-0058)', () => {
  it('`/` est l’Accueil ; `/dashboard`, fondu dedans, y redirige', () => {
    assert.deepEqual(parseRoute('/'), { name: 'home' });
    assert.deepEqual(parseRoute(LEGACY_DASHBOARD_PATH), { name: 'redirect', to: '/' });
    assert.deepEqual(parseRoute('/dashboard/'), { name: 'redirect', to: '/' });
    assert.equal(homePath(), '/');
    assert.equal(dashboardPath(), '/');
  });
});
