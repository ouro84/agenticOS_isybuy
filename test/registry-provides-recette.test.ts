// Rôle `fournit: recette` du registre (#41, lot A, ADR-0038) : action claude, paramètres libres, une seule par registre.
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { loadRegistry } from '../src/registry/load.ts';
import { PROVIDES_KINDS } from '../src/registry/schema.ts';
import type { RegistryIssue } from '../src/registry/schema.ts';

const load = (lines: string[]) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'agenticos-provides-recette-'));
  const file = path.join(dir, 'actions.yaml');
  writeFileSync(file, lines.join('\n') + '\n', 'utf8');
  return loadRegistry(file);
};
const action = (id: string, runner: string, ...rest: string[]) => [`  - id: ${id}`, `    label: ${id}`, `    runner: ${runner}`, ...rest.map((line) => `    ${line}`)];
const errorFor = (errors: RegistryIssue[], fragment: string, field?: string): RegistryIssue => {
  const found = errors.find((issue) => issue.message.includes(fragment) && (field === undefined || issue.field === field));
  assert.ok(found, `erreur attendue « ${fragment} », reçu :\n${JSON.stringify(errors, null, 2)}`);
  assert.ok(found.line > 0, 'une ligne est attendue');
  return found;
};

describe('fournit: recette', () => {
  it('la liste fermée des rôles contient recette', () => {
    assert.deepEqual([...PROVIDES_KINDS], ['todo', 'proposition-notion', 'recette', 'pieces', 'brouillon', 'agenda', 'attentes', 'depots', 'releves']);
  });

  it('accepte fournit: recette avec un paramètre requis sans défaut', () => {
    const registry = load([
      'actions:',
      ...action('recette', 'claude', 'prompt: Recette de {{ticket}}', 'fournit: recette', 'params:', '  - { name: ticket, type: string, required: true }'),
    ]);
    assert.deepEqual(registry.errors, []);
    assert.equal(registry.actions.length, 1);
    assert.equal(registry.actions[0].runner === 'claude' && registry.actions[0].provides, 'recette');
  });

  it('refuse fournit: recette sur une action script', () => {
    const registry = load(['actions:', ...action('s', 'script', 'script: x.ps1', 'fournit: recette')]);
    errorFor(registry.errors, 'claude', 'fournit');
    assert.equal(registry.actions.length, 0);
  });

  it('une seconde action fournit: recette est écartée avec « déjà fourni par »', () => {
    const registry = load([
      'actions:',
      ...action('premiere', 'claude', 'prompt: A', 'fournit: recette'),
      ...action('seconde', 'claude', 'prompt: B', 'fournit: recette'),
    ]);
    const issue = errorFor(registry.errors, 'déjà fourni par premiere en', 'fournit');
    assert.match(issue.message, /actions\.yaml:\d+/);
    assert.deepEqual(registry.actions.map((a) => a.id), ['premiere']);
  });

  it('todo et proposition-notion gardent leurs contrats', () => {
    const todo = load(['actions:', ...action('t', 'claude', 'prompt: x', 'fournit: todo', 'params:', '  - { name: titre, type: text, required: true }')]);
    errorFor(todo.errors, 'titre', 'fournit');
    assert.equal(todo.actions.length, 0);
    const notion = load(['actions:', ...action('p', 'claude', 'prompt: x', 'fournit: proposition-notion', 'params:', '  - { name: jira, type: text }')]);
    errorFor(notion.errors, 'titre', 'fournit');
    assert.equal(notion.actions.length, 0);
    const ok = load([
      'actions:',
      ...action('t', 'claude', 'prompt: x', 'fournit: todo'),
      ...action('p', 'claude', 'prompt: y', 'fournit: proposition-notion', 'params:', '  - { name: titre, type: text, required: true }'),
      ...action('r', 'claude', 'prompt: z', 'fournit: recette', 'params:', '  - { name: ticket, type: string, required: true }'),
    ]);
    assert.deepEqual(ok.errors, []);
    assert.equal(ok.actions.length, 3);
  });

  it('la fixture decide se charge sans erreur, parcours compris', () => {
    const registry = loadRegistry(path.join(import.meta.dirname, 'fixtures', 'decide', 'actions.yaml'));
    assert.deepEqual(registry.errors, []);
    assert.deepEqual(registry.actions.map((a) => a.id).sort(), ['ecriture-test', 'questions-test', 'recette-test']);
    assert.equal(registry.journeys?.some((j) => j.id === 'parcours-test'), true);
  });
});

describe('fournit: agenda et fournit: attentes (#48, ADR-0055)', () => {
  for (const role of ['agenda', 'attentes']) {
    it(`accepte fournit: ${role} sans paramètre, ou avec des paramètres facultatifs ou à défaut`, () => {
      const bare = load(['actions:', ...action(role, 'claude', 'prompt: Lis.', `fournit: ${role}`)]);
      assert.deepEqual(bare.errors, []);
      assert.equal(bare.actions[0].runner === 'claude' && bare.actions[0].provides, role);
      const optional = load([
        'actions:',
        ...action(role, 'claude', 'prompt: Lis.', `fournit: ${role}`, 'params:', '  - { name: a, type: string }', '  - { name: b, type: string, default: x }'),
      ]);
      assert.deepEqual(optional.errors, []);
      assert.equal(optional.actions.length, 1);
    });

    it(`refuse un paramètre requis sans défaut pour ${role} : le serveur lance l'action sans paramètre`, () => {
      const registry = load(['actions:', ...action(role, 'claude', 'prompt: Lis.', `fournit: ${role}`, 'params:', '  - { name: jour, type: string, required: true }')]);
      errorFor(registry.errors, 'jour', 'fournit');
      assert.equal(registry.actions.length, 0);
    });

    it(`refuse proposable_tools sur fournit: ${role} : lancée par l'OS sans personne devant (ADR-0055)`, () => {
      const registry = load([
        'actions:',
        ...action(role, 'claude', 'prompt: Lis.', `fournit: ${role}`, 'proposable_tools:', '  - mcp__claude_ai_Atlassian__addCommentToJiraIssue'),
      ]);
      errorFor(registry.errors, `le rôle ${role} est lancé par l'OS sans personne devant`, 'proposable_tools');
      assert.equal(registry.actions.length, 0);
    });

    it(`refuse fournit: ${role} sur une action script`, () => {
      const registry = load(['actions:', ...action('s', 'script', 'script: x.ps1', `fournit: ${role}`)]);
      errorFor(registry.errors, 'claude', 'fournit');
      assert.equal(registry.actions.length, 0);
    });

    it(`une seconde action fournit: ${role} est écartée avec « déjà fourni par »`, () => {
      const registry = load([
        'actions:',
        ...action('premiere', 'claude', 'prompt: A', `fournit: ${role}`),
        ...action('seconde', 'claude', 'prompt: B', `fournit: ${role}`),
      ]);
      errorFor(registry.errors, 'déjà fourni par premiere en', 'fournit');
      assert.deepEqual(registry.actions.map((a) => a.id), ['premiere']);
    });
  }

  it('agenda et attentes sont deux rôles distincts : une action chacun, sans conflit', () => {
    const registry = load([
      'actions:',
      ...action('ag', 'claude', 'prompt: A', 'fournit: agenda'),
      ...action('at', 'claude', 'prompt: B', 'fournit: attentes'),
      ...action('t', 'claude', 'prompt: C', 'fournit: todo'),
    ]);
    assert.deepEqual(registry.errors, []);
    assert.equal(registry.actions.length, 3);
  });
});
