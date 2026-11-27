// Mesure de qualité (#42) : agrégats et rapport (D195, D198, D199, D211 à D214, D222). `now` = vendredi 27 novembre 2026 11:00 local.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { median } from '../src/quality/aggregate.ts';
import type { QualityRun } from '../src/quality/aggregate.ts';
import type { QualityMark, RefusalMotif } from '../src/quality/mark.ts';
import { buildQualityReport } from '../src/quality/report.ts';

const NOW = new Date(2026, 10, 27, 11, 0).getTime();
const HOUR = 3_600_000;
const at = (daysAgo: number, hour = 9, minute = 0): number => new Date(2026, 10, 27 - daysAgo, hour, minute).getTime();
const iso = (ms: number): string => new Date(ms).toISOString();

let seq = 0;
function run(over: Partial<QualityRun> & { end?: number | null; quality?: QualityMark | null } = {}): QualityRun {
  seq += 1;
  const { end, ...rest } = over;
  return {
    id: `r${seq}`,
    actionId: 'a',
    providerId: 'p',
    status: 'OK',
    endedAt: end === undefined ? iso(at(0, 8)) : end === null ? null : iso(end),
    durationMs: 60_000,
    costUsd: 0.5,
    quality: null,
    decidedEndAt: null,
    ...rest,
  };
}
function mark(verdict: QualityMark['verdict'], atMs: number, extra: Partial<QualityMark> = {}): QualityMark {
  return { verdict, geste: verdict === 'rejete' ? 'refuser' : 'autoriser', at: iso(atMs), ...extra };
}
const labelOf = (id: string): string | null => (id === 'a' ? 'Action A' : null);
const pendingOf = (): boolean => false;
const report = (runs: QualityRun[], days: 1 | 7 | 30 = 30, now = NOW) => buildQualityReport({ runs, now, days, labelOf, pendingOf });

describe('median', () => {
  it('impair, pair, vide', () => {
    assert.equal(median([3, 1, 2]), 2);
    assert.equal(median([4, 1, 3, 2]), 2.5);
    assert.equal(median([]), null);
  });
});

describe('buildQualityReport : comptes, coût, temps machine', () => {
  // Jeu de 40 runs : 10 aujourd'hui, le reste sur les jours précédents.
  const runs: QualityRun[] = [];
  const statuses = ['OK', 'A_VALIDER', 'A_REPONDRE', 'PARTIEL', 'ECHEC', 'TIMEOUT', 'ARRETE', 'OK', 'OK', 'PARTIEL'];
  for (let i = 0; i < 10; i++) runs.push(run({ status: statuses[i]!, end: at(0, 1 + i), durationMs: 1000 * (i + 1), costUsd: i % 2 === 0 ? 1 : null }));
  for (let i = 0; i < 30; i++) runs.push(run({ end: at(1 + (i % 29), 10), costUsd: 0.1, durationMs: 100 }));
  const r = report(runs);

  it('aujourd’hui : D222, OK compte A_VALIDER et A_REPONDRE, ARRETE à part', () => {
    assert.deepEqual(r.today.runs, { total: 10, ok: 5, partial: 2, failed: 2, stopped: 1 });
    assert.equal(r.today.date, '2026-11-27');
  });
  it('aujourd’hui : coût (null = 0) et temps machine', () => {
    assert.equal(r.today.costUsd, 5);
    assert.equal(r.today.machineMs, 55_000);
  });
  it('semaine civile du lundi 23 au dimanche 29', () => {
    assert.equal(r.week.from, '2026-11-23');
    assert.equal(r.week.to, '2026-11-29');
    // lundi 23 à jeudi 26 : 4 jours de 30 runs sur 29 jours -> un run par jour, +1 le jour 1 (i=0 et i=29)
    assert.equal(r.week.runs.total, 10 + 5);
  });
  it('7 barres, aujourd’hui en dernier', () => {
    assert.equal(r.bars.length, 7);
    assert.equal(r.bars[6]!.date, '2026-11-27');
    assert.equal(r.bars[0]!.date, '2026-11-21');
    assert.equal(r.bars[6]!.runs.total, 10);
  });
  it('run sans endedAt hors fenêtre', () => {
    const rr = report([run({ end: null, status: 'OK' }), run({ end: at(0, 8) })]);
    assert.equal(rr.today.runs.total, 1);
  });
  it('generatedAt = now', () => {
    assert.equal(r.generatedAt, new Date(NOW).toISOString());
  });
});

