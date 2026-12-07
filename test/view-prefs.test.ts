/// <reference lib="dom" />
// Ces tests importent du code de web/src, écrit pour le navigateur : la directive donne au `tsc` racine (sans lib DOM) les types qu’il attend.
// Préférences d’affichage (#79, ADR-0034 §4) : quatre clés `localStorage`, valeur brute, lecture défensive.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { StorageLike } from '../web/src/prefs.ts';
import { readViewPref, writeViewPref } from '../web/src/viewPrefs.ts';
import type { ViewPrefKey } from '../web/src/viewPrefs.ts';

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

const VUE = 'agenticos:historique:vue:v1' satisfies ViewPrefKey;
const CARTE = 'agenticos:actions:carte:v1' satisfies ViewPrefKey;
const REGARDER = 'agenticos:actions:regarder:v1' satisfies ViewPrefKey;
const PLANIFIEES = 'agenticos:actions:planifiees:v1' satisfies ViewPrefKey;
const MAINTENANCE = 'agenticos:actions:maintenance:v1' satisfies ViewPrefKey;

const FOLD = ['ouvert', 'replie'] as const;
const VIEWS = ['jour', 'action'] as const;

describe('Préférences d’affichage : défauts', () => {
  it('les quatre clés sans valeur donnent leur défaut', () => {
    const storage = new FakeStorage();
    assert.equal(readViewPref(VUE, VIEWS, 'jour', storage), 'jour');
    assert.equal(readViewPref(REGARDER, FOLD, 'replie', storage), 'replie');
    assert.equal(readViewPref(CARTE, FOLD, 'replie', storage), 'replie');
    assert.equal(readViewPref(REGARDER, FOLD, 'ouvert', storage), 'ouvert');
  });

  it('Planifiées et Maintenance (#131) : repliées par défaut, l’ouverture se garde et ne fuit pas vers la clé voisine', () => {
    const storage = new FakeStorage();
    assert.equal(readViewPref(PLANIFIEES, FOLD, 'replie', storage), 'replie');
    assert.equal(readViewPref(MAINTENANCE, FOLD, 'replie', storage), 'replie');
    writeViewPref(PLANIFIEES, 'ouvert', storage);
    assert.equal(storage.data.get(PLANIFIEES), 'ouvert');
    assert.equal(readViewPref(PLANIFIEES, FOLD, 'replie', storage), 'ouvert');
    assert.equal(readViewPref(MAINTENANCE, FOLD, 'replie', storage), 'replie');
  });

  it('stockage nul : défaut, sans erreur', () => {
    assert.equal(readViewPref(VUE, VIEWS, 'jour', null), 'jour');
  });
});

describe('Préférences d’affichage : lecture et écriture', () => {
  it('écrit la valeur brute (sans JSON) et la relit', () => {
    const storage = new FakeStorage();
    writeViewPref(VUE, 'action', storage);
    assert.equal(storage.data.get(VUE), 'action');
    assert.equal(readViewPref(VUE, VIEWS, 'jour', storage), 'action');
    writeViewPref(REGARDER, 'replie', storage);
    assert.equal(storage.data.get(REGARDER), 'replie');
    assert.equal(readViewPref(REGARDER, FOLD, 'ouvert', storage), 'replie');
  });

  it('une valeur stockée relue telle quelle par la clé voisine ne fuit pas', () => {
    const storage = new FakeStorage();
    writeViewPref(REGARDER, 'ouvert', storage);
    assert.equal(readViewPref(CARTE, FOLD, 'replie', storage), 'replie');
  });
});

describe('Préférences d’affichage : valeur hors liste', () => {
  it('valeur inconnue, vide, JSON, casse différente ou clé du prototype : défaut', () => {
    const storage = new FakeStorage();
    for (const bad of ['', 'Action', '"action"', 'semaine', '__proto__', 'constructor', ' action']) {
      storage.data.set(VUE, bad);
      assert.equal(readViewPref(VUE, VIEWS, 'jour', storage), 'jour', JSON.stringify(bad));
    }
  });
});

describe('Préférences d’affichage : stockage défaillant', () => {
  it('getItem qui lève : défaut', () => {
    const storage = new FakeStorage();
    storage.data.set(VUE, 'action');
    storage.failReads = true;
    assert.equal(readViewPref(VUE, VIEWS, 'jour', storage), 'jour');
  });

  it('setItem qui lève : pas d’exception, la valeur reste en mémoire pour la session', () => {
    const storage = new FakeStorage();
    storage.failWrites = true;
    assert.doesNotThrow(() => writeViewPref(VUE, 'action', storage));
    assert.equal(readViewPref(VUE, VIEWS, 'jour', storage), 'action');
  });

  it('setItem qui lève sur une valeur déjà stockée : la nouvelle l’emporte', () => {
    const storage = new FakeStorage();
    writeViewPref(CARTE, 'ouvert', storage);
    storage.failWrites = true;
    writeViewPref(CARTE, 'replie', storage);
    assert.equal(readViewPref(CARTE, FOLD, 'ouvert', storage), 'replie');
  });

  it('écriture et lecture qui lèvent toutes deux : la valeur écrite reste lue', () => {
    const storage = new FakeStorage();
    storage.failWrites = true;
    storage.failReads = true;
    writeViewPref(REGARDER, 'ouvert', storage);
    assert.equal(readViewPref(REGARDER, FOLD, 'replie', storage), 'ouvert');
  });

  it('stockage nul : l’écriture tient en mémoire', () => {
    writeViewPref(REGARDER, 'replie', null);
    assert.equal(readViewPref(REGARDER, FOLD, 'ouvert', null), 'replie');
  });

  it('la mémoire d’un stockage ne passe pas à un autre', () => {
    const failing = new FakeStorage();
    failing.failWrites = true;
    writeViewPref(VUE, 'action', failing);
    assert.equal(readViewPref(VUE, VIEWS, 'jour', new FakeStorage()), 'jour');
  });
});
