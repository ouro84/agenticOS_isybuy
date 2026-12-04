// Bloc « à copier » (#164) : reconnaissance par react-markdown (`pre` > `code.language-copier`), texte exact, bouton
// accessible, absence sur les autres blocs, retour du presse-papiers. Rendu par `react-dom/server` (les .tsx ne se chargent
// pas sous `node --test`, `copierBlock.ts` si) ; le câblage de `Markdown.tsx` se lit dans la source.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { CopierAwarePre, copierText, copyFeedback, copyToClipboard } from '../web/src/copierBlock.ts';

const render = (source: string): string =>
  renderToStaticMarkup(createElement(ReactMarkdown, { remarkPlugins: [remarkGfm], skipHtml: true, components: { pre: CopierAwarePre } }, source));

describe('bloc copier rendu par react-markdown', () => {
  it('un bloc ```copier porte un bouton Copier, un statut et le texte lisible', () => {
    const html = render('Avant\n\n```copier\nBonjour,\n\nVoici la réponse.\n```\n\nAprès');
    assert.match(html, /<div class="copier">/);
    assert.match(html, /<button type="button" class="btn copier__button">Copier<\/button>/);
    assert.match(html, /role="status"/);
    assert.match(html, /<pre class="copier__text" tabindex="0" aria-label="Texte à copier">Bonjour,\n\nVoici la réponse\.<\/pre>/);
    assert.doesNotMatch(html, /<code/);
  });

  it('un autre langage, ou aucun, reste un bloc de code sans bouton', () => {
    for (const fence of ['```js\nlet a = 1;\n```', '```\nbrut\n```', '```copiers\nx\n```']) {
      const html = render(fence);
      assert.doesNotMatch(html, /button/, fence);
      assert.match(html, /<pre><code/, fence);
    }
  });

  it('le HTML du texte reste du texte, jamais interprété', () => {
    const html = render('```copier\n<img src=x onerror=alert(1)> <b>gras</b>\n```');
    assert.doesNotMatch(html, /<img/);
    assert.doesNotMatch(html, /<b>/);
    assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt; &lt;b&gt;gras&lt;\/b&gt;/);
  });

  it('un lien Markdown hors du bloc reste un lien', () => {
    const html = render('```copier\ntexte\n```\n\n[Répondre](https://exemple.test/x)');
    assert.match(html, /<a href="https:\/\/exemple\.test\/x">Répondre<\/a>/);
  });
});

describe('copierText', () => {
  const pre = (classes: unknown, value: string, tagName = 'pre') => ({
    type: 'element', tagName,
    children: [{ type: 'element', tagName: 'code', properties: { className: classes }, children: [{ type: 'text', value }] }],
  });

  it('retire un seul saut de ligne final, garde le reste exact', () => {
    assert.equal(copierText(pre(['language-copier'], 'a\n\nb\n\n')), 'a\n\nb\n');
    assert.equal(copierText(pre(['language-copier'], 'a\nb\n')), 'a\nb');
    assert.equal(copierText(pre(['language-copier'], '  espaces  \n')), '  espaces  ');
  });

  it('null pour tout ce qui n\'est pas un bloc copier', () => {
    assert.equal(copierText(pre(['language-js'], 'x\n')), null);
    assert.equal(copierText(pre(undefined, 'x\n')), null);
    assert.equal(copierText(pre('language-copier', 'x\n')), null);
    assert.equal(copierText(pre(['language-copier'], 'x\n', 'div')), null);
    assert.equal(copierText(undefined), null);
    assert.equal(copierText({ tagName: 'pre', children: [] }), null);
  });
});

describe('copyToClipboard', () => {
  it('écrit exactement le texte et rend ok', async () => {
    const written: string[] = [];
    assert.equal(await copyToClipboard('a\nb', { writeText: async (text) => void written.push(text) }), 'ok');
    assert.deepEqual(written, ['a\nb']);
  });

  it('refus du presse-papiers ou absence : failed, sans lever', async () => {
    assert.equal(await copyToClipboard('x', { writeText: async () => { throw new Error('refusé'); } }), 'failed');
    assert.equal(await copyToClipboard('x', undefined), 'failed');
  });

  it('retours affichés', () => {
    assert.equal(copyFeedback('idle'), '');
    assert.equal(copyFeedback('ok'), 'Copié');
    assert.match(copyFeedback('failed'), /refusée/);
  });
});

describe('câblage de Markdown.tsx', () => {
  const source = readFileSync(join(import.meta.dirname, '..', 'web', 'src', 'components', 'Markdown.tsx'), 'utf8');
  it('les deux variantes (CR et document) rendent `pre` par CopierAwarePre', () => {
    assert.match(source, /REPORT_COMPONENTS = \{[^}]*pre: CopierAwarePre/);
    assert.match(source, /DOCUMENT_COMPONENTS = \{[^}]*pre: CopierAwarePre/);
    assert.doesNotMatch(source, /dangerouslySetInnerHTML/);
  });
});
