// Logique pure des puces de motif de refus (#42, lot 5) et alignement avec le serveur.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MAX_QUALITY_TEXT, MOTIF_LABELS as SERVER_LABELS, REFUSAL_MOTIFS as SERVER_MOTIFS } from '../src/quality/mark.ts';
import { MAX_REFUSAL_TEXT, MOTIF_LABELS, REFUSAL_MOTIFS, buildRefusal, cleanRefusalText, clickMotif, motifLabel, typeRefusal, counterLive } from '../web/src/refusalModel.ts';

describe('alignement front et serveur', () => {
  it('mêmes motifs, même ordre, mêmes libellés, même limite', () => {
    assert.deepEqual([...REFUSAL_MOTIFS], [...SERVER_MOTIFS]);
    assert.deepEqual(MOTIF_LABELS, SERVER_LABELS);
    assert.equal(MAX_REFUSAL_TEXT, MAX_QUALITY_TEXT);
  });
});

describe('cleanRefusalText', () => {
  it('retire NUL et contrôles, garde saut de ligne et tabulation', () => {
    assert.equal(cleanRefusalText('a\u0000b\u0007c\u007fd\u0085e\nf\tg'), 'abcde\nf\tg');
  });
  it('borne à 2 000 points de code sans couper une paire de substitution', () => {
    const out = cleanRefusalText('😀'.repeat(2100));
    assert.equal(Array.from(out).length, 2000);
    assert.ok(!/[\ud800-\udbff]$/.test(out));
    assert.equal(cleanRefusalText('x'.repeat(2000)).length, 2000);
  });
});

describe('buildRefusal et clickMotif', () => {
  it('refus sans motif ni texte : objet vide', () => {
    assert.deepEqual(buildRefusal(null, ''), {});
    assert.deepEqual(buildRefusal(null, '   '), {});
  });
  it('motif et texte rendus ensemble', () => {
    assert.deepEqual(buildRefusal('inexact', 'faux'), { motif: 'inexact', texte: 'faux' });
  });
  it('un clic choisit, un autre remplace, le même retire ; le texte reste', () => {
    let d = clickMotif({ texte: 'note' }, 'inexact');
    assert.deepEqual(d, { motif: 'inexact', texte: 'note' });
    d = clickMotif(d, 'deja-fait');
    assert.deepEqual(d, { motif: 'deja-fait', texte: 'note' });
    d = clickMotif(d, 'deja-fait');
    assert.deepEqual(d, { texte: 'note' });
  });
  it('saisie : le texte brut reste dans le brouillon, nettoyé seulement à l’envoi (décisionBody)', () => {
    assert.deepEqual(typeRefusal('inexact', ' '), { motif: 'inexact', texte: ' ' });
    assert.deepEqual(typeRefusal(null, 'a\u0007b '), { texte: 'a\u0007b ' });
    assert.deepEqual(typeRefusal(null, ''), {});
    assert.deepEqual(clickMotif({ texte: '  ' }, 'inexact'), { motif: 'inexact', texte: '  ' });
  });
  it('compteur annoncé seulement à l’approche de la limite (1 800)', () => {
    assert.equal(counterLive(1799), false);
    assert.equal(counterLive(1800), true);
    assert.equal(counterLive(2000), true);
  });
  it('libellés', () => {
    assert.equal(motifLabel('sans-motif'), 'Sans motif');
    assert.equal(motifLabel('pas-maintenant'), 'Pas maintenant');
  });
});
