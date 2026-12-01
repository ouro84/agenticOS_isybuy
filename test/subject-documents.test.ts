// Documents d'un sujet (ADR-0033, issue #40, lot A2) : calcul pur, sonde d'accès injectée. Aucun accès disque.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import {
  MAX_DOCUMENT_NAME, MAX_DOCUMENT_RUNS, MAX_OUTPUT_PATH, MAX_SUBJECT_DOCUMENTS, subjectDocuments,
} from '../src/subjects/documents.ts';
import type {
  DocumentProbeResult, DocumentRun, DocumentStep, DocumentsInput, RunDocument,
} from '../src/subjects/documents.ts';

// --- aides -----------------------------------------------------------------------------------------------------

/** Date de la journée de test : `t(3)` = 10:03 ; au-delà de 59, les heures suivent. */
const t = (minutes: number) => new Date(Date.UTC(2026, 10, 26, 10, minutes)).toISOString();

const run = (id: string, actionId: string, created: number, outputs: readonly unknown[] | null, status: DocumentRun['status'] = 'OK'): DocumentRun =>
  ({ id, actionId, status, createdAt: t(created), outputs });
const step = (id: string, actionId: string | null, declaresOutputs = true): DocumentStep =>
  ({ id, label: `Étape ${id}`, actionId, declaresOutputs });

const GRANTED: DocumentProbeResult = {
  access: { preview: true, open: true, reveal: true, reason: null }, folder: 'journal\\sorties',
};
const input = (over: Partial<DocumentsInput> = {}): DocumentsInput => ({ links: [], steps: [], runs: [], probe: () => GRANTED, ...over });
const runDocs = (result: ReturnType<typeof subjectDocuments>): RunDocument[] =>
  result.groups.flatMap((group) => group.documents).filter((doc): doc is RunDocument => doc.source === 'run');

const STEPS = [step('spec', 'product-spec'), step('maquette', 'product-maquette'), step('ready', null)];

