/// <reference lib="dom" />
// Ces tests importent du code de web/src, écrit pour le navigateur : la directive donne au `tsc` racine (sans lib DOM) les types qu’il attend.
// Pastille d'autonomie de la barre haute (#45, ADR-0050, maquette docs/design/garde-fous-45) : trois états (en marche,
// pause, plafond atteint), un libellé et une infobulle qui disent l'état et l'effet du clic ; câblage dans `Header.tsx`.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import type { AutonomyState } from '../web/src/autonomyApi.ts';
import { pillOf } from '../web/src/autonomyPill.ts';

const WEB = join(import.meta.dirname, '..', 'web', 'src');
const read = (...parts: string[]): string => readFileSync(join(WEB, ...parts), 'utf8');
const bare = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, '');

const state = (over: Partial<AutonomyState> = {}): AutonomyState => ({
  readable: true, error: null, pause: { active: false, at: null }, actions: {}, gestesToday: 0, activeCount: 0,
  declenches: { today: 3, cap: 10 }, ...over,
});

describe('pillOf', () => {
  it('pas encore chargé : rien', () => assert.equal(pillOf(null), null));

  it('en marche : « Auto », le compte du jour sur le plafond, un clic met en pause', () => {
    const pill = pillOf(state());
    assert.ok(pill);
    assert.equal(pill.state, 'on');
    assert.equal(pill.label, 'Auto');
    assert.deepEqual([pill.count, pill.cap], ['3', '/10']);
    assert.equal(pill.pressed, false);
    assert.equal(pill.title, '3 départs automatiques sur 10 aujourd’hui. Cliquer pour mettre en pause.');
    assert.match(pill.aria, /^Autonomie en marche : 3 départs automatiques sur 10 aujourd’hui\. Mettre en pause\.$/);
    assert.equal(pill.disabled, false);
  });

  it('un seul départ : singulier', () => {
    const pill = pillOf(state({ declenches: { today: 1, cap: 10 } }))!;
    assert.match(pill.title, /^1 départ automatique sur 10 /);
    const none = pillOf(state({ declenches: { today: 0, cap: 10 } }))!;
    assert.match(none.title, /^Aucun départ automatique aujourd’hui \(plafond : 10\)/);
  });

  it('en pause : « Pause autonome », bien visible, un clic reprend', () => {
    const pill = pillOf(state({ pause: { active: true, at: new Date(2026, 11, 2, 11, 2).toISOString() } }))!;
    assert.equal(pill.state, 'pause');
    assert.equal(pill.label, 'Pause autonome');
    assert.equal(pill.count, null);
    assert.equal(pill.pressed, true);
    assert.equal(pill.title, 'En pause depuis 11 h 02 : rien d’automatique ne part. Cliquer pour reprendre.');
    assert.match(pill.aria, /^Autonomie en pause depuis 11 h 02 : rien d’automatique ne part\. Reprendre\.$/);
  });

  it('plafond atteint : ocre, « Plafond atteint », dit ce que fera le clic', () => {
    const pill = pillOf(state({ declenches: { today: 10, cap: 10 } }))!;
    assert.equal(pill.state, 'cap');
    assert.equal(pill.label, 'Plafond atteint');
    assert.deepEqual([pill.count, pill.cap], ['10', '/10']);
    assert.equal(pill.title, 'Plafond atteint : 10 départs automatiques aujourd’hui ; les suivants attendront demain. Cliquer pour mettre en pause.');
    assert.match(pill.aria, /Mettre en pause\.$/);
  });

  it('au-delà du plafond (champ forgé, runs en cours de création) : toujours « plafond atteint »', () => {
    assert.equal(pillOf(state({ declenches: { today: 12, cap: 10 } }))!.state, 'cap');
  });

  it('plafond à 0 : tout est coupé, la pastille le dit', () => {
    const pill = pillOf(state({ declenches: { today: 0, cap: 0 } }))!;
    assert.equal(pill.state, 'cap');
    assert.match(pill.title, /^Plafond atteint : 0 départ automatique/);
  });

  it('la pause passe avant le plafond', () => {
    const pill = pillOf(state({ pause: { active: true, at: null }, declenches: { today: 10, cap: 10 } }))!;
    assert.equal(pill.state, 'pause');
    assert.match(pill.title, /^En pause depuis \? ?|^En pause/);
  });

  it('autonomie.json illisible : rien d’automatique, la pastille le dit et ne propose pas de clic', () => {
    const pill = pillOf(state({ readable: false, error: 'autonomie.json : JSON illisible' }))!;
    assert.equal(pill.state, 'unreadable');
    assert.equal(pill.label, 'Illisible');
    assert.equal(pill.disabled, true);
    assert.match(pill.title, /autonomie\.json illisible : rien d’automatique ne part/);
    // Illisible mais en pause déclarée ailleurs : la lecture a échoué, on ne sait pas : toujours « illisible ».
  });

  it('serveur plus ancien sans declenches : en marche, sans compte inventé', () => {
    const { declenches: _omitted, ...old } = state();
    const pill = pillOf(old as AutonomyState)!;
    assert.equal(pill.state, 'on');
    assert.equal(pill.count, null);
    assert.equal(pill.title, 'Autonomie en marche. Cliquer pour mettre en pause.');
  });
});

