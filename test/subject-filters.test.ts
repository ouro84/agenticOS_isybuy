// Filtres de la liste des sujets (ADR-0033, D76, D94, D114) : lecture et écriture de l'URL, recherche, combinaison,
// compteur du bouton « Filtres », retrait d'une puce, libellé de la raison « à reprendre ».

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { CurrentStep, ResumeItem, SubjectItem } from '../web/src/api.ts';
import {
  activeFilterCount, applySubjectFilters, clearFilter, EMPTY_SUBJECT_FILTERS, journeyOptions, parseSubjectFilters, resumeText, searchKey,
  serializeSubjectFilters, stepOptions,
} from '../web/src/subjectFilters.ts';
import type { SubjectFilters } from '../web/src/subjectFilters.ts';

const step = (stepId: string, label = stepId): CurrentStep => ({ stepId, label, state: 'a-faire', via: 'principal' });

const item = (id: string, over: Partial<SubjectItem> = {}): SubjectItem => ({
  id, title: id, status: 'actif', journeyId: 'produit', journey: { id: 'produit', label: 'Produit' }, notion: null, jira: [], createdAt: null,
  runs: 0, lastRun: null, prefill: {}, next: null, unread: 0, warnings: [], currentStep: null, toResume: [], ...over,
});

const resume = (over: Partial<ResumeItem> = {}): ResumeItem => ({
  reason: 'questions', runId: 'r1', stepId: 'spec', stepLabel: 'Spécification', actionLabel: 'Spec', status: 'A_REPONDRE', count: 3, ...over,
});

const filters = (over: Partial<SubjectFilters> = {}): SubjectFilters => ({ ...EMPTY_SUBJECT_FILTERS, ...over });

describe('parseSubjectFilters', () => {
  it('une recherche vide donne les filtres vides', () => {
    assert.deepEqual(parseSubjectFilters(''), EMPTY_SUBJECT_FILTERS);
    assert.deepEqual(parseSubjectFilters('?'), EMPTY_SUBJECT_FILTERS);
    assert.deepEqual(EMPTY_SUBJECT_FILTERS, { statut: null, parcours: null, etape: null, q: '', reprendre: false });
  });

  it('lit les cinq paramètres, avec ou sans « ? » devant', () => {
    const expected = { statut: 'clos', parcours: 'produit', etape: 'spec', q: 'facture', reprendre: true };
    assert.deepEqual(parseSubjectFilters('?statut=clos&parcours=produit&etape=spec&q=facture&reprendre=1'), expected);
    assert.deepEqual(parseSubjectFilters('statut=clos&parcours=produit&etape=spec&q=facture&reprendre=1'), expected);
  });

  it('ignore les valeurs hors forme et les paramètres inconnus', () => {
    const parsed = parseSubjectFilters('?statut=tous&parcours=Produit&etape=a%20b&reprendre=oui&inconnu=1&parcours=');
    assert.deepEqual(parsed, EMPTY_SUBJECT_FILTERS);
    assert.equal(parseSubjectFilters('?statut=ACTIF').statut, null);
    assert.equal(parseSubjectFilters('?reprendre=0').reprendre, false);
    assert.equal(parseSubjectFilters(`?parcours=${'a'.repeat(65)}`).parcours, null);
    assert.equal(parseSubjectFilters(`?parcours=${'a'.repeat(64)}`).parcours, 'a'.repeat(64));
    assert.equal(parseSubjectFilters('?parcours=-produit').parcours, null);
    assert.equal(parseSubjectFilters('?etape=..%2Fx').etape, null);
  });

  it('q : espaces retirés, 100 caractères au plus', () => {
    assert.equal(parseSubjectFilters('?q=%20%20facture%20%20').q, 'facture');
    assert.equal(parseSubjectFilters(`?q=${'a'.repeat(150)}`).q, 'a'.repeat(100));
    assert.equal(parseSubjectFilters(`?q=${'a'.repeat(99)}%20%20%20b`).q, 'a'.repeat(99));
    assert.equal(parseSubjectFilters('?q=%20%20').q, '');
  });

  it('une valeur bien formée mais inconnue est gardée', () => {
    const parsed = parseSubjectFilters('?parcours=parcours-disparu&etape=etape-inconnue');
    assert.equal(parsed.parcours, 'parcours-disparu');
    assert.equal(parsed.etape, 'etape-inconnue');
  });

  it('etape est permis sans parcours', () => {
    assert.deepEqual(parseSubjectFilters('?etape=recette'), filters({ etape: 'recette' }));
  });
});