describe('subjectDocuments : groupes', () => {
  it('range les liens d\'abord, puis un groupe par étape dans l\'ordre de la frise, puis hors parcours', () => {
    const result = subjectDocuments(input({
      links: [{ title: 'Spec Notion', url: 'https://notion.so/a' }],
      steps: STEPS,
      runs: [
        run('r3', 'inconnue', 30, ['C:\\w\\orphelin.md']),
        run('r2', 'product-maquette', 20, ['C:\\w\\maquette.md']),
        run('r1', 'product-spec', 10, ['C:\\w\\spec.md']),
      ],
    }));
    assert.deepEqual(result.groups.map((group) => group.key), ['pj', 'etape:spec', 'etape:maquette', 'hors-parcours']);
    assert.deepEqual(result.groups.map((group) => group.kind), ['pj', 'etape', 'etape', 'hors-parcours']);
    assert.deepEqual(result.groups.map((group) => group.stepId), [null, 'spec', 'maquette', null]);
    assert.deepEqual(result.groups.map((group) => group.label), ['Pièces jointes', 'Étape spec', 'Étape maquette', 'Hors parcours']);
  });

  it('omet un groupe vide : étape sans fichier, pas de lien, pas de fichier hors parcours', () => {
    const result = subjectDocuments(input({ steps: STEPS, runs: [run('r1', 'product-maquette', 10, ['C:\\w\\m.md'])] }));
    assert.deepEqual(result.groups.map((group) => group.key), ['etape:maquette']);
  });

  it('rend aucun groupe pour un sujet sans lien ni run', () => {
    const result = subjectDocuments(input({ steps: STEPS }));
    assert.deepEqual(result.groups, []);
    assert.equal(result.total, 0);
    assert.equal(result.partial, false);
    assert.equal(result.truncated, false);
    assert.equal(result.runsTotal, 0);
    assert.equal(result.runsScanned, 0);
  });

  it('garde les liens dans l\'ordre du fichier, id « lien:<position> », nom = titre sinon URL', () => {
    const result = subjectDocuments(input({
      links: [{ title: 'Premier', url: 'https://a.example/1' }, { title: null, url: 'https://a.example/2' }, { title: 'Troisième', url: 'https://a.example/3' }],
    }));
    assert.deepEqual(result.groups[0].documents, [
      { source: 'lien', id: 'lien:0', name: 'Premier', url: 'https://a.example/1' },
      { source: 'lien', id: 'lien:1', name: 'https://a.example/2', url: 'https://a.example/2' },
      { source: 'lien', id: 'lien:2', name: 'Troisième', url: 'https://a.example/3' },
    ]);
  });

  it('compte les liens et les fichiers dans total', () => {
    const result = subjectDocuments(input({
      links: [{ title: 'A', url: 'https://a.example' }],
      steps: STEPS,
      runs: [run('r1', 'product-spec', 10, ['C:\\w\\a.md', 'C:\\w\\b.md'])],
    }));
    assert.equal(result.total, 3);
  });

  it('range un fichier dont l\'action est portée par deux étapes dans la première', () => {
    const result = subjectDocuments(input({
      steps: [step('premiere', 'partagee'), step('seconde', 'partagee')],
      runs: [run('r1', 'partagee', 10, ['C:\\w\\a.md'])],
    }));
    assert.deepEqual(result.groups.map((group) => group.key), ['etape:premiere']);
    assert.equal(runDocs(result)[0].stepId, 'premiere');
    assert.equal(runDocs(result)[0].head.stepId, 'premiere');
  });

  it('range tout hors parcours quand le sujet n\'a pas de frise', () => {
    const result = subjectDocuments(input({
      steps: [],
      runs: [run('r1', 'product-spec', 10, ['C:\\w\\a.md']), run('r2', 'product-maquette', 5, ['C:\\w\\b.md'])],
    }));
    assert.deepEqual(result.groups.map((group) => group.key), ['hors-parcours']);
    assert.equal(result.groups[0].documents.length, 2);
    assert.equal(runDocs(result)[0].stepId, null);
    assert.equal(runDocs(result)[0].head.stepId, null);
  });

  it('range hors parcours un fichier dont l\'action n\'est portée par aucune étape', () => {
    const result = subjectDocuments(input({ steps: STEPS, runs: [run('r1', 'autre-action', 10, ['C:\\w\\a.md'])] }));
    assert.deepEqual(result.groups.map((group) => group.key), ['hors-parcours']);
  });

  it('trie un groupe du plus récent au plus ancien par tête, puis par nom', () => {
    const result = subjectDocuments(input({
      steps: STEPS,
      runs: [
        run('r2', 'product-spec', 20, ['C:\\w\\zeta.md', 'C:\\w\\alpha.md']),
        run('r1', 'product-spec', 10, ['C:\\w\\ancien.md']),
      ],
    }));
    assert.deepEqual(runDocs(result).map((doc) => doc.name), ['alpha.md', 'zeta.md', 'ancien.md']);
  });
});

