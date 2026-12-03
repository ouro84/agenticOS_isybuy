// Lot 4 de #101 (D180, D206) : cibles tactiles de 44 px du bandeau d'un sujet et de l'encadré de santé, barre haute à 375 px.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';

const WEB = join(import.meta.dirname, '..', 'web', 'src');
const read = (rel: string): string => readFileSync(join(WEB, rel), 'utf8');
/** Sans commentaires, pour ne pas lire une règle citée en prose. */
const bare = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, '');

/** Corps des blocs `@media <condition> { … }` dont la condition est exactement `condition` (accolades équilibrées). */
function mediaBodies(css: string, condition: string): string[] {
  const out: string[] = [];
  const head = `@media ${condition}`;
  let from = 0;
  for (;;) {
    const at = css.indexOf(head, from);
    if (at < 0) return out;
    const open = css.indexOf('{', at);
    let depth = 1;
    let i = open + 1;
    while (i < css.length && depth > 0) {
      if (css[i] === '{') depth++;
      else if (css[i] === '}') depth--;
      i++;
    }
    out.push(css.slice(open + 1, i - 1));
    from = i;
  }
}

/** Sélecteurs dont la règle déclare `min-height: var(--touch)` dans `body`. */
function touchSelectors(body: string): string[] {
  const sel: string[] = [];
  for (const m of body.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (/min-height:\s*var\(--touch\)/.test(m[2])) sel.push(...m[1].split(',').map((s) => s.trim()));
  }
  return sel;
}

const COARSE = '(max-width: 820px), (pointer: coarse)';

describe('cibles de 44 px du bandeau d\'un sujet (D180)', () => {
  const css = bare(read('subjects.css'));
  it('les liens du bandeau gagnent 44 px sous 820 px ou au pointeur grossier', () => {
    const sels = mediaBodies(css, COARSE).flatMap(touchSelectors);
    assert.ok(sels.includes('.subj-chips a.subj-chiplink'), `sélecteurs : ${sels.join(' | ')}`);
  });
  it('le bandeau ne dépend plus du seuil de 560 px', () => {
    const sels = mediaBodies(css, '(max-width: 560px), (pointer: coarse)').flatMap(touchSelectors);
    assert.ok(!sels.includes('.subj-chips a.subj-chiplink'));
  });
});

describe('cibles de 44 px de l\'encadré de santé (D180)', () => {
  it('le bouton « Relire » gagne 44 px sous 820 px ou au pointeur grossier', () => {
    const sels = mediaBodies(bare(read('registry.css')), COARSE).flatMap(touchSelectors);
    assert.ok(sels.includes('.health__retry'), `sélecteurs : ${sels.join(' | ')}`);
    assert.match(read('components/ServerIssues.tsx'), /health__retry[\s\S]{0,80}Relire/);
  });
});

describe('barre haute à 375 px (D206)', () => {
  const css = bare(read('styles.css'));
  it('sous 560 px, le bouton son sort de la barre', () => {
    const body = mediaBodies(css, '(max-width: 560px)').join('\n');
    assert.match(body, /\.topbar__sound\s*\{[^}]*display:\s*none/);
    assert.match(read('components/Header.tsx'), /className="btn btn--sm btn--icon topbar__sound"/);
  });
  it('la gouttière droite reste celle de --gutter, plancher de 16 px', () => {
    assert.match(css, /\.topbar__inner\s*\{[^}]*padding:\s*0 var\(--gutter\)/);
    assert.match(bare(read('tokens.css')), /--gutter:\s*clamp\(16px,/);
    const body = mediaBodies(css, '(max-width: 560px)').join('\n');
    assert.ok(!/\.topbar__inner\s*\{[^}]*padding/.test(body), 'rien ne rogne la gouttière sous 560 px');
  });
  it('sous 560 px, l\'onglet « Run en direct » sort de la barre (D225) : six onglets débordaient de 11 px', () => {
    const body = mediaBodies(css, '(max-width: 560px)').join('\n');
    const hidden = /\.nav__run\s*\{[^}]*display:\s*none/;
    assert.match(body, hidden);
    assert.match(read('components/Header.tsx'), /className="nav__link nav__run"/);
    assert.ok(!hidden.test(css.replace(body, '')), 'masqué sous 560 px seulement');
  });
  it('le son reste atteignable par le menu d\'iZy et la palette', () => {
    assert.match(read('izy/IzyMenu.tsx'), /setSound\(/);
    assert.match(read('palette.ts'), /cmd:son/);
  });
});

describe('rien d\'autre ne gagne 44 px (la ligne d\'Historique garde sa hauteur)', () => {
  it('history.css ne déclare pas de min-height: var(--touch) sur la ligne d\'Historique', () => {
    const css = bare(read('history.css'));
    for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (/min-height:\s*var\(--touch\)/.test(m[2])) assert.ok(!/history-row(?!__)\s*$|history-row__main/.test(m[1].trim()), m[1].trim());
    }
  });
});

describe('barre haute : seuils des onglets en pictogrammes (#41, mesures au navigateur)', () => {
  const css = bare(read('styles.css'));
  const iconOnly = (body: string): boolean => /\.nav__text\s*\{[^}]*clip-path:\s*inset\(50%\)/.test(body);

  it('pictogrammes seuls au palier 4 de resserrement, au-dessus de 880 px (#158 : plus de seuil fixe à 1429 px)', () => {
    const bodies = mediaBodies(css, '(width > 880px)');
    assert.ok(bodies.some((b) => /\.topbar__inner--fit4 \.nav__text\s*\{[^}]*clip-path:\s*inset\(50%\)/.test(b)));
    assert.deepEqual(mediaBodies(css, '(min-width: 881px) and (max-width: 1429px)'), []);
  });
  it('pictogrammes seuls de 561 à 700 px, pictogramme affiché malgré la règle ≤ 880 px', () => {
    const bodies = mediaBodies(css, '(min-width: 561px) and (max-width: 700px)');
    assert.equal(bodies.length, 1);
    assert.ok(iconOnly(bodies[0]));
    assert.match(bodies[0], /\.nav__link \.icon\s*\{[^}]*display:\s*block/);
    assert.ok(css.indexOf('(min-width: 561px) and (max-width: 700px)') > css.indexOf('@media (max-width: 880px)'), 'doit suivre la règle ≤ 880 px');
  });
  it('compteurs masqués au palier 6, le dernier, au-dessus de 880 px, et toujours sous 881 px (#158)', () => {
    assert.ok(mediaBodies(css, '(width > 880px)').some((b) => /\.topbar__inner--fit6 \.topbar__counters\s*\{[^}]*display:\s*none/.test(b)));
    assert.ok(mediaBodies(css, '(max-width: 880px)').some((b) => /\.topbar__counters,[^{]*\{[^}]*display:\s*none/.test(b)));
    assert.deepEqual(mediaBodies(css, '(max-width: 1120px)'), []);
  });
});
