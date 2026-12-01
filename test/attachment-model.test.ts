// Modèle d'affichage des pièces jointes d'un sujet (#76, ADR-0044) : tailles, refus côté client, phrases d'erreur,
// phrases de ligne. Pur : le serveur décide, le web met en phrase.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  addedText, attachmentsCountText, attachmentsOrDefault, DEFAULT_ATTACHMENTS, LINK_TITLE_MAX, LINK_URL_MAX, linkErrorText, clientRefusal, directoryRefusal, endSentence, formatAttachmentSize, linkFormProblem, maxSizeText, pjAccessNote, pjFolderErrorText,
  uploadErrorText, uploadPercent,
} from '../web/src/attachmentModel.ts';

const MAX = 25 * 1024 * 1024;

describe('formatAttachmentSize', () => {
  it('Mo avec une décimale, Ko entiers, octets', () => {
    assert.equal(formatAttachmentSize(1234567), '1,2 Mo');
    assert.equal(formatAttachmentSize(40960), '40 Ko');
    assert.equal(formatAttachmentSize(500), '500 o');
  });

  it('une décimale nulle ne s\'écrit pas', () => {
    assert.equal(formatAttachmentSize(18 * 1024 * 1024), '18 Mo');
    assert.equal(formatAttachmentSize(MAX), '25 Mo');
  });

  it('Ko arrondis à 1024 : Mo, jamais « 1024 Ko »', () => {
    assert.equal(formatAttachmentSize(1048064), '1 Mo');
    assert.equal(formatAttachmentSize(1048063), '1023 Ko');
    assert.equal(formatAttachmentSize(1047552), '1023 Ko');
    assert.equal(formatAttachmentSize(MAX), '25 Mo');
  });

  it('valeur illisible : tiret', () => {
    assert.equal(formatAttachmentSize(-1), '—');
    assert.equal(formatAttachmentSize(Number.NaN), '—');
  });
});

describe('maxSizeText', () => {
  it('le plafond du serveur, en mots', () => {
    assert.equal(maxSizeText(MAX), '25 Mo');
  });
});

describe('clientRefusal', () => {
  it('au-delà du plafond : refus avec le nom et le plafond', () => {
    assert.equal(clientRefusal({ name: 'gros.pdf', size: MAX + 1 }, MAX), 'gros.pdf dépasse 25 Mo.');
  });

  it('au plafond exact ou en dessous : rien', () => {
    assert.equal(clientRefusal({ name: 'ok.pdf', size: MAX }, MAX), null);
    assert.equal(clientRefusal({ name: 'ok.pdf', size: 10 }, MAX), null);
  });

  it('dossier déposé (taille nulle et type vide) n\'est pas jugé ici : le serveur répond', () => {
    assert.equal(clientRefusal({ name: 'x', size: 0 }, MAX), null);
  });
});

describe('uploadErrorText', () => {
  it('413 : le plafond', () => {
    assert.equal(uploadErrorText(413, null, MAX), 'Le fichier dépasse 25 Mo.');
  });

  it('422 : la raison du CLI est gardée, sans répéter « Ajout impossible »', () => {
    const text = uploadErrorText(422, { error: 'Ajout impossible : type de fichier refusé (.exe)', code: 'cli-refused' }, MAX);
    assert.ok(text.includes('type de fichier refusé (.exe)'));
    assert.ok(!text.includes('Ajout impossible'));
  });

  it('422 sans message : phrase générique', () => {
    assert.equal(uploadErrorText(422, null, MAX), 'Le fichier a été refusé.');
  });

  it('429, 503, 404, 411, 400, réseau', () => {
    assert.match(uploadErrorText(429, null, MAX), /trop de/i);
    assert.match(uploadErrorText(503, null, MAX), /indisponible/i);
    assert.match(uploadErrorText(404, null, MAX), /sujet/i);
    assert.match(uploadErrorText(411, null, MAX), /taille/i);
    assert.match(uploadErrorText(400, null, MAX), /illisible|incomplet/i);
    assert.match(uploadErrorText(0, null, MAX), /ne répond pas/i);
  });

  it('statut inconnu : phrase générique, jamais le texte reçu', () => {
    const text = uploadErrorText(500, { error: 'C:\\secret\\chemin' }, MAX);
    assert.ok(!text.includes('secret'));
  });
});

describe('uploadPercent', () => {
  it('pourcentage borné de 0 à 100, entier', () => {
    assert.equal(uploadPercent(15, 24), 63);
    assert.equal(uploadPercent(0, 24), 0);
    assert.equal(uploadPercent(30, 24), 100);
  });

  it('total nul : 0', () => {
    assert.equal(uploadPercent(5, 0), 0);
  });
});

