// File « À décider » (#41, ADR-0038, D187, D191, D216 à D218) : classement d'un run, recette en attente, tri. Pur : résumés littéraux.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildDecideQueue, decideKindOf, echeanceOf, isRecettePending } from '../src/server/decide.ts';
import type { DecideItem, DecideKind } from '../src/server/decide.ts';
import type { RunSummary } from '../src/server/view.ts';

const run = (over: Partial<RunSummary> = {}): RunSummary => ({
  id: 'r1', actionId: 'a', label: 'A', provider: 'P', runner: 'claude', status: 'OK', cause: null,
  createdAt: '2026-11-27T10:00:00.000Z', startedAt: null, endedAt: null, durationMs: null, costUsd: null, sessionId: null,
  parentRunId: null, readAt: null, hasTranscript: false, outputsCount: 0, ...over,
} as RunSummary);

const waiting = (over: Partial<RunSummary> = {}) => run({ status: 'A_REPONDRE', questionsCount: 2, ...over });

describe('decideKindOf', () => {
  it('une question, une proposition, une révision, une recette, chacune dans son groupe', () => {
    assert.equal(decideKindOf(waiting(), undefined, false), 'question');
    assert.equal(decideKindOf(run({ status: 'A_VALIDER', proposalsCount: 1 }), undefined, false), 'proposition');
    assert.equal(decideKindOf(run(), { targetPending: true }, false), 'revision');
    assert.equal(decideKindOf(run(), undefined, true), 'recette');
  });

  it('A_VALIDER refusé, A_REPONDRE classé, run avec suite, verrouillé, to-do silencieuse : absents', () => {
    const decision = { outcome: 'refused', at: '2026-11-27T11:00:00.000Z' } as RunSummary['decision'];
    assert.equal(decideKindOf(run({ status: 'A_VALIDER', proposalsCount: 1, decision }), undefined, false), null);
    assert.equal(decideKindOf(waiting({ decision }), undefined, false), null);
    assert.equal(decideKindOf(waiting({ childrenCount: 1 }), undefined, false), null);
    assert.equal(decideKindOf(waiting(), { locked: true }, false), null);
    assert.equal(decideKindOf(waiting({ quietTodo: true }), undefined, false), null);
    assert.equal(decideKindOf(run({ quietTodo: true }), undefined, true), null);
  });

  it('une question lue reste à décider ; une recette lue aussi (la lecture ne compte pas)', () => {
    assert.equal(decideKindOf(waiting({ readAt: '2026-11-27T11:00:00.000Z' }), undefined, false), 'question');
    assert.equal(decideKindOf(run({ readAt: '2026-11-27T11:00:00.000Z' }), undefined, true), 'recette');
  });

  it('une question ouverte passe avant une révision ; une révision avant une recette', () => {
    assert.equal(decideKindOf(waiting(), { targetPending: true }, true), 'question');
    assert.equal(decideKindOf(run(), { targetPending: true }, true), 'revision');
  });

  it('questions toutes traitées (openQuestions 0) : plus de question', () => {
    assert.equal(decideKindOf(waiting(), { openQuestions: 0 }, false), null);
  });
});

describe('isRecettePending', () => {
  const base = {
    status: 'OK' as const, recette: true, childrenCount: 0, mark: null, createdAt: '2026-11-27T10:00:00.000Z', stepMarkedAt: [] as string[],
  };

  it('recette OK ou PARTIEL, sans suite ni marque : en attente', () => {
    assert.equal(isRecettePending(base), true);
    assert.equal(isRecettePending({ ...base, status: 'PARTIEL' }), true);
  });

  it('ECHEC, run sans rôle : jamais', () => {
    assert.equal(isRecettePending({ ...base, status: 'ECHEC' }), false);
    assert.equal(isRecettePending({ ...base, status: 'A_VALIDER' }), false);
    assert.equal(isRecettePending({ ...base, recette: false }), false);
  });

  it('une suite sort la recette (D217) ; sa suite finie OK ou PARTIEL, sans suite, y entre', () => {
    assert.equal(isRecettePending({ ...base, childrenCount: 1 }), false);
    assert.equal(isRecettePending({ ...base, status: 'PARTIEL', childrenCount: 0 }), true);
  });

  it('marque doneAt ou classedAt : absente ; marque mal formée (null) : présente', () => {
    assert.equal(isRecettePending({ ...base, mark: { doneAt: '2026-11-27T12:00:00.000Z' } }), false);
    assert.equal(isRecettePending({ ...base, mark: { classedAt: '2026-11-27T12:00:00.000Z' } }), false);
    assert.equal(isRecettePending({ ...base, mark: null }), true);
  });

  it('étape fait ou sans-objet après le run : absente ; avant ou à la même date : présente (D218)', () => {
    assert.equal(isRecettePending({ ...base, stepMarkedAt: ['2026-11-27T10:00:01.000Z'] }), false);
    assert.equal(isRecettePending({ ...base, stepMarkedAt: ['2026-11-27T09:59:59.000Z'] }), true);
    assert.equal(isRecettePending({ ...base, stepMarkedAt: ['2026-11-27T10:00:00.000Z'] }), true);
    assert.equal(isRecettePending({ ...base, stepMarkedAt: ['2026-11-27T09:00:00.000Z', '2026-11-27T11:00:00.000Z'] }), false);
  });
});

