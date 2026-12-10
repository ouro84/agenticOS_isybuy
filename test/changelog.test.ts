// Journal des versions d'iZy OS (#50, D421, D509) : format lu par `izy-os mise-a-jour verifier`, et migrations qui ne
// citent que des sous-commandes qui existent (D510).

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { parseChangelog } from '../src/station/changelog.ts';

const root = path.resolve(import.meta.dirname, '..');
const read = (name: string) => readFileSync(path.join(root, name), 'utf8').replace(/\r\n/g, '\n');
const cliCommands = () => [...read('src/cli.ts').matchAll(/^ {6}case '([a-z_-]+)':$/gm)].map((match) => match[1]!);
const RUBRIQUES = ['Ajouts', 'Changements', 'Migration'];

describe('CHANGELOG.md (#50)', () => {
  it('existe à la racine, avec au moins une entrée', () => {
    assert.ok(existsSync(path.join(root, 'CHANGELOG.md')));
    assert.ok(parseChangelog(read('CHANGELOG.md')).length > 0);
  });

  it('entrées `## AAAA-MM-JJ (#n)`, la plus récente en haut, titres uniques', () => {
    const entries = parseChangelog(read('CHANGELOG.md'));
    const titles = entries.map((entry) => entry.titre);
    for (const title of titles) assert.match(title, /^\d{4}-\d{2}-\d{2} \(#\d+\)$/, title);
    const dates = titles.map((title) => title.slice(0, 10));
    assert.deepEqual(dates, [...dates].sort().reverse(), 'ordre antichronologique');
    assert.equal(new Set(titles).size, titles.length, 'titres uniques');
  });

  it('seules les rubriques Ajouts, Changements et Migration, dans cet ordre', () => {
    for (const entry of parseChangelog(read('CHANGELOG.md'))) {
      for (const rubrique of entry.rubriques) assert.ok(RUBRIQUES.includes(rubrique), `${entry.titre} : rubrique ${rubrique}`);
      const order = entry.rubriques.map((rubrique) => RUBRIQUES.indexOf(rubrique));
      assert.deepEqual(order, [...order].sort((a, b) => a - b), `${entry.titre} : ordre des rubriques`);
    }
  });

  it('une migration ne cite que des sous-commandes d’izy-os qui existent', () => {
    const known = cliCommands();
    assert.ok(known.includes('mise-a-jour') && known.includes('config'));
    for (const entry of parseChangelog(read('CHANGELOG.md'))) {
      for (const match of (entry.migration ?? '').matchAll(/(?:izy-os|cli\.ts['"]?)\s+([a-z][a-z-]+)/g)) {
        assert.ok(known.includes(match[1]!), `${entry.titre} : izy-os ${match[1]} inconnue du CLI`);
      }
    }
  });
});
