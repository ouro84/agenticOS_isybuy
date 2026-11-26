/// <reference lib="dom" />
// Modèle de l'écran de réponse aux questions (#29) : état, actions, touches, charge utile validable par le serveur.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Answer, AnswersFile, Question, QuestionsView } from '../web/src/api.ts';
import { validateAnswers } from '../src/runs/answers.ts';
import {
  adoptPanel, EMPTY_PANEL, earlierSends, initialState, keyAction, openCount, reduce, SHOWN_PREVIOUS_SENDS, syncPanel, toDraftPayload, toPayload,
} from '../web/src/questions.ts';
import type { QuestionsState } from '../web/src/questions.ts';

function q(n: number, over: Partial<Question> = {}): Question {
  return {
    n, id: `q${n}`, text: `Question ${n}`, type: 'unique',
    options: [{ id: 'A', label: 'a' }, { id: 'B', label: 'b' }, { id: 'C', label: 'c' }],
    recommended: [], reason: null, missingSource: null, source: null, theme: null, blocking: true, origin: 'block', issue: null,
    ...over,
  };
}

const Q1 = q(1, { recommended: ['A'] });
const Q2 = q(2, { type: 'multiple' });
const Q3 = q(3, { type: 'libre', options: [] });
const Q4 = q(4, { issue: 'options manquantes' });

function view(items: Question[] = [Q1, Q2, Q3, Q4]): QuestionsView {
  return { items, error: null, fingerprint: 'f'.repeat(64), origin: 'meta', answerable: { ok: true }, draft: null, inherited: {} };
}
const VIEW = view();

function draftOf(answers: Record<string, Answer>, note = ''): AnswersFile {
  return { schemaVersion: 1, fingerprint: VIEW.fingerprint, updatedAt: '2026-11-23T10:00:00.000Z', sentAt: null, childRunId: null, note, answers };
}
function pick(e: { state: string; choice?: string[]; touched: boolean }) {
  return { state: e.state, ...(e.choice ? { choice: e.choice } : {}), touched: e.touched };
}
function start(): QuestionsState { return initialState(VIEW, null, {}); }

