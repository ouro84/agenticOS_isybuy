// Module « gestes de run » (#195) : résolution, relecture, contrôle propre au geste et issue de domaine, sans Hono ni disque.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { IndexedRun } from '../src/server/index.ts';
import { acceptableId, createRunGestures, findRun, replyOf, settleRun } from '../src/server/run-gestures.ts';
import type { RunGestureDeps } from '../src/server/run-gestures.ts';
import type { RunMeta } from '../src/runs/store.ts';
import { BUSY_ERROR, gatedOutcome, refusalBody } from '../src/server/launch-gate.ts';

const ID = '2026-11-24T10-00-00-spec-a1b2';

function run(id: string, meta: Record<string, unknown> = {}, marks: Record<string, unknown> = {}, extra: Record<string, unknown> = {}): IndexedRun {
  return {
    folder: id, hasTranscript: false, transcriptSize: null, metaStat: { mtimeMs: 1, size: 1 }, marksStat: null, reportCache: null,
    marks: { readAt: null, ...marks },
    meta: {
      schemaVersion: 1, id, actionId: 'spec', provider: 'Test', runner: 'claude', status: 'OK', cause: null, params: {},
      createdAt: '2026-11-24T10:00:00.000Z', parentRunId: null, action: { label: 'Spec' }, ...meta,
    },
    ...extra,
  } as unknown as IndexedRun;
}

const enoent = () => Object.assign(new Error('absent'), { code: 'ENOENT' });

interface Calls { decide: unknown[][]; accept: unknown[][]; recette: unknown[][]; brouillon: unknown[][]; stop: string[]; ingest: string[] }

function gestures(runs: IndexedRun[], overrides: Partial<RunGestureDeps> = {}) {
  const byId = new Map(runs.map((entry) => [entry.folder, entry]));
  const calls: Calls = { decide: [], accept: [], recette: [], brouillon: [], stop: [], ingest: [] };
  const deps: RunGestureDeps = {
    index: { get: (id) => byId.get(id), ingest: (id) => { calls.ingest.push(id); return byId.get(id); } },
    sendIndex: { get: (id) => byId.get(id) },
    marks: {
      decide: (id, refused) => { calls.decide.push([id, refused]); return { ok: true, decision: refused ? { outcome: 'refused', at: 'T' } as never : null }; },
      accept: (id) => { calls.accept.push([id]); return { ok: true, decision: { outcome: 'accepted', at: 'T' } as never }; },
      recette: (id, outcome) => { calls.recette.push([id, outcome]); return { ok: true, recette: outcome === null ? null : { doneAt: 'T' } }; },
      brouillon: (id, outcome) => { calls.brouillon.push([id, outcome]); return { ok: true, brouillon: outcome === null ? null : { reluAt: 'T' } as never }; },
    },
    questionsOf: () => null,
    reread: (folder) => byId.get(folder)!.meta as RunMeta,
    requestStop: (folder) => { calls.stop.push(folder); return 'created'; },
    ...overrides,
  };
  return { api: createRunGestures(deps), calls };
}

describe('replyOf : seule traduction en HTTP', () => {
  it('chaque issue a son statut et son corps', () => {
    assert.deepEqual(replyOf({ kind: 'done', body: { id: 'x' } }), { status: 200, body: { id: 'x' } });
    assert.deepEqual(replyOf({ kind: 'done', status: 202, body: { id: 'x' } }), { status: 202, body: { id: 'x' } });
    assert.deepEqual(replyOf({ kind: 'not-found' }), { status: 404, body: { error: 'run introuvable' } });
    assert.deepEqual(replyOf({ kind: 'unreadable', runId: 'r', cause: Object.assign(new Error('C:\\x'), { code: 'EBUSY' }) }), { status: 503, body: { error: 'run illisible : r (EBUSY)' } });
    assert.deepEqual(replyOf({ kind: 'unreadable', runId: 'r', cause: new SyntaxError('json') }), { status: 503, body: { error: 'run illisible : r (contenu invalide)' } });
    assert.deepEqual(replyOf({ kind: 'conflict', body: { error: 'e', code: 'c', reason: 'r' } }), { status: 409, body: { error: 'e', code: 'c', reason: 'r' } });
    assert.deepEqual(replyOf({ kind: 'failed', error: 'marks.json illisible' }), { status: 503, body: { error: 'marks.json illisible' } });
  });
});

