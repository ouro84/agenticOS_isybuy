// CLI `agenticos sujet new | list` (ADR-0029, issue #36) : sorties et codes.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { readSubject } from '../src/subjects/store.ts';

const cli = path.join(import.meta.dirname, '..', 'src', 'cli.ts');
const registry = path.join(import.meta.dirname, 'fixtures', 'registry', 'parcours', 'actions.yaml');
let scratch: string;
let subjectsDir: string;
let config: string;

before(() => {
  scratch = mkdtempSync(path.join(tmpdir(), 'agenticos-sujet-cli-'));
  subjectsDir = path.join(scratch, 'sujets');
  config = path.join(scratch, 'config.yaml');
  writeFileSync(config, '');
});
after(() => rmSync(scratch, { recursive: true, force: true }));

function sujet(...args: string[]) {
  const result = spawnSync(process.execPath, [cli, 'sujet', ...args], {
    cwd: tmpdir(), encoding: 'utf8',
    env: { ...process.env, AGENTICOS_CONFIG: config, AGENTICOS_SUBJECTS_DIR: subjectsDir },
  });
  return { code: result.status, stdout: result.stdout, stderr: result.stderr };
}
const withRegistry = (...args: string[]) => sujet(...args, '--registry', registry);

describe('sujet new', () => {
  it('crée le sujet, code 0, id puis chemin sur stdout (A2)', () => {
    const result = withRegistry('new', '--titre', 'Facturation électronique, lot 2', '--parcours', 'produit', '--jira', 'IDT-1234');
    assert.equal(result.code, 0, result.stderr);
    const [first, second] = result.stdout.trim().split(/\r?\n/);
    assert.equal(first, 'Sujet facturation-electronique-lot-2');
    assert.equal(second, path.join(subjectsDir, 'facturation-electronique-lot-2', 'sujet.yaml'));
    const read = readSubject('facturation-electronique-lot-2', subjectsDir);
    assert.ok(read?.ok);
    assert.equal(read.subject.title, 'Facturation électronique, lot 2');
    assert.deepEqual(read.subject.jira, ['IDT-1234']);
    assert.equal(read.subject.journeyId, 'produit');
    assert.equal(read.subject.status, 'actif');
  });

  it('même commande : code 2 « Sujet déjà existant », fichier inchangé (A3)', () => {
    const file = path.join(subjectsDir, 'facturation-electronique-lot-2', 'sujet.yaml');
    const before = readFileSync(file, 'utf8');
    const result = withRegistry('new', '--titre', 'Facturation électronique, lot 2', '--parcours', 'produit', '--jira', 'IDT-9999');
    assert.equal(result.code, 2);
    assert.match(result.stderr, /Sujet déjà existant : facturation-electronique-lot-2/);
    assert.equal(readFileSync(file, 'utf8'), before);
  });

  it('parcours inconnu : code 2 avec les parcours connus, rien créé (A3) ; parcours en erreur inconnu aussi', () => {
    const result = withRegistry('new', '--titre', 'Autre', '--parcours', 'inexistant');
    assert.equal(result.code, 2);
    assert.match(result.stderr, /parcours inconnu : "inexistant" \(connus : produit, avec-orphelin\)/);
    assert.ok(!existsSync(path.join(subjectsDir, 'autre')));
    assert.equal(withRegistry('new', '--titre', 'Autre', '--parcours', 'en-erreur').code, 2);
  });

  it('--jira répétable et séparé par des virgules, --notion, --id', () => {
    const result = withRegistry(
      'new', '--titre', 'Multi', '--parcours', 'produit', '--jira', 'IDT-1,IDT-2', '--jira', ' IDT-3 ', '--notion', 'https://www.notion.so/x-1', '--id', 'mon-multi',
    );
    assert.equal(result.code, 0, result.stderr);
    const read = readSubject('mon-multi', subjectsDir);
    assert.ok(read?.ok);
    assert.deepEqual(read.subject.jira, ['IDT-1', 'IDT-2', 'IDT-3']);
    assert.equal(read.subject.notion, 'https://www.notion.so/x-1');
  });

  it('--notion vide : sujet local', () => {
    assert.equal(withRegistry('new', '--titre', 'Local', '--parcours', 'produit', '--notion', '').code, 0);
    const read = readSubject('local', subjectsDir);
    assert.ok(read?.ok && read.subject.notion === null);
  });

  const refused: [string, string[], RegExp][] = [
    ['titre absent', ['--parcours', 'produit'], /--titre manquant/],
    ['parcours absent', ['--titre', 'T'], /--parcours manquant/],
    ['URL refusée', ['--titre', 'T1', '--parcours', 'produit', '--notion', 'ftp://x'], /notion/],
    ['clé Jira refusée', ['--titre', 'T2', '--parcours', 'produit', '--jira', 'idt-1'], /clé Jira refusée/],
    ['plus de 20 clés', ['--titre', 'T3', '--parcours', 'produit', '--jira', Array.from({ length: 21 }, (_, i) => `IDT-${i + 1}`).join(',')], /20 clés/],
    ['id invalide', ['--titre', 'T4', '--parcours', 'produit', '--id', 'Pas Bon'], /id de sujet invalide/],
    ['nom réservé', ['--titre', 'T5', '--parcours', 'produit', '--id', 'con'], /id de sujet invalide/],
    ['titre sans slug', ['--titre', '!!!', '--parcours', 'produit'], /--id attendu/],
    ['titre qui donne un nom réservé', ['--titre', 'Nul', '--parcours', 'produit'], /--id attendu/],
    ['option inconnue', ['--titre', 'T', '--parcours', 'produit', '--couleur', 'x'], /couleur/],
  ];
  for (const [label, args, message] of refused) {
    it(`${label} : code 2`, () => {
      const result = withRegistry('new', ...args);
      assert.equal(result.code, 2);
      assert.match(result.stderr, message);
    });
  }

  it('écriture impossible : code 1', () => {
    const blocked = path.join(scratch, 'fichier');
    writeFileSync(blocked, 'x');
    const result = spawnSync(process.execPath, [cli, 'sujet', 'new', '--titre', 'T', '--parcours', 'produit', '--registry', registry], {
      cwd: tmpdir(), encoding: 'utf8', env: { ...process.env, AGENTICOS_CONFIG: config, AGENTICOS_SUBJECTS_DIR: blocked },
    });
    assert.equal(result.status, 1);
  });
});

