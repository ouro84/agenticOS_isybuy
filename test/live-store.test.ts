/// <reference lib="dom" />
// Ces tests importent du code de web/src, écrit pour le navigateur : la directive donne au `tsc` racine (sans lib DOM) les types qu’il attend.
// Store des lectures en direct (#198) : une requête par clé, partagée, relue sur le bus. Faux bus, faux lien, fausse
// horloge et faux minuteurs, comme `signals.test.ts`.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { BusEvent, LinkState } from '../web/src/events.ts';
import { createLiveStore, ERROR_RETRY_MS, RELOAD_THROTTLE_MS } from '../web/src/liveStore.ts';
import type { LiveQuerySpec, LiveStoreDeps } from '../web/src/liveStore.ts';
import { ApiError } from '../web/src/transport.ts';

interface Pending<T> {
  signal: AbortSignal;
  resolve: (value: T) => void;
  reject: (err: unknown) => void;
}

function harness() {
  let time = 1_000_000;
  let nextId = 1;
  const timers = new Map<number, { at: number; fn: () => void }>();
  const bus = new Set<(event: BusEvent) => void>();
  let link: LinkState = 'open';
  const deps: LiveStoreDeps = {
    now: () => time,
    setTimeout: (fn, ms) => {
      const id = nextId++;
      timers.set(id, { at: time + ms, fn });
      return id;
    },
    clearTimeout: (handle) => {
      timers.delete(handle as number);
    },
    subscribeBus: (listener) => {
      bus.add(listener);
      return () => {
        bus.delete(listener);
      };
    },
    getLink: () => link,
  };
  const flush = async (): Promise<void> => {
    for (let n = 0; n < 10; n += 1) await Promise.resolve();
  };
  /** Avance l'horloge et déclenche dans l'ordre les minuteurs échus. */
  const advance = async (ms: number): Promise<void> => {
    const end = time + ms;
    for (;;) {
      let due: [number, { at: number; fn: () => void }] | null = null;
      for (const entry of timers) if (entry[1].at <= end && (due === null || entry[1].at < due[1].at)) due = entry;
      if (!due) break;
      timers.delete(due[0]);
      time = Math.max(time, due[1].at);
      due[1].fn();
      await flush();
    }
    time = end;
    await flush();
  };
  return {
    deps,
    timers,
    bus,
    flush,
    advance,
    emit: (event: BusEvent) => {
      for (const listener of [...bus]) listener(event);
    },
    setLink: (next: LinkState) => (link = next),
  };
}

/** Requête factice : chaque appel attend qu'on le résolve à la main. */
function loader<T>() {
  const calls: Array<Pending<T>> = [];
  const load = (signal: AbortSignal): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      calls.push({ signal, resolve, reject });
    });
  return { calls, load };
}

const anyEvent = (event: BusEvent): boolean => event.type !== 'steps';
const runEvent: BusEvent = { type: 'run', id: 'a', run: {} as never };

function counter() {
  let n = 0;
  return { notify: () => void (n += 1), get count() { return n; } };
}

