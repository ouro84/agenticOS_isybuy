/// <reference lib="dom" />
// Modèle des écrans d'envoi des questions (#30, ADR-0031) : « Envoyer à… », verrou, questions fermées, décision sur la cible.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Answer, Question, QuestionState, QuestionsView, RunDetail, SendDetail, SendEntry, TargetView } from '../web/src/api.ts';
import {
  cancelAcceptanceWarning, closedQuestions, decisionButtons, describeDecisionError, describeSendError, draftLine, openIdsToSend, ranksOf, readDecisionMark, sendAvailability, sendHistory, sentIdsOf,
  summarizeQuestionsParam, targetDecision, untreatedTarget, VALIDATION_REASONS, withoutTreated,
} from '../web/src/questions.ts';

function q(n: number, over: Partial<Question> = {}): Question {
  return {
    n, id: `Q-${n}`, text: `Question ${n}`, type: 'unique',
    options: [{ id: 'A', label: 'Oui' }, { id: 'B', label: 'Non' }],
    recommended: [], reason: null, missingSource: null, source: null, theme: null, blocking: true, origin: 'block', issue: null,
    ...over,
  };
}

const ITEMS = [q(1), q(2), q(3, { issue: 'options manquantes' }), q(4), q(5, { type: 'libre', options: [] })];

function view(over: Partial<QuestionsView> = {}): QuestionsView {
  return { items: ITEMS, error: null, fingerprint: 'f'.repeat(64), origin: 'meta', answerable: { ok: true }, draft: null, inherited: {}, ...over };
}

const SEND: SendDetail = {
  compatible: [{ id: 'revision-spec', label: 'Réviser une spec' }],
  preview: { count: 4, withDraft: 1, bytes: 900 },
  lock: { locked: false, targetRunId: null, state: null },
  warnings: [],
};

const ROOT = '20261125-110233-revision-spec-4a90';

describe('rangs et questions fermées', () => {
  it('ranksOf : seules les questions exploitables comptent, dans l’ordre', () => {
    const { ranks, total } = ranksOf(view());
    assert.equal(total, 4);
    assert.deepEqual(ranks, { 'Q-1': 1, 'Q-2': 2, 'Q-4': 3, 'Q-5': 4 });
  });

  it('withoutTreated : retire les traitées, garde l’empreinte, rend la même vue sans rien à retirer', () => {
    const base = view();
    const states: Record<string, QuestionState> = {
      'Q-1': { state: 'treated', targetRunId: ROOT, summary: 'Spec § 3' },
      'Q-2': { state: 'untreated', targetRunId: ROOT },
    };
    const out = withoutTreated(base, states);
    assert.deepEqual(out.items.map((item) => item.id), ['Q-2', 'Q-3', 'Q-4', 'Q-5']);
    assert.equal(out.fingerprint, base.fingerprint);
    assert.equal(withoutTreated(base, {}), base);
    assert.equal(withoutTreated(base, undefined), base);
  });

  it('closedQuestions : rang de la liste complète, résumé, run qui a traité', () => {
    const run = {
      questions: view(),
      questionStates: {
        'Q-1': { state: 'treated', targetRunId: ROOT, summary: 'Spec § 3.2' },
        'Q-4': { state: 'treated', targetRunId: ROOT },
        'Q-2': { state: 'open' },
      },
    } as Pick<RunDetail, 'questions' | 'questionStates'>;
    assert.deepEqual(closedQuestions(run), [
      { id: 'Q-1', rank: 1, text: 'Question 1', summary: 'Spec § 3.2', targetRunId: ROOT },
      { id: 'Q-4', rank: 3, text: 'Question 4', summary: '', targetRunId: ROOT },
    ]);
    assert.deepEqual(closedQuestions({ questions: null, questionStates: {} }), []);
  });

  it('untreatedTarget : seule une question non traitée porte un repère', () => {
    const run = { questionStates: { 'Q-4': { state: 'untreated', targetRunId: ROOT }, 'Q-2': { state: 'sent', targetRunId: ROOT }, 'Q-5': { state: 'open' } } } as Pick<RunDetail, 'questionStates'>;
    assert.equal(untreatedTarget(run, 'Q-4'), ROOT);
    assert.equal(untreatedTarget(run, 'Q-2'), null);
    assert.equal(untreatedTarget(run, 'Q-5'), null);
    assert.equal(untreatedTarget(run, 'absente'), null);
    assert.equal(untreatedTarget({}, 'Q-4'), null);
  });

  it('openIdsToSend : ouvertes et non traitées, ni fermées ni envoyées', () => {
    const run = {
      questions: view(),
      questionStates: { 'Q-1': { state: 'treated' }, 'Q-2': { state: 'sent' }, 'Q-4': { state: 'untreated' }, 'Q-5': { state: 'open' } },
    } as Pick<RunDetail, 'questions' | 'questionStates'>;
    assert.deepEqual(openIdsToSend(run), ['Q-4', 'Q-5']);
  });
});

