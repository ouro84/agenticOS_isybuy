// Modèle pur du dialogue « Nouveau sujet » (#38, lot G) : validation, id d'aperçu, clés Jira, lecture des refus.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  JIRA_KEY_PATTERN, MAX_DOCUMENTS, MAX_JIRA_KEYS, MAX_TITLE, addJiraKeys, describeCreateError, errorOrder, idCandidates, previewId,
  slugify, splitJiraInput, validateCreateSubject, urlProblem,
} from '../web/src/createSubjectModel.ts';
import type { CreateSubjectForm } from '../web/src/createSubjectModel.ts';
import { idCandidates as serverIdCandidates } from '../src/subjects/new-id.ts';
import { JIRA_KEY_PATTERN as serverJiraPattern, MAX_DOCUMENTS as serverMaxDocs, MAX_JIRA_KEYS as serverMaxJira, MAX_SUBJECT_TITLE, slugify as serverSlugify } from '../src/subjects/store.ts';
import { SUBJECT_ID_PATTERN } from '../src/registry/schema.ts';

const form = (patch: Partial<CreateSubjectForm> = {}): CreateSubjectForm => ({
  title: 'Facturation électronique', journeyId: 'produit', journeyIds: ['produit', 'anomalie'], jira: [], documents: [], ...patch,
});
const failed = (f: CreateSubjectForm): Record<string, string> => {
  const result = validateCreateSubject(f);
  assert.equal(result.ok, false);
  return result.ok ? {} : result.errors;
};

describe('createSubjectModel : constantes et règles copiées du serveur', () => {
  it('limites et motif Jira identiques à src/subjects/store.ts', () => {
    assert.equal(MAX_TITLE, MAX_SUBJECT_TITLE);
    assert.equal(MAX_JIRA_KEYS, serverMaxJira);
    assert.equal(MAX_DOCUMENTS, serverMaxDocs);
    assert.equal(JIRA_KEY_PATTERN.source, serverJiraPattern.source);
  });

  it('slugify et idCandidates rendent ce que rend le CLI, sur des titres variés', () => {
    const titles = [
      'Facturation électronique', 'Œuvre ÆON Straße', '  --  ', '🙂', 'Ünïcödé 日本語', 'con', 'COM1', 'lpt9', 'a'.repeat(100), `${'a'.repeat(63)} b`,
      '-x', 'a|b"c\\d', '', '2026 : relances', 'écriture non latine ملف',
    ];
    const today = new Date(2026, 10, 27);
    for (const title of titles) {
      assert.equal(slugify(title), serverSlugify(title), `slugify « ${title} »`);
      assert.deepEqual(idCandidates(title, today), serverIdCandidates(title, today), `idCandidates « ${title} »`);
    }
  });
});

describe('previewId', () => {
  it('titre normal : le slug', () => {
    assert.equal(previewId('Facturation électronique', new Date(2026, 10, 27)), 'facturation-electronique');
  });
  it('emoji seul : sujet-AAAAMMJJ à la date locale (D159)', () => {
    assert.equal(previewId('🙂', new Date(2026, 10, 27)), 'sujet-20261127');
  });
  it('titre vide : null (rien à montrer)', () => {
    assert.equal(previewId('   ', new Date(2026, 10, 27)), null);
  });
  it('tous les ids candidats passent le motif du serveur', () => {
    for (const id of idCandidates('Facturation', new Date(2026, 0, 5))) assert.match(id, SUBJECT_ID_PATTERN);
    for (const id of idCandidates('🙂', new Date(2026, 0, 5))) assert.match(id, SUBJECT_ID_PATTERN);
  });
});

describe('validateCreateSubject : titre', () => {
  it('titre vide ou blanc refusé', () => {
    assert.ok(failed(form({ title: '' })).title);
    assert.ok(failed(form({ title: '   ' })).title);
  });
  it('120 caractères acceptés, 121 refusés', () => {
    assert.equal(validateCreateSubject(form({ title: 'a'.repeat(120) })).ok, true);
    assert.match(failed(form({ title: 'a'.repeat(121) })).title, /120/);
  });
  it('compte en points de code, comme le serveur (emoji = 1)', () => {
    assert.equal(validateCreateSubject(form({ title: '🙂'.repeat(120) })).ok, true);
  });
  it('saut de ligne ou caractère de contrôle refusé', () => {
    assert.ok(failed(form({ title: 'a\nb' })).title);
    assert.ok(failed(form({ title: 'a\u0000b' })).title);
  });
  it('titre sans lettre ni chiffre latin accepté (D159)', () => {
    assert.equal(validateCreateSubject(form({ title: '🙂' })).ok, true);
  });
  it('titre qui commence par - ou contient | " \\ accepté tel quel', () => {
    const result = validateCreateSubject(form({ title: '-x | "a" \\b' }));
    assert.equal(result.ok, true);
    if (result.ok) assert.equal(result.payload.title, '-x | "a" \\b');
  });
});

