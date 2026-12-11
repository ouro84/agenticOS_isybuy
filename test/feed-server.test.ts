// Agenda et attentes côté serveur (#48, ADR-0055) : ProvidedFeed (cache du dernier run OK ou PARTIEL, échec visible,
// rafraîchir idempotent, démarrage et report de créneau), AgendaService (jours lus, jour local, préparation d'une réunion
// et son support), AttentesService, routes. Index, registre, Planificateur, horloge et minuteur sont des doubles.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../src/server/app.ts';
import type { IndexReader } from '../src/server/app.ts';
import { AgendaService, supportOutput } from '../src/server/agenda.ts';
import type { AgendaView } from '../src/server/agenda.ts';
import { AttentesService } from '../src/server/attentes.ts';
import type { AttentesView } from '../src/server/attentes.ts';
import { readCacheFile } from '../src/server/feed.ts';
import type { LaunchRequest, LaunchResult } from '../src/server/launcher.ts';
import { MarksStore } from '../src/server/marks.ts';
import { SearchIndex } from '../src/server/search.ts';
import type { ScheduleSnapshot } from '../src/server/schedule.ts';
import { TODO_FRESH_MS, TODO_SLOT_MS } from '../src/server/todo.ts';

const NOW = Date.parse('2026-12-03T10:00:00.000Z');
const minutes = (n: number) => n * 60_000;
const at = (offsetMs: number) => new Date(NOW + offsetMs).toISOString();
const utcDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const utcTime = (ms: number) => new Date(ms).toISOString().slice(11, 16).replace(':', '');

const agendaAction = { id: 'agenda-jour', label: 'Agenda', runner: 'claude', provider: 'AgentPO', provides: 'agenda', params: [] };
const attentesAction = { id: 'attentes-jour', label: 'Attentes', runner: 'claude', provider: 'AgentPO', provides: 'attentes', params: [] };
const prepAction = {
  id: 'prepa-qa', label: 'Préparer le suivi QA', runner: 'claude', provider: 'AgentPO', echeance: 'jour',
  params: [{ name: 'jour', type: 'string', required: true }],
};
const otherAction = { id: 'autre', label: 'Autre', runner: 'claude', provider: 'AgentPO', params: [] };

interface FakeRun {
  folder: string;
  meta: { actionId: string; status: string; createdAt: string; startedAt: string | null; endedAt: string | null; parentRunId: string | null; params?: Record<string, unknown>; outputs?: string[]; action?: { provides?: string } };
  marks: Record<string, unknown>;
}
const fakeRun = (folder: string, status: string, endOffset: number | null, actionId: string, extra: Partial<FakeRun['meta']> = {}, marks: Record<string, unknown> = {}): FakeRun => ({
  folder,
  meta: { actionId, status, createdAt: at(endOffset ?? 0), startedAt: at(endOffset ?? 0), endedAt: endOffset === null ? null : at(endOffset), parentRunId: null, ...extra },
  marks,
});

const meetingFile = (over: Record<string, unknown> = {}) => ({
  start: '2026-12-03T14:00:00.000Z', end: '2026-12-03T15:00:00.000Z', title: 'Suivi QA', url: null, actionId: null, ...over,
});
const agendaFile = (meetings: unknown[], days = ['2026-12-03', '2026-12-04'], truncated = false) => ({ schemaVersion: 1, days, truncated, meetings });
const attenteFile = (over: Record<string, unknown> = {}) => ({
  source: 'Teams', title: 'Question', url: 'https://x.example.com/1', since: '2026-12-01', author: null, excerpt: null, ...over,
});
const attentesFile = (items: unknown[], truncated = false) => ({ schemaVersion: 1, truncated, items });

class Harness {
  runs: FakeRun[] = [];
  files = new Map<string, unknown>();
  actions: unknown[] = [agendaAction, attentesAction, prepAction, otherAction];
  launches: LaunchRequest[] = [];
  launch: (request: LaunchRequest) => Promise<LaunchResult> = async (request) => {
    this.launches.push(request);
    return { ok: true, id: 'run-lance' };
  };
  now = NOW;
  timers: { cb: () => void; ms: number; cancelled: boolean }[] = [];
  snapshot: ScheduleSnapshot = { tasks: [], readAt: at(0), pending: false, error: null };
  scheduleRefreshes = 0;

  private common() {
    return {
      registry: () => ({ registry: { actions: this.actions } as never }),
      index: {
        list: () => this.runs as never,
        get: (folder: string) => this.runs.find((entry) => entry.folder === folder) as never,
        childrenOf: (folder: string) => this.runs.filter((entry) => entry.meta.parentRunId === folder) as never,
      },
      launch: (request: LaunchRequest) => this.launch(request),
      registryFile: 'actions.yaml',
      schedule: { refresh: async () => { this.scheduleRefreshes++; }, current: () => this.snapshot },
      now: () => this.now,
      setTimer: (cb: () => void, ms: number) => {
        const timer = { cb, ms, cancelled: false };
        this.timers.push(timer);
        return () => { timer.cancelled = true; };
      },
      read: (folder: string) => (this.files.has(folder) ? { sig: JSON.stringify(this.files.get(folder)), raw: this.files.get(folder) } : null),
      log: () => undefined,
    };
  }

  agenda(extra: Record<string, unknown> = {}): AgendaService {
    return new AgendaService({ ...this.common(), dayOf: utcDay, timeOf: utcTime, ...extra } as never);
  }

  attentes(extra: Record<string, unknown> = {}): AttentesService {
    return new AttentesService({ ...this.common(), ...extra } as never);
  }
}

