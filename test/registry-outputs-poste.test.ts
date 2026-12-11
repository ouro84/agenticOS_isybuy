// Glob d'`outputs` qui ouvre sur une valeur de poste (#250, ADR-0065 complété) : `{{poste.nom}}/glob` devient une racine
// déclarée de l'action (`Action.outputRoots`), jamais un glob relatif au cwd. Manifestes et dossiers dans un mkdtemp ;
// la configuration réelle du poste n'est jamais lue.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { loadRegistry } from '../src/registry/load.ts';
import type { LoadOptions } from '../src/registry/load.ts';
import type { Action, Registry } from '../src/registry/schema.ts';
import type { StationEnv } from '../src/registry/station-values.ts';

let base: string;
before(() => {
  base = mkdtempSync(path.join(tmpdir(), 'izy-os-outputs-poste-'));
});
after(() => rmSync(base, { recursive: true, force: true }));

let count = 0;

interface Bench {
  root: string;
  /** Dossier de sortie réel, cité par la valeur de poste `sorties`. */
  sorties: string;
  manifest: string;
  env: StationEnv;
}

const DECLARE = `provider: AgentX
poste:
  sorties:
    type: dossier
    description: Dossier des supports produits
  fichierSeul:
    type: fichier
  optionnelle:
    type: dossier
    facultative: true
`;

/** Une action claude dont `outputs` est écrit en YAML flux (`lines` : une entrée par ligne de liste). */
function bench(outputs: string[] | null): Bench {
  const root = path.join(base, `b${++count}`);
  const provider = path.join(root, 'AgentX');
  const sorties = path.join(root, 'sorties');
  mkdirSync(path.join(provider, '.izy-os'), { recursive: true });
  mkdirSync(sorties, { recursive: true });
  const outputsYaml = outputs === null ? '' : `    outputs:\n${outputs.map((entry) => `      - ${JSON.stringify(entry)}`).join('\n')}\n`;
  const manifest = path.join(provider, '.izy-os', 'actions.yaml');
  writeFileSync(manifest, `${DECLARE}actions:\n  - id: prepa\n    label: Préparation\n    runner: claude\n    prompt: "Fais."\n${outputsYaml}`);
  const env: StationEnv = { home: path.join(root, 'profil'), localAppData: path.join(root, 'profil', 'AppData', 'Local'), platform: process.platform };
  return { root, sorties, manifest, env };
}

function load(b: Bench, sorties: string | null = b.sorties, extra: Record<string, string> = {}): Registry {
  const poste: LoadOptions['poste'] = { AgentX: { ...(sorties !== null && { sorties }), ...extra } };
  return loadRegistry(b.manifest, { poste, stationEnv: b.env, now: () => 0 });
}
function prepa(registry: Registry): Action {
  const found = registry.actions.find((entry) => entry.id === 'prepa');
  assert.ok(found, `action prepa attendue ; erreurs : ${JSON.stringify(registry.errors, null, 2)}`);
  return found;
}
const messages = (registry: Registry) => registry.errors.map((issue) => `${issue.field ?? ''} | ${issue.message}`);

