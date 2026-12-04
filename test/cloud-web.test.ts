// Interface des runs cloud (#7, ADR-0056, maquette docs/design/cloud-7) : textes du modèle web, vues du serveur (résumé d'un
// run rapatrié, état du rapatriement, bloc « Routine cloud ») et lecteur du paquet.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import type { CloudFile } from '../src/cloud/retrieve.ts';
import type { Action } from '../src/registry/schema.ts';
import { actionCloudView, packInfoReader, retrievalView } from '../src/server/cloud.ts';
import type { IndexedRun } from '../src/server/index.ts';
import { runSummary } from '../src/server/view.ts';
import type { RetrievalView } from '../web/src/api.ts';
import { cloudChipTitle, describeHoraire, rapatriesText, retrievalState, staleDays, whenChecked } from '../web/src/cloudModel.ts';
import { healthSource } from '../web/src/health.ts';

const PAGE = 'https://claude.ai/artifact/A9qVgMRhrkviYpDPRf4AXq';
const SHA = 'a'.repeat(64);
const action = (id: string, extra: Record<string, unknown> = {}) => ({ id, label: id.toUpperCase(), runner: 'claude', ...extra }) as unknown as Action;
const ACTIONS = [action('collecte', { cloud: true }), action('rapatrier', { provides: 'depots' })];

function entry(folder: string, meta: Record<string, unknown>): IndexedRun {
  return {
    folder,
    meta: {
      actionId: 'collecte', action: { label: 'Collecte' }, provider: 'AgentPO', runner: 'claude', status: 'OK', cause: null,
      createdAt: '2026-12-04T06:45:00.000Z', startedAt: '2026-12-04T06:45:01.000Z', endedAt: '2026-12-04T06:45:02.000Z', durationMs: 1000,
      costUsd: null, sessionId: null, parentRunId: null, outputs: [], ...meta,
    },
    marks: { readAt: null }, hasTranscript: false,
  } as unknown as IndexedRun;
}

const depotRun = entry('c1', {
  cloud: { depot: 'collecte--20261204T063000Z', debut: '2026-12-04T06:30:00.000Z', depose: '2026-12-04T06:36:12.000Z', paquet: { construitLe: '2026-12-03T15:00:00.000Z', sha256: SHA }, rapatrieDe: 'r1' },
});
const passageRun = entry('c0', {
  status: 'PANNE', createdAt: '2026-12-04T06:45:00.000Z',
  cloud: { passage: 'cse_01AbCdEf', debut: '2026-12-03T06:30:00.000Z', depose: null, paquet: null, rapatrieDe: 'r1' },
});
const retrieval = (folder: string, status: string, createdAt: string, endedAt: string | null) =>
  entry(folder, { actionId: 'rapatrier', action: { label: 'Rapatrier' }, status, createdAt, startedAt: createdAt, endedAt });

describe('runs cloud : résumé', () => {
  it('un run rapatrié part à l’heure du cloud et dure du départ au dépôt', () => {
    const summary = runSummary(depotRun);
    assert.equal(summary.startedAt, '2026-12-04T06:30:00.000Z');
    assert.equal(summary.durationMs, 372_000);
    assert.deepEqual(summary.cloud, {
      kind: 'depot', debut: '2026-12-04T06:30:00.000Z', depose: '2026-12-04T06:36:12.000Z',
      paquet: { construitLe: '2026-12-03T15:00:00.000Z', empreinte: 'aaaaaaaaaaaa' }, rapatrieDe: 'r1', rapatrieLe: '2026-12-04T06:45:02.000Z',
    });
  });

  it('un passage sans dépôt n’a pas de durée ; un run local n’a pas de clé cloud', () => {
    assert.equal(runSummary(passageRun).durationMs, null);
    assert.equal(runSummary(passageRun).cloud?.kind, 'passage');
    const local = runSummary(entry('l1', {}));
    assert.equal('cloud' in local, false);
    assert.equal(local.startedAt, '2026-12-04T06:45:01.000Z');
  });
});