describe('sujet sans sous-commande, sujet list', () => {
  it('sans sous-commande ou inconnue : usage, code 2', () => {
    for (const args of [[], ['inconnue']]) {
      const result = sujet(...args);
      assert.equal(result.code, 2);
      assert.match(result.stderr, /Usage : agenticos/);
    }
  });

  it('aucun sujet : « (aucun sujet) », code 0', () => {
    const empty = path.join(scratch, 'vide');
    const result = spawnSync(process.execPath, [cli, 'sujet', 'list'], {
      cwd: tmpdir(), encoding: 'utf8', env: { ...process.env, AGENTICOS_CONFIG: config, AGENTICOS_SUBJECTS_DIR: empty },
    });
    assert.equal(result.status, 0);
    assert.equal(result.stdout.trim(), '(aucun sujet)');
  });

  it('table : actifs d\'abord, puis id ; colonnes ID STATUT PARCOURS JIRA TITRE', () => {
    mkdirSync(path.join(subjectsDir, 'a-clos'));
    writeFileSync(path.join(subjectsDir, 'a-clos', 'sujet.yaml'), 'titre: Ancien\nparcours: produit\nstatut: clos\n');
    const result = sujet('list');
    assert.equal(result.code, 0, result.stderr);
    const lines = result.stdout.trim().split(/\r?\n/);
    assert.match(lines[0], /^ID\s+STATUT\s+PARCOURS\s+JIRA\s+TITRE$/);
    const ids = lines.slice(1).map((line) => line.split(/\s+/)[0]);
    assert.deepEqual(ids, ['facturation-electronique-lot-2', 'local', 'mon-multi', 'a-clos']);
    assert.match(lines[1], /actif\s+produit\s+IDT-1234\s+Facturation électronique, lot 2$/);
    assert.match(lines[3], /IDT-1,IDT-2,IDT-3/);
  });

  it('--json : { subjects, invalid, issues }', () => {
    const result = sujet('list', '--json');
    assert.equal(result.code, 0);
    const data = JSON.parse(result.stdout) as { subjects: { id: string }[]; invalid: unknown[]; issues: unknown[] };
    assert.equal(data.subjects.length, 4);
    assert.deepEqual(data.invalid, []);
    assert.deepEqual(data.issues, []);
  });

  it('un sujet illisible et un problème de dossier : sur stderr, code 1, les valides restent listés', () => {
    mkdirSync(path.join(subjectsDir, 'casse'));
    writeFileSync(path.join(subjectsDir, 'casse', 'sujet.yaml'), 'titre: [\n');
    mkdirSync(path.join(subjectsDir, 'Mauvais-Nom'));
    const result = sujet('list');
    assert.equal(result.code, 1);
    assert.match(result.stdout, /facturation-electronique-lot-2/);
    assert.match(result.stderr, /Sujet illisible : casse \(YAML illisible/);
    assert.match(result.stderr, /Problème : dossier ignoré : nom "Mauvais-Nom" invalide/);
    const json = sujet('list', '--json');
    assert.equal(json.code, 1);
    assert.equal((JSON.parse(json.stdout) as { invalid: unknown[] }).invalid.length, 1);
  });
});

describe('sujet new --document (#38, lot C)', () => {
  const create = (id: string, ...documents: string[]) =>
    withRegistry('new', `--titre=Doc ${id}`, '--parcours=produit', `--id=${id}`, ...documents.map((value) => `--document=${value}`));
  const docs = (id: string) => {
    const read = readSubject(id, subjectsDir);
    assert.ok(read?.ok);
    return read.subject.documents;
  };

  it('URL seule : { titre: null, url }', () => {
    assert.equal(create('doc-a', 'https://x.test/d').code, 0);
    assert.deepEqual(docs('doc-a'), [{ title: null, url: 'https://x.test/d' }]);
  });

  it('titre puis URL, ordre gardé, titre contenant `|` (tout ce qui précède le dernier `|`)', () => {
    assert.equal(create('doc-b', 'Cadrage|https://x.test/1', 'A|B|https://x.test/2', 'https://x.test/3').code, 0);
    assert.deepEqual(docs('doc-b'), [
      { title: 'Cadrage', url: 'https://x.test/1' }, { title: 'A|B', url: 'https://x.test/2' }, { title: null, url: 'https://x.test/3' },
    ]);
  });

  it('titre qui commence par `-` accepté', () => {
    assert.equal(create('doc-c', '-x|https://x.test/d').code, 0);
    assert.deepEqual(docs('doc-c'), [{ title: '-x', url: 'https://x.test/d' }]);
  });

  const refused: [string, string[]][] = [
    ['ftp://', ['ftp://x.test/d']],
    ['URL avec identifiants', ['https://u:p@x.test/d']],
    ['titre multi-ligne', ['a\nb|https://x.test/d']],
    ['titre vide devant le `|`', ['|https://x.test/d']],
    ['URL contenant `|`', ['T|https://x.test/a|b']],
    ['titre de plus de 120 caractères', [`${'t'.repeat(121)}|https://x.test/d`]],
    ['51 documents', Array.from({ length: 51 }, (_, i) => `https://x.test/${i}`)],
  ];
  for (const [label, documents] of refused) {
    it(`${label} : code 2, aucun dossier créé`, () => {
      const result = create('doc-refus', ...documents);
      assert.equal(result.code, 2, result.stderr);
      assert.match(result.stderr, /document/);
      assert.equal(existsSync(path.join(subjectsDir, 'doc-refus')), false);
    });
  }

  it('50 documents acceptés', () => {
    assert.equal(create('doc-max', ...Array.from({ length: 50 }, (_, i) => `https://x.test/${i}`)).code, 0);
    assert.equal(docs('doc-max').length, 50);
  });
});

describe('sujet attach (#76, ADR-0044)', () => {
  const id = 'pj-cli';
  before(() => {
    assert.equal(withRegistry('new', '--titre', 'Pièces jointes CLI', '--parcours', 'produit', '--id', id).code, 0);
  });
  const dropped = (name: string, content = 'contenu') => {
    const file = path.join(scratch, name);
    writeFileSync(file, content);
    return file;
  };

  it('--fichier : copie, sortie « Pièce jointe ajoutée : <nom> », code 0', () => {
    const result = sujet('attach', `--fichier=${dropped('cahier.pdf')}`, '--', id);
    assert.equal(result.code, 0, result.stderr);
    assert.equal(result.stdout.trim(), 'Pièce jointe ajoutée : cahier.pdf');
    assert.equal(readFileSync(path.join(subjectsDir, id, 'pj', 'cahier.pdf'), 'utf8'), 'contenu');
  });

  it('--fichier --nom : le nom d\'origine prime, doublon en -2', () => {
    const file = dropped('depot-1234.part');
    assert.equal(sujet('attach', `--fichier=${file}`, '--nom=Verbatims.csv', '--', id).stdout.trim(), 'Pièce jointe ajoutée : Verbatims.csv');
    assert.equal(sujet('attach', `--fichier=${file}`, '--nom=verbatims.csv', '--', id).stdout.trim(), 'Pièce jointe ajoutée : verbatims-2.csv');
  });

  it('--url --titre : ligne ajoutée à documents, code 0', () => {
    const result = sujet('attach', '--url=https://figma.example/x', '--titre=Maquette', '--', id);
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /Pièce jointe ajoutée/);
    const read = readSubject(id, subjectsDir);
    assert.ok(read?.ok);
    assert.deepEqual(read.subject.documents, [{ title: 'Maquette', url: 'https://figma.example/x' }]);
  });

  it('ni --url ni --fichier, ou les deux : code 2', () => {
    assert.equal(sujet('attach', '--', id).code, 2);
    const both = sujet('attach', '--url=https://a.example/', `--fichier=${dropped('x.txt')}`, '--', id);
    assert.equal(both.code, 2);
    assert.match(both.stderr, /exactement/);
  });

  it('--titre sans --url, --nom sans --fichier : code 2', () => {
    assert.equal(sujet('attach', `--fichier=${dropped('y.txt')}`, '--titre=x', '--', id).code, 2);
    assert.equal(sujet('attach', '--url=https://a.example/', '--nom=x', '--', id).code, 2);
  });

  it('id invalide ou manquant, argument en trop : code 2', () => {
    assert.equal(sujet('attach', '--url=https://a.example/', '--', '../x').code, 2);
    assert.equal(sujet('attach', '--url=https://a.example/').code, 2);
    assert.equal(sujet('attach', '--url=https://a.example/', '--', id, 'autre').code, 2);
  });

  it('refus du module : code 2 et message « Ajout impossible : » (type refusé, sujet inconnu)', () => {
    const exe = sujet('attach', `--fichier=${dropped('setup.exe')}`, '--', id);
    assert.equal(exe.code, 2);
    assert.match(exe.stderr, /^Ajout impossible : /);
    const unknown = sujet('attach', '--url=https://a.example/', '--', 'inconnu');
    assert.equal(unknown.code, 2);
    assert.match(unknown.stderr, /Ajout impossible : sujet introuvable/);
  });

  it('l\'aide cite sujet attach', () => {
    const help = spawnSync(process.execPath, [cli, '--help'], { cwd: tmpdir(), encoding: 'utf8', env: { ...process.env, AGENTICOS_CONFIG: config } });
    assert.match(`${help.stdout}${help.stderr}`, /sujet attach --url/);
  });
});