describe('findRun et settleRun', () => {
  const index = { get: (id: string) => (id === ID || id === 'hors:forme' ? run(id) : undefined) };

  it('id refusé, hors forme ou absent : null', () => {
    assert.equal(findRun(index, ''), null);
    assert.equal(findRun(index, 'a/../b'), null);
    assert.equal(findRun(index, 'x'.repeat(201)), null);
    assert.equal(findRun(index, 'hors:forme'), null);
    assert.equal(findRun(index, 'inconnu'), null);
    assert.equal(findRun(index, ID)?.folder, ID);
    assert.equal(acceptableId('a\u0001'), false);
  });

  it('sans contrôle de forme (marque « lu », écart E6) : seul acceptableId filtre', () => {
    assert.equal(findRun(index, 'hors:forme', false)?.folder, 'hors:forme');
    assert.equal(findRun(index, '..', false), null);
  });

  it('relecture : meta, disparu (404) ou illisible (503)', () => {
    const entry = run(ID);
    assert.deepEqual(settleRun(entry, () => entry.meta), { ok: true, meta: entry.meta });
    assert.deepEqual(settleRun(entry, () => { throw enoent(); }), { ok: false, issue: { kind: 'not-found' } });
    const busy = Object.assign(new Error('busy'), { code: 'EBUSY' });
    assert.deepEqual(settleRun(entry, () => { throw busy; }), { ok: false, issue: { kind: 'unreadable', runId: ID, cause: busy } });
  });
});

describe('préambule commun des gestes', () => {
  for (const [name, call] of [
    ['decide', (api: ReturnType<typeof gestures>['api'], id: string) => api.decide(id, true)],
    ['accept', (api: ReturnType<typeof gestures>['api'], id: string) => api.accept(id)],
    ['recette', (api: ReturnType<typeof gestures>['api'], id: string) => api.recette(id, 'done')],
    ['brouillon', (api: ReturnType<typeof gestures>['api'], id: string) => api.brouillon(id, 'relu')],
    ['stop', (api: ReturnType<typeof gestures>['api'], id: string) => api.stop(id)],
  ] as const) {
    it(`${name} : 404 hors forme ou absent, 404 meta disparu, 503 illisible, sans rien écrire`, () => {
      const { api, calls } = gestures([run(ID)]);
      assert.deepEqual(call(api, 'a:b'), { kind: 'not-found' });
      assert.deepEqual(call(api, 'inconnu'), { kind: 'not-found' });
      const gone = gestures([run(ID)], { reread: () => { throw enoent(); } });
      assert.deepEqual(call(gone.api, ID), { kind: 'not-found' });
      const busy = Object.assign(new Error('busy'), { code: 'EPERM' });
      const unreadable = gestures([run(ID)], { reread: () => { throw busy; } });
      assert.deepEqual(call(unreadable.api, ID), { kind: 'unreadable', runId: ID, cause: busy });
      for (const list of [calls, gone.calls, unreadable.calls]) {
        assert.deepEqual([list.decide, list.accept, list.recette, list.brouillon, list.stop], [[], [], [], [], []]);
      }
    });
  }
});

