// Modèle d'affichage du panneau Documents (ADR-0033, D113, D116, #131) : phrases, libellés de refus, regroupement par
// action, réindentation d'un JSON sans l'évaluer.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { DocumentGroup, DocumentRefusal, RunDocument } from '../web/src/api.ts';
import {
  commonFolder, DOCUMENT_REFUSALS, documentKey, documentsByAction, documentsCountText, documentsUnit, findPreviewDocument, folderSegments,
  formatJsonPreview, normalizeGroupKind, OPEN_BLOCKED_TEXT, outputErrorText, partialText, refusalText, restFolder, showsRunLink, silentActionsText,
  versionsText, VERSIONS_WARNING,
} from '../web/src/documentModel.ts';

const group = (key: string, kind: DocumentGroup['kind'], stepId: string | null = null): DocumentGroup => ({ key, kind, stepId, label: key, documents: [] });

const actionDoc = (name: string, folder: string | null, actionId: string, runId: string, createdAt: string): RunDocument => ({
  source: 'run',
  id: `run:${runId}:${name}`,
  name,
  extension: '.md',
  folder,
  stepId: null,
  head: { runId, n: 0, actionId, status: 'OK', createdAt, stepId: null },
  older: [],
  access: { preview: true, open: true, reveal: true, reason: null },
});
const withDocs = (key: string, kind: DocumentGroup['kind'], documents: DocumentGroup['documents']): DocumentGroup => ({ ...group(key, kind), documents });

describe('dossier commun et dossier propre (#131)', () => {
  it('folderSegments : barres obliques dans les deux sens, sans segment vide', () => {
    assert.deepEqual(folderSegments('campagnes\\IDT-1/IDT-2\\'), ['campagnes', 'IDT-1', 'IDT-2']);
    assert.deepEqual(folderSegments(''), []);
  });
  it('commonFolder : préfixe commun par segment, jamais par caractère', () => {
    assert.deepEqual(commonFolder(['campagnes\\IDT-19696\\IDT-19697', 'campagnes\\IDT-19696\\IDT-19698']), ['campagnes', 'IDT-19696']);
    assert.deepEqual(commonFolder(['journal\\sorties\\a', 'journal\\sorties\\ab']), ['journal', 'sorties']);
    assert.deepEqual(commonFolder(['a\\b']), ['a', 'b']);
  });
  it('commonFolder : rien de commun si un fichier est hors racine, ou sans fichier', () => {
    assert.deepEqual(commonFolder(['a', null]), []);
    assert.deepEqual(commonFolder([]), []);
    assert.deepEqual(commonFolder(['a', 'b']), []);
  });
  it('restFolder : ce qui reste sous le dossier commun, null sinon', () => {
    assert.equal(restFolder('campagnes\\IDT-19696\\IDT-19697', ['campagnes', 'IDT-19696']), 'IDT-19697');
    assert.equal(restFolder('a/b/c', ['a']), 'b\\c');
    assert.equal(restFolder('a\\b', ['a', 'b']), null);
    assert.equal(restFolder(null, []), null);
  });
});

describe('documentsByAction (#131)', () => {
  const groups = [
    withDocs('pj', 'pj', [{ source: 'lien', id: 'lien:0', name: 'Teams', url: 'https://exemple.fr' }]),
    withDocs('etape:testabilite', 'etape', [
      actionDoc('testabilite.md', 'campagnes\\IDT-1\\IDT-2', 'qa', 'r1', '2026-11-27T22:22:00.000Z'),
      actionDoc('testabilite.md', 'campagnes\\IDT-1\\IDT-3', 'qa', 'r1', '2026-11-27T22:22:00.000Z'),
    ]),
    withDocs('etape:refinement', 'etape', [
      actionDoc('contexte.md', 'journal\\sorties\\rc\\IDT-1', 'rc', 'r2', '2026-12-01T20:05:00.000Z'),
      actionDoc('carte.md', 'journal\\sorties\\rc\\IDT-1', 'rc', 'r3', '2026-12-01T19:56:00.000Z'),
    ]),
    withDocs('hors-parcours', 'hors-parcours', [actionDoc('chiffrage.md', 'journal', 'chiffrage', 'r4', '2026-11-30T10:00:00.000Z')]),
  ];
  const labels: Record<string, string> = { qa: 'Testabilité', rc: 'Refinement' };
  const result = documentsByAction(groups, (id) => labels[id] ?? null);
  it('un groupe par action, le plus récent d’abord ; les pièces jointes restent à part', () => {
    assert.deepEqual(result.map((entry) => [entry.actionId, entry.label, entry.documents.length, entry.latestAt]), [
      ['rc', 'Refinement', 2, '2026-12-01T20:05:00.000Z'],
      ['chiffrage', 'chiffrage', 1, '2026-11-30T10:00:00.000Z'],
      ['qa', 'Testabilité', 2, '2026-11-27T22:22:00.000Z'],
    ]);
  });
  it('dans un groupe : le plus récent d’abord, dossier commun, run unique ou non', () => {
    const [rc, chiffrage, qa] = result;
    assert.deepEqual(rc!.documents.map((doc) => doc.name), ['contexte.md', 'carte.md']);
    assert.deepEqual(rc!.common, ['journal', 'sorties', 'rc', 'IDT-1']);
    assert.equal(rc!.singleRun, null);
    assert.deepEqual(qa!.common, ['campagnes', 'IDT-1']);
    assert.equal(qa!.singleRun?.runId, 'r1');
    assert.equal(chiffrage!.singleRun?.runId, 'r4');
  });
  it('groupe « liens » d’un serveur ancien : traité comme pj, donc hors des actions', () => {
    const old = { key: 'liens', kind: 'liens', stepId: null, label: 'Liens', documents: [] } as unknown as DocumentGroup;
    assert.equal(normalizeGroupKind(old).kind, 'pj');
    assert.deepEqual(documentsByAction([old], () => null), []);
  });
  it('ne modifie pas les groupes reçus', () => {
    assert.deepEqual(groups[2]!.documents.map((doc) => doc.name), ['contexte.md', 'carte.md']);
  });
});

