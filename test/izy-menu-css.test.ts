// Menu d'iZy à coins coupés (#101, D175) : coupe de 12 px dessinée comme les toasts, cadre sans overflow,
// en-tête fixe, seule la zone intérieure défile.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';

const WEB = join(import.meta.dirname, '..', 'web', 'src', 'izy');
const bare = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, '');
const css = bare(readFileSync(join(WEB, 'izy.css'), 'utf8').replaceAll('\r\n', '\n'));
const tsx = readFileSync(join(WEB, 'IzyMenu.tsx'), 'utf8');

/** Corps de la première règle dont le sélecteur est exactement `selector` (hors @media). */
function rule(selector: string): string {
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (m[1].trim() === selector) return m[2];
  }
  return '';
}
const menuSection = css.slice(css.indexOf('Menu : sous iZy'));

describe('menu d’iZy : cadre à coins coupés', () => {
  const frame = rule('.izy .izy-menu');
  it('le cadre déclare --cut et lit var(--z-menu)', () => {
    assert.match(frame, /--cut:\s*var\(--cut-m\)/);
    assert.match(frame, /z-index:\s*var\(--z-menu\)/);
  });
  it('le cadre n’a ni overflow, ni bordure CSS, ni fond propre', () => {
    assert.doesNotMatch(frame, /overflow/);
    assert.doesNotMatch(frame, /(^|[;\s])border:/);
    assert.doesNotMatch(frame, /(^|[;\s])background:/);
  });
  it('le cadre garde l’ombre « toast » et isole sa pile', () => {
    assert.match(frame, /filter:\s*var\(--shadow-toast\)/);
    assert.match(frame, /isolation:\s*isolate/);
  });
  it('::before et ::after dessinent la coupe (clip-path sur --cut)', () => {
    const both = rule('.izy .izy-menu::before,\n.izy .izy-menu::after');
    assert.match(both, /clip-path:\s*polygon\(var\(--cut\) 0, 100% 0, 100% calc\(100% - var\(--cut\)\), calc\(100% - var\(--cut\)\) 100%, 0 100%, 0 var\(--cut\)\)/);
    assert.match(both, /z-index:\s*-1/);
    assert.match(rule('.izy .izy-menu::before'), /background:\s*var\(--color-border-strong\)/);
    assert.match(rule('.izy .izy-menu::before'), /inset:\s*0/);
    assert.match(rule('.izy .izy-menu::after'), /inset:\s*var\(--border-width-control\)/);
    assert.match(rule('.izy .izy-menu::after'), /background:\s*var\(--color-surface\)/);
  });
  it('seule la zone intérieure défile', () => {
    assert.match(rule('.izy .izy-menu__scroll'), /overflow-y:\s*auto/);
    assert.match(rule('.izy .izy-menu__scroll'), /min-height:\s*0/);
    assert.match(rule('.izy .izy-menu__head'), /flex:\s*none/);
    assert.doesNotMatch(rule('.izy .izy-menu__head'), /overflow/);
  });
  it('aucune couleur en dur dans la section du menu', () => {
    assert.doesNotMatch(menuSection, /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(|\boklch\(/);
  });
});

describe('menu d’iZy : structure', () => {
  it('l’en-tête est hors de la zone qui défile', () => {
    const head = tsx.indexOf('className="izy-menu__head"');
    const scroll = tsx.indexOf('className="izy-menu__scroll"');
    assert.ok(head > 0 && scroll > head, 'en-tête puis zone défilante');
    assert.match(tsx, /<\/header>\s*<div className="izy-menu__scroll"/);
  });
  it('la zone défilante est atteignable au clavier et nommée', () => {
    assert.match(tsx, /className="izy-menu__scroll"[^>]*tabIndex=\{0\}/);
    assert.match(tsx, /className="izy-menu__scroll"[^>]*aria-label="Réglages d’iZy"/);
    assert.match(tsx, /className="izy-menu__scroll"[^>]*role="region"/);
  });
  it('le son, le thème (sorti de la barre haute, ADR-0058) et l’historique restent dans la zone défilante', () => {
    const from = tsx.indexOf('className="izy-menu__scroll"');
    assert.ok(from > 0, 'zone défilante présente');
    assert.match(tsx, /setTheme\(choice\)/);
    for (const marker of ['Tester le son', '>Thème<', 'Ce que j’ai dit', 'Tenue de Noël']) {
      assert.ok(tsx.lastIndexOf(marker) > from, `${marker} sous la zone défilante`);
    }
  });
  it('le focus d’ouverture et Échap sont conservés', () => {
    assert.match(tsx, /first\.current\?\.focus/);
    assert.match(tsx, /event\.key !== 'Escape'/);
  });
});
