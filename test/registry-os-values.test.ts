// Valeurs de l'OS `{{os.runs}}` et `{{os.sujets}}` (#51, ADR-0066, D491) : tirées de la configuration d'iZy OS au
// chargement (option `osDirs`), substituées dans les mêmes champs que les valeurs de poste (ADR-0065), jamais d'un run.
// Manifestes et dossiers écrits dans un mkdtemp ; la configuration réelle du poste n'est jamais lue.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { loadRegistry } from '../src/registry/load.ts';
import type { LoadOptions } from '../src/registry/load.ts';
import type { Action, Registry } from '../src/registry/schema.ts';
import { toRulePath } from '../src/registry/station-values.ts';
import type { StationEnv } from '../src/registry/station-values.ts';

let base: string;
before(() => {
  base = mkdtempSync(path.join(tmpdir(), 'izy-os-osvalues-'));
});
after(() => rmSync(base, { recursive: true, force: true }));

let count = 0;
function dir(target: string): string {
  mkdirSync(target, { recursive: true });
  return target;
}

interface Bench {
  manifest: string;
  runs: string;
  sujets: string;
  env: StationEnv;
}

function bench(actions: string): Bench {
  const root = path.join(base, `b${++count}`);
  const provider = dir(path.join(root, 'AgentX'));
  const manifest = path.join(dir(path.join(provider, '.izy-os')), 'actions.yaml');
  writeFileSync(manifest, `provider: AgentX\nactions:\n${actions}`);
  const env: StationEnv = { home: dir(path.join(root, 'profil')), localAppData: dir(path.join(root, 'profil', 'AppData', 'Local')), platform: process.platform };
  return { manifest, runs: dir(path.join(root, 'donnees', 'runs')), sujets: dir(path.join(root, 'donnees', 'sujets')), env };
}

const claude = (id: string, extra: string): string => `  - id: ${id}\n    label: Action ${id}\n    runner: claude\n    prompt: "Fais ${id}."\n${extra}`;

function load(b: Bench, extra: Partial<LoadOptions> = {}): Registry {
  return loadRegistry(b.manifest, { stationEnv: b.env, now: () => 0, osDirs: { runs: b.runs, sujets: b.sujets }, ...extra });
}
function actionOf(registry: Registry, id: string): Action {
  const found = registry.actions.find((entry) => entry.id === id);
  assert.ok(found, `action ${id} attendue ; erreurs : ${JSON.stringify(registry.errors, null, 2)}`);
  return found;
}
const addDirsOf = (action: Action): string[] | null => (action.runner === 'claude' ? action.addDirs ?? [] : null);
const messages = (registry: Registry): string => registry.errors.map((issue) => `${issue.field ?? ''} | ${issue.message}`).join('\n');

describe('valeurs de l’OS {{os.runs}} et {{os.sujets}} (#51, D491)', () => {
  it('substitue les dossiers des runs et des sujets dans add_dirs, avec un suffixe relatif', () => {
    const b = bench(claude('lire', "    add_dirs:\n      - '{{os.runs}}'\n      - '{{os.sujets}}/archives'\n"));
    const registry = load(b);
    assert.deepEqual(addDirsOf(actionOf(registry, 'lire')), [path.resolve(b.runs), path.join(path.resolve(b.sujets), 'archives')]);
  });

  it('substitue entre les parenthèses d’une règle d’outil', () => {
    const b = bench(claude('lire', "    allowedTools:\n      - 'Read({{os.runs}}/**)'\n"));
    const registry = load(b);
    assert.deepEqual(actionOf(registry, 'lire').allowedTools, [`Read(${toRulePath(path.resolve(b.runs), process.platform)}/**)`]);
  });

  it('refuse une valeur de l’OS inconnue, sans toucher aux autres actions', () => {
    const b = bench(claude('mauvaise', "    add_dirs:\n      - '{{os.state}}'\n") + claude('bonne', "    add_dirs:\n      - '{{os.runs}}'\n"));
    const registry = load(b);
    assert.equal(registry.actions.some((entry) => entry.id === 'mauvaise'), false);
    assert.match(messages(registry), /\{\{os\.state\}\} : valeur de l'OS inconnue/);
    actionOf(registry, 'bonne');
  });

  it('refuse une valeur de l’OS hors des champs permis', () => {
    const b = bench(claude('ailleurs', "    description: 'voir {{os.runs}}'\n"));
    const registry = load(b);
    assert.equal(registry.actions.some((entry) => entry.id === 'ailleurs'), false);
    assert.match(messages(registry), /interdit dans description/);
  });

  it('refuse l’action quand le chargeur ne fournit pas les dossiers de l’OS (registre isolé)', () => {
    const b = bench(claude('isole', "    add_dirs:\n      - '{{os.runs}}'\n"));
    const registry = load(b, { osDirs: undefined });
    assert.equal(registry.actions.some((entry) => entry.id === 'isole'), false);
    assert.match(messages(registry), /\{\{os\.runs\}\} : valeur de l'OS indisponible/);
  });

  it('fait tomber l’entrée d’add_dirs quand le dossier de l’OS n’existe pas encore (poste neuf, aucun run)', () => {
    const b = bench(claude('absent', "    add_dirs:\n      - '{{os.sujets}}'\n      - '{{os.runs}}'\n"));
    rmSync(b.sujets, { recursive: true, force: true });
    const registry = load(b);
    const action = actionOf(registry, 'absent');
    assert.deepEqual(addDirsOf(action), [path.resolve(b.runs)]);
    assert.deepEqual(action.stationOmitted?.map((entry) => [entry.name, entry.addDirs.length]), [['os.sujets', 1]]);
  });

  it('refuse l’action quand un dossier de l’OS absent est cité hors d’add_dirs et d’allowedTools', () => {
    const b = bench("  - id: absent\n    label: Action absent\n    runner: script\n    command: '{{os.sujets}}/x.ps1'\n");
    rmSync(b.sujets, { recursive: true, force: true });
    const registry = load(b);
    assert.equal(registry.actions.some((entry) => entry.id === 'absent'), false);
    assert.match(messages(registry), /\{\{os\.sujets\}\} : .*introuvable/);
  });

  it('refuse un manifeste de fournisseur qui prend le nom de l’OS (izy-os ou AgenticOS)', () => {
    for (const reserved of ['izy-os', 'AgenticOS']) {
      const b = bench(claude('usurpe', ''));
      writeFileSync(b.manifest, `provider: ${reserved}\nactions:\n${claude('usurpe', '')}`);
      const registry = load(b);
      assert.equal(registry.actions.some((entry) => entry.id === 'usurpe'), false, reserved);
      assert.match(messages(registry), /provider \| .*réservé à iZy OS/, reserved);
    }
  });

  it('ne lit jamais une déclaration poste: du même nom à la place de la valeur de l’OS', () => {
    const b = bench(claude('lire', "    add_dirs:\n      - '{{os.runs}}'\n"));
    writeFileSync(b.manifest, `provider: AgentX\nposte:\n  runs:\n    type: dossier\n    defaut: '%USERPROFILE%\\ailleurs'\nactions:\n${claude('lire', "    add_dirs:\n      - '{{os.runs}}'\n")}`);
    const registry = load(b);
    assert.deepEqual(addDirsOf(actionOf(registry, 'lire')), [path.resolve(b.runs)]);
  });
});
