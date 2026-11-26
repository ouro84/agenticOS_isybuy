// Sujets (ADR-0029, issue #36) : lecture et validation de sujet.yaml, liste, signature, création, rattachement.

import assert from 'node:assert/strict';
import { lstatSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import {
  attachableSubject, createSubject, inheritedSubject, isReservedName, listSubjects, MAX_SUBJECT_BYTES, MAX_SUBJECTS, parseSubject,
  readSubject, serializeSubject, slugify, subjectPath, subjectsSignature,
} from '../src/subjects/store.ts';
import type { Subject } from '../src/subjects/store.ts';

let root: string;
let counter = 0;
before(() => {
  root = mkdtempSync(path.join(tmpdir(), 'agenticos-subjects-'));
});
after(() => rmSync(root, { recursive: true, force: true }));

const freshDir = () => {
  const dir = path.join(root, `d${++counter}`);
  mkdirSync(dir, { recursive: true });
  return dir;
};
const put = (dir: string, id: string, content: string | Buffer) => {
  mkdirSync(path.join(dir, id), { recursive: true });
  writeFileSync(path.join(dir, id, 'sujet.yaml'), content);
};

const VALID = `titre: Facturation électronique, lot 2
parcours: produit
notion: https://www.notion.so/isybuy/Facturation-lot-2-0123456789abcdef
jira: [IDT-1234, IDT-1240]
documents:
  - { titre: Cadrage, url: https://www.notion.so/isybuy/Cadrage-abcdef }
statut: actif
createdAt: 2026-11-24T10:12:00.000Z
`;

const ok = (text: string, id = 'sujet-test') => {
  const read = parseSubject(id, text);
  assert.ok(read.ok, read.ok ? '' : read.error);
  return read.subject;
};
const refused = (text: string) => {
  const read = parseSubject('sujet-test', text);
  assert.ok(!read.ok, 'devait être illisible');
  return read.error;
};

describe('parseSubject', () => {
  it('fichier complet', () => {
    assert.deepEqual(ok(VALID), {
      id: 'sujet-test', title: 'Facturation électronique, lot 2', journeyId: 'produit',
      notion: 'https://www.notion.so/isybuy/Facturation-lot-2-0123456789abcdef', jira: ['IDT-1234', 'IDT-1240'],
      documents: [{ title: 'Cadrage', url: 'https://www.notion.so/isybuy/Cadrage-abcdef' }], status: 'actif',
      createdAt: '2026-11-24T10:12:00.000Z', warnings: [],
    });
  });

  it('minimum : titre, parcours, statut ; le reste prend sa valeur neutre', () => {
    assert.deepEqual(ok('titre: T\nparcours: p\nstatut: clos\n'), {
      id: 'sujet-test', title: 'T', journeyId: 'p', notion: null, jira: [], documents: [], status: 'clos', createdAt: null, warnings: [],
    });
  });

  it('champs fatals : titre, parcours, statut', () => {
    assert.match(refused('parcours: p\nstatut: actif\n'), /^titre : /);
    assert.match(refused('titre: "  "\nparcours: p\nstatut: actif\n'), /^titre : /);
    assert.match(refused(`titre: ${'a'.repeat(121)}\nparcours: p\nstatut: actif\n`), /120 caractères/);
    assert.match(refused('titre: "a\\nb"\nparcours: p\nstatut: actif\n'), /une seule ligne/);
    assert.match(refused('titre: [a]\nparcours: p\nstatut: actif\n'), /^titre : /);
    assert.match(refused('titre: T\nstatut: actif\n'), /^parcours : /);
    assert.match(refused('titre: T\nparcours: Pas-Bon\nstatut: actif\n'), /^parcours : /);
    assert.match(refused('titre: T\nparcours: ../x\nstatut: actif\n'), /^parcours : /);
    assert.match(refused('titre: T\nparcours: p\n'), /^statut : actif ou clos/);
    assert.match(refused('titre: T\nparcours: p\nstatut: fini\n'), /^statut : actif ou clos/);
  });

  it('YAML invalide, clé en double, racine non table', () => {
    assert.match(refused('titre: [\n'), /YAML illisible/);
    assert.match(refused('titre: A\ntitre: B\nparcours: p\nstatut: actif\n'), /YAML illisible/);
    assert.match(refused('- a\n- b\n'), /table de clés/);
    assert.match(refused(''), /table de clés/);
  });

  it('notion fautive : ignorée avec avertissement, le sujet reste lisible', () => {
    for (const bad of ['ftp://x.fr/a', 'javascript:alert(1)', 'https://moi:mdp@x.fr/a', 'pas une url', '12']) {
      const subject = ok(`titre: T\nparcours: p\nstatut: actif\nnotion: "${bad}"\n`);
      assert.equal(subject.notion, null, bad);
      assert.match(subject.warnings[0], /^notion ignorée/);
    }
    assert.equal(ok('titre: T\nparcours: p\nstatut: actif\nnotion: ""\n').notion, null);
    assert.equal(ok('titre: T\nparcours: p\nstatut: actif\nnotion: ~\n').warnings.length, 0);
  });

  it('jira : clés fautives ignorées, doublon retiré, plus de 20 coupé, non-liste vide', () => {
    const subject = ok('titre: T\nparcours: p\nstatut: actif\njira: [IDT-1, idt-2, IDT-1, "IDT-0", "IDT-01", IDT-3, 12]\n');
    assert.deepEqual(subject.jira, ['IDT-1', 'IDT-3']);
    assert.equal(subject.warnings.length, 4);
    const many = Array.from({ length: 22 }, (_, i) => `IDT-${i + 1}`).join(', ');
    const capped = ok(`titre: T\nparcours: p\nstatut: actif\njira: [${many}]\n`);
    assert.equal(capped.jira.length, 20);
    assert.match(capped.warnings[0], /2 clé\(s\) Jira au-delà de 20/);
    const notList = ok('titre: T\nparcours: p\nstatut: actif\njira: IDT-1\n');
    assert.deepEqual(notList.jira, []);
    assert.match(notList.warnings[0], /^jira ignorée/);
  });

  it('avertissements plafonnés à 10 par champ, plus une ligne « … et N autres »', () => {
    const keys = Array.from({ length: 15 }, (_, i) => `mauvaise${i}`).join(', ');
    const docs = Array.from({ length: 14 }, () => '  - { titre: X, url: pas-une-url }').join('\n');
    const subject = ok(`titre: T\nparcours: p\nstatut: actif\njira: [${keys}, IDT-1]\ndocuments:\n${docs}\n`);
    assert.deepEqual(subject.jira, ['IDT-1']);
    const jiraLines = subject.warnings.filter((line) => /Jira/.test(line));
    assert.equal(jiraLines.length, 11);
    assert.equal(jiraLines[10], '… et 5 autres clés Jira ignorées');
    const docLines = subject.warnings.filter((line) => /document/.test(line));
    assert.equal(docLines.length, 11);
    assert.equal(docLines[10], '… et 4 autres documents ignorés');
  });

  it('documents : élément fautif ignoré, titre facultatif, plafond de 50', () => {
    const subject = ok(`titre: T
parcours: p
statut: actif
documents:
  - { titre: A, url: https://x.fr/a }
  - { url: https://x.fr/b }
  - { titre: Sans url }
  - { titre: Mauvaise, url: "file:///c:/secret" }
  - texte
`);
    assert.deepEqual(subject.documents, [{ title: 'A', url: 'https://x.fr/a' }, { title: null, url: 'https://x.fr/b' }]);
    assert.equal(subject.warnings.length, 3);
    const many = Array.from({ length: 52 }, (_, i) => `  - { url: https://x.fr/${i} }`).join('\n');
    const capped = ok(`titre: T\nparcours: p\nstatut: actif\ndocuments:\n${many}\n`);
    assert.equal(capped.documents.length, 50);
    assert.match(capped.warnings.at(-1)!, /documents au-delà de 50/);
    assert.match(ok('titre: T\nparcours: p\nstatut: actif\ndocuments: x\n').warnings[0], /documents ignorés/);
  });

  it('createdAt fautif : null avec avertissement ; clé inconnue ignorée avec avertissement', () => {
    const subject = ok('titre: T\nparcours: p\nstatut: actif\ncreatedAt: hier\ncouleur: bleu\n');
    assert.equal(subject.createdAt, null);
    assert.equal(subject.warnings.length, 2);
    assert.ok(subject.warnings.some((warning) => /createdAt ignorée/.test(warning)));
    assert.ok(subject.warnings.some((warning) => /clé inconnue "couleur" ignorée/.test(warning)));
  });

  it('plus de 64 Ko : illisible ; alias en excès : illisible', () => {
    assert.match(refused(`titre: T\nparcours: p\nstatut: actif\n# ${'x'.repeat(MAX_SUBJECT_BYTES)}\n`), /trop grand/);
    const anchors = 'a: &a [1,2]\n' + Array.from({ length: 30 }, (_, i) => `k${i}: *a`).join('\n');
    assert.match(refused(`titre: T\nparcours: p\nstatut: actif\n${anchors}\n`), /YAML illisible/);
  });

  it('un message ne cite jamais un chemin absolu', () => {
    assert.doesNotMatch(refused('titre: [\n'), /[A-Z]:\\/);
  });
});

describe('readSubject', () => {
  it('absent : null ; fichier présent : lu ; BOM UTF-8 accepté', () => {
    const dir = freshDir();
    assert.equal(readSubject('rien', dir), null);
    mkdirSync(path.join(dir, 'vide'));
    assert.equal(readSubject('vide', dir), null);
    put(dir, 'bom', Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(VALID, 'utf8')]));
    const read = readSubject('bom', dir);
    assert.ok(read?.ok);
    assert.equal(read.subject.title, 'Facturation électronique, lot 2');
  });

  it('UTF-16 et octets invalides : illisible avec « réenregistrer en UTF-8 »', () => {
    const dir = freshDir();
    put(dir, 'u16', Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(VALID, 'utf16le')]));
    put(dir, 'latin', Buffer.from('titre: Caf\xe9\nparcours: p\nstatut: actif\n', 'latin1'));
    for (const id of ['u16', 'latin']) {
      const read = readSubject(id, dir);
      assert.ok(read && !read.ok);
      assert.match(read.error, /réenregistrer en UTF-8/);
    }
  });

  it('fichier de plus de 64 Ko : illisible sans être lu', () => {
    const dir = freshDir();
    put(dir, 'gros', `titre: T\nparcours: p\nstatut: actif\n# ${'x'.repeat(MAX_SUBJECT_BYTES)}\n`);
    const read = readSubject('gros', dir);
    assert.ok(read && !read.ok);
    assert.match(read.error, /trop grand/);
  });

  it('id hors motif ou nom réservé : null, aucun accès au disque', () => {
    const dir = freshDir();
    for (const id of ['../x', 'A', '', 'con', 'nul', 'com1', 'lpt9', 'a'.repeat(65)]) assert.equal(readSubject(id, dir), null, id);
  });

  it('lien symbolique ou jonction refusé (dossier et fichier)', (t) => {
    const dir = freshDir();
    const real = freshDir();
    put(real, 'cible', VALID);
    try {
      symlinkSync(path.join(real, 'cible'), path.join(dir, 'lien'), 'junction');
    } catch {
      t.skip('liens non permis sur ce poste');
      return;
    }
    const folder = readSubject('lien', dir);
    assert.ok(folder && !folder.ok);
    assert.match(folder.error, /lien refusé/);
    mkdirSync(path.join(dir, 'fichier'));
    try {
      symlinkSync(path.join(real, 'cible', 'sujet.yaml'), path.join(dir, 'fichier', 'sujet.yaml'), 'file');
    } catch {
      t.skip('lien symbolique de fichier non permis sur ce poste (EPERM) : couvert par le test à lstat injecté');
      return;
    }
    const file = readSubject('fichier', dir);
    assert.ok(file && !file.ok);
    assert.match(file.error, /lien refusé/);
  });

  it('sujet.yaml en lien symbolique refusé (lstat injecté, sans droit de créer un lien)', () => {
    const dir = freshDir();
    put(dir, 'fichier', VALID);
    const lstat = ((target: string, ...rest: unknown[]) => {
      const stats = (lstatSync as (...args: unknown[]) => import('node:fs').Stats)(target, ...rest);
      return path.basename(target) === 'sujet.yaml' ? Object.assign(Object.create(Object.getPrototypeOf(stats)), stats, { isSymbolicLink: () => true }) : stats;
    }) as typeof lstatSync;
    const file = readSubject('fichier', dir, lstat);
    assert.ok(file && !file.ok);
    assert.match(file.error, /lien refusé : sujet\.yaml est un lien symbolique/);
    assert.ok(readSubject('fichier', dir)?.ok, 'sans injection, le même sujet se lit');
  });

  it('casse : un dossier ABC n\'est pas lisible par l\'id abc (NTFS ignore la casse, listSubjects l\'écarte)', () => {
    const dir = freshDir();
    put(dir, 'ABC', VALID);
    assert.equal(readSubject('abc', dir), null);
    assert.deepEqual(listSubjects(dir).subjects, []);
    const exact = freshDir();
    put(exact, 'abc', VALID);
    assert.ok(readSubject('abc', exact)?.ok);
  });
});

