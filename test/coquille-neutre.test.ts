// Coquille sans savoir métier ni trace de poste (#224, D405, D427, ADR-0001, ADR-0026). Le fournisseur notion-sujets
// est parti chez AgentPO : le registre racine ne garde que la plomberie de l'OS, et le code ne nomme ni l'action ni
// une source de données Notion. Les scripts du Planificateur lisent leur dossier dans la configuration.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { loadRegistry } from '../src/registry/load.ts';
import { OS_PROVIDER } from '../src/registry/provider.ts';

const root = path.resolve(import.meta.dirname, '..');

const walk = (dir: string, extension: RegExp): string[] => readdirSync(dir).flatMap((name) => {
  const full = path.join(dir, name);
  return statSync(full).isDirectory() ? walk(full, extension) : extension.test(name) ? [full] : [];
});

describe('coquille neutre (#224)', () => {
  it('le registre racine charge sans erreur, sans include ni fournisseur livré : la plomberie de l’OS seule', () => {
    const registry = loadRegistry(path.join(root, 'actions.yaml'));
    assert.deepEqual(registry.errors, []);
    assert.ok(registry.actions.length > 0);
    for (const action of registry.actions) assert.equal(action.provider, OS_PROVIDER, action.id);
    assert.equal(registry.actions.find((a) => a.runner === 'claude' && a.provides === 'proposition-notion'), undefined);
    assert.doesNotMatch(readFileSync(path.join(root, 'actions.yaml'), 'utf8'), /^include:/m);
    assert.equal(existsSync(path.join(root, 'providers')), false);
  });

  it('aucun fichier de src/ ne nomme l’ancien fournisseur, l’action ou une source de données Notion', () => {
    for (const file of walk(path.join(root, 'src'), /\.(ts|tsx)$/)) {
      assert.doesNotMatch(readFileSync(file, 'utf8'), /notion-sujets|proposer-sujet-notion|collection:\/\//, file);
    }
  });

  it('les consignes livrées ne citent ni personne ni identifiant de compte', () => {
    for (const file of walk(path.join(root, 'prompts'), /\.md$/)) {
      assert.doesNotMatch(readFileSync(file, 'utf8'), /Arnaud|collection:\/\/|user:\/\/[0-9a-f]/i, file);
    }
  });

  it('aucun script du Planificateur ne fixe son dossier en dur : il vient de scheduleFolder', () => {
    for (const name of ['Install-StartupTask.ps1', 'Install-RoutineTask.ps1']) {
      const text = readFileSync(path.join(root, 'scripts', name), 'utf8');
      assert.doesNotMatch(text, /\$TaskPath\s*=\s*'/, name);
      assert.match(text, /\$TaskPath = Get-ScheduleFolder /, name);
    }
  });
});
