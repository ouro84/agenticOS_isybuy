/// <reference lib="dom" />
// Ces tests importent du code de web/src, écrit pour le navigateur : la directive donne au `tsc` racine (sans lib DOM) les types qu’il attend.
// Préférences du navigateur (M4, lot S) : valeurs par défaut, lecture défensive, écriture, abonnement, autre onglet.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { clampVolume, createPrefsStore, DEFAULT_PREFS, parsePrefs, PREFS_KEY, VISIT_KEY } from '../web/src/prefs.ts';
import type { StorageEventTarget, StorageLike } from '../web/src/prefs.ts';

class FakeStorage implements StorageLike {
  readonly data = new Map<string, string>();
  writes = 0;
  failWrites = false;
  failReads = false;

  getItem(key: string): string | null {
    if (this.failReads) throw new Error('SecurityError');
    return this.data.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    if (this.failWrites) throw new Error('QuotaExceededError');
    this.writes += 1;
    this.data.set(key, value);
  }
}

class FakeWindow implements StorageEventTarget {
  readonly listeners = new Set<(event: { key: string | null }) => void>();
  addEventListener(_type: 'storage', listener: (event: { key: string | null }) => void): void {
    this.listeners.add(listener);
  }
  removeEventListener(_type: 'storage', listener: (event: { key: string | null }) => void): void {
    this.listeners.delete(listener);
  }
  fire(key: string | null): void {
    for (const listener of [...this.listeners]) listener({ key });
  }
}

describe('valeurs par défaut du plan', () => {
  it('son coupé (décision du 20 novembre 2026), volume 0,25, bulles « toutes », tenue de saison active (#82)', () => {
    assert.deepEqual(DEFAULT_PREFS, { son: { actif: false, volume: 0.25 }, bulles: 'toutes', saison: true, avatar: 'robot' });
    assert.deepEqual(createPrefsStore({ storage: new FakeStorage(), target: null }).get(), DEFAULT_PREFS);
  });
});

describe('lecture défensive', () => {
  it('JSON corrompu, valeur nulle, tableau, nombre : les défauts', () => {
    for (const raw of [null, '', '{', 'undefined', 'null', '[]', '12', '"toutes"']) assert.deepEqual(parsePrefs(raw), DEFAULT_PREFS, String(raw));
  });

  it('chaque champ invalide retombe sur son défaut sans perdre les valides', () => {
    assert.deepEqual(parsePrefs('{"son":{"actif":"oui","volume":0.6},"bulles":"importantes"}'), { son: { actif: false, volume: 0.6 }, bulles: 'importantes', saison: true, avatar: 'robot' });
    assert.deepEqual(parsePrefs('{"son":{"actif":false,"volume":"fort"},"bulles":"bavardes"}'), { son: { actif: false, volume: 0.25 }, bulles: 'toutes', saison: true, avatar: 'robot' });
    assert.deepEqual(parsePrefs('{"son":5,"bulles":"aucune"}'), { son: DEFAULT_PREFS.son, bulles: 'aucune', saison: true, avatar: 'robot' });
    assert.deepEqual(parsePrefs('{"autre":1}'), DEFAULT_PREFS);
  });

  it('saison (#82) : JSON d’avant #82 (sans saison) → true sans perdre son ni bulles', () => {
    assert.deepEqual(parsePrefs('{"son":{"actif":true,"volume":0.6},"bulles":"importantes"}'), { son: { actif: true, volume: 0.6 }, bulles: 'importantes', saison: true, avatar: 'robot' });
  });

  it('saison (#82) : booléen gardé, autre type → true sans perdre son ni bulles', () => {
    assert.equal(parsePrefs('{"saison":false}').saison, false);
    assert.equal(parsePrefs('{"saison":true}').saison, true);
    for (const bad of ['"non"', '0', '1', 'null', '[]', '{}']) {
      assert.deepEqual(parsePrefs(`{"son":{"actif":true,"volume":0.6},"bulles":"aucune","saison":${bad}}`), { son: { actif: true, volume: 0.6 }, bulles: 'aucune', saison: true, avatar: 'robot' }, bad);
    }
  });

  it('volume borné à 0..1, arrondi au pas de 0,05', () => {
    assert.equal(clampVolume(2), 1);
    assert.equal(clampVolume(-1), 0);
    assert.equal(clampVolume(0.27), 0.25);
    assert.equal(clampVolume(0.33), 0.35);
    assert.equal(clampVolume(Number.NaN), 0.25);
    assert.equal(clampVolume('0.5'), 0.25);
    assert.deepEqual(parsePrefs('{"son":{"actif":true,"volume":9}}').son, { actif: true, volume: 1 });
  });

  it('localStorage qui lève à la lecture ou absent : les défauts, et le magasin reste utilisable', () => {
    const broken = new FakeStorage();
    broken.failReads = true;
    broken.failWrites = true;
    const store = createPrefsStore({ storage: broken, target: null });
    assert.deepEqual(store.get(), DEFAULT_PREFS);
    store.set({ son: { actif: true } });
    assert.equal(store.get().son.actif, true, 'tenu en mémoire pour la session');
    const none = createPrefsStore({ storage: null, target: null });
    none.set({ bulles: 'aucune' });
    assert.equal(none.get().bulles, 'aucune');
  });

  it('relit ce qu’un autre chargement a écrit', () => {
    const storage = new FakeStorage();
    storage.data.set(PREFS_KEY, '{"son":{"actif":false,"volume":0.8},"bulles":"importantes"}');
    assert.deepEqual(createPrefsStore({ storage, target: null }).get(), { son: { actif: false, volume: 0.8 }, bulles: 'importantes', saison: true, avatar: 'robot' });
  });
});