describe('sendAvailability (D58)', () => {
  const run = (over: Partial<Pick<RunDetail, 'questions' | 'send'>> = {}): Pick<RunDetail, 'questions' | 'send'> => ({
    questions: view(), send: SEND, ...over,
  });

  it('prêt : « Envoyer à… » seul tant que toutes les questions partent', () => {
    const out = sendAvailability(run({ send: { ...SEND, preview: { count: 4, withDraft: 2, bytes: 1 } } }));
    assert.deepEqual(out, { kind: 'ready', compatible: SEND.compatible, count: 4, withDraft: 2, total: 4, label: 'Envoyer à…' });
  });

  it('prêt : le libellé dit le nombre de questions ouvertes quand une révision en a déjà fermé', () => {
    const two = sendAvailability(run({ send: { ...SEND, preview: { count: 2, withDraft: 1, bytes: 1 } } }));
    assert.ok(two.kind === 'ready' && two.label === 'Envoyer à… (2 ouvertes)');
    const one = sendAvailability(run({ send: { ...SEND, preview: { count: 1, withDraft: 0, bytes: 1 } } }));
    assert.ok(one.kind === 'ready' && one.label === 'Envoyer à… (1 ouverte)');
  });

  it('absent : pas de question exploitable, questions relues du CR, ou serveur sans envoi', () => {
    assert.deepEqual(sendAvailability(run({ questions: null })), { kind: 'hidden' });
    assert.deepEqual(sendAvailability(run({ questions: view({ items: [q(1, { issue: 'mal formée' })] }) })), { kind: 'hidden' });
    assert.deepEqual(sendAvailability(run({ questions: view({ origin: 'report' }) })), { kind: 'hidden' });
    assert.deepEqual(sendAvailability({ questions: view() }), { kind: 'hidden' });
  });

  it('grisé : aucune action compatible, avec sa raison écrite', () => {
    const out = sendAvailability(run({ send: { ...SEND, compatible: [], preview: null } }));
    assert.ok(out.kind === 'off' && out.runId === null && /aucune action du registre/.test(out.reason));
  });

  it('grisé : verrou en cours ou à valider, la raison se termine sur un lien vers la cible', () => {
    const running = sendAvailability(run({ send: { ...SEND, lock: { locked: true, targetRunId: ROOT, state: 'running' } } }));
    assert.deepEqual(running, { kind: 'off', reason: 'les questions sont en révision dans', runId: ROOT });
    const wait = sendAvailability(run({ send: { ...SEND, lock: { locked: true, targetRunId: ROOT, state: 'to-validate' } } }));
    assert.deepEqual(wait, { kind: 'off', reason: 'les questions sont en attente de validation dans', runId: ROOT });
    const orphan = sendAvailability(run({ send: { ...SEND, lock: { locked: true, targetRunId: null, state: 'running' } } }));
    assert.ok(orphan.kind === 'off' && orphan.runId === null);
  });

  it('grisé : rien d’ouvert à envoyer', () => {
    const out = sendAvailability(run({ send: { ...SEND, preview: null } }));
    assert.deepEqual(out, { kind: 'off', reason: 'aucune question ouverte à envoyer', runId: null });
  });
});

