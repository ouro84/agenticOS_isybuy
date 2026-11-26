// Squelettes du lot 5 (#78, ADR-0036) : sujet, formulaire, aperçu, étapes, transcript. Le repo ne rend pas de
// composants : on compare les classes des gabarits au CSS et on teste les fonctions pures.

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { DETAIL_TEMPLATES, TRANSCRIPT_LINES, UNSTYLED_CLASSES, showsRunLink, transcriptWidth, waitingLocal } from '../web/src/skeletons/detailTemplates.ts';
import type { DetailTemplateId } from '../web/src/skeletons/detailTemplates.ts';

const WEB = join(import.meta.dirname, '..', 'web', 'src');
const read = (f: string): string => readFileSync(f, 'utf8');
const css = readdirSync(WEB)
  .filter((f) => f.endsWith('.css'))
  .map((f) => read(join(WEB, f)).replace(/\/\*[\s\S]*?\*\//g, ''))
  .join('\n');
const selectors = new Set([...css.matchAll(/\.([a-zA-Z][\w-]*)/g)].map((m) => m[1] as string));
const source = read(join(WEB, 'components', 'skeletons', 'DetailSkeletons.tsx'));

describe('gabarits de détail : classes de la vraie page (ADR-0036)', () => {
  for (const [id, { classes }] of Object.entries(DETAIL_TEMPLATES)) {
    it(`${id} : chaque classe existe comme sélecteur dans web/src/*.css`, () => {
      assert.ok(classes.length > 0);
      for (const name of classes) assert.ok(selectors.has(name), `${id} cite .${name}, absente du CSS`);
    });
  }

  it('DetailSkeletons.tsx n’écrit que des classes déclarées (hors primitives skeleton*)', () => {
    const declared = new Set([...Object.values(DETAIL_TEMPLATES).flatMap((t) => t.classes), ...UNSTYLED_CLASSES]);
    for (const m of source.matchAll(/className="([^"]+)"/g)) {
      for (const name of (m[1] as string).split(/\s+/)) {
        if (name.startsWith('skeleton') || name === '') continue;
        assert.ok(declared.has(name), `DetailSkeletons.tsx écrit .${name}, absente de DETAIL_TEMPLATES`);
      }
    }
  });

  it('les cinq gabarits sont enregistrés et exportés', () => {
    const ids: DetailTemplateId[] = ['subject', 'form', 'preview', 'steps', 'transcript'];
    for (const id of ids) assert.ok(id in DETAIL_TEMPLATES);
    for (const name of ['SubjectSkeleton', 'FormSkeleton', 'PreviewSkeleton', 'StepsSkeleton', 'TranscriptSkeleton']) {
      assert.match(source, new RegExp(`export function ${name}\\b`));
    }
  });

  it('le transcript et l’aperçu squelettes ne dépassent pas la hauteur visible (overflow masqué)', () => {
    assert.match(css, /\.transcript--sk\s*\{[^}]*overflow:\s*hidden/);
    assert.match(css, /\.preview__body\[aria-busy=['"]true['"]\]\s*\{[^}]*overflow:\s*hidden/);
  });

  it('largeurs du transcript : 40 lignes, la quatrième de chaque série plus longue', () => {
    assert.equal(TRANSCRIPT_LINES, 40);
    assert.equal(transcriptWidth(3), 92);
    assert.equal(transcriptWidth(0), 62);
    for (let i = 0; i < TRANSCRIPT_LINES; i++) assert.ok(transcriptWidth(i) > 0 && transcriptWidth(i) <= 92);
  });
});

describe('états locaux (aperçu, transcript, étapes) : waiting = chargement en cours', () => {
  it('loading attend, le reste non', () => {
    assert.equal(waitingLocal(true), true);
    assert.equal(waitingLocal(false), false);
  });
  it('hors ligne : pas de squelette (D141)', () => {
    assert.equal(waitingLocal(true, 'offline'), false);
    assert.equal(waitingLocal(true, 'connecting'), true);
  });
});

describe('aperçu d’un fichier : lien « Ouvrir le run du … »', () => {
  it('masqué sur la page de ce même run', () => {
    assert.equal(showsRunLink('r1', { name: 'run', id: 'r1' }), false);
  });
  it('affiché sur la page d’un autre run, d’un sujet, ou ailleurs', () => {
    assert.equal(showsRunLink('r1', { name: 'run', id: 'r2' }), true);
    assert.equal(showsRunLink('r1', { name: 'subject', id: 'r1' }), true);
    assert.equal(showsRunLink('r1', { name: 'home' }), true);
  });
});
