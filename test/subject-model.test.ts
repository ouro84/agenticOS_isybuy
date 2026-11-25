// Modèle pur des sujets côté web (ADR-0029) : textes de rattachement, filtrage, préremplissage, lien Jira.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { SubjectAttachment, SubjectItem } from '../web/src/api.ts';
import type { SubjectStep } from '../web/src/api.ts';
import {
  activeSubjects, applyProposal, attachmentTarget, attachmentText, groupByJourney, isAllSubjectsQuery, isStepDone, jiraHref, matchSubjects,
  matchesAllSubjects, nextStep, prefillOf, proposalFor, sameProposal, stepOfAction, stepsWithoutAction, stepsWithoutActionText,
} from '../web/src/subjectModel.ts';

const item = (id: string, status: 'actif' | 'clos', prefill: SubjectItem['prefill'] = {}): SubjectItem => ({
  id, title: id, status, journeyId: 'produit', journey: null, notion: null, jira: [], createdAt: null, runs: 0, lastRun: null, prefill, steps: [], unread: 0, warnings: [],
});

describe('subjectModel', () => {
  it('attachmentText : un mot écrit pour chaque cas, jamais la couleur seule', () => {
    const explicit: SubjectAttachment = { kind: 'explicite', id: 'a', title: 'Facturation', missing: false };
    assert.equal(attachmentText(explicit), 'Facturation');
    assert.equal(attachmentText({ kind: 'explicite', id: 'a', title: null, missing: true }), 'Sujet introuvable');
    assert.equal(attachmentText({ kind: 'explicite', id: 'a', title: null, missing: true, unreadable: true }), 'Sujet illisible');
    assert.equal(attachmentText({ kind: 'deduit', id: 'a', title: 'Facturation', key: 'IDT-1' }), 'Facturation · déduit');
    assert.equal(
      attachmentText({ kind: 'ambigu', keys: ['IDT-9'], candidates: [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }] }),
      'Sujet ambigu (IDT-9)',
    );
  });

  it('attachmentTarget : pas de lien pour un rattachement ambigu ou un sujet introuvable', () => {
    assert.equal(attachmentTarget({ kind: 'explicite', id: 'a', title: 'A', missing: false }), 'a');
    assert.equal(attachmentTarget({ kind: 'deduit', id: 'b', title: 'B', key: 'IDT-1' }), 'b');
    assert.equal(attachmentTarget({ kind: 'explicite', id: 'a', title: null, missing: true }), null);
    assert.equal(attachmentTarget({ kind: 'explicite', id: 'a', title: null, missing: true, unreadable: true }), null);
    assert.equal(attachmentTarget({ kind: 'ambigu', keys: ['IDT-9'], candidates: [] }), null);
  });

  it('activeSubjects : les actifs seuls, ordre conservé', () => {
    assert.deepEqual(activeSubjects([item('a', 'actif'), item('b', 'clos'), item('c', 'actif')]).map((s) => s.id), ['a', 'c']);
    assert.deepEqual(activeSubjects([]), []);
  });

  it('prefillOf : étape de l’action, null sinon, jamais une clé de prototype', () => {
    const prefill = { 'product-spec': { stepId: 'spec', params: { besoin: 'x' } } };
    assert.deepEqual(prefillOf(item('a', 'actif', prefill), 'product-spec'), { stepId: 'spec', params: { besoin: 'x' } });
    assert.equal(prefillOf(item('a', 'actif', prefill), 'autre'), null);
    assert.equal(prefillOf(item('a', 'actif', prefill), 'constructor'), null);
  });

  it('jiraHref : base http(s) + clé encodée ; sans base valide, texte', () => {
    assert.equal(jiraHref('https://exemple.atlassian.net/browse/', 'IDT-12'), 'https://exemple.atlassian.net/browse/IDT-12');
    assert.equal(jiraHref(null, 'IDT-12'), null);
    assert.equal(jiraHref(undefined, 'IDT-12'), null);
    assert.equal(jiraHref('javascript:alert(1)//', 'IDT-12'), null);
    assert.equal(jiraHref('https://x/', 'A B/../'), 'https://x/A%20B%2F..%2F');
  });
});

