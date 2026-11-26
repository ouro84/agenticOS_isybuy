// Rendu Markdown d'un document (ADR-0033, § Sécurité) : la logique pure. Le composant `Markdown` (un .tsx) ne se charge
// pas sous `node --test` : son rendu (HTML brut absent, image jamais chargée, lien relatif en texte) se vérifie à l'écran.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { documentImageText, documentUrlTransform, isExternalHref } from '../web/src/documentMarkdown.ts';

describe('documentUrlTransform', () => {
  it('neutralise javascript: sous toutes ses formes', () => {
    assert.equal(documentUrlTransform('javascript:alert(1)'), '');
    assert.equal(documentUrlTransform('JavaScript:alert(1)'), '');
    assert.equal(documentUrlTransform(' javascript:alert(1)'), '');
    assert.equal(documentUrlTransform('java\tscript:alert(1)'), '');
    assert.equal(documentUrlTransform('vbscript:x'), '');
    assert.equal(documentUrlTransform('data:text/html;base64,PHNjcmlwdD4='), '');
    assert.equal(documentUrlTransform('file:///C:/secret.txt'), '');
  });

  it('garde les adresses web, mailto, relatives et ancres', () => {
    assert.equal(documentUrlTransform('https://exemple.fr/page?a=1#b'), 'https://exemple.fr/page?a=1#b');
    assert.equal(documentUrlTransform('http://exemple.fr'), 'http://exemple.fr');
    assert.equal(documentUrlTransform('mailto:a@b.fr'), 'mailto:a@b.fr');
    assert.equal(documentUrlTransform('./autre.md'), './autre.md');
    assert.equal(documentUrlTransform('#ancre'), '#ancre');
    assert.equal(documentUrlTransform('dossier/page.md?x=a:b'), 'dossier/page.md?x=a:b');
  });
});

describe('isExternalHref', () => {
  it('seules les adresses http et https sont externes', () => {
    assert.equal(isExternalHref('https://exemple.fr'), true);
    assert.equal(isExternalHref('http://exemple.fr/a?b#c'), true);
    assert.equal(isExternalHref('HTTPS://EXEMPLE.FR'), true);
  });

  it('un lien relatif, une ancre, un chemin et un autre schéma ne sont pas externes', () => {
    for (const href of ['./autre.md', '../autre.md', 'autre.md', '/runs/abc', '#ancre', '?q=1', '', 'mailto:a@b.fr', 'javascript:alert(1)',
      'file:///C:/x.txt', 'ftp://exemple.fr', 'data:text/plain,x', 'https:exemple.fr', 'https:/exemple.fr', ' https://exemple.fr']) {
      assert.equal(isExternalHref(href), false, href);
    }
  });

  it('une adresse sans schéma (//hôte) n\'est pas externe : rendue en texte', () => {
    assert.equal(isExternalHref('//exemple.fr/x'), false);
  });

  it('absent (undefined) : pas externe', () => {
    assert.equal(isExternalHref(undefined), false);
  });
});

describe('documentImageText', () => {
  it('le texte alternatif entre crochets', () => {
    assert.equal(documentImageText('schéma'), '[schéma]');
    assert.equal(documentImageText('  deux mots  '), '[deux mots]');
  });

  it('sans texte alternatif : « [image] »', () => {
    assert.equal(documentImageText(''), '[image]');
    assert.equal(documentImageText('   '), '[image]');
    assert.equal(documentImageText(undefined), '[image]');
  });
});
