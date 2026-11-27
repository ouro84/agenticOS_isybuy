// Mesure de qualité (#42) : mot de tendance (7 derniers jours contre l'habitude, D212 à D215).

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MIN_DECISIONS, MIN_HISTORY_DAYS, TREND_THRESHOLD, trendOf } from '../src/quality/trend.ts';

describe('trendOf', () => {
  it('constantes de D212 à D215', () => {
    assert.equal(TREND_THRESHOLD, 0.1);
    assert.equal(MIN_DECISIONS, 5);
    assert.equal(MIN_HISTORY_DAYS, 14);
  });

  it('9 % d’écart : comme d’habitude', () => {
    assert.equal(trendOf(10.9, 10, 'higher-better', null).word, 'comme-d-habitude');
    assert.equal(trendOf(9.1, 10, 'lower-better', null).word, 'comme-d-habitude');
  });

  it('20 % d’écart : mieux ou moins bien selon le sens', () => {
    assert.equal(trendOf(88, 80, 'higher-better', null).word, 'mieux');
    assert.equal(trendOf(72, 80, 'higher-better', null).word, 'moins-bien');
    assert.equal(trendOf(8, 10, 'lower-better', null).word, 'mieux');
    assert.equal(trendOf(12, 10, 'lower-better', null).word, 'moins-bien');
  });

  it('borne exacte à 10 % en flottants : bascule', () => {
    assert.equal(trendOf(0.88, 0.8, 'higher-better', null).word, 'mieux');
    assert.equal(trendOf(0.72, 0.8, 'higher-better', null).word, 'moins-bien');
    assert.equal(trendOf(0.88, 0.8, 'lower-better', null).word, 'moins-bien');
    assert.equal(trendOf(0.72, 0.8, 'lower-better', null).word, 'mieux');
    assert.equal(trendOf(11, 10, 'lower-better', null).word, 'moins-bien');
    assert.equal(trendOf(9, 10, 'lower-better', null).word, 'mieux');
  });

  it('usual négatif : écart relatif sur la valeur absolue', () => {
    assert.equal(trendOf(-8, -10, 'neutral', null).word, 'plus');
    assert.equal(trendOf(-10.5, -10, 'neutral', null).word, 'comme-d-habitude');
  });

  it('coût en hausse : moins-bien', () => {
    assert.equal(trendOf(30, 20, 'lower-better', null).word, 'moins-bien');
  });

  it('temps machine en hausse : plus ; en baisse : moins', () => {
    assert.equal(trendOf(30, 20, 'neutral', null).word, 'plus');
    assert.equal(trendOf(10, 20, 'neutral', null).word, 'moins');
    assert.equal(trendOf(20, 20, 'neutral', null).word, 'comme-d-habitude');
  });

  it('usual 0, recent > 0 : écart relatif 1', () => {
    const t = trendOf(3, 0, 'higher-better', null);
    assert.equal(t.word, 'mieux');
    assert.equal(t.delta, 3);
    assert.equal(trendOf(3, 0, 'lower-better', null).word, 'moins-bien');
    assert.equal(trendOf(0, 0, 'higher-better', null).word, 'comme-d-habitude');
  });

  it('lacking « 3 décisions sur 7 jours » : pas-assez-de-recul avec la raison', () => {
    const t = trendOf(0.9, 0.5, 'higher-better', '3 décisions sur 7 jours');
    assert.deepEqual(t, { word: 'pas-assez-de-recul', recent: 0.9, usual: 0.5, delta: null, reason: '3 décisions sur 7 jours' });
  });

  it('valeur absente : pas-assez-de-recul, raison par défaut', () => {
    assert.equal(trendOf(null, 0.5, 'neutral', null).reason, 'aucune donnée d’habitude');
    assert.equal(trendOf(0.5, null, 'neutral', null).word, 'pas-assez-de-recul');
  });

  it('rend recent, usual et delta', () => {
    const t = trendOf(12, 10, 'lower-better', null);
    assert.equal(t.recent, 12);
    assert.equal(t.usual, 10);
    assert.equal(t.delta, 2);
    assert.equal(t.reason, null);
  });
});
