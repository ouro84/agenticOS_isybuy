// Mise en forme et fonctions pures de l'écran Qualité (#42).

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  barScale, formatDuration, formatRate, formatUsd, okRateBars, sortRows, toggleMotif, toneOf, trendGap, trendLabel,
} from '../web/src/qualityModel.ts';
import type { ActionQuality, QualityReport, TrendWord } from '../web/src/qualityApi.ts';

const N = ' ';
type Bar = QualityReport['bars'][number];
const bar = (total: number, okRate: number | null, costUsd = 0, machineMs = 0, decisions = 0): Bar => ({
  date: '2026-11-27', runs: { total, ok: 0, partial: 0, failed: 0, stopped: 0 }, okRate, costUsd, machineMs, decisions, decisionMedianMs: null,
});
const trend = (delta: number | null) => ({ word: 'mieux' as TrendWord, recent: 1, usual: 1, delta, reason: null });

describe('formatUsd', () => {
  it('bornes', () => {
    assert.equal(formatUsd(0), `0,00${N}$`);
    assert.equal(formatUsd(0.005), `< 0,01${N}$`);
    assert.equal(formatUsd(0.01), `0,01${N}$`);
    assert.equal(formatUsd(3.987), `3,99${N}$`);
    assert.equal(formatUsd(1234.5), `1 234,50${N}$`);
    assert.equal(formatUsd(null), '—');
  });
});

describe('formatDuration', () => {
  it('bornes', () => {
    assert.equal(formatDuration(0), `0${N}min`);
    assert.equal(formatDuration(20_000), `< 1${N}min`);
    assert.equal(formatDuration(14 * 60_000), `14${N}min`);
    assert.equal(formatDuration(59 * 60_000), `59${N}min`);
    assert.equal(formatDuration(60 * 60_000), `1${N}h${N}00`);
    assert.equal(formatDuration(112 * 60_000), `1${N}h${N}52`);
    assert.equal(formatDuration(59.7 * 60_000), `1${N}h${N}00`);
    assert.equal(formatDuration(null), '—');
    assert.equal(formatDuration(-5), '—');
  });
});

describe('formatRate', () => {
  it('pourcentage français', () => {
    assert.equal(formatRate(0), `0${N}%`);
    assert.equal(formatRate(85), `85${N}%`);
    assert.equal(formatRate(85.5), `85,5${N}%`);
    assert.equal(formatRate(100), `100${N}%`);
    assert.equal(formatRate(null), '—');
  });
});

describe('trendGap', () => {
  it('points, signe moins U+2212, arrondi', () => {
    assert.equal(trendGap(trend(12), 'pts'), `+12${N}pts`);
    assert.equal(trendGap(trend(-12), 'pts'), `−12${N}pts`);
    assert.equal(trendGap(trend(16.700000000000003), 'pts'), `+16,7${N}pts`);
    assert.equal(trendGap(trend(0.01), 'pts'), `0${N}pts`);
  });
  it('dollars par jour', () => {
    assert.equal(trendGap(trend(0.42), 'usd'), `+0,42${N}$${N}/${N}jour`);
    assert.equal(trendGap(trend(-0.4), 'usd'), `−0,40${N}$${N}/${N}jour`);
    assert.equal(trendGap(trend(-0.0004), 'usd'), `0,00${N}$${N}/${N}jour`);
  });
  it('durées en millisecondes', () => {
    assert.equal(trendGap(trend(18 * 60_000), 'ms'), `+18${N}min`);
    assert.equal(trendGap(trend(-18 * 60_000), 'ms'), `−18${N}min`);
    assert.equal(trendGap(trend(112 * 60_000), 'ms'), `+1${N}h${N}52`);
    assert.equal(trendGap(trend(0), 'ms'), `0${N}min`);
  });
  it('sans écart : null', () => {
    assert.equal(trendGap(trend(null), 'pts'), null);
  });
});

describe('trendLabel et toneOf', () => {
  it('six mots', () => {
    assert.equal(trendLabel('mieux'), 'mieux');
    assert.equal(trendLabel('moins-bien'), 'moins bien');
    assert.equal(trendLabel('comme-d-habitude'), 'comme d’habitude');
    assert.equal(trendLabel('plus'), 'plus');
    assert.equal(trendLabel('moins'), 'moins');
    assert.equal(trendLabel('pas-assez-de-recul'), 'pas assez de recul');
  });
  it('ton : jamais bad', () => {
    const words: TrendWord[] = ['mieux', 'moins-bien', 'comme-d-habitude', 'plus', 'moins', 'pas-assez-de-recul'];
    assert.deepEqual(words.map(toneOf), ['good', 'warn', 'neutral', 'neutral', 'neutral', 'neutral']);
    for (const w of words) assert.notEqual(toneOf(w) as string, 'bad');
  });
});

describe('okRateBars', () => {
  it('null pour un jour sans run, même si le taux est 0', () => {
    assert.deepEqual(okRateBars([bar(0, null), bar(0, 0), bar(4, 75), bar(2, 0)]), [null, null, 75, 0]);
    assert.deepEqual(okRateBars([]), []);
  });
});

