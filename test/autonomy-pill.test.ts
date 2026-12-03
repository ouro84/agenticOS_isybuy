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
    assert.equal(pill.title, '3 départs automatiques sur 10 aujourd’hui. Cliquer pour mettre en pause.');
    assert.equal(pill.aria, 'Auto 3/10 — 3 départs automatiques sur 10 aujourd’hui, cliquer pour mettre en pause');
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
    assert.equal(pill.title, 'En pause depuis 11 h 02 : rien d’automatique ne part. Cliquer pour reprendre.');
    assert.equal(pill.aria, 'Pause autonome depuis 11 h 02 — cliquer pour reprendre');
  });

  it('plafond atteint : ocre, « Plafond atteint », dit ce que fera le clic', () => {
    const pill = pillOf(state({ declenches: { today: 10, cap: 10 } }))!;
    assert.equal(pill.state, 'cap');
    assert.equal(pill.label, 'Plafond atteint');
    assert.deepEqual([pill.count, pill.cap], ['10', '/10']);
    assert.equal(pill.title, 'Plafond atteint : 10 départs automatiques aujourd’hui ; les suivants attendront demain. Cliquer pour mettre en pause.');
    assert.match(pill.aria, /^Plafond atteint 10\/10 — .*cliquer pour mettre en pause$/);
  });

  it('au-delà du plafond (champ forgé, runs en cours de création) : toujours « plafond atteint »', () => {
    assert.equal(pillOf(state({ declenches: { today: 12, cap: 10 } }))!.state, 'cap');
  });

  it('plafond à 0 : « Coupé », pas « plafond atteint » ni « demain »', () => {
    const pill = pillOf(state({ declenches: { today: 0, cap: 0 } }))!;
    assert.equal(pill.label, 'Coupé');
    assert.equal(pill.count, null);
    assert.equal(pill.title, 'Départs d’événement coupés (autoRunsPerDay: 0). Cliquer pour mettre en pause.');
    assert.ok(!/Plafond atteint|demain/.test(`${pill.title} ${pill.aria}`));
    assert.ok(pill.aria.startsWith('Coupé'));
  });

  it('le nom accessible commence toujours par le texte visible (WCAG 2.5.3)', () => {
    const states = [
      state(), state({ declenches: { today: 10, cap: 10 } }), state({ declenches: { today: 0, cap: 0 } }),
      state({ pause: { active: true, at: null } }), state({ readable: false, error: 'x' }),
      (({ declenches: _d, ...old }) => old as AutonomyState)(state()),
    ];
    for (const s of states) {
      const pill = pillOf(s)!;
      const shown = pill.count === null ? pill.label : `${pill.label} ${pill.count}${pill.cap}`;
      assert.ok(pill.aria.startsWith(shown), `${pill.aria} ne commence pas par ${shown}`);
    }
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
    assert.ok(pill.aria.startsWith('Illisible'));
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
  it('relit l’état par useAutonomy, bascule par setPause, aria-label du modèle, sans aria-pressed ni disabled', () => {
    assert.match(tsx, /useAutonomy\(/);
    assert.match(tsx, /setPause\(!/);
    assert.ok(!/aria-pressed/.test(tsx), 'pas d’aria-pressed : le nom accessible dit l’action');
    assert.ok(!/\n\s+disabled=/.test(tsx), 'aria-disabled, jamais disabled : le focus et l’infobulle restent');
    assert.match(tsx, /aria-disabled=\{inactive \? 'true' : undefined\}/);
    assert.match(tsx, /if \(inactive\) return;/, 'le clic est ignoré pendant la requête et à l’état illisible');
    assert.match(tsx, /aria-label=\{pill\.aria\}/);
    assert.match(tsx, /title=\{pill\.title\}/);
    assert.match(tsx, /className="topbar__auto"/);
    assert.match(tsx, /data-state=\{pill\.state\}/);
  });
});

describe('composant : un échec du POST s’affiche', () => {
  const tsx = read('components', 'AutonomyPill.tsx');
  it('le message d’erreur est montré en role="alert" sous la pastille', () => {
    assert.match(tsx, /catch \(err\)[\s\S]*setError\(/);
    assert.match(tsx, /role="alert"/);
    assert.match(tsx, /className="topbar__auto-err"/);
    assert.match(bare(read('autonomy.css')), /\.topbar__auto-err\s*\{/);
  });
  it('le CSS vise aria-disabled, plus :disabled', () => {
    const css = bare(read('autonomy.css'));
    assert.match(css, /\.topbar__auto\[aria-disabled='true'\]\s*\{/);
    assert.ok(!/\.topbar__auto:disabled/.test(css));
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
  it('le libellé en marche se replie au palier 3 de la barre, tous les libellés au palier 5 (#158)', () => {
    assert.match(css, /@media \(width > 880px\)\s*\{[^}]*\.topbar__inner--fit3 \.topbar__auto\[data-state='on'\] \.topbar__auto-label,\s*\.topbar__inner--fit5 \.topbar__auto \.topbar__auto-label\s*\{[^}]*display:\s*none/);
    assert.doesNotMatch(css, /max-width: 1560px/);
  });
  it('cible de clic d’au moins 32 px et anneau de focus', () => {
    assert.match(css, /\.topbar__auto\s*\{[^}]*height:\s*36px/);
    assert.match(css, /\.topbar__auto:focus-visible/);
  });
});
