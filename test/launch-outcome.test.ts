// Issue d'un geste qui lance un run (#200) : lecture d'un refus, puis phrase de chaque geste, statut par statut.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { launchFailure, launchIssueOf, launchTitle, promptTooLong, proposalsChanged } from '../web/src/launchOutcome.ts';
import type { LaunchGesture } from '../web/src/launchOutcome.ts';

const api = (status: number, over: Partial<{ message: string; runId: string | null; reason: string | null; code: string | null }> = {}) => ({
  status, message: over.message ?? 'message du serveur.', runId: over.runId ?? null, reason: over.reason ?? null, code: over.code ?? null,
});

const msg = (err: unknown, gesture: LaunchGesture) => launchFailure(err, gesture).message;

describe('launchIssueOf : une issue par statut', () => {
  it('statut × issue', () => {
    assert.equal(launchIssueOf(api(0)).kind, 'unreachable');
    assert.equal(launchIssueOf(api(400)).kind, 'params');
    assert.equal(launchIssueOf(api(409, { runId: 'r1' })).kind, 'duplicate');
    assert.equal(launchIssueOf(api(409)).kind, 'precondition');
    assert.equal(launchIssueOf(api(409, { runId: '' })).kind, 'precondition');
    assert.equal(launchIssueOf(api(413)).kind, 'too-long');
    assert.equal(launchIssueOf(api(429)).kind, 'saturated');
    assert.equal(launchIssueOf(api(503)).kind, 'unavailable');
    for (const status of [415, 422, 500]) assert.equal(launchIssueOf(api(status)).kind, 'refused');
  });

  it('hors API : erreur, connue ou non ; champs absents lus comme null', () => {
    assert.deepEqual(launchIssueOf(new TypeError('réseau')), { kind: 'error', known: true, status: -1, message: 'réseau', runId: null, reason: null, code: null });
    assert.deepEqual(launchIssueOf('texte'), { kind: 'error', known: false, status: -1, message: 'texte', runId: null, reason: null, code: null });
    assert.deepEqual(launchIssueOf({ status: 409, message: 'm' }), { kind: 'precondition', status: 409, message: 'm', runId: null, reason: null, code: null });
  });

  it('propositions changées, consigne trop longue', () => {
    assert.equal(proposalsChanged(launchIssueOf(api(409, { code: 'proposals-changed' }))), true);
    assert.equal(proposalsChanged(launchIssueOf(api(409, { reason: 'elles ont changé' }))), true);
    assert.equal(proposalsChanged(launchIssueOf(api(409, { code: 'not-grantable' }))), false);
    assert.equal(proposalsChanged(launchIssueOf(api(422, { code: 'stale' }))), false);
    assert.equal(promptTooLong(launchIssueOf(api(413, { code: 'prompt-too-long', reason: '70 Ko' }))), '70 Ko');
    assert.equal(promptTooLong(launchIssueOf(api(413, { code: 'prompt-too-long' }))), 'message du serveur.');
    assert.equal(promptTooLong(launchIssueOf(api(413))), null);
  });
});

