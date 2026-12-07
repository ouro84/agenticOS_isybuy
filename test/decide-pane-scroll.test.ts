// Volet de droite du filtre « À décider » de Runs : un `.panel` dessine son fond et son cadre avec ::before/::after en `position:absolute`
// (styles.css). Si le panel lui-même défile, ces pseudo-éléments défilent avec le contenu : la carte blanche s'arrête à
// la hauteur visible et la fin de la question (source, commentaire, barre d'actions) retombe sur le fond de la page.
// Le défilement doit donc vivre dans un conteneur interne.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

const web = path.join(import.meta.dirname, '..', 'web', 'src');
const css = readFileSync(path.join(web, 'decide.css'), 'utf8');
const view = readFileSync(path.join(web, 'components', 'DecideView.tsx'), 'utf8');

/** Corps de la première règle `.decide__xxx{…}` trouvée (hors commentaires). */
function rule(selector: string): string {
  const stripped = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const match = new RegExp(`${selector.replace('.', '\\.')}\\s*\\{([^}]*)\\}`, 'g');
  const bodies = [...stripped.matchAll(match)].map((m) => m[1] as string);
  assert.ok(bodies.length > 0, `règle ${selector} introuvable`);
  return bodies.join(';');
}

describe('volet de /decider', () => {
  it('le panel ne défile pas', () => {
    assert.doesNotMatch(rule('.decide__pane'), /overflow/);
    assert.doesNotMatch(rule('.decide__pane'), /max-height/);
  });

  it('le conteneur interne défile et borne la hauteur', () => {
    assert.match(rule('.decide__scroll'), /overflow:\s*auto/);
    assert.match(rule('.decide__scroll'), /max-height/);
  });

  it('le corps du volet est rendu dans ce conteneur', () => {
    assert.match(view, /<div className="decide__scroll">[\s\S]*renderBody\(openItem\)[\s\S]*<\/div>\s*<\/section>/);
  });
});
