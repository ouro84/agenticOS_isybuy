// Fournisseur notion-sujets (#38, lot B) : chargé par le registre racine, contrat de l'action et de sa consigne.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { loadRegistry } from '../src/registry/load.ts';
import type { ClaudeAction } from '../src/registry/schema.ts';

const root = path.resolve(import.meta.dirname, '..');
const registry = loadRegistry(path.join(root, 'actions.yaml'));
const found = registry.actions.find((a) => a.runner === 'claude' && a.provides === 'proposition-notion') as ClaudeAction | undefined;

describe('providers/notion-sujets', () => {
  it('le registre racine charge le fournisseur sans erreur', () => {
    const own = registry.errors.filter((e) => e.file.includes('notion-sujets'));
    assert.deepEqual(own, []);
    assert.ok(found, 'action fournit: proposition-notion absente');
    assert.equal(found.provider, 'notion-sujets');
  });

  it('haiku, mcp claudeai, proposableTools exactement notion-create-pages', () => {
    assert.ok(found);
    assert.equal(found.model, 'haiku');
    assert.equal(found.mcp, 'claudeai');
    assert.deepEqual(found.proposableTools, ['mcp__claude_ai_Notion__notion-create-pages']);
  });

  it('allowedTools sans aucun outil d\'écriture', () => {
    assert.ok(found);
    assert.ok(found.allowedTools.length > 0);
    for (const tool of found.allowedTools) assert.doesNotMatch(tool, /create|update|delete|move/);
  });

  it('allowedTools porte notion-get-self (Owner = me, preuve réelle du 27 novembre)', () => {
    assert.ok(found);
    assert.ok(found.allowedTools.includes('mcp__claude_ai_Notion__notion-get-self'));
  });

  it('paramètres titre (requis) et jira (facultatif)', () => {
    assert.ok(found);
    assert.deepEqual(found.params.map((p) => [p.name, p.required]), [['titre', true], ['jira', false]]);
  });

  it('la consigne existe, porte {{titre}}, ne définit pas de ligne de CR à format fixe et ne contient aucune clé de configuration', () => {
    assert.ok(found?.promptFile);
    const text = readFileSync(found.promptFile, 'utf8');
    assert.match(text, /\{\{titre\}\}/);
    assert.match(text, /collection:\/\//);
    assert.doesNotMatch(text, /Page Notion créée/);
    assert.doesNotMatch(text, /claudePath|AGENTICOS_|config\.yaml/);
  });

  it('aucun fichier de src/ ne nomme le fournisseur, l\'action ou une source de données', () => {
    const walk = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
      const full = path.join(dir, name);
      return statSync(full).isDirectory() ? walk(full) : /\.(ts|tsx)$/.test(name) ? [full] : [];
    });
    for (const file of walk(path.join(root, 'src'))) {
      const text = readFileSync(file, 'utf8');
      assert.doesNotMatch(text, /notion-sujets|proposer-sujet-notion|collection:\/\//, file);
    }
  });
});
