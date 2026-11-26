// Modèle de la ligne de fichier produit (#98, D164 à D166) : accès déduit de l'état revalidé par le serveur, libellés
// de type et de motif. Pur, sans DOM.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { OutputState } from '../web/src/api.ts';
import { accessOfState, DOCUMENT_REFUSALS, fileKindText, HTML_NO_OPEN_NOTE, isMissingReason, refusalExplanation, refusalText } from '../web/src/documentModel.ts';

const REFUSED: readonly OutputState[] = ['absent', 'outside', 'extension', 'action-absente', 'unknown'];

describe('accessOfState', () => {
  it('ok + .md : aperçu, ouverture, explorateur', () => {
    assert.deepEqual(accessOfState('ok', '.md'), { preview: true, open: true, reveal: true, reason: null });
    assert.equal(accessOfState('ok', '.txt').preview, true);
    assert.equal(accessOfState('ok', '.json').preview, true);
  });

  it('ok + .html : pas d\'ouverture, explorateur gardé, aucun motif', () => {
    assert.deepEqual(accessOfState('ok', '.html'), { preview: false, open: false, reveal: true, reason: null });
  });

  it('ok + .pdf : ouverture sans aperçu', () => {
    assert.deepEqual(accessOfState('ok', '.pdf'), { preview: false, open: true, reveal: true, reason: null });
  });

  it('extension en majuscules traitée comme en minuscules', () => {
    assert.equal(accessOfState('ok', '.MD').preview, true);
    assert.equal(accessOfState('ok', '.HTML').open, false);
  });

  it('état absent ou hors liste (ancien serveur, D128) : traité comme unknown', () => {
    const unknown = { preview: false, open: false, reveal: false, reason: 'unknown' };
    assert.deepEqual(accessOfState(undefined as unknown as OutputState, '.md'), unknown);
    assert.deepEqual(accessOfState('inconnu-du-front' as unknown as OutputState, '.md'), unknown);
    assert.deepEqual(accessOfState(null as unknown as OutputState, '.md'), unknown);
  });

  for (const state of REFUSED) {
    it(`état ${state} : tout faux, motif égal à l'état`, () => {
      assert.deepEqual(accessOfState(state, '.md'), { preview: false, open: false, reveal: false, reason: state });
    });
  }
});

describe('libellés', () => {
  it('chaque motif a un libellé court et une phrase non vides, sans chemin', () => {
    for (const reason of DOCUMENT_REFUSALS) {
      assert.ok(refusalText(reason).length > 0);
      const phrase = refusalExplanation(reason);
      assert.ok(phrase.length > 0, reason);
      assert.ok(!/[\/]/.test(phrase), `aucun chemin dans ${reason}`);
    }
  });

  it('absent et action retirée sont « manquants » (barrés), les autres refus non', () => {
    assert.equal(isMissingReason('absent'), true);
    assert.equal(isMissingReason('action-absente'), true);
    assert.equal(isMissingReason('unknown'), true);
    assert.equal(isMissingReason('outside'), false);
    assert.equal(isMissingReason('extension'), false);
    assert.equal(isMissingReason(null), false);
  });

  it('type du fichier en mots', () => {
    assert.equal(fileKindText('.md'), 'Markdown');
    assert.equal(fileKindText('.xlsx'), 'Classeur Excel');
    assert.equal(fileKindText('.HTML'), 'Page HTML');
    assert.equal(fileKindText('.pdf'), 'PDF');
    assert.equal(fileKindText('.zzz'), 'Fichier .zzz');
    assert.equal(fileKindText(''), 'Fichier');
  });

  it('mention du .html', () => {
    assert.match(HTML_NO_OPEN_NOTE, /pas d’ouverture depuis iZy OS/);
  });
});