describe('listSubjects et subjectsSignature', () => {
  it('dossier absent : liste vide sans problème', () => {
    assert.deepEqual(listSubjects(path.join(root, 'absent')), { subjects: [], invalid: [], issues: [] });
    assert.equal(subjectsSignature(path.join(root, 'absent')), 'absent');
  });

  it('valides triés par id, illisibles à part, nom hors motif et dossier vide en problème', () => {
    const dir = freshDir();
    put(dir, 'b-sujet', VALID);
    put(dir, 'a-sujet', VALID);
    put(dir, 'casse', 'titre: [\n');
    put(dir, 'Majuscule', VALID);
    put(dir, 'con', VALID);
    mkdirSync(path.join(dir, 'sans-fichier'));
    writeFileSync(path.join(dir, 'fichier-seul.txt'), 'x');
    const listing = listSubjects(dir);
    assert.deepEqual(listing.subjects.map((subject) => subject.id), ['a-sujet', 'b-sujet']);
    assert.deepEqual(listing.invalid.map((entry) => entry.id), ['casse']);
    assert.equal(listing.issues.length, 3);
    assert.ok(listing.issues.some((issue) => /"Majuscule" invalide/.test(issue)));
    assert.ok(listing.issues.some((issue) => /"con" invalide/.test(issue)));
    assert.ok(listing.issues.some((issue) => /sans-fichier sans sujet\.yaml/.test(issue)));
    for (const issue of listing.issues) assert.doesNotMatch(issue, /[A-Z]:\\/);
  });

  it('jonction : sujet illisible, jamais suivie', (t) => {
    const dir = freshDir();
    const real = freshDir();
    put(real, 'cible', VALID);
    try {
      symlinkSync(path.join(real, 'cible'), path.join(dir, 'lien'), 'junction');
    } catch {
      t.skip('liens non permis sur ce poste');
      return;
    }
    const listing = listSubjects(dir);
    assert.deepEqual(listing.subjects, []);
    assert.deepEqual(listing.invalid.map((entry) => entry.id), ['lien']);
  });

  it('plafond de 500 sujets : les suivants sont ignorés avec un problème', () => {
    const dir = freshDir();
    for (let i = 0; i < MAX_SUBJECTS + 3; i++) put(dir, `s${String(i).padStart(4, '0')}`, 'titre: T\nparcours: p\nstatut: actif\n');
    const listing = listSubjects(dir);
    assert.equal(listing.subjects.length, MAX_SUBJECTS);
    assert.deepEqual(listing.issues, ['plafond de 500 sujets atteint : 3 dossier(s) ignoré(s)']);
  });

  it('signature : même plafond que listSubjects, les dossiers au nom hors motif ne le consomment pas', () => {
    const dir = freshDir();
    for (let i = 0; i < 5; i++) mkdirSync(path.join(dir, `Hors${i}`));
    const minimal = 'titre: T\nparcours: p\nstatut: actif\n';
    for (let i = 0; i < MAX_SUBJECTS; i++) put(dir, `s${String(i).padStart(4, '0')}`, minimal);
    const base = subjectsSignature(dir);
    // Le 500e sujet (le dernier listé) change : la signature doit le voir.
    utimesSync(path.join(dir, `s${String(MAX_SUBJECTS - 1).padStart(4, '0')}`, 'sujet.yaml'), new Date(2020, 0, 1), new Date(2020, 0, 1));
    assert.notEqual(subjectsSignature(dir), base);
    // Au-delà du plafond, un dossier de plus ne change pas ce que listSubjects rend (le message de plafond, lui, change une fois).
    put(dir, 'zzzz1', minimal);
    const capped = subjectsSignature(dir);
    assert.ok(capped.endsWith('|plafond'));
    put(dir, 'zzzz2', minimal);
    assert.equal(subjectsSignature(dir), capped);
  });

  it('la signature change avec un fichier modifié, ajouté ou retiré, et pas autrement', () => {
    const dir = freshDir();
    put(dir, 'un', VALID);
    const base = subjectsSignature(dir);
    assert.equal(subjectsSignature(dir), base);
    const file = path.join(dir, 'un', 'sujet.yaml');
    const later = new Date(Date.now() + 60_000);
    utimesSync(file, later, later);
    const touched = subjectsSignature(dir);
    assert.notEqual(touched, base);
    writeFileSync(file, `${VALID}# plus long\n`);
    utimesSync(file, later, later);
    assert.notEqual(subjectsSignature(dir), touched);
    put(dir, 'deux', VALID);
    const two = subjectsSignature(dir);
    assert.notEqual(two, touched);
    rmSync(path.join(dir, 'deux'), { recursive: true });
    assert.notEqual(subjectsSignature(dir), two);
  });
});