describe('sendHistory', () => {
  const sends: SendEntry[] = [
    { rootId: 'old', state: 'reopened', createdAt: '2026-11-24T09:00:00.000Z', sentIds: ['Q-1', 'Q-2'] },
    { rootId: ROOT, state: 'validated', createdAt: '2026-11-25T11:02:00.000Z', sentIds: ['Q-1', 'Q-2', 'Q-4'] },
    { rootId: 'running', state: 'running', createdAt: '2026-11-26T08:00:00.000Z', sentIds: ['Q-4'] },
  ];

  it('envois finis seulement, du plus récent au plus ancien, avec fermées et retour', () => {
    const states: Record<string, QuestionState> = {
      'Q-1': { state: 'treated', targetRunId: ROOT, summary: 'x' },
      'Q-2': { state: 'treated', targetRunId: ROOT, summary: 'y' },
      'Q-4': { state: 'untreated', targetRunId: ROOT },
    };
    assert.deepEqual(sendHistory({ sends, questionStates: states }), [
      { rootId: ROOT, createdAt: '2026-11-25T11:02:00.000Z', state: 'validated', closed: 2, back: 1 },
      { rootId: 'old', createdAt: '2026-11-24T09:00:00.000Z', state: 'reopened', closed: 0, back: 2 },
    ]);
  });

  it('rien sans envoi ; trois lignes au plus', () => {
    assert.deepEqual(sendHistory({}), []);
    const many = Array.from({ length: 5 }, (_, i) => ({ rootId: `r${i}`, state: 'reopened' as const, createdAt: `2026-11-2${i}T09:00:00.000Z`, sentIds: ['Q-1'] }));
    assert.equal(sendHistory({ sends: many, questionStates: {} }).length, 3);
  });
});

describe('draftLine : ce qui part pour une question', () => {
  const choice = q(1, { options: [{ id: 'A', label: 'Oui' }, { id: 'B', label: 'Non' }], recommended: ['A'] });
  const free = q(2, { type: 'libre', options: [] });
  const at = (answer: Answer | null, question = choice) => draftLine(question, answer);

  it('sans réponse, remis à plus tard ou sans contenu exploitable : l’agent proposera une réponse', () => {
    for (const answer of [null, { state: 'plus-tard' } as Answer, { state: 'answered', choice: ['Z'] } as Answer, { state: 'answered', other: '  ' } as Answer]) {
      assert.deepEqual(at(answer), { kind: 'open', text: 'Sans réponse : l’agent proposera une réponse sourcée', comment: null });
    }
    assert.equal(at({ state: 'answered', text: '' }, free).kind, 'open');
  });

  it('brouillon : choix, « Autre », recommandation, hypothèse, texte libre, commentaire', () => {
    assert.equal(at({ state: 'answered', choice: ['B'] }).text, 'Brouillon : B. Non');
    assert.equal(at({ state: 'answered', choice: ['A'], other: 'sous condition' }).text, 'Brouillon : A. Oui ; Autre : sous condition');
    assert.equal(at({ state: 'reco' }).text, 'Brouillon : recommandation reprise (A. Oui)');
    assert.equal(at({ state: 'hypothese' }).text, 'Brouillon : l’agent avance avec une hypothèse');
    assert.equal(at({ state: 'answered', text: 'Texte libre' }, free).text, 'Brouillon : Texte libre');
    assert.equal(at({ state: 'answered', choice: ['A'], comment: 'à vérifier' }).comment, 'à vérifier');
    assert.equal(at({ state: 'plus-tard', comment: 'noté' }).comment, 'noté');
  });

  it('une recommandation sans recommandation dans la question vaut pas de réponse', () => {
    assert.equal(at({ state: 'reco' }, q(3)).kind, 'open');
  });
});

