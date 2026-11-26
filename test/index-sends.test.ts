// Liens d'envoi de l'index (#30, ADR-0031) : origine → cibles reconstruites au démarrage, cible = racine qui déclare un paramètre
// `questions`, questionsFrom mal formé ignoré avec une erreur, événement `updated` sur l'origine.
import assert from 'node:assert/strict';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { after, afterEach, beforeEach, describe, it } from 'node:test';
import { RunIndex, declaresQuestions, sendOriginOf } from '../src/server/index.ts';
import { buildInbox, runSummary } from '../src/server/view.ts';
import { copyRunsFixture, runMeta } from './fixtures/runs/setup.ts';
import type { RunsFixture } from './fixtures/runs/setup.ts';

const ORIGIN = '20261123-200001-agent-0001';
const TARGET = '20261123-200002-revise-0002';
const FP = 'a'.repeat(64);
// Dates explicites : une cible doit être créée strictement après son origine (M2). Deux `new Date()` de suite tombent
// dans la même milliseconde sur un runner rapide (CI de la PR #87) et la cible serait écartée.
const AT_ORIGIN = { createdAt: '2026-11-23T19:00:01.000Z' };
const AT_TARGET = { createdAt: '2026-11-23T19:00:02.000Z' };
const AT_SUITE = { createdAt: '2026-11-23T19:00:03.000Z' };
const QPARAM = { name: 'retours', type: 'questions', required: true };
const roots: string[] = [];
let fixture: RunsFixture;
let index: RunIndex | null = null;

const write = (id: string, patch: Record<string, unknown> = {}, questionParam = true) => {
  mkdirSync(path.join(fixture.runs, id), { recursive: true });
  const base = runMeta(id, { status: 'OK', pid: null, endedAt: new Date().toISOString(), ...patch }) as { action: Record<string, unknown> };
  if (questionParam) base.action = { ...base.action, params: [QPARAM] };
  writeFileSync(path.join(fixture.runs, id, 'meta.json'), JSON.stringify(base));
};
const start = () => {
  index = new RunIndex({ watch: false });
  index.start();
  return index;
};

beforeEach(() => {
  fixture = copyRunsFixture();
  roots.push(fixture.root);
});
afterEach(() => index?.stop());
after(() => {
  for (const dir of roots) rmSync(dir, { recursive: true, force: true });
});

describe('liens d’envoi', () => {
  it('reconstruits au démarrage ; chainOf rend racine et suites', () => {
    write(ORIGIN, AT_ORIGIN, false);
    write(TARGET, { ...AT_TARGET, questionsFrom: { runId: ORIGIN, fingerprint: FP, ids: ['q1'] } });
    write('20261123-200003-revise-0003', { ...AT_SUITE, parentRunId: TARGET, rootRunId: TARGET });
    const first = start();
    assert.deepEqual(first.targetsOf(ORIGIN).map((run) => run.folder), [TARGET]);
    assert.deepEqual(first.chainOf(TARGET).map((run) => run.folder), [TARGET, '20261123-200003-revise-0003']);
    first.stop();
    assert.deepEqual(start().targetsOf(ORIGIN).map((run) => run.folder), [TARGET]);
  });

  it('M2 : une cible créée avant son origine n’en est pas une (même règle que le CLI)', () => {
    write(ORIGIN, { createdAt: '2026-11-23T10:00:00.000Z' }, false);
    write(TARGET, { createdAt: '2026-11-23T09:00:00.000Z', questionsFrom: { runId: ORIGIN, fingerprint: FP, ids: ['q1'] } });
    const later = '20261123-200004-revise-0004';
    write(later, { createdAt: '2026-11-23T11:00:00.000Z', questionsFrom: { runId: ORIGIN, fingerprint: FP, ids: ['q1'] } });
    assert.deepEqual(start().targetsOf(ORIGIN).map((run) => run.folder), [later]);
  });

  it('une action sans paramètre questions ou une suite n’est pas une cible', () => {
    write(ORIGIN, {}, false);
    write(TARGET, { questionsFrom: { runId: ORIGIN, fingerprint: FP, ids: ['q1'] } }, false);
    write('20261123-200003-revise-0003', { questionsFrom: { runId: ORIGIN, fingerprint: FP, ids: ['q1'] }, parentRunId: TARGET, rootRunId: TARGET });
    assert.deepEqual(start().targetsOf(ORIGIN), []);
    assert.equal(declaresQuestions({ params: 'x' }), false);
    assert.equal(declaresQuestions(null), false);
  });

  it('questionsFrom mal formé : ignoré, erreur d’index nommée, aucune exception', () => {
    write(ORIGIN, {}, false);
    write(TARGET, { questionsFrom: { runId: ORIGIN, fingerprint: 'zz', ids: ['q1'] } });
    const current = start();
    assert.deepEqual(current.targetsOf(ORIGIN), []);
    assert.equal(sendOriginOf(current.get(TARGET)!.meta), null);
    assert.ok(current.errors().some((error) => error.id === `${TARGET}/questionsFrom`));
  });

  it('un run créé après le démarrage est lié, et l’origine reçoit `updated`', () => {
    write(ORIGIN, AT_ORIGIN, false);
    const current = start();
    const updated: string[] = [];
    current.on('updated', (id) => updated.push(id));
    write(TARGET, { ...AT_TARGET, questionsFrom: { runId: ORIGIN, fingerprint: FP, ids: ['q1'] } });
    current.ingest(TARGET);
    assert.deepEqual(current.targetsOf(ORIGIN).map((run) => run.folder), [TARGET]);
    assert.ok(updated.includes(ORIGIN));
  });
});

describe('buildInbox sans drapeaux', () => {
  it('même résultat qu’avant les envois', () => {
    write(ORIGIN, { status: 'PANNE' }, false);
    const summary = runSummary(start().get(ORIGIN)!);
    assert.equal(buildInbox([summary]).total, 1);
    assert.equal(buildInbox([summary], new Map([[ORIGIN, { locked: true }]])).total, 0);
  });
});
