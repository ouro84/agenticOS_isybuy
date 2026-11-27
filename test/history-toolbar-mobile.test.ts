/// <reference lib="dom" />
// Ces tests importent du code de web/src, écrit pour le navigateur : la directive donne au `tsc` racine (sans lib DOM) les types qu’il attend.
// Barre d’outils de l’Historique sous 820 px (#101, lot 8, D204) : recherche visible, bouton « Filtres (n) » qui ouvre un
// panneau, puces des filtres actifs. Au-delà de 820 px rien ne change.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import type { ActionRef, RunsSubjectRef } from '../web/src/api.ts';
import { EMPTY_FILTERS, parseFilters, periodPatch } from '../web/src/filters.ts';
import { activeFilterChips, activeFilterCount, clearFilterPatch, menuTakesEscape } from '../web/src/historyToolbar.ts';

const WEB = join(import.meta.dirname, '..', 'web', 'src');
const read = (name: string): string => readFileSync(join(WEB, name), 'utf8');
/** Sans commentaires, pour ne pas lire une règle citée en prose. */
const bare = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, '');

const subjects: RunsSubjectRef[] = [{ id: 'refonte-panier', title: 'Refonte du panier', status: 'actif' }];
const actions = [{ id: 'brief', label: 'Brief du matin' }] as ActionRef[];
const context = { subjects, actions };

describe('activeFilterCount (D204)', () => {
  it('aucun filtre : zéro', () => {
    assert.equal(activeFilterCount(EMPTY_FILTERS), 0);
  });

  it('la recherche, les tuiles de groupe et le détail de statut ne comptent pas', () => {
    assert.equal(activeFilterCount({ ...EMPTY_FILTERS, q: 'brief', groups: ['pannes'] as never, status: ['PANNE'] }), 0);
  });

  it('une période compte pour un, quelle que soit sa forme', () => {
    assert.equal(activeFilterCount({ ...EMPTY_FILTERS, ...periodPatch('24h') }), 1);
    assert.equal(activeFilterCount({ ...EMPTY_FILTERS, ...periodPatch('7d') }), 1);
    assert.equal(activeFilterCount({ ...EMPTY_FILTERS, from: '2026-11-01', to: '2026-11-20' }), 1);
    assert.equal(activeFilterCount({ ...EMPTY_FILTERS, to: '2026-11-20' }), 1);
  });

  it('sujet, fournisseur, action et non lus comptent chacun pour un', () => {
    assert.equal(activeFilterCount({ ...EMPTY_FILTERS, subject: 'refonte-panier' }), 1);
    assert.equal(activeFilterCount({ ...EMPTY_FILTERS, provider: 'AgentPO' }), 1);
    assert.equal(activeFilterCount({ ...EMPTY_FILTERS, action: 'brief' }), 1);
    assert.equal(activeFilterCount({ ...EMPTY_FILTERS, unread: true }), 1);
    assert.equal(activeFilterCount({ ...EMPTY_FILTERS, ...periodPatch('30d'), subject: 's', provider: 'p', action: 'a', unread: true }), 5);
  });
});

describe('puces des filtres actifs', () => {
  it('une puce par filtre compté, dans l’ordre du panneau', () => {
    const form = parseFilters('?subject=refonte-panier&unread=1&provider=AgentPO&action=brief&period=24h');
    const chips = activeFilterChips(form, context);
    assert.deepEqual(
      chips.map((chip) => chip.key),
      ['period', 'subject', 'provider', 'action', 'unread'],
    );
    assert.equal(chips.length, activeFilterCount(form), 'le compte du bouton et les puces disent la même chose');
  });

  it('textes : titre du sujet, libellé de l’action, id brut quand le sujet est inconnu', () => {
    const form = { ...EMPTY_FILTERS, subject: 'refonte-panier', action: 'brief', unread: true };
    assert.deepEqual(
      activeFilterChips(form, context).map((chip) => chip.text),
      ['Sujet : Refonte du panier', 'Action : Brief du matin', 'Non lus'],
    );
    assert.equal(activeFilterChips({ ...EMPTY_FILTERS, subject: 'disparu' }, context)[0]?.text, 'Sujet : disparu');
    assert.equal(activeFilterChips({ ...EMPTY_FILTERS, action: 'inconnue' }, context)[0]?.text, 'Action : inconnue');
  });

  it('période : durée nommée, ou bornes en dates', () => {
    assert.equal(activeFilterChips({ ...EMPTY_FILTERS, ...periodPatch('24h') }, context)[0]?.text, 'Période : 24 heures');
    assert.equal(activeFilterChips({ ...EMPTY_FILTERS, ...periodPatch('7d') }, context)[0]?.text, 'Période : 7 jours');
    assert.equal(activeFilterChips({ ...EMPTY_FILTERS, ...periodPatch('30d') }, context)[0]?.text, 'Période : 30 jours');
    assert.equal(activeFilterChips({ ...EMPTY_FILTERS, from: '2026-11-03', to: '2026-11-20' }, context)[0]?.text, 'Période : du 03/11 au 20/11');
  });

  it('aucun filtre : aucune puce', () => {
    assert.deepEqual(activeFilterChips(EMPTY_FILTERS, context), []);
  });

  it('retirer une puce vide son filtre et laisse les autres', () => {
    const form = { ...EMPTY_FILTERS, ...periodPatch('24h'), subject: 's', provider: 'p', action: 'a', unread: true };
    for (const chip of activeFilterChips(form, context)) {
      const next = { ...form, ...clearFilterPatch(chip.key) };
      assert.equal(activeFilterCount(next), 4, `retirer « ${chip.text} » : un filtre de moins`);
    }
  });
});