describe('initialState', () => {
  it('exclut les questions invalides de l’ordre', () => {
    assert.deepEqual(start().order, ['q1', 'q2', 'q3']);
    assert.equal(start().entries.q4, undefined);
  });
  it('affiche la recommandation sans la toucher', () => {
    assert.deepEqual(pick(start().entries.q1), { state: 'answered', choice: ['A'], touched: false });
  });
  it('le brouillon l’emporte sur l’héritage et la recommandation', () => {
    const s = initialState(VIEW, draftOf({ q1: { state: 'answered', choice: ['C'] } }, 'ma note'), {
      q1: { state: 'answered', choice: ['B'], from: 'run-x', at: '2026-11-22T10:00:00.000Z' },
      q2: { state: 'answered', choice: ['B'], from: 'run-x', at: '2026-11-22T10:00:00.000Z' },
    });
    assert.deepEqual(pick(s.entries.q1), { state: 'answered', choice: ['C'], touched: true });
    assert.equal(s.entries.q1.inherited, null);
    assert.deepEqual(pick(s.entries.q2), { state: 'answered', choice: ['B'], touched: true });
    assert.deepEqual(s.entries.q2.inherited, { from: 'run-x', at: '2026-11-22T10:00:00.000Z' });
    assert.equal(s.note, 'ma note');
  });
  it('l’héritage l’emporte sur la recommandation', () => {
    const s = initialState(VIEW, null, { q1: { state: 'hypothese', from: 'r', at: '2026-11-22T10:00:00.000Z' } });
    assert.equal(s.entries.q1.state, 'hypothese');
    assert.equal(s.entries.q1.touched, true);
  });

  const AT = { from: 'run-x', at: '2026-11-22T10:00:00.000Z' };

  it('une réponse héritée « plus tard » repart ouverte : recommandation présélectionnée, comptée, prise par « Tout accepter »', () => {
    const s = initialState(VIEW, null, { q1: { state: 'plus-tard', ...AT }, q3: { state: 'plus-tard', comment: 'à revoir', ...AT } });
    assert.deepEqual(pick(s.entries.q1), { state: 'answered', choice: ['A'], touched: false });
    assert.equal(s.entries.q1.inherited, null);
    assert.equal(s.entries.q3.touched, false);
    assert.equal(s.entries.q3.comment, 'à revoir', 'le commentaire hérité est gardé');
    assert.equal(openCount(s), 3);
    const accepted = reduce(s, { type: 'acceptAll' });
    assert.equal(accepted.entries.q1.state, 'reco');
    assert.equal(accepted.entries.q1.touched, true);
  });

  it('une réponse héritée qui ne colle plus à la question actuelle repart ouverte', () => {
    const at = AT;
    const s = initialState(VIEW, null, {
      q1: { state: 'answered', choice: ['Z'], ...at },            // option disparue
      q2: { state: 'answered', text: 'devenue multiple', ...at },  // type changé (libre → multiple)
      q3: { state: 'answered', choice: ['A'], ...at },            // type changé (unique → libre)
    });
    for (const id of ['q1', 'q2', 'q3']) {
      assert.equal(s.entries[id].touched, false, id);
      assert.equal(s.entries[id].inherited, null, id);
    }
    const noReco = initialState(VIEW, null, { q2: { state: 'reco', comment: 'ok', ...at } });
    assert.equal(noReco.entries.q2.touched, false, 'reco sans recommandation actuelle');
    assert.equal(noReco.entries.q2.comment, 'ok');
    const twoForUnique = initialState(VIEW, null, { q1: { state: 'answered', choice: ['A', 'B'], ...at } });
    assert.equal(twoForUnique.entries.q1.touched, false, 'deux choix pour une question unique');
  });

  it('une réponse héritée qui colle reste reprise', () => {
    const s = initialState(VIEW, null, {
      q1: { state: 'reco', ...AT },
      q2: { state: 'answered', choice: ['B', 'C'], other: 'aussi D', ...AT },
      q3: { state: 'answered', text: 'libre', ...AT },
    });
    for (const id of ['q1', 'q2', 'q3']) {
      assert.equal(s.entries[id].touched, true, id);
      assert.deepEqual(s.entries[id].inherited, AT, id);
    }
  });
});

