// Modèle d'un run (#81, ADR-0042) : liste fermée du choix au lancement et résolution manifeste > fiche > défaut de l'OS.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isModelChoice, MODEL_CHOICES, resolveModel } from '../src/runs/model.ts';
import { continuationCostByModel, differentialCostByModel } from '../src/runs/continue.ts';
import { modelCosts } from '../src/runs/model.ts';
import { normalizeMeta } from '../src/runs/store.ts';

describe('choix de modèle au lancement : liste fermée', () => {
  it('haiku, sonnet, opus, dans cet ordre', () => {
    assert.deepEqual([...MODEL_CHOICES], ['haiku', 'sonnet', 'opus']);
  });

  it('accepte les trois alias, rien d’autre', () => {
    for (const ok of ['haiku', 'sonnet', 'opus']) assert.ok(isModelChoice(ok), ok);
    for (const bad of ['Sonnet', 'claude-opus-5-5', '-x', '', ' sonnet', 'inherit', null, undefined, 1, ['opus']]) {
      assert.ok(!isModelChoice(bad), JSON.stringify(bad));
    }
  });
});

describe('resolveModel : choix, puis manifeste, puis fiche d’agent, puis defaultModel', () => {
  it('sans choix ni modèle ni fiche : defaultModel', () => {
    assert.equal(resolveModel({}, null, 'sonnet'), 'sonnet');
    assert.equal(resolveModel({}, null, 'haiku'), 'haiku');
  });

  it('defaultModel inherit : aucun modèle', () => {
    assert.equal(resolveModel({}, null, 'inherit'), undefined);
  });

  it('model: du manifeste avant defaultModel', () => {
    assert.equal(resolveModel({ model: 'haiku' }, null, 'sonnet'), 'haiku');
  });

  it('fiche d’agent sans model: : aucun modèle, la fiche décide', () => {
    assert.equal(resolveModel({ agent: 'product-agent-refinement' }, null, 'sonnet'), undefined);
    assert.equal(resolveModel({ agent: 'x', model: 'haiku' }, null, 'sonnet'), 'haiku');
  });

  it('le choix au lancement passe avant tout', () => {
    assert.equal(resolveModel({ agent: 'x' }, 'opus', 'sonnet'), 'opus');
    assert.equal(resolveModel({ model: 'haiku' }, 'opus', 'sonnet'), 'opus');
    assert.equal(resolveModel({}, 'haiku', 'inherit'), 'haiku');
  });
});

describe('meta.json : modelChoice relu', () => {
  const base = { id: '20261130-100000-a-1234', actionId: 'a', status: 'OK', createdAt: '2026-11-30T10:00:00.000Z' };

  it('valeur de la liste reprise', () => {
    assert.equal(normalizeMeta({ ...base, modelChoice: 'opus' })?.modelChoice, 'opus');
  });

  it('absente : aucun champ, comme un run lancé sans choix', () => {
    const meta = normalizeMeta(base);
    assert.ok(meta);
    assert.ok(!Object.hasOwn(meta, 'modelChoice'));
  });

  it('hors liste ou trafiquée : null, sans erreur de lecture', () => {
    for (const bad of ['-x', 'claude-opus-5-5', 'Opus', 3, ['opus'], null]) {
      assert.equal(normalizeMeta({ ...base, modelChoice: bad })?.modelChoice, null, JSON.stringify(bad));
    }
  });
});

describe('meta.json : modèle relevé et coût par modèle relus', () => {
  const base = { id: '20261130-100000-a-1234', actionId: 'a', status: 'OK', createdAt: '2026-11-30T10:00:00.000Z' };

  it('modèle de system/init repris s’il a la forme d’un identifiant de modèle ; sinon null', () => {
    assert.equal(normalizeMeta({ ...base, model: 'claude-sonnet-5-5' })?.model, 'claude-sonnet-5-5');
    for (const bad of ['-x', '', 3, 'a b', 'x'.repeat(201)]) assert.equal(normalizeMeta({ ...base, model: bad })?.model, null, JSON.stringify(bad));
    assert.ok(!Object.hasOwn(normalizeMeta(base)!, 'model'), 'absent : aucune clé ajoutée (run de script, run d’avant #81)');
  });

  it('coût par modèle repris tel quel s’il est sain', () => {
    const costByModel = { 'claude-sonnet-5-5': 0.42, 'claude-haiku-5-5': 0 };
    assert.deepEqual(normalizeMeta({ ...base, costByModel })?.costByModel, costByModel);
    assert.ok(!Object.hasOwn(normalizeMeta(base)!, 'costByModel'));
  });

  it('coût par modèle trafiqué : null en entier, sans erreur de lecture', () => {
    const many = Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`m${i}`, 0.1]));
    for (const bad of [{ '-x': 1 }, { a: -1 }, { a: Number.NaN }, { a: '1' }, [], 'x', many]) {
      assert.equal(normalizeMeta({ ...base, costByModel: bad })?.costByModel, null, JSON.stringify(bad));
    }
  });
});

describe('modelCosts et differentialCostByModel : coût par modèle d’un run et d’une suite', () => {
  it('modelCosts lit costUSD de chaque modèle de result.modelUsage', () => {
    assert.deepEqual(modelCosts({ 'claude-sonnet-5-5': { costUSD: 0.42, inputTokens: 1 }, 'claude-haiku-5-5': { costUSD: 0.03 } }),
      { 'claude-sonnet-5-5': 0.42, 'claude-haiku-5-5': 0.03 });
  });

  it('modelCosts : absent, vide ou mal formé → null ; entrée sans coût lisible ignorée', () => {
    for (const bad of [undefined, null, {}, [], 'x', { a: { costUSD: 'x' } }, { '-x': { costUSD: 1 } }]) {
      assert.equal(modelCosts(bad), null, JSON.stringify(bad));
    }
    assert.deepEqual(modelCosts({ a: { costUSD: 1 }, b: {} }), { a: 1 });
  });

  it('suite : coût rapporté moins celui du parent, modèle par modèle', () => {
    assert.deepEqual(differentialCostByModel({ a: 1.5, b: 0.2 }, { a: 1.0 }), { a: 0.5, b: 0.2 });
  });

  it('suite : un modèle dont le coût baisse garde la valeur rapportée', () => {
    assert.deepEqual(differentialCostByModel({ a: 0.5 }, { a: 1.0 }), { a: 0.5 });
  });

  it('suite d’un parent d’avant #81 (coût connu, sans coût par modèle) : null, jamais le cumul de la session', () => {
    const reported = { 'claude-opus-5-5': 1.5 };
    assert.equal(continuationCostByModel(reported, { costUsd: 1.0, reportedCostUsd: 1.0, costByModel: null, reportedCostByModel: null }), null);
    assert.deepEqual(continuationCostByModel(reported, { costUsd: 1.0, reportedCostUsd: 1.0, reportedCostByModel: { 'claude-opus-5-5': 1.0 } }), { 'claude-opus-5-5': 0.5 });
    assert.deepEqual(continuationCostByModel(reported, { costUsd: null, reportedCostUsd: null }), reported, 'parent sans coût connu : rapporté');
    assert.deepEqual(continuationCostByModel(reported, null), reported, 'parent illisible : rapporté');
    assert.equal(continuationCostByModel(null, null), null);
  });

  it('suite : sans coût rapporté → null ; parent inconnu → coût rapporté', () => {
    assert.equal(differentialCostByModel(null, { a: 1 }), null);
    assert.deepEqual(differentialCostByModel({ a: 1 }, null), { a: 1 });
  });
});