describe('barScale', () => {
  it('maximum et hauteurs relatives', () => {
    const bars = [bar(1, 100, 1), bar(1, 100, 4), bar(0, null, 2)];
    assert.deepEqual(barScale(bars, 'costUsd'), { max: 4, ratios: [0.25, 1, 0.5] });
  });
  it('tout à zéro : hauteurs nulles, pas de NaN', () => {
    assert.deepEqual(barScale([bar(0, null), bar(0, null)], 'machineMs'), { max: 0, ratios: [0, 0] });
  });
  it('runs lu dans runs.total', () => {
    assert.deepEqual(barScale([bar(2, 100), bar(4, 100)], 'runs'), { max: 4, ratios: [0.5, 1] });
    assert.deepEqual(barScale([bar(0, null, 0, 0, 3), bar(0, null, 0, 0, 6)], 'decisions').ratios, [0.5, 1]);
  });
});

const row = (actionId: string, p: Partial<ActionQuality> = {}): ActionQuality => ({
  actionId, providerId: null, label: null, runs: 1, decisions: 0, telQuel: 0, retouche: 0, rejete: 0, motifs: {}, streak: 0, candidate: false, recent: [],
  trend: { telQuel: trend(null), rejete: trend(null) }, lastRun: null, ...p,
});

describe('sortRows', () => {
  const rows = [
    row('b', { label: 'Zèbre', runs: 5, decisions: 4, telQuel: 4, rejete: 0, streak: 4, lastRun: { id: 'r2', status: 'OK', endedAt: '2026-11-26T10:00:00Z', pending: false } }),
    row('a', { label: 'Abeille', runs: 9, decisions: 10, telQuel: 5, rejete: 5, streak: 0, lastRun: { id: 'r1', status: 'OK', endedAt: '2026-11-27T10:00:00Z', pending: false } }),
    row('c', { label: null, runs: 2, decisions: 0 }),
  ];
  const ids = (key: Parameters<typeof sortRows>[1], dir: 'asc' | 'desc') => sortRows(rows, key, dir).map((r) => r.actionId);
  it('action : libellé ou identifiant, ordre français ; sans décision en bas (D211)', () => {
    assert.deepEqual(ids('action', 'asc'), ['a', 'b', 'c']);
    assert.deepEqual(ids('action', 'desc'), ['b', 'a', 'c']);
  });
  it('runs', () => {
    assert.deepEqual(ids('runs', 'desc'), ['a', 'b', 'c']);
    assert.deepEqual(ids('runs', 'asc'), ['b', 'a', 'c']);
  });
  it('decisions : une action sans décision reste en bas dans les deux sens (D211)', () => {
    assert.deepEqual(ids('decisions', 'desc'), ['a', 'b', 'c']);
    assert.deepEqual(ids('decisions', 'asc'), ['b', 'a', 'c']);
  });
  it('taux tel quel : sans décision toujours en dernier', () => {
    assert.deepEqual(ids('telQuel', 'desc'), ['b', 'a', 'c']);
    assert.deepEqual(ids('telQuel', 'asc'), ['a', 'b', 'c']);
  });
  it('taux rejeté : sans décision toujours en dernier', () => {
    assert.deepEqual(ids('rejete', 'desc'), ['a', 'b', 'c']);
    assert.deepEqual(ids('rejete', 'asc'), ['b', 'a', 'c']);
  });
  it('taux retouché : sans décision toujours en dernier', () => {
    const mixed = [
      row('b', { decisions: 4, retouche: 1 }),
      row('a', { decisions: 10, retouche: 5 }),
      row('c', { decisions: 0 }),
      row('d', { decisions: 5, retouche: 0 }),
    ];
    const order = (dir: 'asc' | 'desc') => sortRows(mixed, 'retouche', dir).map((r) => r.actionId);
    assert.deepEqual(order('desc'), ['a', 'b', 'd', 'c']);
    assert.deepEqual(order('asc'), ['d', 'b', 'a', 'c']);
  });
  it('série', () => {
    assert.deepEqual(ids('streak', 'desc'), ['b', 'a', 'c']);
  });
  it('dernier run : sans run toujours en dernier', () => {
    assert.deepEqual(ids('lastRun', 'desc'), ['a', 'b', 'c']);
    assert.deepEqual(ids('lastRun', 'asc'), ['b', 'a', 'c']);
  });
  it('ne modifie pas l’entrée', () => {
    const copy = [...rows];
    sortRows(rows, 'runs', 'asc');
    assert.deepEqual(rows, copy);
  });
});

describe('toggleMotif', () => {
  it('pose, remplace, retire', () => {
    assert.equal(toggleMotif(null, 'inexact'), 'inexact');
    assert.equal(toggleMotif('inexact', 'incomplet'), 'incomplet');
    assert.equal(toggleMotif('incomplet', 'incomplet'), null);
  });
});