describe('buildQualityReport : décisions et temps de décision', () => {
  it('médiane impaire', () => {
    const runs = [1, 2, 3].map((h) => run({ end: at(0, 6), decidedEndAt: iso(at(0, 6)), quality: mark('tel-quel', at(0, 6) + h * HOUR) }));
    assert.equal(report(runs).today.decisionMedianMs, 2 * HOUR);
  });
  it('médiane paire : moyenne des deux du milieu', () => {
    const runs = [1, 2, 3, 4].map((h) => run({ end: at(0, 6), decidedEndAt: iso(at(0, 6)), quality: mark('tel-quel', at(0, 6) + h * HOUR) }));
    assert.equal(report(runs).today.decisionMedianMs, 2.5 * HOUR);
  });
  it('décision dont at précède decidedEndAt : écartée du temps, comptée', () => {
    const runs = [
      run({ end: at(0, 8), decidedEndAt: iso(at(0, 8)), quality: mark('tel-quel', at(0, 7)) }),
      run({ end: at(0, 6), decidedEndAt: iso(at(0, 6)), quality: mark('tel-quel', at(0, 7)) }),
    ];
    const rr = report(runs);
    assert.equal(rr.today.decisions, 2);
    assert.equal(rr.today.decisionMedianMs, HOUR);
  });
  it('une décision compte le jour de son at, pas de la fin du run', () => {
    const runs = [run({ end: at(3, 10), quality: mark('tel-quel', at(0, 9)) })];
    const rr = report(runs);
    assert.equal(rr.today.decisions, 1);
    assert.equal(rr.today.runs.total, 0);
  });
});

