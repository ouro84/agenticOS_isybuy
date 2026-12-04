// Jetons de hauteur de segment et de couche des menus (#101, D177) : une hauteur de 34 px ou un z-index de menu
// se lit dans tokens.css, pas en dur dans chaque feuille.

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, it } from 'node:test';

const WEB = join(import.meta.dirname, '..', 'web', 'src');

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
}
const cssFiles = walk(WEB).filter((f) => f.endsWith('.css'));
/** Sans commentaires, pour ne pas lire une valeur citée en prose. */
const bare = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, '');
const text = (name: string): string => bare(readFileSync(join(WEB, name), 'utf8'));
const rel = (f: string): string => relative(WEB, f).replace(/\\/g, '/');

/**
 * 34 px qui ne désignent PAS la hauteur d'un segment, d'un sélecteur ou d'un item de menu : ils restent littéraux.
 * Clé : fichier ; valeur : nombre d'occurrences admises. Tout nouveau 34 px en dur dans une feuille fait échouer le test.
 */
const LISTE_BLANCHE_34PX: Record<string, number> = {
  // Largeur de colonne du relevé (.history-releve__col : flex-basis et min-width), retouchée au lot 7.
  'history.css': 2,
  // Colonne de grille de la ligne de routine (--crow-cols, 5 déclarations) et de l'en-tête d'étape : largeur de colonne.
  'actions.css': 6,
  // Pictogramme de l'état calme de l'accueil (largeur et hauteur d'une icône, pas d'un contrôle).
  'home.css': 2,
  // Épingle du CR : position `bottom`.
  'run.css': 1,
  // Pastille de fil (.sgl) de la chronologie : avatar carré à largeur et hauteur.
  'subjects.css': 2,
  // Suivi post-livraison (#159) : pictogramme du verdict (taille de glyphe, largeur et hauteur), corps des chiffres de tête et du verdict en mobile, hauteur de la mini-courbe d'un geste. Aucun n'est un contrôle.
  'followup.css': 6,
};

describe('jetons de contrôle (D177)', () => {
  it('tokens.css déclare --control-height-seg et --z-menu', () => {
    const t = text('tokens.css');
    assert.match(t, /--control-height-seg:\s*2\.125rem\b/);
    assert.match(t, /--z-menu:\s*20\s*;/);
  });

  it('styles.css sans 34px ; history.css seulement la largeur de colonne du relevé', () => {
    assert.doesNotMatch(text('styles.css'), /\b34px\b/, 'styles.css : 34px en dur, lire var(--control-height-seg)');
    assert.match(text('history.css'), /\.history-releve__col\s*\{[^}]*flex:\s*1 0 34px;[^}]*min-width:\s*34px/);
  });

  it('chaque 34px restant figure dans la liste blanche, pas plus', () => {
    for (const f of cssFiles) {
      const n = (text(rel(f)).match(/\b34px\b/g) ?? []).length;
      assert.equal(n, LISTE_BLANCHE_34PX[rel(f)] ?? 0, `${rel(f)} : ${n} occurrence(s) de 34px, ${LISTE_BLANCHE_34PX[rel(f)] ?? 0} admise(s)`);
    }
  });

  it('les hauteurs de segment lisent le jeton', () => {
    assert.match(text('styles.css'), /\.seg__item\s*\{[^}]*height:\s*var\(--control-height-seg\)/);
    assert.match(text('history.css'), /\.hgroup \.seg__item\s*\{[^}]*height:\s*var\(--control-height-seg\)/);
    assert.match(text('actions.css'), /calc\(var\(--control-height-seg\)\s*\+\s*6px/);
  });

  it('aucun z-index: 20 en dur dans history.css ni subjects.css', () => {
    for (const f of ['history.css', 'subjects.css']) {
      assert.doesNotMatch(text(f), /z-index:\s*20\b/, `${f} : z-index: 20 en dur`);
      assert.match(text(f), /z-index:\s*var\(--z-menu\)/, `${f} : var(--z-menu) attendu`);
    }
  });
});

describe('couches (revue finale #101, point 7)', () => {
  it('--z-menu reste sous --z-header', () => {
    const t = text('tokens.css');
    const menu = Number(/--z-menu:\s*(\d+)\s*;/.exec(t)?.[1]);
    const header = Number(/--z-header:\s*(\d+)\s*;/.exec(t)?.[1]);
    assert.ok(Number.isFinite(menu) && Number.isFinite(header), 'jetons illisibles');
    assert.ok(menu < header, `--z-menu (${menu}) doit être sous --z-header (${header})`);
  });
});
