// Export des marques (#23) : lignes par run, liens de relance et de suite, filtre.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildMarkRows, parseMarkFilter } from '../src/runs/export.ts';
import type { RunMarks, RunMeta } from '../src/runs/store.ts';

const meta = (id: string, createdAt: string, extra: Partial<RunMeta> = {}): RunMeta => ({
  id, actionId: 'product-spec', provider: 'AgentPO', status: 'OK', createdAt, endedAt: null, costUsd: 0.5,
  action: { gainMinutes: 60 }, parentRunId: null, replayOf: null, ...extra,
}) as unknown as RunMeta;

describe('buildMarkRows', () => {
  const metas = [
    meta('b', '2026-11-18T10:00:00Z', { status: 'A_VALIDER' }),
    meta('a', '2026-11-17T10:00:00Z', { provider: 'specsReader', action: {} as RunMeta['action'] }),
    meta('c', '2026-11-18T11:00:00Z', { parentRunId: 'b', authorization: { granted: [] } as unknown as RunMeta['authorization'] }),
    meta('d', '2026-11-18T12:00:00Z', { replayOf: 'a' }),
    meta('e', '2026-11-18T13:00:00Z', { status: 'A_VALIDER' }),
  ];
  const marks: Record<string, RunMarks> = {
    b: { readAt: '2026-11-18T10:30:00Z' },
    e: { readAt: null, decision: { outcome: 'refused', at: '2026-11-18T13:10:00Z' } },
  };
  const rows = buildMarkRows(metas, (id) => marks[id] ?? null);

  it('triées par création ; lu, autorisé, refusé, rejoué, continué', () => {
    assert.deepEqual(rows.map((row) => row.id), ['a', 'b', 'c', 'd', 'e']);
    const [a, b, , d, e] = rows;
    assert.deepEqual(a.replayedBy, ['d']);
    assert.equal(a.gainMinutes, null);
    assert.equal(b.readAt, '2026-11-18T10:30:00Z');
    assert.equal(b.decision, 'authorized');
    assert.deepEqual(b.continuedBy, ['c']);
    assert.equal(b.gainMinutes, 60);
    assert.equal(d.replayOf, 'a');
    assert.equal(e.decision, 'refused');
  });

  it('modèle et coût par modèle (#81, ADR-0042) : repris du meta.json, null avant #81', () => {
    const withModel = buildMarkRows([
      meta('m', '2026-11-30T10:00:00Z', { model: 'claude-sonnet-5-5', costByModel: { 'claude-sonnet-5-5': 0.4, 'claude-haiku-5-5': 0.1 } }),
      meta('n', '2026-11-30T11:00:00Z'),
    ], () => null);
    assert.equal(withModel[0].model, 'claude-sonnet-5-5');
    assert.deepEqual(withModel[0].costByModel, { 'claude-sonnet-5-5': 0.4, 'claude-haiku-5-5': 0.1 });
    assert.equal(withModel[1].model, null);
    assert.equal(withModel[1].costByModel, null);
  });

  it('filtre : depuis un instant, un fournisseur ; les liens se calculent sur tous les runs', () => {
    const since = buildMarkRows(metas, () => null, { since: new Date('2026-11-18T10:30:00Z') });
    assert.deepEqual(since.map((row) => row.id), ['c', 'd', 'e']);
    const specs = buildMarkRows(metas, () => null, { provider: 'specsReader' });
    assert.deepEqual(specs.map((row) => [row.id, row.replayedBy]), [['a', ['d']]]);
  });
});

describe('buildMarkRows : marque qualite (ADR-0039, issue #123)', () => {
  const now = Date.parse('2026-11-30T10:00:00Z');
  const metas = [
    meta('q1', '2026-11-27T10:00:00Z'),
    meta('q2', '2026-11-27T11:00:00Z'),
    meta('q3', '2026-11-27T12:00:00Z'),
    meta('q4', '2026-11-27T13:00:00Z'),
  ];
  const marks: Record<string, RunMarks> = {
    q1: { readAt: null, qualite: { verdict: 'rejete', geste: 'refuser', motif: 'incomplet', texte: 'manque la DOR', at: '2026-11-27T10:05:00Z', extra: 1 } },
    q2: { readAt: null, qualite: { verdict: 'tel-quel', geste: 'autoriser', at: '2026-11-27T11:05:00Z' } },
    // Paire forgée (refuser ne laisse que rejete) : la marque relue est rejetée.
    q3: { readAt: null, qualite: { verdict: 'tel-quel', geste: 'refuser', at: '2026-11-27T12:05:00Z' } },
  };
  const rows = buildMarkRows(metas, (id) => marks[id] ?? null, {}, now);

  it('marque revalidée, champs inconnus retirés ; forgée ou absente : null', () => {
    assert.deepEqual(rows.map((row) => row.qualite), [
      { verdict: 'rejete', geste: 'refuser', motif: 'incomplet', texte: 'manque la DOR', at: '2026-11-27T10:05:00Z' },
      { verdict: 'tel-quel', geste: 'autoriser', at: '2026-11-27T11:05:00Z' },
      null,
      null,
    ]);
  });

  it('marque datée de plus de 5 min dans le futur : null', () => {
    const future = buildMarkRows([meta('f', '2026-11-30T09:00:00Z')], () => ({ readAt: null, qualite: { verdict: 'tel-quel', geste: 'recette', at: '2026-11-30T10:06:00Z' } }), {}, now);
    assert.equal(future[0].qualite, null);
  });
});

describe('parseMarkFilter', () => {
  it('jour valide en heure locale, fournisseur borné ; sinon une erreur', () => {
    const ok = parseMarkFilter('2026-11-01', 'AgentPO');
    assert.ok(!('error' in ok));
    assert.equal(ok.since?.getTime(), new Date(2026, 10, 1).getTime());
    assert.equal(ok.provider, 'AgentPO');
    assert.deepEqual(parseMarkFilter(undefined, ''), {});
    for (const bad of ['2026-02-30', '18/11/2026', '2026-11-1']) assert.ok('error' in parseMarkFilter(bad, undefined), bad);
    assert.ok('error' in parseMarkFilter(undefined, '../x'));
  });
});