describe('decide', () => {
  it('A_VALIDER avec proposition : refus posé, 200 { id, decision }', () => {
    const { api, calls } = gestures([run(ID, { status: 'A_VALIDER', proposals: [{ tool: 't' }] })]);
    assert.deepEqual(api.decide(ID, true), { kind: 'done', body: { id: ID, decision: { outcome: 'refused', at: 'T' } } });
    assert.deepEqual(calls.decide, [[ID, true]]);
  });

  it('run OK : 409 not-a-valider, rien écrit', () => {
    const { api, calls } = gestures([run(ID)]);
    assert.deepEqual(api.decide(ID, true), {
      kind: 'conflict', body: { error: 'décision impossible', code: 'not-a-valider', reason: 'seul un run A_VALIDER ou A_REPONDRE se décide' },
    });
    assert.deepEqual(calls.decide, []);
  });

  it('validation posée : le refus est refusé (already-decided), l’annulation passe sans checkDecidable', () => {
    const accepted = run(ID, {}, { decision: { outcome: 'accepted', at: '2026-11-24T10:00:00.000Z' } });
    const { api, calls } = gestures([accepted]);
    assert.deepEqual(api.decide(ID, true), {
      kind: 'conflict', body: { error: 'décision impossible', code: 'already-decided', reason: 'la révision est validée : annuler la validation d’abord' },
    });
    assert.deepEqual(api.decide(ID, false), { kind: 'done', body: { id: ID, decision: null } });
    assert.deepEqual(calls.decide, [[ID, false]]);
  });

  it('A_REPONDRE sans question exploitable : no-question ; avec : le refus passe', () => {
    const asked = run(ID, { status: 'A_REPONDRE' });
    assert.equal((gestures([asked]).api.decide(ID, true) as unknown as { body: { code: string } }).body.code, 'no-question');
    const withQuestion = gestures([asked], { questionsOf: () => ({ items: [{ issue: null }] }) as never });
    assert.equal(withQuestion.api.decide(ID, true).kind, 'done');
  });

  it('écriture refusée par le magasin : failed', () => {
    const { api } = gestures([run(ID, { status: 'A_VALIDER', proposals: [{}] })], {
      marks: { decide: () => ({ ok: false, error: 'marks.json illisible' }), accept: () => assert.fail(), recette: () => assert.fail() },
    });
    assert.deepEqual(api.decide(ID, true), { kind: 'failed', error: 'marks.json illisible' });
  });
});

describe('accept', () => {
  it('run qui n’est pas une racine cible : 409 not-a-target', () => {
    const { api, calls } = gestures([run(ID)]);
    assert.deepEqual(api.accept(ID), {
      kind: 'conflict', body: { error: 'validation impossible', code: 'not-a-target', reason: 'ce run n’est pas la cible d’un envoi de questions' },
    });
    assert.deepEqual(calls.accept, []);
  });
});

describe('recette et brouillon', () => {
  it('recette : sans rôle 409 not-a-recette ; ECHEC 409 not-final au POST, l’annulation passe', () => {
    const plain = gestures([run(ID)]);
    assert.equal((plain.api.recette(ID, 'done') as unknown as { body: { code: string } }).body.code, 'not-a-recette');
    const failed = gestures([run(ID, { status: 'ECHEC', action: { provides: 'recette' } })]);
    assert.deepEqual(failed.api.recette(ID, 'classed'), {
      kind: 'conflict', body: { error: 'recette impossible', code: 'not-final', reason: 'la recette ne se marque qu’une fois le run terminé en OK ou PARTIEL' },
    });
    assert.deepEqual(failed.api.recette(ID, null), { kind: 'done', body: { id: ID, recette: null } });
    assert.deepEqual(failed.calls.recette, [[ID, null]]);
  });

  it('brouillon : sans rôle 409 not-a-brouillon ; magasin sans brouillon : failed', () => {
    assert.deepEqual(gestures([run(ID)]).api.brouillon(ID, 'relu'), {
      kind: 'conflict', body: { error: 'brouillon impossible', code: 'not-a-brouillon', reason: 'ce run n’est pas un brouillon (action sans rôle brouillon)' },
    });
    const draft = run(ID, { action: { provides: 'brouillon' } });
    const ok = gestures([draft]);
    assert.deepEqual(ok.api.brouillon(ID, 'relu'), { kind: 'done', body: { id: ID, brouillon: { reluAt: 'T' } } });
    const without = gestures([draft], { marks: { decide: () => assert.fail(), accept: () => assert.fail(), recette: () => assert.fail() } });
    assert.deepEqual(without.api.brouillon(ID, 'relu'), { kind: 'failed', error: 'marque brouillon indisponible' });
  });
});

