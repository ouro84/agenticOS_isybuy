// Squelette de l'écran « À décider » (#41, ADR-0036) : le gabarit reprend les vraies classes de decide.css, et
// decide.css respecte les règles des feuilles de style (aucune couleur en dur, aucune boucle infinie).

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { DECIDE_SKELETON_TITLES, DECIDE_TEMPLATES } from '../web/src/skeletons/decideTemplates.ts';

const WEB = join(import.meta.dirname, '..', 'web', 'src');
const read = (path: string): string => readFileSync(join(WEB, path), 'utf8');
const bare = (text: string): string => text.replace(/\/\*[\s\S]*?\*\//g, '');
const css = readdirSync(WEB)
  .filter((name) => name.endsWith('.css'))
  .map((name) => bare(read(name)))
  .join('\n');
const hasSelector = (cls: string): boolean => new RegExp(String.raw`\.${cls}(?![\w-])`).test(css);
const template = read('components/skeletons/DecideSkeletons.tsx');
const decideCss = bare(read('decide.css'));

describe('gabarit de la file à décider (#41)', () => {
  for (const [id, { classes }] of Object.entries(DECIDE_TEMPLATES)) {
    it(`${id} : chaque classe réutilisée existe dans les feuilles de style`, () => {
      assert.ok(classes.length > 0, `gabarit « ${id} » sans classe`);
      for (const cls of classes) assert.ok(hasSelector(cls), `.${cls} (gabarit ${id}) n'existe dans aucun CSS de web/src`);
    });
    it(`${id} : chaque classe annoncée est posée par le gabarit`, () => {
      for (const cls of classes) assert.ok(template.includes(cls), `${cls} annoncée pour ${id}, absente de DecideSkeletons.tsx`);
    });
  }

  it('les classes propres à la file viennent de decide.css', () => {
    for (const cls of ['dq', 'dgroup', 'dgroup__head', 'ditem', 'drow', 'drow__head', 'dbox__wrap']) {
      assert.match(decideCss, new RegExp(String.raw`\.${cls}(?![\w-])`), `.${cls} absente de decide.css`);
    }
  });

  it('les titres de groupe sont écrits en dur, dans l’ordre de la file', () => {
    assert.deepEqual([...DECIDE_SKELETON_TITLES], ['Questions', 'Propositions', 'Révisions à valider', 'Recettes']);
    for (const title of DECIDE_SKELETON_TITLES) assert.ok(template.includes(title), `titre « ${title} » absent du gabarit`);
  });

  it('aucune couleur en dur dans le gabarit', () => {
    assert.ok(!/#[0-9a-f]{3,8}\b|rgb\(|oklch\(/i.test(template), 'couleur en dur');
  });

  it('l’écran branche SkeletonZone et isWaiting à la place d’une phrase', () => {
    const view = read('components/DecideView.tsx');
    assert.match(view, /<SkeletonZone/);
    assert.match(view, /isWaiting\(/);
    assert.ok(!view.includes('Chargement de la file'), 'phrase de chargement en dur');
  });
});

describe('squelette à deux volets (#41, revue finale)', () => {
  it('le gabarit reprend la grille et le volet factice : la liste ne saute pas en deux colonnes à l’arrivée des données', () => {
    assert.match(template, /decide__grid/);
    assert.match(template, /decide__pane/);
    assert.ok(DECIDE_TEMPLATES.page.classes.includes('decide__grid'));
    assert.ok(DECIDE_TEMPLATES.page.classes.includes('decide__pane'));
  });
});

describe('decide.css (#41)', () => {
  it('aucune couleur en dur : les jetons de tokens.css seulement', () => {
    assert.ok(!/#[0-9a-f]{3,8}\b/i.test(decideCss), 'couleur hexadécimale');
    assert.ok(!/\brgba?\(|\bhsla?\(/i.test(decideCss), 'couleur rgb ou hsl');
    // oklch() n'est permis que dans un color-mix qui mélange des jetons : jamais une valeur nue.
    assert.ok(!/(?<!in )\boklch\(\s*[\d.]/i.test(decideCss), 'couleur oklch en dur');
  });

  it('aucune boucle infinie (réservée à .skeleton, ADR-0036)', () => {
    assert.ok(!/\binfinite\b/.test(decideCss), '`infinite` dans decide.css');
  });

  it('mouvement réduit : les transitions de la file se coupent', () => {
    assert.match(decideCss, /@media \(prefers-reduced-motion: reduce\)/);
  });

  it('cibles de 44 px sous 820 px', () => {
    // 44 px = le jeton --touch (tokens.css), pas un littéral.
    assert.match(decideCss, /@media \(max-width: 819\.98px\)[\s\S]*var\(--touch\)/);
  });
});
