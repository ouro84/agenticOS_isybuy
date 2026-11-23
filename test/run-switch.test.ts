// Sélecteur de runs de l'écran Run (issue #28) : avec plusieurs runs en parallèle, on passe de l'un à l'autre.
// Lecture pure de web/src/runSwitch.ts : quels onglets, dans quel ordre. Aucun DOM.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { RunSummary } from '../web/src/api.ts';
import { switcherRuns } from '../web/src/runSwitch.ts';

function run(id: string, over: Partial<RunSummary> = {}): RunSummary {
  return {
    id,
    legacy: false,
    actionId: 'brief',
    label: id,
    provider: 'agentpo',
    runner: 'claude',
    status: 'EN_COURS',
    cause: null,
    createdAt: '2026-11-23T09:00:00.000Z',
    startedAt: '2026-11-23T09:00:00.000Z',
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
    ...over,
  };
}

const ids = (runs: RunSummary[]): string[] => runs.map((item) => item.id);

describe('switcherRuns', () => {
  it('ne montre rien quand le run affiché est seul en cours', () => {
    assert.deepEqual(switcherRuns([run('a')], 'a'), []);
    assert.deepEqual(switcherRuns([], 'a'), []);
  });

  it('montre tous les runs en cours, dans l’ordre de départ, quel que soit l’ordre reçu', () => {
    const first = run('premier', { startedAt: '2026-11-23T09:00:00.000Z' });
    const second = run('second', { startedAt: '2026-11-23T09:05:00.000Z' });
    const third = run('troisieme', { startedAt: '2026-11-23T09:10:00.000Z' });
    // Le serveur rend le plus récent d'abord : le sélecteur garde l'ordre de lancement.
    assert.deepEqual(ids(switcherRuns([third, second, first], 'troisieme')), ['premier', 'second', 'troisieme']);
  });

  it('place la file après les runs actifs, dans l’ordre de passage', () => {
    const active = run('actif');
    const q2 = run('file-2', { queued: true, queuePosition: 2, startedAt: null });
    const q1 = run('file-1', { queued: true, queuePosition: 1, startedAt: null });
    const unknown = run('file-x', { queued: true, queuePosition: null, startedAt: null });
    assert.deepEqual(ids(switcherRuns([unknown, q2, active, q1], 'actif')), ['actif', 'file-1', 'file-2', 'file-x']);
  });

  it('reste visible depuis un run terminé quand d’autres tournent encore', () => {
    assert.deepEqual(ids(switcherRuns([run('autre')], 'fini')), ['autre']);
  });

  it('ignore un run qui n’est plus EN_COURS dans une liste en retard', () => {
    assert.deepEqual(switcherRuns([run('a'), run('b', { status: 'OK' })], 'a'), []);
  });
});