const task = (extra: Record<string, unknown>) => ({ folder: '\\AgentPO\\', name: 'autre', state: 'Ready', nextRunAt: null, lastRunAt: null, lastResult: 0, ...extra });
const asAgenda = (view: AgendaView) => {
  assert.ok(view.available);
  return view;
};
const asAttentes = (view: AttentesView) => {
  assert.ok(view.available);
  return view;
};
const flush = () => new Promise((resolve) => setImmediate(resolve));

describe('AttentesService : lecture du cache', () => {
  it('sans action fournit: attentes : { available: false }, refresh 404, aucun run au démarrage ; une action agenda ne la fournit pas', async () => {
    const h = new Harness();
    h.actions = [agendaAction, otherAction];
    const service = h.attentes();
    assert.deepEqual(service.view(), { available: false });
    assert.equal((await service.refresh()).status, 404);
    await service.startupRefresh();
    assert.equal(h.launches.length, 0);
  });

  it('prend le fichier du dernier run OK ; état complet', () => {
    const h = new Harness();
    h.runs = [fakeRun('run-1', 'OK', -minutes(50), 'attentes-jour'), fakeRun('run-2', 'PARTIEL', -minutes(5), 'attentes-jour')];
    h.files.set('run-1', attentesFile([attenteFile({ title: 'Ancien' })]));
    h.files.set('run-2', attentesFile([attenteFile({ title: 'Frais' })], true));
    const view = asAttentes(h.attentes().view());
    assert.equal(view.actionId, 'attentes-jour');
    assert.equal(view.cacheRunId, 'run-2');
    assert.equal(view.readAt, at(-minutes(5)));
    assert.equal(view.truncated, true);
    assert.deepEqual(view.items.map((entry) => entry.title), ['Frais']);
    assert.deepEqual([view.runningRunId, view.runningSince, view.lastFailure], [null, null, null]);
  });

  it('cache sauté : fichier absent, schemaVersion faux, aucun élément exploitable → repli sur le run précédent ; rien de valide → liste vide', () => {
    const h = new Harness();
    h.runs = [fakeRun('run-1', 'OK', -minutes(50), 'attentes-jour'), fakeRun('run-2', 'OK', -minutes(20), 'attentes-jour'), fakeRun('run-3', 'OK', -minutes(5), 'attentes-jour')];
    h.files.set('run-1', attentesFile([attenteFile({ title: 'Valide' })]));
    h.files.set('run-2', { ...attentesFile([]), schemaVersion: 2 });
    // run-3 : pas de fichier.
    const service = h.attentes();
    assert.equal(asAttentes(service.view()).cacheRunId, 'run-1');
    h.files.set('run-3', attentesFile([attenteFile({ title: 'Frais' })]));
    assert.equal(asAttentes(service.view()).cacheRunId, 'run-3');
    h.files.clear();
    const empty = asAttentes(service.view());
    assert.deepEqual([empty.items.length, empty.readAt, empty.cacheRunId, empty.truncated], [0, null, null, false]);
  });

  it('un fichier modifié par un tiers est revalidé : élément sans URL écarté, jamais d’exception', () => {
    const h = new Harness();
    h.runs = [fakeRun('run-1', 'OK', -minutes(5), 'attentes-jour')];
    h.files.set('run-1', attentesFile([{ ...attenteFile(), url: 'javascript:alert(1)' }, attenteFile({ title: 'Bon', url: 'https://x.example.com/ok' }), 'texte', null]));
    const view = asAttentes(h.attentes().view());
    assert.deepEqual(view.items.map((entry) => entry.title), ['Bon']);
  });

  it('lastFailure : dernier run final plus récent que le cache ; en cours signalé ; suites et autres actions ignorées', () => {
    const h = new Harness();
    h.runs = [fakeRun('run-1', 'OK', -minutes(40), 'attentes-jour'), fakeRun('run-2', 'PANNE', -minutes(10), 'attentes-jour'), fakeRun('run-3', 'EN_COURS', null, 'attentes-jour', { startedAt: at(-minutes(2)) })];
    h.runs.push(fakeRun('run-suite', 'ECHEC', -minutes(1), 'attentes-jour', { parentRunId: 'run-2' }));
    h.runs.push(fakeRun('run-autre', 'ECHEC', -minutes(1), 'autre'));
    h.files.set('run-1', attentesFile([attenteFile()]));
    const view = asAttentes(h.attentes().view());
    assert.equal(view.items.length, 1);
    assert.deepEqual(view.lastFailure, { runId: 'run-2', at: at(-minutes(10)), status: 'PANNE' });
    assert.equal(view.runningRunId, 'run-3');
    assert.equal(view.runningSince, at(-minutes(2)));
  });

  it('un run OK sans fichier exploitable, plus récent que le cache, est un échec visible', () => {
    const h = new Harness();
    h.runs = [fakeRun('run-1', 'OK', -minutes(40), 'attentes-jour'), fakeRun('run-2', 'OK', -minutes(10), 'attentes-jour')];
    h.files.set('run-1', attentesFile([attenteFile()]));
    const view = asAttentes(h.attentes().view());
    assert.equal(view.cacheRunId, 'run-1');
    assert.equal(view.lastFailure?.runId, 'run-2');
  });
});

