// Fournisseur des actions de l'OS : `izy-os` écrit, ancienne valeur `AgenticOS` reconnue à la relecture (#51, D485).

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { autoReadReason } from '../src/runs/autoread.ts';
import { isOsProvider, LEGACY_OS_PROVIDER, OS_PROVIDER } from '../src/registry/provider.ts';
import { normalizeMeta } from '../src/runs/store.ts';
import { parseMarkFilter } from '../src/runs/export.ts';
import { parseFilters } from '../web/src/filters.ts';
import { parseActionFilters } from '../web/src/actionsModel.ts';

const meta = (provider: unknown): Record<string, unknown> => ({
  id: '20261201-100000-sante-aaaa', actionId: 'sante', provider, status: 'OK', createdAt: '2026-12-01T10:00:00.000Z',
});

describe('fournisseur de l’OS (#51, D485)', () => {
  it('écrit izy-os et reconnaît AgenticOS', () => {
    assert.equal(OS_PROVIDER, 'izy-os');
    assert.equal(LEGACY_OS_PROVIDER, 'AgenticOS');
    assert.equal(isOsProvider('izy-os'), true);
    assert.equal(isOsProvider('AgenticOS'), true);
    for (const other of ['AgentPO', 'agenticos', 'iZy OS', '', null, 42]) assert.equal(isOsProvider(other), false, String(other));
  });

  it('relit un ancien meta.json sous le fournisseur izy-os, sans toucher aux autres', () => {
    assert.equal(normalizeMeta(meta('AgenticOS'))!.provider, 'izy-os');
    assert.equal(normalizeMeta(meta('izy-os'))!.provider, 'izy-os');
    assert.equal(normalizeMeta(meta('AgentPO'))!.provider, 'AgentPO');
  });

  it('lit d’office un run de maintenance d’avant le renommage', () => {
    const action = { provides: undefined, declenche: undefined };
    assert.equal(autoReadReason({ action, provider: 'AgenticOS', status: 'OK' }), 'maintenance');
    assert.equal(autoReadReason({ action, provider: 'AgenticOS', status: 'PANNE' }), null);
  });

  it('lit un filtre de fournisseur AgenticOS (lien ou préférence d’avant) comme izy-os', () => {
    assert.deepEqual(parseMarkFilter(undefined, 'AgenticOS'), { provider: 'izy-os' });
    assert.deepEqual(parseMarkFilter(undefined, 'AgentPO'), { provider: 'AgentPO' });
    assert.equal(parseFilters('?provider=AgenticOS').provider, 'izy-os');
    assert.equal(parseFilters('?provider=AgentPO').provider, 'AgentPO');
    assert.equal(parseActionFilters('?provider=AgenticOS').provider, 'izy-os');
    assert.equal(parseActionFilters('?provider=agenticos').provider, 'agenticos');
  });
});
