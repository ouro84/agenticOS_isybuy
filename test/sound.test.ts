/// <reference lib="dom" />
// Ces tests importent du code de web/src, écrit pour le navigateur : la directive donne au `tsc` racine (sans lib DOM) les types qu’il attend.
// Son de fin de run (M4, lot H1) : table statut → motif, synthèse Web Audio sur faux contexte, déblocage au premier
// geste, réunion des fins proches, verrou entre onglets, cadence, préférences.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { RunStatus } from '../web/src/api.ts';
import {
  BELL_PARTIAL, COALESCE_MS, createSoundEngine, DO5, DO6, DOUBLE_GAP_S, DULL_CUTOFF_HZ, FALL_GAP_S, FINISH_SEVERITY, GESTURE_EVENTS,
  loudestStatus, MI5, MI6, MIN_GAP_MS, patternFor, PATTERNS, playPattern,
} from '../web/src/finish/sound.ts';
import type { AudioLike, FilterLike, GainLike, GestureTarget, OscillatorLike, ParamLike } from '../web/src/finish/sound.ts';

// ---------------------------------------------------------------------------------------------------------------
// Faux Web Audio

class FakeParam implements ParamLike {
  value = 1;
  readonly events: Array<[string, number, number]> = [];
  setValueAtTime(value: number, time: number): void {
    this.events.push(['set', value, time]);
  }
  linearRampToValueAtTime(value: number, time: number): void {
    this.events.push(['linear', value, time]);
  }
  exponentialRampToValueAtTime(value: number, time: number): void {
    this.events.push(['exp', value, time]);
  }
}

class FakeNode {
  readonly outputs: unknown[] = [];
  connect(destination: unknown): void {
    this.outputs.push(destination);
  }
}

class FakeOsc extends FakeNode implements OscillatorLike {
  type = 'sine';
  frequency = new FakeParam();
  started: number | null = null;
  stopped: number | null = null;
  start(time: number): void {
    this.started = time;
  }
  stop(time: number): void {
    this.stopped = time;
  }
}

class FakeGain extends FakeNode implements GainLike {
  gain = new FakeParam();
}

class FakeFilter extends FakeNode implements FilterLike {
  type = 'allpass';
  frequency = new FakeParam();
}

class FakeCtx implements AudioLike {
  currentTime = 10;
  state = 'running';
  readonly destination = { name: 'destination' };
  readonly oscillators: FakeOsc[] = [];
  readonly gains: FakeGain[] = [];
  readonly filters: FakeFilter[] = [];
  resumed = 0;
  createOscillator(): FakeOsc {
    const osc = new FakeOsc();
    this.oscillators.push(osc);
    return osc;
  }
  createGain(): FakeGain {
    const gain = new FakeGain();
    this.gains.push(gain);
    return gain;
  }
  createBiquadFilter(): FakeFilter {
    const filter = new FakeFilter();
    this.filters.push(filter);
    return filter;
  }
  resume(): Promise<void> {
    this.resumed += 1;
    this.state = 'running';
    return Promise.resolve();
  }
}

class FakeTarget implements GestureTarget {
  readonly listeners = new Map<string, Set<() => void>>();
  addEventListener(type: string, listener: () => void): void {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(listener);
  }
  removeEventListener(type: string, listener: () => void): void {
    this.listeners.get(type)?.delete(listener);
  }
  fire(type: string): void {
    for (const listener of [...(this.listeners.get(type) ?? [])]) listener();
  }
  count(): number {
    return [...this.listeners.values()].reduce((sum, set) => sum + set.size, 0);
  }
}