describe('liveStore : déduplication et compteur de références', () => {
  it('deux abonnés de la même clé partagent une seule requête, une seule boucle et le même état', async () => {
    const h = harness();
    const store = createLiveStore(h.deps);
    const q = loader<{ n: number }>();
    const spec: LiveQuerySpec<{ n: number }> = { load: q.load, relevant: anyEvent };
    const a = counter();
    const b = counter();
    store.subscribe('k', spec, a.notify);
    store.subscribe('k', spec, b.notify);
    assert.equal(q.calls.length, 1);
    assert.equal(h.bus.size, 1, 'un seul abonnement au bus');
    assert.deepEqual(store.snapshot('k'), { data: null, error: null, loading: true });
    q.calls[0]!.resolve({ n: 1 });
    await h.flush();
    assert.deepEqual(store.snapshot('k'), { data: { n: 1 }, error: null, loading: false });
    assert.equal(a.count, 1);
    assert.equal(b.count, 1);
    h.emit(runEvent);
    assert.equal(q.calls.length, 2, 'un événement : une seule relecture pour les deux abonnés');
  });

  it('deux clés différentes : deux requêtes', () => {
    const h = harness();
    const store = createLiveStore(h.deps);
    const q = loader<number>();
    store.subscribe('a', { load: q.load, relevant: anyEvent }, () => undefined);
    store.subscribe('b', { load: q.load, relevant: anyEvent }, () => undefined);
    assert.equal(q.calls.length, 2);
    assert.deepEqual(store.keys().sort(), ['a', 'b']);
  });

  it('la boucle tient tant qu’un abonné reste ; au départ du dernier, tout est rendu (requête, bus, minuteurs)', async () => {
    const h = harness();
    const store = createLiveStore(h.deps);
    const q = loader<number>();
    const spec: LiveQuerySpec<number> = { load: q.load, relevant: anyEvent };
    const offA = store.subscribe('k', spec, () => undefined);
    const offB = store.subscribe('k', spec, () => undefined);
    offA();
    offA(); // idempotent : ne retire pas l'autre abonné
    await h.advance(0);
    assert.deepEqual(store.keys(), ['k']);
    assert.equal(h.bus.size, 1);
    // Une erreur réseau arme le nouvel essai, un événement arme le throttle : l'arrêt doit tout rendre.
    q.calls[0]!.reject(new Error('réseau'));
    await h.flush();
    h.emit(runEvent);
    h.emit(runEvent);
    assert.ok(h.timers.size >= 1);
    const inFlight = q.calls[q.calls.length - 1]!;
    offB();
    assert.deepEqual(store.keys(), ['k'], 'arrêt au tour suivant, pas pendant le démontage');
    await h.advance(0);
    assert.deepEqual(store.keys(), []);
    assert.equal(h.bus.size, 0, 'abonnement au bus rendu');
    assert.equal(h.timers.size, 0, 'aucun minuteur laissé');
    assert.equal(inFlight.signal.aborted, true, 'requête en vol abandonnée');
    assert.deepEqual(store.snapshot('k'), { data: null, error: null, loading: true }, 'entrée oubliée');
    const calls = q.calls.length;
    await h.advance(60_000);
    assert.equal(q.calls.length, calls, 'plus aucune lecture après l’arrêt');
  });

  it('un abonné qui revient dans le même tour (écran remplacé, double montage) garde l’entrée et relit', async () => {
    const h = harness();
    const store = createLiveStore(h.deps);
    const q = loader<number>();
    const spec: LiveQuerySpec<number> = { load: q.load, relevant: anyEvent };
    const off = store.subscribe('k', spec, () => undefined);
    q.calls[0]!.resolve(7);
    await h.flush();
    off();
    store.subscribe('k', spec, () => undefined);
    assert.equal(q.calls.length, 2, 'relecture comme à un montage');
    assert.deepEqual(store.snapshot('k'), { data: 7, error: null, loading: false }, 'les données restent affichées pendant la relecture');
    await h.advance(0);
    assert.deepEqual(store.keys(), ['k']);
    assert.equal(h.bus.size, 1);
  });
});