describe('serializeSubjectFilters', () => {
  it('filtres vides : chaîne vide', () => {
    assert.equal(serializeSubjectFilters(EMPTY_SUBJECT_FILTERS), '');
  });

  it('paramètres dans l\'ordre statut, parcours, etape, q, reprendre', () => {
    assert.equal(
      serializeSubjectFilters(filters({ reprendre: true, q: 'facture', etape: 'spec', parcours: 'produit', statut: 'actif' })),
      '?statut=actif&parcours=produit&etape=spec&q=facture&reprendre=1',
    );
  });

  it('les paramètres vides sont absents', () => {
    assert.equal(serializeSubjectFilters(filters({ parcours: 'produit' })), '?parcours=produit');
    assert.equal(serializeSubjectFilters(filters({ q: 'a', reprendre: true })), '?q=a&reprendre=1');
  });

  it('q est encodé et se relit à l\'identique', () => {
    const original = filters({ q: 'é & = ?#/ facture' });
    const search = serializeSubjectFilters(original);
    assert.ok(!search.includes(' '));
    assert.deepEqual(parseSubjectFilters(search), original);
  });

  it('une valeur hors forme est retirée à la réécriture, une valeur inconnue bien formée reste', () => {
    assert.equal(serializeSubjectFilters(parseSubjectFilters('?statut=tous&inconnu=1&q=a&parcours=Z')), '?q=a');
    assert.equal(serializeSubjectFilters(parseSubjectFilters('?parcours=disparu')), '?parcours=disparu');
  });

  it('lecture puis écriture : aller-retour sur toutes les combinaisons', () => {
    for (const statut of [null, 'actif', 'clos'] as const) {
      for (const reprendre of [false, true]) {
        const original = filters({ statut, parcours: 'produit', etape: 'spec', q: 'x', reprendre });
        assert.deepEqual(parseSubjectFilters(serializeSubjectFilters(original)), original);
      }
    }
  });
});

describe('searchKey', () => {
  it('minuscules, accents et diacritiques retirés', () => {
    assert.equal(searchKey('Édition Ça Été ÀÖ'), 'edition ca ete ao');
    assert.equal(searchKey('IDT-123'), 'idt-123');
    assert.equal(searchKey('été'), 'ete');
  });
});

describe('applySubjectFilters', () => {
  const items = [
    item('facturation', { title: 'Facturation électronique', jira: ['IDT-12', 'MT-7'], currentStep: step('spec'), toResume: [resume()] }),
    item('refonte-accueil', { title: 'Refonte de l\'accueil', journeyId: 'design', journey: { id: 'design', label: 'Design' }, currentStep: step('maquette') }),
    item('ancien-sujet', { title: 'Ancien sujet', status: 'clos', currentStep: step('spec', 'Spécification') }),
    item('sans-parcours-connu', { title: 'Parcours inconnu', journeyId: 'disparu', journey: null, currentStep: null }),
  ];
  const ids = (list: readonly SubjectItem[]): string[] => list.map((entry) => entry.id);

  it('filtres vides : tous les sujets, ordre conservé', () => {
    assert.deepEqual(ids(applySubjectFilters(items, EMPTY_SUBJECT_FILTERS)), ['facturation', 'refonte-accueil', 'ancien-sujet', 'sans-parcours-connu']);
  });

  it('statut', () => {
    assert.deepEqual(ids(applySubjectFilters(items, filters({ statut: 'clos' }))), ['ancien-sujet']);
    assert.deepEqual(ids(applySubjectFilters(items, filters({ statut: 'actif' }))), ['facturation', 'refonte-accueil', 'sans-parcours-connu']);
  });

  it('parcours', () => {
    assert.deepEqual(ids(applySubjectFilters(items, filters({ parcours: 'design' }))), ['refonte-accueil']);
    assert.deepEqual(ids(applySubjectFilters(items, filters({ parcours: 'disparu' }))), ['sans-parcours-connu']);
  });

  it('étape courante, permise sans parcours', () => {
    assert.deepEqual(ids(applySubjectFilters(items, filters({ etape: 'spec' }))), ['facturation', 'ancien-sujet']);
    assert.deepEqual(ids(applySubjectFilters(items, filters({ parcours: 'produit', etape: 'spec' }))), ['facturation', 'ancien-sujet']);
    assert.deepEqual(ids(applySubjectFilters(items, filters({ etape: 'inconnue' }))), []);
  });

  it('à reprendre', () => {
    assert.deepEqual(ids(applySubjectFilters(items, filters({ reprendre: true }))), ['facturation']);
  });

  it('recherche sans casse ni accents sur le titre', () => {
    assert.deepEqual(ids(applySubjectFilters(items, filters({ q: 'electronique' }))), ['facturation']);
    assert.deepEqual(ids(applySubjectFilters(items, filters({ q: 'ÉLECTRONIQUE' }))), ['facturation']);
    assert.deepEqual(ids(applySubjectFilters(items, filters({ q: 'accueil' }))), ['refonte-accueil']);
  });

  it('recherche sur l\'id et sur une clé Jira', () => {
    assert.deepEqual(ids(applySubjectFilters(items, filters({ q: 'ancien-sujet' }))), ['ancien-sujet']);
    assert.deepEqual(ids(applySubjectFilters(items, filters({ q: 'idt-1' }))), ['facturation']);
    assert.deepEqual(ids(applySubjectFilters(items, filters({ q: 'MT-7' }))), ['facturation']);
  });

  it('la recherche ne mélange pas deux champs', () => {
    const mixed = [item('abc', { title: 'xy', jira: ['z-1'] })];
    assert.deepEqual(ids(applySubjectFilters(mixed, filters({ q: 'xy z' }))), []);
  });

  it('une recherche qui ne cherche rien (espaces) ne filtre pas', () => {
    assert.equal(applySubjectFilters(items, filters({ q: '   ' })).length, items.length);
  });

  it('filtres combinés : tous doivent tenir', () => {
    assert.deepEqual(ids(applySubjectFilters(items, filters({ statut: 'actif', parcours: 'produit', etape: 'spec', reprendre: true, q: 'factura' }))), ['facturation']);
    assert.deepEqual(ids(applySubjectFilters(items, filters({ statut: 'clos', reprendre: true }))), []);
    assert.deepEqual(ids(applySubjectFilters(items, filters({ statut: 'clos', etape: 'spec' }))), ['ancien-sujet']);
  });

  it('ne modifie pas la liste reçue', () => {
    const before = items.map((entry) => entry.id);
    applySubjectFilters(items, filters({ statut: 'clos' }));
    assert.deepEqual(ids(items), before);
  });
});

