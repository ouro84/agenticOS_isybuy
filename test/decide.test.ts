// File « À décider » (#41, ADR-0038, D187, D191, D216 à D218) : classement d'un run, recette en attente, tri. Pur : résumés littéraux.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildDecideQueue, decideKindOf, isRecettePending } from '../src/server/decide.ts';
import type { DecideItem, DecideKind } from '../src/server/decide.ts';
import type { RunSummary } from '../src/server/view.ts';

const run = (over: Partial<RunSummary> = {}): RunSummary => ({
  id: 'r1', legacy: false, actionId: 'a', label: 'A', provider: 'P', runner: 'claude', status: 'OK', cause: null,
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

  it('entrée héritée OK : jamais recette ni révision (pas d’entrée d’index, rien ne la désigne)', () => {
    const legacy = run({ id: 'legacy:x', legacy: true, status: 'OK' });
    assert.equal(decideKindOf(legacy, undefined, isRecettePending({ status: 'OK', legacy: true, recette: true, childrenCount: 0, mark: null, createdAt: legacy.createdAt, stepMarkedAt: [] })), null);
    assert.equal(decideKindOf(legacy, undefined, false), null);
  });

  it('questions toutes traitées (openQuestions 0) : plus de question', () => {
    assert.equal(decideKindOf(waiting(), { openQuestions: 0 }, false), null);
  });
});

describe('isRecettePending', () => {
  const base = {
    status: 'OK' as const, legacy: false, recette: true, childrenCount: 0, mark: null, createdAt: '2026-11-27T10:00:00.000Z', stepMarkedAt: [] as string[],
  };

  it('recette OK ou PARTIEL, sans suite ni marque : en attente', () => {
    assert.equal(isRecettePending(base), true);
    assert.equal(isRecettePending({ ...base, status: 'PARTIEL' }), true);
  });

  it('ECHEC, run sans rôle, hérité : jamais', () => {
    assert.equal(isRecettePending({ ...base, status: 'ECHEC' }), false);
    assert.equal(isRecettePending({ ...base, status: 'A_VALIDER' }), false);
    assert.equal(isRecettePending({ ...base, recette: false }), false);
    assert.equal(isRecettePending({ ...base, legacy: true }), false);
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
    kind, run: run({ id }), decideOn: id, waitingSince, subject: null,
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
    assert.deepEqual(queue.byKind, { question: 2, proposition: 0, revision: 0, recette: 1 });
    assert.deepEqual(queue.items.map((entry) => entry.run.id), ['q2', 'q1', 'r']);
    assert.deepEqual(buildDecideQueue([]), { items: [], total: 0, byKind: { question: 0, proposition: 0, revision: 0, recette: 0 } });
  });
});