describe('rafraîchir', () => {
  it('lance le run sans paramètre (202) ; un run en cours n’en crée pas un second (200)', async () => {
    const h = new Harness();
    const service = h.attentes();
    assert.deepEqual(await service.refresh(), { status: 202, body: { runId: 'run-lance' } });
    assert.deepEqual(h.launches, [{ actionId: 'attentes-jour', params: {}, registryFile: 'actions.yaml' }]);
    h.runs = [fakeRun('run-lance', 'EN_COURS', null, 'attentes-jour')];
    assert.deepEqual(await service.refresh(), { status: 200, body: { runId: 'run-lance' } });
    assert.equal(h.launches.length, 1);
  });

  it('deux demandes simultanées : un seul lancement, la seconde rend 200', async () => {
    const h = new Harness();
    let release: (value: LaunchResult) => void = () => undefined;
    h.launch = (request) => { h.launches.push(request); return new Promise((resolve) => { release = resolve; }); };
    const service = h.agenda();
    const first = service.refresh();
    const second = service.refresh();
    await flush();
    release({ ok: true, id: 'run-x' });
    assert.deepEqual(await first, { status: 202, body: { runId: 'run-x' } });
    assert.deepEqual(await second, { status: 200, body: { runId: 'run-x' } });
    assert.equal(h.launches.length, 1);
  });

  it('doublon vu par le CLI → 200 avec l’id existant ; autre refus traduit avec son statut', async () => {
    const h = new Harness();
    h.launch = async () => ({ ok: false, status: 409, error: 'doublon', runId: 'run-existant' } as never);
    assert.deepEqual(await h.attentes().refresh(), { status: 200, body: { runId: 'run-existant' } });
    h.launch = async () => ({ ok: false, status: 422, error: 'refusé', code: 'x' } as never);
    const reply = await h.attentes().refresh();
    assert.equal(reply.status, 422);
    assert.equal(reply.body.error, 'refusé');
    assert.equal(reply.body.code, 'x');
  });
});

describe('démarrage', () => {
  it('cache absent ou vieux (> 30 min) : un run sans paramètre', async () => {
    const h = new Harness();
    await h.attentes().startupRefresh();
    assert.deepEqual(h.launches, [{ actionId: 'attentes-jour', params: {}, registryFile: 'actions.yaml' }]);
    h.launches.length = 0;
    h.runs = [fakeRun('run-1', 'OK', -(TODO_FRESH_MS + minutes(1)), 'agenda-jour')];
    h.files.set('run-1', agendaFile([]));
    await h.agenda().startupRefresh();
    assert.deepEqual(h.launches.map((entry) => entry.actionId), ['agenda-jour']);
    assert.equal(h.timers.length, 0);
  });

  it('cache frais, run en cours ou échec récent : rien ; échec ancien : lecture', async () => {
    const h = new Harness();
    h.runs = [fakeRun('run-1', 'OK', -minutes(5), 'attentes-jour')];
    h.files.set('run-1', attentesFile([]));
    await h.attentes().startupRefresh();
    assert.equal(h.launches.length, 0);
    h.runs = [fakeRun('run-2', 'EN_COURS', null, 'attentes-jour')];
    await h.attentes().startupRefresh();
    assert.equal(h.launches.length, 0);
    h.runs = [fakeRun('run-3', 'PANNE', -minutes(10), 'attentes-jour')];
    await h.attentes().startupRefresh();
    assert.equal(h.launches.length, 0);
    h.runs = [fakeRun('run-3', 'PANNE', -minutes(40), 'attentes-jour')];
    await h.attentes().startupRefresh();
    assert.equal(h.launches.length, 1);
  });

  it('tâche en cours : aucun run, un seul report en fin de créneau, puis un seul run', async () => {
    const h = new Harness();
    h.actions.push({ ...otherAction });
    h.snapshot = { ...h.snapshot, tasks: [task({ state: 'Running' }) as never] };
    const service = h.attentes();
    await service.startupRefresh();
    assert.equal(h.launches.length, 0);
    assert.deepEqual(h.timers.map((timer) => timer.ms), [TODO_SLOT_MS]);
    await service.startupRefresh();
    assert.equal(h.timers.length, 1, 'pas de second report');
    h.now += TODO_SLOT_MS;
    h.timers[0]!.cb();
    await flush();
    assert.equal(h.launches.length, 1);
  });

  it('créneau proche (10 min) : report jusqu’à la fin du créneau ; cache rafraîchi entre-temps : pas de run', async () => {
    const h = new Harness();
    h.snapshot = { ...h.snapshot, tasks: [task({ nextRunAt: at(minutes(10)) }) as never] };
    await h.agenda().startupRefresh();
    assert.equal(h.launches.length, 0);
    assert.deepEqual(h.timers.map((timer) => timer.ms), [minutes(10) + TODO_SLOT_MS]);
    h.runs = [fakeRun('run-1', 'OK', 0, 'agenda-jour')];
    h.files.set('run-1', agendaFile([]));
    h.timers[0]!.cb();
    await flush();
    assert.equal(h.launches.length, 0);
  });

  it('tâche lointaine (20 min), passée ou désactivée, ou sans action du même nom : la lecture part tout de suite', async () => {
    for (const extra of [{ nextRunAt: at(minutes(20)) }, { nextRunAt: at(-minutes(5)) }, { nextRunAt: at(minutes(5)), state: 'Disabled' }, { name: 'serveur', state: 'Running' }]) {
      const h = new Harness();
      h.snapshot = { ...h.snapshot, tasks: [task(extra) as never] };
      await h.attentes().startupRefresh();
      assert.equal(h.launches.length, 1, JSON.stringify(extra));
      assert.equal(h.timers.length, 0);
    }
  });

  it('Planificateur illisible ou en panne : la lecture part ; stop() annule le report et empêche toute lecture', async () => {
    const h = new Harness();
    h.snapshot = { tasks: [task({ state: 'Running' }) as never], readAt: null, pending: false, error: { message: 'illisible', at: at(0) } };
    await h.attentes().startupRefresh();
    assert.equal(h.launches.length, 1);
    const h2 = new Harness();
    await h2.attentes({ schedule: { refresh: async () => { throw new Error('boom'); }, current: () => h2.snapshot } }).startupRefresh();
    assert.equal(h2.launches.length, 1);
    const h3 = new Harness();
    h3.snapshot = { ...h3.snapshot, tasks: [task({ state: 'Running' }) as never] };
    const service = h3.attentes();
    await service.startupRefresh();
    service.stop();
    assert.equal(h3.timers[0]!.cancelled, true);
    h3.timers[0]!.cb();
    await flush();
    assert.equal(h3.launches.length, 0);
  });

  it('exception du lanceur au démarrage : journalisée, jamais levée', async () => {
    const h = new Harness();
    const lines: string[] = [];
    h.launch = async () => { throw new Error('boum'); };
    await h.attentes({ log: (line: string) => lines.push(line) }).startupRefresh();
    assert.ok(lines.some((line) => /attentes : lecture du démarrage impossible : boum/.test(line)));
  });
});

