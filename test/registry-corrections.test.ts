// Clé `corrections` (#43, ADR-0046) : chargement du manifeste, instantané pris au registre, retrait dans les suites.
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { loadRegistry } from '../src/registry/load.ts';
import type { ClaudeAction, ClaudeSnapshot } from '../src/registry/schema.ts';
import { buildContinuation } from '../src/runs/continue.ts';
import { snapshotAction } from '../src/runs/params.ts';
import type { RunMeta } from '../src/runs/store.ts';

const load = (lines: string[]) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'agenticos-corrections-registry-'));
  const file = path.join(dir, 'actions.yaml');
  writeFileSync(file, lines.join('\n') + '\n', 'utf8');
  return loadRegistry(file);
};
const action = (id: string, runner: string, ...rest: string[]) => [`  - id: ${id}`, `    label: ${id}`, `    runner: ${runner}`, ...rest.map((line) => `    ${line}`)];
const one = (...rest: string[]) => load(['actions:', ...action('a', 'claude', 'prompt: Bonjour', ...rest)]);

describe('corrections : manifeste', () => {
  it('true : défauts 5, 3, 30', () => {
    const registry = one('corrections: true');
    assert.deepEqual(registry.errors, []);
    assert.deepEqual((registry.actions[0] as ClaudeAction).corrections, { count: 5, approved: 3, days: 30 });
  });

  it('objet : clés facultatives, défaut pour une clé absente', () => {
    const registry = one('corrections: { nombre: 8, jours: 60 }');
    assert.deepEqual(registry.errors, []);
    assert.deepEqual((registry.actions[0] as ClaudeAction).corrections, { count: 8, approved: 3, days: 60 });
    const zero = one('corrections: { tel_quel: 0 }');
    assert.deepEqual((zero.actions[0] as ClaudeAction).corrections, { count: 5, approved: 0, days: 30 });
  });

  it('false, null ou absent : aucune clé', () => {
    for (const line of ['corrections: false', 'corrections: null', 'description: x']) {
      const registry = one(line);
      assert.equal(Object.hasOwn(registry.actions[0] ?? {}, 'corrections'), false, line);
    }
  });

  it('formes refusées : chaîne, nombre, liste, clé inconnue, hors bornes, non entier', () => {
    for (const line of [
      'corrections: oui', 'corrections: 5', 'corrections: [5]', 'corrections: {}', 'corrections: { nombre: 5, max: 3 }',
      'corrections: { nombre: 0 }', 'corrections: { nombre: 21 }', 'corrections: { tel_quel: 11 }', 'corrections: { tel_quel: -1 }',
      'corrections: { jours: 6 }', 'corrections: { jours: 91 }', 'corrections: { nombre: 2.5 }', 'corrections: { nombre: "5" }',
    ]) {
      const registry = one(line);
      assert.ok(registry.errors.some((issue) => issue.field === 'corrections' && issue.line > 0), `${line} : ${JSON.stringify(registry.errors)}`);
    }
  });

  it('permise avec skill ; refusée sur une action script', () => {
    const skill = load(['actions:', ...action('a', 'claude', 'skill: product-spec', 'corrections: true')]);
    assert.deepEqual(skill.errors, []);
    assert.ok((skill.actions[0] as ClaudeAction).corrections);
    const script = load(['actions:', ...action('s', 'script', 'command: x.ps1', 'corrections: true')]);
    assert.ok(script.errors.length > 0);
  });
});

describe('corrections : instantané et suites', () => {
  it('snapshotAction garde la règle du registre', () => {
    const loaded = one('corrections: { nombre: 7 }').actions[0] as ClaudeAction;
    const snapshot = snapshotAction(loaded, {}) as ClaudeSnapshot;
    assert.deepEqual(snapshot.corrections, { count: 7, approved: 3, days: 30 });
  });

  it('buildContinuation la retire, même si le registre et le parent la portent', () => {
    const registryAction = one('corrections: true').actions[0] as ClaudeAction;
    const parent = {
      id: '20261201-200000-a-0001', actionId: 'a', status: 'OK', sessionId: '11111111-2222-4333-8444-555555555555', rootRunId: null,
      action: { ...snapshotAction(registryAction, {}), corrections: { count: 20, approved: 10, days: 90 } },
    } as unknown as RunMeta;
    const next = buildContinuation(parent, 'Précise.', registryAction, [], { isDirectory: () => true });
    assert.equal(Object.hasOwn(next, 'corrections'), false);
  });
});
