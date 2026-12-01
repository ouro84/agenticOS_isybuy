// Modèle pur du choix des pièces jointes au lancement (#133, ADR-0045).

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { SubjectDocuments } from '../web/src/api.ts';
import {
  checkAll, counterText, emptyText, missingText, pieceOptions, piecesPayload, replaySelection, toggleSelection, uncheckAll,
} from '../web/src/launchPiecesModel.ts';

const access = { open: false, reveal: false, reason: null } as never;
const docs = (groups: SubjectDocuments['groups']): SubjectDocuments => ({
  groups, total: 0, runsScanned: 0, runsTotal: 0, partial: false, truncated: false, undeclared: [], warnings: [],
  attachments: { maxBytes: 1, writable: true, folderExists: true },
});
const pjGroup = {
  key: 'pj', kind: 'pj' as const, stepId: null, label: 'Pièces jointes',
  documents: [
    { source: 'pj' as const, id: 'pj:a.pdf', name: 'a.pdf', size: 2048, addedAt: null, extension: '.pdf', access },
    { source: 'lien' as const, id: 'lien:0', name: 'Spec', url: 'https://x.test/spec' },
    { source: 'pj' as const, id: 'pj:b.xlsx', name: 'b.xlsx', size: 500, addedAt: null, extension: '.xlsx', access },
    { source: 'lien' as const, id: 'lien:1', name: 'https://y.test/', url: 'https://y.test/' },
  ],
};
const etape = { key: 'etape:s', kind: 'etape' as const, stepId: 's', label: 'Spec', documents: [{ source: 'lien' as const, id: 'lien:9', name: 'Autre', url: 'https://z.test/' }] };

describe('launchPiecesModel', () => {
  it('pieceOptions : liens puis fichiers du groupe pj, clé lien:<url> ou pj:<nom>, autres groupes ignorés', () => {
    const options = pieceOptions(docs([etape, pjGroup]));
    assert.deepEqual(options.map((o) => o.key), ['lien:https://x.test/spec', 'lien:https://y.test/', 'pj:a.pdf', 'pj:b.xlsx']);
    assert.equal(options[0]!.kind, 'lien');
    assert.equal(options[0]!.name, 'Spec');
    assert.equal(options[2]!.size, 2048);
    assert.equal(options[2]!.sizeText, '2 Ko');
    assert.equal(options[0]!.sizeText, null);
  });

  it('pieceOptions : documents absents ou sans groupe pj = liste vide', () => {
    assert.deepEqual(pieceOptions(undefined), []);
    assert.deepEqual(pieceOptions(docs([etape])), []);
  });

  it('toggleSelection, checkAll, uncheckAll : l\'ordre suit celui des options', () => {
    const options = pieceOptions(docs([pjGroup]));
    assert.deepEqual(toggleSelection([], 'pj:a.pdf', options), ['pj:a.pdf']);
    assert.deepEqual(toggleSelection(['pj:b.xlsx'], 'lien:https://x.test/spec', options), ['lien:https://x.test/spec', 'pj:b.xlsx']);
    assert.deepEqual(toggleSelection(['pj:a.pdf'], 'pj:a.pdf', options), []);
    assert.deepEqual(toggleSelection([], 'pj:inconnu', options), []);
    assert.equal(checkAll(options).length, 4);
    assert.deepEqual(uncheckAll(), []);
  });

  it('piecesPayload : rien d\'envoyé quand la liste est vide', () => {
    assert.equal(piecesPayload([]), undefined);
    assert.deepEqual(piecesPayload(['pj:a.pdf']), ['pj:a.pdf']);
  });

  it('replaySelection : pré-coche les pièces encore présentes, signale celles qui ont disparu', () => {
    const options = pieceOptions(docs([pjGroup]));
    const result = replaySelection(['pj:b.xlsx', 'pj:perdu.pdf', 'lien:https://x.test/spec', 'lien:https://gone.test/'], options);
    assert.deepEqual(result.checked, ['lien:https://x.test/spec', 'pj:b.xlsx']);
    assert.deepEqual(result.missing, ['pj:perdu.pdf', 'lien:https://gone.test/']);
    assert.deepEqual(replaySelection([], options), { checked: [], missing: [] });
  });

  it('textes : compteur, pièce disparue, sujet sans pièce', () => {
    assert.equal(counterText(0, 4), 'Aucune pièce cochée sur 4.');
    assert.equal(counterText(1, 4), '1 pièce cochée sur 4.');
    assert.equal(counterText(3, 4), '3 pièces cochées sur 4.');
    assert.equal(missingText(['pj:perdu.pdf']), '1 pièce du run d’origine n’existe plus : pj:perdu.pdf');
    assert.match(missingText(['a', 'b']), /^2 pièces du run d’origine n’existent plus/);
    assert.match(emptyText(), /fiche du sujet/);
  });
});
