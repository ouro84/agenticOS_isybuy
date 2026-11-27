/// <reference lib="dom" />
// Diff d'un aperçu de proposition par lecture du texte (#41, ADR-0038) : une lecture, jamais une déduction.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parsePreview } from '../web/src/proposalDiff.ts';

describe('parsePreview', () => {
  it('champ : avant → après, et la variante ->', () => {
    const r = parsePreview('Statut : À faire → En cours\nPriorité : Haute -> Basse');
    assert.deepEqual(r.lines, [
      { kind: 'change', field: 'Statut', before: 'À faire', after: 'En cours' },
      { kind: 'change', field: 'Priorité', before: 'Haute', after: 'Basse' },
    ]);
    assert.equal(r.recognized, 2);
  });
  it('« + x » et « ajouter x » sont des ajouts', () => {
    const r = parsePreview('+ une ligne\najouter une autre\nAjouter : encore');
    assert.deepEqual(r.lines, [
      { kind: 'add', text: 'une ligne' }, { kind: 'add', text: 'une autre' }, { kind: 'add', text: 'encore' },
    ]);
  });
  it('« - x », « − x » et « retirer x » sont des retraits', () => {
    const r = parsePreview('- vieux\n− plus vieux\nretirer très vieux');
    assert.deepEqual(r.lines, [
      { kind: 'remove', text: 'vieux' }, { kind: 'remove', text: 'plus vieux' }, { kind: 'remove', text: 'très vieux' },
    ]);
    assert.equal(r.recognized, 3);
  });
  it('un → dans la valeur : la première flèche sépare, le reste est l\'après', () => {
    const r = parsePreview('Titre : a → b → c');
    assert.deepEqual(r.lines, [{ kind: 'change', field: 'Titre', before: 'a', after: 'b → c' }]);
  });
  it('un deux-points dans l\'avant ne déplace pas le champ', () => {
    const r = parsePreview('Lien : http://x.fr/a -> http://x.fr/b');
    assert.deepEqual(r.lines, [{ kind: 'change', field: 'Lien', before: 'http://x.fr/a', after: 'http://x.fr/b' }]);
  });
  it('une flèche avant le deux-points n\'est pas un changement', () => {
    const r = parsePreview('a → b : c');
    assert.deepEqual(r.lines, [{ kind: 'raw', text: 'a → b : c' }]);
    assert.equal(r.recognized, 0);
  });
  it('un champ vide n\'est pas un changement', () => {
    assert.equal(parsePreview(' : a → b').recognized, 0);
  });
  it('lignes vides ignorées, texte mêlé : le reste est brut tel quel', () => {
    const r = parsePreview('Intro libre\n\n   \nStatut : a → b\r\n  texte indenté');
    assert.deepEqual(r.lines, [
      { kind: 'raw', text: 'Intro libre' },
      { kind: 'change', field: 'Statut', before: 'a', after: 'b' },
      { kind: 'raw', text: '  texte indenté' },
    ]);
    assert.equal(r.recognized, 1);
  });
  it('texte sans aucune forme : tout brut, recognized 0', () => {
    const r = parsePreview('Créer la page\nPuis la relire');
    assert.deepEqual(r.lines, [{ kind: 'raw', text: 'Créer la page' }, { kind: 'raw', text: 'Puis la relire' }]);
    assert.equal(r.recognized, 0);
  });
  it('texte vide : aucune ligne', () => {
    assert.deepEqual(parsePreview(''), { lines: [], recognized: 0, hidden: 0 });
  });
  it('« + » ou « ajouter » sans contenu, « +33 » : bruts', () => {
    const r = parsePreview('+\najouter\n+33 1 23\n-5 degrés');
    assert.equal(r.recognized, 0);
    assert.equal(r.lines.length, 4);
  });
  it('les caractères de contrôle restent du texte, rien n\'est interprété', () => {
    const r = parsePreview('<b>x\u0007 : a\u001b[31m → \u0000b');
    assert.deepEqual(r.lines, [{ kind: 'change', field: '<b>x\u0007', before: 'a\u001b[31m', after: '\u0000b' }]);
    const raw = parsePreview('\u0007\u001b[2J');
    assert.deepEqual(raw.lines, [{ kind: 'raw', text: '\u0007\u001b[2J' }]);
  });
  it('une URL ou une heure avant la flèche ne donne pas un champ', () => {
    for (const l of ['https://x.fr/a -> https://x.fr/b', 'Rendez-vous 12:30 → 13:00', 'http://a/b : c → d', '12 : 30 → 40']) {
      assert.equal(parsePreview(l).recognized, 0, l);
    }
  });
  it('borne le nombre de lignes rendues et compte le reste', () => {
    const text = Array.from({ length: 205 }, (_, i) => `+ ligne ${i}`).join('\n');
    const r = parsePreview(text);
    assert.equal(r.lines.length, 200);
    assert.equal(r.hidden, 5);
    assert.equal(r.recognized, 205);
    assert.equal(parsePreview('+ a\n+ b', 1).hidden, 1);
    assert.equal(parsePreview('+ a').hidden, 0);
  });
});

describe('parsePreview, aperçus réels', () => {
  /** Rendu sans perte : les lignes brutes gardent le texte, les autres redonnent leurs champs (blancs normalisés). */
  const rebuilt = (lines: ReturnType<typeof parsePreview>['lines']): string =>
    lines
      .map((l) => (l.kind === 'raw' ? l.text : l.kind === 'change' ? `${l.field} : ${l.before} → ${l.after}` : `${l.kind === 'add' ? '+' : '−'} ${l.text}`))
      .join('\n');

  it('aperçu d\'une proposition Notion du run de preuve de #38 : une ligne brute, rien perdu', () => {
    const text = 'titre : [test iZy OS] Sujet local de preuve ; Statut : Idée ; Owner : me ; Jira : vide ; corps vide';
    const r = parsePreview(text);
    assert.equal(r.lines.length, 1);
    assert.equal(r.recognized, 0);
    assert.equal(r.hidden, 0);
    assert.deepEqual(r.lines, [{ kind: 'raw', text }]);
    assert.equal(rebuilt(r.lines), text);
  });
  it('même aperçu écrit en lignes avec un changement : tout le texte se retrouve', () => {
    const text = 'titre : [test iZy OS] Sujet local de preuve\nStatut : Idée → À lancer\nOwner : me\n+ corps : section Notes';
    const r = parsePreview(text);
    assert.equal(r.recognized, 2);
    assert.equal(rebuilt(r.lines).replace(/\s+/g, ' '), text.replace(/\s+/g, ' '));
  });
});