describe('AgendaService : vue', () => {
  it('sans action fournit: agenda : { available: false } ; refresh 404', async () => {
    const h = new Harness();
    h.actions = [attentesAction];
    const service = h.agenda();
    assert.deepEqual(service.view(), { available: false });
    assert.equal((await service.refresh()).status, 404);
  });

  it('jour local par dayOf ; réunion hors des jours lus non montrée ; clés de la vue', () => {
    const h = new Harness();
    h.runs = [fakeRun('run-1', 'OK', -minutes(5), 'agenda-jour')];
    h.files.set('run-1', agendaFile([
      meetingFile({ title: 'Aujourd’hui' }),
      meetingFile({ title: 'Demain', start: '2026-12-04T08:00:00.000Z', end: '2026-12-04T09:00:00.000Z' }),
      meetingFile({ title: 'Hors jours lus', start: '2026-12-07T08:00:00.000Z', end: '2026-12-07T09:00:00.000Z' }),
      meetingFile({ title: 'Veille', start: '2026-12-02T08:00:00.000Z', end: '2026-12-02T09:00:00.000Z' }),
    ]));
    const view = asAgenda(h.agenda().view());
    assert.equal(view.today, '2026-12-03');
    assert.deepEqual(view.days, ['2026-12-03', '2026-12-04']);
    assert.deepEqual(view.meetings.map((entry) => [entry.title, entry.day, entry.prep]), [['Aujourd’hui', '2026-12-03', null], ['Demain', '2026-12-04', null]]);
    assert.deepEqual(Object.keys(view).sort(), ['actionId', 'available', 'cacheRunId', 'days', 'lastFailure', 'meetings', 'readAt', 'runningRunId', 'runningSince', 'today', 'truncated']);
    assert.equal('actionId' in view.meetings[0]!, false, 'l’action de la réunion ne sort que dans prep');
  });

  it('dayOf décide du jour : un fuseau décalé déplace la réunion hors des jours lus', () => {
    const h = new Harness();
    h.runs = [fakeRun('run-1', 'OK', -minutes(5), 'agenda-jour')];
    h.files.set('run-1', agendaFile([meetingFile({ start: '2026-12-03T23:30:00.000Z', end: '2026-12-04T00:30:00.000Z' })], ['2026-12-03']));
    assert.equal(asAgenda(h.agenda().view()).meetings.length, 1);
    const plusTwo = (ms: number) => utcDay(ms + 2 * 3_600_000);
    assert.equal(asAgenda(h.agenda({ dayOf: plusTwo }).view()).meetings.length, 0);
  });

  it('sans cache : jours vides, aucune réunion, readAt null ; tronqué reporté', () => {
    const h = new Harness();
    const empty = asAgenda(h.agenda().view());
    assert.deepEqual([empty.days, empty.meetings, empty.readAt, empty.truncated], [[], [], null, false]);
    h.runs = [fakeRun('run-1', 'PARTIEL', -minutes(5), 'agenda-jour')];
    h.files.set('run-1', agendaFile([], ['2026-12-03'], true));
    assert.equal(asAgenda(h.agenda().view()).truncated, true);
  });

  it('agenda.json invalide (schemaVersion 2) : run sauté, repli sur le run précédent', () => {
    const h = new Harness();
    h.runs = [fakeRun('run-1', 'OK', -minutes(40), 'agenda-jour'), fakeRun('run-2', 'OK', -minutes(5), 'agenda-jour')];
    h.files.set('run-1', agendaFile([meetingFile({ title: 'Ancien' })]));
    h.files.set('run-2', { ...agendaFile([]), schemaVersion: 2 });
    const view = asAgenda(h.agenda().view());
    assert.equal(view.cacheRunId, 'run-1');
    assert.equal(view.lastFailure?.runId, 'run-2');
  });
});

