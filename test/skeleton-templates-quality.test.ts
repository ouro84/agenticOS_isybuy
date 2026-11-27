// Squelette de l'écran Qualité (#42, lot 5, ADR-0036) : le gabarit `quality` reprend les vraies classes de l'écran.
// Même contrat que test/skeleton-templates-lists.test.ts : chaque classe annoncée existe dans un CSS de web/src et est
// posée par le gabarit ; aucune couleur en dur dans le gabarit ni dans quality.css (jetons `var(--…)` seulement).

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { QUALITY_TEMPLATES } from '../web/src/skeletons/qualityTemplates.ts';

const WEB = join(import.meta.dirname, '..', 'web', 'src');
const read = (path: string): string => readFileSync(join(WEB, path), 'utf8');
const stripComments = (text: string): string => text.replace(/\/\*[\s\S]*?\*\//g, '');
const css = readdirSync(WEB)
  .filter((name) => name.endsWith('.css'))
  .map((name) => stripComments(read(name)))
  .join('\n');
const hasSelector = (cls: string): boolean => new RegExp(`\\.${cls}(?![\\w-])`).test(css);
const template = read('components/skeletons/QualitySkeletons.tsx');
const HARD_COLOR = /#[0-9a-f]{3,8}\b|\brgba?\(|\bhsla?\(|\boklch\(|\boklab\(|\blab\(|\blch\(/i;

describe('gabarit de l’écran Qualité (#42, lot 5)', () => {
  it('le gabarit « quality » est enregistré avec des classes', () => {
    assert.ok('quality' in QUALITY_TEMPLATES, 'gabarit « quality » absent');
    assert.ok(QUALITY_TEMPLATES.quality.classes.length > 0, 'gabarit « quality » sans classe');
  });

  for (const [id, { classes }] of Object.entries(QUALITY_TEMPLATES)) {
    it(`${id} : chaque classe réutilisée existe dans les feuilles de style`, () => {
      for (const cls of classes) assert.ok(hasSelector(cls), `.${cls} (gabarit ${id}) n'existe dans aucun CSS de web/src`);
    });
    it(`${id} : chaque classe annoncée est posée par le gabarit`, () => {
      for (const cls of classes) assert.ok(template.includes(cls), `${cls} annoncée pour ${id}, absente de QualitySkeletons.tsx`);
    });
  }

  it('aucune couleur en dur dans le gabarit', () => {
    assert.ok(!HARD_COLOR.test(template), 'couleur en dur dans QualitySkeletons.tsx');
  });

  it('aucune couleur en dur dans quality.css (jetons var(--…) seulement)', () => {
    assert.ok(!HARD_COLOR.test(stripComments(read('quality.css'))), 'couleur en dur dans quality.css');
  });

  it('les titres, la bascule et les en-têtes restent écrits dans le gabarit', () => {
    for (const text of ['Aujourd’hui et cette semaine', 'Par action', 'Période', 'Décisions', 'Tel quel', 'Retouché', 'Rejeté', 'Motifs de rejet', 'D’affilée']) {
      assert.ok(template.includes(text), `« ${text} » absent du gabarit`);
    }
  });

  it('quality.css respecte le mouvement réduit', () => {
    assert.match(read('quality.css'), /prefers-reduced-motion:\s*reduce/);
  });
});
