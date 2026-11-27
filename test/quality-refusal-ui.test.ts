// Corps de refus avec motif (#42, lot 11, D196, D220) : sans motif, le corps reste exactement `{ outcome: 'refused' }`.
import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { decisionBody, refuseRun } from '../web/src/decideApi.ts';

describe('decisionBody', () => {
  it('sans brouillon ou brouillon vide : exactement { outcome }', () => {
    assert.deepEqual(decisionBody('refused'), { outcome: 'refused' });
    assert.equal(JSON.stringify(decisionBody('refused', {})), '{"outcome":"refused"}');
    assert.equal(JSON.stringify(decisionBody('refused', { texte: '   ' })), '{"outcome":"refused"}');
  });
  it('avec motif : { outcome, motif }', () => {
    assert.deepEqual(decisionBody('refused', { motif: 'inexact' }), { outcome: 'refused', motif: 'inexact' });
  });
  it('texte non vide envoyé, nettoyé et borné', () => {
    assert.deepEqual(decisionBody('refused', { motif: 'incomplet', texte: 'x\u0000y' }), { outcome: 'refused', motif: 'incomplet', texte: 'xy' });
    assert.deepEqual(decisionBody('refused', { texte: 'seul' }), { outcome: 'refused', texte: 'seul' });
    assert.equal(decisionBody('refused', { texte: 'a'.repeat(2500) }).texte?.length, 2000);
  });
  it('une validation n’emporte jamais de motif', () => {
    assert.deepEqual(decisionBody('accepted', { motif: 'inexact', texte: 'x' }), { outcome: 'accepted' });
  });
});

describe('refuseRun', () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
  });
  const capture = (): { bodies: string[] } => {
    const seen = { bodies: [] as string[] };
    globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
      seen.bodies.push(String(init?.body));
      return new Response(JSON.stringify({ id: 'r', decision: null }), { status: 200 });
    }) as typeof fetch;
    return seen;
  };
  it('sans motif : corps identique à l’existant', async () => {
    const seen = capture();
    await refuseRun('r1');
    await refuseRun('r1', undefined, {});
    assert.deepEqual(seen.bodies, ['{"outcome":"refused"}', '{"outcome":"refused"}']);
  });
  it('avec motif : motif et texte dans le corps', async () => {
    const seen = capture();
    await refuseRun('r1', undefined, { motif: 'deja-fait', texte: 'fait hier' });
    assert.deepEqual(JSON.parse(seen.bodies[0]!), { outcome: 'refused', motif: 'deja-fait', texte: 'fait hier' });
  });
});
