// Modèle pur des sujets côté web (ADR-0029) : textes de rattachement, filtrage, préremplissage, lien Jira.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Gesture, SubjectAttachment, SubjectItem, StepState, TimelineNext, TimelineStep } from '../web/src/api.ts';
import {
  activeSubjects, applyProposal, hereOf, nextActionAfter, notionFoldSummary, attachmentTarget, attachmentText, defaultStep, describeStepFailure, endText, launchParamLines, groupByJourney, isAllSubjectsQuery,
  jiraHref, launchQuestion, launchTarget, matchSubjects, matchesAllSubjects, nextTextOf, noteText, noteTone, offRouteRuns, orderRuns, prefillOf,
  primaryAction, proposalFor, reminders, rulingRunId, runsOfStep, sameProposal, stateWord, stepGestures, stepLinks, stepOfAction, stepsWithoutAction,
  stepsWithoutActionText, timelineArcs,
} from '../web/src/subjectModel.ts';

const item = (id: string, status: 'actif' | 'clos', prefill: SubjectItem['prefill'] = {}): SubjectItem => ({
  id, title: id, status, journeyId: 'produit', journey: null, notion: null, jira: [], createdAt: null, runs: 0, lastRun: null, prefill, next: null, unread: 0, warnings: [], currentStep: null, toResume: [],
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

/** Étape de la frise : état et gestes posés par le test, le reste neutre. */
const tstep = (id: string, over: Partial<TimelineStep> = {}): TimelineStep => ({
  id, label: id, after: [], kind: 'action', action: { id: `act-${id}`, label: id, questionsOnly: false }, declaredAction: null, reason: null,
  state: 'a-faire', note: null, ruling: null, mark: null, doneAt: null, runs: 0, launch: { mode: 'direct', params: { besoin: 'x' } }, replay: null, origin: null, ...over,
});
const jalon = (id: string, over: Partial<TimelineStep> = {}): TimelineStep => tstep(id, { kind: 'jalon', action: null, launch: null, ...over });
const ranRuling = (runId: string): NonNullable<TimelineStep['ruling']> => ({ kind: 'run', runId, status: 'OK', createdAt: '2026-11-24T10:00:00.000Z', endedAt: null, queued: false });
const markRuling = (state: 'fait' | 'sans-objet'): NonNullable<TimelineStep['ruling']> => ({ kind: 'marque', state, at: '2026-11-24T10:00:00.000Z' });
const sending = (sendState: 'running' | 'to-validate' | 'validated' | 'reopened'): NonNullable<TimelineStep['ruling']> => ({
  kind: 'envoi', originRunId: 'o', targetRunId: 't', latestRunId: 'l', sendState,
});
const next = (over: Partial<TimelineNext> = {}): TimelineNext => ({ anchor: null, principal: null, secondary: [], returns: [], running: [], end: null, ...over });
const nextItem = (stepId: string, gesture: Gesture = 'lancer', state: StepState = 'a-faire') => ({ stepId, label: stepId.toUpperCase(), state, gesture });

describe('libellés d’état et de rappel (la couleur ne porte jamais seule)', () => {
  it('stateWord : un mot par état', () => {
    assert.deepEqual(
      (['a-faire', 'en-cours', 'fait', 'a-reprendre', 'sans-objet'] as const).map(stateWord),
      ['à faire', 'en cours', 'fait', 'à reprendre', 'sans objet'],
    );
  });
  it('noteText : un texte par rappel, null sans rappel', () => {
    assert.equal(noteText(null), null);
    assert.equal(noteText('partiel'), 'partiel');
    assert.equal(noteText('propositions-a-decider'), 'propositions à décider');
    assert.equal(noteText('revision-a-valider'), 'révision à valider');
    assert.equal(noteText('propositions-refusees'), 'propositions refusées');
    assert.equal(noteText('questions-a-repondre'), 'questions à répondre');
    assert.equal(noteText('revision-rouverte'), 'révision rouverte');
    assert.equal(noteText('echec'), 'dernier run en échec');
  });
  it('noteTone : à valider et partiel gardent la couleur de leur statut, le reste suit l’état', () => {
    assert.equal(noteTone('propositions-a-decider'), 'a-valider');
    assert.equal(noteTone('revision-a-valider'), 'a-valider');
    assert.equal(noteTone('partiel'), 'partiel');
    assert.equal(noteTone('echec'), null);
    assert.equal(noteTone(null), null);
  });
  it('endText : une phrase par fin de chemin', () => {
    assert.match(endText('complete'), /terminé/);
    assert.match(endText('end-of-path'), /hors du chemin/);
    assert.match(endText('closed'), /clos/);
  });
});

describe('nextTextOf (phrase de tuile tirée de `next`)', () => {
  it('parcours inconnu : rien à dire', () => assert.equal(nextTextOf(null), null));
  it('une étape en cours passe avant tout', () => {
    assert.deepEqual(nextTextOf(next({ running: ['spec'], principal: nextItem('maquette') })), { kind: 'running' });
  });
  it('étape principale : son libellé', () => {
    assert.deepEqual(nextTextOf(next({ principal: nextItem('maquette') })), { kind: 'step', label: 'MAQUETTE' });
  });
  it('parcours terminé, fin de chemin, sujet clos', () => {
    assert.deepEqual(nextTextOf(next({ end: 'complete' })), { kind: 'done' });
    assert.deepEqual(nextTextOf(next({ end: 'end-of-path' })), { kind: 'end' });
    assert.deepEqual(nextTextOf(next({ end: 'closed' })), { kind: 'closed' });
  });
  it('ni étape ni fin : rien', () => assert.equal(nextTextOf(next()), null));
});

describe('défaut de la frise et liens entre étapes', () => {
  const steps = [jalon('discovery'), tstep('spec'), tstep('maquette')];
  it('defaultStep : la principale, sinon une étape en cours, sinon le repère, sinon la première', () => {
    assert.equal(defaultStep(steps, next({ principal: nextItem('maquette'), anchor: { stepId: 'spec', at: 'x' } })), 'maquette');
    assert.equal(defaultStep(steps, next({ running: ['spec'] })), 'spec');
    assert.equal(defaultStep(steps, next({ anchor: { stepId: 'spec', at: 'x' }, end: 'complete' })), 'spec');
    assert.equal(defaultStep(steps, next()), 'discovery');
    assert.equal(defaultStep(steps, next({ principal: nextItem('absente') })), 'discovery', 'id inconnu : la première');
    assert.equal(defaultStep([], next()), null);
  });
  it('timelineArcs : branches au-dessus (en avant, étapes non contiguës), retours dessous', () => {
    const route = [
      tstep('discovery'),
      tstep('spec', { after: ['discovery', 'refinement'] }),
      tstep('maquette', { after: ['spec'] }),
      tstep('refinement', { after: ['maquette'] }),
      tstep('ready', { after: ['refinement', 'discovery'] }),
    ];
    const { branches, returns } = timelineArcs(route);
    assert.deepEqual(branches.map((arc) => [arc.from, arc.to, arc.lane]), [['discovery', 'ready', 0]]);
    assert.deepEqual(returns.map((arc) => [arc.from, arc.to, arc.lane]), [['refinement', 'spec', 0]]);
  });
  it('timelineArcs : ni arc pour l’étape précédente (c’est le rail), ni pour une étape qui se cite elle-même ou un id inconnu', () => {
    const { branches, returns } = timelineArcs([tstep('a'), tstep('b', { after: ['a', 'b', 'zzz'] })]);
    assert.deepEqual(branches, []);
    assert.deepEqual(returns, []);
  });
  it('timelineArcs : deux branches qui se chevauchent prennent deux hauteurs', () => {
    const { branches } = timelineArcs([tstep('a'), tstep('b'), tstep('c', { after: ['a'] }), tstep('d', { after: ['b'] })]);
    assert.deepEqual(branches.map((arc) => [arc.from, arc.to, arc.lane]), [['a', 'c', 0], ['b', 'd', 1]]);
  });
  it('stepLinks : retour depuis, plusieurs entrées, plusieurs sorties, en mots', () => {
    const route = [
      tstep('discovery'),
      tstep('spec', { label: 'Spec', after: ['discovery', 'refinement'] }),
      tstep('refinement', { label: 'Refinement', after: ['spec'] }),
      tstep('revision', { label: 'Révision', after: ['spec', 'refinement'] }),
    ];
    assert.deepEqual(stepLinks(route, route[1]!), { returnFrom: ['Refinement'], afterAny: [], leadsTo: ['Refinement', 'Révision'] });
    assert.deepEqual(stepLinks(route, route[3]!), { returnFrom: [], afterAny: ['Spec', 'Refinement'], leadsTo: [] });
  });
});

describe('runs d’une étape', () => {
  const route = [tstep('spec'), tstep('relecture', { action: { id: 'act-spec', label: 'x', questionsOnly: false } }), tstep('recette')];
  const run = (id: string, actionId: string) => ({ id, actionId });
  it('un run va à la première étape qui porte son action ; hors parcours : aucune', () => {
    const runs = [run('r1', 'act-spec'), run('r2', 'act-recette'), run('r3', 'autre')];
    assert.deepEqual(runsOfStep(runs, route, route[0]!).map((r) => r.id), ['r1']);
    assert.deepEqual(runsOfStep(runs, route, route[1]!).map((r) => r.id), [], 'seconde étape sur la même action : jamais de run');
    assert.deepEqual(runsOfStep(runs, route, route[2]!).map((r) => r.id), ['r2']);
    assert.deepEqual(offRouteRuns(runs, route).map((r) => r.id), ['r3']);
    assert.equal(stepOfAction(route, 'act-spec')?.id, 'spec');
  });
  it('orderRuns : le run qui fait foi d’abord, le reste dans l’ordre reçu', () => {
    const runs = [run('r1', 'a'), run('r2', 'a'), run('r3', 'a')];
    assert.deepEqual(orderRuns(runs, 'r2').map((r) => r.id), ['r2', 'r1', 'r3']);
    assert.deepEqual(orderRuns(runs, null).map((r) => r.id), ['r1', 'r2', 'r3']);
    assert.deepEqual(orderRuns(runs, 'absent').map((r) => r.id), ['r1', 'r2', 'r3']);
  });
});

describe('gestes d’une étape (au plus deux visibles, le reste dans « Autres gestes »)', () => {
  it('sujet clos : aucun geste', () => {
    assert.deepEqual(stepGestures(tstep('a', { state: 'fait', ruling: ranRuling('r'), replay: { runId: 'r' } }), true), { shown: [], menu: [] });
  });
  it('jamais lancée : Lancer…, puis les marques dans le menu', () => {
    assert.deepEqual(stepGestures(tstep('a'), false), { shown: ['lancer'], menu: ['fait', 'sans-objet'] });
  });
  it('lancement impossible (action non lançable) : seulement les marques', () => {
    assert.deepEqual(stepGestures(tstep('a', { launch: null }), false), { shown: [], menu: ['fait', 'sans-objet'] });
  });
  it('déjà lancée : Rejouer et Continuer…, Lancer… et marques au menu (pas « fait » si elle l’est déjà)', () => {
    const done = tstep('a', { state: 'fait', ruling: ranRuling('r1'), replay: { runId: 'r1' }, runs: 1 });
    assert.deepEqual(stepGestures(done, false), { shown: ['rejouer', 'continuer'], menu: ['lancer', 'sans-objet'] });
    const redo = tstep('a', { state: 'a-reprendre', ruling: ranRuling('r1'), replay: { runId: 'r1' }, runs: 1 });
    assert.deepEqual(stepGestures(redo, false), { shown: ['rejouer', 'continuer'], menu: ['lancer', 'fait', 'sans-objet'] });
  });
  it('Rejouer absent quand le serveur ne l’offre pas', () => {
    const noReplay = tstep('a', { state: 'a-reprendre', ruling: ranRuling('r1'), replay: null, runs: 1 });
    assert.deepEqual(stepGestures(noReplay, false).shown, ['continuer']);
  });
  it('marque qui fait foi : Annuler la marque, Lancer… au menu', () => {
    const marked = tstep('a', { state: 'fait', ruling: markRuling('fait'), mark: { state: 'fait', at: 'x' } });
    assert.deepEqual(stepGestures(marked, false), { shown: ['annuler'], menu: ['lancer', 'sans-objet'] });
  });
  it('marque qui l’emporte sur un run fini : Rejouer et Continuer… restent au menu', () => {
    const marked = tstep('a', { state: 'fait', ruling: markRuling('fait'), mark: { state: 'fait', at: 'x' }, replay: { runId: 'r1' }, runs: 1 });
    assert.deepEqual(stepGestures(marked, false), { shown: ['annuler'], menu: ['rejouer', 'continuer', 'lancer', 'sans-objet'] });
  });
  it('marque dépassée par un run plus récent : l’annulation reste offerte, au menu', () => {
    const beaten = tstep('a', { state: 'a-reprendre', ruling: ranRuling('r1'), mark: { state: 'fait', at: 'x' }, replay: { runId: 'r1' }, runs: 1 });
    assert.deepEqual(stepGestures(beaten, false), { shown: ['rejouer', 'continuer'], menu: ['lancer', 'fait', 'sans-objet', 'annuler'] });
  });
  it('en cours : Suivre le run seulement (une marque serait refusée par le serveur)', () => {
    assert.deepEqual(stepGestures(tstep('a', { state: 'en-cours', ruling: ranRuling('r1') }), false), { shown: ['suivre'], menu: [] });
  });
  it('jalon : Marquer fait et Sans objet ; marqué : Annuler la marque et l’autre état', () => {
    assert.deepEqual(stepGestures(jalon('j'), false), { shown: ['fait'], menu: ['sans-objet'] });
    assert.deepEqual(stepGestures(jalon('j', { state: 'fait', ruling: markRuling('fait'), mark: { state: 'fait', at: 'x' } }), false), { shown: ['annuler'], menu: ['sans-objet'] });
    assert.deepEqual(stepGestures(jalon('j', { state: 'sans-objet', ruling: markRuling('sans-objet'), mark: { state: 'sans-objet', at: 'x' } }), false), { shown: ['annuler'], menu: ['fait'] });
  });
  it('étape de révision : jamais lancée par la frise, seulement les marques', () => {
    const revision = tstep('revision', { action: { id: 'revision-spec', label: 'Révision', questionsOnly: true }, launch: null });
    assert.deepEqual(stepGestures(revision, false), { shown: [], menu: ['fait', 'sans-objet'] });
  });
});

describe('geste principal de l’étape suivante', () => {
  it('lancer : lancement direct confirmé si le serveur le permet, sinon formulaire', () => {
    assert.deepEqual(primaryAction(tstep('a'), 'lancer'), { kind: 'launch', params: { besoin: 'x' } });
    assert.deepEqual(primaryAction(tstep('a', { launch: { mode: 'form', params: {}, missing: ['besoin'] } }), 'lancer'), { kind: 'form', missing: ['besoin'] });
  });
  it('formulaire : lien vers le formulaire, avec les paramètres à saisir', () => {
    assert.deepEqual(primaryAction(tstep('a', { launch: { mode: 'form', params: {}, missing: ['besoin', 'cle'] } }), 'formulaire'), { kind: 'form', missing: ['besoin', 'cle'] });
  });
  it('reprendre : Rejouer et Continuer sur le run qui fait foi', () => {
    assert.deepEqual(primaryAction(tstep('a', { state: 'a-reprendre', ruling: ranRuling('r1'), replay: { runId: 'r1' } }), 'reprendre'), { kind: 'resume', replayRunId: 'r1', continueRunId: 'r1' });
    assert.deepEqual(primaryAction(tstep('a', { state: 'a-reprendre', ruling: ranRuling('r1') }), 'reprendre'), { kind: 'resume', replayRunId: null, continueRunId: 'r1' });
  });
  it('marquer : un jalon se marque', () => assert.deepEqual(primaryAction(jalon('j'), 'marquer'), { kind: 'mark' }));
  it('envoyer : lien vers le run d’origine des questions', () => {
    assert.deepEqual(primaryAction(tstep('rev', { origin: { runId: 'orig' } }), 'envoyer'), { kind: 'origin', runId: 'orig' });
    assert.deepEqual(primaryAction(tstep('rev', { ruling: sending('reopened') }), 'envoyer'), { kind: 'origin', runId: 'o' });
    assert.deepEqual(primaryAction(tstep('rev'), 'envoyer'), { kind: 'none' });
  });
  it('attendre : lien vers le run en cours (la dernière suite pour un envoi)', () => {
    assert.deepEqual(primaryAction(tstep('a', { state: 'en-cours', ruling: ranRuling('r9') }), 'attendre'), { kind: 'wait', runId: 'r9' });
    assert.deepEqual(primaryAction(tstep('rev', { state: 'en-cours', ruling: sending('running') }), 'attendre'), { kind: 'wait', runId: 'l' });
    assert.deepEqual(primaryAction(tstep('a'), 'attendre'), { kind: 'none' });
  });
  it('étape introuvable dans la frise : aucun geste', () => assert.deepEqual(primaryAction(undefined, 'lancer'), { kind: 'none' }));
});

describe('confirmation du lancement direct et refus (point de revue 5)', () => {
  it('launchTarget : la clé Jira principale, sinon le titre du sujet', () => {
    assert.equal(launchTarget({ jira: ['IDT-1', 'IDT-2'], title: 'Facturation' }), 'IDT-1');
    assert.equal(launchTarget({ jira: [], title: 'Facturation' }), 'Facturation');
  });
  it('launchQuestion : une ligne, « Lancer <étape> sur <clé> ? »', () => {
    assert.equal(launchQuestion('Refinement', { jira: ['IDT-15798'], title: 'T' }), 'Lancer Refinement sur IDT-15798 ?');
    assert.equal(launchQuestion('Spec', { jira: [], title: 'Notifications' }), 'Lancer Spec sur Notifications ?');
  });
  it('launchParamLines : nom = valeur, tronqué, plafonné', () => {
    assert.deepEqual(launchParamLines({ besoin: 'Spécifier  « X »\n(IDT-1)' }), ['besoin = Spécifier « X » (IDT-1)']);
    assert.equal(launchParamLines({ a: 'x'.repeat(200) })[0], `a = ${'x'.repeat(79)}…`);
    assert.deepEqual(launchParamLines({ a: '1', b: '2', c: '3' }, 2), ['a = 1', 'b = 2', '… et 1 autre']);
    assert.deepEqual(launchParamLines({}), []);
  });
  it('400 au lancement direct : le formulaire s’ouvre, avec l’erreur du serveur', () => {
    assert.deepEqual(describeStepFailure({ status: 400, message: 'besoin : valeur hors du motif' }, 'launch'), {
      message: 'Paramètres refusés : besoin : valeur hors du motif', runId: null, form: true,
    });
    assert.equal(describeStepFailure({ status: 400, message: 'm' }, 'replay').form, true);
  });
  it('409 de doublon : mène au run en cours', () => {
    assert.deepEqual(describeStepFailure({ status: 409, message: 'x', runId: 'r7' }, 'launch'), { message: 'Un run identique tourne déjà.', runId: 'r7', form: false });
    assert.deepEqual(describeStepFailure({ status: 409, message: 'x', runId: 'r7' }, 'replay'), { message: 'Un run identique tourne déjà.', runId: 'r7', form: false });
  });
  it('409 de précondition de Rejouer : la raison, sans point doublé', () => {
    assert.deepEqual(describeStepFailure({ status: 409, message: 'x', reason: 'le run tourne encore.' }, 'replay'), {
      message: 'Rejouer impossible : le run tourne encore.', runId: null, form: false,
    });
  });
  it('refus d’une marque : le message du serveur tel quel, jamais le formulaire', () => {
    assert.deepEqual(describeStepFailure({ status: 409, message: 'Sujet clos.', code: 'closed' }, 'mark'), { message: 'Sujet clos.', runId: null, form: false });
    assert.deepEqual(describeStepFailure({ status: 409, message: 'Un run tourne.', code: 'running', runId: 'r3' }, 'mark'), { message: 'Un run tourne.', runId: 'r3', form: false });
    assert.equal(describeStepFailure({ status: 400, message: 'corps invalide' }, 'mark').form, false);
  });
  it('refus du CLI sur une marque : le motif, sans point doublé', () => {
    assert.deepEqual(
      describeStepFailure({ status: 409, message: 'marquage impossible', code: 'cli-refused', reason: '100 marques au plus par sujet' }, 'mark'),
      { message: 'Marquage impossible : 100 marques au plus par sujet.', runId: null, form: false },
    );
  });
  it('serveur injoignable ou autre erreur : le message tel quel', () => {
    assert.deepEqual(describeStepFailure({ status: 0, message: 'Le serveur ne répond pas.' }, 'launch'), { message: 'Le serveur ne répond pas.', runId: null, form: false });
    assert.equal(describeStepFailure({ status: 503, message: 'Lanceur absent.' }, 'launch').form, false);
  });
});

describe('run à ouvrir pour une étape', () => {
  it('rulingRunId : le run qui fait foi, la dernière suite d’un envoi, null pour une marque ou rien', () => {
    assert.equal(rulingRunId(tstep('a', { ruling: ranRuling('r1') })), 'r1');
    assert.equal(rulingRunId(tstep('a', { ruling: sending('running') })), 'l');
    assert.equal(rulingRunId(tstep('a', { ruling: markRuling('fait') })), null);
    assert.equal(rulingRunId(tstep('a')), null);
  });
});

describe('rappels du bloc « Étape suivante »', () => {
  it('reminders : les étapes à décider ou à valider, avec le run à ouvrir (la dernière suite pour une révision)', () => {
    const route = [
      tstep('a'),
      tstep('refinement', { state: 'fait', note: 'propositions-a-decider', ruling: ranRuling('r5') }),
      tstep('revision', { state: 'fait', note: 'revision-a-valider', ruling: sending('to-validate') }),
      tstep('spec', { state: 'fait', note: 'partiel', ruling: ranRuling('r6') }),
    ];
    assert.deepEqual(reminders(route).map((entry) => [entry.step.id, entry.runId]), [['refinement', 'r5'], ['revision', 'l']]);
  });
});

describe('proposition du sujet au formulaire', () => {
  const subject = item('a', 'actif', { spec: { stepId: 'spec', params: { besoin: 'Spécifier X', extra: 'y' } } });
  it('proposalFor : noms déclarés par l’action seulement ; null hors parcours', () => {
    assert.deepEqual(proposalFor(subject, 'spec', ['besoin']), { stepId: 'spec', params: { besoin: 'Spécifier X' } });
    assert.equal(proposalFor(subject, 'autre', ['besoin']), null);
  });
  it('proposalFor : valeurs du manifeste (stepId null, #119) gardées avec `declared`, filtrées comme les autres', () => {
    const declared = item('b', 'actif', {
      revue: { stepId: null, params: { cle: 'IDT-4' }, declared: ['cle'] },
      spec: { stepId: 'spec', params: { besoin: 'B', cle: 'IDT-4' }, declared: ['cle'] },
    });
    assert.deepEqual(proposalFor(declared, 'revue', ['cle']), { stepId: null, params: { cle: 'IDT-4' }, declared: ['cle'] });
    assert.deepEqual(proposalFor(declared, 'spec', ['besoin']), { stepId: 'spec', params: { besoin: 'B' } }, 'cle non déclarée : retirée aussi de declared');
    assert.deepEqual(proposalFor(declared, 'spec', ['besoin', 'cle']), { stepId: 'spec', params: { besoin: 'B', cle: 'IDT-4' }, declared: ['cle'] });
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
  const steps = [jalon('discovery'), jalon('testabilite', { declaredAction: 'qa-testabilite', reason: 'absente' }), tstep('spec')];
  it('seuls les jalons qui déclaraient une action comptent', () => {
    assert.deepEqual(stepsWithoutAction(steps).map((s) => s.id), ['testabilite']);
    assert.equal(stepsWithoutActionText(stepsWithoutAction(steps)), '1 étape sans action : testabilite');
    assert.equal(stepsWithoutActionText([jalon('A'), jalon('B')]), '2 étapes sans action : a, b');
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

describe('repère « Vous êtes ici » (#131)', () => {
  const steps = [jalon('discovery'), tstep('spec'), tstep('maquette', { state: 'fait' }), tstep('recette')];
  it('hereOf : la suivante, sinon l’étape qui tourne, sinon la dernière faite, sinon rien', () => {
    assert.equal(hereOf(steps, next({ principal: nextItem('discovery'), running: ['spec'], anchor: { stepId: 'maquette', at: 'x' } }))?.step.id, 'discovery');
    assert.equal(hereOf(steps, next({ running: ['spec'], anchor: { stepId: 'maquette', at: 'x' } }))?.via, 'en-cours');
    assert.deepEqual(hereOf(steps, next({ anchor: { stepId: 'maquette', at: 'x' } }))?.via, 'repere');
    assert.equal(hereOf(steps, next()), null);
    assert.equal(hereOf(steps, next({ principal: nextItem('absente') })), null);
  });
  it('nextActionAfter : après un jalon seulement, la première action à faire ou à reprendre', () => {
    assert.equal(nextActionAfter(steps, steps[0]!)?.id, 'spec');
    assert.equal(nextActionAfter(steps, steps[1]!), null);
    const allDone = [jalon('discovery'), tstep('spec', { state: 'fait' }), tstep('recette', { state: 'a-reprendre' })];
    assert.equal(nextActionAfter(allDone, allDone[0]!)?.id, 'recette');
    assert.equal(nextActionAfter([jalon('fin')], jalon('fin')), null);
  });
});

describe('notionFoldSummary (ligne repliée « Proposer depuis Notion », #131)', () => {
  const lane = (label: string, n: number) => ({ label, items: Array.from({ length: n }, () => ({})) });
  it('total, puis la répartition des couloirs non vides', () => {
    assert.equal(
      notionFoldSummary([lane('Now', 6), lane('Next', 5), lane('Later', 2), lane('Sans horizon', 10)], false),
      '23 lignes de la roadmap Notion dont vous êtes Owner : 6 Now, 5 Next, 2 Later, 10 sans horizon',
    );
    assert.equal(notionFoldSummary([lane('Now', 1), lane('Next', 0)], false), '1 ligne de la roadmap Notion dont vous êtes Owner : 1 Now');
    assert.equal(notionFoldSummary([lane('Now', 0)], false), '0 ligne de la roadmap Notion dont vous êtes Owner');
    assert.match(notionFoldSummary([lane('Now', 50)], true), /^50\+ lignes/);
  });
});
