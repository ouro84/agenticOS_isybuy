// Contrat de /api/quality côté client (#42) : le garde de forme du web accepte ce que produit buildQualityReport.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { QualityRun } from '../src/quality/aggregate.ts';
import { buildQualityReport } from '../src/quality/report.ts';
import { isQualityReport } from '../web/src/qualityApi.ts';

const now = new Date(2026, 10, 27, 11, 0).getTime();
const at = (daysAgo: number, hour = 9): string => new Date(2026, 10, 27 - daysAgo, hour, 0).toISOString();
const run = (id: string, actionId: string, daysAgo: number, quality: QualityRun['quality'] = null, status = 'OK'): QualityRun => ({
  id, actionId, providerId: 'agentpo', status, endedAt: at(daysAgo), durationMs: 60_000, costUsd: 0.4, quality, decidedEndAt: quality ? at(daysAgo, 10) : null,
});
const mark = (verdict: 'tel-quel' | 'retouche' | 'rejete', daysAgo: number): QualityRun['quality'] =>
  verdict === 'rejete'
    ? { verdict, geste: 'refuser', motif: 'inexact', texte: 'faux', at: at(daysAgo, 10) }
    : { verdict, geste: 'autoriser', at: at(daysAgo, 10) };

const runs: QualityRun[] = [
  ...Array.from({ length: 12 }, (_, i) => run(`a${i}`, 'digest', i % 10, mark(i % 3 === 0 ? 'rejete' : 'tel-quel', i % 10))),
  run('b1', 'spec', 1, null, 'PANNE'),
  run('c1', 'refinement', 40, mark('tel-quel', 40)),
];
const fresh = (): any =>
  JSON.parse(JSON.stringify(buildQualityReport({ runs, now, days: 30, labelOf: (id) => (id === 'digest' ? 'Digest' : null), pendingOf: () => false })));

describe('isQualityReport', () => {
  it('accepte un rapport complet du serveur', () => {
    const r = fresh();
    assert.ok(r.actions.length > 0 && r.actions[0].recent.length > 0 && r.actions[0].lastRun !== null);
    assert.equal(isQualityReport(r), true);
  });
  it('accepte un rapport vide', () => {
    const empty = JSON.parse(JSON.stringify(buildQualityReport({ runs: [], now, days: 7, labelOf: () => null, pendingOf: () => false })));
    assert.equal(isQualityReport(empty), true);
  });
  it('refuse ce qui n’est pas un objet', () => {
    for (const v of [null, undefined, 3, 'x', [], true]) assert.equal(isQualityReport(v), false);
  });
  it('refuse un champ manquant', () => {
    for (const key of ['generatedAt', 'days', 'today', 'week', 'bars', 'usual', 'trend', 'actions', 'measuredDecisions']) {
      const copy = fresh();
      delete copy[key];
      assert.equal(isQualityReport(copy), false, key);
    }
  });
  it('refuse un champ de mauvais type', () => {
    const bad = (mutate: (r: any) => void): boolean => {
      const copy = fresh();
      mutate(copy);
      return isQualityReport(copy);
    };
    assert.equal(bad((r) => { r.days = 14; }), false);
    assert.equal(bad((r) => { r.generatedAt = 5; }), false);
    assert.equal(bad((r) => { r.bars = {}; }), false);
    assert.equal(bad((r) => { r.bars[0].okRate = '90'; }), false);
    assert.equal(bad((r) => { r.today.runs.total = '3'; }), false);
    assert.equal(bad((r) => { r.trend.okRate.word = 'beaucoup'; }), false);
    assert.equal(bad((r) => { delete r.trend.costPerDay; }), false);
    assert.equal(bad((r) => { r.usual.costPerDay = 'x'; }), false);
    assert.equal(bad((r) => { r.actions[0].telQuel = null; }), false);
    assert.equal(bad((r) => { r.actions[0].motifs = []; }), false);
    assert.equal(bad((r) => { r.actions[0].recent[0].verdict = 'ok'; }), false);
    assert.equal(bad((r) => { r.actions[0].lastRun = { id: 1 }; }), false);
    assert.equal(bad((r) => { r.measuredDecisions = null; }), false);
  });
});