describe('buildQualityReport : actions', () => {
  const decided = (n: number, verdict: QualityMark['verdict'], daysAgo: number, extra: Partial<QualityMark> = {}, actionId = 'a'): QualityRun[] =>
    Array.from({ length: n }, (_, i) => run({ actionId, end: at(daysAgo, 8), quality: mark(verdict, at(daysAgo, 9, i), extra) }));

  it('streak 5 : candidate', () => {
    const rr = report(decided(5, 'tel-quel', 1));
    const a = rr.actions[0]!;
    assert.equal(a.streak, 5);
    assert.equal(a.candidate, true);
  });
  it('streak interrompu par un retouche', () => {
    const runs = [...decided(3, 'tel-quel', 5), ...decided(1, 'retouche', 4), ...decided(2, 'tel-quel', 1)];
    const a = report(runs).actions[0]!;
    assert.equal(a.streak, 2);
    assert.equal(a.candidate, false);
  });
  it('streak toutes périodes : indépendant de days', () => {
    const runs = [...decided(5, 'tel-quel', 20), ...decided(1, 'tel-quel', 0)];
    assert.equal(report(runs, 1).actions[0]!.streak, 6);
  });
  it('recent limité à 5, toutes périodes, plus récent d’abord', () => {
    const runs = Array.from({ length: 7 }, (_, i) =>
      run({ end: at(40 - i, 8), quality: mark('rejete', at(40 - i, 9), { motif: 'inexact', texte: `t${i}` }) }));
    runs.push(run({ end: at(0, 8) }));
    const a = report(runs, 1).actions[0]!;
    assert.equal(a.recent.length, 5);
    assert.equal(a.recent[0]!.texte, 't6');
    assert.equal(a.recent[4]!.texte, 't2');
    assert.equal(a.recent[0]!.motif, 'inexact');
  });
  it('refus sans motif compté en sans-motif ; motifs de la période seulement', () => {
    const runs = [
      ...decided(2, 'rejete', 1),
      ...decided(1, 'rejete', 1, { motif: 'inexact' }),
      ...decided(1, 'rejete', 1, { motif: 'deja-fait' }),
      ...decided(3, 'rejete', 20, { motif: 'incomplet' }),
    ];
    const a = report(runs, 7).actions[0]!;
    assert.deepEqual(a.motifs, { 'sans-motif': 2, inexact: 1, 'deja-fait': 1 } satisfies Partial<Record<RefusalMotif | 'sans-motif', number>>);
    assert.equal(a.rejete, 4);
    assert.equal(a.decisions, 4);
  });
  it('tendance d’une action identique pour days 1, 7 et 30', () => {
    const runs = [...decided(6, 'tel-quel', 2), ...decided(8, 'retouche', 15), ...decided(4, 'tel-quel', 10), run({ end: at(40) }), run({ end: at(0, 8) })];
    const t1 = report(runs, 1).actions[0]!.trend;
    const t7 = report(runs, 7).actions[0]!.trend;
    const t30 = report(runs, 30).actions[0]!.trend;
    assert.deepEqual(t1, t7);
    assert.deepEqual(t7, t30);
    assert.equal(t7.telQuel.word, 'mieux');
    assert.equal(t7.telQuel.recent, 100);
    assert.equal(t7.telQuel.usual, 33.3);
    assert.equal(t7.rejete.recent, 0);
  });
  it('moins de 5 décisions sur 7 jours : pas assez de recul', () => {
    const runs = [...decided(4, 'tel-quel', 1), run({ end: at(40) })];
    assert.equal(report(runs).actions[0]!.trend.telQuel.word, 'pas-assez-de-recul');
  });
  it('tri : décisions, puis runs, puis actionId ; sans décision en bas', () => {
    const runs = [
      run({ actionId: 'z', end: at(0, 7) }),
      run({ actionId: 'z', end: at(0, 8) }),
      run({ actionId: 'z', end: at(0, 9) }),
      ...decided(1, 'tel-quel', 1, {}, 'c'),
      ...decided(1, 'tel-quel', 1, {}, 'b'),
      ...decided(2, 'tel-quel', 1, {}, 'd'),
      run({ actionId: 'b', end: at(2) }),
    ];
    assert.deepEqual(report(runs).actions.map((a) => a.actionId), ['d', 'b', 'c', 'z']);
  });
  it('actions sans run fini dans la période : absentes', () => {
    const runs = [run({ actionId: 'old', end: at(20) }), run({ actionId: 'new', end: at(0, 8) })];
    assert.deepEqual(report(runs, 7).actions.map((a) => a.actionId), ['new']);
  });
  it('libellé, fournisseur, dernier run et attente', () => {
    const runs = [run({ end: at(2), id: 'old' }), run({ end: at(0, 8), id: 'new', status: 'A_VALIDER' })];
    const a = buildQualityReport({ runs, now: NOW, days: 30, labelOf, pendingOf: (id) => id === 'new' }).actions[0]!;
    assert.equal(a.label, 'Action A');
    assert.equal(a.providerId, 'p');
    assert.deepEqual(a.lastRun, { id: 'new', status: 'A_VALIDER', endedAt: iso(at(0, 8)), pending: true });
  });
  it('measuredDecisions : dans la période', () => {
    const runs = [...decided(3, 'tel-quel', 0), ...decided(2, 'tel-quel', 10)];
    assert.equal(report(runs, 7).measuredDecisions, 3);
    assert.equal(report(runs, 30).measuredDecisions, 5);
  });
});