describe('activeFilterCount', () => {
  it('compte statut, parcours, etape et reprendre, jamais q', () => {
    assert.equal(activeFilterCount(EMPTY_SUBJECT_FILTERS), 0);
    assert.equal(activeFilterCount(filters({ q: 'facture' })), 0);
    assert.equal(activeFilterCount(filters({ statut: 'actif' })), 1);
    assert.equal(activeFilterCount(filters({ statut: 'actif', parcours: 'produit', q: 'x' })), 2);
    assert.equal(activeFilterCount(filters({ statut: 'clos', parcours: 'produit', etape: 'spec', reprendre: true, q: 'x' })), 4);
  });
});

describe('clearFilter', () => {
  const full = filters({ statut: 'clos', parcours: 'produit', etape: 'spec', q: 'x', reprendre: true });

  it('retire un seul filtre et garde q', () => {
    assert.deepEqual(clearFilter(full, 'statut'), { ...full, statut: null });
    assert.deepEqual(clearFilter(full, 'etape'), { ...full, etape: null });
    assert.deepEqual(clearFilter(full, 'reprendre'), { ...full, reprendre: false });
  });

  it('retirer le parcours retire aussi l\'étape', () => {
    assert.deepEqual(clearFilter(full, 'parcours'), { ...full, parcours: null, etape: null });
  });

  it('ne modifie pas l\'objet reçu', () => {
    clearFilter(full, 'parcours');
    assert.equal(full.parcours, 'produit');
    assert.equal(full.etape, 'spec');
  });
});