describe('validateCreateSubject : parcours', () => {
  it('un seul parcours au registre : choisi d\'office, écrit dans la charge', () => {
    const result = validateCreateSubject(form({ journeyId: null, journeyIds: ['produit'] }));
    assert.equal(result.ok, true);
    if (result.ok) assert.equal(result.payload.journeyId, 'produit');
  });
  it('plusieurs parcours et aucun choisi : refus (D170, rien coché d\'office)', () => {
    assert.ok(failed(form({ journeyId: null })).journeyId);
  });
  it('parcours choisi absent de la liste : refus', () => {
    assert.ok(failed(form({ journeyId: 'fantome' })).journeyId);
  });
  it('aucun parcours au registre : refus', () => {
    assert.match(failed(form({ journeyId: null, journeyIds: [] })).journeyId, /registre/);
  });
});

describe('validateCreateSubject : clés Jira', () => {
  it('0 clé : absentes de la charge', () => {
    const result = validateCreateSubject(form());
    assert.equal(result.ok, true);
    if (result.ok) assert.equal('jira' in result.payload, false);
  });
  it('clés valides gardées dans l\'ordre', () => {
    const result = validateCreateSubject(form({ jira: ['IDT-4812', 'MT-7'] }));
    assert.equal(result.ok, true);
    if (result.ok) assert.deepEqual(result.payload.jira, ['IDT-4812', 'MT-7']);
  });
  it('20 clés acceptées, 21 refusées', () => {
    const keys = (n: number) => Array.from({ length: n }, (_, i) => `IDT-${i + 1}`);
    assert.equal(validateCreateSubject(form({ jira: keys(20) })).ok, true);
    assert.match(failed(form({ jira: keys(21) })).jira, /20/);
  });
  it('clé mal formée refusée et nommée', () => {
    const errors = failed(form({ jira: ['IDT4813'] }));
    assert.match(errors.jira, /IDT4813/);
    assert.ok(failed(form({ jira: ['idt-1'] })).jira);
    assert.ok(failed(form({ jira: ['IDT-0'] })).jira);
    assert.ok(failed(form({ jira: ['IDT-01'] })).jira);
  });
  it('doublons retirés, première occurrence gardée', () => {
    const result = validateCreateSubject(form({ jira: ['IDT-1', 'MT-2', 'IDT-1'] }));
    assert.equal(result.ok, true);
    if (result.ok) assert.deepEqual(result.payload.jira, ['IDT-1', 'MT-2']);
  });
});

describe('addJiraKeys et splitJiraInput', () => {
  it('sépare sur espace, virgule, point-virgule et saut de ligne', () => {
    assert.deepEqual(splitJiraInput('idt-1, mt-2;  ab-3\nxy-4'), ['IDT-1', 'MT-2', 'AB-3', 'XY-4']);
    assert.deepEqual(splitJiraInput('   '), []);
  });
  it('majuscules automatiques', () => {
    assert.deepEqual(addJiraKeys([], 'idt-12').keys, ['IDT-12']);
  });
  it('un doublon n\'est pas ajouté', () => {
    assert.deepEqual(addJiraKeys(['IDT-1'], 'idt-1 mt-2').keys, ['IDT-1', 'MT-2']);
  });
  it('plafonne à 20 et dit combien ont été laissées', () => {
    const current = Array.from({ length: 19 }, (_, i) => `IDT-${i + 1}`);
    const result = addJiraKeys(current, 'A-1 A-2 A-3');
    assert.equal(result.keys.length, 20);
    assert.equal(result.ignored, 2);
  });
  it('une clé mal formée est gardée (jeton rouge) pour que l\'erreur la nomme', () => {
    assert.deepEqual(addJiraKeys([], 'idt4813').keys, ['IDT4813']);
  });
});

