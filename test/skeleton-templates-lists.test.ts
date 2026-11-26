// Squelettes de chargement (#78, lot 3) : gabarits des écrans de liste (Actions, Historique, Sujets) et de la palette.
// Un gabarit ne doit pas dériver de la vraie page : chaque classe de mise en page qu'il reprend existe dans les CSS,
// et chaque écran du lot branche SkeletonZone / isWaiting à la place du texte « Chargement… ».

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { LIST_TEMPLATES } from '../web/src/skeletons/listTemplates.ts';

const WEB = join(import.meta.dirname, '..', 'web', 'src');
const read = (path: string): string => readFileSync(join(WEB, path), 'utf8');
const cssFiles = readdirSync(WEB).filter((name) => name.endsWith('.css'));
const css = cssFiles.map((name) => read(name).replace(/\/\*[\s\S]*?\*\//g, '')).join('\n');
const hasSelector = (cls: string): boolean => new RegExp(`\\.${cls}(?![\\w-])`).test(css);
const templates = read('components/skeletons/ListSkeletons.tsx');

describe('gabarits de liste (#78, lot 3)', () => {
  it('les gabarits attendus sont enregistrés', () => {
    for (const id of ['actions', 'actionsBar', 'actionsMap', 'history', 'subjects', 'palette']) {
      assert.ok(id in LIST_TEMPLATES, `gabarit « ${id} » absent`);
      assert.ok(LIST_TEMPLATES[id as keyof typeof LIST_TEMPLATES].classes.length > 0, `gabarit « ${id} » sans classe`);
    }
  });

  for (const [id, { classes }] of Object.entries(LIST_TEMPLATES)) {
    it(`${id} : chaque classe réutilisée existe dans les feuilles de style`, () => {
      for (const cls of classes) assert.ok(hasSelector(cls), `.${cls} (gabarit ${id}) n'existe dans aucun CSS de web/src`);
    });
    it(`${id} : chaque classe annoncée est posée par le gabarit`, () => {
      for (const cls of classes) assert.ok(templates.includes(cls), `${cls} annoncée pour ${id}, absente de ListSkeletons.tsx`);
    });
  }

  it('aucune couleur en dur dans le gabarit', () => {
    assert.ok(!/#[0-9a-f]{3,8}\b|rgb\(|oklch\(/i.test(templates), 'couleur en dur');
  });
});

describe('écrans branchés', () => {
  const screens: Array<[string, string]> = [
    ['components/ActionsView.tsx', 'Chargement des actions'],
    ['components/HistoryView.tsx', 'Chargement des runs'],
    ['components/SubjectsView.tsx', 'Chargement des sujets'],
  ];
  for (const [file, oldText] of screens) {
    it(`${file} : SkeletonZone et isWaiting remplacent le texte`, () => {
      const source = read(file);
      assert.ok(!source.includes(oldText), `« ${oldText} » est encore là`);
      assert.match(source, /<SkeletonZone/);
      assert.match(source, /isWaiting\(/);
    });
  }

  it('la palette garde « Recherche en cours… » pour les lecteurs d’écran et masque le texte quand le squelette paraît', () => {
    const source = read('components/CommandPalette.tsx');
    assert.match(source, /Recherche en cours…/);
    assert.match(source, /useDelayedSkeleton\(/);
    assert.match(source, /PaletteSkeletonGroup/);
  });
});