describe('subjectDocuments : versions', () => {
  it('replie sur une seule ligne un fichier écrit par plusieurs runs, casse et séparateurs comme Windows', () => {
    const result = subjectDocuments(input({
      steps: STEPS,
      runs: [
        run('r3', 'product-spec', 30, ['c:/W/SPEC.MD']),
        run('r2', 'product-spec', 20, ['C:\\w\\Spec.md']),
        run('r1', 'product-spec', 10, ['C:\\W\\spec.md']),
      ],
    }));
    const docs = runDocs(result);
    assert.equal(docs.length, 1);
    assert.equal(docs[0].head.runId, 'r3');
    assert.deepEqual(docs[0].older.map((version) => version.runId), ['r2', 'r1']);
    assert.equal(docs[0].id, 'run:r3:0');
    assert.equal(result.total, 1);
  });

  it('prend pour tête la version du run le plus récent même quand les runs arrivent en désordre', () => {
    const result = subjectDocuments(input({
      runs: [run('vieux', 'a', 10, ['C:\\w\\f.md']), run('recent', 'a', 50, ['C:\\w\\f.md']), run('milieu', 'a', 30, ['C:\\w\\f.md'])],
    }));
    const doc = runDocs(result)[0];
    assert.equal(doc.head.runId, 'recent');
    assert.deepEqual(doc.older.map((version) => version.runId), ['milieu', 'vieux']);
  });

  it('départage une égalité de createdAt par l\'ordre d\'entrée', () => {
    const result = subjectDocuments(input({
      runs: [run('premier', 'a', 10, ['C:\\w\\f.md']), run('second', 'a', 10, ['C:\\w\\f.md'])],
    }));
    const doc = runDocs(result)[0];
    assert.equal(doc.head.runId, 'premier');
    assert.deepEqual(doc.older.map((version) => version.runId), ['second']);
  });

  it('porte dans chaque version la position dans meta.outputs, l\'action, le statut, la date et l\'étape', () => {
    const result = subjectDocuments(input({
      steps: STEPS,
      runs: [
        run('r2', 'product-spec', 20, ['C:\\w\\autre.md', 'C:\\w\\f.md'], 'PARTIEL'),
        run('r1', 'product-maquette', 10, ['C:\\w\\f.md']),
      ],
    }));
    const doc = runDocs(result).find((candidate) => candidate.name === 'f.md')!;
    assert.deepEqual(doc.head, { runId: 'r2', n: 1, actionId: 'product-spec', status: 'PARTIEL', createdAt: t(20), stepId: 'spec' });
    assert.deepEqual(doc.older, [{ runId: 'r1', n: 0, actionId: 'product-maquette', status: 'OK', createdAt: t(10), stepId: 'maquette' }]);
    assert.equal(doc.id, 'run:r2:1');
    assert.equal(doc.stepId, 'spec');
  });

  it('ne compte qu\'une fois un chemin cité deux fois par un run, à sa première position', () => {
    const result = subjectDocuments(input({
      runs: [run('r1', 'a', 10, ['C:\\w\\a.md', 'C:\\w\\b.md', 'c:\\W\\A.md'])],
    }));
    const docs = runDocs(result);
    assert.equal(docs.length, 2);
    const a = docs.find((doc) => doc.name === 'a.md')!;
    assert.equal(a.head.n, 0);
    assert.deepEqual(a.older, []);
  });
});

