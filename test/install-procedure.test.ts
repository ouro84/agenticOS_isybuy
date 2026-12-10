// Procédure d'installation guidée (#49, D412, D495 à D499) : le prompt court du README et INSTALL.md ne portent rien de
// propre à un poste ni à une personne (ADR-0026), et ne citent que des commandes qui existent.

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

const root = path.resolve(import.meta.dirname, '..');
/** Fins de ligne ramenées à LF : un checkout Windows (core.autocrlf) rend les fichiers en CRLF. */
const read = (name: string) => readFileSync(path.join(root, name), 'utf8').replace(/\r\n/g, '\n');
/** Sous-commandes de `izy-os` : les `case '<nom>':` de l'aiguillage du CLI. */
const cliCommands = () => [...read('src/cli.ts').matchAll(/^ {6}case '([a-z_-]+)':$/gm)].map((match) => match[1]!);

describe('procédure d’installation (#49)', () => {
  it('README.md et INSTALL.md existent à la racine', () => {
    assert.ok(existsSync(path.join(root, 'README.md')));
    assert.ok(existsSync(path.join(root, 'INSTALL.md')));
  });

  it('ne nomment ni personne ni dossier de profil réel', () => {
    for (const name of ['README.md', 'INSTALL.md']) {
      const text = read(name);
      assert.doesNotMatch(text, /Arnaud|Laurent/, name);
      assert.doesNotMatch(text, /[A-Za-z]:\\Users\\(?!<)/i, name);
      assert.doesNotMatch(text, /OneDrive - /, name);
    }
  });

  it('le prompt du README clone iZy OS hors OneDrive puis renvoie à INSTALL.md', () => {
    const text = read('README.md');
    const prompt = /```text\n([\s\S]*?)```/.exec(text)?.[1] ?? '';
    assert.match(prompt, /git --version/);
    assert.match(prompt, /winget install --id Git\.Git -e/);
    assert.match(prompt, /%USERPROFILE%\\izy/);
    assert.match(prompt, /git clone https:\/\/github\.com\/ouro84\/izy-os/);
    assert.match(prompt, /INSTALL\.md/);
    assert.ok(prompt.split('\n').length <= 15, 'prompt court');
  });

  it('INSTALL.md ne cite que des sous-commandes d’izy-os qui existent', () => {
    const known = cliCommands();
    assert.ok(known.includes('config') && known.includes('installation'));
    for (const match of read('INSTALL.md').matchAll(/(?:izy-os|cli\.ts['"]?)\s+([a-z][a-z-]+)/g)) {
      assert.ok(known.includes(match[1]!), `izy-os ${match[1]} inconnue du CLI`);
    }
  });

  it('la porte « mise à jour » passe par les commandes gardées et relit la procédure après le pull (#50)', () => {
    const text = read('INSTALL.md');
    const gate = text.slice(text.indexOf('## Porte « mise à jour »'), text.indexOf('## Ce que la procédure ne fait pas'));
    for (const verb of ['verifier', 'appliquer', 'redemarrer']) assert.match(gate, new RegExp(`mise-a-jour ${verb}`), verb);
    assert.match(gate, /relire `?INSTALL\.md`?/i);
    assert.match(gate, /\.izy-os\\INSTALL\.md/);
    assert.doesNotMatch(gate, /arrive avec #50/);
    assert.doesNotMatch(text, /Stop-ScheduledTask/, 'le serveur ne s’arrête que par la commande gardée');
  });

  it('INSTALL.md n’écrit config.yaml que par izy-os config ajouter et ne lance aucun run depuis la session', () => {
    const text = read('INSTALL.md');
    assert.match(text, /config ajouter/);
    assert.doesNotMatch(text, /cli\.ts['"]? run |izy-os run /);
  });
});