describe('liveStore : relecture', () => {
  it('événement pertinent : relecture immédiate puis au plus une par 500 ms (appel de fin garanti)', async () => {
    const h = harness();
    const store = createLiveStore(h.deps);
    const q = loader<number>();
    store.subscribe('k', { load: q.load, relevant: (event) => event.type === 'run' }, () => undefined);
    h.emit({ type: 'rescan' });
    assert.equal(q.calls.length, 1, 'événement non pertinent ignoré');
    h.emit(runEvent);
    assert.equal(q.calls.length, 2, 'premier événement : tout de suite');
    h.emit(runEvent);
    h.emit(runEvent);
    assert.equal(q.calls.length, 2);
    await h.advance(RELOAD_THROTTLE_MS - 1);
    assert.equal(q.calls.length, 2);
    await h.advance(1);
    assert.equal(q.calls.length, 3, 'un seul appel de fin pour la rafale');
  });

  it('`throttleMs: 0` : chaque événement relit tout de suite', () => {
    const h = harness();
    const store = createLiveStore(h.deps);
    const q = loader<number>();
    store.subscribe('k', { load: q.load, relevant: anyEvent, throttleMs: 0 }, () => undefined);
    h.emit(runEvent);
    h.emit(runEvent);
    assert.equal(q.calls.length, 3);
  });

  it('une lecture nouvelle abandonne celle en vol ; la réponse tardive de l’ancienne est ignorée', async () => {
    const h = harness();
    const store = createLiveStore(h.deps);
    const q = loader<string>();
    const n = counter();
    store.subscribe('k', { load: q.load, relevant: anyEvent }, n.notify);
    store.reload('k');
    assert.equal(q.calls[0]!.signal.aborted, true);
    assert.equal(q.calls[1]!.signal.aborted, false);
    q.calls[0]!.resolve('ancienne');
    await h.flush();
    assert.equal(n.count, 0);
    assert.equal(store.snapshot('k').loading, true);
    q.calls[1]!.resolve('nouvelle');
    await h.flush();
    assert.equal(store.snapshot('k').data, 'nouvelle');
  });

  it('une réponse identique ne change pas l’état (même objet, aucun rendu)', async () => {
    const h = harness();
    const store = createLiveStore(h.deps);
    const q = loader<{ items: number[] }>();
    const n = counter();
    store.subscribe('k', { load: q.load, relevant: anyEvent }, n.notify);
    q.calls[0]!.resolve({ items: [1] });
    await h.flush();
    const first = store.snapshot('k');
    store.reload('k');
    q.calls[1]!.resolve({ items: [1] });
    await h.flush();
    assert.equal(store.snapshot('k'), first);
    assert.equal(n.count, 1);
  });

  it('erreur : données précédentes gardées, nouvel essai à 10 s si le lien se croit connecté', async () => {
    const h = harness();
    const store = createLiveStore(h.deps);
    const q = loader<number>();
    store.subscribe('k', { load: q.load, relevant: (event) => event.type === 'run' }, () => undefined);
    q.calls[0]!.resolve(1);
    await h.flush();
    store.reload('k');
    q.calls[1]!.reject(new Error('réseau'));
    await h.flush();
    const state = store.snapshot('k');
    assert.equal(state.data, 1);
    assert.equal(state.error?.message, 'réseau');
    assert.equal(state.loading, false);
    await h.advance(ERROR_RETRY_MS - 1);
    assert.equal(q.calls.length, 2);
    await h.advance(1);
    assert.equal(q.calls.length, 3, 'nouvel essai à 10 s');
    q.calls[2]!.resolve(1);
    await h.flush();
    assert.deepEqual(store.snapshot('k'), { data: 1, error: null, loading: false }, 'même donnée après une erreur : l’erreur s’efface');
  });

  it('erreur hors ligne ou en pause : pas de second minuteur (le `tick` de repli relance)', async () => {
    for (const link of ['offline', 'paused'] as const) {
      const h = harness();
      h.setLink(link);
      const store = createLiveStore(h.deps);
      const q = loader<number>();
      store.subscribe('k', { load: q.load, relevant: anyEvent }, () => undefined);
      q.calls[0]!.reject(new Error('réseau'));
      await h.flush();
      assert.equal(h.timers.size, 0, link);
      h.emit({ type: 'tick' });
      assert.equal(q.calls.length, 2, link);
    }
  });

  it('isPermanent : un 404 ou un 400 ne se relance pas (politique par défaut)', async () => {
    for (const status of [404, 400]) {
      const h = harness();
      const store = createLiveStore(h.deps);
      const q = loader<number>();
      store.subscribe('k', { load: q.load, relevant: anyEvent }, () => undefined);
      q.calls[0]!.reject(new ApiError(status, 'refus'));
      await h.flush();
      assert.equal(h.timers.size, 0, String(status));
      await h.advance(ERROR_RETRY_MS * 3);
      assert.equal(q.calls.length, 1, String(status));
    }
  });

  it('isPermanent : un 500 se relance', async () => {
    const h = harness();
    const store = createLiveStore(h.deps);
    const q = loader<number>();
    store.subscribe('k', { load: q.load, relevant: anyEvent }, () => undefined);
    q.calls[0]!.reject(new ApiError(500, 'panne'));
    await h.flush();
    await h.advance(ERROR_RETRY_MS);
    assert.equal(q.calls.length, 2);
  });

  it('`retry: always` (écart E7, boîte et file à décider) : un 404 se relance aussi', async () => {
    const h = harness();
    const store = createLiveStore(h.deps);
    const q = loader<number>();
    store.subscribe('k', { load: q.load, relevant: anyEvent, retry: 'always' }, () => undefined);
    q.calls[0]!.reject(new ApiError(404, 'absent'));
    await h.flush();
    await h.advance(ERROR_RETRY_MS);
    assert.equal(q.calls.length, 2);
  });

  it('`retry: never` : aucune relance après une erreur réseau', async () => {
    const h = harness();
    const store = createLiveStore(h.deps);
    const q = loader<number>();
    store.subscribe('k', { load: q.load, relevant: anyEvent, retry: 'never' }, () => undefined);
    q.calls[0]!.reject(new Error('réseau'));
    await h.flush();
    assert.equal(h.timers.size, 0);
  });

  it('une relecture annule le nouvel essai en attente', async () => {
    const h = harness();
    const store = createLiveStore(h.deps);
    const q = loader<number>();
    store.subscribe('k', { load: q.load, relevant: anyEvent }, () => undefined);
    q.calls[0]!.reject(new Error('réseau'));
    await h.flush();
    assert.equal(h.timers.size, 1);
    store.reload('k');
    assert.equal(h.timers.size, 0);
  });

  it('onSuccess et onError reçoivent chaque issue, même une réponse identique', async () => {
    const h = harness();
    const store = createLiveStore(h.deps);
    const q = loader<number>();
    const seen: string[] = [];
    store.subscribe(
      'k',
      { load: q.load, relevant: anyEvent, onSuccess: (data) => seen.push(`ok ${data}`), onError: (err) => seen.push(`ko ${(err as Error).message}`) },
      () => undefined,
    );
    q.calls[0]!.resolve(1);
    await h.flush();
    store.reload('k');
    q.calls[1]!.resolve(1);
    await h.flush();
    store.reload('k');
    q.calls[2]!.reject(new Error('x'));
    await h.flush();
    assert.deepEqual(seen, ['ok 1', 'ok 1', 'ko x']);
  });

  it('reload sur une clé sans abonné : rien', () => {
    const h = harness();
    const store = createLiveStore(h.deps);
    store.reload('absent');
    assert.deepEqual(store.keys(), []);
  });
});