describe('linkFormProblem', () => {
  it('adresse vide ou sans http(s) : problème', () => {
    assert.match(linkFormProblem('') ?? '', /adresse/i);
    assert.match(linkFormProblem('   ') ?? '', /adresse/i);
    assert.match(linkFormProblem('ftp://x.test') ?? '', /http/);
    assert.match(linkFormProblem('javascript:alert(1)') ?? '', /http/);
  });

  it('adresse http ou https : aucun problème', () => {
    assert.equal(linkFormProblem('https://www.figma.com/design/abc'), null);
    assert.equal(linkFormProblem(' http://example.test '), null);
  });
});

describe('attachmentsCountText', () => {
  it('élément au singulier et au pluriel', () => {
    assert.equal(attachmentsCountText(0), 'élément');
    assert.equal(attachmentsCountText(1), 'élément');
    assert.equal(attachmentsCountText(4), 'éléments');
  });
});

describe('addedText', () => {
  it('« ajouté le 28 nov. »', () => {
    assert.match(addedText('2026-11-28T10:00:00.000Z'), /^ajouté le 28 nov\.?$/);
  });

  it('date absente : rien d\'inventé', () => {
    assert.equal(addedText(null), 'ajouté à une date inconnue');
  });
});

describe('pjAccessNote', () => {
  it('accès libre : rien', () => {
    assert.equal(pjAccessNote({ preview: false, open: true, reveal: true, reason: null }), null);
  });

  it('.html : pas d\'ouverture, révélation permise', () => {
    assert.match(pjAccessNote({ preview: false, open: false, reveal: true, reason: null }) ?? '', /ouverture/);
  });

  it('type hors liste blanche : le fichier est bien là, visible des actions', () => {
    assert.match(pjAccessNote({ preview: false, open: false, reveal: false, reason: 'extension' }) ?? '', /visible des actions/);
  });

  it('absent du disque : phrase propre', () => {
    assert.match(pjAccessNote({ preview: false, open: false, reveal: false, reason: 'absent' }) ?? '', /plus/);
  });
});

describe('directoryRefusal et pjFolderErrorText', () => {
  it('un dossier déposé est refusé avec son nom', () => {
    assert.equal(directoryRefusal('scans'), 'scans est un dossier : dépose des fichiers.');
  });

  it('« Afficher le dossier » : 404 dit que le dossier naît au premier fichier', () => {
    assert.match(pjFolderErrorText(404), /premier fichier/);
    assert.match(pjFolderErrorText(503), /indisponible/);
    assert.match(pjFolderErrorText(0), /ne répond pas/);
    assert.match(pjFolderErrorText(500), /pas pu/);
  });
});

describe('endSentence', () => {
  it('ajoute le point manquant, garde la ponctuation existante', () => {
    assert.equal(endSentence('type de fichier refusé'), 'type de fichier refusé.');
    assert.equal(endSentence('Le fichier dépasse 25 Mo.'), 'Le fichier dépasse 25 Mo.');
    assert.equal(endSentence(' doublon '), 'doublon.');
  });
});

describe('attachmentsOrDefault', () => {
  it('champ absent (serveur ancien) : défaut non écrivable', () => {
    assert.deepEqual(attachmentsOrDefault(undefined), { maxBytes: 25 * 1024 * 1024, writable: false, folderExists: false });
    assert.deepEqual(attachmentsOrDefault(null), DEFAULT_ATTACHMENTS);
  });

  it('valeurs reçues gardées, valeurs incohérentes remplacées', () => {
    assert.deepEqual(attachmentsOrDefault({ maxBytes: 1000, writable: true, folderExists: true }), { maxBytes: 1000, writable: true, folderExists: true });
    assert.deepEqual(attachmentsOrDefault({ maxBytes: -5, writable: true }), { maxBytes: 25 * 1024 * 1024, writable: true, folderExists: false });
  });

  it('ne renvoie pas l’objet partagé', () => {
    assert.notEqual(attachmentsOrDefault(undefined), DEFAULT_ATTACHMENTS);
  });
});

describe('linkErrorText et bornes du lien', () => {
  it('400 et 413 parlent du lien, jamais d’un fichier', () => {
    for (const status of [400, 413]) {
      const text = linkErrorText(status, null);
      assert.match(text, /lien/);
      assert.doesNotMatch(text, /fichier|Mo|dépos/i);
    }
  });

  it('429 : pas de « dépôt »', () => {
    assert.doesNotMatch(linkErrorText(429, null), /dépôt/);
  });

  it('422 garde la raison du CLI ; 0 : serveur muet', () => {
    assert.equal(linkErrorText(422, { error: 'Ajout impossible : lien déjà présent' }), 'lien déjà présent');
    assert.equal(linkErrorText(0, null), 'Le serveur iZy OS ne répond pas.');
  });

  it('adresse au-delà de 2000 caractères : refus avec message', () => {
    assert.equal(LINK_TITLE_MAX, 120);
    assert.match(linkFormProblem(`https://a.fr/${'x'.repeat(LINK_URL_MAX)}`) ?? '', /2000/);
    assert.equal(linkFormProblem(`https://a.fr/${'x'.repeat(LINK_URL_MAX - 13)}`), null);
  });
});
