// Découverte des manifestes fournisseurs (#11, D388) : `<racine>/<enfant>/.agenticos/actions.yaml`, un seul niveau,
// enfants triés sans tenir compte de la casse, liens et jonctions ignorés, 200 enfants au plus par racine.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { discoverManifests, MAX_DISCOVERED_DIRS } from '../src/federation/discover.ts';

let base: string;
before(() => {
  base = mkdtempSync(path.join(tmpdir(), 'agenticos-discover-'));
});
after(() => rmSync(base, { recursive: true, force: true }));

let count = 0;
/** Racine neuve : chaque entrée `chemin relatif → contenu` est écrite sous elle. */
function root(files: Record<string, string> = {}): string {
  const dir = path.join(base, `r${++count}`);
  mkdirSync(dir, { recursive: true });
  for (const [file, content] of Object.entries(files)) {
    const target = path.join(dir, file);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content);
  }
  return dir;
}
const MANIFEST = path.join('.agenticos', 'actions.yaml');

describe('discoverManifests', () => {
  it('un seul niveau : <r>/a est trouvé, <r>/a/b ne l’est pas', () => {
    const r = root({ [path.join('a', MANIFEST)]: 'actions: []\n', [path.join('a', 'b', MANIFEST)]: 'actions: []\n', [path.join('c', 'vide.txt')]: '' });
    assert.deepEqual(discoverManifests([r]), [{ manifest: path.join(r, 'a', MANIFEST), dir: path.join(r, 'a') }]);
  });

  it('ordre des dossiers sans tenir compte de la casse', () => {
    const r = root({ [path.join('beta', MANIFEST)]: '', [path.join('Alpha', MANIFEST)]: '', [path.join('gamma', MANIFEST)]: '' });
    assert.deepEqual(discoverManifests([r]).map((found) => path.basename(found.dir)), ['Alpha', 'beta', 'gamma']);
  });

  it('racine absente : liste vide, sans exception', () => {
    assert.deepEqual(discoverManifests([path.join(base, 'absente')]), []);
  });

  it('un fichier .agenticos/actions.yaml qui est un dossier n’est pas un manifeste', () => {
    const r = root();
    mkdirSync(path.join(r, 'x', MANIFEST), { recursive: true });
    assert.deepEqual(discoverManifests([r]), []);
  });

  it('lien symbolique ou jonction en enfant : ignoré', () => {
    const target = root({ [path.join('cible', MANIFEST)]: 'actions: []\n' });
    const r = root();
    symlinkSync(path.join(target, 'cible'), path.join(r, 'jonction'), 'junction');
    assert.deepEqual(discoverManifests([r]), []);
  });

  it(`borne de ${MAX_DISCOVERED_DIRS} enfants par racine`, () => {
    const files: Record<string, string> = {};
    for (let i = 0; i < MAX_DISCOVERED_DIRS + 5; i++) files[path.join(`d${String(i).padStart(3, '0')}`, MANIFEST)] = '';
    const r = root(files);
    const found = discoverManifests([r]);
    assert.equal(MAX_DISCOVERED_DIRS, 200);
    assert.equal(found.length, MAX_DISCOVERED_DIRS);
    assert.equal(path.basename(found.at(-1)!.dir), 'd199');
  });

  it('plusieurs racines : dans l’ordre donné, une racine répétée (casse comprise sous Windows) lue une fois', () => {
    const r1 = root({ [path.join('z', MANIFEST)]: '' });
    const r2 = root({ [path.join('a', MANIFEST)]: '' });
    const again = process.platform === 'win32' ? r1.toUpperCase() : r1;
    assert.deepEqual(discoverManifests([r1, r2, again]).map((found) => found.dir), [path.join(r1, 'z'), path.join(r2, 'a')]);
  });
});