describe('reduce', () => {
  it('Entrée sur une question non touchée valide la recommandation', () => {
    const s = reduce(start(), { type: 'confirm' });
    assert.deepEqual(pick(s.entries.q1), { state: 'answered', choice: ['A'], touched: true });
    assert.equal(s.current, 1);
  });
  it('confirm sans recommandation laisse la question non touchée et avance', () => {
    const s = reduce({ ...start(), current: 1 }, { type: 'confirm' });
    assert.equal(s.entries.q2.touched, false);
    assert.equal(s.current, 2);
  });
  it('confirm sur la dernière question ouvre le récap', () => {
    const s = reduce({ ...start(), current: 2 }, { type: 'confirm' });
    assert.equal(s.recap, true);
  });
  it('Tout accepter met les non touchées en reco et ouvre le récap', () => {
    let s = reduce(start(), { type: 'choose', id: 'q1', option: 'B' });
    s = reduce(s, { type: 'acceptAll' });
    assert.equal(s.recap, true);
    assert.deepEqual(pick(s.entries.q1), { state: 'answered', choice: ['B'], touched: true });
    assert.equal(s.entries.q2.touched, false);
    const t = reduce(start(), { type: 'acceptAll' });
    assert.equal(t.entries.q1.state, 'reco');
    assert.equal(t.entries.q1.touched, true);
  });
  it('choose remplace sur une question unique', () => {
    let s = reduce(start(), { type: 'choose', id: 'q1', option: 'B' });
    s = reduce(s, { type: 'choose', id: 'q1', option: 'C' });
    assert.deepEqual(pick(s.entries.q1), { state: 'answered', choice: ['C'], touched: true });
  });
  it('choose bascule sur une question multiple', () => {
    let s = reduce(start(), { type: 'choose', id: 'q2', option: 'A' });
    s = reduce(s, { type: 'choose', id: 'q2', option: 'B' });
    assert.deepEqual(s.entries.q2.choice, ['A', 'B']);
    s = reduce(s, { type: 'choose', id: 'q2', option: 'A' });
    assert.deepEqual(s.entries.q2.choice, ['B']);
  });
  it('other sur une unique remplace le choix', () => {
    let s = reduce(start(), { type: 'choose', id: 'q1', option: 'B' });
    s = reduce(s, { type: 'other', id: 'q1', text: 'autre chose' });
    assert.equal(s.entries.q1.other, 'autre chose');
    assert.equal(s.entries.q1.choice, undefined);
    assert.equal(s.entries.q1.state, 'answered');
  });
  it('un « Autre » fait d’espaces ne retire pas le choix coché', () => {
    let s = reduce(start(), { type: 'choose', id: 'q1', option: 'B' });
    s = reduce(s, { type: 'other', id: 'q1', text: '   ' });
    assert.deepEqual(s.entries.q1.choice, ['B']);
    assert.deepEqual(toPayload(s).answers.q1, { state: 'answered', choice: ['B'] });
  });
  it('un commentaire seul ne valide pas la recommandation : plus-tard + commentaire', () => {
    const s = reduce(start(), { type: 'comment', id: 'q1', text: 'vu' });
    assert.deepEqual(pick(s.entries.q1), { state: 'answered', choice: ['A'], touched: false });
    assert.equal(openCount(s), 3);
    assert.deepEqual(toPayload(s).answers.q1, { state: 'plus-tard', comment: 'vu' });
  });
  it('commentaire seul : gardé par le brouillon, relu non touché, recommandation présélectionnée', () => {
    const s = reduce(start(), { type: 'comment', id: 'q1', text: 'vu' });
    const draft = toDraftPayload(s);
    assert.deepEqual(draft.answers, { q1: { state: 'plus-tard', comment: 'vu' } });
    const reloaded = initialState(VIEW, draftOf(draft.answers), {});
    assert.deepEqual(pick(reloaded.entries.q1), { state: 'answered', choice: ['A'], touched: false });
    assert.equal(reloaded.entries.q1.comment, 'vu');
    assert.equal(openCount(reloaded), 3);
    assert.deepEqual(toPayload(reloaded).answers.q1, { state: 'plus-tard', comment: 'vu' });
  });
  it('un commentaire fait d’espaces n’entre pas dans le brouillon', () => {
    const s = reduce(start(), { type: 'comment', id: 'q1', text: '   ' });
    assert.deepEqual(toDraftPayload(s).answers, {});
  });
  it('touchée puis commentée : le brouillon la rend touchée, avec son commentaire', () => {
    let s = reduce(start(), { type: 'choose', id: 'q1', option: 'B' });
    s = reduce(s, { type: 'comment', id: 'q1', text: 'vu' });
    const reloaded = initialState(VIEW, draftOf(toDraftPayload(s).answers), {});
    assert.deepEqual(pick(reloaded.entries.q1), { state: 'answered', choice: ['B'], touched: true });
    assert.equal(reloaded.entries.q1.comment, 'vu');
  });
  it('text et comment s’enregistrent', () => {
    let s = reduce(start(), { type: 'text', id: 'q3', text: 'libre' });
    s = reduce(s, { type: 'comment', id: 'q3', text: 'précision' });
    assert.equal(s.entries.q3.text, 'libre');
    assert.equal(s.entries.q3.comment, 'précision');
    assert.equal(s.entries.q3.touched, true);
  });
  it('state plus-tard marque touché et avance', () => {
    const s = reduce(start(), { type: 'state', id: 'q1', state: 'plus-tard' });
    assert.deepEqual(pick(s.entries.q1), { state: 'plus-tard', choice: ['A'], touched: true });
    assert.equal(s.current, 1);
  });
  it('state reco sans recommandation est ignoré', () => {
    const s = start();
    assert.equal(reduce(s, { type: 'state', id: 'q2', state: 'reco' }), s);
  });
  it('state reco avec recommandation avance', () => {
    const s = reduce(start(), { type: 'state', id: 'q1', state: 'reco' });
    assert.equal(s.entries.q1.state, 'reco');
    assert.equal(s.current, 1);
  });
  it('navigation : next, prev, go, récap', () => {
    let s = start();
    s = reduce(s, { type: 'next' });
    assert.equal(s.current, 1);
    s = reduce(s, { type: 'prev' });
    s = reduce(s, { type: 'prev' });
    assert.equal(s.current, 0);
    assert.equal(reduce(s, { type: 'go', index: 9 }), s);
    assert.equal(reduce(s, { type: 'go', index: -1 }), s);
    s = reduce(s, { type: 'go', index: 2 });
    assert.equal(s.current, 2);
    s = reduce(s, { type: 'next' });
    assert.equal(s.recap, true);
    s = reduce(s, { type: 'prev' });
    assert.equal(s.recap, false);
    assert.equal(s.current, 2);
    // Seul le premier `next` a validé quelque chose : la recommandation de q1 ; q2 et q3 n'ont pas de recommandation.
    assert.deepEqual(pick(s.entries.q1), { state: 'answered', choice: ['A'], touched: true });
    assert.equal(s.entries.q2.touched, false);
    assert.equal(s.entries.q3.touched, false);
  });
  it('next sur une question non touchée valide sa recommandation, comme Entrée', () => {
    const s = reduce(start(), { type: 'next' });
    assert.deepEqual(pick(s.entries.q1), { state: 'answered', choice: ['A'], touched: true });
    assert.equal(s.current, 1);
    assert.deepEqual(toPayload(s).answers.q1, { state: 'answered', choice: ['A'] });
  });
  it('next sur la dernière question valide sa recommandation et ouvre le récap', () => {
    const last = view([q(1), q(2, { recommended: ['B'] })]);
    const s = reduce({ ...initialState(last, null, {}), current: 1 }, { type: 'next' });
    assert.equal(s.recap, true);
    assert.deepEqual(pick(s.entries.q2), { state: 'answered', choice: ['B'], touched: true });
  });
  it('next garde le choix déjà fait et ne touche pas une question sans recommandation', () => {
    let s = reduce(start(), { type: 'choose', id: 'q1', option: 'C' });
    s = reduce(s, { type: 'next' });
    assert.deepEqual(pick(s.entries.q1), { state: 'answered', choice: ['C'], touched: true });
    s = reduce(s, { type: 'next' });
    assert.equal(s.entries.q2.touched, false);
  });
  it('prev, go et recap ne valident aucune recommandation', () => {
    const base = { ...start(), current: 0 };
    assert.equal(reduce(base, { type: 'prev' }).entries.q1.touched, false);
    assert.equal(reduce(base, { type: 'go', index: 1 }).entries.q1.touched, false);
    const recap = reduce(base, { type: 'recap' });
    assert.equal(recap.recap, true);
    assert.equal(recap.entries.q1.touched, false);
  });
  it('note', () => {
    assert.equal(reduce(start(), { type: 'note', text: 'x' }).note, 'x');
  });
  it('ne modifie jamais l’état d’entrée', () => {
    const s = start();
    const copy = structuredClone(s);
    reduce(s, { type: 'choose', id: 'q2', option: 'A' });
    reduce(s, { type: 'confirm' });
    reduce(s, { type: 'next' });
    reduce(s, { type: 'acceptAll' });
    assert.deepEqual(s, copy);
  });
});

