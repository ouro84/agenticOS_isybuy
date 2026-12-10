/// <reference lib="dom" />
// Ces tests importent du code de web/src, écrit pour le navigateur : la directive donne au `tsc` racine (sans lib DOM) les types qu’il attend.
// Tour guidé du premier lancement (#226, D522, D523, D526, D527) : état gardé dans le navigateur, proposition, « Plus tard »
// limité à trois, « Non merci », « vu », lancement et pas du tour.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createTourStore, DEFAULT_TOUR, MAX_LATER, parseTour, TOUR_KEY } from '../web/src/tour/tourState.ts';
import type { StorageLike } from '../web/src/prefs.ts';

class FakeStorage implements StorageLike {
  readonly data = new Map<string, string>();
  failWrites = false;
  failReads = false;
  getItem(key: string): string | null {
    if (this.failReads) throw new Error('SecurityError');
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    if (this.failWrites) throw new Error('QuotaExceededError');
    this.data.set(key, value);
  }
}

const stored = (storage: FakeStorage): unknown => JSON.parse(storage.data.get(TOUR_KEY) ?? 'null');

describe('parseTour', () => {
  it('rend « jamais proposé » sans valeur, sur un JSON corrompu ou au mauvais type', () => {
    for (const raw of [null, undefined, '', '{', '[]', '42', '"vu"', '{"statut":"autre"}']) {
      assert.deepEqual(parseTour(raw), DEFAULT_TOUR, String(raw));
    }
    assert.deepEqual(DEFAULT_TOUR, { statut: 'nouveau', plusTard: 0 });
  });

  it('garde un statut connu et borne le compte de « Plus tard »', () => {
    assert.deepEqual(parseTour('{"statut":"vu","plusTard":1}'), { statut: 'vu', plusTard: 1 });
    assert.deepEqual(parseTour('{"statut":"refuse"}'), { statut: 'refuse', plusTard: 0 });
    assert.deepEqual(parseTour('{"statut":"nouveau","plusTard":2}'), { statut: 'nouveau', plusTard: 2 });
    assert.deepEqual(parseTour('{"statut":"nouveau","plusTard":-4}'), { statut: 'nouveau', plusTard: 0 });
    assert.deepEqual(parseTour('{"statut":"nouveau","plusTard":99}'), { statut: 'nouveau', plusTard: MAX_LATER });
    assert.deepEqual(parseTour('{"statut":"nouveau","plusTard":"2"}'), { statut: 'nouveau', plusTard: 0 });
  });
});

describe('createTourStore : la proposition', () => {
  it('propose le tour à un navigateur neuf, et à un navigateur déjà utilisé sans la clé (D526)', () => {
    const storage = new FakeStorage();
    storage.data.set('izy-os:prefs:v1', '{"son":{"actif":true}}');
    const store = createTourStore({ storage });
    assert.equal(store.get().propose, true);
    assert.equal(store.get().running, false);
  });

  it('« Plus tard » retire la proposition pour ce chargement et la repropose au suivant', () => {
    const storage = new FakeStorage();
    const store = createTourStore({ storage });
    store.later();
    assert.equal(store.get().propose, false);
    assert.deepEqual(stored(storage), { statut: 'nouveau', plusTard: 1 });
    assert.equal(store.get().notice, null);
    // Nouveau chargement de la page : un nouveau magasin relit la clé.
    assert.equal(createTourStore({ storage }).get().propose, true);
  });

  it('ne propose plus après le troisième « Plus tard », et dit où retrouver le tour', () => {
    const storage = new FakeStorage();
    for (let i = 1; i <= MAX_LATER; i++) {
      const store = createTourStore({ storage });
      assert.equal(store.get().propose, true, `chargement ${i}`);
      store.later();
      if (i < MAX_LATER) assert.equal(store.get().notice, null);
      else assert.equal(store.get().notice, 'fin');
    }
    assert.deepEqual(stored(storage), { statut: 'nouveau', plusTard: MAX_LATER });
    assert.equal(createTourStore({ storage }).get().propose, false);
  });

  it('« Non merci » refuse pour de bon et laisse un mot sur la palette et le menu', () => {
    const storage = new FakeStorage();
    const store = createTourStore({ storage });
    store.decline();
    assert.equal(store.get().propose, false);
    assert.equal(store.get().notice, 'fin');
    assert.deepEqual(stored(storage), { statut: 'refuse', plusTard: 0 });
    assert.equal(createTourStore({ storage }).get().propose, false);
  });

  it('le mot se retire sur demande', () => {
    const store = createTourStore({ storage: new FakeStorage() });
    store.decline();
    store.clearNotice();
    assert.equal(store.get().notice, null);
  });
});

