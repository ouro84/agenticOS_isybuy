/// <reference lib="dom" />
// Squelettes de chargement (#78, D139, D141) : machine de délai (rien avant 150 ms, 300 ms minimum une fois visible).

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { SKELETON_DELAY_MS, SKELETON_MIN_MS, createSkeletonGate, fadesOnExit, isWaiting } from '../web/src/skeletonGate.ts';
import type { GateTimers } from '../web/src/skeletonGate.ts';

/** Horloge manuelle : `advance(ms)` déclenche les minuteurs échus, dans l'ordre. */
function fakeClock(): GateTimers & { advance(ms: number): void; at(): number } {
  let t = 0;
  let next = 1;
  const pending = new Map<number, { at: number; fn: () => void }>();
  return {
    now: () => t,
    at: () => t,
    setTimeout(fn, ms) {
      const id = next++;
      pending.set(id, { at: t + ms, fn });
      return id;
    },
    clearTimeout(id) {
      pending.delete(id as number);
    },
    advance(ms) {
      const target = t + ms;
      for (;;) {
        const due = [...pending.entries()].filter(([, v]) => v.at <= target).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        pending.delete(due[0]);
        t = due[1].at;
        due[1].fn();
      }
      t = target;
    },
  };
}

const setup = () => {
  const clock = fakeClock();
  const calls: Array<[number, boolean]> = [];
  const gate = createSkeletonGate((visible) => calls.push([clock.at(), visible]), clock);
  return { clock, calls, gate };
};

describe('constantes (D139)', () => {
  it('150 ms avant le squelette, 300 ms au moins une fois visible', () => {
    assert.equal(SKELETON_DELAY_MS, 150);
    assert.equal(SKELETON_MIN_MS, 300);
  });
});

describe('createSkeletonGate', () => {
  it('une réponse avant 150 ms : le squelette ne paraît jamais', () => {
    const { clock, calls, gate } = setup();
    gate.update(true);
    clock.advance(100);
    gate.update(false);
    clock.advance(1000);
    assert.deepEqual(calls, []);
  });

  it('visible à 150 ms, gardé jusqu’à 450 ms si la réponse arrive à 160 ms', () => {
    const { clock, calls, gate } = setup();
    gate.update(true);
    clock.advance(150);
    assert.deepEqual(calls, [[150, true]]);
    clock.advance(10);
    gate.update(false);
    clock.advance(289);
    assert.deepEqual(calls, [[150, true]]);
    clock.advance(1);
    assert.deepEqual(calls, [
      [150, true],
      [450, false],
    ]);
  });

  it('visible depuis plus de 300 ms : se retire tout de suite', () => {
    const { clock, calls, gate } = setup();
    gate.update(true);
    clock.advance(500);
    gate.update(false);
    assert.deepEqual(calls, [
      [150, true],
      [500, false],
    ]);
  });

  it('dispose pendant le délai : plus aucun appel', () => {
    const { clock, calls, gate } = setup();
    gate.update(true);
    clock.advance(50);
    gate.dispose();
    clock.advance(1000);
    assert.deepEqual(calls, []);
  });

  it('dispose pendant le maintien : plus aucun appel', () => {
    const { clock, calls, gate } = setup();
    gate.update(true);
    clock.advance(160);
    gate.update(false);
    gate.dispose();
    clock.advance(1000);
    assert.deepEqual(calls, [[150, true]]);
  });

  it('on attend de nouveau pendant le maintien : le squelette reste, sans clignoter', () => {
    const { clock, calls, gate } = setup();
    gate.update(true);
    clock.advance(160);
    gate.update(false);
    gate.update(true);
    clock.advance(2000);
    assert.deepEqual(calls, [[150, true]]);
    gate.update(false);
    assert.deepEqual(calls, [
      [150, true],
      [2160, false],
    ]);
  });

  it('plusieurs update(true) de suite ne posent qu’un seul minuteur', () => {
    const { clock, calls, gate } = setup();
    gate.update(true);
    gate.update(true);
    clock.advance(150);
    gate.update(true);
    clock.advance(500);
    assert.deepEqual(calls, [[150, true]]);
  });

  it('un second cycle repart de zéro', () => {
    const { clock, calls, gate } = setup();
    gate.update(true);
    clock.advance(400);
    gate.update(false);
    clock.advance(1000);
    gate.update(true);
    clock.advance(149);
    assert.equal(calls.length, 2);
    clock.advance(1);
    assert.deepEqual(calls.at(-1), [1550, true]);
  });
});

describe('isWaiting (D139, D140, D141)', () => {
  it('chargement sans donnée, sans erreur, lien ouvert : on attend', () => {
    assert.equal(isWaiting(true, null, null, 'open'), true);
    assert.equal(isWaiting(true, undefined, null, 'connecting'), true);
    assert.equal(isWaiting(true, null, null, 'idle'), true);
  });
  it('des données déjà là : pas de squelette (rechargement)', () => {
    assert.equal(isWaiting(true, { runs: [] }, null, 'open'), false);
  });
  it('une erreur : l’erreur remplace le squelette', () => {
    assert.equal(isWaiting(true, null, new Error('x'), 'open'), false);
  });
  it('hors ligne : pas de squelette', () => {
    assert.equal(isWaiting(true, null, null, 'offline'), false);
  });
  it('plus de chargement : pas de squelette', () => {
    assert.equal(isWaiting(false, null, null, 'open'), false);
  });
});

describe('fadesOnExit : le fondu du contenu', () => {
  it('un squelette qui part : fondu', () => assert.equal(fadesOnExit(true, false, false), true));
  it('jamais de squelette visible (réponse rapide, erreur, hors ligne) : pas de fondu', () => assert.equal(fadesOnExit(false, false, false), false));
  it('squelette qui paraît ou qui reste : pas de fondu', () => {
    assert.equal(fadesOnExit(false, true, false), false);
    assert.equal(fadesOnExit(true, true, false), false);
  });
  it('mouvement réduit : sec', () => assert.equal(fadesOnExit(true, false, true), false));
});