describe('décision sur la cible', () => {
  const target = (over: Partial<TargetView> = {}): TargetView => ({
    originRunId: 'orig', rootRunId: ROOT, state: 'to-validate', treated: [], validatable: true, warnings: [], ...over,
  });
  const run = (over: Partial<Pick<RunDetail, 'id' | 'target' | 'marks'>> = {}): Pick<RunDetail, 'id' | 'target' | 'marks'> => ({
    id: ROOT, target: target(), marks: { readAt: null }, ...over,
  });

  it('à prendre par défaut, sans cible aussi', () => {
    assert.deepEqual(targetDecision(run()), { kind: 'todo' });
    assert.deepEqual(targetDecision(run({ target: null })), { kind: 'todo' });
  });

  it('validée : état validé ; la date vient de la marque de la racine, jamais d’une suite', () => {
    const at = '2026-11-25T11:15:00.000Z';
    assert.deepEqual(targetDecision(run({ target: target({ state: 'validated' }), marks: { readAt: null, decision: { outcome: 'accepted', at } } })), { kind: 'accepted', at });
    assert.deepEqual(targetDecision(run({ id: 'suite', target: target({ state: 'validated' }), marks: { readAt: null, decision: { outcome: 'accepted', at } } })), { kind: 'accepted', at: null });
  });

  it('classée : marque refusée, ou refus signalé par le serveur ; une marque illisible ne compte pas', () => {
    const at = '2026-11-25T11:16:00.000Z';
    assert.deepEqual(targetDecision(run({ target: target({ state: 'reopened', validatable: 'already-decided' }), marks: { readAt: null, decision: { outcome: 'refused', at } } })), { kind: 'refused', at });
    assert.deepEqual(targetDecision(run({ target: target({ state: 'reopened', validatable: 'already-decided' }) })), { kind: 'refused', at: null });
    assert.deepEqual(targetDecision(run({ marks: { readAt: null, decision: { outcome: 'accepted', at: 'pas une date' } } })), { kind: 'todo' });
  });

  it('readDecisionMark : forme revalidée', () => {
    assert.equal(readDecisionMark({ readAt: null }), null);
    assert.equal(readDecisionMark({ readAt: null, decision: 'accepted' }), null);
    assert.equal(readDecisionMark({ readAt: null, decision: { outcome: 'authorized', at: '2026-11-25T11:15:00.000Z' } }), null);
    assert.deepEqual(readDecisionMark({ readAt: null, decision: { outcome: 'refused', at: '2026-11-25T11:15:00.000Z' } }), { outcome: 'refused', at: '2026-11-25T11:15:00.000Z' });
  });

  it('boutons : possible, ou raison écrite du refus ; seul « running » grise aussi Classer', () => {
    assert.deepEqual(decisionButtons(target()), { validateReason: null, classifyReason: null });
    const running = decisionButtons(target({ validatable: 'running' }));
    assert.equal(running.validateReason, 'un run de la chaîne tourne encore');
    assert.equal(running.classifyReason, 'un run de la chaîne tourne encore');
    for (const code of ['superseded', 'failed', 'stale'] as const) {
      const out = decisionButtons(target({ validatable: code }));
      assert.equal(out.validateReason, VALIDATION_REASONS[code]);
      assert.equal(out.classifyReason, null);
    }
    assert.equal(decisionButtons(target({ validatable: 'code-inconnu' as 'stale' })).validateReason, 'code-inconnu');
    assert.ok(Object.values(VALIDATION_REASONS).every((text) => !/\.$/.test(text)));
  });
});