type Status = NonNullable<SubjectStep['lastRun']>['status'];
const step = (id: string, kind: 'action' | 'jalon', status?: Status, declaredAction: string | null = null): SubjectStep => ({
  id, label: id, kind, action: kind === 'action' ? { id: `act-${id}`, label: id } : null, declaredAction, reason: declaredAction ? 'absente' : null, after: [],
  runs: status ? 1 : 0, lastRun: status ? { id: `r-${id}`, status, createdAt: '2026-11-24T10:00:00.000Z' } : null,
});

describe('nextStep (étape suivante du parcours)', () => {
  it('repère = dernière étape de la liste dont le dernier run est OK ; suivante = première étape à action après lui, jalons sautés', () => {
    const steps = [step('discovery', 'jalon'), step('spec', 'action', 'A_REPONDRE'), step('refinement', 'action', 'OK'), step('ready', 'jalon'), step('recette', 'action'), step('release', 'action')];
    const found = nextStep(steps);
    assert.equal(found.done?.id, 'refinement');
    assert.deepEqual(found.skipped.map((s) => s.id), ['ready']);
    assert.equal(found.next?.id, 'recette');
  });

  it('sans run OK : on part de la tête du parcours, jalons d’entrée sautés', () => {
    const found = nextStep([step('discovery', 'jalon'), step('spec', 'action', 'PANNE'), step('refinement', 'action')]);
    assert.equal(found.done, null);
    assert.deepEqual(found.skipped.map((s) => s.id), ['discovery']);
    assert.equal(found.next?.id, 'spec', 'un échec ne fait pas avancer : l’étape se relance');
  });

  it('plusieurs runs OK : le plus loin dans la liste l’emporte, même s’il est plus ancien', () => {
    const found = nextStep([step('a', 'action', 'OK'), step('b', 'action', 'OK'), step('c', 'action')]);
    assert.equal(found.done?.id, 'b');
    assert.equal(found.next?.id, 'c');
  });

  it('rien à lancer après le repère : next est null (parcours fini, ou jalons seuls)', () => {
    const finished = nextStep([step('a', 'action', 'OK'), step('livre', 'jalon')]);
    assert.equal(finished.next, null);
    assert.deepEqual(finished.skipped.map((s) => s.id), ['livre']);
    assert.equal(nextStep([]).next, null);
    assert.equal(nextStep([step('a', 'jalon'), step('b', 'jalon')]).next, null);
  });
});

describe('nextStep : règle D18 (étape faite, en cours, à reprendre)', () => {
  const three = (status: Status) => [step('a', 'action', 'OK'), step('b', 'action', status), step('c', 'action')];
  it('OK, A_VALIDER et PARTIEL comptent l’étape comme faite ; les deux derniers laissent un rappel', () => {
    const ok = nextStep(three('OK'));
    assert.equal(ok.done?.id, 'b');
    assert.equal(ok.doneNote, null);
    assert.equal(ok.next?.id, 'c');
    const toValidate = nextStep(three('A_VALIDER'));
    assert.equal(toValidate.done?.id, 'b');
    assert.equal(toValidate.doneNote, 'propositions à décider');
    assert.equal(toValidate.next?.id, 'c');
    const partial = nextStep(three('PARTIEL'));
    assert.equal(partial.done?.id, 'b');
    assert.equal(partial.doneNote, 'partiel');
    assert.equal(partial.next?.id, 'c');
  });
  it('EN_COURS : l’étape est « en cours », rien n’est proposé', () => {
    const found = nextStep(three('EN_COURS'));
    assert.equal(found.done?.id, 'a');
    assert.equal(found.running?.id, 'b');
    assert.equal(found.next, null, 'pas de relance pendant que ça tourne');
    assert.equal(nextStep([step('a', 'action', 'EN_COURS'), step('b', 'action')]).next, null);
  });
  it('PANNE, A_REPONDRE, ECHEC, TIMEOUT, ARRETE, INCONNU : l’étape se reprend, elle est proposée', () => {
    for (const status of ['PANNE', 'A_REPONDRE', 'ECHEC', 'TIMEOUT', 'ARRETE', 'INCONNU'] as const) {
      const found = nextStep(three(status));
      assert.equal(found.done?.id, 'a', status);
      assert.equal(found.next?.id, 'b', status);
      assert.equal(found.running, null, status);
      assert.equal(found.doneNote, null, status);
    }
  });
  it('isStepDone : même règle pour la marque « fait »', () => {
    assert.equal(isStepDone(step('a', 'action', 'OK')), true);
    assert.equal(isStepDone(step('a', 'action', 'A_VALIDER')), true);
    assert.equal(isStepDone(step('a', 'action', 'PARTIEL')), true);
    assert.equal(isStepDone(step('a', 'action', 'PANNE')), false);
    assert.equal(isStepDone(step('a', 'action', 'EN_COURS')), false);
    assert.equal(isStepDone(step('a', 'action')), false);
    assert.equal(isStepDone(step('j', 'jalon')), false);
  });
  it('deux étapes sur la même action : les runs n’arrivent qu’à la première (le serveur ne donne rien à la seconde)', () => {
    const first = step('spec', 'action', 'OK');
    const second = { ...step('relecture', 'action'), action: first.action };
    const found = nextStep([first, second, step('recette', 'action')]);
    assert.equal(found.done?.id, 'spec');
    assert.equal(found.next?.id, 'relecture');
    assert.equal(stepOfAction([first, second], 'act-spec')?.id, 'spec');
  });
});