describe('launchFailure : statut × geste, mot pour mot', () => {
  const dup = api(409, { runId: 'r9' });
  const pre = api(409, { reason: 'la session a expiré.' });
  const preBare = api(409, { message: 'refus nu' });

  it('doublon : le run en cours à ouvrir, une phrase par geste', () => {
    const expected: Record<LaunchGesture, string> = {
      replay: 'Un run identique tourne déjà.', continue: 'Une suite de ce run tourne déjà.', authorize: 'Une suite autorisée de ce run existe déjà.',
      answers: 'Une suite de ce run tourne déjà.', send: 'Un envoi identique tourne déjà.', 'step-launch': 'Un run identique tourne déjà.',
      'step-replay': 'Un run identique tourne déjà.', prep: 'message du serveur.', pieces: 'message du serveur.',
    };
    for (const [gesture, message] of Object.entries(expected) as [LaunchGesture, string][]) {
      const failure = launchFailure(dup, gesture);
      assert.equal(failure.message, message, gesture);
      assert.equal(failure.runId, gesture === 'prep' || gesture === 'pieces' ? null : 'r9', gesture);
    }
  });

  it('précondition avec raison : verbe du geste ; la page du run garde la raison brute, les autres la coupent', () => {
    assert.equal(msg(pre, 'replay'), 'Rejouer impossible : la session a expiré..');
    assert.equal(msg(pre, 'continue'), 'Continuer impossible : la session a expiré..');
    assert.equal(msg(pre, 'authorize'), 'Autoriser impossible : la session a expiré.');
    assert.equal(msg(pre, 'answers'), 'Envoi impossible : la session a expiré.');
    assert.equal(msg(pre, 'send'), 'Envoi impossible : la session a expiré.');
    assert.equal(msg(pre, 'step-launch'), 'Lancement impossible : la session a expiré.');
    assert.equal(msg(pre, 'step-replay'), 'Rejouer impossible : la session a expiré.');
    assert.equal(msg(pre, 'prep'), 'message du serveur.');
  });

  it('précondition sans raison : le message, sauf l’envoi (raison du code, sinon message)', () => {
    for (const gesture of ['replay', 'continue', 'authorize', 'answers', 'step-launch', 'step-replay'] as const) assert.equal(msg(preBare, gesture), 'refus nu', gesture);
    assert.equal(msg(preBare, 'send'), 'Envoi impossible : refus nu.');
    assert.equal(msg(api(409, { code: 'not-final' }), 'send'), 'Envoi impossible : ce run n’est pas fini.');
    assert.equal(msg(api(409, { code: 'questions-changed' }), 'send'), 'Les questions de ce run ont changé depuis leur affichage : le détail est relu, vérifier puis renvoyer.');
    assert.equal(msg(api(409, { code: 'proposals-changed' }), 'authorize'), 'Les propositions ont changé depuis leur affichage. Les relire avant de recocher.');
  });

  it('frise : un runId vide vaut encore doublon (lecture d’avant #200)', () => {
    assert.deepEqual(launchFailure(api(409, { runId: '', reason: 'x' }), 'step-launch'), { message: 'Un run identique tourne déjà.', runId: '', form: false });
    assert.deepEqual(launchFailure(api(409, { runId: '', reason: 'x' }), 'replay'), { message: 'Rejouer impossible : x.', runId: null, form: false });
  });

  it('paramètres refusés (400) : formulaire prérempli pour Rejouer et la frise seulement', () => {
    const bad = api(400, { message: 'besoin : hors motif' });
    for (const gesture of ['replay', 'step-launch', 'step-replay'] as const) {
      assert.deepEqual(launchFailure(bad, gesture), { message: 'Paramètres refusés : besoin : hors motif', runId: null, form: true }, gesture);
    }
    for (const gesture of ['continue', 'authorize', 'answers', 'send', 'prep', 'pieces'] as const) {
      assert.deepEqual(launchFailure(bad, gesture), { message: 'besoin : hors motif', runId: null, form: false }, gesture);
    }
  });

  it('trop long (413)', () => {
    assert.equal(msg(api(413), 'authorize'), 'Précision trop longue : 8 Ko au plus.');
    assert.equal(msg(api(413), 'answers'), 'Note trop longue : 8 Ko au plus.');
    assert.equal(msg(api(413, { code: 'prompt-too-long', reason: 'texte de 70 Ko, 64 Ko au plus.' }), 'answers'), 'Envoi impossible : texte de 70 Ko, 64 Ko au plus.');
    assert.equal(msg(api(413), 'send'), 'Envoi impossible : le texte à envoyer est trop long.');
    assert.equal(msg(api(413, { reason: 'trop.' }), 'send'), 'Envoi impossible : trop.');
    for (const gesture of ['replay', 'continue', 'step-launch', 'step-replay', 'prep', 'pieces'] as const) assert.equal(msg(api(413), gesture), 'message du serveur.', gesture);
  });

  it('saturé (429) et indisponible (503)', () => {
    const busy = api(429, { message: 'trop de lancements en cours, réessayer dans un instant' });
    const down = api(503, { message: 'lancement indisponible sur ce serveur.' });
    for (const gesture of ['authorize', 'answers', 'send'] as const) {
      assert.equal(msg(busy, gesture), 'Trop de runs en cours : trop de lancements en cours, réessayer dans un instant. Réessayer dans un instant.', gesture);
      assert.equal(msg(down, gesture), 'Lancement indisponible : lancement indisponible sur ce serveur. Réessayer dans un instant.', gesture);
    }
    assert.equal(msg(busy, 'pieces'), 'Trop de lancements en cours : réessayer dans un instant.');
    for (const gesture of ['replay', 'continue', 'step-launch', 'step-replay', 'prep'] as const) {
      assert.equal(msg(busy, gesture), busy.message, gesture);
      assert.equal(msg(down, gesture), down.message, gesture);
    }
  });

  it('injoignable (0), autre statut, erreur hors API', () => {
    const gestures: LaunchGesture[] = ['replay', 'continue', 'authorize', 'answers', 'send', 'step-launch', 'step-replay', 'prep', 'pieces'];
    for (const gesture of gestures) {
      assert.equal(msg(api(0, { message: 'Le serveur ne répond pas.' }), gesture), 'Le serveur ne répond pas.', gesture);
      assert.equal(msg(api(500, { message: 'panne' }), gesture), 'panne', gesture);
      assert.equal(msg(new Error('réseau'), gesture), 'réseau', gesture);
    }
    assert.equal(msg('texte', 'replay'), 'texte');
    assert.equal(msg('texte', 'prep'), 'Erreur inattendue.');
  });
});

describe('launchTitle : titre d’un refus au lancement', () => {
  it('par statut, « Lancement impossible » sinon', () => {
    assert.equal(launchTitle(launchIssueOf(api(0))), 'Serveur injoignable');
    assert.equal(launchTitle(launchIssueOf(api(409, { runId: 'r' }))), 'Déjà en cours');
    assert.equal(launchTitle(launchIssueOf(api(409))), 'Déjà en cours');
    assert.equal(launchTitle(launchIssueOf(api(500))), 'Run créé, mais le worker n’a pas démarré');
    assert.equal(launchTitle(launchIssueOf(api(418))), 'Lancement impossible');
    assert.equal(launchTitle(launchIssueOf(new Error('x'))), 'Lancement impossible');
  });
});
