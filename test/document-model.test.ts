// Modèle d'affichage du panneau Documents (ADR-0033, D113, D116) : phrases, libellés de refus, ordre des groupes,
// réindentation d'un JSON sans l'évaluer.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { DocumentGroup, DocumentRefusal } from '../web/src/api.ts';
import {
  DOCUMENT_REFUSALS, formatJsonPreview, orderGroupsForDisplay, outputErrorText, partialText, refusalText, undeclaredText, versionsText, VERSIONS_WARNING,
} from '../web/src/documentModel.ts';

const group = (key: string, kind: DocumentGroup['kind'], stepId: string | null = null): DocumentGroup => ({ key, kind, stepId, label: key, documents: [] });

describe('orderGroupsForDisplay', () => {
  it('étapes dans l\'ordre reçu, puis hors parcours, puis liens en dernier', () => {
    const groups = [group('liens', 'liens'), group('etape:spec', 'etape', 'spec'), group('etape:recette', 'etape', 'recette'), group('hors-parcours', 'hors-parcours')];
    assert.deepEqual(orderGroupsForDisplay(groups).map((entry) => entry.key), ['etape:spec', 'etape:recette', 'hors-parcours', 'liens']);
  });

  it('ordre du serveur déjà bon : inchangé en dehors des liens', () => {
    const groups = [group('etape:a', 'etape', 'a'), group('hors-parcours', 'hors-parcours')];
    assert.deepEqual(orderGroupsForDisplay(groups).map((entry) => entry.key), ['etape:a', 'hors-parcours']);
  });

  it('groupes manquants : rien n\'est inventé', () => {
    assert.deepEqual(orderGroupsForDisplay([]), []);
    assert.deepEqual(orderGroupsForDisplay([group('liens', 'liens')]).map((entry) => entry.key), ['liens']);
  });

  it('ne modifie pas le tableau reçu', () => {
    const groups = [group('liens', 'liens'), group('etape:a', 'etape', 'a')];
    orderGroupsForDisplay(groups);
    assert.deepEqual(groups.map((entry) => entry.key), ['liens', 'etape:a']);
  });
});

describe('partialText', () => {
  it('écrit le nombre de runs lus sur le total', () => {
    assert.equal(partialText(200, 250), 'Documents des 200 runs les plus récents sur 250');
  });
});

describe('undeclaredText', () => {
  it('liste les étapes dont l\'action ne déclare aucun fichier', () => {
    assert.equal(
      undeclaredText([{ stepId: 'refinement', label: 'Refinement', actionId: 'a' }, { stepId: 'recette', label: 'Recette', actionId: 'b' }]),
      'Refinement, Recette : ces actions ne déclarent aucun fichier produit',
    );
  });

  it('une seule action : singulier', () => {
    assert.equal(undeclaredText([{ stepId: 'recette', label: 'Recette', actionId: 'b' }]), 'Recette : cette action ne déclare aucun fichier produit');
  });

  it('liste vide : rien à écrire', () => {
    assert.equal(undeclaredText([]), '');
  });

  it('un libellé cité deux fois n\'est écrit qu\'une fois', () => {
    assert.equal(
      undeclaredText([{ stepId: 'a', label: 'Recette', actionId: 'x' }, { stepId: 'b', label: 'Recette', actionId: 'x' }]),
      'Recette : cette action ne déclare aucun fichier produit',
    );
  });
});

describe('versionsText', () => {
  it('compte la tête avec les anciennes versions', () => {
    assert.equal(versionsText(1), '2 versions');
    assert.equal(versionsText(2), '3 versions');
  });

  it('l\'avertissement dit que le disque ne garde que la dernière', () => {
    assert.match(VERSIONS_WARNING, /ne garde que la dernière/);
  });
});

describe('refusalText', () => {
  it('un libellé écrit pour chaque motif, sans chemin', () => {
    const reasons: DocumentRefusal[] = ['unknown', 'action-absente', 'absent', 'not-file', 'outside', 'extension'];
    assert.deepEqual([...DOCUMENT_REFUSALS].sort(), [...reasons].sort());
    const seen = new Set<string>();
    for (const reason of reasons) {
      const text = refusalText(reason);
      assert.ok(text.length > 0, reason);
      assert.ok(!/[\\/]/.test(text), `${reason} : ${text}`);
      seen.add(text);
    }
    assert.equal(seen.size, reasons.length, 'chaque motif a son libellé');
  });

  it('absent du disque, dans les mots de la maquette', () => {
    assert.equal(refusalText('absent'), 'absent du disque');
  });
});

