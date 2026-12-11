// Clé `contexte_sujet` (#76, ADR-0044, lot R) : chargement du manifeste, instantané pris au registre, suites.
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { loadRegistry } from '../src/registry/load.ts';
import type { ClaudeAction, RegistryIssue } from '../src/registry/schema.ts';
import { buildContinuation } from '../src/runs/continue.ts';
import { snapshotAction } from '../src/runs/params.ts';

const load = (lines: string[]) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'izy-os-subject-context-'));
  const file = path.join(dir, 'actions.yaml');
  writeFileSync(file, lines.join('\n') + '\n', 'utf8');
  return loadRegistry(file);
};
const action = (id: string, runner: string, ...rest: string[]) => [`  - id: ${id}`, `    label: ${id}`, `    runner: ${runner}`, ...rest.map((line) => `    ${line}`)];
const issueFor = (issues: RegistryIssue[], fragment: string, field?: string): RegistryIssue => {
  const found = issues.find((issue) => issue.message.includes(fragment) && (field === undefined || issue.field === field));
  assert.ok(found, `message attendu « ${fragment} », reçu :\n${JSON.stringify(issues, null, 2)}`);
  assert.ok(found.line > 0, 'une ligne est attendue');
  return found;
};
const SID = '0f8e2c1a-1111-4222-8333-444455556666';

describe('contexte_sujet : manifeste', () => {
  it('accepté sur une action claude', () => {
    const registry = load(['actions:', ...action('a', 'claude', 'prompt: Bonjour', 'contexte_sujet: true')]);
    assert.deepEqual(registry.errors, []);
    assert.deepEqual(registry.warnings, []);
    const loaded = registry.actions[0] as ClaudeAction;
    assert.equal(loaded.subjectContext, true);
  });

  it('false ou absent : aucune clé sur l’action', () => {
    const registry = load([
      'actions:', ...action('a', 'claude', 'prompt: Bonjour', 'contexte_sujet: false'), ...action('b', 'claude', 'prompt: Bonjour'),
    ]);
    assert.deepEqual(registry.errors, []);
    for (const loaded of registry.actions) assert.equal(Object.hasOwn(loaded, 'subjectContext'), false);
  });

  it('permis avec skill (ADR-0045), l’avertissement Write/Edit sans chemin reste', () => {
    const registry = load(['actions:', ...action('a', 'claude', 'skill: product-spec', 'contexte_sujet: true', 'allowedTools: [Read, Write]')]);
    assert.deepEqual(registry.errors, []);
    assert.equal((registry.actions[0] as ClaudeAction).subjectContext, true);
    issueFor(registry.warnings, 'Write sans chemin', 'contexte_sujet');
    const plain = load(['actions:', ...action('b', 'claude', 'skill: product-spec', 'contexte_sujet: true')]);
    assert.deepEqual(plain.errors, []);
    assert.deepEqual(plain.warnings, []);
  });

  it('permis avec skill_file', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'izy-os-subject-context-sf-'));
    writeFileSync(path.join(dir, 'SKILL.md'), '---\nname: x\n---\nCorps.\n');
    const file = path.join(dir, 'actions.yaml');
    writeFileSync(file, ['actions:', ...action('a', 'claude', 'skill_file: SKILL.md', 'contexte_sujet: true')].join('\n') + '\n');
    const registry = loadRegistry(file);
    assert.deepEqual(registry.errors, []);
    assert.equal((registry.actions[0] as ClaudeAction).subjectContext, true);
  });

  it('hors claude : champ inconnu, ignoré', () => {
    const registry = load(['actions:', ...action('s', 'script', 'command: x.ps1', 'contexte_sujet: true')]);
    issueFor(registry.warnings, 'champ inconnu', 'contexte_sujet');
    assert.equal(Object.hasOwn(registry.actions[0] ?? {}, 'subjectContext'), false);
  });

  it('valeur non booléenne refusée', () => {
    for (const value of ['oui', '1', '"true"', '[true]']) {
      const registry = load(['actions:', ...action('a', 'claude', 'prompt: Bonjour', `contexte_sujet: ${value}`)]);
      issueFor(registry.errors, 'booléen', 'contexte_sujet');
      assert.equal(registry.actions.length, 0, value);
    }
  });

  it('avertit avec Write, Edit, MultiEdit ou NotebookEdit sans chemin', () => {
    for (const tool of ['Write', 'Edit', 'MultiEdit', 'NotebookEdit']) {
      const registry = load(['actions:', ...action('a', 'claude', 'prompt: Bonjour', 'contexte_sujet: true', `allowedTools: [Read, ${tool}]`)]);
      assert.deepEqual(registry.errors, [], tool);
      issueFor(registry.warnings, tool, 'contexte_sujet');
      assert.equal(registry.actions.length, 1, tool);
    }
  });

  it('avertit aussi pour une écriture dont le chemin est tout joker, et pour Bash nu', () => {
    for (const rule of ['Edit(**)', 'Edit(*)', 'Write(**)', 'Write(*)', 'Bash']) {
      const registry = load(['actions:', ...action('a', 'claude', 'prompt: Bonjour', 'contexte_sujet: true', `allowedTools: [Read, "${rule}"]`)]);
      assert.deepEqual(registry.errors, [], rule);
      issueFor(registry.warnings, rule, 'contexte_sujet');
      assert.equal(registry.actions.length, 1, rule);
    }
  });

  it('pas d avertissement pour une règle Bash limitée ni pour une écriture à chemin précis', () => {
    for (const rule of ['Bash(git status)', 'Edit(sortie/**)', 'Write(notes/*.md)', 'Read(**)']) {
      const registry = load(['actions:', ...action('a', 'claude', 'prompt: Bonjour', 'contexte_sujet: true', `allowedTools: ["${rule}"]`)]);
      assert.deepEqual(registry.warnings, [], rule);
    }
  });

  it('aucun avertissement avec une écriture limitée à un dossier, ni sans contexte', () => {
    const limited = load(['actions:', ...action('a', 'claude', 'prompt: Bonjour', 'contexte_sujet: true', 'allowedTools: [Read, "Edit(sortie/**)"]')]);
    assert.deepEqual(limited.warnings, []);
    const without = load(['actions:', ...action('a', 'claude', 'prompt: Bonjour', 'allowedTools: [Write]')]);
    assert.deepEqual(without.warnings, []);
  });
});

