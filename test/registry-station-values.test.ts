// Valeurs de poste d'un fournisseur (#221, ADR-0065, D436 à D445) : déclaration sous `poste:`, réglage par la table
// `poste` de la configuration (passée au chargeur), validation, substitution dans les champs permis, refus ailleurs,
// valeurs orphelines. Manifestes et dossiers écrits dans un mkdtemp ; la configuration réelle du poste n'est jamais lue.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import type { ConsentRead } from '../src/federation/consent-file.ts';
import { loadRegistry } from '../src/registry/load.ts';
import type { LoadOptions } from '../src/registry/load.ts';
import type { Action, Registry } from '../src/registry/schema.ts';
import { toRulePath, toSlashPath } from '../src/registry/station-values.ts';
import type { StationEnv } from '../src/registry/station-values.ts';

let base: string;
before(() => {
  base = mkdtempSync(path.join(tmpdir(), 'izy-os-poste-'));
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
  /** Dossier du test. */
  root: string;
  /** Dossier du fournisseur (contient `.izy-os`). */
  provider: string;
  manifest: string;
  /** Clone et Python du poste. */
  code: string;
  python: string;
  env: StationEnv;
}

/** Fournisseur `AgentX` : son manifeste, un clone et un python.exe réels, un profil pour les défauts. */
function bench(content: string): Bench {
  const root = path.join(base, `b${++count}`);
  const provider = path.join(root, 'AgentX');
  write(path.join(provider, 'scripts', 'go.ps1'), '');
  write(path.join(provider, 'consignes', 'x.md'), 'Fais x.');
  const code = dir(path.join(root, 'dev', 'ibatsolution'));
  write(path.join(code, 'skills', 'conseil', 'SKILL.md'), '---\nname: conseil\n---\n');
  const python = write(path.join(root, 'outils', 'python.exe'), '');
  const env: StationEnv = { home: dir(path.join(root, 'profil')), localAppData: dir(path.join(root, 'profil', 'AppData', 'Local')), platform: process.platform };
  return { root, provider, manifest: write(path.join(provider, '.izy-os', 'actions.yaml'), content), code, python, env };
}

const DECLARE = `provider: AgentX
poste:
  code:
    type: dossier
    description: Clone ibatsolution
  python:
    type: fichier
`;
/** Action claude minimale ; `extra` en champs YAML indentés de 4. */
const claude = (id: string, extra = ''): string => `  - id: ${id}\n    label: Action ${id}\n    runner: claude\n    prompt: "Fais ${id}."\n${extra}`;

function load(b: Bench, poste: LoadOptions['poste'], extra: Partial<LoadOptions> = {}): Registry {
  return loadRegistry(b.manifest, { poste, stationEnv: b.env, now: () => 0, ...extra });
}
function actionOf(registry: Registry, id: string): Action {
  const found = registry.actions.find((entry) => entry.id === id);
  assert.ok(found, `action ${id} attendue ; erreurs : ${JSON.stringify(registry.errors, null, 2)}`);
  return found;
}
const messages = (registry: Registry) => registry.errors.map((issue) => `${issue.field ?? ''} | ${issue.message}`);
const rule = (value: string) => toRulePath(value, process.platform);
const slash = (value: string) => toSlashPath(value, process.platform);

describe('valeurs de poste : substitution (D438, D440)', () => {
  it('allowedTools : //c/… dans une règle de chemin, C:/… dans Bash ; add_dirs et skill_file : chemin résolu', () => {
    const b = bench(`${DECLARE}actions:
${claude('spec', `    add_dirs: ['{{poste.code}}', '{{ poste.code }}/skills']
    allowedTools:
      - 'Edit({{poste.code}}/**)'
      - 'Read({{poste.fournisseur}}/journal/**)'
      - 'Bash("{{poste.python}}" "{{poste.fournisseur}}/scripts/x.py"*)'
      - 'Bash(git -C {{poste.code}} log *)'
      - Read
`)}  - id: conseil
    label: Conseil
    runner: claude
    skill_file: '{{poste.code}}/skills/conseil/SKILL.md'
`);
    const registry = load(b, { AgentX: { code: b.code, python: b.python } });
    assert.deepEqual(messages(registry), []);
    const spec = actionOf(registry, 'spec');
    assert.equal(spec.runner, 'claude');
    assert.deepEqual(spec.allowedTools, [
      `Edit(${rule(b.code)}/**)`,
      `Read(${rule(b.provider)}/journal/**)`,
      `Bash("${slash(b.python)}" "${slash(b.provider)}/scripts/x.py"*)`,
      `Bash(git -C ${slash(b.code)} log *)`,
      'Read',
    ]);
    assert.deepEqual(spec.runner === 'claude' && spec.addDirs, [b.code, path.join(b.code, 'skills')]);
    const conseil = actionOf(registry, 'conseil');
    assert.equal(conseil.runner === 'claude' && conseil.skillFile, path.join(b.code, 'skills', 'conseil', 'SKILL.md'));
    if (process.platform === 'win32') assert.match(rule(b.code), /^\/\/[a-z]\//);
  });

  it('script : command et args ; prepare : command et args, à côté de {{prepare_dir}} et d\'un paramètre', () => {
    const b = bench(`${DECLARE}actions:
  - id: script
    label: Script
    runner: script
    command: '{{poste.fournisseur}}/scripts/go.ps1'
    params: [{ name: cle, type: string }]
    args: ['-Code', '{{poste.code}}', '-Cle', '{{cle}}']
${claude('prep', `    prepare:
      command: '{{poste.fournisseur}}/scripts/go.ps1'
      args: ['-Sortie', '{{prepare_dir}}', '-Python', '{{poste.python}}']
`)}`);
    const registry = load(b, { AgentX: { code: b.code, python: b.python } });
    assert.deepEqual(messages(registry), []);
    const script = actionOf(registry, 'script');
    assert.equal(script.runner === 'script' && script.command, path.join(b.provider, 'scripts', 'go.ps1'));
    assert.deepEqual(script.runner === 'script' && script.args, ['-Code', slash(b.code), '-Cle', '{{cle}}']);
    const prep = actionOf(registry, 'prep');
    assert.equal(prep.runner === 'claude' && prep.prepare?.command, path.join(b.provider, 'scripts', 'go.ps1'));
    assert.deepEqual(prep.runner === 'claude' && prep.prepare?.args, ['-Sortie', '{{prepare_dir}}', '-Python', slash(b.python)]);
  });

  it('prompt_file sous {{poste.fournisseur}}, et défaut %LOCALAPPDATA% que la configuration remplace', () => {
    const b = bench(`${DECLARE}  temp:
    type: dossier
    defaut: '%LOCALAPPDATA%\\Temp\\claude'
actions:
  - id: lire
    label: Lire
    runner: claude
    prompt_file: '{{poste.fournisseur}}/consignes/x.md'
    allowedTools: ['Edit({{poste.temp}}/**)']
`);
    const temp = dir(path.join(b.env.localAppData, 'Temp', 'claude'));
    const registry = load(b, undefined);
    assert.deepEqual(messages(registry), []);
    const lire = actionOf(registry, 'lire');
    assert.equal(lire.runner === 'claude' && lire.promptFile, path.join(b.provider, 'consignes', 'x.md'));
    assert.deepEqual(lire.allowedTools, [`Edit(${rule(temp)}/**)`]);
    const other = dir(path.join(b.root, 'autre-temp'));
    assert.deepEqual(actionOf(load(b, { AgentX: { temp: other } }), 'lire').allowedTools, [`Edit(${rule(other)}/**)`]);
  });

  it('le chemin d\'une valeur est signé : un clone créé relit le registre (ADR-0013)', () => {
    const b = bench(`${DECLARE}actions:\n${claude('spec', "    add_dirs: ['{{poste.code}}']\n")}`);
    const missing = path.join(b.root, 'dev', 'pas-encore');
    const registry = load(b, { AgentX: { code: missing } });
    assert.ok((registry.files ?? []).some((entry) => entry.path === missing && entry.signature.state === 'absent'));
  });
});

describe('valeurs de poste : refus (D437, D438, D443)', () => {
  it('valeur non réglée : l\'action qui la cite est retirée, l\'erreur nomme la clé ; les autres chargent', () => {
    const b = bench(`${DECLARE}actions:\n${claude('avec', "    add_dirs: ['{{poste.code}}']\n")}${claude('sans')}`);
    const registry = load(b, undefined);
    assert.deepEqual(registry.actions.map((entry) => entry.id), ['sans']);
    assert.equal(registry.errors.length, 1);
    assert.equal(registry.errors[0].field, 'add_dirs');
    assert.match(registry.errors[0].message, /non réglée ; écrire poste\.AgentX\.code \(chemin d'un dossier\) dans config\.yaml/);
  });

  it('valeur invalide : relative, réseau, joker, introuvable, mauvais genre, racine de volume', () => {
    const b = bench(`${DECLARE}actions:\n${claude('spec', "    allowedTools: ['Bash(git -C {{poste.code}} log *)', 'Bash({{poste.python}} *)']\n")}`);
    const cases: Array<[Record<string, string>, RegExp]> = [
      [{ code: 'dev\\ibatsolution', python: b.python }, /refusé \(chemin absolu/],
      [{ code: '\\\\serveur\\partage\\code', python: b.python }, /refusé \(chemin absolu/],
      [{ code: `${b.code}*`, python: b.python }, /caractère refusé/],
      // Une parenthèse ou une virgule fermerait la règle et en ouvrirait une autre (claude découpe --allowedTools).
      [{ code: `${b.code}) Edit(${b.root}`, python: b.python }, /caractère refusé/],
      [{ code: `${b.code},Edit`, python: b.python }, /caractère refusé/],
      [{ code: path.join(b.root, 'absent'), python: b.python }, /introuvable/],
      [{ code: b.python, python: b.python }, /n'est pas un dossier/],
      [{ code: b.code, python: b.code }, /n'est pas un fichier/],
      [{ code: path.parse(b.root).root, python: b.python }, /racine de volume/],
    ];
    for (const [values, expected] of cases) {
      if (process.platform !== 'win32' && values.code.startsWith('\\')) continue;
      const registry = load(b, { AgentX: values });
      assert.deepEqual(registry.actions, [], JSON.stringify(values));
      assert.equal(registry.errors.length, 1, JSON.stringify(registry.errors));
      assert.match(registry.errors[0].message, expected);
      assert.match(registry.errors[0].message, /poste\.AgentX\.(code|python)/);
    }
  });

  it('#227 : seule une valeur pas encore en place (introuvable, non réglée) est marquée kind poste', () => {
    const b = bench(`${DECLARE}actions:\n${claude('spec', "    allowedTools: ['Bash(git -C {{poste.code}} log *)', 'Bash({{poste.python}} *)']\n")}`);
    const pending = (values: Record<string, string>) => load(b, { AgentX: values }).errors.map((issue) => issue.kind ?? 'autre');
    assert.deepEqual(pending({ code: path.join(b.root, 'absent'), python: b.python }), ['poste'], 'dossier pas encore créé');
    assert.deepEqual(pending({ python: b.python }), ['poste'], 'valeur requise non réglée');
    assert.deepEqual(pending({ code: 'dev\\ibatsolution', python: b.python }), ['autre'], 'valeur refusée : faute à corriger');
    assert.deepEqual(pending({ code: b.python, python: b.python }), ['autre'], 'mauvais genre');
    const undeclared = bench(`${DECLARE}actions:\n${claude('a', "    add_dirs: ['{{poste.inconnu}}']\n")}`);
    assert.deepEqual(load(undeclared, { AgentX: { code: undeclared.code, python: undeclared.python } }).errors.map((issue) => issue.kind ?? 'autre'), ['autre'], 'faute du manifeste');
  });

  it('allowedTools : référence hors des parenthèses d\'une règle Outil(…) refusée', () => {
    const b = bench(`${DECLARE}actions:\n${claude('nu', "    allowedTools: ['{{poste.code}}']\n")}${claude('tete', "    allowedTools: ['Bash{{poste.code}}(git *)']\n")}${claude('ouvert', "    allowedTools: ['Bash(git -C {{poste.code}} log *']\n")}${claude('entre', "    allowedTools: ['Read(a) {{poste.code}} Edit(b)']\n")}${claude('interieur', "    allowedTools: ['Bash(x (y) {{poste.code}})']\n")}`);
    const registry = load(b, { AgentX: { code: b.code, python: b.python } });
    assert.deepEqual(registry.actions, []);
    assert.equal(registry.errors.length, 5);
    for (const issue of registry.errors) assert.match(issue.message, /seulement entre les parenthèses d'une règle Outil/);
  });

  it('{{poste.fournisseur}} passe le contrôle d\'une valeur : parenthèse dans le dossier refusée', () => {
    const b = bench(`${DECLARE}actions:\n${claude('a', "    allowedTools: ['Edit({{poste.fournisseur}}/journal/**)']\n")}`);
    const odd = path.join(b.root, 'Agent (Y)', '.izy-os', 'actions.yaml');
    write(odd, `actions:\n${claude('a', "    allowedTools: ['Edit({{poste.fournisseur}}/journal/**)']\n")}`);
    const registry = loadRegistry(odd, { stationEnv: b.env, now: () => 0 });
    assert.deepEqual(registry.actions, []);
    assert.match(registry.errors[0].message, /dossier du fournisseur refusé \(caractère refusé/);
  });

  it('command et args hors action script, prepare hors action claude : refusés comme tout autre champ', () => {
    const b = bench(`${DECLARE}actions:\n${claude('c', "    command: '{{poste.python}}'\n")}  - id: s\n    label: S\n    runner: script\n    command: ../scripts/go.ps1\n    prepare: { command: '{{poste.python}}' }\n`);
    const registry = load(b, { AgentX: { code: b.code, python: b.python } });
    assert.deepEqual(registry.actions, []);
    const text = messages(registry).join('\n');
    assert.match(text, /command \| \{\{poste\.…\}\} interdit dans command/);
    assert.match(text, /prepare \| \{\{poste\.…\}\} interdit dans prepare/);
  });

  it('nom de valeur pris à Object.prototype (toString) : la configuration n\'y lit rien, le défaut vaut', () => {
    const b = bench(`provider: AgentX\nposte:\n  toString: { type: dossier, defaut: '%USERPROFILE%\\x' }\nactions:\n${claude('a', "    add_dirs: ['{{poste.toString}}']\n")}`);
    const x = dir(path.join(b.env.home, 'x'));
    const registry = load(b, {});
    assert.deepEqual(messages(registry), []);
    const a = actionOf(registry, 'a');
    assert.deepEqual(a.runner === 'claude' && a.addDirs, [x]);
  });

  it('référence non déclarée ou mal nommée : action refusée', () => {
    const b = bench(`${DECLARE}actions:\n${claude('a', "    add_dirs: ['{{poste.inconnu}}']\n")}${claude('b', "    allowedTools: ['Bash({{poste.mal-nom}} *)']\n")}`);
    const registry = load(b, { AgentX: { code: b.code, python: b.python } });
    assert.deepEqual(registry.actions, []);
    assert.match(messages(registry).join('\n'), /\{\{poste\.inconnu\}\} : valeur non déclarée/);
    assert.match(messages(registry).join('\n'), /nom de valeur refusé|mal formé/);
  });

  it('champ de chemin : la référence ouvre l\'entrée, suffixe relatif sans .. ; ailleurs, interdite', () => {
    const b = bench(`${DECLARE}actions:
${claude('milieu', "    add_dirs: ['C:/x/{{poste.code}}']\n")}${claude('remonte', "    add_dirs: ['{{poste.code}}/../autre']\n")}${claude('collé', "    add_dirs: ['{{poste.code}}x']\n")}  - id: consigne
    label: Consigne
    runner: claude
    prompt: "Lis {{poste.code}}."
  - id: profond
    label: Profond
    runner: claude
    prompt: "Fais."
    details: { quoi: "{{poste.code}}" }
`);
    const registry = load(b, { AgentX: { code: b.code, python: b.python } });
    assert.deepEqual(registry.actions, []);
    const text = messages(registry).join('\n');
    assert.match(text, /add_dirs \| \{\{poste\.…\}\} ou \{\{os\.…\}\} doit ouvrir le chemin/);
    assert.match(text, /add_dirs \| .*suffixe refusé/);
    assert.match(text, /add_dirs \| .*le suffixe commence par/);
    assert.match(text, /prompt \| \{\{poste\.…\}\} interdit dans prompt/);
    assert.match(text, /details \| \{\{poste\.…\}\} interdit dans details/);
  });

  it('déclaration fautive : type inconnu, nom réservé ou refusé, défaut hors profil ; inclus : ignoré avec avertissement', () => {
    const b = bench(`provider: AgentX
include: [inclus.yaml]
poste:
  code: { type: texte }
  fournisseur: { type: dossier }
  python: { type: fichier, defaut: 'C:\\Python\\python.exe' }
  temp: { type: dossier, defaut: '%LOCALAPPDATA%\\..\\x' }
  ok: { type: dossier, couleur: bleu }
actions: []
`);
    write(path.join(b.provider, '.izy-os', 'inclus.yaml'), `poste:\n  autre: { type: dossier }\nactions:\n${claude('inclus', "    add_dirs: ['{{poste.ok}}']\n")}`);
    const registry = load(b, { AgentX: { ok: b.code } });
    const text = messages(registry).join('\n');
    assert.match(text, /poste \| code : type « texte » inconnu/);
    assert.match(text, /poste \| « fournisseur » est réservé/);
    assert.match(text, /poste \| python : défaut refusé \(il commence par %USERPROFILE%/);
    assert.match(text, /poste \| temp : défaut refusé \(chemin relatif attendu/);
    assert.ok(registry.warnings.some((issue) => issue.field === 'poste' && /couleur/.test(issue.message)));
    assert.ok(registry.warnings.some((issue) => issue.field === 'poste' && /manifeste inclus/.test(issue.message)));
    // L'inclus résout contre les déclarations du manifeste qui l'inclut.
    const inclus = actionOf(registry, 'inclus');
    assert.deepEqual(inclus.runner === 'claude' && inclus.addDirs, [b.code]);
  });
});

describe('valeurs de poste : orphelines (D444) et octet près (D445)', () => {
  it('bloc poste: refusé en entier : une seule erreur, au manifeste, pas d\'orpheline en plus', () => {
    const b = bench(`provider: AgentX\nposte: [code]\nactions:\n${claude('sans')}`);
    const registry = load(b, { AgentX: { code: b.code } });
    assert.deepEqual(registry.errors.map((issue) => issue.field), ['poste']);
  });

  it('valeur réglée mais non déclarée, fournisseur inconnu, nom réservé : erreur visible', () => {
    const b = bench(`${DECLARE}actions:\n${claude('sans')}`);
    const registry = load(b, { AgentX: { code: b.code, codeTypo: b.code, fournisseur: b.code }, Fantome: { code: b.code } });
    assert.deepEqual(registry.actions.map((entry) => entry.id), ['sans']);
    assert.deepEqual(registry.errors.map((issue) => issue.field), ['poste.AgentX.codeTypo', 'poste.AgentX.fournisseur', 'poste.Fantome.code']);
    assert.match(registry.errors[0].message, /ne déclare pas/);
    assert.match(registry.errors[1].message, /réservée/);
    assert.match(registry.errors[2].message, /aucun fournisseur nommé « Fantome »/);
  });

  it('fournisseur découvert en attente : ses valeurs pré-remplies ne disent rien', () => {
    const b = bench(`actions:\n${claude('os')}`);
    const roots = dir(path.join(b.root, 'racine'));
    write(path.join(roots, 'AgentY', '.izy-os', 'actions.yaml'), `poste:\n  code: { type: dossier }\nactions:\n${claude('y')}`);
    const consent: ConsentRead = { state: 'ok', warnings: [], file: { schemaVersion: 1, providers: [] } };
    const registry = load(b, { AgentY: { code: b.code } }, {
      federation: { explicit: [], roots: [roots], consent, consentFile: path.join(b.root, 'state', 'fournisseurs.json') },
    });
    assert.deepEqual(registry.errors, []);
    assert.equal(registry.providers?.find((entry) => entry.name === 'AgentY')?.state, 'en-attente');
  });

  it('manifeste sans poste: : registre identique à l\'octet, avec ou sans table poste', () => {
    const b = bench(`provider: AgentX\nactions:\n${claude('a', "    add_dirs: ['../scripts']\n    allowedTools: ['Edit(journal/**)', 'Bash(git log *)']\n")}  - id: s\n    label: S\n    runner: script\n    command: ../scripts/go.ps1\n    args: ['{{now}}']\n`);
    const plain = loadRegistry(b.manifest, { now: () => 0 });
    assert.deepEqual(plain.errors, []);
    assert.deepEqual(load(b, undefined), plain);
    assert.deepEqual(load(b, {}), plain);
    assert.equal(JSON.stringify(load(b, { AgentX: {} })), JSON.stringify(plain));
  });
});