/** Moteur sous contrôle total : contexte, horloge, minuteurs, verrou, préférences. */
function makeEngine(opts: { actif?: boolean; volume?: number; claim?: (key: string) => Promise<boolean> } = {}) {
  const ctx = new FakeCtx();
  const target = new FakeTarget();
  const timers: Array<{ callback: () => void; ms: number; live: boolean }> = [];
  let time = 100_000;
  const claims: string[] = [];
  const prefs = { son: { actif: opts.actif ?? true, volume: opts.volume ?? 0.25 } };
  let created = 0;
  const engine = createSoundEngine({
    createContext: () => {
      created += 1;
      return ctx;
    },
    prefs: () => prefs,
    now: () => time,
    claim: async (key) => {
      claims.push(key);
      return opts.claim ? opts.claim(key) : true;
    },
    gestureTarget: target,
    setTimer: (callback, ms) => {
      const timer = { callback, ms, live: true };
      timers.push(timer);
      return timer;
    },
    clearTimer: (handle) => {
      (handle as { live: boolean }).live = false;
    },
  });
  const settle = async (): Promise<void> => {
    for (let n = 0; n < 10; n += 1) await Promise.resolve();
  };
  return {
    engine, ctx, target, prefs, claims, settle,
    created: () => created,
    advance: (ms: number) => (time += ms),
    /** Déclenche les minuteurs vivants (la fenêtre de réunion arrive à échéance). */
    async elapse(): Promise<void> {
      for (const timer of timers.splice(0)) if (timer.live) timer.callback();
      await settle();
    },
    pending: () => timers.filter((timer) => timer.live).length,
  };
}

const notesPlayed = (ctx: FakeCtx): number[] => ctx.oscillators.map((osc) => osc.frequency.value).filter((freq) => [MI6, DO6, MI5, DO5].includes(freq));

// ---------------------------------------------------------------------------------------------------------------

describe('table statut → motif (section 2 du plan)', () => {
  const freqs = (status: RunStatus): number[] => patternFor(status)!.notes.map((note) => note.freq);
  const kinds = (status: RunStatus): string[] => patternFor(status)!.notes.map((note) => note.kind);

  it('OK : un tintement mi6 de 1318,5 Hz', () => {
    assert.deepEqual(freqs('OK'), [1318.5]);
    assert.deepEqual(kinds('OK'), ['bell']);
    assert.equal(patternFor('OK')!.notes[0]!.decay, 1.4);
  });

  it('PARTIEL et INCONNU : un tintement court do6 (1046,5 Hz, 0,9 s)', () => {
    for (const status of ['PARTIEL', 'INCONNU'] as RunStatus[]) {
      assert.deepEqual(freqs(status), [1046.5], status);
      assert.equal(patternFor(status)!.notes[0]!.decay, 0.9, status);
    }
  });

  it('A_VALIDER : deux tintements mi6 à 180 ms d’écart', () => {
    assert.deepEqual(freqs('A_VALIDER'), [MI6, MI6]);
    assert.deepEqual(patternFor('A_VALIDER')!.notes.map((note) => note.at), [0, DOUBLE_GAP_S]);
    assert.equal(DOUBLE_GAP_S, 0.18);
  });

  it('A_REPONDRE : même son que A_VALIDER', () => {
    assert.deepEqual(patternFor('A_REPONDRE'), patternFor('A_VALIDER'));
    assert.notEqual(patternFor('A_REPONDRE'), null);
  });

  it('PANNE, ECHEC, TIMEOUT : deux notes sourdes descendantes mi5 puis do5, décroissance 0,6 s', () => {
    for (const status of ['PANNE', 'ECHEC', 'TIMEOUT'] as RunStatus[]) {
      assert.deepEqual(freqs(status), [MI5, DO5], status);
      assert.deepEqual(kinds(status), ['dull', 'dull'], status);
      assert.ok(freqs(status)[0]! > freqs(status)[1]!, 'descendantes');
      assert.deepEqual(patternFor(status)!.notes.map((note) => note.decay), [0.6, 0.6]);
      assert.equal(patternFor(status)!.notes[1]!.at, FALL_GAP_S);
    }
  });

  it('ARRETE et EN_COURS : aucun son ; chaque statut final a une entrée', () => {
    assert.equal(patternFor('ARRETE'), null);
    assert.equal(patternFor('EN_COURS'), null);
    assert.deepEqual(Object.keys(PATTERNS).sort(), ['ARRETE', 'A_REPONDRE', 'A_VALIDER', 'ECHEC', 'EN_COURS', 'INCONNU', 'OK', 'PANNE', 'PARTIEL', 'TIMEOUT']);
    assert.equal(DO6, 1046.5);
  });

  it('statut le plus grave : PANNE > ECHEC > TIMEOUT > A_VALIDER = A_REPONDRE > PARTIEL > INCONNU > OK', () => {
    assert.deepEqual(FINISH_SEVERITY, ['PANNE', 'ECHEC', 'TIMEOUT', 'A_VALIDER', 'A_REPONDRE', 'PARTIEL', 'INCONNU', 'OK']);
    assert.equal(loudestStatus(['OK', 'INCONNU', 'PARTIEL']), 'PARTIEL');
    assert.equal(loudestStatus(['OK', 'A_VALIDER', 'TIMEOUT']), 'TIMEOUT');
    assert.equal(loudestStatus(['ECHEC', 'PANNE', 'OK']), 'PANNE');
    assert.equal(loudestStatus(['OK', 'ARRETE']), 'OK');
    assert.equal(loudestStatus(['ARRETE']), null);
    assert.equal(loudestStatus([]), null);
  });
});

