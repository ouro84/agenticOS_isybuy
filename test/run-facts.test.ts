// Faits du run projetés (ADR-0060) : `runFactsOf` sur le meta normalisé, et `RunDetail.facts` servi par `runDetail`.
// Chaque fait garde le sens qu'il avait quand le front le lisait dans `meta`.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isRunIdShape, RUN_ID_PATTERN, SUBJECT_ID_PATTERN } from '../src/contract/ids.ts';
import { runFactsOf } from '../src/contract/run-facts.ts';
import type { IndexedRun } from '../src/server/index.ts';
import { runDetail } from '../src/server/view.ts';
import { normalizeMeta } from '../src/runs/store.ts';

const FP = 'a'.repeat(64);

function raw(patch: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    schemaVersion: 1, id: '20261207-100000-cible-0001', actionId: 'cible', provider: 'AgentPO', runner: 'claude', status: 'OK',
    createdAt: '2026-12-07T10:00:00.000Z', startedAt: '2026-12-07T10:00:01.000Z', endedAt: '2026-12-07T10:05:00.000Z',
    params: { ticket: 'IDT-19681', vide: '', nombre: 3, questions: 'x'.repeat(5900) },
    action: {
      id: 'cible', label: 'Cible', timeoutMs: 2_700_000, model: 'haiku',
      params: [{ name: 'ticket', type: 'string' }, { name: 'questions', type: 'questions' }],
    },
    questionsFrom: { runId: '20261207-090000-origine-0001', fingerprint: FP, ids: ['Q-1', 'Q-2'] },
    bootMs: 4_200,
    prepare: { status: 'OK', dir: 'prep', durationMs: 1_500, exitCode: 0, startedAt: '2026-12-07T10:00:00.000Z', endedAt: '2026-12-07T10:00:01.500Z' },
    auto: { geste: 'repondre', niveau: 'automatique', fingerprint: FP, at: '2026-12-07T10:00:00.000Z', ids: ['Q-1'] },
    autoFollowUp: { at: '2026-12-07T10:05:01.000Z', outcome: 'refuse', reason: 'pause' },
    ...patch,
  };
}

const normalized = (patch: Record<string, unknown> = {}) => normalizeMeta(raw(patch))!;

describe('runFactsOf : faits lus sur le meta normalisé', () => {
  it('délai, modèle demandé, démarrage, préparation', () => {
    const facts = runFactsOf(normalized());
    assert.equal(facts.timeoutMs, 2_700_000);
    assert.equal(facts.requestedModel, 'haiku');
    assert.equal(facts.bootMs, 4_200);
    assert.deepEqual(facts.prepare, { status: 'OK', durationMs: 1_500, exitCode: 0 });
  });

  it('paramètres affichés : non vides, en texte, le paramètre questions résumé ; valeurs texte à part', () => {
    const facts = runFactsOf(normalized());
    assert.deepEqual(facts.params.map((param) => param.name), ['ticket', 'nombre', 'questions']);
    assert.deepEqual(facts.params[1], { name: 'nombre', value: '3' });
    assert.match(facts.params[2]!.value, /^2 questions de 20261207-090000-origine-0001 \(5,[78] Ko\)$/);
    assert.deepEqual(facts.paramValues, { ticket: 'IDT-19681', vide: '' }, 'le texte du paramètre questions ne repart pas');
    assert.equal(facts.questionsParam, 'questions');
    assert.deepEqual(facts.sentQuestionIds, ['Q-1', 'Q-2']);
  });

  it('valeurs texte : sans paramètre questions déclaré, toutes les chaînes restent', () => {
    const facts = runFactsOf(normalized({ action: { id: 'cible', params: [{ name: 'ticket', type: 'string' }] } }));
    assert.deepEqual(facts.paramValues, { ticket: 'IDT-19681', vide: '', questions: 'x'.repeat(5900) });
  });

  it('geste automatique et sa suite, revérifiés', () => {
    const facts = runFactsOf(normalized());
    assert.deepEqual(facts.auto, { geste: 'repondre', at: '2026-12-07T10:00:00.000Z', ids: ['Q-1'] });
    assert.deepEqual(facts.autoFollowUp, { at: '2026-12-07T10:05:01.000Z', outcome: 'refuse', reason: 'pause' });
  });

  it('meta forgé : chaque fait retombe à null ou vide, sans lever', () => {
    const facts = runFactsOf(normalized({
      action: 'pas un objet', params: ['a'], bootMs: -1, prepare: { status: 3 }, questionsFrom: { ids: [1] },
      auto: { geste: 'repondre', niveau: 'manuel' }, autoFollowUp: { outcome: 'ailleurs' },
    }));
    assert.deepEqual(facts, {
      timeoutMs: null, requestedModel: null, bootMs: null, params: [], paramValues: {}, questionsParam: null, sentQuestionIds: null,
      prepare: null, auto: null, autoFollowUp: null,
    });
    assert.deepEqual(runFactsOf(null).params, []);
  });

  it('un run sans ces champs : aucun fait inventé', () => {
    const minimal = normalizeMeta({ id: 'r', actionId: 'a', status: 'OK', createdAt: '2026-12-07T10:00:00.000Z' })!;
    const facts = runFactsOf(minimal);
    assert.equal(facts.timeoutMs, null, 'instantané par défaut : timeoutMs 0, donc aucun délai');
    assert.equal(facts.bootMs, null);
    assert.equal(facts.prepare, null);
    assert.deepEqual(facts.params, []);
  });
});

describe('runDetail : les faits partent avec le détail, calculés sur le meta de l’index', () => {
  it('facts égal à runFactsOf du meta normalisé ; meta reste servi pour les tests de l’API', () => {
    const meta = normalized();
    const entry = {
      folder: meta.id, meta, marks: { readAt: null }, hasTranscript: false, transcriptSize: null,
      metaStat: { mtimeMs: 0, size: 0 }, marksStat: null, reportCache: null,
    } as IndexedRun;
    const detail = runDetail(entry, null);
    assert.deepEqual(detail.facts, runFactsOf(meta));
    assert.ok(detail.meta !== undefined && detail.meta !== null);
    assert.equal(JSON.parse(JSON.stringify(detail)).facts.timeoutMs, 2_700_000);
  });
});

describe('motifs d’identifiants partagés', () => {
  it('id de sujet', () => {
    assert.ok(SUBJECT_ID_PATTERN.test('cadrage-1'));
    for (const bad of ['-x', 'Cadrage', 'a'.repeat(65), '']) assert.ok(!SUBJECT_ID_PATTERN.test(bad), bad);
  });

  it('id de run : nom de dossier seul, sans `..`', () => {
    assert.ok(isRunIdShape('20261207-100000-cible-0001'));
    assert.ok(RUN_ID_PATTERN.test('a..b') && !isRunIdShape('a..b'));
    for (const bad of ['', '.cache', 'a/b', 'a\\b', 'c:x', 'a\nb', 'x'.repeat(201)]) assert.ok(!isRunIdShape(bad), JSON.stringify(bad));
    assert.ok(isRunIdShape('x'.repeat(200)));
  });
});
