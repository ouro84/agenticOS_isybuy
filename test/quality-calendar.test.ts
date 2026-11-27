// Mesure de qualité (#42) : calendrier local, bornes [from, to[ en jours civils, sûr aux changements d'heure.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { dayKey, dayStart, weekOf, windowsAt } from '../src/quality/calendar.ts';

const at = (y: number, m: number, d: number, h = 0, min = 0): number => new Date(y, m, d, h, min).getTime();

describe('calendrier local', () => {
  it('23:59 et 00:01 tombent sur deux jours', () => {
    const a = at(2026, 9, 21, 23, 59);
    const b = at(2026, 9, 22, 0, 1);
    assert.equal(dayKey(a), '2026-10-21');
    assert.equal(dayKey(b), '2026-10-22');
    assert.equal(dayStart(b), at(2026, 9, 22));
  });

  it('dayStart décale en jours civils malgré le changement d’heure', () => {
    // 25 octobre 2026 : passage à l'heure d'hiver (jour de 25 h en Europe/Paris).
    const now = at(2026, 9, 26, 10);
    assert.equal(dayStart(now, -1), at(2026, 9, 25));
    assert.equal(dayStart(now, -2), at(2026, 9, 24));
    assert.equal(dayStart(now, 1), at(2026, 9, 27));
    // 29 mars 2026 : heure d'été (jour de 23 h).
    const n2 = at(2026, 2, 30, 0, 30);
    assert.equal(dayStart(n2, -1), at(2026, 2, 29));
    assert.equal(dayKey(dayStart(n2, -1)), '2026-03-29');
  });

  it('semaine du jeudi 22 octobre 2026 : lundi 19 → lundi 26, 7 jours civils malgré le passage à l’heure d’hiver du 25', () => {
    const w = weekOf(at(2026, 9, 22, 15));
    assert.equal(w.from, at(2026, 9, 19));
    assert.equal(w.to, at(2026, 9, 26));
    const keys: string[] = [];
    for (let i = 0; i < 7; i++) keys.push(dayKey(dayStart(w.from, i)));
    assert.deepEqual(keys, ['2026-10-19', '2026-10-20', '2026-10-21', '2026-10-22', '2026-10-23', '2026-10-24', '2026-10-25']);
    assert.equal(dayStart(w.from, 7), w.to);
  });

  it('dimanche appartient à la semaine qui finit ce jour-là', () => {
    const w = weekOf(at(2026, 9, 25, 12));
    assert.equal(w.from, at(2026, 9, 19));
    assert.equal(w.to, at(2026, 9, 26));
  });

  it('lundi 00:00 ouvre une semaine', () => {
    const w = weekOf(at(2026, 9, 26, 0, 0));
    assert.equal(w.from, at(2026, 9, 26));
    assert.equal(w.to, at(2026, 10, 2));
    const prev = weekOf(at(2026, 9, 25, 23, 59));
    assert.equal(prev.to, w.from);
  });

  it('usual couvre 28 jours civils, last7 7, sans recouvrement', () => {
    const now = at(2026, 10, 2, 14); // traverse le 25 octobre
    const w = windowsAt(now, 7);
    assert.equal(w.last7.from, at(2026, 9, 27));
    assert.equal(w.last7.to, now);
    assert.equal(w.usual.from, dayStart(now, -34));
    assert.equal(w.usual.to, w.last7.from);
    let days = 0;
    for (let t = w.usual.from; t < w.usual.to; t = dayStart(t, 1)) days++;
    assert.equal(days, 28);
    days = 0;
    for (let t = w.last7.from; t < dayStart(now, 1); t = dayStart(t, 1)) days++;
    assert.equal(days, 7);
  });

  it('period 1 = aujourd’hui seul ; 7 et 30 remontent de n-1 jours', () => {
    const now = at(2026, 9, 26, 9);
    assert.deepEqual(windowsAt(now, 1).period, { from: at(2026, 9, 26), to: now });
    assert.equal(windowsAt(now, 7).period.from, at(2026, 9, 20));
    assert.equal(windowsAt(now, 30).period.from, dayStart(now, -29));
  });

  it('today, week et days7 : 7 jours civils, aujourd’hui en dernier', () => {
    const now = at(2026, 9, 26, 9);
    const w = windowsAt(now, 7);
    assert.deepEqual(w.today, { from: at(2026, 9, 26), to: dayStart(now, 1) });
    assert.deepEqual(w.week, weekOf(now));
    assert.equal(w.days7.length, 7);
    assert.equal(w.days7[0]!.from, at(2026, 9, 20));
    assert.equal(w.days7[6]!.from, at(2026, 9, 26));
    for (let i = 0; i < 7; i++) assert.equal(w.days7[i]!.to, dayStart(w.days7[i]!.from, 1));
  });
});