describe('AgendaService : préparation d’une réunion', () => {
  const withMeeting = (h: Harness, actionId: string | null = 'prepa-qa') => {
    h.runs.push(fakeRun('run-agenda', 'OK', -minutes(5), 'agenda-jour'));
    h.files.set('run-agenda', agendaFile([meetingFile({ actionId })]));
  };
  const prepOf = (h: Harness) => asAgenda(h.agenda().view()).meetings[0]!.prep;

  it('prep null : action inconnue, action sans echeance, action cloud-trigger ; sinon label, paramètre et launchable', () => {
    const h = new Harness();
    withMeeting(h, 'inconnue');
    assert.equal(prepOf(h), null);
    h.files.set('run-agenda', agendaFile([meetingFile({ actionId: 'autre' })]));
    assert.equal(prepOf(h), null, 'sans echeance');
    h.actions.push({ id: 'declencheur', label: 'D', runner: 'cloud-trigger', echeance: 'jour', params: [] });
    h.files.set('run-agenda', agendaFile([meetingFile({ actionId: 'declencheur' })]));
    assert.equal(prepOf(h), null, 'cloud-trigger');
    h.files.set('run-agenda', agendaFile([meetingFile({ actionId: 'prepa-qa' })]));
    assert.deepEqual(prepOf(h), { actionId: 'prepa-qa', label: 'Préparer le suivi QA', param: 'jour', value: '2026-12-03', launchable: true, support: null });
  });

  it('launchable : faux si un autre paramètre est requis sans défaut ; vrai s’il est facultatif ou a un défaut', () => {
    const h = new Harness();
    withMeeting(h);
    const withParams = (extra: unknown[]) => { h.actions = [agendaAction, { ...prepAction, params: [...prepAction.params, ...extra] }]; };
    withParams([{ name: 'ticket', type: 'string', required: true }]);
    assert.equal(prepOf(h)!.launchable, false);
    withParams([{ name: 'ticket', type: 'string', required: true, default: 'IDT-1' }]);
    assert.equal(prepOf(h)!.launchable, true);
    withParams([{ name: 'ticket', type: 'string', required: false }]);
    assert.equal(prepOf(h)!.launchable, true);
  });

  it('support : seuls les runs dont l’échéance vaut le jour de la réunion comptent ; le plus récent gagne', () => {
    const h = new Harness();
    withMeeting(h);
    h.runs.push(fakeRun('run-autre-jour', 'OK', -minutes(1), 'prepa-qa', { params: { jour: '2026-12-04' } }));
    h.runs.push(fakeRun('run-autre-action', 'OK', -minutes(1), 'autre', { params: { jour: '2026-12-03' } }));
    assert.equal(prepOf(h)!.support, null);
    h.runs.push(fakeRun('run-vieux', 'ECHEC', -minutes(60), 'prepa-qa', { params: { jour: '2026-12-03' } }));
    h.runs.push(fakeRun('run-recent', 'EN_COURS', null, 'prepa-qa', { params: { jour: '2026-12-03' }, startedAt: at(-minutes(3)) }));
    h.runs[h.runs.length - 1]!.meta.createdAt = at(-minutes(3));
    assert.deepEqual(prepOf(h)!.support, { state: 'running', runId: 'run-recent', since: at(-minutes(3)) });
  });

  it('support ready : n du premier .pptx, brouillon pending d’après la marque ; waiting ; failed', () => {
    const h = new Harness();
    withMeeting(h);
    const prep = (status: string, extra: Partial<FakeRun['meta']> = {}, marks: Record<string, unknown> = {}) => {
      h.runs = h.runs.filter((entry) => entry.folder === 'run-agenda');
      h.runs.push(fakeRun('run-prep', status, -minutes(2), 'prepa-qa', { params: { jour: '2026-12-03' }, action: { provides: 'brouillon' }, ...extra }, marks));
      return prepOf(h)!.support;
    };
    assert.deepEqual(prep('OK', { outputs: ['C:\\x\\notes.md', 'C:\\x\\deck.PPTX', 'C:\\x\\autre.pptx'] }),
      { state: 'ready', runId: 'run-prep', at: at(-minutes(2)), output: { runId: 'run-prep', n: 1, name: 'deck.PPTX' }, pending: true });
    assert.deepEqual(prep('PARTIEL', { outputs: ['/x/notes.md'] }),
      { state: 'ready', runId: 'run-prep', at: at(-minutes(2)), output: { runId: 'run-prep', n: 0, name: 'notes.md' }, pending: true });
    assert.deepEqual(prep('OK', {}), { state: 'ready', runId: 'run-prep', at: at(-minutes(2)), output: null, pending: true });
    const relu = prep('OK', { outputs: ['d.pptx'] }, { brouillon: { outcome: 'relu', at: at(-minutes(1)) } });
    assert.equal(relu?.state === 'ready' && relu.pending, false);
    const forged = prep('OK', { outputs: ['d.pptx'] }, { brouillon: { outcome: 'autre', at: 'x' } });
    assert.equal(forged?.state === 'ready' && forged.pending, true, 'marque illisible : le brouillon reste à relire');
    assert.deepEqual(prep('A_REPONDRE'), { state: 'waiting', runId: 'run-prep', status: 'A_REPONDRE' });
    assert.deepEqual(prep('A_VALIDER'), { state: 'waiting', runId: 'run-prep', status: 'A_VALIDER' });
    assert.deepEqual(prep('PANNE'), { state: 'failed', runId: 'run-prep', status: 'PANNE', at: at(-minutes(2)) });
  });

  it('support ready d’un rituel qui n’est pas un brouillon : jamais pending (il n’est pas dans « À décider »)', () => {
    const h = new Harness();
    withMeeting(h);
    h.runs.push(fakeRun('run-prep', 'OK', -minutes(2), 'prepa-qa', { params: { jour: '2026-12-03' }, outputs: ['d.pptx'] }));
    assert.deepEqual(prepOf(h)!.support, { state: 'ready', runId: 'run-prep', at: at(-minutes(2)), output: { runId: 'run-prep', n: 0, name: 'd.pptx' }, pending: false });
  });

  it('fenêtre : une réunion avant la veille ou après J+7 n’est pas montrée, même dans les jours lus', () => {
    const h = new Harness();
    h.runs.push(fakeRun('run-agenda', 'OK', -minutes(5), 'agenda-jour'));
    h.files.set('run-agenda', agendaFile([
      meetingFile({ start: '2026-12-01T14:00:00.000Z', end: '2026-12-01T15:00:00.000Z', title: 'Avant-hier' }),
      meetingFile({ start: '2026-12-02T14:00:00.000Z', end: '2026-12-02T15:00:00.000Z', title: 'Hier' }),
      meetingFile({ start: '2026-12-10T14:00:00.000Z', end: '2026-12-10T15:00:00.000Z', title: 'J+7' }),
      meetingFile({ start: '2027-06-01T14:00:00.000Z', end: '2027-06-01T15:00:00.000Z', title: 'Loin' }),
    ], ['2026-12-01', '2026-12-02', '2026-12-10']));
    assert.deepEqual(asAgenda(h.agenda().view()).meetings.map((meeting) => meeting.title), ['Hier', 'J+7']);
  });

  it('supportOutput : .pptx d’abord, sinon la première sortie ; n = rang dans la liste ; nom sans dossier', () => {
    assert.equal(supportOutput(undefined), null);
    assert.equal(supportOutput([]), null);
    assert.deepEqual(supportOutput(['a.docx', 'b.pptx']), { n: 1, name: 'b.pptx' });
    assert.deepEqual(supportOutput([12, 'c:\\d\\e.txt']), { n: 1, name: 'e.txt' });
    assert.deepEqual(supportOutput([12, null]), null);
    assert.deepEqual(supportOutput(['page.HTML', 'notes.md']), { n: 1, name: 'notes.md' }, 'une sortie .html ne s’ouvre jamais : sautée');
    assert.equal(supportOutput(['page.html']), null);
  });
});

