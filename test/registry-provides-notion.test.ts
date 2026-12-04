// Rôle `fournit: proposition-notion` du registre (#38, lot A, ADR-0030 étendu) : contrat des paramètres.
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { loadRegistry } from '../src/registry/load.ts';
import { PROVIDES_KINDS } from '../src/registry/schema.ts';
import type { RegistryIssue } from '../src/registry/schema.ts';

const load = (lines: string[]) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'agenticos-provides-notion-'));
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

describe('fournit: proposition-notion', () => {
  it('la liste fermée des rôles contient todo, proposition-notion, recette et brouillon (#46)', () => {
    assert.deepEqual([...PROVIDES_KINDS], ['todo', 'proposition-notion', 'recette', 'pieces', 'brouillon', 'agenda', 'attentes', 'depots', 'releves']);
  });

  it('accepte params titre (requis) et jira (facultatif)', () => {
    const registry = load([
      'actions:',
      ...action('proposer', 'claude', 'prompt: Bonjour {{titre}}', 'fournit: proposition-notion', 'params:',
        '  - { name: titre, type: text, required: true }',
        '  - { name: jira, type: text }'),
    ]);
    assert.deepEqual(registry.errors, []);
    assert.equal(registry.actions.length, 1);
    assert.equal(registry.actions[0].runner === 'claude' && registry.actions[0].provides, 'proposition-notion');
  });

  it('accepte titre non requis (le contrat veut le paramètre, pas son caractère requis)', () => {
    const registry = load([
      'actions:',
      ...action('proposer', 'claude', 'prompt: Bonjour', 'fournit: proposition-notion', 'params:', '  - { name: titre, type: string }'),
    ]);
    assert.deepEqual(registry.errors, []);
    assert.equal(registry.actions.length, 1);
  });

  it('refuse sans paramètre titre', () => {
    const registry = load([
      'actions:',
      ...action('proposer', 'claude', 'prompt: Bonjour', 'fournit: proposition-notion', 'params:', '  - { name: jira, type: text }'),
    ]);
    errorFor(registry.errors, 'titre', 'fournit');
    assert.equal(registry.actions.length, 0);
  });

  it('refuse sans aucun paramètre', () => {
    const registry = load(['actions:', ...action('proposer', 'claude', 'prompt: Bonjour', 'fournit: proposition-notion')]);
    errorFor(registry.errors, 'titre', 'fournit');
    assert.equal(registry.actions.length, 0);
  });

  it('refuse un autre paramètre requis sans défaut', () => {
    const registry = load([
      'actions:',
      ...action('proposer', 'claude', 'prompt: Bonjour', 'fournit: proposition-notion', 'params:',
        '  - { name: titre, type: text, required: true }',
        '  - { name: dossier, type: string, required: true }'),
    ]);
    errorFor(registry.errors, 'dossier', 'fournit');
    assert.equal(registry.actions.length, 0);
  });

  it('accepte un autre paramètre requis qui a un défaut', () => {
    const registry = load([
      'actions:',
      ...action('proposer', 'claude', 'prompt: Bonjour', 'fournit: proposition-notion', 'params:',
        '  - { name: titre, type: text, required: true }',
        '  - { name: base, type: string, default: x }'),
    ]);
    assert.deepEqual(registry.errors, []);
  });

  it('refuse un titre ou un jira d’un autre type que string ou text (C2)', () => {
    for (const [name, type] of [['titre', 'path'], ['jira', 'path'], ['jira', 'questions']] as const) {
      const params = name === 'titre'
        ? [`  - { name: titre, type: ${type}, required: true }`]
        : ['  - { name: titre, type: text, required: true }', `  - { name: jira, type: ${type} }`];
      const registry = load(['actions:', ...action('proposer', 'claude', 'prompt: Bonjour {{titre}}', 'fournit: proposition-notion', 'params:', ...params)]);
      errorFor(registry.errors, `« ${name} »`, 'fournit');
      assert.equal(registry.actions.length, 0, `${name} ${type}`);
    }
  });

  it('refuse sur une action script', () => {
    const registry = load([
      'actions:',
      ...action('s', 'script', 'script: x.ps1', 'fournit: proposition-notion', 'params:', '  - { name: titre, type: text, required: true }'),
    ]);
    errorFor(registry.errors, 'claude', 'fournit');
    assert.equal(registry.actions.length, 0);
  });

  it('une seconde action du même rôle est écartée avec « déjà fourni par <id> en <fichier>:<ligne> »', () => {
    const params = ['params:', '  - { name: titre, type: text, required: true }'];
    const registry = load([
      'actions:',
      ...action('premiere', 'claude', 'prompt: A', 'fournit: proposition-notion', ...params),
      ...action('seconde', 'claude', 'prompt: B', 'fournit: proposition-notion', ...params),
    ]);
    const issue = errorFor(registry.errors, 'déjà fourni par premiere en', 'fournit');
    assert.match(issue.message, /actions\.yaml:\d+/);
    assert.deepEqual(registry.actions.map((a) => a.id), ['premiere']);
  });

  it('todo garde sa règle : requis sans défaut refusé, aucun requis accepté', () => {
    const refused = load(['actions:', ...action('t', 'claude', 'prompt: x', 'fournit: todo', 'params:', '  - { name: titre, type: text, required: true }')]);
    errorFor(refused.errors, 'titre', 'fournit');
    assert.equal(refused.actions.length, 0);
    const ok = load(['actions:', ...action('t', 'claude', 'prompt: x', 'fournit: todo', 'params:', '  - { name: titre, type: text }')]);
    assert.deepEqual(ok.errors, []);
    assert.equal(ok.actions.length, 1);
  });

  it('todo et proposition-notion cohabitent (deux rôles, deux actions)', () => {
    const registry = load([
      'actions:',
      ...action('t', 'claude', 'prompt: x', 'fournit: todo'),
      ...action('p', 'claude', 'prompt: y', 'fournit: proposition-notion', 'params:', '  - { name: titre, type: text, required: true }'),
    ]);
    assert.deepEqual(registry.errors, []);
    assert.equal(registry.actions.length, 2);
  });
});
