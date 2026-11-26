// Squelette de la page d'un run (#78, ADR-0036, lot 6) : le gabarit n'invente aucune classe de mise en page, et la
// page passe par la zone de squelette.

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { RUN_EXTERNAL_CLASSES, RUN_TEMPLATES, RUN_UNSTYLED_CLASSES } from '../web/src/skeletons/runTemplates.ts';

const WEB = join(import.meta.dirname, '..', 'web', 'src');
const read = (rel: string): string => readFileSync(join(WEB, rel), 'utf8');
const css = readdirSync(WEB)
  .filter((f) => f.endsWith('.css'))
  .map((f) => read(f).replace(/\/\*[\s\S]*?\*\//g, ''))
  .join('\n');
const selectors = new Set([...css.matchAll(/\.([a-zA-Z][\w-]*)/g)].map((m) => m[1] as string));
const source = read('components/skeletons/RunSkeletons.tsx');

describe('gabarits de la page d’un run : classes de la vraie page', () => {
  for (const [id, { classes }] of Object.entries(RUN_TEMPLATES)) {
    it(`${id} : chaque classe existe comme sélecteur dans web/src/*.css`, () => {
      assert.ok(classes.length > 0);
      for (const name of classes) assert.ok(selectors.has(name), `${id} cite .${name}, absente du CSS`);
    });
  }

  it('RunSkeletons.tsx n’écrit que des classes déclarées (hors primitives skeleton*)', () => {
    const declared = new Set<string>([...Object.values(RUN_TEMPLATES).flatMap((t) => t.classes), ...RUN_EXTERNAL_CLASSES, ...RUN_UNSTYLED_CLASSES]);
    const used = [...source.matchAll(/className="([^"]+)"/g)].flatMap((m) => (m[1] as string).split(/\s+/));
    assert.ok(used.length > 0);
    for (const name of used) assert.ok(name === '' || name.startsWith('skeleton') || declared.has(name), `RunSkeletons.tsx écrit .${name}, absente de RUN_TEMPLATES`);
  });

  it('le gabarit est exporté', () => assert.match(source, /export function RunSkeleton\b/));

  it('les classes externes existent bien dans la feuille de la figure d’iZy', () => {
    const figure = read('izy/figure.css');
    for (const name of RUN_EXTERNAL_CLASSES) assert.ok(figure.includes(`.${name}`), `.${name} absente de izy/figure.css`);
  });
});

describe('RunDetailView : le texte « Chargement du run… » devient un squelette', () => {
  const view = read('components/RunDetailView.tsx');
  it('passe par SkeletonZone et isWaiting', () => {
    assert.match(view, /<SkeletonZone\b/);
    assert.match(view, /isWaiting\(/);
    assert.match(view, /<RunSkeleton\b/);
  });
  it('l’ancien texte a disparu', () => assert.ok(!view.includes('Chargement du run')));
});
