// Modèle pur du choix des pièces jointes au lancement (#133, ADR-0045).

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { SubjectDocuments } from '../web/src/api.ts';
import {
  checkAll, checkVisible, counterText, emptyText, expandedByDefault, filterOptions, FILTER_MIN, goneText, missingText, pieceOptions, piecesPayload,
  opensLaunchForm, removeGone, replaySelection, showsFilter, summaryText, toggleSelection, uncheckAll,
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

describe('launchPiecesModel : bloc replié, filtre, pièces disparues', () => {
  const options = pieceOptions(docs([pjGroup]));
  const many = Array.from({ length: 12 }, (_, i) => ({
    key: `pj:Fichier ${i}.pdf`, kind: 'pj' as const, name: `Fichier ${i}.pdf`, url: null, size: 10, sizeText: '10 o',
  }));

  it('showsFilter : champ de recherche dès 8 pièces', () => {
    assert.equal(FILTER_MIN, 8);
    assert.equal(showsFilter(7), false);
    assert.equal(showsFilter(8), true);
  });

  it('filterOptions : sans casse ni accents, sur le nom et l’URL ; requête vide = tout', () => {
    const named = [
      { key: 'pj:Cahier des charges.pdf', kind: 'pj' as const, name: 'Cahier des charges.pdf', url: null, size: 1, sizeText: '1 o' },
      { key: 'lien:https://x.test/Spécification', kind: 'lien' as const, name: 'Spec', url: 'https://x.test/Spécification', size: null, sizeText: null },
      { key: 'pj:autre.csv', kind: 'pj' as const, name: 'autre.csv', url: null, size: 1, sizeText: '1 o' },
    ];
    assert.equal(filterOptions(named, '', []).length, 3);
    assert.equal(filterOptions(named, '   ', []).length, 3);
    assert.deepEqual(filterOptions(named, 'CAHIER', []).map((o) => o.name), ['Cahier des charges.pdf']);
    assert.deepEqual(filterOptions(named, 'cahier des', []).map((o) => o.name), ['Cahier des charges.pdf']);
    assert.deepEqual(filterOptions(named, 'specification', []).map((o) => o.name), ['Spec'], 'URL, accents ignorés');
    assert.deepEqual(filterOptions(named, 'x.test', []).map((o) => o.name), ['Spec']);
    assert.deepEqual(filterOptions(named, 'zzz', []), []);
  });

  it('filterOptions : les pièces cochées restent visibles même si le filtre ne les retient pas', () => {
    const named = [
      { key: 'pj:a.pdf', kind: 'pj' as const, name: 'a.pdf', url: null, size: 1, sizeText: '1 o' },
      { key: 'pj:b.pdf', kind: 'pj' as const, name: 'b.pdf', url: null, size: 1, sizeText: '1 o' },
      { key: 'pj:c.csv', kind: 'pj' as const, name: 'c.csv', url: null, size: 1, sizeText: '1 o' },
    ];
    assert.deepEqual(filterOptions(named, 'csv', ['pj:a.pdf']).map((o) => o.name), ['a.pdf', 'c.csv']);
  });

  it('checkVisible : « Tout cocher » ne coche que les pièces du filtre, sans décocher les autres', () => {
    assert.deepEqual(checkVisible([], many, 'fichier 1'), ['pj:Fichier 1.pdf', 'pj:Fichier 10.pdf', 'pj:Fichier 11.pdf']);
    assert.deepEqual(checkVisible(['pj:Fichier 5.pdf'], many, 'fichier 1'), ['pj:Fichier 1.pdf', 'pj:Fichier 5.pdf', 'pj:Fichier 10.pdf', 'pj:Fichier 11.pdf']);
    assert.equal(checkVisible([], many, '').length, 12);
    assert.deepEqual(checkVisible(['pj:Fichier 2.pdf'], many, 'zzz'), ['pj:Fichier 2.pdf']);
  });

  it('summaryText : aucune cochée, puis noms (2 au plus, puis « + N »)', () => {
    assert.equal(summaryText([], many), 'Aucune cochée sur 12');
    assert.equal(summaryText(['pj:Fichier 3.pdf'], many), '1 cochée sur 12 : Fichier 3.pdf');
    assert.equal(summaryText(['pj:Fichier 3.pdf', 'pj:Fichier 1.pdf'], many), '2 cochées sur 12 : Fichier 1.pdf, Fichier 3.pdf');
    assert.equal(summaryText(['pj:Fichier 3.pdf', 'pj:Fichier 1.pdf', 'pj:Fichier 7.pdf', 'pj:Fichier 9.pdf'], many), '4 cochées sur 12 : Fichier 1.pdf, Fichier 3.pdf + 2');
    assert.equal(summaryText(['pj:inconnue.pdf'], many), 'Aucune cochée sur 12', 'clé inconnue ignorée');
  });

  it('expandedByDefault : déplié seulement si la sélection d’origine de Rejouer n’est pas vide', () => {
    assert.equal(expandedByDefault(null), false);
    assert.equal(expandedByDefault([]), false);
    assert.equal(expandedByDefault(['pj:a.pdf']), true);
  });

  it('removeGone : retire de la sélection les pièces qui n’existent plus', () => {
    assert.deepEqual(removeGone(['pj:a.pdf', 'pj:perdu.pdf', 'lien:https://x.test/spec'], options), { kept: ['lien:https://x.test/spec', 'pj:a.pdf'], removed: 1 });
    assert.deepEqual(removeGone(['pj:a.pdf'], options), { kept: ['pj:a.pdf'], removed: 0 });
    assert.match(goneText(1), /1 pièce cochée n’existait plus/);
    assert.match(goneText(2), /2 pièces cochées n’existaient plus/);
  });

  it('pieceOptions : l’URL d’un lien est portée par l’option, pas celle d’un fichier', () => {
    assert.equal(options.find((o) => o.key === 'lien:https://x.test/spec')!.url, 'https://x.test/spec');
    assert.equal(options.find((o) => o.key === 'pj:a.pdf')!.url, null);
  });

  it('opensLaunchForm : le lancement direct ouvre le formulaire seulement si l’action déclare le contexte et que le sujet a une pièce', () => {
    assert.equal(opensLaunchForm(true, docs([pjGroup])), true);
    assert.equal(opensLaunchForm(false, docs([pjGroup])), false);
    assert.equal(opensLaunchForm(true, docs([etape])), false, 'les fichiers de runs ne sont pas des pièces');
    assert.equal(opensLaunchForm(true, docs([{ ...pjGroup, documents: [] }])), false);
    assert.equal(opensLaunchForm(true, undefined), false);
  });
});
