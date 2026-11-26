// Écran Actions : dernier résultat par action, pré-vol, recharge, compte à rebours, fenêtre de la carte des passages.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ActionSummary, PlannedView, RunSummary } from '../web/src/api.ts';
import {
  activityByAction, countdown, isLaunchable, lastResultOf, MAP_DAYS, mapPosition, mapWindow, MAX_SLOTS, preflight, preflightReady, recharge,
} from '../web/src/actionsModel.ts';

const NOW = Date.parse('2026-11-20T13:00:00.000Z');

const run = (patch: Partial<RunSummary>): RunSummary => ({
  id: 'r', legacy: false, actionId: 'a', label: 'A', provider: 'P', runner: 'claude', status: 'OK', cause: null,
  createdAt: '2026-11-20T10:00:00.000Z', startedAt: null, endedAt: null, durationMs: null, costUsd: null, sessionId: null,
  parentRunId: null, readAt: null, hasTranscript: false, outputsCount: 0, queued: false, ...patch,
} as RunSummary);

const planned = (patch: Partial<PlannedView> = {}): PlannedView => ({
  task: '\\AgentPO\\a', state: 'Ready', nextRunAt: '2026-11-24T11:45:00.000Z', lastTaskRunAt: '2026-11-17T11:45:00.000Z',
  lastRun: null, missed: null, ...patch,
});

const action = (patch: Partial<ActionSummary> = {}): ActionSummary => ({
  id: 'a', label: 'A', provider: 'P', runner: 'claude', url: null, schedule: null, stateOf: null, params: [], stateRun: null, ...patch,
});

describe('activité par action', () => {
  it('garde le run fini le plus récent hors suites, et le run en cours démarré plutôt que celui en file', () => {
    const map = activityByAction([
      run({ id: 'q', status: 'EN_COURS', queued: true }),
      run({ id: 'live', status: 'EN_COURS' }),
      run({ id: 'child', status: 'PANNE', parentRunId: 'p' }),
      run({ id: 'last', status: 'PARTIEL', endedAt: '2026-11-20T09:00:00.000Z' }),
      run({ id: 'old', status: 'OK' }),
    ]);
    assert.equal(map.get('a')?.running?.id, 'live');
    assert.deepEqual(map.get('a')?.last, { id: 'last', status: 'PARTIEL', at: '2026-11-20T09:00:00.000Z' });
  });

  it('prend le plus récent du Planificateur et de la liste', () => {
    const activity = { last: { id: 'x', status: 'OK' as const, at: '2026-11-19T10:00:00.000Z' }, running: null };
    const a = action({ planned: planned({ lastRun: { id: 'legacy:1', status: 'PANNE', at: '2026-11-18T10:00:00.000Z', legacy: true } }) });
    assert.equal(lastResultOf(a, activity)?.id, 'x');
    assert.equal(lastResultOf(a, { last: null, running: null })?.id, 'legacy:1');
  });
});

describe('pré-vol', () => {
  const params = [{ name: 'cle', type: 'string', required: true, pattern: '[A-Z]+-[0-9]+' }];
  const base = { params, values: { cle: '' }, running: null, activeCount: 0, planned: null, last: null, now: NOW };

  it('rouge tant que le paramètre obligatoire est vide, puis sur un format faux, vert ensuite', () => {
    const empty = preflight(base);
    assert.equal(empty.find((c) => c.key === 'required')?.state, 'ko');
    assert.equal(preflightReady(empty), false);
    const wrong = preflight({ ...base, values: { cle: 'idt 12' } });
    assert.equal(wrong.find((c) => c.key === 'required')?.state, 'ok');
    assert.equal(wrong.find((c) => c.key === 'format')?.state, 'ko');
    const good = preflight({ ...base, values: { cle: 'IDT-15968' } });
    assert.equal(preflightReady(good), true);
    assert.match(good.find((c) => c.key === 'required')?.text ?? '', /1 sur 1 rempli/);
  });

  it('signale un doublon : run de l’action en cours, passage planifié à moins de 2 h, run récent sans paramètre', () => {
    const running = preflight({ ...base, values: { cle: 'IDT-1' }, running: run({ id: 'live', status: 'EN_COURS' }) });
    assert.deepEqual(running.find((c) => c.key === 'duplicate')?.state, 'ko');
    assert.equal(running.find((c) => c.key === 'duplicate')?.runId, 'live');
    const soon = preflight({ ...base, params: [], values: {}, planned: planned({ nextRunAt: '2026-11-20T14:00:00.000Z' }) });
    assert.equal(soon.find((c) => c.key === 'duplicate')?.state, 'warn');
    const recent = preflight({ ...base, params: [], values: {}, last: { id: 'r', status: 'OK', at: '2026-11-20T12:30:00.000Z' } });
    assert.equal(recent.find((c) => c.key === 'duplicate')?.state, 'warn');
    // Avec paramètres, un run récent n'est pas un doublon (autre ticket, autre besoin).
    const withParams = preflight({ ...base, values: { cle: 'IDT-1' }, last: { id: 'r', status: 'OK', at: '2026-11-20T12:30:00.000Z' } });
    assert.equal(withParams.find((c) => c.key === 'duplicate')?.state, 'ok');
  });

  it('créneau : en file au-delà de la limite', () => {
    const full = preflight({ ...base, params: [], values: {}, activeCount: MAX_SLOTS });
    assert.equal(full.find((c) => c.key === 'slot')?.state, 'warn');
  });
});

describe('action planifiée', () => {
  it('recharge entre deux passages, nulle sans dates', () => {
    const share = recharge(planned(), NOW);
    assert.ok(share !== null && share > 0.4 && share < 0.5);
    assert.equal(recharge(planned({ lastTaskRunAt: null }), NOW), null);
  });

  it('compte à rebours court', () => {
    assert.equal(countdown('2026-11-20T13:12:00.000Z', NOW), '12 min');
    assert.equal(countdown('2026-11-20T18:05:00.000Z', NOW), '5 h 05');
    assert.equal(countdown('2026-11-24T11:45:00.000Z', NOW), '3 j 22 h');
    assert.equal(countdown('2026-11-20T12:00:00.000Z', NOW), 'maintenant');
  });

  it('fenêtre de 15 jours, aujourd’hui en cinquième colonne', () => {
    const frame = mapWindow(NOW);
    assert.equal(frame.days.length, MAP_DAYS);
    assert.equal(frame.days[frame.today]?.getDate(), new Date(NOW).getDate());
    const x = mapPosition(frame, NOW);
    assert.ok(x !== null && x > 26 && x < 34);
    assert.equal(mapPosition(frame, frame.end + 1), null);
  });
});

describe('isLaunchable (#30)', () => {
  it('une action qui reçoit des questions et un déclencheur cloud ne se lancent pas d’un formulaire', () => {
    assert.equal(isLaunchable({ runner: 'claude' }), true);
    assert.equal(isLaunchable({ runner: 'script', questionsOnly: false }), true);
    assert.equal(isLaunchable({ runner: 'claude', questionsOnly: true }), false);
    assert.equal(isLaunchable({ runner: 'cloud-trigger' }), false);
  });
});