describe('runs cloud : état du rapatriement', () => {
  it('coupé sans page de dépôt, sans action cloud ou sans action de rapatriement', () => {
    assert.equal(retrievalView(ACTIONS, [], null), null);
    assert.equal(retrievalView([action('rapatrier', { provides: 'depots' })], [], PAGE), null);
    assert.equal(retrievalView([action('collecte', { cloud: true })], [], PAGE), null);
  });

  it('dernier run, dernière vérification réussie et runs rapatriés par elle', () => {
    const runs = [retrieval('r1', 'OK', '2026-12-04T06:45:00.000Z', '2026-12-04T06:45:30.000Z'), retrieval('r2', 'PANNE', '2026-12-04T07:45:00.000Z', '2026-12-04T07:45:10.000Z'), depotRun, passageRun];
    const view = retrievalView(ACTIONS, runs, PAGE)!;
    assert.deepEqual(view, {
      actionId: 'rapatrier', label: 'RAPATRIER', last: { id: 'r2', status: 'PANNE', createdAt: '2026-12-04T07:45:00.000Z', endedAt: '2026-12-04T07:45:10.000Z' },
      verifieLe: '2026-12-04T06:45:30.000Z', verifieRun: 'r1', rapatries: 2,
    });
    assert.deepEqual(retrievalState(view as RetrievalView), { kind: 'failed', runId: 'r2', at: '2026-12-04T07:45:10.000Z' });
  });

  it('états du bouton : en cours, vérifié, jamais', () => {
    const base: RetrievalView = { actionId: 'rapatrier', label: 'R', last: null, verifieLe: null, verifieRun: null, rapatries: 0 };
    assert.deepEqual(retrievalState(base), { kind: 'never' });
    const ok = { id: 'r1', status: 'OK' as const, createdAt: '2026-12-04T06:45:00.000Z', endedAt: '2026-12-04T06:45:30.000Z' };
    assert.deepEqual(retrievalState({ ...base, last: ok, verifieLe: ok.endedAt, verifieRun: 'r1', rapatries: 1 }), { kind: 'checked', at: ok.endedAt, runId: 'r1', rapatries: 1 });
    assert.deepEqual(retrievalState({ ...base, last: { ...ok, id: 'r3', status: 'EN_COURS' } }), { kind: 'running', runId: 'r3' });
    assert.equal(rapatriesText(0), 'rien de nouveau');
    assert.equal(rapatriesText(2), '2 runs rapatriés');
  });
});