describe('paramètre questions résumé dans la fiche', () => {
  const text = 'x'.repeat(5900);
  const meta = {
    action: { params: [{ name: 'ticket', type: 'string' }, { name: 'questions', type: 'questions' }] },
    questionsFrom: { runId: 'orig', fingerprint: 'f'.repeat(64), ids: ['Q-1', 'Q-2', 'Q-4'] },
  };
  const params = [{ name: 'ticket', value: 'IDT-19681' }, { name: 'questions', value: text }];

  it('remplace la valeur par un résumé, jamais le texte entier', () => {
    const out = summarizeQuestionsParam(meta, params);
    assert.deepEqual(out[0], params[0]);
    assert.match(out[1].value, /^3 questions de orig \(5,[78] Ko\)$/);
    assert.ok(!out[1].value.includes('xxxx'));
  });

  it('sans lien lisible : « questions d’un autre run » ; sans paramètre de ce type : inchangé', () => {
    const noLink = summarizeQuestionsParam({ action: meta.action }, params);
    assert.match(noLink[1].value, /^questions d’un autre run \(/);
    const bad = summarizeQuestionsParam({ ...meta, questionsFrom: { runId: 'orig', ids: [1] } }, params);
    assert.match(bad[1].value, /^questions d’un autre run \(/);
    assert.deepEqual(summarizeQuestionsParam({ action: { params: [{ name: 'ticket', type: 'string' }] } }, params), params);
    assert.deepEqual(summarizeQuestionsParam(null, params), params);
  });

  it('sentIdsOf : liste dédoublonnée de chaînes, sinon null', () => {
    assert.deepEqual(sentIdsOf({ questionsFrom: { ids: ['a', 'a', 'b'] } }), ['a', 'b']);
    assert.equal(sentIdsOf({ questionsFrom: { ids: ['a', 2] } }), null);
    assert.equal(sentIdsOf({}), null);
    assert.equal(sentIdsOf(null), null);
  });
});

const err = (status: number, over: Partial<{ code: string; reason: string; runId: string; message: string }> = {}) => ({
  status, message: over.message ?? 'erreur du serveur', code: over.code ?? null, reason: over.reason ?? null, runId: over.runId ?? null,
});

describe('describeSendError : un message français par code', () => {
  it('codes 409 de l’envoi : la raison du serveur, sinon celle du code', () => {
    for (const code of ['locked', 'sent', 'not-final', 'refused', 'already-answered', 'no-question', 'cli-refused']) {
      const withReason = describeSendError(err(409, { code, reason: 'raison du serveur.' }));
      assert.equal(withReason.message, 'Envoi impossible : raison du serveur.');
      const fallback = describeSendError(err(409, { code }));
      assert.match(fallback.message, /^Envoi impossible : [^.]+.$/);
      assert.ok(!fallback.message.includes('erreur du serveur'), code);
      assert.equal(fallback.runId, null);
    }
  });

  it('questions-changed, doublon, 413, 429, 503, code inconnu, autre erreur', () => {
    assert.match(describeSendError(err(409, { code: 'questions-changed' })).message, /ont changé/);
    assert.deepEqual(describeSendError(err(409, { runId: 'r1' })), { message: 'Un envoi identique tourne déjà.', runId: 'r1' });
    assert.equal(describeSendError(err(413, { code: 'prompt-too-long', reason: 'texte de 70 Ko, 64 Ko au plus.' })).message, 'Envoi impossible : texte de 70 Ko, 64 Ko au plus.');
    assert.match(describeSendError(err(413)).message, /trop long/);
    assert.match(describeSendError(err(429, { message: 'trois runs tournent' })).message, /^Trop de runs en cours : trois runs tournent. Réessayer/);
    assert.match(describeSendError(err(503, { message: 'indisponible' })).message, /^Lancement indisponible/);
    assert.equal(describeSendError(err(409, { code: 'inconnu' })).message, 'Envoi impossible : erreur du serveur.');
    assert.equal(describeSendError(err(500, { message: 'panne' })).message, 'panne');
    assert.equal(describeSendError(new Error('réseau')).message, 'réseau');
  });
});

describe('describeDecisionError : validation, classement, annulation', () => {
  it('un code de validation donne sa raison française', () => {
    for (const code of ['not-a-target', 'superseded', 'running', 'failed', 'already-decided', 'stale']) {
      const out = describeDecisionError(err(409, { code }), 'accept');
      assert.equal(out, `Validation impossible : ${VALIDATION_REASONS[code]}.`);
    }
  });

  it('verbe selon le geste ; la raison du serveur prime ; code inconnu : le message', () => {
    assert.equal(describeDecisionError(err(409, { code: 'running', reason: 'ça tourne.' }), 'classify'), 'Classement impossible : ça tourne.');
    assert.equal(describeDecisionError(err(409), 'cancel'), 'Annulation impossible : erreur du serveur.');
    assert.equal(describeDecisionError(new Error('réseau'), 'accept'), 'Validation impossible : réseau.');
  });
});

describe('envoi indisponible et annulation d’une validation dépassée (M4, M8, M9)', () => {
  it('M9 : origine classée ou réponses déjà parties : bouton grisé avec la raison du serveur', () => {
    const out = sendAvailability({
      questions: view(),
      send: { ...SEND, unavailable: { code: 'refused', reason: 'les questions sont classées sans réponse : annuler le classement d’abord' } },
    });
    assert.deepEqual(out, { kind: 'off', reason: 'les questions sont classées sans réponse : annuler le classement d’abord', runId: null });
    const answered = sendAvailability({
      questions: view(), send: { ...SEND, unavailable: { code: 'already-answered', reason: 'ces réponses sont déjà envoyées' } },
    });
    assert.equal(answered.kind, 'off');
    assert.equal(sendAvailability({ questions: view(), send: { ...SEND, unavailable: null } }).kind, 'ready');
  });

  it('M4 : avertissement seulement pour une validation dont un envoi plus récent existe', () => {
    assert.match(cancelAcceptanceWarning({ superseded: true }, { kind: 'accepted', at: null }) ?? '', /ne pourra plus être validée : un envoi plus récent existe/);
    assert.equal(cancelAcceptanceWarning({ superseded: false }, { kind: 'accepted', at: null }), null);
    assert.equal(cancelAcceptanceWarning({}, { kind: 'accepted', at: null }), null);
    assert.equal(cancelAcceptanceWarning({ superseded: true }, { kind: 'refused', at: null }), null, 'annuler un classement ne coûte rien');
  });

  it('M8 : reponses.json illisible et envoi en cours : raisons en français', () => {
    const unreadable = describeSendError({ status: 409, message: 'envoi impossible', code: 'answers-unreadable', reason: null, runId: null });
    assert.match(unreadable.message, /reponses\.json illisible/);
    const busy = describeSendError({ status: 409, message: 'envoi impossible', code: 'busy', reason: null, runId: null });
    assert.match(busy.message, /déjà en cours/);
  });
});