describe('subjectDocuments : chemins relus', () => {
  const longPath = `C:\\w\\${'x'.repeat(MAX_OUTPUT_PATH)}.md`;

  it('ignore relatif, contrôle, trop long et non texte, avec un avertissement qui ne cite aucun chemin', () => {
    const secret = 'secret-relatif.md';
    const result = subjectDocuments(input({
      runs: [run('r1', 'a', 10, [
        secret, 'C:\\w\\bon.md', 'C:\\w\\ctrl\u0007.md', 'C:\\w\\c1\u0085.md', longPath, 42, null, { path: 'C:\\w\\objet.md' },
      ])],
    }));
    assert.deepEqual(runDocs(result).map((doc) => doc.name), ['bon.md']);
    assert.equal(runDocs(result)[0].head.n, 1);
    assert.deepEqual(result.warnings, ['7 chemins de fichiers produits ignorés']);
    for (const warning of result.warnings) {
      assert.ok(!warning.includes(secret) && !warning.includes('ctrl') && !warning.includes('xxxx'));
    }
  });

  it('ignore UNC, appareil, racine sans lecteur et lecteur relatif, comme la route (une lettre de lecteur et un séparateur sont exigés)', () => {
    const forged = ['\\\\hote\\p\\a.md', '//hote/p/a.md', '\\\\?\\C:\\a.md', '\\\\.\\C:\\a.md', '\\foo', '\\x\\a.md', '/x/a.md', 'C:foo', 'C:a.md'];
    const result = subjectDocuments(input({ runs: [run('r1', 'a', 10, [...forged, 'C:\\w\\bon.md', 'D:/w/autre.md'])] }));
    assert.deepEqual(runDocs(result).map((doc) => doc.name).sort(), ['autre.md', 'bon.md']);
    assert.deepEqual(result.warnings, [`${forged.length} chemins de fichiers produits ignorés`]);
  });

  it('accepte un chemin de 1 000 caractères exactement et refuse 1 001', () => {
    const exact = `C:\\${'y'.repeat(MAX_OUTPUT_PATH - 3)}`;
    assert.equal(exact.length, MAX_OUTPUT_PATH);
    const over = `${exact}z`;
    const result = subjectDocuments(input({ runs: [run('r1', 'a', 10, [exact, over])] }));
    assert.equal(runDocs(result).length, 1);
    assert.deepEqual(result.warnings, ['1 chemin de fichier produit ignoré']);
  });

  it('ne met aucun avertissement quand tous les chemins sont valides', () => {
    const result = subjectDocuments(input({ runs: [run('r1', 'a', 10, ['C:\\w\\a.md'])] }));
    assert.deepEqual(result.warnings, []);
  });

  it('passe un run sans outputs, ou dont outputs n\'est pas une liste, sans rien produire', () => {
    const forged = { id: 'r2', actionId: 'a', status: 'OK', createdAt: t(20), outputs: 'C:\\w\\a.md' } as unknown as DocumentRun;
    const result = subjectDocuments(input({ runs: [run('r1', 'a', 10, null), forged] }));
    assert.deepEqual(result.groups, []);
    assert.deepEqual(result.warnings, []);
  });

  it('ne compte pas dans l\'avertissement les entrées invalides des runs non lus (au-delà de 200)', () => {
    const runs: DocumentRun[] = [];
    for (let i = 0; i <= MAX_DOCUMENT_RUNS; i++) runs.push(run(`r${i}`, 'a', 1000 - i, i === MAX_DOCUMENT_RUNS ? ['relatif.md'] : null));
    const result = subjectDocuments(input({ runs }));
    assert.deepEqual(result.warnings, []);
  });
});

describe('subjectDocuments : nom, extension, dossier', () => {
  it('prend la base du chemin, l\'extension en minuscules et le dossier de la sonde', () => {
    const result = subjectDocuments(input({ runs: [run('r1', 'a', 10, ['C:\\w\\sous\\Grille.XLSX', 'C:\\w\\README', 'C:\\w\\.gitignore'])] }));
    const docs = runDocs(result);
    const byName = new Map(docs.map((doc) => [doc.name, doc]));
    assert.equal(byName.get('Grille.XLSX')!.extension, '.xlsx');
    assert.equal(byName.get('README')!.extension, '');
    assert.equal(byName.get('.gitignore')!.extension, '');
    assert.equal(byName.get('Grille.XLSX')!.folder, 'journal\\sorties');
  });

  it('remplace par « ? » les caractères de contrôle et de direction du nom affiché', () => {
    const result = subjectDocuments(input({ runs: [run('r1', 'a', 10, ['C:\\w\\evil\u202Efdp.md', 'C:\\w\\ligne\u2028deux.md'])] }));
    const names = runDocs(result).map((doc) => doc.name).sort();
    assert.deepEqual(names, ['evil?fdp.md', 'ligne?deux.md']);
    for (const doc of runDocs(result)) assert.equal(doc.extension, '.md');
  });

  it('borne le nom à 200 caractères sans perdre l\'extension', () => {
    const result = subjectDocuments(input({ runs: [run('r1', 'a', 10, [`C:\\w\\${'n'.repeat(300)}.MD`])] }));
    const doc = runDocs(result)[0];
    assert.equal(doc.name.length, MAX_DOCUMENT_NAME);
    assert.equal(doc.extension, '.md');
  });
});