describe('slugify et noms réservés', () => {
  it('accents retirés, œ, æ, ß, ponctuation en tirets', () => {
    assert.equal(slugify('Facturation électronique, lot 2'), 'facturation-electronique-lot-2');
    assert.equal(slugify('Cœur de l\'Œuvre — Æon ß'), 'coeur-de-l-oeuvre-aeon-ss');
    assert.equal(slugify('  ??? Déjà  vu !! '), 'deja-vu');
    assert.equal(slugify('Ça va'), 'ca-va');
  });

  it('64 caractères au plus, sans tiret final', () => {
    const slug = slugify(`${'a'.repeat(63)} bbbb`)!;
    assert.equal(slug.length, 63);
    assert.ok(!slug.endsWith('-'));
    assert.equal(slugify('x'.repeat(100))!.length, 64);
  });

  it('titre sans lettre ni chiffre, nom de périphérique Windows : null', () => {
    assert.equal(slugify('!!! ???'), null);
    assert.equal(slugify('日本語'), null);
    assert.equal(slugify('CON'), null);
    assert.equal(slugify('Com1'), null);
    assert.equal(slugify('lpt9'), null);
    assert.equal(slugify('con-1'), 'con-1');
    assert.ok(isReservedName('NUL') && isReservedName('aux') && isReservedName('prn') && !isReservedName('console'));
  });

  it('subjectPath lève hors motif ou pour un nom réservé', () => {
    assert.throws(() => subjectPath('../x'), /invalide/);
    assert.throws(() => subjectPath('con'), /invalide/);
    assert.equal(subjectPath('ok-1', 'sujet.yaml', 'C:\\d'), path.join('C:\\d', 'ok-1', 'sujet.yaml'));
  });
});

