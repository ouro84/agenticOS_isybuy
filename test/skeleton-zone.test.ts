// Zone de squelette (#78, revues finales) : le repo ne rend pas de composants, on garde par le texte des sources les
// invariants qui ont cassé à l'écran (contenu monté deux fois, écart entre panneaux perdu, annonce lecteur d'écran).

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';

const WEB = join(import.meta.dirname, '..', 'web', 'src');
const read = (path: string): string => readFileSync(join(WEB, path), 'utf8');
const strip = (text: string): string => text.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');

describe('SkeletonZone : enveloppe stable', () => {
  const source = strip(read('components/Skeleton.tsx'));
  it('le contenu a toujours la même enveloppe : seule la classe change, jamais le type de l’élément autour de children', () => {
    assert.match(source, /<div className=\{cls\(innerClassName, faded && 'skeleton-fade'\)\}/);
    assert.ok(!/<div className="skeleton-fade">/.test(source), 'une enveloppe skeleton-fade qui apparaît monte le contenu deux fois');
  });
  it('la sortie du squelette se décide pendant le rendu, pas dans un effet', () => {
    assert.match(source, /if \(visible !== wasVisible\)/);
    assert.match(source, /fadesOnExit\(wasVisible, visible, reducedMotion\(\)\)/);
    assert.ok(!/useEffect\(\(\) => \{\s*if \(wasVisible/.test(source));
  });
  it('« Chargement … » porte role="status" hors du sous-arbre aria-busy', () => {
    const status = source.indexOf('role="status"');
    const busy = source.indexOf('aria-busy=');
    assert.ok(status > 0 && busy > status, 'role="status" doit précéder (et ne pas contenir) l’enveloppe aria-busy');
    assert.ok(!/<div[^>]*aria-busy[^>]*>[\s\S]*role="status"/.test(source.slice(busy)));
  });
  it('le squelette visible est masqué aux lecteurs d’écran (aria-hidden sur l’enveloppe)', () => {
    assert.match(source, /aria-hidden=\{visible \? 'true' : undefined\}/);
  });
});

describe('pile des panneaux de /sujets et de la page d’un sujet', () => {
  it('la zone et le gabarit portent la classe de pile (l’écart de la grille de page ne passe pas la zone)', () => {
    assert.match(read('components/SubjectView.tsx'), /<SkeletonZone.*innerClassName="subj-stack"/);
    assert.match(read('components/SubjectsView.tsx'), /<SkeletonZone.*innerClassName="subj-stack"/);
    assert.match(read('components/skeletons/ListSkeletons.tsx'), /className="subj-stack"/);
    const css = read('subjects.css').replace(/\/\*[\s\S]*?\*\//g, '');
    assert.match(css, /\.subj-stack\s*\{[^}]*display:\s*grid[^}]*gap:\s*var\(--space-gap\)/);
  });
});

describe('corrections des revues finales', () => {
  it('les lignes de la palette en squelette n’entrent pas dans la navigation cmdk', () => {
    assert.ok(!/cmdk-item/.test(read('components/skeletons/ListSkeletons.tsx')));
  });
  it('Actions : pas de squelette de la carte des passages ; la barre seulement sans vue', () => {
    const view = read('components/ActionsView.tsx');
    assert.ok(!/ActionsMapSkeleton/.test(view) && !/ActionsMapSkeleton/.test(read('components/skeletons/ListSkeletons.tsx')));
    assert.match(view, /skeleton && !view \? <ActionsBarSkeleton \/>/);
  });
  it('palette : pas de squelette hors ligne (D141)', () => {
    const source = read('components/CommandPalette.tsx');
    assert.match(source, /useLinkState\(\) === 'offline'/);
    assert.match(source, /useDelayedSkeleton\(\(actionsLoading \|\| runsFirstLoad \|\| subjectsLoading\) && !offline\)/);
  });
  it('l’espacement sous l’en-tête du panneau de commandes traverse la zone', () => {
    const css = read('actions.css').replace(/\/\*[\s\S]*?\*\//g, '');
    assert.match(css, /\.cmdpanel \.zone-head \+ \.skeleton-zone > div > \.arows__head\s*\{[^}]*margin-top:\s*0/);
  });
  it('l’aperçu n’a qu’un aria-busy : celui de la zone', () => {
    assert.ok(!/aria-busy/.test(read('components/DocumentPreview.tsx').replace(/aria-busy=\{busy/g, '')));
  });
});