describe('keyAction', () => {
  it('la touche 2 choisit la deuxième option', () => {
    assert.deepEqual(keyAction('2', start(), VIEW), { type: 'choose', id: 'q1', option: 'B' });
  });
  it('ignore un rang au-delà des options et les libres', () => {
    assert.equal(keyAction('4', start(), VIEW), null);
    assert.equal(keyAction('1', { ...start(), current: 2 }, VIEW), null);
    assert.equal(keyAction('0', start(), VIEW), null);
  });
  it('Entrée et flèches', () => {
    assert.deepEqual(keyAction('Enter', start(), VIEW), { type: 'confirm' });
    assert.deepEqual(keyAction('ArrowLeft', start(), VIEW), { type: 'prev' });
    assert.deepEqual(keyAction('ArrowRight', start(), VIEW), { type: 'next' });
    assert.equal(keyAction('a', start(), VIEW), null);
  });
  it('rien dans le récap', () => {
    const s = { ...start(), recap: true };
    for (const key of ['1', 'Enter', 'ArrowLeft', 'ArrowRight']) assert.equal(keyAction(key, s, VIEW), null);
  });
});

describe('toPayload et openCount', () => {
  it('une non touchée part en plus-tard', () => {
    assert.deepEqual(toPayload(start()).answers.q1, { state: 'plus-tard' });
  });
  it('openCount compte les non touchées de l’ordre', () => {
    assert.equal(openCount(start()), 3);
    assert.equal(openCount(reduce(start(), { type: 'confirm' })), 2);
  });
  it('n’inclut jamais une question invalide', () => {
    assert.equal(Object.keys(toPayload(start()).answers).includes('q4'), false);
  });
  it('une réponse invalide part en plus-tard', () => {
    let s = reduce(start(), { type: 'text', id: 'q3', text: '   ' });
    assert.deepEqual(toPayload(s).answers.q3, { state: 'plus-tard' });
    s = reduce(start(), { type: 'other', id: 'q1', text: '' });
    s = reduce(s, { type: 'choose', id: 'q2', option: 'A' });
    s = reduce(s, { type: 'choose', id: 'q2', option: 'A' });
    assert.deepEqual(toPayload(s).answers.q2, { state: 'plus-tard' });
  });
  it('reco, commentaire et note passent', () => {
    let s = reduce(start(), { type: 'state', id: 'q1', state: 'reco' });
    s = reduce(s, { type: 'comment', id: 'q1', text: 'ok' });
    s = reduce(s, { type: 'note', text: 'bonne suite' });
    assert.deepEqual(toPayload(s), {
      answers: { q1: { state: 'reco', comment: 'ok' }, q2: { state: 'plus-tard' }, q3: { state: 'plus-tard' } },
      note: 'bonne suite',
    });
  });
  it('toDraftPayload : seules les questions touchées, mises en forme comme toPayload', () => {
    assert.deepEqual(toDraftPayload(start()), { answers: {}, note: '' });
    let s = reduce(start(), { type: 'choose', id: 'q2', option: 'B' });
    s = reduce(s, { type: 'note', text: 'n' });
    const draft = toDraftPayload(s);
    assert.deepEqual(draft, { answers: { q2: { state: 'answered', choice: ['B'] } }, note: 'n' });
    assert.equal(Object.hasOwn(draft.answers, 'q1'), false);
    assert.equal(Object.hasOwn(draft.answers, 'q3'), false);
    assert.equal(validateAnswers(VIEW.items as never, draft.answers).ok, true);
  });
  it('brouillon relu : les questions absentes restent non touchées, recommandation affichée', () => {
    const s = reduce(start(), { type: 'choose', id: 'q2', option: 'B' });
    const reloaded = initialState(VIEW, draftOf(toDraftPayload(s).answers), {});
    assert.deepEqual(pick(reloaded.entries.q1), { state: 'answered', choice: ['A'], touched: false });
    assert.deepEqual(pick(reloaded.entries.q2), { state: 'answered', choice: ['B'], touched: true });
    assert.equal(reloaded.entries.q3.touched, false);
    assert.equal(openCount(reloaded), openCount(s));
  });
  it('le serveur accepte toute charge utile produite', () => {
    let s = reduce(start(), { type: 'choose', id: 'q1', option: 'C' });
    s = reduce(s, { type: 'choose', id: 'q2', option: 'A' });
    s = reduce(s, { type: 'other', id: 'q2', text: 'et aussi' });
    s = reduce(s, { type: 'text', id: 'q3', text: 'libre' });
    for (const state of [start(), s, reduce(start(), { type: 'acceptAll' })]) {
      const result = validateAnswers(VIEW.items as never, toPayload(state).answers);
      assert.equal(result.ok, true, JSON.stringify(result));
    }
    const answers = toPayload(s).answers;
    assert.deepEqual(answers.q2, { state: 'answered', choice: ['A'], other: 'et aussi' });
    assert.deepEqual(answers.q3, { state: 'answered', text: 'libre' });
  });
});

