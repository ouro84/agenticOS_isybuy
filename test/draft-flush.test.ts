// Registre des enregistrements de brouillon (#30) : l'envoi attend le brouillon avant de partir.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { flushDraft, flushThenReload, registerDraftFlush } from '../web/src/draftFlush.ts';

describe('flushThenReload', () => {
  it('écrit le brouillon, puis relit le run (dans cet ordre)', async () => {
    const order: string[] = [];
    const off = registerDraftFlush('rr1', async () => {
      order.push('flush');
      return true;
    });
    assert.equal(await flushThenReload('rr1', () => order.push('reload')), true);
    assert.deepEqual(order, ['flush', 'reload']);
    off();
  });

  it('relit le run même si l’écriture échoue, et rend faux', async () => {
    let reloads = 0;
    const off = registerDraftFlush('rr2', async () => false);
    assert.equal(await flushThenReload('rr2', () => (reloads += 1)), false);
    assert.equal(reloads, 1);
    off();
  });

  it('relit le run sans saisie enregistrée', async () => {
    let reloads = 0;
    assert.equal(await flushThenReload('rr-absent', () => (reloads += 1)), true);
    assert.equal(reloads, 1);
  });
});

describe('draftFlush', () => {
  it('vrai sans entrée enregistrée', async () => {
    assert.equal(await flushDraft('absent'), true);
  });

  it('rend le résultat de la fonction enregistrée, vrai ou faux', async () => {
    let calls = 0;
    const off = registerDraftFlush('r1', async () => {
      calls += 1;
      return calls === 1;
    });
    assert.equal(await flushDraft('r1'), true);
    assert.equal(await flushDraft('r1'), false);
    assert.equal(await flushDraft('r2'), true);
    off();
  });

  it('une fonction qui lève vaut faux', async () => {
    const off = registerDraftFlush('r3', async () => {
      throw new Error('réseau');
    });
    assert.equal(await flushDraft('r3'), false);
    off();
  });

  it('le désenregistrement retire l’entrée ; celui d’une fonction remplacée ne retire pas la nouvelle', async () => {
    const off1 = registerDraftFlush('r4', async () => false);
    off1();
    assert.equal(await flushDraft('r4'), true);
    const old = registerDraftFlush('r5', async () => false);
    const off2 = registerDraftFlush('r5', async () => true);
    old();
    assert.equal(await flushDraft('r5'), true);
    off2();
    assert.equal(await flushDraft('r5'), true);
  });
});