describe('écriture et abonnement', () => {
  it('set fusionne, écrit le format du plan et prévient une fois ; une valeur identique ne fait rien', () => {
    const storage = new FakeStorage();
    const store = createPrefsStore({ storage, target: null });
    let calls = 0;
    store.subscribe(() => (calls += 1));
    const before = store.get();
    store.set({ son: { volume: 0.5 } });
    assert.equal(calls, 1);
    assert.deepEqual(JSON.parse(storage.data.get(PREFS_KEY)!), { son: { actif: false, volume: 0.5 }, bulles: 'toutes', saison: true, avatar: 'robot' });
    assert.notEqual(store.get(), before);

    const same = store.get();
    store.set({ son: { volume: 0.5 } });
    store.set({});
    assert.equal(calls, 1);
    assert.equal(storage.writes, 1);
    assert.equal(store.get(), same, 'instantané stable tant que rien ne change');
  });

  it('volume arrondi et borné à l’écriture ; bulles et son invalides ignorés', () => {
    const store = createPrefsStore({ storage: new FakeStorage(), target: null });
    store.set({ son: { volume: 7 } });
    assert.equal(store.get().son.volume, 1);
    store.set({ son: { volume: 0.123 } });
    assert.equal(store.get().son.volume, 0.1);
    store.set({ bulles: 'trop' as never, son: { actif: 'non' as never }, saison: 'non' as never });
    assert.deepEqual(store.get(), { son: { actif: false, volume: 0.1 }, bulles: 'toutes', saison: true, avatar: 'robot' });
  });

  it('saison (#82) : set({ saison: false }) écrit le champ, prévient une fois ; valeur identique sans effet', () => {
    const storage = new FakeStorage();
    const store = createPrefsStore({ storage, target: null });
    let calls = 0;
    store.subscribe(() => (calls += 1));
    store.set({ saison: false });
    assert.equal(calls, 1);
    assert.equal(store.get().saison, false);
    assert.deepEqual(JSON.parse(storage.data.get(PREFS_KEY)!), { son: { actif: false, volume: 0.25 }, bulles: 'toutes', saison: false, avatar: 'robot' });
    const same = store.get();
    store.set({ saison: false });
    assert.equal(calls, 1);
    assert.equal(storage.writes, 1);
    assert.equal(store.get(), same, 'instantané stable');
    store.set({ son: { volume: 0.5 } });
    assert.equal(store.get().saison, false, 'un autre champ ne touche pas à saison');
    store.set({ saison: true });
    assert.equal(store.get().saison, true);
  });


  it('désabonnement ; un abonné qui lève ne bloque pas les autres', () => {
    const store = createPrefsStore({ storage: new FakeStorage(), target: null });
    const seen: string[] = [];
    const originalError = console.error;
    console.error = () => undefined;
    try {
      store.subscribe(() => {
        throw new Error('boum');
      });
      const off = store.subscribe(() => seen.push('b'));
      store.set({ bulles: 'aucune' });
      off();
      store.set({ bulles: 'toutes' });
    } finally {
      console.error = originalError;
    }
    assert.deepEqual(seen, ['b']);
  });
});