describe('outputErrorText', () => {
  it('404 : motifs de l\'API', () => {
    assert.ok(outputErrorText({ status: 404, code: 'absent', reason: null }).includes(refusalText('absent')));
    assert.ok(outputErrorText({ status: 404, code: 'action-absente', reason: null }).includes(refusalText('action-absente')));
    assert.ok(outputErrorText({ status: 404, code: 'unknown', reason: null }).includes(refusalText('unknown')));
  });

  it('403 : hors des dossiers, extension refusée', () => {
    assert.ok(outputErrorText({ status: 403, code: null, reason: 'outside' }).includes(refusalText('outside')));
    assert.ok(outputErrorText({ status: 403, code: null, reason: 'extension' }).includes(refusalText('extension')));
  });

  it('413, 415, 503, 500, serveur injoignable', () => {
    assert.match(outputErrorText({ status: 413, code: 'too-large', reason: null }), /1 Mo/);
    assert.match(outputErrorText({ status: 415, code: 'no-preview', reason: null }), /aperçu/i);
    assert.match(outputErrorText({ status: 415, code: 'not-text', reason: null }), /texte/i);
    assert.ok(outputErrorText({ status: 503, code: null, reason: null }).length > 0);
    assert.ok(outputErrorText({ status: 500, code: null, reason: null }).length > 0);
    assert.ok(outputErrorText({ status: 0, code: null, reason: null }).length > 0);
  });

  it('un statut ou un motif inconnu donne une phrase générique, jamais le texte reçu', () => {
    const text = outputErrorText({ status: 418, code: 'C:\\secret\\fichier.md', reason: '\\\\hote\\partage' });
    assert.ok(text.length > 0);
    assert.ok(!text.includes('secret'));
    assert.ok(!text.includes('hote'));
  });
});

describe('formatJsonPreview', () => {
  it('réindente un JSON valide', () => {
    assert.equal(formatJsonPreview('{"a":1,"b":[1,2],"c":{"d":null}}'), '{\n  "a": 1,\n  "b": [\n    1,\n    2\n  ],\n  "c": {\n    "d": null\n  }\n}');
  });

  it('un JSON déjà indenté (autre indentation) est réindenté sur deux espaces', () => {
    assert.equal(formatJsonPreview('{\n\t"a":   1,\n\t"b": true\n}\n'), '{\n  "a": 1,\n  "b": true\n}');
  });

  it('conteneurs vides, valeurs simples', () => {
    assert.equal(formatJsonPreview('{"a":{},"b":[ ]}'), '{\n  "a": {},\n  "b": []\n}');
    assert.equal(formatJsonPreview('  42 '), '42');
    assert.equal(formatJsonPreview('"texte"'), '"texte"');
    assert.equal(formatJsonPreview('[]'), '[]');
  });

  it('un JSON invalide est rendu tel quel', () => {
    for (const text of ['{"a":', '{a:1}', 'pas du json', '', '{"a":1,}', "{'a':1}"]) assert.equal(formatJsonPreview(text), text);
  });

  it('ne réécrit pas les valeurs : ordre des clés, grands nombres, doublons, échappements restent', () => {
    assert.equal(
      formatJsonPreview('{"b":1,"2":2,"1":3,"b":4,"n":12345678901234567890,"x":1.50}'),
      '{\n  "b": 1,\n  "2": 2,\n  "1": 3,\n  "b": 4,\n  "n": 12345678901234567890,\n  "x": 1.50\n}',
    );
    assert.equal(formatJsonPreview('{"s":"a\\"b, {c}: [d]\\\\"}'), '{\n  "s": "a\\"b, {c}: [d]\\\\"\n}');
    assert.equal(formatJsonPreview('{"é":"\\u00e9 ligne\\n"}'), '{\n  "é": "\\u00e9 ligne\\n"\n}');
  });

  it('n\'évalue rien : du code dans une chaîne reste du texte', () => {
    const g = globalThis as { __evalue?: boolean };
    delete g.__evalue;
    const text = '{"x":"globalThis.__evalue = true","y":"</script><img src=x onerror=alert(1)>"}';
    const out = formatJsonPreview(text);
    assert.equal(g.__evalue, undefined);
    assert.ok(out.includes('globalThis.__evalue = true'));
    assert.ok(out.includes('</script><img src=x onerror=alert(1)>'));
  });

  it('un JSON très imbriqué ne plante pas', () => {
    const deep = '['.repeat(5000) + ']'.repeat(5000);
    assert.equal(typeof formatJsonPreview(deep), 'string');
  });
});