describe('subjectDocuments : sonde', () => {
  it('appelle la sonde avec la tête (run, action, position, chemin tel que relu) et jamais pour une ancienne version', () => {
    const calls: unknown[] = [];
    subjectDocuments(input({
      runs: [run('r2', 'act-b', 20, ['C:\\w\\x.md', 'C:\\w\\f.md']), run('r1', 'act-a', 10, ['C:\\w\\f.md'])],
      probe: (head) => { calls.push(head); return GRANTED; },
    }));
    assert.deepEqual(calls, [
      { runId: 'r2', actionId: 'act-b', n: 0, file: 'C:\\w\\x.md' },
      { runId: 'r2', actionId: 'act-b', n: 1, file: 'C:\\w\\f.md' },
    ]);
  });

  it('garde dans la liste un fichier que la sonde dit absent ou refusé, avec sa raison', () => {
    const result = subjectDocuments(input({
      runs: [run('r1', 'a', 10, ['C:\\w\\absent.md', 'C:\\w\\dehors.exe'])],
      probe: (head) => head.file.endsWith('absent.md')
        ? { access: { preview: false, open: false, reveal: false, reason: 'absent' }, folder: 'sorties' }
        : { access: { preview: false, open: false, reveal: false, reason: 'outside' }, folder: null },
    }));
    const docs = runDocs(result);
    assert.equal(docs.length, 2);
    assert.deepEqual(docs.find((doc) => doc.name === 'absent.md')!.access, { preview: false, open: false, reveal: false, reason: 'absent' });
    assert.equal(docs.find((doc) => doc.name === 'dehors.exe')!.folder, null);
    assert.equal(docs.find((doc) => doc.name === 'dehors.exe')!.access.reason, 'outside');
  });

  it('traite une sonde qui lève comme un fichier inconnu, sans faire échouer le calcul', () => {
    const result = subjectDocuments(input({
      runs: [run('r1', 'a', 10, ['C:\\w\\a.md'])],
      probe: () => { throw new Error('boum C:\\secret'); },
    }));
    const doc = runDocs(result)[0];
    assert.deepEqual(doc.access, { preview: false, open: false, reveal: false, reason: 'unknown' });
    assert.equal(doc.folder, null);
    assert.ok(!JSON.stringify(result).includes('secret'));
  });
});