describe('documentsCountText et silentActionsText (#131)', () => {
  it('singulier et pluriel', () => {
    assert.equal(documentsCountText(1), 'document');
    assert.equal(documentsCountText(4), 'documents');
  });
  it('actions dont les runs n’ont relevé aucun fichier, avec leur nombre de runs', () => {
    const runs = [
      { actionId: 'suivi', label: 'Suivi post-livraison' },
      { actionId: 'suivi', label: 'Suivi post-livraison' },
      { actionId: 'rc', label: 'Refinement' },
      { actionId: 'spec', label: 'Spécification' },
    ];
    assert.equal(silentActionsText(runs, new Set(['rc'])), 'Aucun fichier relevé pour Suivi post-livraison (2 runs), Spécification (1 run)');
    assert.equal(silentActionsText(runs, new Set(['rc', 'suivi', 'spec'])), '');
    assert.equal(silentActionsText([], new Set()), '');
  });
});

describe('partialText', () => {
  it('écrit le nombre de runs lus sur le total', () => {
    assert.equal(partialText(200, 250), 'Documents des 200 runs les plus récents sur 250');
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

describe('ouverture désactivée pour un format (.html)', () => {
  it('OPEN_BLOCKED_TEXT : courte, renvoie à l’explorateur, sans chemin', () => {
    assert.ok(OPEN_BLOCKED_TEXT.length < 200);
    assert.match(OPEN_BLOCKED_TEXT, /désactivée/);
    assert.match(OPEN_BLOCKED_TEXT, /ressources distantes/);
    assert.match(OPEN_BLOCKED_TEXT, /Afficher dans l’explorateur/);
    assert.ok(!/[\\/]/.test(OPEN_BLOCKED_TEXT), 'aucun chemin');
  });

  it('403 « open-blocked » (reason html) : la même phrase que sur la ligne', () => {
    assert.equal(outputErrorText({ status: 403, code: null, reason: 'html' }), OPEN_BLOCKED_TEXT);
  });

  it('un 403 d’un autre motif garde sa phrase', () => {
    assert.ok(outputErrorText({ status: 403, code: null, reason: 'outside' }).includes(refusalText('outside')));
    assert.equal(outputErrorText({ status: 403, code: null, reason: 'autre' }), 'Fichier refusé : accès non autorisé.');
    assert.notEqual(outputErrorText({ status: 404, code: null, reason: 'html' }), OPEN_BLOCKED_TEXT);
  });
});

const runDoc = (id: string, name: string, folder: string | null, runId = 'r1'): RunDocument => ({
  source: 'run', id, name, extension: '.md', folder, stepId: null,
  head: { runId, n: 0, actionId: 'a', status: 'OK', createdAt: '2026-11-26T10:00:00.000Z', stepId: null },
  older: [], access: { preview: true, open: true, reveal: true, reason: null },
});
const inGroup = (...documents: DocumentGroup['documents']): DocumentGroup => ({ key: 'etape:spec', kind: 'etape', stepId: 'spec', label: 'Spec', documents });

describe('documentKey', () => {
  it('nom et dossier : la clé d’un fichier ne change pas quand un nouveau run le réécrit', () => {
    assert.equal(documentKey(runDoc('run:r1:0', 'spec.md', 'sortie')), documentKey(runDoc('run:r2:3', 'spec.md', 'sortie', 'r2')));
  });

  it('un autre nom ou un autre dossier donne une autre clé', () => {
    const base = documentKey(runDoc('run:r1:0', 'spec.md', 'sortie'));
    assert.notEqual(base, documentKey(runDoc('run:r1:0', 'autre.md', 'sortie')));
    assert.notEqual(base, documentKey(runDoc('run:r1:0', 'spec.md', 'autre')));
  });

  it('racine du dossier (chaîne vide) et hors racine (null) restent distincts', () => {
    assert.notEqual(documentKey(runDoc('a', 'x.md', '')), documentKey(runDoc('a', 'x.md', null)));
  });
});

describe('findPreviewDocument', () => {
  const same = runDoc('run:r1:0', 'spec.md', 'sortie');
  const other = runDoc('run:r1:1', 'notes.md', 'sortie');

  it('aucun aperçu demandé : rien', () => {
    assert.equal(findPreviewDocument([inGroup(same)], null), null);
  });

  it('retrouve le document par son id de tête', () => {
    assert.equal(findPreviewDocument([inGroup(same, other)], { id: 'run:r1:1', key: documentKey(other) }), other);
  });

  it('la tête a changé (nouveau run, nouvel id) : retrouve le fichier par nom et dossier', () => {
    const rewritten = runDoc('run:r2:0', 'spec.md', 'sortie', 'r2');
    assert.equal(findPreviewDocument([inGroup(rewritten, other)], { id: 'run:r1:0', key: documentKey(same) }), rewritten);
  });

  it('le fichier a changé d’étape de groupe : toujours retrouvé', () => {
    const elsewhere: DocumentGroup = { key: 'hors-parcours', kind: 'hors-parcours', stepId: null, label: 'Hors parcours', documents: [runDoc('run:r2:0', 'spec.md', 'sortie', 'r2')] };
    assert.equal(findPreviewDocument([inGroup(other), elsewhere], { id: 'run:r1:0', key: documentKey(same) })?.id, 'run:r2:0');
  });

  it('le fichier a disparu : null (le parent ferme l’aperçu)', () => {
    assert.equal(findPreviewDocument([inGroup(other)], { id: 'run:r1:0', key: documentKey(same) }), null);
    assert.equal(findPreviewDocument([], { id: 'run:r1:0', key: documentKey(same) }), null);
  });

  it('un lien (source lien) n’est jamais pris pour un fichier', () => {
    const link = { source: 'lien' as const, id: 'run:r1:0', name: 'spec.md', url: 'https://exemple.fr' };
    assert.equal(findPreviewDocument([inGroup(link)], { id: 'run:r1:0', key: documentKey(same) }), null);
  });
});

describe('documentsUnit', () => {
  it('aucun document : fichier ou lien', () => {
    assert.equal(documentsUnit(0, 0), 'fichier ou lien');
    assert.equal(documentsUnit(0, 0, 0), 'fichier ou lien');
  });

  it('fichiers produits et liens', () => {
    assert.equal(documentsUnit(3, 1), '3 fichiers produits et 1 lien');
    assert.equal(documentsUnit(1, 0), '1 fichier produit');
    assert.equal(documentsUnit(0, 2), '2 liens');
  });

  it('fichiers joints (#76) : comptés à part, listés avec une virgule puis « et »', () => {
    assert.equal(documentsUnit(3, 1, 2), '3 fichiers produits, 1 lien et 2 fichiers joints');
    assert.equal(documentsUnit(0, 0, 1), '1 fichier joint');
    assert.equal(documentsUnit(0, 2, 3), '2 liens et 3 fichiers joints');
  });

  it('plus de rangement « par étape » (#131) : les fichiers se replient par action', () => {
    assert.ok(!documentsUnit(2, 0).includes('étape'));
  });
});

describe('aperçu d’un fichier : lien « Ouvrir le run du … »', () => {
  it('masqué sur la page de ce même run', () => {
    assert.equal(showsRunLink('r1', { name: 'run', id: 'r1' }), false);
  });
  it('affiché sur la page d’un autre run, d’un sujet, ou ailleurs', () => {
    assert.equal(showsRunLink('r1', { name: 'run', id: 'r2' }), true);
    assert.equal(showsRunLink('r1', { name: 'subject', id: 'r1' }), true);
    assert.equal(showsRunLink('r1', { name: 'home' }), true);
  });
});
