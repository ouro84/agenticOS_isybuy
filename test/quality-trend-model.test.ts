// Sens de la flèche et ton d'une tendance (#42, D214, D215).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { directionOf, trendTone } from '../web/src/qualityTrendModel.ts';
import type { Trend, TrendWord } from '../web/src/qualityApi.ts';

const t = (word: TrendWord, delta: number | null = null): Trend => ({ word, recent: 1, usual: 1, delta, reason: null });

describe('directionOf', () => {
  it('pas de flèche sans recul, même avec un écart', () => {
    assert.equal(directionOf(t('pas-assez-de-recul', 5)), null);
  });
  it('comme d’habitude : à plat', () => {
    assert.equal(directionOf(t('comme-d-habitude', 0.4)), 'flat');
  });
  it('la flèche suit le signe de l’écart, pas le verdict', () => {
    assert.equal(directionOf(t('mieux', -18)), 'down');
    assert.equal(directionOf(t('mieux', 12)), 'up');
    assert.equal(directionOf(t('moins-bien', 6)), 'up');
  });
  it('sans écart : plus monte, moins descend', () => {
    assert.equal(directionOf(t('plus')), 'up');
    assert.equal(directionOf(t('moins')), 'down');
    assert.equal(directionOf(t('moins', 0)), 'down');
  });
});

describe('trendTone', () => {
  it('aucune couleur de verdict sans recul', () => assert.equal(trendTone(t('pas-assez-de-recul')), 'none'));
  it('moins bien : ocre (bad), jamais rouge', () => assert.equal(trendTone(t('moins-bien', 3)), 'bad'));
  it('mieux : good', () => assert.equal(trendTone(t('mieux', 3)), 'good'));
  it('plus, moins, comme d’habitude (temps machine) : neutre', () => {
    for (const w of ['plus', 'moins', 'comme-d-habitude'] as const) assert.equal(trendTone(t(w, 2)), 'neutral');
  });
});