describe('createTourStore : le tour', () => {
  it('« Visiter » lance le tour au premier arrêt et retire la proposition', () => {
    const store = createTourStore({ storage: new FakeStorage() });
    store.start();
    assert.equal(store.get().running, true);
    assert.equal(store.get().step, 0);
    assert.equal(store.get().propose, false);
  });

  it('avance, recule, et reste dans les bornes', () => {
    const store = createTourStore({ storage: new FakeStorage(), steps: 3 });
    store.start();
    store.previous();
    assert.equal(store.get().step, 0);
    store.next();
    store.next();
    assert.equal(store.get().step, 2);
    store.previous();
    assert.equal(store.get().step, 1);
    store.goTo(9);
    assert.equal(store.get().step, 2);
  });

  it('« Suivant » au dernier arrêt termine : vu, et le mot de fin (D527)', () => {
    const storage = new FakeStorage();
    const store = createTourStore({ storage, steps: 2 });
    store.start();
    store.next();
    store.next();
    assert.equal(store.get().running, false);
    assert.equal(store.get().notice, 'fin');
    assert.deepEqual(stored(storage), { statut: 'vu', plusTard: 0 });
  });

  it('« Passer » au milieu vaut « vu » : plus jamais proposé (D527)', () => {
    const storage = new FakeStorage();
    const store = createTourStore({ storage, steps: 9 });
    store.start();
    store.next();
    store.skip();
    assert.equal(store.get().running, false);
    assert.equal(store.get().notice, 'fin');
    assert.deepEqual(stored(storage), { statut: 'vu', plusTard: 0 });
    assert.equal(createTourStore({ storage }).get().propose, false);
  });

  it('se rejoue à la demande même vu ou refusé, depuis le début', () => {
    const storage = new FakeStorage();
    storage.data.set(TOUR_KEY, '{"statut":"refuse","plusTard":0}');
    const store = createTourStore({ storage, steps: 4 });
    assert.equal(store.get().propose, false);
    store.start();
    assert.equal(store.get().running, true);
    assert.equal(store.get().step, 0);
    store.skip();
    // Un tour rejoué puis passé : vu, ce qui ne change rien à la proposition.
    assert.deepEqual(stored(storage), { statut: 'vu', plusTard: 0 });
  });

  it('prévient ses abonnés à chaque changement, et seulement alors', () => {
    const store = createTourStore({ storage: new FakeStorage(), steps: 3 });
    let calls = 0;
    const unsubscribe = store.subscribe(() => (calls += 1));
    const before = store.get();
    store.previous();
    assert.equal(calls, 0);
    assert.equal(store.get(), before, 'même instantané sans changement');
    store.start();
    store.next();
    assert.equal(calls, 2);
    unsubscribe();
    store.next();
    assert.equal(calls, 2);
  });

  it('un stockage bloqué en lecture ou en écriture garde l’état en mémoire', () => {
    const storage = new FakeStorage();
    storage.failReads = true;
    storage.failWrites = true;
    const store = createTourStore({ storage });
    assert.equal(store.get().propose, true);
    store.decline();
    assert.equal(store.get().propose, false);
    const none = createTourStore({ storage: null });
    assert.equal(none.get().propose, true);
  });
});
