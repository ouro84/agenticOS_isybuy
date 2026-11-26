// Squelettes de chargement (#78, D138, D171, D172, ADR-0036) : la boucle infinie n'existe que sur le squelette.

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';

const WEB = join(import.meta.dirname, '..', 'web', 'src');

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
}
const files = walk(WEB);
const read = (f: string): string => readFileSync(f, 'utf8');
/** Sans commentaires, pour ne pas lire une règle citée en prose. */
const bare = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, '');
const tokens = bare(read(join(WEB, 'tokens.css')));
const css = bare(read(join(WEB, 'skeleton.css')));

describe('boucle infinie (D138, ADR-0036)', () => {
  it('`infinite` ne figure que dans skeleton.css, sur la classe .skeleton', () => {
    for (const f of files.filter((p) => p.endsWith('.css'))) {
      const text = bare(read(f));
      if (!/\binfinite\b/.test(text)) continue;
      assert.ok(f.endsWith('skeleton.css'), `${f} boucle à l'infini : réservé au squelette`);
      for (const m of text.matchAll(/([^{}]+)\{([^{}]*\binfinite\b[^{}]*)\}/g)) {
        assert.equal(m[1].trim(), '.skeleton', `sélecteur « ${m[1].trim()} » boucle à l'infini`);
      }
    }
  });

  it('aucune boucle infinie en TypeScript ou TSX (animations, WAAPI, style en ligne)', () => {
    for (const f of files.filter((p) => /\.tsx?$/.test(p))) {
      const text = read(f).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
      assert.ok(!/\binfinite\b/i.test(text), `${f} contient « infinite »`);
      assert.ok(!/iterations\s*:\s*(Infinity|Number\.POSITIVE_INFINITY)/.test(text), `${f} boucle à l'infini`);
    }
  });
});

describe('skeleton.css', () => {
  it('pulsation A (D171) : opacité 1 puis 0,55 sur 1,8 s, ease-in-out', () => {
    assert.match(css, /\.skeleton\s*\{[^}]*animation:\s*skeleton-pulse\s+var\(--skeleton-pulse-ms\)\s+ease-in-out\s+infinite/);
    assert.match(tokens, /--skeleton-pulse-ms:\s*1800ms/);
    assert.match(tokens, /--skeleton-low:\s*0\.55/);
  });

  it('teinte T2 (D172) : --color-border', () => {
    assert.match(tokens, /--skeleton-bg:\s*var\(--color-border\)/);
  });

  it('mouvement réduit : animation none sur .skeleton, et pas de fondu', () => {
    const block = css.match(/@media \(prefers-reduced-motion: reduce\)\s*\{([\s\S]*?)\n\}/);
    assert.ok(block, 'bloc prefers-reduced-motion absent');
    assert.match(block[1], /\.skeleton\s*\{[^}]*animation:\s*none/);
    assert.match(block[1], /\.skeleton-fade[^{]*\{[^}]*animation:\s*none/);
  });

  it('fondu croisé de 200 ms par --motion-base (D143)', () => {
    assert.match(css, /\.skeleton-fade[^{]*\{[^}]*var\(--motion-base\)/);
  });

  it('plaques foncées : encre de la plaque sur .bay__head et la plaque de lancement', () => {
    assert.match(css, /\.bay__head[^{]*\{[^}]*--skeleton-bg:[^;]*--color-on-plate/);
    assert.match(css, /\.ordre__plate[^{]*\{[^}]*--skeleton-bg:[^;]*--color-on-plate/);
  });

  it('aucune couleur en dur', () => {
    assert.ok(!/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(|oklch\(|oklab\(|\blab\(|\blch\(/i.test(css));
  });

  it('les primitives existent : ligne, ligne qui passe à la ligne, bloc, pastille, cercle', () => {
    for (const c of ['.skeleton-line', '.skeleton-line--wrap', '.skeleton-block', '.skeleton-pill', '.skeleton-circle']) {
      assert.ok(css.includes(c), `${c} manquant`);
    }
  });

  it('la pastille s’aligne sur .badge : mêmes jetons de plaque et de pictogramme', () => {
    const pill = css.match(/\.skeleton-pill\s*\{[^}]*\}/)?.[0] ?? '';
    assert.match(pill, /var\(--plate-height\)/);
    assert.match(css, /\.skeleton-pill::before\s*\{[^}]*var\(--glyph-size\)/);
  });
});