describe('synthèse', () => {
  it('cloche : sinus à f et partiel à 2,76 f au tiers ; attaque 5 ms puis décroissance exponentielle jusqu’à 0,0001 en 1,4 s', () => {
    const ctx = new FakeCtx();
    const total = playPattern(ctx, PATTERNS.OK!, 0.25);
    assert.equal(total, 1.4);
    assert.equal(ctx.oscillators.length, 2);
    assert.deepEqual(ctx.oscillators.map((osc) => [osc.type, osc.frequency.value]), [['sine', 1318.5], ['sine', 1318.5 * BELL_PARTIAL]]);
    assert.deepEqual(ctx.oscillators.map((osc) => osc.started), [10, 10], 'départ au temps courant du contexte');
    const [master, envelope, partialMix] = ctx.gains;
    assert.equal(master!.gain.value, 0.25, 'gain maître = volume');
    assert.deepEqual(master!.outputs, [ctx.destination]);
    assert.deepEqual(envelope!.gain.events, [['set', 0.0001, 10], ['linear', 1, 10.005], ['exp', 0.0001, 11.4]]);
    assert.ok(Math.abs(partialMix!.gain.value - 1 / 3) < 1e-9);
    assert.ok(ctx.oscillators.every((osc) => osc.stopped! > 11.4));
  });

  it('note sourde : triangle dans un passe-bas à 1 800 Hz, décroissance 0,6 s ; deux notes décalées', () => {
    const ctx = new FakeCtx();
    const total = playPattern(ctx, PATTERNS.PANNE!, 0.5, 20);
    assert.equal(total, FALL_GAP_S + 0.6);
    assert.deepEqual(ctx.oscillators.map((osc) => [osc.type, osc.frequency.value, osc.started]), [['triangle', MI5, 20], ['triangle', DO5, 20 + FALL_GAP_S]]);
    assert.equal(ctx.filters.length, 2);
    assert.ok(ctx.filters.every((filter) => filter.type === 'lowpass' && filter.frequency.value === DULL_CUTOFF_HZ));
    assert.equal(ctx.gains[0]!.gain.value, 0.5);
  });

  it('volume borné à 0..1 ; A_VALIDER : deux cloches', () => {
    const ctx = new FakeCtx();
    playPattern(ctx, PATTERNS.A_VALIDER!, 3);
    assert.equal(ctx.gains[0]!.gain.value, 1);
    assert.equal(ctx.oscillators.length, 4);
    assert.deepEqual([ctx.oscillators[0]!.started, ctx.oscillators[2]!.started], [10, 10 + DOUBLE_GAP_S]);
  });
});

