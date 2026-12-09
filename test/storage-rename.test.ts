/// <reference lib="dom" />
// Reprise unique des préférences du navigateur au renommage (#51, D486) : `agenticos:*` devient `izy-os:*`.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { migrateLegacyKeys } from '../web/src/storageRename.ts';
import type { RenamableStorage } from '../web/src/storageRename.ts';

class FakeStorage implements RenamableStorage {
  readonly data = new Map<string, string>();
  fail = false;
  get length(): number { return this.data.size; }
  key(index: number): string | null { return [...this.data.keys()][index] ?? null; }
  getItem(key: string): string | null { return this.data.get(key) ?? null; }
  setItem(key: string, value: string): void { if (this.fail) throw new Error('QuotaExceededError'); this.data.set(key, value); }
  removeItem(key: string): void { this.data.delete(key); }
}

describe('migrateLegacyKeys (#51, D486)', () => {
  it('copie chaque clé agenticos:* vers izy-os:* puis l’efface', () => {
    const storage = new FakeStorage();
    storage.data.set('agenticos:theme', 'sombre');
    storage.data.set('agenticos:historique:vue:v1', 'table');
    storage.data.set('autre:cle', 'x');
    assert.equal(migrateLegacyKeys(storage), 2);
    assert.deepEqual(Object.fromEntries(storage.data), {
      'izy-os:theme': 'sombre', 'izy-os:historique:vue:v1': 'table', 'autre:cle': 'x',
    });
  });

  it('ne remplace jamais une clé izy-os:* déjà posée, mais efface l’ancienne', () => {
    const storage = new FakeStorage();
    storage.data.set('agenticos:theme', 'sombre');
    storage.data.set('izy-os:theme', 'clair');
    migrateLegacyKeys(storage);
    assert.deepEqual(Object.fromEntries(storage.data), { 'izy-os:theme': 'clair' });
  });

  it('ne fait rien sans ancienne clé, et une seconde fois', () => {
    const storage = new FakeStorage();
    storage.data.set('izy-os:theme', 'clair');
    assert.equal(migrateLegacyKeys(storage), 0);
    assert.equal(migrateLegacyKeys(storage), 0);
    assert.deepEqual(Object.fromEntries(storage.data), { 'izy-os:theme': 'clair' });
  });

  it('une écriture refusée garde l’ancienne clé et ne lève rien', () => {
    const storage = new FakeStorage();
    storage.data.set('agenticos:theme', 'sombre');
    storage.fail = true;
    assert.equal(migrateLegacyKeys(storage), 0);
    assert.equal(storage.data.get('agenticos:theme'), 'sombre');
  });

  it('un stockage absent ou qui lève ne fait rien', () => {
    assert.equal(migrateLegacyKeys(null), 0);
    const broken = { get length(): number { throw new Error('SecurityError'); } } as unknown as RenamableStorage;
    assert.equal(migrateLegacyKeys(broken), 0);
  });
});
