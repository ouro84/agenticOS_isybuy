/// <reference lib="dom" />
// Ces tests importent du code de web/src, écrit pour le navigateur : la directive donne au `tsc` racine (sans lib DOM) les types qu’il attend.
// Départs automatiques du jour (#45, ADR-0050) : c'était la pastille d'autonomie de la barre haute. Elle a quitté la barre
// (ADR-0058) ; la vue « À décider » de l'écran Runs les dit en clair dans la bande Autonomie, à côté de « Pause autonome »,
// qui reste le seul bouton de bascule (#131).

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import type { AutonomyState } from '../web/src/autonomyApi.ts';
import { departuresText } from '../web/src/autonomyPill.ts';

const WEB = join(import.meta.dirname, '..', 'web', 'src');
const read = (...parts: string[]): string => readFileSync(join(WEB, ...parts), 'utf8');
const bare = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, '');

const state = (over: Partial<AutonomyState> = {}): AutonomyState => ({
  readable: true, error: null, pause: { active: false, at: null }, actions: {}, gestesToday: 0, activeCount: 0,
  declenches: { today: 3, cap: 10 }, ...over,
});

describe('departuresText', () => {
  it('pas encore chargé : rien', () => assert.equal(departuresText(null), null));

  it('en marche : le compte du jour sur le plafond', () => {
    assert.deepEqual(departuresText(state()), { text: '3 départs automatiques sur 10 aujourd’hui', tone: 'on' });
  });

  it('un seul départ : singulier ; aucun : le plafond entre parenthèses', () => {
    assert.equal(departuresText(state({ declenches: { today: 1, cap: 10 } }))?.text, '1 départ automatique sur 10 aujourd’hui');
    assert.equal(departuresText(state({ declenches: { today: 0, cap: 10 } }))?.text, 'aucun départ automatique aujourd’hui (plafond : 10)');
  });

  it('plafond atteint (ou dépassé : champ forgé, runs en cours de création) : ocre, et ce qui suit', () => {
    for (const today of [10, 12]) {
      const said = departuresText(state({ declenches: { today, cap: 10 } }));
      assert.equal(said?.tone, 'cap');
      assert.match(said?.text ?? '', /^plafond atteint : \d+ départs automatiques aujourd’hui, les suivants attendront demain$/);
    }
  });

  it('plafond à 0 : « coupés », pas « plafond atteint » ni « demain »', () => {
    const said = departuresText(state({ declenches: { today: 0, cap: 0 } }));
    assert.equal(said?.tone, 'cap');
    assert.equal(said?.text, 'départs d’événement coupés (autoRunsPerDay: 0)');
  });

  it('en pause ou fichier illisible : rien (la bande dit déjà que rien ne part)', () => {
    assert.equal(departuresText(state({ pause: { active: true, at: null } })), null);
    assert.equal(departuresText(state({ readable: false, error: 'x' })), null);
  });

  it('serveur plus ancien sans declenches : rien, pas de compte inventé', () => {
    const { declenches: _omitted, ...old } = state();
    assert.equal(departuresText(old as AutonomyState), null);
  });
});

describe('la pastille a quitté la barre haute (ADR-0058) : la bande Autonomie la reprend en clair', () => {
  it('ni composant AutonomyPill, ni import dans la barre', () => {
    assert.ok(!existsSync(join(WEB, 'components', 'AutonomyPill.tsx')));
    assert.ok(!read('components', 'Header.tsx').includes('AutonomyPill'));
  });
  it('la bande dit les départs, garde « Pause autonome » visible, et reste affichée quand des départs existent', () => {
    const bits = read('components', 'AutonomyBits.tsx');
    assert.match(bits, /departuresText\(state\)/);
    assert.match(bits, /autostrip__dep/);
    assert.match(bits, /Pause autonome/);
    assert.match(bits, /departures === null\) return null;/);
  });
  it('la vue « À décider » monte la bande', () => {
    assert.match(read('components', 'DecideView.tsx'), /<AutonomyStrip state=\{autonomy\.data\} onChanged=\{autonomy\.reload\} \/>/);
  });
  it('CSS : plus aucune règle .topbar__auto ; départs au plafond en ocre, jamais rouge', () => {
    const css = bare(read('autonomy.css'));
    assert.doesNotMatch(css, /topbar__auto/);
    assert.doesNotMatch(css, /topbar__inner--fit/);
    const block = /\.autostrip__dep\[data-tone='cap'\]\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
    assert.match(block, /var\(--color-status-partiel\)/);
    assert.ok(!/status-panne/.test(block));
  });
});