describe('earlierSends', () => {
  const at = (h: number) => new Date(Date.UTC(2026, 10, 23, h)).toISOString();
  it('sans fichier ni liste : rien', () => {
    assert.deepEqual(earlierSends(null, true), []);
    assert.deepEqual(earlierSends(draftOf({}), true), []);
  });
  it('liste du fichier, la plus récente d’abord, 3 au plus', () => {
    const sends = [1, 2, 3, 4].map((h) => ({ sentAt: at(h), childRunId: `c${h}` }));
    const shown = earlierSends({ ...draftOf({}), previousSends: sends }, false);
    assert.deepEqual(shown.map((send) => send.childRunId), ['c4', 'c3', 'c2']);
    assert.equal(shown.length, SHOWN_PREVIOUS_SENDS);
  });
  it('envoi courant compté seulement quand la saisie est rouverte', () => {
    const file = { ...draftOf({}), sentAt: at(5), childRunId: 'c5', previousSends: [{ sentAt: at(1), childRunId: null }] };
    assert.deepEqual(earlierSends(file, true), [{ sentAt: at(5), childRunId: 'c5' }, { sentAt: at(1), childRunId: null }]);
    assert.deepEqual(earlierSends(file, false), [{ sentAt: at(1), childRunId: null }]);
  });
});