describe('politique d’autoplay', () => {
  it('rien ne joue avant le premier geste, et le moteur dit qu’il est verrouillé', async () => {
    const h = makeEngine();
    h.engine.install();
    assert.equal(h.engine.isUnlocked(), false);
    assert.equal(h.target.count(), GESTURE_EVENTS.length);
    h.engine.notifyFinished('OK', 'r1');
    await h.elapse();
    assert.equal(h.created(), 0, 'pas de contexte avant le geste');
    assert.equal(h.ctx.oscillators.length, 0);
    assert.deepEqual(h.claims, []);
  });

  it('pointerdown ou keydown crée le contexte une fois, retire les écouteurs, prévient les abonnés', async () => {
    for (const gesture of GESTURE_EVENTS) {
      const h = makeEngine();
      let unlocked = 0;
      h.engine.subscribeUnlocked(() => (unlocked += 1));
      h.engine.install();
      h.engine.install();
      assert.equal(h.target.count(), GESTURE_EVENTS.length, 'installation idempotente');
      h.target.fire(gesture);
      assert.equal(h.engine.isUnlocked(), true, gesture);
      assert.equal(h.created(), 1);
      assert.equal(unlocked, 1);
      assert.equal(h.target.count(), 0);
      h.engine.notifyFinished('OK', 'r1');
      await h.elapse();
      assert.equal(h.ctx.oscillators.length, 2, 'le son joue après le geste');
    }
  });

  it('contexte suspendu : repris au geste et avant de jouer ; Web Audio indisponible : reste verrouillé', async () => {
    const h = makeEngine();
    h.ctx.state = 'suspended';
    h.engine.unlock();
    assert.equal(h.ctx.resumed, 1);
    const broken = createSoundEngine({
      createContext: () => {
        throw new Error('pas d’audio');
      },
      gestureTarget: null,
    });
    assert.equal(broken.unlock(), false);
    assert.equal(broken.isUnlocked(), false);
  });
});