describe('runs cloud : bloc « Routine cloud »', () => {
  const file: CloudFile = {
    schemaVersion: 1, luLe: '2026-12-04T06:45:20.000Z',
    routines: [{ action: 'collecte', nom: 'iZy OS · collecte', id: 'trig_1', horaire: 'CRON_TZ=Europe/Paris 30 7 * * 1-5', active: true, prochain: '2026-12-05T06:30:00.000Z', dernier: null }],
  };
  const runs = [retrieval('r1', 'OK', '2026-12-04T06:45:00.000Z', '2026-12-04T06:45:30.000Z'), depotRun, passageRun];
  const view = retrievalView(ACTIONS, runs, PAGE);

  it('routine lue, dernier run rapatrié (départ le plus récent), paquet ; jamais l’id de la routine', () => {
    const cloud = actionCloudView(ACTIONS[0]!, view, runs, () => file, () => ({ construitLe: '2026-12-03T15:00:00.000Z', commit: 'a41c9e2' }))!;
    assert.equal(cloud.luLe, '2026-12-04T06:45:20.000Z');
    assert.deepEqual(cloud.routine, { nom: 'iZy OS · collecte', horaire: 'CRON_TZ=Europe/Paris 30 7 * * 1-5', active: true, prochain: '2026-12-05T06:30:00.000Z' });
    assert.deepEqual(cloud.dernier, { id: 'c1', status: 'OK', debut: '2026-12-04T06:30:00.000Z' });
    assert.equal(cloud.paquet?.commit, 'a41c9e2');
  });

  it('routine absente, jamais lue, action non cloud ou déport coupé', () => {
    assert.equal(actionCloudView(ACTIONS[0]!, view, runs, () => ({ ...file, routines: [] }), () => null)?.routine, null);
    assert.equal(actionCloudView(ACTIONS[0]!, view, [], () => file, () => null)?.luLe, null);
    assert.equal(actionCloudView(ACTIONS[1]!, view, runs, () => file, () => null), null);
    assert.equal(actionCloudView(ACTIONS[0]!, null, runs, () => file, () => null), null);
  });

  it('lecteur du paquet : date et commit, relu quand le fichier change, null s’il manque ou est mal formé', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'pack-'));
    try {
      const file = path.join(dir, 'collecte.json');
      const read = packInfoReader(() => file);
      assert.equal(read('collecte'), null);
      writeFileSync(file, JSON.stringify({ construitLe: '2026-12-03T15:00:00.000Z', source: { ref: 'origin/master', commit: 'a41c9e2ffff0000' } }));
      assert.deepEqual(read('collecte'), { construitLe: '2026-12-03T15:00:00.000Z', commit: 'a41c9e2ffff0' });
      writeFileSync(file, JSON.stringify({ construitLe: '2026-12-04T15:00:00.000Z', source: { ref: null, commit: null, horsGit: true }, pad: 'x' }));
      assert.deepEqual(read('collecte'), { construitLe: '2026-12-04T15:00:00.000Z', commit: null });
      writeFileSync(file, '{');
      assert.equal(read('collecte'), null);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('runs cloud : textes', () => {
  it('horaire en clair, sinon l’expression telle que lue', () => {
    assert.deepEqual(describeHoraire('CRON_TZ=Europe/Paris 30 7 * * 1-5'), { lead: 'Jours ouvrés à', time: '7 h 30', zone: 'heure de Paris' });
    assert.deepEqual(describeHoraire('0 18 * * *'), { lead: 'Tous les jours à', time: '18 h 00', zone: 'heure UTC' });
    assert.deepEqual(describeHoraire('5 9 * * 1,4'), { lead: 'Lundi et jeudi à', time: '9 h 05', zone: 'heure UTC' });
    assert.deepEqual(describeHoraire('*/15 * * * *'), { raw: '*/15 * * * *' });
    assert.deepEqual(describeHoraire('0 7 1 * *'), { raw: '0 7 1 * *' });
  });

  it('infobulle de la marque, moment de la vérification, paquet ancien', () => {
    assert.equal(cloudChipTitle({ kind: 'passage', debut: null, depose: null, paquet: null, rapatrieDe: 'r1', rapatrieLe: '2026-12-04T06:45:00.000Z' }), 'Passage de la routine claude.ai sans dépôt');
    assert.match(cloudChipTitle(runSummary(depotRun).cloud!), /^Tourné sur claude\.ai à \d+ h 30, rapatrié à \d+ h 45$/);
    const at = new Date(2026, 11, 4, 7, 45).toISOString();
    assert.equal(whenChecked(at, new Date(2026, 11, 4, 7, 50).getTime()), 'il y a 5 min');
    assert.equal(whenChecked(at, new Date(2026, 11, 4, 11, 0).getTime()), 'à 7 h 45');
    const now = new Date(2026, 11, 4, 11, 45).getTime();
    assert.equal(staleDays(new Date(2026, 11, 3, 16, 0).toISOString(), now), null);
    assert.equal(staleDays(new Date(2026, 10, 30, 16, 0).toISOString(), now), 4);
    assert.equal(healthSource('cloud-routine:collecte'), 'Runs cloud');
    assert.equal(healthSource('cloud-rapatriement'), 'Runs cloud');
  });
});