describe('syncPanel', () => {
  const closed = (v: QuestionsView): QuestionsView => ({ ...v, answerable: { ok: false, code: 'refused', reason: 'classé' } });
  it('première vue figée, saisie ouverte si l’envoi est possible ; même objet rendu sans changement', () => {
    const first = syncPanel(EMPTY_PANEL, VIEW);
    assert.equal(first.shown, VIEW);
    assert.equal(first.formOpen, true);
    assert.equal(first.generation, 0);
    assert.equal(syncPanel(first, VIEW), first);
    assert.equal(syncPanel(first, null), first);
  });
  it('nouvelle vue sans changement de décision : la vue figée reste (pas de saut d’écran)', () => {
    const first = syncPanel(EMPTY_PANEL, VIEW);
    const fresher = { ...VIEW, draft: draftOf({ q1: { state: 'reco' } }) };
    assert.equal(syncPanel(first, fresher), first);
  });
  it('classer puis annuler : la saisie rouverte repart de la vue fraîche et de son brouillon, nouvelle génération', () => {
    const first = syncPanel(EMPTY_PANEL, VIEW);
    const classed = syncPanel(first, closed(VIEW));
    assert.equal(classed.formOpen, false);
    assert.equal(classed.shown, VIEW);
    assert.equal(classed.generation, first.generation);
    // Le démontage a enregistré la saisie : la vue rechargée après « Annuler » porte ce brouillon.
    const saved = { ...VIEW, draft: draftOf({ q1: { state: 'hypothese' } }) };
    const reopened = syncPanel(classed, saved);
    assert.equal(reopened.formOpen, true);
    assert.equal(reopened.shown, saved);
    assert.equal(reopened.generation, first.generation + 1);
    assert.equal(initialState(reopened.shown!, reopened.shown!.draft, {}).entries.q1.state, 'hypothese');
    assert.equal(syncPanel(reopened, saved), reopened);
  });
  it('vue figée sans question exploitable : la saisie reste fermée', () => {
    const none = view([Q4]);
    const first = syncPanel(EMPTY_PANEL, none);
    assert.equal(first.formOpen, false);
    assert.equal(syncPanel(first, none), first);
  });
  it('adoptPanel (« Recharger ») : la vue fraîche devient figée, nouvelle génération', () => {
    const first = syncPanel(EMPTY_PANEL, VIEW);
    const changed = { ...VIEW, fingerprint: 'e'.repeat(64) };
    const adopted = adoptPanel(first, changed);
    assert.equal(adopted.shown, changed);
    assert.equal(adopted.generation, 1);
    assert.equal(syncPanel(adopted, changed), adopted);
  });
});