describe('buildQualityReport : habitude et recul', () => {
  it('13 jours d’historique : pas assez de recul partout', () => {
    const runs = [run({ end: at(12, 9) }), run({ end: at(0, 8) })];
    const t = report(runs).trend;
    for (const k of ['okRate', 'costPerDay', 'machinePerDay', 'decisionMedian'] as const) assert.equal(t[k].word, 'pas-assez-de-recul', k);
  });
  it('14 jours d’historique et un run dans l’habitude : tendance calculée', () => {
    const runs = [run({ end: at(13, 9) }), run({ end: at(0, 8) })];
    const r = report(runs);
    assert.notEqual(r.trend.okRate.word, 'pas-assez-de-recul');
    assert.equal(r.usual.okRate, 100);
    assert.equal(r.usual.costPerDay, 0.5 / 28);
    assert.equal(r.trend.costPerDay.recent, 0.5 / 7);
  });
  it('temps de décision : aussi pas assez de recul sous 5 décisions sur 7 jours', () => {
    const runs = [run({ end: at(20, 9) }), run({ end: at(0, 8), decidedEndAt: iso(at(0, 7)), quality: mark('tel-quel', at(0, 8)) })];
    const t = report(runs).trend;
    assert.equal(t.decisionMedian.word, 'pas-assez-de-recul');
    assert.notEqual(t.okRate.word, 'pas-assez-de-recul');
  });
});

describe('buildQualityReport : correction 1 du lot 3', () => {
  it('taux en pourcentage 0-100, une décimale (habitude et barres)', () => {
    const runs = [run({ end: at(20, 9) }), run({ end: at(21, 9), status: 'ECHEC' }), run({ end: at(22, 9), status: 'ECHEC' }), run({ end: at(0, 8) }), run({ end: at(0, 9), status: 'ECHEC' })];
    const r = report(runs);
    assert.equal(r.usual.okRate, 33.3);
    assert.equal(r.bars[6]!.okRate, 50);
    assert.equal(r.bars[5]!.okRate, null);
    assert.equal(r.trend.okRate.recent, 50);
    assert.equal(r.trend.okRate.usual, 33.3);
  });
  it('aucun run sur 7 jours avec une habitude : raison dédiée', () => {
    const runs = [run({ end: at(20, 9) }), run({ end: at(15, 9) })];
    const t = report(runs).trend.okRate;
    assert.equal(t.word, 'pas-assez-de-recul');
    assert.equal(t.reason, 'aucun run sur 7 jours');
  });
  it('coût négatif compté pour 0', () => {
    const r = report([run({ end: at(0, 8), costUsd: -2 }), run({ end: at(0, 9), costUsd: 1 })]);
    assert.equal(r.today.costUsd, 1);
  });
  it('d’affilée déterministe : même at, départagé par id de run', () => {
    const same = at(1, 9);
    const runs = [
      run({ id: 'b', end: at(1, 8), quality: mark('tel-quel', same) }),
      run({ id: 'a', end: at(1, 8), quality: mark('retouche', same) }),
    ];
    const rev = [...runs].reverse();
    assert.equal(report(runs).actions[0]!.streak, 1);
    assert.equal(report(rev).actions[0]!.streak, 1);
  });
  it('D211 : action sans run dans la période mais décision récente : ligne en bas, compteurs vides', () => {
    const runs = [
      run({ actionId: 'z', end: at(10, 8), quality: mark('tel-quel', at(10, 9)) }),
      run({ actionId: 'y', end: at(20, 8) }),
      run({ actionId: 'a', end: at(0, 8) }),
    ];
    const rows = report(runs, 7).actions;
    assert.deepEqual(rows.map((a) => a.actionId), ['a', 'z']);
    assert.equal(rows[1]!.runs, 0);
    assert.equal(rows[1]!.decisions, 0);
    assert.equal(rows[1]!.streak, 1);
  });
  it('D211 : décision vieille de plus de 35 jours et série nulle : pas de ligne', () => {
    const runs = [run({ actionId: 'z', end: at(50, 8), quality: mark('rejete', at(50, 9)) }), run({ actionId: 'a', end: at(0, 8) })];
    assert.deepEqual(report(runs, 7).actions.map((a) => a.actionId), ['a']);
  });
});