describe('journeyOptions et stepOptions', () => {
  const items = [
    item('a', { journeyId: 'produit', journey: { id: 'produit', label: 'Produit' }, currentStep: step('spec', 'Spécification') }),
    item('b', { journeyId: 'design', journey: { id: 'design', label: 'Design' }, currentStep: step('maquette', 'Maquette') }),
    item('c', { journeyId: 'produit', journey: { id: 'produit', label: 'Produit' }, currentStep: step('recette', 'Recette') }),
    item('d', { journeyId: 'produit', journey: { id: 'produit', label: 'Produit' }, currentStep: step('spec', 'Spécification') }),
    item('e', { journeyId: 'disparu', journey: null, currentStep: null }),
  ];

  it('parcours : un par id, libellé du registre sinon l\'id, ordre d\'apparition', () => {
    assert.deepEqual(journeyOptions(items), [
      { id: 'produit', label: 'Produit' },
      { id: 'design', label: 'Design' },
      { id: 'disparu', label: 'disparu' },
    ]);
  });

  it('étapes : celles où en sont les sujets d\'un parcours, sans doublon', () => {
    assert.deepEqual(stepOptions(items, 'produit').map((option) => option.id).sort(), ['recette', 'spec']);
    assert.deepEqual(stepOptions(items, 'design'), [{ id: 'maquette', label: 'Maquette' }]);
    assert.deepEqual(stepOptions(items, 'disparu'), []);
    assert.deepEqual(stepOptions(items, 'inconnu'), []);
  });

  it('étapes : triées par libellé (français), pas par récence des sujets', () => {
    const recent = [
      item('a', { currentStep: step('z-fin', 'Zèbre') }),
      item('b', { currentStep: step('e-eclair', 'Éclair') }),
      item('c', { currentStep: step('a-debut', 'Début') }),
      item('d', { currentStep: step('e-ete', 'Été') }),
    ];
    assert.deepEqual(stepOptions(recent, 'produit').map((option) => option.label), ['Début', 'Éclair', 'Été', 'Zèbre']);
  });

  it('étapes : même libellé, départage par id (ordre stable)', () => {
    const same = [item('a', { currentStep: step('b-id', 'Recette') }), item('b', { currentStep: step('a-id', 'Recette') })];
    assert.deepEqual(stepOptions(same, 'produit').map((option) => option.id), ['a-id', 'b-id']);
  });

  it('étapes : réduites par le filtre « Statut »', () => {
    const mixed = [
      item('actif-spec', { status: 'actif', currentStep: step('spec', 'Spécification') }),
      item('clos-recette', { status: 'clos', currentStep: step('recette', 'Recette') }),
      item('clos-spec', { status: 'clos', currentStep: step('spec', 'Spécification') }),
    ];
    assert.deepEqual(stepOptions(mixed, 'produit', 'clos').map((option) => option.id), ['recette', 'spec']);
    assert.deepEqual(stepOptions(mixed, 'produit', 'actif').map((option) => option.id), ['spec']);
    assert.deepEqual(stepOptions(mixed, 'produit', null).map((option) => option.id), ['recette', 'spec']);
    assert.deepEqual(stepOptions(mixed, 'produit').map((option) => option.id), ['recette', 'spec']);
  });

  it('étapes : ne modifie pas la liste reçue', () => {
    const before = items.map((entry) => entry.id);
    stepOptions(items, 'produit', 'actif');
    assert.deepEqual(items.map((entry) => entry.id), before);
  });
});

describe('ancien serveur : sujets sans `toResume` ni `currentStep`', () => {
  // Entre `npm run build` et le redémarrage du serveur, /api/subjects ne porte pas encore ces champs.
  const legacy = (id: string): SubjectItem => {
    const old = item(id);
    delete old.toResume;
    delete old.currentStep;
    return old;
  };
  const items = [legacy('ancien-a'), legacy('ancien-b')];

  it('aucun filtre ne plante et la liste reste intacte', () => {
    assert.equal(applySubjectFilters(items, EMPTY_SUBJECT_FILTERS).length, 2);
    assert.equal(applySubjectFilters(items, filters({ q: 'ancien' })).length, 2);
    assert.equal(applySubjectFilters(items, filters({ statut: 'actif', parcours: 'produit' })).length, 2);
  });

  it('« à reprendre » et « étape » ne retiennent rien', () => {
    assert.deepEqual(applySubjectFilters(items, filters({ reprendre: true })), []);
    assert.deepEqual(applySubjectFilters(items, filters({ etape: 'spec' })), []);
  });

  it('les options d\'étape sont vides', () => {
    assert.deepEqual(stepOptions(items, 'produit'), []);
    assert.deepEqual(stepOptions(items, 'produit', 'actif'), []);
  });
});

describe('resumeText', () => {
  it('questions : singulier et pluriel', () => {
    assert.equal(resumeText(resume({ reason: 'questions', count: 3 })), '3 questions à répondre');
    assert.equal(resumeText(resume({ reason: 'questions', count: 1 })), '1 question à répondre');
  });

  it('propositions : singulier et pluriel', () => {
    assert.equal(resumeText(resume({ reason: 'propositions', count: 2, status: 'A_VALIDER' })), '2 propositions à valider');
    assert.equal(resumeText(resume({ reason: 'propositions', count: 1, status: 'A_VALIDER' })), '1 proposition à valider');
  });

  it('révision', () => {
    assert.equal(resumeText(resume({ reason: 'revision', count: 1, status: 'OK' })), 'révision à valider');
  });

  it('échec : étape du parcours, sinon action ; panne et hors délai à la place d\'échec', () => {
    assert.equal(resumeText(resume({ reason: 'echec', count: 1, status: 'ECHEC', stepLabel: 'Recette' })), 'Recette en échec, sans rejeu');
    assert.equal(resumeText(resume({ reason: 'echec', count: 1, status: 'PANNE', stepLabel: 'Recette' })), 'Recette en panne, sans rejeu');
    assert.equal(resumeText(resume({ reason: 'echec', count: 1, status: 'TIMEOUT', stepLabel: 'Recette' })), 'Recette hors délai, sans rejeu');
    assert.equal(resumeText(resume({ reason: 'echec', count: 1, status: 'ECHEC', stepLabel: null, actionLabel: 'Revision spec' })), 'Revision spec en échec, sans rejeu');
  });
});
