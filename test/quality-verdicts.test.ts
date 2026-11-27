// Marque de qualité et verdicts des gestes (issue #42, ADR-0039) : fonctions pures.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MAX_QUALITY_TEXT, parseQualityMark } from '../src/quality/mark.ts';
import type { QualityMark } from '../src/quality/mark.ts';
import { acceptMark, answersMark, authorizeMark, clearsOnUndo, recetteMark, refusalMark } from '../src/quality/verdicts.ts';
import type { Answer } from '../src/runs/answers.ts';

const AT = '2026-11-27T10:00:00.000Z';
const NOW = Date.parse(AT);
const q = (id: string, recommended: string[] = ['A'], issue: unknown = null) => ({ id, issue, recommended, type: 'unique' });

describe('authorizeMark', () => {
  it('autoriser tout sans précision : tel-quel', () => {
    const m = authorizeMark({ allow: [0, 1], grantable: [0, 1], note: '' }, AT);
    assert.deepEqual(m, { verdict: 'tel-quel', geste: 'autoriser', at: AT });
  });
  it('une proposition non cochée : retouche', () => {
    const m = authorizeMark({ allow: [0], grantable: [0, 1], note: '' }, AT);
    assert.equal(m.verdict, 'retouche');
    assert.equal(m.texte, undefined);
  });
  it('précision « x » : retouche, texte x', () => {
    const m = authorizeMark({ allow: [0], grantable: [0], note: '  x ' }, AT);
    assert.equal(m.verdict, 'retouche');
    assert.equal(m.texte, 'x');
  });
  it('précision de 3 000 caractères : texte coupé à 2 000 + …', () => {
    const m = authorizeMark({ allow: [0], grantable: [0], note: 'a'.repeat(3000) }, AT);
    assert.equal(m.texte, 'a'.repeat(MAX_QUALITY_TEXT) + '…');
  });
});

describe('answersMark', () => {
  const reco: Answer = { state: 'reco' };
  it('réponses toutes reco : tel-quel', () => {
    const m = answersMark({ questions: [q('q1'), q('q2')], answers: { q1: reco, q2: reco }, note: '' }, AT);
    assert.deepEqual(m, { verdict: 'tel-quel', geste: 'repondre', at: AT });
  });
  it('answered sur les options recommandées : tel-quel', () => {
    const m = answersMark({ questions: [q('q1', ['A', 'B'])], answers: { q1: { state: 'answered', choice: ['B', 'A'] } }, note: '' }, AT);
    assert.equal(m?.verdict, 'tel-quel');
  });
  it('answered avec Autre : retouche', () => {
    const m = answersMark({ questions: [q('q1')], answers: { q1: { state: 'answered', choice: ['A'], other: 'autre' } }, note: '' }, AT);
    assert.equal(m?.verdict, 'retouche');
  });
  it('answered sur un autre choix : retouche', () => {
    const m = answersMark({ questions: [q('q1')], answers: { q1: { state: 'answered', choice: ['B'] } }, note: '' }, AT);
    assert.equal(m?.verdict, 'retouche');
  });
  it('hypothese sur une question recommandée : retouche', () => {
    const m = answersMark({ questions: [q('q1')], answers: { q1: { state: 'hypothese' } }, note: '' }, AT);
    assert.equal(m?.verdict, 'retouche');
  });
  it('commentaire non vide : retouche', () => {
    const m = answersMark({ questions: [q('q1')], answers: { q1: { state: 'reco', comment: 'mais' } }, note: '' }, AT);
    assert.equal(m?.verdict, 'retouche');
  });
  it('note non vide : retouche, texte = note', () => {
    const m = answersMark({ questions: [q('q1')], answers: { q1: reco }, note: ' bonjour ' }, AT);
    assert.equal(m?.verdict, 'retouche');
    assert.equal(m?.texte, 'bonjour');
  });
  it('aucune question recommandée : null', () => {
    assert.equal(answersMark({ questions: [q('q1', [])], answers: {}, note: '' }, AT), null);
    assert.equal(answersMark({ questions: [q('q1', ['A'], { n: 3 })], answers: { q1: reco }, note: '' }, AT), null);
    assert.equal(answersMark({ questions: [], answers: {}, note: '' }, AT), null);
  });
  it('question libre sans recommandation ignorée, les autres reco : tel-quel', () => {
    const m = answersMark({ questions: [q('q1'), q('q2', [])], answers: { q1: reco, q2: { state: 'answered', text: 'libre' } }, note: '' }, AT);
    assert.equal(m?.verdict, 'tel-quel');
  });
});

describe('refusalMark', () => {
  it('classer un A_REPONDRE : null', () => {
    assert.equal(refusalMark({ status: 'A_REPONDRE', targetRoot: false }, AT), null);
  });
  it('refuser un A_VALIDER avec motif deja-fait et texte : rejete', () => {
    const m = refusalMark({ status: 'A_VALIDER', targetRoot: false, motif: 'deja-fait', texte: 'vu' }, AT);
    assert.deepEqual(m, { verdict: 'rejete', geste: 'refuser', motif: 'deja-fait', texte: 'vu', at: AT });
  });
  it('classer une racine de révision A_REPONDRE : rejete', () => {
    const m = refusalMark({ status: 'A_REPONDRE', targetRoot: true }, AT);
    assert.equal(m?.verdict, 'rejete');
  });
});

describe('accept et recette', () => {
  it('valider-revision : tel-quel', () => {
    assert.deepEqual(acceptMark(AT), { verdict: 'tel-quel', geste: 'valider-revision', at: AT });
  });
  it('recette : tel-quel', () => {
    assert.deepEqual(recetteMark(AT), { verdict: 'tel-quel', geste: 'recette', at: AT });
  });
});