describe('quand le son joue', () => {
  it('une fin de run : un motif du statut, après la fenêtre de réunion, sous le verrou du run', async () => {
    const h = makeEngine();
    h.engine.unlock();
    h.engine.notifyFinished('PANNE', 'run-9');
    assert.equal(h.ctx.oscillators.length, 0, 'pas avant la fenêtre');
    assert.equal(h.pending(), 1);
    await h.elapse();
    assert.deepEqual(h.claims, ['agenticos:son:run-9']);
    assert.deepEqual(notesPlayed(h.ctx), [MI5, DO5]);
    assert.equal(COALESCE_MS, 1500);
  });

  it('plusieurs fins ensemble : un seul son, celui du statut le plus grave ; verrou sur son run', async () => {
    const h = makeEngine();
    h.engine.unlock();
    h.engine.notifyFinished('OK', 'a');
    h.engine.notifyFinished('A_VALIDER', 'b');
    h.engine.notifyFinished('PANNE', 'z');
    h.engine.notifyFinished('PANNE', 'c');
    h.engine.notifyFinished('OK', 'd');
    assert.equal(h.pending(), 1, 'une seule fenêtre');
    await h.elapse();
    assert.deepEqual(h.claims, ['agenticos:son:c'], 'à gravité égale, l’id le plus petit');
    assert.deepEqual(notesPlayed(h.ctx), [MI5, DO5]);
  });

  it('ARRETE seul : aucun son ; avec un OK, c’est le OK', async () => {
    const h = makeEngine();
    h.engine.unlock();
    h.engine.notifyFinished('ARRETE', 'a');
    await h.elapse();
    assert.equal(h.ctx.oscillators.length, 0);
    assert.deepEqual(h.claims, []);
    h.engine.notifyFinished('ARRETE', 'a');
    h.engine.notifyFinished('OK', 'b');
    h.advance(MIN_GAP_MS);
    await h.elapse();
    assert.deepEqual(notesPlayed(h.ctx), [MI6]);
  });

  it('un son toutes les 2 s au plus : une fin trop proche de la précédente se tait', async () => {
    const h = makeEngine();
    h.engine.unlock();
    h.engine.notifyFinished('OK', 'a');
    await h.elapse();
    assert.equal(h.ctx.oscillators.length, 2);
    h.advance(MIN_GAP_MS - 1);
    h.engine.notifyFinished('OK', 'b');
    await h.elapse();
    assert.equal(h.ctx.oscillators.length, 2, 'trop tôt');
    h.advance(1);
    h.engine.notifyFinished('OK', 'c');
    await h.elapse();
    assert.equal(h.ctx.oscillators.length, 4);
  });

  it('autre onglet qui tient le verrou : silence', async () => {
    const h = makeEngine({ claim: async () => false });
    h.engine.unlock();
    h.engine.notifyFinished('OK', 'a');
    await h.elapse();
    assert.deepEqual(h.claims, ['agenticos:son:a']);
    assert.equal(h.ctx.oscillators.length, 0);
  });

  it('son coupé ou volume à 0 : silence, sans même prendre le verrou ; coupé pendant l’attente du verrou : silence', async () => {
    const off = makeEngine({ actif: false });
    off.engine.unlock();
    off.engine.notifyFinished('OK', 'a');
    await off.elapse();
    assert.equal(off.ctx.oscillators.length, 0);
    assert.deepEqual(off.claims, []);

    const mute = makeEngine({ volume: 0 });
    mute.engine.unlock();
    mute.engine.notifyFinished('PANNE', 'a');
    await mute.elapse();
    assert.equal(mute.ctx.oscillators.length, 0);

    let release!: (granted: boolean) => void;
    const slow = makeEngine({ claim: () => new Promise<boolean>((resolve) => (release = resolve)) });
    slow.engine.unlock();
    slow.engine.notifyFinished('OK', 'a');
    await slow.elapse();
    slow.prefs.son.actif = false;
    release(true);
    await slow.settle();
    assert.equal(slow.ctx.oscillators.length, 0);
  });

  it('le volume des préférences est le gain maître', async () => {
    const h = makeEngine({ volume: 0.6 });
    h.engine.unlock();
    h.engine.notifyFinished('OK', 'a');
    await h.elapse();
    assert.equal(h.ctx.gains[0]!.gain.value, 0.6);
  });

  it('dispose annule la fenêtre en cours et les écouteurs', async () => {
    const h = makeEngine();
    h.engine.install();
    h.engine.unlock();
    h.engine.notifyFinished('OK', 'a');
    h.engine.dispose();
    await h.elapse();
    assert.equal(h.ctx.oscillators.length, 0);
  });
});

describe('tester le son', () => {
  it('joue tout de suite le motif demandé, débloque au besoin, sans verrou ni cadence', async () => {
    const h = makeEngine();
    assert.equal(h.engine.test('A_VALIDER'), true);
    assert.equal(h.engine.isUnlocked(), true);
    assert.deepEqual(h.claims, []);
    assert.equal(h.ctx.oscillators.length, 4);
    assert.equal(h.engine.test('PANNE'), true, 'pas de cadence pour le test');
    assert.equal(h.ctx.oscillators.length, 6);
  });

  it('OK par défaut ; ARRETE : rien à jouer ; volume 0 : rien ; son coupé : le test joue quand même au volume réglé', () => {
    const h = makeEngine();
    assert.equal(h.engine.test(), true);
    assert.deepEqual(notesPlayed(h.ctx), [MI6]);
    assert.equal(h.engine.test('ARRETE'), false);
    h.prefs.son.volume = 0;
    assert.equal(h.engine.test(), false);
    h.prefs.son.volume = 0.3;
    h.prefs.son.actif = false;
    assert.equal(h.engine.test(), true);
  });

  it('Web Audio indisponible : faux', () => {
    const broken = createSoundEngine({
      createContext: () => {
        throw new Error('pas d’audio');
      },
      gestureTarget: null,
    });
    assert.equal(broken.test(), false);
  });
});
