// Avertissements de santé des runs cloud (#7, ADR-0056, R199) : rapatriement en retard, routine absente ou désactivée.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { CloudFile } from '../src/cloud/retrieve.ts';
import type { Action } from '../src/registry/schema.ts';
import { cloudHealth, routineOf } from '../src/server/cloud.ts';
import type { IndexedRun } from '../src/server/index.ts';

const PAGE = 'https://claude.ai/artifact/A9qVgMRhrkviYpDPRf4AXq';
const NOW = Date.parse('2026-12-04T08:00:00Z');
const action = (id: string, extra: Record<string, unknown> = {}) => ({ id, label: id.toUpperCase(), runner: 'claude', ...extra }) as unknown as Action;
const ACTIONS = [action('collecte', { cloud: true }), action('rapatrier', { provides: 'depots' })];
const run = (folder: string, status: string, endedAt: string): IndexedRun =>
  ({ folder, meta: { actionId: 'rapatrier', status, createdAt: endedAt, endedAt } }) as unknown as IndexedRun;
const file = (routines: Array<Partial<CloudFile['routines'][number]>>): CloudFile => ({
  schemaVersion: 1, luLe: '2026-12-04T07:45:00.000Z',
  routines: routines.map((routine) => ({ action: 'collecte', nom: 'iZy OS · collecte', id: 't', horaire: null, active: true, prochain: null, dernier: null, ...routine })),
});

describe('santé cloud', () => {
  it('déport coupé ou aucune action cloud : rien', () => {
    assert.deepEqual(cloudHealth(ACTIONS, [], NOW, null, () => null), []);
    assert.deepEqual(cloudHealth([action('rapatrier', { provides: 'depots' })], [], NOW, PAGE, () => null), []);
  });

  it('aucun rapatriement réussi, ou le dernier a plus de 48 h : cloud-rapatriement', () => {
    assert.deepEqual(cloudHealth(ACTIONS, [], NOW, PAGE, () => null).map((entry) => entry.id), ['cloud-rapatriement']);
    const old = [run('r-old', 'OK', '2026-12-02T07:00:00Z'), run('r-ko', 'PANNE', '2026-12-04T07:45:00Z')];
    const entries = cloudHealth(ACTIONS, old, NOW, PAGE, () => file([{}]));
    assert.deepEqual(entries.map((entry) => [entry.id, entry.level, entry.runId]), [['cloud-rapatriement', 'warning', 'r-old']]);
  });

  it('rapatriement récent : routine absente ou désactivée', () => {
    const recent = [run('r1', 'OK', '2026-12-04T07:45:00Z')];
    assert.deepEqual(cloudHealth(ACTIONS, recent, NOW, PAGE, () => file([{}])), []);
    assert.deepEqual(cloudHealth(ACTIONS, recent, NOW, PAGE, () => file([])).map((entry) => entry.id), ['cloud-routine:collecte']);
    assert.match(cloudHealth(ACTIONS, recent, NOW, PAGE, () => file([{ active: false }]))[0].message, /désactivée/);
  });

  it('routineOf : un rapatriement réussi sans cloud.json (routines non lues) ne fait pas oublier la veille', () => {
    const recent = [run('r1', 'PARTIEL', '2026-12-04T07:45:00Z'), run('r0', 'OK', '2026-12-03T07:45:00Z')];
    const found = routineOf('collecte', 'rapatrier', recent, (id) => (id === 'r0' ? file([{ horaire: 'CRON_TZ=Europe/Paris 30 7 * * 1-5' }]) : null));
    assert.equal(found?.runId, 'r0');
    assert.equal(found?.routine?.horaire, 'CRON_TZ=Europe/Paris 30 7 * * 1-5');
    assert.deepEqual(cloudHealth(ACTIONS, recent, NOW, PAGE, (id) => (id === 'r0' ? file([{}]) : null)), [], 'routine lue la veille : pas d’alerte');
  });

  it('routineOf : la routine du dernier rapatriement réussi', () => {
    const recent = [run('r1', 'OK', '2026-12-04T07:45:00Z'), run('r0', 'OK', '2026-12-03T07:45:00Z')];
    const seen: string[] = [];
    const found = routineOf('collecte', 'rapatrier', recent, (id) => { seen.push(id); return file([{ horaire: 'CRON_TZ=Europe/Paris 30 7 * * 1-5' }]); });
    assert.deepEqual(seen, ['r1']);
    assert.equal(found?.routine?.horaire, 'CRON_TZ=Europe/Paris 30 7 * * 1-5');
    assert.equal(routineOf('autre', 'rapatrier', recent, () => file([{}]))?.routine, null);
  });
});