describe('subjectDocuments : plafonds', () => {
  it('lit les 200 runs les plus récents et pose partial quand il y en a 201', () => {
    const runs: DocumentRun[] = [];
    for (let i = 0; i <= MAX_DOCUMENT_RUNS; i++) runs.push(run(`r${i}`, 'a', 1000 - i, [`C:\\w\\f${i}.md`]));
    const result = subjectDocuments(input({ runs }));
    assert.equal(result.partial, true);
    assert.equal(result.runsScanned, MAX_DOCUMENT_RUNS);
    assert.equal(result.runsTotal, MAX_DOCUMENT_RUNS + 1);
    const names = runDocs(result).map((doc) => doc.name);
    assert.equal(names.length, MAX_DOCUMENT_RUNS);
    assert.ok(!names.includes(`f${MAX_DOCUMENT_RUNS}.md`));
  });

  it('ne pose pas partial à 200 runs exactement', () => {
    const runs: DocumentRun[] = [];
    for (let i = 0; i < MAX_DOCUMENT_RUNS; i++) runs.push(run(`r${i}`, 'a', 1000 - i, null));
    const result = subjectDocuments(input({ runs }));
    assert.equal(result.partial, false);
    assert.equal(result.runsScanned, MAX_DOCUMENT_RUNS);
    assert.equal(result.runsTotal, MAX_DOCUMENT_RUNS);
  });

  it('une version plus ancienne qu\'un run non lu n\'est pas comptée, et le fichier écrit seulement par un run non lu manque', () => {
    const runs: DocumentRun[] = [];
    for (let i = 0; i < MAX_DOCUMENT_RUNS; i++) runs.push(run(`r${i}`, 'a', 1000 - i, i === 0 ? ['C:\\w\\commun.md'] : null));
    runs.push(run('hors-fenetre', 'a', 1, ['C:\\w\\commun.md', 'C:\\w\\seul-ancien.md']));
    const result = subjectDocuments(input({ runs }));
    const docs = runDocs(result);
    assert.deepEqual(docs.map((doc) => doc.name), ['commun.md']);
    assert.deepEqual(docs[0].older, []);
  });

  it('garde 300 têtes, les plus récentes, pose truncated, et n\'appelle la sonde que 300 fois', () => {
    const recent = Array.from({ length: 150 }, (_, i) => `C:\\w\\recent${i}.md`);
    const ancien = Array.from({ length: 151 }, (_, i) => `C:\\w\\ancien${i}.md`);
    let calls = 0;
    const result = subjectDocuments(input({
      runs: [run('r2', 'a', 20, recent), run('r1', 'a', 10, ancien)],
      probe: () => { calls++; return GRANTED; },
    }));
    assert.equal(MAX_SUBJECT_DOCUMENTS, 300);
    assert.equal(result.truncated, true);
    assert.equal(calls, 300);
    assert.equal(runDocs(result).length, 300);
    assert.equal(result.total, 300);
    const names = runDocs(result).map((doc) => doc.name);
    assert.ok(names.includes('recent149.md') && names.includes('ancien149.md'));
    assert.ok(!names.includes('ancien150.md'));
  });

  it('ne pose pas truncated à 300 têtes exactement', () => {
    const outputs = Array.from({ length: 300 }, (_, i) => `C:\\w\\f${i}.md`);
    const result = subjectDocuments(input({ runs: [run('r1', 'a', 10, outputs)] }));
    assert.equal(result.truncated, false);
    assert.equal(runDocs(result).length, 300);
  });
});

describe('subjectDocuments : actions muettes', () => {
  it('liste les étapes à action dont l\'action ne déclare aucun glob outputs, pas les jalons', () => {
    const result = subjectDocuments(input({
      steps: [step('spec', 'product-spec', true), step('refinement', 'refinement-council', false), step('ready', null, false), step('recette', 'product-recette', false)],
    }));
    assert.deepEqual(result.undeclared, [
      { stepId: 'refinement', label: 'Étape refinement', actionId: 'refinement-council' },
      { stepId: 'recette', label: 'Étape recette', actionId: 'product-recette' },
    ]);
  });

  it('rend une liste vide sans frise', () => {
    assert.deepEqual(subjectDocuments(input()).undeclared, []);
  });
});

