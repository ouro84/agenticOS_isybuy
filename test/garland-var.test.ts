// Guirlande de Noël (#82, ADR-0035 §5) : la variable CSS qui publie sa hauteur aux écrans à éléments collants.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { GARLAND_VAR, garlandVarValue } from '../web/src/izy/garlandVar.ts';

const css = (name: string): string => readFileSync(new URL(`../web/src/${name}`, import.meta.url), 'utf8');

describe('garlandVar : variable de hauteur de la guirlande', () => {
  it('le nom de la variable est --garland-h', () => {
    assert.equal(GARLAND_VAR, '--garland-h');
  });
  it('la valeur est la hauteur en pixels', () => {
    assert.equal(garlandVarValue(14), '14px');
    assert.equal(garlandVarValue(0), '0px');
  });
  it('l\'en-tête collant de l\'Historique et le panneau Lancement d\'Actions la lisent (contrat de DESIGN.md)', () => {
    assert.match(css('history.css'), /--history-head-top:[^;]*var\(--garland-h\)/);
    assert.match(css('actions.css'), /--actions-sticky-top:[^;]*var\(--garland-h\)/);
  });
  it('tokens.css donne 0px hors saison', () => {
    assert.match(css('tokens.css'), /--garland-h:\s*0px/);
  });
});
