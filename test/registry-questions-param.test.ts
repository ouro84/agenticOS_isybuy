// Paramètre `type: questions` du registre (ADR-0031, R4, issue #30, lot A).
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { loadRegistry } from '../src/registry/load.ts';
import { CLI_FLAG_NAMES, PARAM_TYPES, questionsParamOf } from '../src/registry/schema.ts';
import type { RegistryIssue } from '../src/registry/schema.ts';

const load = (lines: string[]) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'agenticos-questions-param-'));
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

describe('type questions', () => {
  it('constantes : type ajouté, expect réservé au CLI', () => {
    assert.deepEqual([...PARAM_TYPES], ['string', 'path', 'text', 'questions']);
    assert.ok((CLI_FLAG_NAMES as readonly string[]).includes('expect'));
  });

  it('action valide : chargée, questionsParamOf rend le paramètre, autres paramètres facultatifs ou par défaut', () => {
    const registry = load([
      'actions:',
      ...action('cible', 'claude', 'prompt: "Révise avec {{retours}} pour {{ticket}}"', 'params:',
        '  - { name: retours, type: questions, required: true }',
        '  - { name: ticket, type: string, default: IDT-1 }',
        '  - { name: note, type: text }'),
      ...action('ordinaire', 'claude', 'prompt: Bonjour'),
    ]);
    assert.deepEqual(registry.errors, []);
    assert.deepEqual(registry.warnings, []);
    const [cible, ordinaire] = registry.actions;
    assert.deepEqual(questionsParamOf(cible), { name: 'retours', type: 'questions', required: true });
    assert.equal(questionsParamOf(ordinaire), null);
  });

  it('mode skill : {{nom}} dans skill_args, sans avertissement', () => {
    const registry = load([
      'actions:',
      ...action('cible', 'claude', 'skill: product-spec', 'skill_args: "révise : {{retours}}"', 'params:', '  - { name: retours, type: questions, required: true }'),
    ]);
    assert.deepEqual(registry.errors, []);
    assert.deepEqual(registry.warnings, []);
  });

  it('{{nom}} absent de prompt, de skill_args ou de skill sans skill_args : avertissement, action gardée', () => {
    const registry = load([
      'actions:',
      ...action('p', 'claude', 'prompt: Bonjour', 'params:', '  - { name: retours, type: questions, required: true }'),
      ...action('s', 'claude', 'skill: product-spec', 'skill_args: "rien"', 'params:', '  - { name: retours, type: questions, required: true }'),
      ...action('t', 'claude', 'skill: product-spec', 'params:', '  - { name: retours, type: questions, required: true }'),
    ]);
    assert.deepEqual(registry.errors, []);
    assert.deepEqual(registry.actions.map((item) => item.id), ['p', 's', 't']);
    assert.equal(registry.warnings.length, 3);
    for (const warning of registry.warnings) assert.match(warning.message, /\{\{retours\}\} absent/);
    assert.deepEqual(registry.warnings.map((warning) => warning.field), ['prompt', 'skill_args', 'skill_args']);
    assert.ok(registry.warnings.every((warning) => warning.line > 0));
  });

  it('deux paramètres questions : erreur avec ligne, action écartée', () => {
    const registry = load([
      'actions:',
      ...action('deux', 'claude', 'prompt: "{{a}} {{b}}"', 'params:',
        '  - { name: a, type: questions, required: true }', '  - { name: b, type: questions, required: true }'),
    ]);
    errorFor(registry.errors, 'un seul paramètre de type questions');
    assert.deepEqual(registry.actions, []);
  });

  it('required: false (ou absent), default et pattern : erreurs avec ligne, action écartée', () => {
    const registry = load([
      'actions:',
      ...action('facultatif', 'claude', 'prompt: "{{q}}"', 'params:', '  - { name: q, type: questions }'),
      ...action('defaut', 'claude', 'prompt: "{{q}}"', 'params:', '  - { name: q, type: questions, required: true, default: x }'),
      ...action('motif', 'claude', 'prompt: "{{q}}"', 'params:', '  - { name: q, type: questions, required: true, pattern: ".*" }'),
    ]);
    errorFor(registry.errors, 'doit être required: true', 'params.required');
    errorFor(registry.errors, 'n\'a pas de default', 'params.default');
    errorFor(registry.errors, 'permis seulement pour les types string et text', 'params.pattern');
    assert.deepEqual(registry.actions, []);
  });

  it('runner script ou cloud-trigger : erreur avec ligne, action écartée', () => {
    const registry = load([
      'actions:',
      ...action('script', 'script', 'command: run.ps1', 'params:', '  - { name: q, type: questions, required: true }'),
      ...action('cloud', 'cloud-trigger', 'trigger_id: trig_1', 'params:', '  - { name: q, type: questions, required: true }'),
    ]);
    assert.equal(registry.errors.filter((issue) => issue.message.includes('seulement sur une action claude')).length, 2);
    assert.deepEqual(registry.actions, []);
  });

  it('autre paramètre requis sans défaut : erreur avec ligne, action écartée', () => {
    const registry = load([
      'actions:',
      ...action('besoin', 'claude', 'prompt: "{{q}} {{ticket}}"', 'params:',
        '  - { name: q, type: questions, required: true }', '  - { name: ticket, type: string, required: true }'),
    ]);
    errorFor(registry.errors, 'requis sans valeur par défaut', 'params');
    assert.deepEqual(registry.actions, []);
  });

  it('questions dans add_dirs : erreur, action écartée', () => {
    const registry = load([
      'actions:',
      ...action('dirs', 'claude', 'prompt: "{{q}}"', 'add_dirs: ["{{q}}"]', 'params:', '  - { name: q, type: questions, required: true }'),
    ]);
    errorFor(registry.errors, 'doit être de type path', 'add_dirs');
    assert.deepEqual(registry.actions, []);
  });

  it('expect est un nom de paramètre réservé du CLI', () => {
    const registry = load([
      'actions:',
      ...action('expect', 'claude', 'prompt: "{{expect}}"', 'params:', '  - { name: expect, type: string }'),
    ]);
    errorFor(registry.errors, 'réservé par le CLI (--expect)', 'params.name');
    assert.deepEqual(registry.actions, []);
  });
});

describe('questionsParamOf robuste (M11)', () => {
  it('un instantané dont params contient null ou un élément non objet ne lève pas', () => {
    const base = { id: 'x', label: 'x', runner: 'claude' } as never;
    assert.equal(questionsParamOf({ ...(base as object), params: [null] } as never), null);
    assert.equal(questionsParamOf({ ...(base as object), params: [3, 'a', null, { name: 'q', type: 'questions' }] } as never)?.name, 'q');
  });
});
