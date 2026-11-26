// Squelettes de chargement (#78) : SkeletonWrap passe à la ligne comme le vrai texte (une barre par ligne), et les
// sous-titres, comptes et voyants gardent un squelette en ligne au premier chargement.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { wrapText } from '../web/src/skeletons/wrapText.ts';

const WEB = join(import.meta.dirname, '..', 'web', 'src');
const read = (path: string): string => readFileSync(join(WEB, path), 'utf8');
const textOf = wrapText;

describe('SkeletonWrap', () => {
  it('rend exactement `chars` caractères', () => {
    for (const chars of [9, 26, 60, 140]) assert.equal(textOf(chars).length, chars);
  });

  it('contient des espaces ordinaires (points de coupure) et aucune espace insécable', () => {
    const text = textOf(60);
    assert.ok(/ /.test(text), 'aucun point de coupure : une seule barre');
    assert.ok(!/ /.test(text), 'espace insécable : le texte ne passe pas à la ligne');
    assert.ok(!/ {2}/.test(text), 'espaces consécutives : elles se replient');
    assert.ok(!/^ | $/.test(text), 'espace en bord de texte');
  });

  it('est utilisé par SkeletonWrap', () => {
    const src = read('components/Skeleton.tsx');
    assert.ok(src.includes('wrapText(chars)'));
    assert.ok(!/\.repeat\(chars\)/.test(src));
  });
});

describe('local `Words` retiré', () => {
  it('ListSkeletons utilise SkeletonWrap', () => {
    const src = read('components/skeletons/ListSkeletons.tsx');
    assert.ok(!/function Words/.test(src));
    assert.ok(/SkeletonWrap/.test(src));
  });
});

describe('sous-titres et comptes en squelette', () => {
  it('Historique : sous-titre et tuiles', () => {
    const src = read('components/HistoryView.tsx');
    assert.ok(/useDelayedSkeleton\(waiting\)/.test(src));
    assert.ok(/history-head__sub/.test(src) && /SkeletonLine/.test(src));
    assert.ok(/data-counts-loading/.test(src));
  });
  it('Sujets : sous-titre', () => {
    const src = read('components/SubjectsView.tsx');
    assert.ok(/useDelayedSkeleton\(waiting\)/.test(src) && /SkeletonLine/.test(src));
  });
  it('Annonciateur : chiffres des voyants', () => {
    const src = read('components/HomeAnnunciator.tsx');
    assert.ok(/SkeletonLine/.test(src) && /useDelayedSkeleton/.test(src));
  });
  it('tokens.css renvoie à l’ADR-0036', () => {
    assert.match(read('tokens.css'), /Mouvement[^\n]*ADR-0036/);
  });
});
