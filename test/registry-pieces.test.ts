// Rôle `fournit: pieces` et clé `contexte_sujets: actifs` (#77, ADR-0053) : chargement du manifeste, instantané pris au
// registre, suites. Une action sans ces clés garde un instantané identique.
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
  const dir = mkdtempSync(path.join(tmpdir(), 'izy-os-pieces-registry-'));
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

describe('fournit: pieces', () => {
  it('accepté sur une action claude ; l’instantané garde le rôle', () => {
    const registry = load(['actions:', ...action('collecte', 'claude', 'prompt: Cherche.', 'fournit: pieces')]);
    assert.deepEqual(registry.errors, []);
    const loaded = registry.actions[0] as ClaudeAction;
    assert.equal(loaded.provides, 'pieces');
    assert.equal((snapshotAction(loaded, {}) as ClaudeAction).provides, 'pieces');
  });

  it('refusé hors claude, et avec un paramètre requis sans défaut (le serveur la lance sans paramètre)', () => {
    const script = load(['actions:', ...action('s', 'script', 'command: x.ps1', 'fournit: pieces')]);
    issueFor(script.errors, 'permis seulement sur une action claude', 'fournit');
    const needy = load(['actions:', ...action('a', 'claude', 'prompt: "Cherche {{x}}."', 'fournit: pieces', 'params:', '  - { name: x, required: true }')]);
    issueFor(needy.errors, 'requis sans valeur par défaut', 'fournit');
  });

  it('un seul fournisseur : la seconde action est ignorée avec une erreur de chargement', () => {
    const registry = load(['actions:', ...action('un', 'claude', 'prompt: A.', 'fournit: pieces'), ...action('deux', 'claude', 'prompt: B.', 'fournit: pieces')]);
    issueFor(registry.errors, 'déjà fourni par un', 'fournit');
    assert.deepEqual(registry.actions.map((a) => a.id), ['un']);
  });
});

describe('contexte_sujets : manifeste', () => {
  it('actifs accepté sur une action claude', () => {
    const registry = load(['actions:', ...action('a', 'claude', 'prompt: Bonjour', 'contexte_sujets: actifs')]);
    assert.deepEqual(registry.errors, []);
    assert.deepEqual(registry.warnings, []);
    assert.equal((registry.actions[0] as ClaudeAction).activeSubjectsContext, true);
  });

  it('permis avec skill, comme contexte_sujet (ADR-0045)', () => {
    const registry = load(['actions:', ...action('a', 'claude', 'skill: product-spec', 'contexte_sujets: actifs')]);
    assert.deepEqual(registry.errors, []);
    assert.equal((registry.actions[0] as ClaudeAction).activeSubjectsContext, true);
  });

  it('valeurs permises : actifs, suivis', () => {
    for (const value of ['tous', 'true', 'false', '1', '"Actifs"', '[actifs]']) {
      const registry = load(['actions:', ...action('a', 'claude', 'prompt: Bonjour', `contexte_sujets: ${value}`)]);
      issueFor(registry.errors, 'valeurs permises : actifs, suivis', 'contexte_sujets');
      assert.equal(registry.actions.length, 0, value);
    }
  });

  it('absent ou nul : aucune clé sur l’action', () => {
    const registry = load(['actions:', ...action('a', 'claude', 'prompt: Bonjour'), ...action('b', 'claude', 'prompt: Bonjour', 'contexte_sujets:')]);
    assert.deepEqual(registry.errors, []);
    for (const loaded of registry.actions) assert.equal(Object.hasOwn(loaded, 'activeSubjectsContext'), false);
  });

  it('hors claude : champ inconnu, ignoré', () => {
    const registry = load(['actions:', ...action('s', 'script', 'command: x.ps1', 'contexte_sujets: actifs')]);
    issueFor(registry.warnings, 'champ inconnu', 'contexte_sujets');
    assert.equal(Object.hasOwn(registry.actions[0] ?? {}, 'activeSubjectsContext'), false);
  });

  it('indépendant de contexte_sujet : les deux clés se combinent', () => {
    const registry = load(['actions:', ...action('a', 'claude', 'prompt: Bonjour', 'contexte_sujet: true', 'contexte_sujets: actifs')]);
    assert.deepEqual(registry.errors, []);
    const loaded = registry.actions[0] as ClaudeAction;
    assert.equal(loaded.subjectContext, true);
    assert.equal(loaded.activeSubjectsContext, true);
  });
});

const claudeAction = (extra: Partial<ClaudeAction> = {}): ClaudeAction => ({
  id: 'a', label: 'A', provider: 'P', runner: 'claude', cwd: tmpdir(), params: [], timeoutMs: 60_000, allowedTools: ['Read'], outputs: [], outputRoots: [],
  prompt: 'Bonjour.', source: { file: 'f', line: 1 }, ...extra,
});

describe('contexte_sujets : instantané', () => {
  it('une action déclarante porte activeSubjectsContext: true', () => {
    assert.equal((snapshotAction(claudeAction({ activeSubjectsContext: true }), {}) as ClaudeAction).activeSubjectsContext, true);
  });

  it('une action non déclarante : instantané identique à l’ancienne sortie, sans la clé', () => {
    const snap = snapshotAction(claudeAction(), {}, new Date(0));
    assert.equal(Object.hasOwn(snap, 'activeSubjectsContext'), false);
    assert.deepEqual(snap, { ...claudeAction() });
  });
});

describe('contexte_sujets : suite', () => {
  const parent = (action: Record<string, unknown>) => ({ status: 'A_VALIDER' as const, sessionId: SID, action: action as unknown as ClaudeAction });

  it('reprend le drapeau du registre, jamais celui d’un meta.json de parent', () => {
    const declaring = buildContinuation(parent({ ...claudeAction() }), 'Suite.', claudeAction({ activeSubjectsContext: true }));
    assert.equal(declaring.activeSubjectsContext, true);
    const forged = buildContinuation(parent({ ...claudeAction(), activeSubjectsContext: true }), 'Suite.', claudeAction());
    assert.equal(Object.hasOwn(forged, 'activeSubjectsContext'), false, 'parent trafiqué : drapeau perdu');
  });

  it('une action sans le champ garde une suite sans la clé', () => {
    assert.equal(Object.hasOwn(buildContinuation(parent({ ...claudeAction() }), 'Suite.', claudeAction()), 'activeSubjectsContext'), false);
  });
});
