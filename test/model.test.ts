// Modèle d'un run (#81, ADR-0042) : liste fermée du choix au lancement et résolution manifeste > fiche > défaut de l'OS.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isModelChoice, MODEL_CHOICES } from '../src/runs/model.ts';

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