describe('subjectDocuments : groupe pj (ADR-0044)', () => {
  const GRANTED_PJ = { preview: true, open: true, reveal: true, reason: null } as const;
  const pjInput = (over: Partial<NonNullable<DocumentsInput['pj']>> = {}): NonNullable<DocumentsInput['pj']> => ({
    files: [], ignored: 0, truncated: false, folderExists: true, writable: true, probe: () => GRANTED_PJ, ...over,
  });
  const file = (name: string, size = 10) => ({ name, size, addedAt: t(1), extension: name.slice(name.lastIndexOf('.')).toLowerCase() });

  it('le groupe pj est en tête, liens puis fichiers, sur le tri reçu', () => {
    const result = subjectDocuments(input({
      links: [{ title: 'Figma', url: 'https://f.example/x' }],
      steps: STEPS,
      runs: [run('r1', 'product-spec', 10, ['C:\\w\\spec.md'])],
      pj: pjInput({ files: [file('b.pdf', 2048), file('a.md')] }),
    }));
    assert.deepEqual(result.groups.map((group) => group.key), ['pj', 'etape:spec']);
    const group = result.groups[0];
    assert.equal(group.kind, 'pj');
    assert.equal(group.label, 'Pièces jointes');
    assert.deepEqual(group.documents.map((doc) => doc.id), ['lien:0', 'pj:b.pdf', 'pj:a.md']);
    assert.deepEqual(group.documents[1], { source: 'pj', id: 'pj:b.pdf', name: 'b.pdf', size: 2048, addedAt: t(1), extension: '.pdf', access: GRANTED_PJ });
    assert.equal(result.total, 4);
  });

  it('un fichier sans lien suffit à rendre le groupe ; sans lien ni fichier, aucun groupe mais attachments reste', () => {
    assert.deepEqual(subjectDocuments(input({ pj: pjInput({ files: [file('a.md')] }) })).groups.map((group) => group.key), ['pj']);
    const empty = subjectDocuments(input({ pj: pjInput({ folderExists: false, writable: false }) }));
    assert.deepEqual(empty.groups, []);
    assert.deepEqual(empty.attachments, { maxBytes: 25 * 1024 * 1024, writable: false, folderExists: false });
  });

  it('attachments : writable et folderExists suivent l\'entrée ; absents sans pj', () => {
    assert.deepEqual(subjectDocuments(input({ pj: pjInput() })).attachments, { maxBytes: 25 * 1024 * 1024, writable: true, folderExists: true });
    assert.deepEqual(subjectDocuments(input()).attachments, { maxBytes: 25 * 1024 * 1024, writable: false, folderExists: false });
  });

  it('la sonde reçoit le nom ; un refus reste une ligne grisée ; une sonde qui lève donne unknown', () => {
    const seen: string[] = [];
    const result = subjectDocuments(input({
      pj: pjInput({
        files: [file('a.mp4'), file('b.md'), file('c.md')],
        probe: (name) => {
          seen.push(name);
          if (name === 'c.md') throw new Error('boum');
          return name === 'a.mp4' ? { preview: false, open: false, reveal: false, reason: 'extension' } : GRANTED_PJ;
        },
      }),
    }));
    assert.deepEqual(seen, ['a.mp4', 'b.md', 'c.md']);
    const docs = result.groups[0].documents as { access: unknown }[];
    assert.deepEqual(docs[0].access, { preview: false, open: false, reveal: false, reason: 'extension' });
    assert.deepEqual(docs[2].access, { preview: false, open: false, reveal: false, reason: 'unknown' });
  });

  it('ignored et truncated donnent un avertissement sans nom de fichier', () => {
    assert.deepEqual(subjectDocuments(input({ pj: pjInput({ ignored: 1 }) })).warnings, ['1 entrée de pj ignorée']);
    assert.deepEqual(subjectDocuments(input({ pj: pjInput({ ignored: 3 }) })).warnings, ['3 entrées de pj ignorées']);
    const truncated = subjectDocuments(input({ pj: pjInput({ truncated: true, files: [file('a.md')] }) }));
    assert.equal(truncated.warnings.length, 1);
    assert.match(truncated.warnings[0], /pièces jointes/);
  });

  it('un nom avec caractère invisible est signalé à part, sans compter deux fois', () => {
    assert.deepEqual(subjectDocuments(input({ pj: pjInput({ ignored: 1, invisible: 1 }) })).warnings, ['1 fichier de pj ignoré : nom avec caractère invisible']);
    assert.deepEqual(
      subjectDocuments(input({ pj: pjInput({ ignored: 5, invisible: 2 }) })).warnings,
      ['3 entrées de pj ignorées', '2 fichiers de pj ignorés : nom avec caractère invisible'],
    );
  });
});

describe('documents.ts reste pur', () => {
  it('n\'importe ni node:fs ni le serveur', () => {
    const source = readFileSync(new URL('../src/subjects/documents.ts', import.meta.url), 'utf8');
    assert.ok(!/from\s+['"]node:fs/.test(source));
    assert.ok(!/from\s+['"]\.\.\/server\//.test(source));
  });
});