describe('barre d’outils sous 820 px (D204)', () => {
  const tsx = read('components/HistoryToolbar.tsx');
  const css = bare(read('history.css'));
  /** Bloc `@media (max-width: 820px)` de la barre compacte : celui qui porte `.history-tools-compact`, jusqu'à son accolade fermante. */
  const compact = (): string => {
    const anchor = css.indexOf('.history-tools-compact');
    assert.ok(anchor >= 0, 'bloc « barre compacte » absent de history.css');
    const start = css.lastIndexOf('@media', anchor);
    assert.match(css.slice(start, anchor), /^@media \(max-width: 820px\) \{/);
    return css.slice(start, css.indexOf('\n}', anchor));
  };

  it('le bouton porte aria-expanded et aria-controls', () => {
    assert.match(tsx, /history-filters-toggle/);
    assert.match(tsx, /aria-expanded=\{open\}/);
    assert.match(tsx, /aria-controls=\{panelId\}/);
  });

  it('le panneau compact ne se rend que sous 820 px ; Échap le ferme et rend le focus au bouton', () => {
    assert.match(tsx, /\(max-width: 820px\)/);
    assert.match(tsx, /event\.key === 'Escape'/);
    assert.match(tsx, /toggleRef\.current\?\.focus\(\)/);
  });

  it('le pied du panneau dit les runs, réinitialise et ferme', () => {
    assert.match(tsx, /history-filters-panel__foot/);
    assert.match(tsx, /Réinitialiser/);
    assert.match(tsx, /Fermer/);
  });

  it('CSS : la barre de bureau garde ses règles, les classes compactes existent', () => {
    assert.match(css, /\.hbar__search\s*\{[^}]*flex:\s*1 1 340px/, 'la recherche de bureau est inchangée');
    for (const selector of ['.history-filters-toggle', '.history-filters-panel', '.history-chips', '.history-chip']) {
      assert.ok(compact().includes(selector), `${selector} absent du bloc compact (sous 820 px seulement)`);
    }
  });

  it('CSS : la recherche reste visible sur sa ligne, le panneau est sur --z-menu', () => {
    const block = compact();
    assert.match(block, /\.history-tools-compact\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)\s*auto/);
    assert.match(block, /\.history-filters-panel\s*\{[^}]*z-index:\s*var\(--z-menu\)/);
    assert.match(block, /\.history-filters-panel\[hidden\]\s*\{[^}]*display:\s*none/);
  });

  it('CSS : le dossier du filtre Sujet partage sa rangée avec son libellé dans le panneau', () => {
    const block = compact();
    assert.match(block, /\.history-filters-panel \.sfilter \.seg__label\s*\{[^}]*flex:\s*1 1 0/);
    assert.match(block, /\.history-filters-panel \.sfilter \.sfilter__btn\s*\{[^}]*flex:\s*1 0 100%/);
  });

  it('CSS : cibles de 44 px pour le bouton, les puces et le pied', () => {
    const block = compact();
    assert.match(block, /\.history-filters-toggle\s*\{[^}]*min-height:\s*var\(--touch\)/);
    assert.match(block, /\.history-chip\s*\{[^}]*min-height:\s*var\(--touch\)/);
    assert.match(block, /\.history-filters-panel__foot \.btn\s*\{[^}]*min-height:\s*var\(--touch\)/);
  });

  it('CSS : aucune couleur en dur ni boucle infinie dans le bloc compact', () => {
    const block = compact();
    assert.doesNotMatch(block, /#[0-9a-fA-F]{3,8}\b|rgba?\(/);
    assert.doesNotMatch(block, /\binfinite\b/);
  });

  it('HistoryView garde l’état de l’entrée d’historique (scrollY de routes.ts) au changement de filtre', () => {
    const view = read('components/HistoryView.tsx');
    assert.match(view, /history\.replaceState\(history\.state,/);
    assert.doesNotMatch(view, /history\.replaceState\(null,/);
  });
});

describe('Échap et le filtre Sujet (correction 1)', () => {
  it('menu ouvert : le menu prend Échap ; fermé : la touche remonte au panneau', () => {
    assert.equal(menuTakesEscape('Escape', true), true);
    assert.equal(menuTakesEscape('Escape', false), false);
    assert.equal(menuTakesEscape('ArrowDown', true), false);
  });

  it('SubjectFilter passe par menuTakesEscape', () => {
    assert.match(read('components/SubjectFilter.tsx'), /menuTakesEscape\(event\.key, open\)/);
  });
});

describe('Échap dans le menu « Détail » (re-revue #101, point 5)', () => {
  it('HistoryTiles écoute l’Échap sur le menu, avec preventDefault et stopPropagation (avant le panneau)', () => {
    const src = readFileSync(join(import.meta.dirname, '..', 'web', 'src', 'components', 'HistoryTiles.tsx'), 'utf8');
    assert.match(src, /menuTakesEscape\(event\.key, open\)/);
    assert.match(src, /event\.preventDefault\(\);\s*event\.stopPropagation\(\)/);
    assert.doesNotMatch(src, /addEventListener\('keydown'/);
  });
});