describe('AgendaService : échéance au jour et à l’heure (#250)', () => {
  const PATTERN = '\\d{4}-\\d{2}-\\d{2}(?:_\\d{4})?';
  const quandAction = (pattern?: string) => ({
    id: 'prepa-qa', label: 'Préparer', runner: 'claude', provider: 'AgentPO', echeance: 'quand',
    params: [{ name: 'quand', type: 'string', required: true, ...(pattern !== undefined && { pattern }) }],
  });
  const twoMeetings = (h: Harness) => {
    h.runs.push(fakeRun('run-agenda', 'OK', -minutes(5), 'agenda-jour'));
    h.files.set('run-agenda', agendaFile([
      meetingFile({ title: 'Matin', start: '2026-12-03T10:00:00.000Z', end: '2026-12-03T11:00:00.000Z', actionId: 'prepa-qa' }),
      meetingFile({ title: 'Après-midi', start: '2026-12-03T15:00:00.000Z', end: '2026-12-03T16:00:00.000Z', actionId: 'prepa-qa' }),
    ]));
  };
  const supports = (h: Harness) => asAgenda(h.agenda().view()).meetings.map((meeting) => {
    const support = meeting.prep!.support;
    return support === null ? null : support.runId;
  });

  it('deux réunions le même jour : chaque ligne a le support de son run', () => {
    const h = new Harness();
    h.actions = [agendaAction, quandAction(PATTERN)];
    twoMeetings(h);
    h.runs.push(fakeRun('run-matin', 'OK', -minutes(4), 'prepa-qa', { params: { quand: '2026-12-03_1000' }, outputs: ['m.pptx'] }));
    h.runs.push(fakeRun('run-aprem', 'OK', -minutes(3), 'prepa-qa', { params: { quand: '2026-12-03_1500' }, outputs: ['a.pptx'] }));
    assert.deepEqual(supports(h), ['run-matin', 'run-aprem']);
  });

  it('une réunion sans run à son heure n’emprunte pas le run de l’autre', () => {
    const h = new Harness();
    h.actions = [agendaAction, quandAction(PATTERN)];
    twoMeetings(h);
    h.runs.push(fakeRun('run-matin', 'OK', -minutes(4), 'prepa-qa', { params: { quand: '2026-12-03_1000' } }));
    assert.deepEqual(supports(h), ['run-matin', null]);
  });

  it('échéance au jour seul : règle d’avant, le dernier run du jour sert les deux réunions', () => {
    const h = new Harness();
    h.actions = [agendaAction, quandAction(PATTERN)];
    twoMeetings(h);
    h.runs.push(fakeRun('run-jour', 'OK', -minutes(4), 'prepa-qa', { params: { quand: '2026-12-03' } }));
    assert.deepEqual(supports(h), ['run-jour', 'run-jour']);
  });

  it('value : jour + heure locale du début si le motif l’accepte, sinon le jour (pas de motif, motif qui refuse)', () => {
    const h = new Harness();
    twoMeetings(h);
    const values = () => asAgenda(h.agenda().view()).meetings.map((meeting) => meeting.prep!.value);
    h.actions = [agendaAction, quandAction(PATTERN)];
    assert.deepEqual(values(), ['2026-12-03_1000', '2026-12-03_1500']);
    h.actions = [agendaAction, quandAction()];
    assert.deepEqual(values(), ['2026-12-03', '2026-12-03']);
    h.actions = [agendaAction, quandAction('\\d{4}-\\d{2}-\\d{2}')];
    assert.deepEqual(values(), ['2026-12-03', '2026-12-03']);
  });

  it('timeOf décide de l’heure : un fuseau décalé change la valeur et la correspondance', () => {
    const h = new Harness();
    h.actions = [agendaAction, quandAction(PATTERN)];
    twoMeetings(h);
    h.runs.push(fakeRun('run-matin', 'OK', -minutes(4), 'prepa-qa', { params: { quand: '2026-12-03_1100' } }));
    const plusOne = (ms: number) => utcTime(ms + 3_600_000);
    const view = asAgenda(h.agenda({ timeOf: plusOne }).view());
    assert.deepEqual(view.meetings.map((meeting) => meeting.prep!.value), ['2026-12-03_1100', '2026-12-03_1600']);
    assert.equal(view.meetings[0]!.prep!.support?.runId, 'run-matin');
    assert.equal(view.meetings[1]!.prep!.support, null);
  });
});