describe('createSubject et serializeSubject', () => {
  const known = (id: string) => id === 'produit';
  const now = () => new Date('2026-11-24T10:12:00.000Z');

  it('crée dossier et fichier ; relu, le sujet est identique (A2)', () => {
    const dir = freshDir();
    const created = createSubject(
      { title: 'Facturation électronique, lot 2', journeyId: 'produit', notion: 'https://www.notion.so/isybuy/F-1', jira: ['IDT-1234'] },
      { knownJourney: known, dir, now },
    );
    assert.ok(created.ok);
    assert.equal(created.subject.id, 'facturation-electronique-lot-2');
    assert.equal(created.file, path.join(dir, 'facturation-electronique-lot-2', 'sujet.yaml'));
    const read = readSubject('facturation-electronique-lot-2', dir);
    assert.ok(read?.ok);
    assert.deepEqual(read.subject, created.subject);
    assert.equal(read.subject.status, 'actif');
    assert.equal(read.subject.createdAt, '2026-11-24T10:12:00.000Z');
  });

  it('sujet local : notion vide, listes vides, commentaire de tête, lisible', () => {
    const dir = freshDir();
    const created = createSubject({ title: 'Local', journeyId: 'produit' }, { knownJourney: known, dir, now });
    assert.ok(created.ok);
    const text = serializeSubject(created.subject);
    assert.match(text, /^# Sujet iZy OS \(ADR-0029\)/);
    assert.match(text, /^notion: ''$/m);
    assert.match(text, /^jira: \[\]$/m);
    assert.match(text, /^documents: \[\]$/m);
    assert.deepEqual(readSubject('local', dir)?.ok && readSubject('local', dir), { ok: true, subject: created.subject });
  });

  it('aller-retour de serializeSubject avec caractères spéciaux et documents', () => {
    const subject: Subject = {
      id: 'x-1', title: 'Titre: « avec #dièse », \'apostrophe\' et "guillemets"', journeyId: 'produit', notion: 'https://x.fr/a?b=1&c=2',
      jira: ['IDT-1', 'ABC_D-22'], documents: [{ title: 'Cadrage: v2', url: 'https://x.fr/c' }, { title: null, url: 'https://x.fr/d' }],
      status: 'clos', createdAt: '2026-11-24T10:12:00.000Z', warnings: [],
    };
    assert.deepEqual(parseSubject('x-1', serializeSubject(subject)), { ok: true, subject });
  });

  it('id pris : refus, fichier inchangé (A3)', () => {
    const dir = freshDir();
    const input = { title: 'Même titre', journeyId: 'produit' };
    assert.ok(createSubject(input, { knownJourney: known, dir, now }).ok);
    const before = readSubject('meme-titre', dir);
    const second = createSubject({ ...input, jira: ['IDT-9'] }, { knownJourney: known, dir, now });
    assert.deepEqual(second, { ok: false, code: 'taken', error: 'Sujet déjà existant : meme-titre' });
    assert.deepEqual(readSubject('meme-titre', dir), before);
  });

  const invalid: [string, Parameters<typeof createSubject>[0], RegExp][] = [
    ['parcours inconnu', { title: 'T', journeyId: 'autre' }, /parcours inconnu : autre/],
    ['parcours hors motif', { title: 'T', journeyId: '../x' }, /parcours inconnu/],
    ['titre vide', { title: '  ', journeyId: 'produit' }, /^titre : /],
    ['titre trop long', { title: 'a'.repeat(121), journeyId: 'produit' }, /120 caractères/],
    ['notion refusée', { title: 'T', journeyId: 'produit', notion: 'ftp://x' }, /^notion : /],
    ['clé Jira refusée', { title: 'T', journeyId: 'produit', jira: ['idt-1'] }, /clé Jira refusée/],
    ['plus de 20 clés', { title: 'T', journeyId: 'produit', jira: Array.from({ length: 21 }, (_, i) => `IDT-${i + 1}`) }, /20 clés Jira au plus/],
    ['id invalide', { title: 'T', journeyId: 'produit', id: 'Pas Bon' }, /id de sujet invalide/],
    ['id réservé', { title: 'T', journeyId: 'produit', id: 'con' }, /id de sujet invalide/],
    ['document : URL ftp', { title: 'T', journeyId: 'produit', documents: [{ title: null, url: 'ftp://x' }] }, /^document 1 : /],
    ['document : titre multi-ligne', { title: 'T', journeyId: 'produit', documents: [{ title: 'a\nb', url: 'https://x.test' }] }, /^document 1 : titre : /],
    ['plus de 50 documents', { title: 'T', journeyId: 'produit', documents: Array.from({ length: 51 }, (_, i) => ({ title: null, url: `https://x.test/${i}` })) }, /50 documents au plus/],
    ['titre sans slug', { title: '!!!', journeyId: 'produit' }, /--id attendu/],
    ['titre qui donne un nom réservé', { title: 'NUL', journeyId: 'produit' }, /--id attendu/],
  ];
  for (const [label, input, message] of invalid) {
    it(`${label} : refus, aucun dossier créé`, () => {
      const dir = freshDir();
      const result = createSubject(input, { knownJourney: known, dir, now });
      assert.ok(!result.ok && result.code === 'invalid', JSON.stringify(result));
      assert.match(result.error, message);
      assert.deepEqual(listSubjects(dir), { subjects: [], invalid: [], issues: [] });
    });
  }

  it('documents : écrits dans sujet.yaml, relus à l\'identique (titre contenant `|`, `"`, `\\`)', () => {
    const dir = freshDir();
    const documents = [{ title: 'A|B "c" \\d', url: 'https://x.test/1' }, { title: null, url: 'https://x.test/2' }];
    const created = createSubject({ title: 'Local', journeyId: 'produit', documents }, { knownJourney: known, dir, now });
    assert.ok(created.ok);
    assert.deepEqual(created.subject.documents, documents);
    const read = readSubject('local', dir);
    assert.ok(read?.ok);
    assert.deepEqual(read.subject.documents, documents);
    assert.deepEqual(parseSubject('local', serializeSubject(created.subject)), { ok: true, subject: created.subject });
  });

  it('id explicite : accepté ; doublons de clés retirés', () => {
    const dir = freshDir();
    const created = createSubject({ title: '!!!', journeyId: 'produit', id: 'mon-id', jira: ['IDT-1', 'IDT-1'] }, { knownJourney: known, dir, now });
    assert.ok(created.ok);
    assert.deepEqual(created.subject.jira, ['IDT-1']);
  });

  it('écriture impossible : dossier retiré, code io', () => {
    const dir = freshDir();
    // Un fichier à la place du dossier des sujets : mkdir échoue.
    const blocker = path.join(dir, 'bloque');
    writeFileSync(blocker, 'x');
    const result = createSubject({ title: 'T', journeyId: 'produit' }, { knownJourney: known, dir: blocker, now });
    assert.ok(!result.ok && result.code === 'io');
    assert.doesNotMatch(result.error, /[A-Z]:\\/);
  });
});

describe('attachableSubject et inheritedSubject', () => {
  it('attachable : actif seulement, messages exacts', () => {
    const dir = freshDir();
    put(dir, 'actif', 'titre: T\nparcours: p\nstatut: actif\n');
    put(dir, 'ferme', 'titre: T\nparcours: p\nstatut: clos\n');
    put(dir, 'casse', 'titre: [\n');
    const good = attachableSubject('actif', dir);
    assert.ok(good.ok && good.subject.id === 'actif');
    assert.deepEqual(attachableSubject('ferme', dir), { ok: false, error: 'Sujet clos : ferme' });
    assert.deepEqual(attachableSubject('absent', dir), { ok: false, error: 'Sujet introuvable : absent' });
    const broken = attachableSubject('casse', dir);
    assert.ok(!broken.ok);
    assert.match(broken.error, /^Sujet illisible : casse \(YAML illisible/);
    for (const bad of ['../x', 'A', '', 'a b']) assert.deepEqual(attachableSubject(bad, dir), { ok: false, error: '--sujet : id de sujet invalide' });
  });

  it('hérité : clos accepté, absent ou illisible avertit, valeur absente ou hors motif muette', () => {
    const dir = freshDir();
    put(dir, 'actif', 'titre: T\nparcours: p\nstatut: actif\n');
    put(dir, 'ferme', 'titre: T\nparcours: p\nstatut: clos\n');
    put(dir, 'casse', 'titre: [\n');
    assert.deepEqual(inheritedSubject('actif', dir), { subjectId: 'actif', warning: null });
    assert.deepEqual(inheritedSubject('ferme', dir), { subjectId: 'ferme', warning: null });
    assert.deepEqual(inheritedSubject('absent', dir), {
      subjectId: null, warning: 'Avertissement : sujet absent du run d\'origine introuvable : run non rattaché',
    });
    const broken = inheritedSubject('casse', dir);
    assert.equal(broken.subjectId, null);
    assert.match(broken.warning!, /^Avertissement : sujet casse du run d'origine illisible \(.*\) : run non rattaché$/);
    for (const raw of [undefined, null, '', '../x', 'A', 12, ['actif'], { id: 'actif' }]) {
      assert.deepEqual(inheritedSubject(raw, dir), { subjectId: null, warning: null }, String(raw));
    }
  });
});