describe('validateCreateSubject : documents', () => {
  it('ligne vide ignorée', () => {
    const result = validateCreateSubject(form({ documents: [{ title: '', url: '' }, { title: '  ', url: ' ' }] }));
    assert.equal(result.ok, true);
    if (result.ok) assert.equal('documents' in result.payload, false);
  });
  it('titre facultatif : null dans la charge', () => {
    const result = validateCreateSubject(form({ documents: [{ title: '', url: 'https://x.test/a' }, { title: ' Spec ', url: ' http://x.test/b ' }] }));
    assert.equal(result.ok, true);
    if (result.ok) assert.deepEqual(result.payload.documents, [{ title: null, url: 'https://x.test/a' }, { title: 'Spec', url: 'http://x.test/b' }]);
  });
  it('titre contenant | accepté', () => {
    const result = validateCreateSubject(form({ documents: [{ title: 'A|B', url: 'https://x.test/d' }] }));
    assert.equal(result.ok, true);
  });
  it('URL javascript:, ftp:, avec identifiants, avec espace, sans schéma : refusées, erreur sur la ligne', () => {
    for (const url of ['javascript:alert(1)', 'ftp://x.test/a', 'https://u:p@x.test/a', 'https://x.test/a b', 'figma.com/file/k2PqE']) {
      const errors = failed(form({ documents: [{ title: 't', url }] }));
      assert.ok(errors['documents.0.url'], url);
      assert.ok(errors.documents, `résumé : ${url}`);
    }
  });
  it('titre sans adresse : erreur sur l\'adresse de la ligne', () => {
    assert.ok(failed(form({ documents: [{ title: 'Spec', url: '' }] }))['documents.0.url']);
  });
  it('titre de lien multi-ligne ou de plus de 120 caractères refusé', () => {
    assert.ok(failed(form({ documents: [{ title: 'a\nb', url: 'https://x.test' }] }))['documents.0.title']);
    assert.ok(failed(form({ documents: [{ title: 'a'.repeat(121), url: 'https://x.test' }] }))['documents.0.title']);
  });
  it('50 documents acceptés, 51 refusés', () => {
    const docs = (n: number) => Array.from({ length: n }, (_, i) => ({ title: '', url: `https://x.test/${i}` }));
    assert.equal(validateCreateSubject(form({ documents: docs(50) })).ok, true);
    assert.match(failed(form({ documents: docs(51) })).documents, /50/);
  });
  it('urlProblem : même verdict que httpUrlProblem du serveur', () => {
    assert.equal(urlProblem('https://x.test/a'), null);
    assert.ok(urlProblem('https://x.test/' + 'a'.repeat(2000)));
    assert.ok(urlProblem('https://x.test/\u0007'));
  });
  it('« | » refusé dans une adresse de document, comme par la route (C3)', () => {
    assert.match(urlProblem('https://x.test/a|b') ?? '', /\|/);
    assert.match(failed(form({ documents: [{ title: '', url: 'https://x.test/a|b' }] }))['documents.0.url'], /\|/);
    // Le « | » d'un titre reste permis.
    assert.equal(validateCreateSubject(form({ documents: [{ title: 'A|B', url: 'https://x.test/d' }] })).ok, true);
  });
});

describe('validateCreateSubject : charge finale', () => {
  it('minimale : titre et parcours seuls quand le reste est vide', () => {
    const result = validateCreateSubject(form({ title: '  Relances  ' }));
    assert.equal(result.ok, true);
    if (result.ok) assert.deepEqual(result.payload, { title: 'Relances', journeyId: 'produit' });
  });
  it('complète', () => {
    const result = validateCreateSubject(form({ jira: ['IDT-1'], documents: [{ title: 'Spec', url: 'https://x.test/s' }] }));
    assert.equal(result.ok, true);
    if (result.ok) assert.deepEqual(result.payload, {
      title: 'Facturation électronique', journeyId: 'produit', jira: ['IDT-1'], documents: [{ title: 'Spec', url: 'https://x.test/s' }],
    });
  });
  it('errorOrder : champs dans l\'ordre de l\'écran, lignes de documents à la suite', () => {
    const errors = failed(form({ title: '', journeyId: null, jira: ['X'], documents: [{ title: '', url: 'ftp://a' }] }));
    assert.deepEqual(errorOrder(errors).map((e) => e.field), ['title', 'journeyId', 'jira', 'documents.0.url']);
  });
  it('errorOrder : le résumé nomme la ligne de document fautive (le message seul ne dit pas où)', () => {
    const errors = failed(form({ title: 'T', journeyId: 'produit', documents: [{ title: 'ok', url: 'https://x.test' }, { title: '', url: '' }, { title: 'a	b', url: 'https://y.test' }] }));
    assert.deepEqual(errorOrder(errors).map((e) => e.message), ['Lien 3, titre : une seule ligne, sans caractère de contrôle.']);
  });
});

describe('describeCreateError', () => {
  it('422 qui nomme le parcours : parcours inconnu, la liste est à relire', () => {
    const out = describeCreateError({ status: 422, message: 'parcours : introuvable au registre' });
    assert.equal(out.kind, 'parcours-inconnu');
    assert.match(out.title, /parcours inconnu/i);
  });
  it('422 autre : refus du serveur, message gardé', () => {
    const out = describeCreateError({ status: 422, message: 'titre : 120 caractères au plus attendus' });
    assert.equal(out.kind, 'refus');
    assert.match(out.message, /120 caractères/);
  });
  it('409 : conflit (identifiants pris ou aucun parcours)', () => {
    assert.equal(describeCreateError({ status: 409, message: 'Identifiants pris' }).kind, 'conflit');
  });
  it('400 et 413 : saisie refusée avec le message du serveur, sans « Réessayer » (C3)', () => {
    for (const status of [400, 413]) {
      const out = describeCreateError({ status, message: 'corps trop long (128 Ko au plus)' });
      assert.equal(out.kind, 'refus');
      assert.equal(out.retry, false);
      assert.match(out.title, /saisie refusée/);
      assert.match(out.message, /128 Ko/);
    }
  });
  it('429 : trop de lancements, réessayer', () => {
    assert.equal(describeCreateError({ status: 429, message: 'x' }).kind, 'panne');
  });
  it('503, 500, 0 (injoignable) : panne, Réessayer permis', () => {
    for (const status of [503, 500, 0]) assert.equal(describeCreateError({ status, message: 'x' }).kind, 'panne');
  });
  it('erreur inconnue sans statut : panne', () => {
    assert.equal(describeCreateError(new Error('boom')).kind, 'panne');
  });
});
