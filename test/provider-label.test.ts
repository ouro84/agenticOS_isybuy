/// <reference lib="dom" />
// Libellé d'affichage du fournisseur : « iZy OS » pour les actions de l'OS, les autres tels quels.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { providerLabel } from '../web/src/provider.ts';

describe('providerLabel', () => {
  it('affiche iZy OS pour le fournisseur stocké izy-os', () => {
    assert.equal(providerLabel('izy-os'), 'iZy OS');
  });
  it('affiche iZy OS pour l’ancienne valeur stockée AgenticOS (runs d’avant #51, D485)', () => {
    assert.equal(providerLabel('AgenticOS'), 'iZy OS');
  });
  it('laisse les autres fournisseurs et la chaîne vide intacts', () => {
    assert.equal(providerLabel('AgentPO'), 'AgentPO');
    assert.equal(providerLabel('agenticos'), 'agenticos');
    assert.equal(providerLabel('Izy-OS'), 'Izy-OS');
    assert.equal(providerLabel(''), '');
  });
});