describe('Header : la pastille est dans les outils, avant iZy, sur tous les écrans', () => {
  const header = read('components', 'Header.tsx');
  it('AutonomyPill dans .topbar__tools, avant <Izy />', () => {
    const tools = header.slice(header.indexOf('className="topbar__tools"'));
    assert.ok(tools.includes('<AutonomyPill />'), 'pastille absente de topbar__tools');
    assert.ok(tools.indexOf('<AutonomyPill />') < tools.indexOf('<Izy />'), 'la pastille précède iZy');
  });
  it('hors du bloc des compteurs qui disparaît sur l’accueil', () => {
    const counters = header.slice(header.indexOf('{inHome ? null : ('), header.indexOf('<div className="topbar__slot"'));
    assert.ok(!counters.includes('AutonomyPill'));
  });
});

describe('composant : un clic bascule la pause par la route existante', () => {
  const tsx = read('components', 'AutonomyPill.tsx');
  it('relit l’état par useAutonomy, bascule par setPause, aria-pressed et aria-label du modèle', () => {
    assert.match(tsx, /useAutonomy\(/);
    assert.match(tsx, /setPause\(!/);
    assert.match(tsx, /aria-pressed=\{pill\.pressed\}/);
    assert.match(tsx, /aria-label=\{pill\.aria\}/);
    assert.match(tsx, /title=\{pill\.title\}/);
    assert.match(tsx, /className="topbar__auto"/);
    assert.match(tsx, /data-state=\{pill\.state\}/);
  });
});

describe('CSS de la pastille (maquette validée, deux corrections de thème sombre comprises)', () => {
  const css = bare(read('autonomy.css'));
  it('en marche : suit le thème (--c: var(--color-text))', () => {
    assert.match(css, /\.topbar__auto\s*\{[^}]*--c:\s*var\(--color-text\)/);
  });
  it('en pause : plaque ardoise, texte en --color-surface', () => {
    const block = /\.topbar__auto\[data-state='pause'\]\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
    assert.match(block, /--c:\s*var\(--color-surface\)/);
    assert.match(block, /background:\s*var\(--color-status-arrete\)/);
    assert.match(css, /\.topbar__auto\[data-state='pause'\] \.topbar__auto-label\s*\{[^}]*color:\s*var\(--color-surface\)/);
  });
  it('au plafond : ocre, jamais rouge', () => {
    const block = /\.topbar__auto\[data-state='cap'\][^{]*\{([^}]*)\}/.exec(css)?.[1] ?? '';
    assert.match(block, /var\(--color-status-partiel\)/);
    assert.ok(!/status-panne/.test(block));
  });
  it('le libellé en marche se replie sous 1 560 px', () => {
    assert.match(css, /@media \(max-width: 1560px\)\s*\{[^}]*\.topbar__auto\[data-state='on'\] \.topbar__auto-label\s*\{[^}]*display:\s*none/);
  });
  it('cible de clic d’au moins 32 px et anneau de focus', () => {
    assert.match(css, /\.topbar__auto\s*\{[^}]*height:\s*36px/);
    assert.match(css, /\.topbar__auto:focus-visible/);
  });
});