describe('proposition du sujet au formulaire', () => {
  const subject = item('a', 'actif', { spec: { stepId: 'spec', params: { besoin: 'Spécifier X', extra: 'y' } } });
  it('proposalFor : noms déclarés par l’action seulement ; null hors parcours', () => {
    assert.deepEqual(proposalFor(subject, 'spec', ['besoin']), { stepId: 'spec', params: { besoin: 'Spécifier X' } });
    assert.equal(proposalFor(subject, 'autre', ['besoin']), null);
  });
  it('sameProposal : étape et valeurs', () => {
    assert.equal(sameProposal(null, null), true);
    assert.equal(sameProposal(null, { stepId: 's', params: {} }), false);
    assert.equal(sameProposal({ stepId: 's', params: { a: '1' } }, { stepId: 's', params: { a: '1' } }), true);
    assert.equal(sameProposal({ stepId: 's', params: { a: '1' } }, { stepId: 's', params: { a: '2' } }), false);
    assert.equal(sameProposal({ stepId: 's', params: { a: '1' } }, { stepId: 't', params: { a: '1' } }), false);
    assert.equal(sameProposal({ stepId: 's', params: { a: '1' } }, { stepId: 's', params: { a: '1', b: '2' } }), false);
  });
  const none = new Set<string>();
  it('applyProposal, choix d’un sujet : revient au défaut ce que l’ancien avait posé, remplace le reste hors valeurs verrouillées', () => {
    const out = applyProposal({ besoin: 'ancien', note: 'tapée', lie: 'rejoué' }, { besoin: 'ancien' }, { note: 'nouvelle', lie: 'autre' }, { besoin: 'déf', note: '', lie: '' }, new Set(['lie']), true);
    assert.deepEqual(out, { besoin: 'déf', note: 'nouvelle', lie: 'rejoué' });
  });
  it('applyProposal, relecture d’un sujet modifié : la valeur non touchée suit, celle de l’utilisateur reste', () => {
    const defaults = { besoin: '', note: '' };
    const followed = applyProposal({ besoin: 'Spécifier X', note: '' }, { besoin: 'Spécifier X' }, { besoin: 'Spécifier Y', note: 'n' }, defaults, none, false);
    assert.deepEqual(followed, { besoin: 'Spécifier Y', note: 'n' });
    const edited = applyProposal({ besoin: 'à moi', note: 'à moi aussi' }, { besoin: 'Spécifier X' }, { besoin: 'Spécifier Y', note: 'n' }, defaults, none, false);
    assert.deepEqual(edited, { besoin: 'à moi', note: 'à moi aussi' });
    const dropped = applyProposal({ besoin: 'Spécifier X' }, { besoin: 'Spécifier X' }, {}, { besoin: 'déf' }, none, false);
    assert.deepEqual(dropped, { besoin: 'déf' }, 'proposition retirée : défaut si non touchée');
  });
});