describe('outputs à valeur de poste : racines déclarées (#250)', () => {
  it('{{poste.sorties}}/*.pptx devient une racine ; outputs ne garde que les globs du cwd', () => {
    const b = bench(['{{poste.sorties}}/*.pptx']);
    const registry = load(b);
    assert.deepEqual(messages(registry), []);
    const action = prepa(registry);
    assert.deepEqual(action.outputRoots, [{ root: path.resolve(b.sorties), glob: '*.pptx' }]);
    assert.deepEqual(action.outputs, []);
  });

  it('globs relatifs au cwd et racines coexistent, avec un espace dans la référence et un sous-dossier', () => {
    const b = bench(['rapports/*.md', '{{ poste.sorties }}/2026/*.pptx']);
    const action = prepa(load(b));
    assert.deepEqual(action.outputs, ['rapports/*.md']);
    assert.deepEqual(action.outputRoots, [{ root: path.resolve(b.sorties), glob: '2026/*.pptx' }]);
  });

  it('un glob à contre-obliques est normalisé en barres obliques', () => {
    const b = bench(['{{poste.sorties}}\\2026\\*.pptx']);
    assert.deepEqual(prepa(load(b)).outputRoots, [{ root: path.resolve(b.sorties), glob: '2026/*.pptx' }]);
  });

  it('sans référence : outputRoots vaut [] et outputs reste tel qu\'écrit', () => {
    const b = bench(['rapports/*.md']);
    const action = prepa(load(b));
    assert.deepEqual(action.outputRoots, []);
    assert.deepEqual(action.outputs, ['rapports/*.md']);
    const none = prepa(load(bench(null)));
    assert.deepEqual(none.outputRoots, []);
    assert.deepEqual(none.outputs, []);
  });

  it('un glob qui sort de la racine par .. est refusé sur le champ outputs', () => {
    const b = bench(['{{poste.sorties}}/../x/*.pptx']);
    const registry = load(b);
    assert.equal(registry.actions.length, 0);
    assert.ok(registry.errors.some((issue) => issue.field === 'outputs' && issue.message.includes('..')), messages(registry).join('\n'));
  });

  it('glob absolu, lettre de lecteur, référence seule ou suffixe vide : refusés', () => {
    for (const entry of ['{{poste.sorties}}//*.pptx', '{{poste.sorties}}/C:/x/*.pptx', '{{poste.sorties}}', '{{poste.sorties}}/', '{{poste.sorties}}x/*.md']) {
      const registry = load(bench([entry]));
      assert.equal(registry.actions.length, 0, entry);
      assert.ok(registry.errors.some((issue) => issue.field === 'outputs'), `${entry} : ${messages(registry).join('\n')}`);
    }
  });

  it('référence au milieu du glob : refusée', () => {
    const registry = load(bench(['a/{{poste.sorties}}/*.md']));
    assert.equal(registry.actions.length, 0);
    assert.ok(registry.errors.some((issue) => issue.field === 'outputs' && issue.message.includes('{{poste.')), messages(registry).join('\n'));
  });

  it('valeur réglée sur une racine de volume ou un partage réseau : action refusée, la clé est nommée', () => {
    const volume = process.platform === 'win32' ? 'C:\\' : '/';
    const unc = process.platform === 'win32' ? '\\\\hote\\partage' : '//hote/partage';
    for (const value of [volume, unc]) {
      const b = bench(['{{poste.sorties}}/*.pptx']);
      const registry = load(b, value);
      assert.equal(registry.actions.length, 0, value);
      assert.ok(registry.errors.some((issue) => issue.message.includes('poste.AgentX.sorties')), `${value} : ${messages(registry).join('\n')}`);
    }
  });

  it('valeur non réglée ou valeur déclarée de type fichier : action refusée', () => {
    const unset = load(bench(['{{poste.sorties}}/*.pptx']), null);
    assert.equal(unset.actions.length, 0);
    assert.ok(unset.errors.some((issue) => issue.message.includes('poste.AgentX.sorties')), messages(unset).join('\n'));
    const b = bench(['{{poste.fichierSeul}}/*.pptx']);
    const typed = load(b, b.sorties, { fichierSeul: b.sorties });
    assert.equal(typed.actions.length, 0);
    assert.ok(typed.errors.some((issue) => issue.field === 'outputs'), messages(typed).join('\n'));
  });

  it('valeur facultative citée dans outputs : refusée comme hors add_dirs et allowedTools (D477)', () => {
    const b = bench(['{{poste.optionnelle}}/*.pptx']);
    const registry = load(b, b.sorties, { optionnelle: b.sorties });
    assert.equal(registry.actions.length, 0);
    assert.ok(registry.errors.some((issue) => issue.field === 'outputs' && issue.message.includes('facultative')), messages(registry).join('\n'));
  });

  it('dossier de la valeur absent du disque : l\'action charge, la racine est déclarée (OneDrive pas synchronisé)', () => {
    const b = bench(['{{poste.sorties}}/*.pptx']);
    const absent = path.join(b.root, 'pas-encore-la');
    const registry = load(b, absent);
    assert.deepEqual(messages(registry), []);
    assert.deepEqual(prepa(registry).outputRoots, [{ root: path.resolve(absent), glob: '*.pptx' }]);
  });

  it('une référence {{os.…}} n\'ouvre pas un glob d\'outputs', () => {
    const os = load(bench(['{{os.runs}}/*.md']));
    assert.equal(os.actions.length, 0);
    assert.ok(os.errors.some((issue) => issue.field === 'outputs'), messages(os).join('\n'));
  });

  it('chemin absolu sans référence : toujours refusé (R14)', () => {
    const registry = load(bench([path.join(tmpdir(), '*.md')]));
    assert.equal(registry.actions.length, 0);
    assert.ok(registry.errors.some((issue) => issue.field === 'outputs'), messages(registry).join('\n'));
  });
});