const claudeAction = (extra: Partial<ClaudeAction> = {}): ClaudeAction => ({
  id: 'a', label: 'A', provider: 'P', runner: 'claude', cwd: tmpdir(), params: [], timeoutMs: 60_000, allowedTools: ['Read'], outputs: [], outputRoots: [],
  prompt: 'Bonjour.', source: { file: 'f', line: 1 }, ...extra,
});

describe('contexte_sujet : instantané', () => {
  it('une action déclarante porte subjectContext: true', () => {
    const snap = snapshotAction(claudeAction({ subjectContext: true }), {}) as ClaudeAction;
    assert.equal(snap.subjectContext, true);
  });

  it('une action skill déclarante : instantané pris, consigne = commande seule (ADR-0045)', () => {
    const snap = snapshotAction(claudeAction({ subjectContext: true, prompt: undefined, skill: 'product-spec', skillArgs: 'IDT-1' }), {}) as ClaudeAction;
    assert.equal(snap.subjectContext, true);
    assert.equal(snap.prompt, '/product-spec IDT-1');
  });

  it('une action non déclarante : instantané identique à l’ancienne sortie, sans la clé', () => {
    const snap = snapshotAction(claudeAction(), {}, new Date(0));
    assert.equal(Object.hasOwn(snap, 'subjectContext'), false);
    assert.deepEqual(snap, { ...claudeAction() });
  });
});

describe('contexte_sujet : suite', () => {
  const parent = (action: Record<string, unknown>) => ({ status: 'A_VALIDER' as const, sessionId: SID, action: action as unknown as ClaudeAction });

  it('reprend le drapeau du registre, jamais celui d’un meta.json de parent', () => {
    const declaring = buildContinuation(parent({ ...claudeAction() }), 'Suite.', claudeAction({ subjectContext: true }));
    assert.equal(declaring.subjectContext, true);
    const forged = buildContinuation(parent({ ...claudeAction(), subjectContext: true }), 'Suite.', claudeAction());
    assert.equal(Object.hasOwn(forged, 'subjectContext'), false, 'parent trafiqué : drapeau perdu');
    const parentFalse = buildContinuation(parent({ ...claudeAction(), subjectContext: true }), 'Suite.', claudeAction({ subjectContext: true }));
    assert.equal(parentFalse.subjectContext, true);
  });

  it('une action sans le champ garde une suite sans la clé', () => {
    const suite = buildContinuation(parent({ ...claudeAction() }), 'Suite.', claudeAction());
    assert.equal(Object.hasOwn(suite, 'subjectContext'), false);
  });
});