describe('AgendaService : le support suit la lignée du run (#250)', () => {
  const setup = () => {
    const h = new Harness();
    h.runs.push(fakeRun('run-agenda', 'OK', -minutes(5), 'agenda-jour'));
    h.files.set('run-agenda', agendaFile([meetingFile({ actionId: 'prepa-qa' })]));
    return h;
  };
  const support = (h: Harness) => asAgenda(h.agenda().view()).meetings[0]!.prep!.support;
  const readyOf = (h: Harness) => {
    const value = support(h);
    assert.equal(value?.state, 'ready');
    return value as Extract<NonNullable<typeof value>, { state: 'ready' }>;
  };

  it('suite sans pièce propre : la pièce du parent, avec le runId du parent et sa position', () => {
    const h = setup();
    h.runs.push(fakeRun('run-parent', 'OK', -minutes(30), 'prepa-qa', { params: { jour: '2026-12-03' }, outputs: ['C:\\x\\notes.md', 'C:\\x\\deck.pptx'] }));
    h.runs.push(fakeRun('run-suite', 'OK', -minutes(2), 'prepa-qa', { params: { jour: '2026-12-03' }, parentRunId: 'run-parent' }));
    const ready = readyOf(h);
    assert.equal(ready.runId, 'run-suite');
    assert.deepEqual(ready.output, { runId: 'run-parent', n: 1, name: 'deck.pptx' });
  });

  it('pièce propre : le runId est celui du dernier run, même si un ancêtre en a une', () => {
    const h = setup();
    h.runs.push(fakeRun('run-parent', 'OK', -minutes(30), 'prepa-qa', { params: { jour: '2026-12-03' }, outputs: ['vieux.pptx'] }));
    h.runs.push(fakeRun('run-suite', 'OK', -minutes(2), 'prepa-qa', { params: { jour: '2026-12-03' }, parentRunId: 'run-parent', outputs: ['neuf.pptx'] }));
    assert.deepEqual(readyOf(h).output, { runId: 'run-suite', n: 0, name: 'neuf.pptx' });
  });

  it('le plus proche ancêtre qui a une pièce ouvrable gagne ; un .html ne compte pas', () => {
    const h = setup();
    h.runs.push(fakeRun('run-racine', 'OK', -minutes(50), 'prepa-qa', { params: { jour: '2026-12-03' }, outputs: ['racine.pptx'] }));
    h.runs.push(fakeRun('run-milieu', 'OK', -minutes(30), 'prepa-qa', { params: { jour: '2026-12-03' }, parentRunId: 'run-racine', outputs: ['page.html'] }));
    h.runs.push(fakeRun('run-suite', 'OK', -minutes(2), 'prepa-qa', { params: { jour: '2026-12-03' }, parentRunId: 'run-milieu' }));
    assert.deepEqual(readyOf(h).output, { runId: 'run-racine', n: 0, name: 'racine.pptx' });
  });

  it('brouillon en attente : l’icône a quand même sa pièce', () => {
    const h = setup();
    h.runs.push(fakeRun('run-parent', 'OK', -minutes(30), 'prepa-qa', { params: { jour: '2026-12-03' }, outputs: ['d.pptx'] }));
    h.runs.push(fakeRun('run-suite', 'OK', -minutes(2), 'prepa-qa', { params: { jour: '2026-12-03' }, parentRunId: 'run-parent', action: { provides: 'brouillon' } }));
    const ready = readyOf(h);
    assert.equal(ready.pending, true);
    assert.deepEqual(ready.output, { runId: 'run-parent', n: 0, name: 'd.pptx' });
  });

  it('aucune pièce dans la lignée, ou boucle de parentRunId : output null, sans blocage', () => {
    const h = setup();
    h.runs.push(fakeRun('run-a', 'OK', -minutes(30), 'prepa-qa', { params: { jour: '2026-12-03' }, parentRunId: 'run-b' }));
    h.runs.push(fakeRun('run-b', 'OK', -minutes(2), 'prepa-qa', { params: { jour: '2026-12-03' }, parentRunId: 'run-a' }));
    assert.equal(readyOf(h).output, null);
  });

  it('un index sans get : seules les pièces propres comptent', () => {
    const h = setup();
    h.runs.push(fakeRun('run-parent', 'OK', -minutes(30), 'prepa-qa', { params: { jour: '2026-12-03' }, outputs: ['d.pptx'] }));
    h.runs.push(fakeRun('run-suite', 'OK', -minutes(2), 'prepa-qa', { params: { jour: '2026-12-03' }, parentRunId: 'run-parent' }));
    const service = h.agenda({ index: { list: () => h.runs, childrenOf: () => [] } });
    const view = asAgenda(service.view());
    const value = view.meetings[0]!.prep!.support;
    assert.equal(value?.state === 'ready' ? value.output : 'x', null);
  });
});

