// Rendu Markdown d'un document (ADR-0033, § Sécurité) : la logique pure, plus un pin du câblage. Le composant `Markdown`
// (un .tsx) ne se charge pas sous `node --test` : son rendu se vérifie à l'écran, et son câblage (skipHtml, img, a,
// urlTransform de la branche `document`) se tient ici en lisant la source : retirer l'un d'eux fait échouer le test.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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

describe('câblage de la variante document de Markdown.tsx (lecture de la source)', () => {
  const stripComments = (text: string): string => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const source = stripComments(readFileSync(new URL('../web/src/components/Markdown.tsx', import.meta.url), 'utf8')).replace(/\r\n/g, '\n');

  /** Corps de `if (variant === 'document') { … }` : de l'accolade ouvrante à la première ligne `  }`. */
  const documentBranch = (): string => {
    const start = source.indexOf("if (variant === 'document') {");
    assert.ok(start >= 0, "la branche `variant === 'document'` existe");
    const end = source.indexOf('\n  }\n', start);
    assert.ok(end > start, 'la branche se referme');
    return source.slice(start, end);
  };

  /** Corps d'un composant fonction : de `function Nom(` à la première ligne `}`. */
  const functionBody = (name: string): string => {
    const start = source.indexOf(`function ${name}(`);
    assert.ok(start >= 0, `${name} existe`);
    return source.slice(start, source.indexOf('\n}\n', start));
  };

  it('la branche document passe skipHtml, la transformation d\'URL du module testé et la table de composants du document', () => {
    const branch = documentBranch();
    assert.match(branch, /<ReactMarkdown\b/);
    assert.match(branch, /\bskipHtml\b/, 'le HTML brut n\'est jamais interprété');
    assert.match(branch, /\burlTransform=\{documentUrlTransform\}/, 'javascript: et data: sont neutralisés');
    assert.match(branch, /\bcomponents=\{DOCUMENT_COMPONENTS\}/);
    assert.doesNotMatch(branch, /REPORT_COMPONENTS/);
  });

  it('la table de composants du document remplace img et a', () => {
    const table = /const DOCUMENT_COMPONENTS = \{([^}]*)\}/.exec(source);
    assert.ok(table, 'DOCUMENT_COMPONENTS est déclarée');
    assert.match(table[1] ?? '', /\bimg:\s*DocumentImage\b/, 'aucune image n\'est chargée');
    assert.match(table[1] ?? '', /\ba:\s*DocumentAnchor\b/, 'un lien relatif ne navigue pas');
  });

  it('DocumentImage ne rend jamais d\'élément img ; DocumentAnchor rend un texte hors des liens externes', () => {
    const image = functionBody('DocumentImage');
    assert.doesNotMatch(image, /<img\b/);
    assert.match(image, /documentImageText\(/);
    const anchor = functionBody('DocumentAnchor');
    assert.match(anchor, /isExternalHref\(href\)/);
    assert.match(anchor, /rel="noopener noreferrer"/);
    assert.match(anchor, /return <span>/);
  });

  it('aucun plugin ni attribut qui rendrait du HTML brut', () => {
    assert.doesNotMatch(source, /rehype-raw|rehypeRaw|dangerouslySetInnerHTML/);
  });

  it('la branche CR garde skipHtml', () => {
    const report = source.slice(source.indexOf('<div className="prose">'));
    assert.match(report, /\bskipHtml\b/);
  });
});
