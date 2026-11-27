// Mesure de qualité (#42) : `parseDays`, barres sur 7 jours civils et passage à l'heure d'hiver.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { QualityRun } from '../src/quality/aggregate.ts';
import { buildQualityReport, parseDays } from '../src/quality/report.ts';

const labelOf = (): string | null => null;
const pendingOf = (): boolean => false;
const mk = (id: string, end: number): QualityRun => ({
  id, actionId: 'a', providerId: null, status: 'OK', endedAt: new Date(end).toISOString(), durationMs: 1000, costUsd: 1, quality: null, decidedEndAt: null,
});

describe('parseDays', () => {
  it('valeurs strictes', () => {
    assert.equal(parseDays('1'), 1);
    assert.equal(parseDays('7'), 7);
    assert.equal(parseDays('30'), 30);
  });
  it('absent : 30', () => {
    assert.equal(parseDays(undefined), 30);
  });
  it('le reste : null', () => {
    for (const raw of ['2', '7.0', '030', '', ' 7', '-1', 'abc']) assert.equal(parseDays(raw), null, raw);
  });
});

describe('buildQualityReport : calendrier', () => {
  it('bars : 7 entrées consécutives, aujourd’hui en dernier ; generatedAt = now', () => {
    const now = new Date(2026, 10, 27, 11, 0).getTime();
    const r = buildQualityReport({ runs: [], now, days: 30, labelOf, pendingOf });
    assert.deepEqual(r.bars.map((b) => b.date), ['2026-11-21', '2026-11-22', '2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27']);
    assert.equal(r.generatedAt, new Date(now).toISOString());
    assert.deepEqual(r.actions, []);
  });
  it('semaine à cheval sur le changement d’heure (dimanche 25 octobre 2026)', () => {
    const now = new Date(2026, 9, 25, 12, 0).getTime();
    const runs = [
      mk('lun', new Date(2026, 9, 19, 0, 30).getTime()),
      mk('sam', new Date(2026, 9, 24, 23, 30).getTime()),
      mk('dim-tot', new Date(2026, 9, 25, 0, 30).getTime()),
      mk('dim', new Date(2026, 9, 25, 11, 0).getTime()),
      mk('avant', new Date(2026, 9, 18, 23, 30).getTime()),
    ];
    const r = buildQualityReport({ runs, now, days: 7, labelOf, pendingOf });
    assert.equal(r.week.from, '2026-10-19');
    assert.equal(r.week.to, '2026-10-25');
    assert.equal(r.week.runs.total, 4);
    assert.equal(r.bars.length, 7);
    assert.equal(r.bars[6]!.date, '2026-10-25');
    assert.equal(r.bars[6]!.runs.total, 2);
    assert.equal(r.bars[0]!.date, '2026-10-19');
    assert.equal(r.bars[0]!.runs.total, 1);
  });
});
