// Fenêtre de mise à jour (#50, D506) : aucun run local en cours, aucune tâche qui tourne (sauf `serveur`), aucun départ
// planifié dans la marge.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { UPDATE_MARGIN_MS, judgeWindow } from '../src/station/update-window.ts';
import type { WindowRun } from '../src/station/update-window.ts';
import type { ScheduledTask } from '../src/server/schedule.ts';

const NOW = Date.parse('2026-12-10T10:00:00.000Z');
const iso = (minutes: number) => new Date(NOW + minutes * 60_000).toISOString();
const task = (name: string, state: string, nextInMinutes: number | null, folder = '\\izy-os\\'): ScheduledTask => ({
  folder, name, state, nextRunAt: nextInMinutes === null ? null : iso(nextInMinutes), lastRunAt: null, lastResult: 0, triggers: [], actions: [],
});
const run = (over: Partial<WindowRun> = {}): WindowRun => ({
  id: '20261210-095500-veille-1', status: 'EN_COURS', createdAt: iso(-5), startedAt: iso(-5), pid: 42, host: 'POSTE',
  action: { timeoutMs: 3_600_000 }, ...over,
});
const base = { now: NOW, host: 'POSTE', isAlive: () => true, scheduleFolder: '\\izy-os\\', margeMs: UPDATE_MARGIN_MS };

describe('judgeWindow', () => {
  it('libre sans run ni tâche proche ; la tâche serveur qui tourne ne compte pas', () => {
    const result = judgeWindow({ ...base, runs: [run({ status: 'OK' })], tasks: [task('serveur', 'Running', null), task('veille', 'Ready', 31)] });
    assert.equal(result.libre, true);
    assert.deepEqual(result.raisons, []);
    assert.deepEqual(result.prochaine, { tache: '\\izy-os\\veille', depart: iso(31) });
  });

  it('occupée par un run actif, en file ou en train de démarrer', () => {
    const queued = run({ id: 'b', startedAt: null });
    const starting = run({ id: 'c', startedAt: null, pid: null, createdAt: iso(-0.5) });
    const result = judgeWindow({ ...base, runs: [run({ id: 'a' }), queued, starting], tasks: [] });
    assert.equal(result.libre, false);
    assert.deepEqual(result.runs, ['a', 'b', 'c']);
  });

  it('ignore un run EN_COURS orphelin, d’une autre machine ou au-delà de son délai', () => {
    const result = judgeWindow({
      ...base, isAlive: (pid) => pid !== 7,
      runs: [run({ id: 'mort', pid: 7 }), run({ id: 'ailleurs', host: 'AUTRE' }), run({ id: 'vieux', startedAt: iso(-200) }), run({ id: 'jamais', pid: null, startedAt: null, createdAt: iso(-5) })],
      tasks: [],
    });
    assert.equal(result.libre, true);
  });

  it('occupée par une tâche qui tourne ou part dans la marge', () => {
    const result = judgeWindow({ ...base, runs: [], tasks: [task('veille', 'Running', null), task('sonde-agenda', 'Ready', 29), task('prune', 'Disabled', 5)] });
    assert.equal(result.libre, false);
    assert.deepEqual(result.taches, ['\\izy-os\\veille']);
    assert.deepEqual(result.prochaine, { tache: '\\izy-os\\sonde-agenda', depart: iso(29) });
    assert.equal(result.raisons.length, 2);
    assert.match(result.raisons[1]!, /sonde-agenda part dans 29 min/);
  });

  it('compte les tâches de tous les dossiers lus, la tâche serveur d’un autre dossier aussi', () => {
    const result = judgeWindow({ ...base, runs: [], tasks: [task('serveur', 'Running', null, '\\Autre\\')] });
    assert.equal(result.libre, false);
  });
});
