// #45, ADR-0050 : `GET /api/autonomy` rend `declenches: { today, cap }` ; le résumé d'un run porte
// `automatic: 'geste' | 'declencheur' | null`. Tout champ relu est revalidé.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { emptyAutonomy } from '../src/autonomy/file.ts';
import type { AutonomyRead } from '../src/autonomy/file.ts';
import type { RunMeta } from '../src/runs/store.ts';
import { buildAutonomyView } from '../src/server/autonomy.ts';
import type { AutonomyRunInput } from '../src/server/autonomy.ts';
import { runDetail, runSummary } from '../src/server/view.ts';
import { runMeta } from './fixtures/runs/setup.ts';

// Midi heure locale : les bords de journée se calculent en local.
const NOW = new Date(2026, 11, 2, 12, 0, 0).getTime();
const MIDNIGHT = new Date(2026, 11, 2, 0, 0, 0).getTime();
const absent: AutonomyRead = { state: 'absent', file: emptyAutonomy(), warnings: [] };
const run = (id: string, over: Partial<AutonomyRunInput> = {}): AutonomyRunInput => ({
  id, actionId: 'spec', createdAt: new Date(NOW - 3600_000).toISOString(), quality: null, auto: false, ...over,
});

describe('buildAutonomyView : declenches', () => {
  const view = (runs: AutonomyRunInput[], cap?: number) =>
    buildAutonomyView({ read: absent, actions: [{ id: 'spec', proposableTools: [] }], runs, now: NOW, ...(cap !== undefined && { cap }) });

  it('aucun départ : { today: 0, cap } ; le plafond est celui de l’appelant', () => {
    assert.deepEqual(view([], 7).declenches, { today: 0, cap: 7 });
  });

  it('plafond par défaut : 10 (ADR-0050)', () => assert.deepEqual(view([]).declenches, { today: 0, cap: 10 }));

  it('compte les runs de déclencheur du jour local, toutes actions', () => {
    const runs = [
      run('a', { declenche: true }),
      run('b', { declenche: true, actionId: 'autre' }),
      run('c'),
      run('d', { auto: true }),
    ];
    assert.equal(view(runs, 5).declenches.today, 2);
  });

  it('minuit local : 00:00:00.000 compte, une milliseconde avant ne compte pas', () => {
    assert.equal(view([run('a', { declenche: true, createdAt: new Date(MIDNIGHT).toISOString() })]).declenches.today, 1);
    assert.equal(view([run('a', { declenche: true, createdAt: new Date(MIDNIGHT - 1).toISOString() })]).declenches.today, 0);
  });

  it('un geste automatique (#44) ne compte pas dans les départs de déclencheur, et inversement', () => {
    const v = view([run('a', { auto: true }), run('b', { declenche: true })]);
    assert.equal(v.declenches.today, 1);
    assert.equal(v.gestesToday, 1);
  });
});

describe('runSummary : automatic', () => {
  const entryOf = (patch: Record<string, unknown>) => {
    const meta = runMeta('20261202-101010-essai-ab12', patch);
    return { folder: String(meta.id), meta: meta as unknown as RunMeta, marks: { readAt: null }, hasTranscript: false, transcriptSize: null, metaStat: { mtimeMs: 0, size: 0 }, marksStat: null, reportCache: null } as never;
  };
  const declencheur = { source: 'sonde-jira', cle: 'jira:IDT-1:recette', at: '2026-12-02T10:00:00.000Z', rang: 1 };
  const auto = { geste: 'repondre', niveau: 'automatique', fingerprint: 'a'.repeat(64), ids: ['q1'], at: '2026-12-02T10:00:00.000Z' };

  it('run sans trace : null', () => assert.equal(runSummary(entryOf({})).automatic, null));
  it('declencheur valide : « declencheur »', () => assert.equal(runSummary(entryOf({ declencheur })).automatic, 'declencheur'));
  it('suite d’un geste automatique valide : « geste »', () => assert.equal(runSummary(entryOf({ auto })).automatic, 'geste'));
  it('champs mal formés : null, jamais d’exception', () => {
    for (const bad of [null, 'x', [], {}, { ...declencheur, rang: 0 }, { ...declencheur, cle: 'a b' }]) {
      assert.equal(runSummary(entryOf({ declencheur: bad })).automatic, null, JSON.stringify(bad));
    }
    assert.equal(runSummary(entryOf({ auto: { geste: 'repondre' } })).automatic, null);
  });
  it('le détail porte la clé revalidée, jamais le résumé des listes ; geste et champ forgé : null', () => {
    assert.equal(runDetail(entryOf({ declencheur }), null).automaticKey, 'jira:IDT-1:recette');
    assert.ok(!JSON.stringify(runSummary(entryOf({ declencheur }))).includes('IDT-1'));
    assert.equal(runDetail(entryOf({ declencheur: { ...declencheur, cle: 'a b' } }), null).automaticKey, null);
    assert.equal(runDetail(entryOf({ declencheur: 'x' }), null).automaticKey, null);
    assert.equal(runDetail(entryOf({ auto, declencheur }), null).automaticKey, null, 'le geste l’emporte');
    assert.equal(runDetail(entryOf({}), null).automaticKey, null);
  });
  it('la source du déclencheur sert l’infobulle (« Lancé par … ») ; la clé n’est jamais exposée', () => {
    const summary = runSummary(entryOf({ declencheur }));
    assert.equal(summary.automaticSource, 'sonde-jira');
    assert.ok(!JSON.stringify(summary).includes('IDT-1'));
    assert.equal(runSummary(entryOf({ auto })).automaticSource, null);
    assert.equal(runSummary(entryOf({})).automaticSource, null);
  });
});