describe('étapes sans action (D17)', () => {
  const steps = [step('discovery', 'jalon'), step('testabilite', 'jalon', undefined, 'qa-testabilite'), step('spec', 'action')];
  it('seuls les jalons qui déclaraient une action comptent', () => {
    assert.deepEqual(stepsWithoutAction(steps).map((s) => s.id), ['testabilite']);
    assert.equal(stepsWithoutActionText(stepsWithoutAction(steps)), '1 étape sans action : testabilite');
    assert.equal(stepsWithoutActionText([step('A', 'jalon'), step('B', 'jalon')]), '2 étapes sans action : a, b');
  });
  it('stepOfAction : première étape de l’action, sinon null', () => {
    assert.equal(stepOfAction(steps, 'act-spec')?.id, 'spec');
    assert.equal(stepOfAction(steps, 'inconnue'), null);
  });
});

describe('liste et palette', () => {
  const subjects = [
    { ...item('a', 'actif'), title: 'Facturation électronique', jira: ['IDT-1'], journeyId: 'produit', journey: { id: 'produit', label: 'Sujet produit' } },
    { ...item('b', 'actif'), title: 'Relances', jira: ['IDT-2'], journeyId: 'support', journey: { id: 'support', label: 'Sujet support' } },
    { ...item('c', 'clos'), title: 'Import PunchOut', jira: ['IDT-3'], journeyId: 'produit', journey: { id: 'produit', label: 'Sujet produit' } },
    { ...item('d', 'actif'), title: 'Orphelin', journeyId: 'disparu', journey: null },
  ];
  it('groupByJourney : ordre d’apparition, id du parcours s’il est inconnu', () => {
    const groups = groupByJourney(subjects);
    assert.deepEqual(groups.map((g) => [g.label, g.items.map((s) => s.id)]), [['Sujet produit', ['a', 'c']], ['Sujet support', ['b']], ['disparu', ['d']]]);
  });
  it('matchSubjects : sans texte les actifs ; avec du texte aussi les clos, sans accents ni casse, par titre, id, clé ou parcours', () => {
    assert.deepEqual(matchSubjects(subjects, '').map((s) => s.id), ['a', 'b', 'd']);
    assert.deepEqual(matchSubjects(subjects, 'FACTU electro').map((s) => s.id), ['a']);
    assert.deepEqual(matchSubjects(subjects, 'punchout').map((s) => s.id), ['c']);
    assert.deepEqual(matchSubjects(subjects, 'idt-2').map((s) => s.id), ['b']);
    assert.deepEqual(matchSubjects(subjects, 'support').map((s) => s.id), ['b']);
    assert.deepEqual(matchSubjects(subjects, 'zzz'), []);
  });
  it('matchesAllSubjects : sans texte ou début de mot de « tous les sujets sujet liste parcours », jamais une sous-chaîne', () => {
    assert.equal(matchesAllSubjects(''), true);
    assert.equal(matchesAllSubjects('sujet'), true);
    assert.equal(matchesAllSubjects('tous les'), true);
    assert.equal(matchesAllSubjects('su'), true);
    assert.equal(matchesAllSubjects('factu'), false);
    assert.equal(matchesAllSubjects('ets'), false, 'milieu de « sujets »');
    assert.equal(matchesAllSubjects('ours'), false, 'fin de « parcours »');
  });
  it('isAllSubjectsQuery : des mots entiers seulement ; « pa », « l », « su » laissent passer un sujet trouvé', () => {
    assert.equal(isAllSubjectsQuery('sujet'), true);
    assert.equal(isAllSubjectsQuery('tous les sujets'), true);
    assert.equal(isAllSubjectsQuery('liste'), true);
    assert.equal(isAllSubjectsQuery(''), false);
    for (const partial of ['pa', 'l', 'su', 'tou']) assert.equal(isAllSubjectsQuery(partial), false, partial);
    assert.equal(isAllSubjectsQuery('factu'), false);
  });
});