describe('parseQualityMark', () => {
  const good: QualityMark = { verdict: 'rejete', geste: 'refuser', motif: 'inexact', texte: 'x', at: AT };
  it('accepte une marque valide, copiée', () => {
    assert.deepEqual(parseQualityMark(good, NOW), good);
    assert.deepEqual(parseQualityMark({ ...good, extra: 1 }, NOW), good);
  });
  it('rejette les cas forgés', () => {
    const bad: unknown[] = [
      null, 'x', 3, [], undefined,
      { ...good, verdict: 'autre' }, { ...good, verdict: undefined },
      { ...good, geste: 'classer' }, { ...good, geste: 1 },
      { ...good, at: 'hier' }, { ...good, at: 12 }, { ...good, at: '2026-13-45T10:00:00Z' }, { ...good, at: undefined },
      { ...good, at: new Date(NOW + 6 * 60_000).toISOString() },
      { ...good, motif: 'nimporte' }, { ...good, motif: 3 },
      { ...good, texte: 3 }, { ...good, texte: 'a'.repeat(MAX_QUALITY_TEXT + 2) },
      { ...good, texte: '😀'.repeat(MAX_QUALITY_TEXT + 2) },
      { ...good, verdict: '__proto__' }, { ...good, geste: 'constructor' },
    ];
    for (const raw of bad) assert.equal(parseQualityMark(raw, NOW), null, JSON.stringify(raw));
  });
  it('tolère 5 min de futur et un texte de 2 001 points de code', () => {
    assert.notEqual(parseQualityMark({ ...good, at: new Date(NOW + 4 * 60_000).toISOString() }, NOW), null);
    assert.notEqual(parseQualityMark({ ...good, texte: '😀'.repeat(MAX_QUALITY_TEXT + 1) }, NOW), null);
  });
  it('motif et texte facultatifs', () => {
    assert.deepEqual(parseQualityMark({ verdict: 'tel-quel', geste: 'autoriser', at: AT }, NOW), { verdict: 'tel-quel', geste: 'autoriser', at: AT });
  });
});

describe('clearsOnUndo', () => {
  const refuser: QualityMark = { verdict: 'rejete', geste: 'refuser', at: AT };
  it('vrai pour refuser sous [refuser, valider-revision]', () => {
    assert.equal(clearsOnUndo(refuser, ['refuser', 'valider-revision']), true);
  });
  it('faux pour autoriser', () => {
    assert.equal(clearsOnUndo({ verdict: 'tel-quel', geste: 'autoriser', at: AT }, ['refuser', 'valider-revision']), false);
  });
  it('faux pour null', () => {
    assert.equal(clearsOnUndo(null, ['refuser']), false);
  });
});

describe('correction 1 : bornes et cohérence', () => {
  it('refusalMark coupe le texte et écarte un motif hors liste', () => {
    const m = refusalMark({ status: 'A_VALIDER', targetRoot: false, motif: 'bidon' as never, texte: 'a'.repeat(3000) }, AT);
    assert.equal(m?.motif, undefined);
    assert.equal(m?.texte, 'a'.repeat(MAX_QUALITY_TEXT) + '…');
    assert.notEqual(parseQualityMark(m, NOW), null);
  });
  it('refusalMark : texte vide absent', () => {
    assert.equal(refusalMark({ status: 'A_VALIDER', targetRoot: false, texte: '  ' }, AT)?.texte, undefined);
  });
  it('parse rejette geste et verdict incohérents, motif hors rejete', () => {
    const bad: unknown[] = [
      { verdict: 'tel-quel', geste: 'refuser', at: AT },
      { verdict: 'retouche', geste: 'refuser', at: AT },
      { verdict: 'rejete', geste: 'autoriser', at: AT },
      { verdict: 'rejete', geste: 'recette', at: AT },
      { verdict: 'retouche', geste: 'valider-revision', at: AT },
      { verdict: 'retouche', geste: 'recette', at: AT },
      { verdict: 'tel-quel', geste: 'autoriser', motif: 'inexact', at: AT },
    ];
    for (const raw of bad) assert.equal(parseQualityMark(raw, NOW), null, JSON.stringify(raw));
    assert.notEqual(parseQualityMark({ verdict: 'retouche', geste: 'repondre', at: AT }, NOW), null);
  });
  it('parse court-circuite un texte énorme, nettoie contrôles et bords, texte vide absent', () => {
    const base = { verdict: 'retouche', geste: 'autoriser', at: AT };
    assert.equal(parseQualityMark({ ...base, texte: 'a'.repeat(5000) }, NOW), null);
    assert.equal(parseQualityMark({ ...base, texte: ' \u0007a\nb\u0000 ' }, NOW)?.texte, 'a\nb');
    assert.equal(parseQualityMark({ ...base, texte: ' \u0001 ' }, NOW)?.texte, undefined);
  });
  it('clipText retire les contrôles', () => {
    assert.equal(authorizeMark({ allow: [], grantable: [0], note: 'x\u0000y' }, AT).texte, 'xy');
  });
  it('commentaire sur une question non jugée : retouche dès qu une question est recommandée', () => {
    const m = answersMark({ questions: [q('q1'), q('q2', [])], answers: { q1: { state: 'reco' }, q2: { state: 'answered', text: 't', comment: 'hm' } }, note: '' }, AT);
    assert.equal(m?.verdict, 'retouche');
    const n = answersMark({ questions: [q('q1', ['A'], { n: 1 })], answers: { q1: { state: 'reco', comment: 'hm' } }, note: '' }, AT);
    assert.equal(n, null);
  });
});
