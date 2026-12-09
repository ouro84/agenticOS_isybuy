// Valeur de poste facultative (#231, ADR-0065 complétée le 9 décembre 2026, D475 à D480) : non réglée, l'entrée d'add_dirs
// ou la règle d'allowedTools qui la cite tombe et l'action charge ; citée ailleurs, l'action est refusée sur tout poste ;
// réglée mais invalide, erreur comme une valeur requise. Manifestes et dossiers dans un mkdtemp ; la configuration réelle du
// poste n'est jamais lue.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { loadRegistry } from '../src/registry/load.ts';
import type { LoadOptions } from '../src/registry/load.ts';
import type { Action, Registry } from '../src/registry/schema.ts';
import { toRulePath, toSlashPath } from '../src/registry/station-values.ts';
import type { StationEnv } from '../src/registry/station-values.ts';
import { snapshotAction } from '../src/runs/params.ts';
import { actionSummary } from '../src/server/view.ts';
import { stationValuesControl } from '../src/station/diagnose.ts';
import { stationOmittedText } from '../web/src/actionsModel.ts';

let base: string;
before(() => {
  base = mkdtempSync(path.join(tmpdir(), 'izy-os-facultative-'));
});
after(() => rmSync(base, { recursive: true, force: true }));

let count = 0;
function write(file: string, content: string): string {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
  return file;
}
function dir(target: string): string {
  mkdirSync(target, { recursive: true });
  return target;
}

interface Bench {
  root: string;
  provider: string;
  manifest: string;
  code: string;
  /** Dossier d'AgentQA, créé : à régler ou non selon le test. */
  qa: string;
  python: string;
  env: StationEnv;
}

function bench(content: string): Bench {
  const root = path.join(base, `b${++count}`);
  const provider = path.join(root, 'AgentPO');
  write(path.join(provider, 'consignes', 'x.md'), 'Fais x.');
  write(path.join(provider, 'scripts', 'go.ps1'), '');
  const code = dir(path.join(root, 'dev', 'ibatsolution'));
  const qa = dir(path.join(root, 'AgentQA', '.claude', 'agents'));
  dir(path.join(root, 'AgentQA', 'campagnes'));
  const python = write(path.join(root, 'outils', 'python.exe'), '');
  const env: StationEnv = { home: dir(path.join(root, 'profil')), localAppData: dir(path.join(root, 'profil', 'AppData', 'Local')), platform: process.platform };
  return { root, provider, manifest: write(path.join(provider, '.izy-os', 'actions.yaml'), content), code, qa: path.join(root, 'AgentQA'), python, env };
}

/** Comme AgentPO après ouro84/agentpo#237, avec `facultative: true` sur `agentqa`. */
const DECLARE = `provider: AgentPO
poste:
  code:
    type: dossier
  python:
    type: fichier
  agentqa:
    type: dossier
    description: Dossier d'AgentQA (grille de testabilité, campagnes)
    facultative: true
`;
const claude = (id: string, extra = ''): string => `  - id: ${id}\n    label: Action ${id}\n    runner: claude\n    prompt: "Fais ${id}."\n${extra}`;

function load(b: Bench, poste: LoadOptions['poste']): Registry {
  return loadRegistry(b.manifest, { poste, stationEnv: b.env, now: () => 0 });
}
function actionOf(registry: Registry, id: string): Action {
  const found = registry.actions.find((entry) => entry.id === id);
  assert.ok(found, `action ${id} attendue ; erreurs : ${JSON.stringify(registry.errors, null, 2)}`);
  return found;
}
const messages = (registry: Registry) => registry.errors.map((issue) => `${issue.field ?? ''} | ${issue.message}`);
const addDirsOf = (action: Action) => (action.runner === 'claude' ? action.addDirs ?? [] : []);
const rule = (value: string) => toRulePath(value, process.platform);
const slash = (value: string) => toSlashPath(value, process.platform);

const SPEC = claude('product-spec', `    add_dirs:
      - '{{poste.code}}'
      - '{{poste.agentqa}}/campagnes'
      - '{{poste.agentqa}}/.claude/agents'
    allowedTools:
      - Read
      - 'Read({{poste.agentqa}}/campagnes/**)'
      - 'Bash("{{poste.python}}" "{{poste.agentqa}}/x.py"*)'
      - 'Bash(git -C {{poste.code}} log *)'
`);

