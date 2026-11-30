/// <reference lib="dom" />
// Ces tests importent du code de web/src, écrit pour le navigateur : la directive donne au `tsc` racine (sans lib DOM) les types qu’il attend.
// Modèle à l'écran (#81, ADR-0042) : nom court, options du sélecteur au lancement, détail du coût par modèle.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { costByModelLines, modelLabel, modelOptions, runModelLabel } from '../web/src/modelLabel.ts';

const NBSP = ' ';

describe('modelLabel : nom court d’un modèle', () => {
  it('identifiant complet → famille et version', () => {
    assert.equal(modelLabel('claude-sonnet-5-5'), 'Sonnet 5.5');
    assert.equal(modelLabel('claude-opus-5-5'), 'Opus 5.5');
    assert.equal(modelLabel('claude-haiku-5-5'), 'Haiku 5.5');
    assert.equal(modelLabel('claude-opus-4-1-20250805'), 'Opus 4.1');
    assert.equal(modelLabel('claude-sonnet-4'), 'Sonnet 4');
    assert.equal(modelLabel('claude-opus-5-5[1m]'), 'Opus 5.5');
  });

  it('alias → famille seule ; inconnu → tel quel', () => {
    assert.equal(modelLabel('opus'), 'Opus');
    assert.equal(modelLabel('haiku'), 'Haiku');
    assert.equal(modelLabel('test-model'), 'test-model');
    assert.equal(modelLabel('claude-3-5-sonnet-20241022'), 'claude-3-5-sonnet-20241022');
  });
});

describe('modelOptions : sélecteur « Modèle » au lancement', () => {
  it('défaut nommé par un alias : défaut en tête, puis les deux autres alias', () => {
    assert.deepEqual(modelOptions({ kind: 'named', name: 'sonnet' }), [
      { value: null, label: 'Sonnet', note: 'défaut' },
      { value: 'haiku', label: 'Haiku', note: null },
      { value: 'opus', label: 'Opus', note: null },
    ]);
  });

  it('défaut hors alias, fiche d’agent ou Claude Code : défaut en tête, puis les trois alias', () => {
    const tail = [
      { value: 'haiku', label: 'Haiku', note: null },
      { value: 'sonnet', label: 'Sonnet', note: null },
      { value: 'opus', label: 'Opus', note: null },
    ];
    assert.deepEqual(modelOptions({ kind: 'named', name: 'claude-opus-5-5' }), [{ value: null, label: 'Opus 5.5', note: 'défaut' }, ...tail]);
    assert.deepEqual(modelOptions({ kind: 'agent' }), [{ value: null, label: 'Fiche d’agent', note: 'défaut' }, ...tail]);
    assert.deepEqual(modelOptions({ kind: 'claude-code' }), [{ value: null, label: 'Claude Code', note: 'défaut' }, ...tail]);
  });

  it('sans modelDefault (ancien serveur, action non claude) : aucune option', () => {
    assert.deepEqual(modelOptions(null), []);
    assert.deepEqual(modelOptions(undefined), []);
  });
});

describe('runModelLabel et costByModelLines : modèle et coût d’un run', () => {
  it('modèle relevé d’abord, sinon celui de l’instantané, sinon null', () => {
    assert.equal(runModelLabel('claude-sonnet-5-5', { action: { model: 'opus' } }), 'Sonnet 5.5');
    assert.equal(runModelLabel(null, { action: { model: 'opus' } }), 'Opus');
    assert.equal(runModelLabel(undefined, null), null);
  });

  it('détail par modèle à partir de deux modèles, du plus cher au moins cher', () => {
    assert.deepEqual(costByModelLines({ 'claude-haiku-5-5': 0.03, 'claude-sonnet-5-5': 0.42 }), [
      `Sonnet 5.5${NBSP}: 0,42${NBSP}$`,
      `Haiku 5.5${NBSP}: 0,03${NBSP}$`,
    ]);
    assert.deepEqual(costByModelLines({ 'claude-sonnet-5-5': 0.42 }), []);
    assert.deepEqual(costByModelLines(null), []);
    assert.deepEqual(costByModelLines(undefined), []);
  });
});
