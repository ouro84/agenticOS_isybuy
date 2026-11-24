/// <reference lib="dom" />
// Libellé d'affichage du fournisseur : « iZy OS » pour les actions de l'OS, les autres tels quels.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { providerLabel } from '../web/src/provider.ts';

describe('providerLabel', () => {
  it('affiche iZy OS pour le fournisseur stocké AgenticOS', () => {
    assert.equal(providerLabel('AgenticOS'), 'iZy OS');
  });
  it('laisse les autres fournisseurs et la chaîne vide intacts', () => {
    assert.equal(providerLabel('AgentPO'), 'AgentPO');
    assert.equal(providerLabel('agenticos'), 'agenticos');
    assert.equal(providerLabel(''), '');
  });
});