describe('autre onglet', () => {
  it('l’événement storage sur la clé relit et prévient ; une autre clé ou une valeur inchangée, non', () => {
    const storage = new FakeStorage();
    const win = new FakeWindow();
    const store = createPrefsStore({ storage, target: win });
    let calls = 0;
    store.subscribe(() => (calls += 1));

    storage.data.set(PREFS_KEY, '{"son":{"actif":true,"volume":0.25},"bulles":"toutes"}');
    win.fire('autre-cle');
    assert.equal(calls, 0);
    win.fire(PREFS_KEY);
    assert.equal(calls, 1);
    assert.equal(store.get().son.actif, true);
    win.fire(PREFS_KEY);
    assert.equal(calls, 1, 'rien n’a changé');

    // #82 : un autre onglet qui ne change que `saison` prévient aussi.
    storage.data.set(PREFS_KEY, '{"son":{"actif":true,"volume":0.25},"bulles":"toutes","saison":false}');
    win.fire(PREFS_KEY);
    assert.equal(calls, 2);
    assert.equal(store.get().saison, false);
    storage.data.set(PREFS_KEY, '{"son":{"actif":true,"volume":0.25},"bulles":"toutes"}');
    win.fire(PREFS_KEY);
    assert.equal(calls, 3, 'saison retombe sur true');
    assert.equal(store.get().saison, true);

    storage.data.delete(PREFS_KEY);
    win.fire(null);
    assert.equal(calls, 4, 'stockage vidé : retour aux défauts');
    assert.deepEqual(store.get(), DEFAULT_PREFS);
  });

  it('un autre onglet qui écrit du JSON cassé : les défauts, sans exception', () => {
    const storage = new FakeStorage();
    const win = new FakeWindow();
    const store = createPrefsStore({ storage, target: win });
    store.set({ bulles: 'aucune' });
    storage.data.set(PREFS_KEY, '{cassé');
    win.fire(PREFS_KEY);
    assert.deepEqual(store.get(), DEFAULT_PREFS);
  });

  it('dispose retire l’écoute', () => {
    const win = new FakeWindow();
    const store = createPrefsStore({ storage: new FakeStorage(), target: win });
    assert.equal(win.listeners.size, 1);
    store.dispose();
    assert.equal(win.listeners.size, 0);
  });
});

describe('dernière ouverture de la Boîte', () => {
  it('jamais ouverte : null ; touchVisit écrit l’horodatage dans sa clé, hors des préférences', () => {
    const storage = new FakeStorage();
    const store = createPrefsStore({ storage, target: null });
    assert.equal(store.getVisit(), null);
    store.touchVisit(1_700_000_000_000);
    assert.equal(store.getVisit(), 1_700_000_000_000);
    assert.equal(storage.data.get(VISIT_KEY), '1700000000000');
    assert.equal(storage.data.has(PREFS_KEY), false);
    assert.equal(createPrefsStore({ storage, target: null }).getVisit(), 1_700_000_000_000, 'relu au chargement suivant');
  });

  it('valeur illisible ou stockage en panne : null, puis valeur de session', () => {
    const storage = new FakeStorage();
    storage.data.set(VISIT_KEY, 'hier');
    const store = createPrefsStore({ storage, target: null });
    assert.equal(store.getVisit(), null);
    storage.failReads = true;
    storage.failWrites = true;
    assert.equal(store.getVisit(), null);
    store.touchVisit(42);
    assert.equal(store.getVisit(), 42);
  });
});
