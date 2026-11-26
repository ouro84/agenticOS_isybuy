// Guirlande de Noël (#82, ADR-0035 §5) : la variable CSS qui publie sa hauteur aux écrans à éléments collants.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { GARLAND_VAR, garlandVarValue } from '../web/src/izy/garlandVar.ts';

describe('garlandVar : variable de hauteur de la guirlande', () => {
  it('le nom de la variable est --garland-h', () => {
    assert.equal(GARLAND_VAR, '--garland-h');
  });
  it('la valeur est la hauteur en pixels', () => {
    assert.equal(garlandVarValue(14), '14px');
    assert.equal(garlandVarValue(0), '0px');
  });
});
