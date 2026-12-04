// Rôle `fournit: releves` et valeur `contexte_sujets: suivis` (#159, ADR-0057) : chargement du manifeste, éligibilité cloud,
// instantané. Une action sans ces clés reste identique.
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { cloudProblem } from '../src/cloud/eligibility.ts';
import { loadRegistry } from '../src/registry/load.ts';
import type { ClaudeAction, RegistryIssue } from '../src/registry/schema.ts';
import { buildContinuation } from '../src/runs/continue.ts';
import { snapshotAction } from '../src/runs/params.ts';

const load = (lines: string[]) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'agenticos-releves-registry-'));
  const file = path.join(dir, 'actions.yaml');
  writeFileSync(file, lines.join('\n') + '\n', 'utf8');
  return loadRegistry(file);
};
const action = (id: string, ...rest: string[]) => [`  - id: ${id}`, `    label: ${id}`, '    runner: claude', ...rest.map((line) => `    ${line}`)];
const issueFor = (issues: RegistryIssue[], fragment: string): RegistryIssue => {
  const found = issues.find((issue) => issue.message.includes(fragment));
  assert.ok(found, `message attendu « ${fragment} », reçu :\n${JSON.stringify(issues, null, 2)}`);
  assert.ok(found.line > 0);
  return found;
};

describe('fournit: releves', () => {
  it('accepté avec contexte_sujets: suivis ; porte les deux drapeaux', () => {
    const registry = load(['actions:', ...action('suivi', 'prompt: Relève.', 'fournit: releves', 'contexte_sujets: suivis')]);
    assert.deepEqual(registry.errors, []);
    const loaded = registry.actions[0] as ClaudeAction;
    assert.equal(loaded.provides, 'releves');
    assert.equal(loaded.activeSubjectsContext, true);
    assert.equal(loaded.followupSubjectsContext, true);
    assert.equal((snapshotAction(loaded, {}) as ClaudeAction).followupSubjectsContext, true);
  });
  it('sans contexte_sujets: suivis ou avec actifs : erreur de chargement avec ligne', () => {
    const none = load(['actions:', ...action('suivi', 'prompt: Relève.', 'fournit: releves')]);
    issueFor(none.errors, 'contexte_sujets: suivis');
    assert.equal(none.actions.length, 0);
    const actifs = load(['actions:', ...action('suivi', 'prompt: Relève.', 'fournit: releves', 'contexte_sujets: actifs')]);
    issueFor(actifs.errors, 'contexte_sujets: suivis');
  });
  it('une seule action par registre', () => {
    const registry = load(['actions:', ...action('un', 'prompt: A.', 'fournit: releves', 'contexte_sujets: suivis'), ...action('deux', 'prompt: B.', 'fournit: releves', 'contexte_sujets: suivis')]);
    issueFor(registry.errors, 'déjà fourni par un');
    assert.deepEqual(registry.actions.map((a) => a.id), ['un']);
  });
  it('actifs seul : pas de drapeau suivis ; valeur inconnue refusée', () => {
    const registry = load(['actions:', ...action('a', 'prompt: Bonjour', 'contexte_sujets: actifs')]);
    assert.equal(Object.hasOwn(registry.actions[0], 'followupSubjectsContext'), false);
    issueFor(load(['actions:', ...action('a', 'prompt: Bonjour', 'contexte_sujets: tous')]).errors, 'valeurs permises : actifs, suivis');
  });
  it('refusé au cloud avec une raison', () => {
    const loaded = load(['actions:', ...action('suivi', 'prompt: Relève.', 'fournit: releves', 'contexte_sujets: suivis', 'mcp: claudeai', 'allowedTools: [mcp__claude_ai_X__y]')]).actions[0] as ClaudeAction;
    assert.match(cloudProblem(loaded) ?? '', /fournit: releves/);
  });
  it('suite : drapeau repris du registre, jamais du parent', () => {
    const base = { id: 'a', label: 'A', provider: 'P', runner: 'claude', cwd: tmpdir(), params: [], timeoutMs: 1, allowedTools: ['Read'], outputs: [], prompt: 'x', source: { file: 'f', line: 1 } } as unknown as ClaudeAction;
    const sid = '0f8e2c1a-1111-4222-8333-444455556666';
    const forged = buildContinuation({ status: 'A_VALIDER', sessionId: sid, action: { ...base, followupSubjectsContext: true } as ClaudeAction }, 'Suite.', base);
    assert.equal(Object.hasOwn(forged, 'followupSubjectsContext'), false);
    const declaring = buildContinuation({ status: 'A_VALIDER', sessionId: sid, action: base }, 'Suite.', { ...base, followupSubjectsContext: true } as ClaudeAction);
    assert.equal(declaring.followupSubjectsContext, true);
  });
});
