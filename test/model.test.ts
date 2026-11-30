// Modèle d'un run (#81, ADR-0042) : liste fermée du choix au lancement et résolution manifeste > fiche > défaut de l'OS.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isModelChoice, MODEL_CHOICES, resolveModel } from '../src/runs/model.ts';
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