describe('stop', () => {
  it('run final : 409 { error, status } et run réingéré, aucun stop.request', () => {
    const { api, calls } = gestures([run(ID, { status: 'OK' })]);
    assert.deepEqual(api.stop(ID), { kind: 'conflict', body: { error: 'run déjà terminé', status: 'OK' } });
    assert.deepEqual(calls.ingest, [ID]);
    assert.deepEqual(calls.stop, []);
  });

  it('run d’une autre machine : 409 { error, host }', () => {
    const { api, calls } = gestures([run(ID, { status: 'EN_COURS', host: 'autre-poste-xyz' })]);
    assert.deepEqual(api.stop(ID), { kind: 'conflict', body: { error: 'run d’une autre machine', host: 'autre-poste-xyz' } });
    assert.deepEqual(calls.stop, []);
  });

  it('demande créée, déjà là, dossier disparu ou écriture refusée', () => {
    const live = run(ID, { status: 'EN_COURS' });
    const created = gestures([live]);
    assert.deepEqual(created.api.stop(ID), { kind: 'done', status: 202, body: { id: ID, status: 'requested' } });
    assert.deepEqual(created.calls.ingest, [ID]);
    assert.deepEqual(gestures([live], { requestStop: () => 'exists' }).api.stop(ID), {
      kind: 'done', status: 202, body: { id: ID, status: 'already', message: 'arrêt déjà demandé' },
    });
    assert.deepEqual(gestures([live], { requestStop: () => { throw enoent(); } }).api.stop(ID), { kind: 'not-found' });
    const denied = gestures([live], { requestStop: () => { throw Object.assign(new Error('C:\\secret'), { code: 'EACCES' }); } });
    assert.deepEqual(denied.api.stop(ID), { kind: 'failed', error: `demande d’arrêt impossible : ${ID} (EACCES)` });
  });
});

describe('gatedOutcome : seule traduction d’un LaunchResult en HTTP', () => {
  const refused = { ok: false as const, status: 409 as const, error: 'doublon', runId: 'r1', code: 'duplicate', reason: 'déjà en vol' };

  it('porte pleine : 429 et le message commun, sans refus du CLI', () => {
    assert.deepEqual(gatedOutcome({ busy: true }), { ok: false, refusal: null, reply: { status: 429, body: { error: BUSY_ERROR } } });
    assert.equal(BUSY_ERROR, 'trop de lancements en cours, réessayer dans un instant');
  });

  it('succès : l’id du CLI', () => {
    assert.deepEqual(gatedOutcome({ busy: false, result: { ok: true, id: 'x' } }), { ok: true, id: 'x' });
  });

  it('refus : statut du CLI ; runId seulement sur demande, code sauf s’il est tu, ordre error, runId, code, reason', () => {
    const cli = gatedOutcome({ busy: false, result: refused });
    assert.deepEqual(cli, { ok: false, refusal: refused, reply: { status: 409, body: { error: 'doublon', code: 'duplicate', reason: 'déjà en vol' } } });
    const asRun = gatedOutcome({ busy: false, result: refused }, { runId: true });
    assert.equal(JSON.stringify(asRun.ok ? null : asRun.reply.body), '{"error":"doublon","runId":"r1","code":"duplicate","reason":"déjà en vol"}');
    const quiet = gatedOutcome({ busy: false, result: refused }, { code: false });
    assert.equal(JSON.stringify(quiet.ok ? null : quiet.reply.body), '{"error":"doublon","reason":"déjà en vol"}');
    assert.deepEqual(refusalBody({ ok: false, status: 503, error: 'e' }, { runId: true }), { error: 'e' });
    assert.deepEqual(refusalBody({ ok: false, status: 409, error: 'e', runId: null }, { runId: true }), { error: 'e', runId: null });
  });
});