describe('valeur de poste facultative : ce qui tombe (D476)', () => {
  it('product-spec charge sans AgentQA : ses dossiers et règles AgentQA tombent, le reste est intact, sans erreur ni avertissement', () => {
    const b = bench(`${DECLARE}actions:\n${SPEC}`);
    const registry = load(b, { AgentPO: { code: b.code, python: b.python } });
    assert.deepEqual(registry.errors, []);
    assert.deepEqual(registry.warnings, []);
    const spec = actionOf(registry, 'product-spec');
    assert.deepEqual(addDirsOf(spec), [b.code]);
    // Seule la suppression : les règles restantes sont exactement celles qui ne citent pas la facultative.
    assert.deepEqual(spec.allowedTools, ['Read', `Bash(git -C ${slash(b.code)} log *)`]);
    assert.deepEqual(spec.stationOmitted, [{
      name: 'agentqa', description: 'Dossier d\'AgentQA (grille de testabilité, campagnes)',
      addDirs: ['{{poste.agentqa}}/campagnes', '{{poste.agentqa}}/.claude/agents'],
      allowedTools: ['Read({{poste.agentqa}}/campagnes/**)', 'Bash("{{poste.python}}" "{{poste.agentqa}}/x.py"*)'],
    }]);
  });

  it('réglée : substituée comme une valeur requise, rien n\'est marqué tombé', () => {
    const b = bench(`${DECLARE}actions:\n${SPEC}`);
    const registry = load(b, { AgentPO: { code: b.code, python: b.python, agentqa: b.qa } });
    assert.deepEqual(messages(registry), []);
    const spec = actionOf(registry, 'product-spec');
    assert.deepEqual(addDirsOf(spec), [b.code, path.join(b.qa, 'campagnes'), path.join(b.qa, '.claude', 'agents')]);
    assert.deepEqual(spec.allowedTools, [
      'Read', `Read(${rule(b.qa)}/campagnes/**)`, `Bash("${slash(b.python)}" "${slash(b.qa)}/x.py"*)`, `Bash(git -C ${slash(b.code)} log *)`,
    ]);
    assert.equal(Object.hasOwn(spec, 'stationOmitted'), false);
  });

  it('une autre valeur en erreur dans la même action la refuse quand même (D443)', () => {
    const b = bench(`${DECLARE}actions:\n${claude('a', "    allowedTools: ['Bash(\"{{poste.python}}\" \"{{poste.agentqa}}/x.py\"*)']\n")}`);
    const registry = load(b, { AgentPO: { code: b.code } });
    assert.deepEqual(registry.actions, []);
    assert.match(messages(registry).join('\n'), /poste\.AgentPO\.python/);
  });

  it('add_dirs écrit en texte seul : la facultative ne peut pas tomber, l\'action est refusée', () => {
    const b = bench(`${DECLARE}actions:\n${claude('a', "    add_dirs: '{{poste.agentqa}}'\n")}`);
    const registry = load(b, { AgentPO: {} });
    assert.deepEqual(registry.actions, []);
    assert.match(messages(registry).join('\n'), /s'écrit dans une liste/);
  });
});

describe('valeur de poste facultative : refus (D475, D477, D478)', () => {
  it('citée dans skill_file, prompt_file, command, args ou prepare : refusée sur tout poste, même réglée', () => {
    const b = bench(`${DECLARE}actions:
  - id: skill
    label: Skill
    runner: claude
    skill_file: '{{poste.agentqa}}/SKILL.md'
  - id: script
    label: Script
    runner: script
    command: '{{poste.fournisseur}}/scripts/go.ps1'
    args: ['{{poste.agentqa}}']
  - id: prep
    label: Prep
    runner: claude
    prompt: "Fais."
    prepare: { command: '{{poste.fournisseur}}/scripts/go.ps1', args: ['{{poste.agentqa}}'] }
`);
    write(path.join(b.qa, 'SKILL.md'), '---\nname: qa\n---\n');
    const postes: LoadOptions['poste'][] = [{ AgentPO: { agentqa: b.qa } }, { AgentPO: {} }];
    for (const poste of postes) {
      const registry = load(b, poste);
      assert.deepEqual(registry.actions, [], JSON.stringify(poste));
      const text = messages(registry).join('\n');
      for (const field of ['skill_file', 'args', 'prepare.args']) {
        assert.match(text, new RegExp(`${field.replace('.', '\\.')} \\| \\{\\{poste\\.agentqa\\}\\} : valeur facultative, permise seulement dans add_dirs et allowedTools`));
      }
    }
  });

  it('réglée mais introuvable ou mal formée : erreur qui nomme la clé, action refusée', () => {
    const b = bench(`${DECLARE}actions:\n${claude('a', "    add_dirs: ['{{poste.agentqa}}/campagnes']\n")}`);
    for (const value of [path.join(b.root, 'AgentQA-typo'), `${b.qa}*`, b.python]) {
      const registry = load(b, { AgentPO: { agentqa: value } });
      assert.deepEqual(registry.actions, [], value);
      assert.match(registry.errors[0].message, /poste\.AgentPO\.agentqa/);
    }
  });

  it('défaut introuvable : tombe (chemin signé) ; défaut présent : substitué ; défaut du mauvais genre : erreur', () => {
    const manifest = (defaut: string) => `provider: AgentPO
poste:
  agentqa: { type: dossier, facultative: true, defaut: '${defaut}' }
actions:
${claude('a', "    add_dirs: ['{{poste.agentqa}}']\n")}`;
    const absent = bench(manifest('%USERPROFILE%\\AgentQA'));
    const missing = path.join(absent.env.home, 'AgentQA');
    let registry = load(absent, {});
    assert.deepEqual(messages(registry), []);
    assert.deepEqual(addDirsOf(actionOf(registry, 'a')), []);
    assert.ok((registry.files ?? []).some((entry) => entry.path === missing && entry.signature.state === 'absent'));

    dir(missing);
    registry = load(absent, {});
    assert.deepEqual(addDirsOf(actionOf(registry, 'a')), [missing]);

    const wrong = bench(manifest('%USERPROFILE%\\qa.txt'));
    write(path.join(wrong.env.home, 'qa.txt'), '');
    registry = load(wrong, {});
    assert.deepEqual(registry.actions, []);
    assert.match(registry.errors[0].message, /n'est pas un dossier/);
  });

  it('facultative autre qu\'un booléen : erreur de déclaration ; false vaut une valeur requise ; le champ n\'avertit plus', () => {
    const b = bench(`provider: AgentPO
poste:
  oui: { type: dossier, facultative: oui }
  requise: { type: dossier, facultative: false }
actions:
${claude('a', "    add_dirs: ['{{poste.oui}}']\n")}${claude('b', "    add_dirs: ['{{poste.requise}}']\n")}`);
    const registry = load(b, { AgentPO: {} });
    assert.deepEqual(registry.actions, []);
    const text = messages(registry).join('\n');
    assert.match(text, /poste \| oui : facultative attend true ou false/);
    assert.match(text, /\{\{poste\.requise\}\} : valeur non réglée ; écrire poste\.AgentPO\.requise/);
    assert.ok(!registry.warnings.some((issue) => /facultative/.test(issue.message)));
  });
});

describe('valeur de poste facultative : affichage et instantané (D479, D480)', () => {
  it('fiche : nombres seulement, jamais le texte des entrées ; instantané d\'un run : sans trace', () => {
    const b = bench(`${DECLARE}actions:\n${SPEC}`);
    const spec = actionOf(load(b, { AgentPO: { code: b.code, python: b.python } }), 'product-spec');
    const summary = actionSummary(spec, [], [], 'opus');
    assert.deepEqual(summary.stationOmitted, [{ name: 'agentqa', description: 'Dossier d\'AgentQA (grille de testabilité, campagnes)', addDirs: 2, allowedTools: 2 }]);
    assert.equal(stationOmittedText(summary.stationOmitted![0]!), 'Valeur de poste agentqa non réglée (facultative) : 2 dossiers et 2 règles d’outil en moins pour l’agent.');
    // Valeur de l'OS (#51) : dossier pas encore créé sur un poste neuf.
    assert.equal(stationOmittedText({ name: 'os.runs', description: null, addDirs: 1, allowedTools: 0 }), 'Dossier os.runs d’iZy OS pas encore créé : 1 dossier en moins pour l’agent.');
    const snapshot = snapshotAction(spec, {}, new Date(0));
    assert.equal(Object.hasOwn(snapshot, 'stationOmitted'), false);
    assert.doesNotMatch(JSON.stringify(snapshot), /agentqa/);
  });

  it('sans entrée tombée : ni clé dans l\'action ni dans la fiche', () => {
    const b = bench(`${DECLARE}actions:\n${claude('a', "    add_dirs: ['{{poste.code}}']\n")}`);
    const action = actionOf(load(b, { AgentPO: { code: b.code } }), 'a');
    assert.equal(Object.hasOwn(action, 'stationOmitted'), false);
    assert.equal(Object.hasOwn(actionSummary(action, [], [], 'opus'), 'stationOmitted'), false);
  });

  it('diagnostic : contrôle valeurs-poste vert, qui cite la facultative non réglée', () => {
    const b = bench(`${DECLARE}actions:\n${SPEC}`);
    const registry = load(b, { AgentPO: { code: b.code, python: b.python } });
    const control = stationValuesControl(registry.errors, registry.actions);
    assert.equal(control.etat, 'ok');
    assert.match(control.constat, /facultative\(s\) non réglée\(s\) : AgentPO\.agentqa$/);
    assert.equal(stationValuesControl([], []).constat, 'aucune valeur de poste manquante ou invalide');
  });
});