describe('buildDecideQueue', () => {
  const item = (kind: DecideKind, id: string, waitingSince: string): DecideItem => ({
    kind, run: run({ id }), decideOn: id, waitingSince, subject: null, echeance: null,
  });

  it('un groupe après l’autre dans l’ordre fixé, plus ancien d’abord, puis id', () => {
    const queue = buildDecideQueue([
      item('recette', 'r-recette', '2026-11-27T08:00:00.000Z'),
      item('question', 'q-new', '2026-11-27T10:00:00.000Z'),
      item('revision', 'v1', '2026-11-27T09:00:00.000Z'),
      item('question', 'q-old', '2026-11-27T07:00:00.000Z'),
      item('proposition', 'p-b', '2026-11-27T09:00:00.000Z'),
      item('proposition', 'p-a', '2026-11-27T09:00:00.000Z'),
    ]);
    assert.deepEqual(queue.items.map((entry) => entry.run.id), ['q-old', 'q-new', 'p-a', 'p-b', 'v1', 'r-recette']);
  });

  it('byKind et total ; une date illisible passe en dernier de son groupe', () => {
    const queue = buildDecideQueue([item('question', 'q1', 'n’importe quoi'), item('question', 'q2', '2026-11-27T10:00:00.000Z'), item('recette', 'r', '2026-11-27T10:00:00.000Z')]);
    assert.equal(queue.total, 3);
    assert.deepEqual(queue.byKind, { question: 2, proposition: 0, revision: 0, recette: 1, pieces: 0, brouillon: 0 });
    assert.deepEqual(queue.items.map((entry) => entry.run.id), ['q2', 'q1', 'r']);
    assert.deepEqual(buildDecideQueue([]), { items: [], total: 0, byKind: { question: 0, proposition: 0, revision: 0, recette: 0, pieces: 0, brouillon: 0 } });
  });
});

describe('echeanceOf (#47, D323)', () => {
  const act = { echeance: 'date', params: [{ name: 'date', type: 'string' }] };
  it('valeur du paramètre nommé, si c\'est une vraie date AAAA-MM-JJ', () => {
    assert.equal(echeanceOf(act, { date: '2026-12-08' }), '2026-12-08');
    assert.equal(echeanceOf(act, { date: '2028-02-29' }), '2028-02-29');
  });
  it('null : action absente, sans clé, paramètre absent, format ou calendrier faux, saut de ligne final', () => {
    assert.equal(echeanceOf(undefined, { date: '2026-12-08' }), null);
    assert.equal(echeanceOf({}, { date: '2026-12-08' }), null);
    assert.equal(echeanceOf(act, {}), null);
    assert.equal(echeanceOf(act, undefined), null);
    for (const bad of ['2026-02-30', '2027-02-29', '2026-13-01', '2026-00-10', '2026-12-8', '8/12/2026', '2026-12-08\n', ' 2026-12-08', '2026-12-08T10:00', '']) {
      assert.equal(echeanceOf(act, { date: bad }), null, JSON.stringify(bad));
    }
    assert.equal(echeanceOf(act, { date: 20261208 as unknown as string }), null);
  });
});

describe('buildDecideQueue : échéances du groupe brouillon (D324)', () => {
  const today = '2026-12-03';
  const item = (id: string, echeance: string | null, waitingSince = '2026-11-27T10:00:00.000Z', kind: DecideKind = 'brouillon'): DecideItem => ({
    kind, run: run({ id }), decideOn: id, waitingSince, subject: null, echeance,
  });
  const order = (items: DecideItem[]) => buildDecideQueue(items, today).items.map((entry) => entry.run.id);

  it('à venir (plus proche d\'abord), puis sans échéance (plus ancien d\'abord), puis passées (plus ancienne d\'abord)', () => {
    assert.deepEqual(order([
      item('passee-recente', '2026-12-02'), item('sans-recent', null, '2026-11-29T10:00:00.000Z'), item('futur-loin', '2026-12-20'),
      item('passee-ancienne', '2026-11-30'), item('jour', '2026-12-03'), item('sans-ancien', null, '2026-11-27T10:00:00.000Z'), item('futur-proche', '2026-12-04'),
    ]), ['jour', 'futur-proche', 'futur-loin', 'sans-ancien', 'sans-recent', 'passee-ancienne', 'passee-recente']);
  });
  it('mêmes échéances : attente puis id', () => {
    assert.deepEqual(order([item('b', '2026-12-05', '2026-11-27T10:00:00.000Z'), item('a', '2026-12-05', '2026-11-27T10:00:00.000Z'), item('c', '2026-12-05', '2026-11-26T10:00:00.000Z')]), ['c', 'a', 'b']);
  });
  it('les autres groupes gardent leur tri, échéance ignorée ; l\'ordre des groupes ne change pas', () => {
    assert.deepEqual(order([
      item('b1', '2026-12-04', '2026-11-27T10:00:00.000Z', 'brouillon'), item('r-tard', '2026-12-01', '2026-11-28T10:00:00.000Z', 'recette'),
      item('r-tot', '2026-12-30', '2026-11-27T10:00:00.000Z', 'recette'), item('q', null, '2026-11-30T10:00:00.000Z', 'question'),
    ]), ['q', 'r-tot', 'r-tard', 'b1']);
  });
  it('jour local par défaut : l\'échéance du jour même n\'est pas passée', () => {
    const d = new Date();
    const local = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const queue = buildDecideQueue([item('sans', null), item('aujourdhui', local)]);
    assert.deepEqual(queue.items.map((entry) => entry.run.id), ['aujourdhui', 'sans']);
  });
});
