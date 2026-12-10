// Journal des versions (#50, D421, D509, D511) : entrées publiées depuis le commit installé, rubriques « Migration » à part.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ENTRY_TEXT_MAX, newEntries, parseChangelog } from '../src/station/changelog.ts';

const OLD = `# Journal des versions

Préambule.

## 2026-12-09 (#49)

Procédure.

### Ajouts

- INSTALL.md.
`;

const NEW = `# Journal des versions

Préambule.

## 2026-12-10 (#50)

Mise à jour.

### Changements

- appliquer.

### Migration

1. \`izy-os config ajouter port 4680\`.

## 2026-12-09 (#49)

Procédure.

### Ajouts

- INSTALL.md.
`;

describe('parseChangelog', () => {
  it('lit chaque entrée, son titre, son texte et sa rubrique Migration', () => {
    const entries = parseChangelog(NEW);
    assert.deepEqual(entries.map((entry) => entry.titre), ['2026-12-10 (#50)', '2026-12-09 (#49)']);
    assert.match(entries[0]!.texte, /### Changements\n\n- appliquer\./);
    assert.equal(entries[0]!.migration, '1. `izy-os config ajouter port 4680`.');
    assert.equal(entries[1]!.migration, null);
    assert.deepEqual(entries[0]!.rubriques, ['Changements', 'Migration']);
  });

  it('ignore le préambule et un fichier sans entrée', () => {
    assert.deepEqual(parseChangelog('# Titre\n\nTexte seul.\n'), []);
  });

  it('borne le texte et retire les caractères de contrôle (donnée relue, ADR-0015)', () => {
    const entries = parseChangelog(`## 2026-12-10\n\nA\u0007B\u001b[31m${'x'.repeat(ENTRY_TEXT_MAX * 2)}\n`);
    assert.equal(entries[0]!.texte.includes('\u0007'), false);
    assert.equal(entries[0]!.texte.includes('\u001b'), false);
    assert.ok(entries[0]!.texte.length <= ENTRY_TEXT_MAX);
    assert.ok(entries[0]!.texte.endsWith('…'));
  });

  it('lit des fins de ligne CRLF', () => {
    const entries = parseChangelog(NEW.replace(/\n/g, '\r\n'));
    assert.equal(entries[0]!.migration, '1. `izy-os config ajouter port 4680`.');
  });
});

describe('newEntries', () => {
  it('rend les entrées de l’amont absentes du commit installé', () => {
    assert.deepEqual(newEntries(OLD, NEW).map((entry) => entry.titre), ['2026-12-10 (#50)']);
  });

  it('rend toutes les entrées quand le commit installé n’avait pas de journal', () => {
    assert.deepEqual(newEntries(null, NEW).map((entry) => entry.titre), ['2026-12-10 (#50)', '2026-12-09 (#49)']);
  });

  it('compte les titres répétés : une seconde entrée du même jour est nouvelle', () => {
    const twice = NEW.replace('## 2026-12-10 (#50)', '## 2026-12-09 (#49)');
    assert.deepEqual(newEntries(OLD, twice).map((entry) => entry.titre), ['2026-12-09 (#49)']);
    assert.match(newEntries(OLD, twice)[0]!.texte, /Mise à jour/);
  });

  it('ne rend rien quand rien n’a été publié', () => {
    assert.deepEqual(newEntries(NEW, NEW), []);
  });
});