describe('routes /api/agenda et /api/attentes', () => {
  const HOST = { host: '127.0.0.1:1' };
  const POST = { ...HOST, 'content-type': 'application/json', 'x-izy-os': '1' };

  function makeApp(h: Harness, withServices = true) {
    const index = { list: () => h.runs, get: () => undefined, report: () => null, errors: () => [], epoch: 1, startedAt: 0 } as unknown as IndexReader;
    const marks = new MarksStore({ index: { ...index, setMarks: () => {} } as never });
    return createApp({
      index, marks, search: new SearchIndex(), distDir: tmpdir(), getPort: () => 1,
      registry: { actions: h.actions as never, journeys: [] }, registryFile: 'actions.yaml',
      ...(withServices && { agenda: h.agenda(), attentes: h.attentes() }),
    });
  }

  it('GET sans service : { available: false } ; POST sans service : 404', async () => {
    const app = makeApp(new Harness(), false);
    for (const route of ['agenda', 'attentes']) {
      assert.deepEqual(await (await app.request(`/api/${route}`, { headers: HOST })).json(), { available: false });
      assert.equal((await app.request(`/api/${route}/refresh`, { method: 'POST', headers: POST })).status, 404);
    }
  });

  it('GET rend la vue du service ; sans action du rôle : { available: false }', async () => {
    const h = new Harness();
    h.runs = [fakeRun('run-a', 'OK', -minutes(5), 'agenda-jour'), fakeRun('run-t', 'OK', -minutes(5), 'attentes-jour')];
    h.files.set('run-a', agendaFile([meetingFile()]));
    h.files.set('run-t', attentesFile([attenteFile()]));
    const app = makeApp(h);
    const agenda = (await (await app.request('/api/agenda', { headers: HOST })).json()) as any;
    assert.equal(agenda.available, true);
    assert.equal(agenda.meetings[0].title, 'Suivi QA');
    const attentes = (await (await app.request('/api/attentes', { headers: HOST })).json()) as any;
    assert.equal(attentes.available, true);
    assert.equal(attentes.items[0].title, 'Question');
    h.actions = [otherAction];
    assert.deepEqual(await (await app.request('/api/agenda', { headers: HOST })).json(), { available: false });
    assert.deepEqual(await (await app.request('/api/attentes', { headers: HOST })).json(), { available: false });
  });

  it('POST /refresh : 202 puis 200 ; 403 sans en-tête X-Izy-Os', async () => {
    const h = new Harness();
    const app = makeApp(h);
    for (const [route, actionId] of [['agenda', 'agenda-jour'], ['attentes', 'attentes-jour']] as const) {
      const first = await app.request(`/api/${route}/refresh`, { method: 'POST', headers: POST });
      assert.equal(first.status, 202);
      assert.deepEqual(await first.json(), { runId: 'run-lance' });
      h.runs = [fakeRun('run-lance', 'EN_COURS', null, actionId)];
      assert.equal((await app.request(`/api/${route}/refresh`, { method: 'POST', headers: POST })).status, 200);
      assert.equal((await app.request(`/api/${route}/refresh`, { method: 'POST', headers: HOST })).status, 403);
      h.runs = [];
    }
    assert.deepEqual(h.launches.map((entry) => (entry as { actionId: string }).actionId), ['agenda-jour', 'attentes-jour']);
  });
});

describe('readCacheFile réel', () => {
  let runsDir: string;
  const saved = process.env.IZY_OS_RUNS_DIR;
  before(() => {
    runsDir = mkdtempSync(path.join(tmpdir(), 'izy-os-feed-'));
    process.env.IZY_OS_RUNS_DIR = runsDir;
  });
  after(() => {
    if (saved === undefined) delete process.env.IZY_OS_RUNS_DIR;
    else process.env.IZY_OS_RUNS_DIR = saved;
    rmSync(runsDir, { recursive: true, force: true });
  });

  it('stat d’abord, fichier changé relu, absent, trop gros ou illisible → null', () => {
    mkdirSync(path.join(runsDir, 'run-s'), { recursive: true });
    const file = path.join(runsDir, 'run-s', 'attentes.json');
    writeFileSync(file, JSON.stringify(attentesFile([attenteFile()])), 'utf8');
    const first = readCacheFile('run-s', 'attentes.json', 1_000_000);
    assert.ok(first && first.raw !== undefined);
    assert.deepEqual(readCacheFile('run-s', 'attentes.json', 1_000_000, first.sig), { sig: first.sig });
    writeFileSync(file, JSON.stringify(attentesFile([attenteFile(), attenteFile({ url: 'https://x.example.com/2' })])), 'utf8');
    const changed = readCacheFile('run-s', 'attentes.json', 1_000_000, first.sig);
    assert.ok(changed && changed.sig !== first.sig && changed.raw !== undefined);
    assert.equal(readCacheFile('run-absent', 'attentes.json', 1_000_000), null);
    assert.equal(readCacheFile('run-s', 'attentes.json', 10), null, 'plus gros que le plafond');
    writeFileSync(file, '{ pas du json', 'utf8');
    assert.equal(readCacheFile('run-s', 'attentes.json', 1_000_000), null);
  });

  it('services sans injection : lecture du vrai agenda.json, fichier fautif sauté', () => {
    const h = new Harness();
    h.runs = [fakeRun('run-ok', 'OK', -minutes(30), 'agenda-jour'), fakeRun('run-url', 'OK', -minutes(20), 'agenda-jour'), fakeRun('run-gros', 'OK', -minutes(5), 'agenda-jour')];
    const write = (folder: string, text: string) => {
      mkdirSync(path.join(runsDir, folder), { recursive: true });
      writeFileSync(path.join(runsDir, folder, 'agenda.json'), text, 'utf8');
    };
    write('run-ok', JSON.stringify(agendaFile([meetingFile()])));
    write('run-url', '{ cassé');
    write('run-gros', ' '.repeat(2 * 1024 * 1024));
    const service = new AgendaService({
      registry: () => ({ registry: { actions: [agendaAction] } as never }), index: { list: () => h.runs as never },
      launch: async () => ({ ok: true, id: 'x' }), registryFile: 'actions.yaml', dayOf: utcDay, now: () => NOW,
    });
    const view = asAgenda(service.view());
    assert.equal(view.cacheRunId, 'run-ok');
    assert.equal(view.meetings.length, 1);
  });
});
