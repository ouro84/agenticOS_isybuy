// Dérive (03-04, ADR-0013) : consignes non déclarées, parcours borné, liens jamais suivis.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { DRIFT_MAX_DEPTH, DRIFT_MAX_ENTRIES, scanDrift } from '../src/registry/drift.ts';
import { loadRegistry } from '../src/registry/load.ts';
import type { DriftConfig } from '../src/registry/schema.ts';

let root: string;

before(() => {
  root = mkdtempSync(path.join(tmpdir(), 'agenticos-drift-'));
});
after(() => rmSync(root, { recursive: true, force: true }));

function layout(name: string, files: Record<string, string>): string {
  const dir = path.join(root, name);
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), content);
  }
  return dir;
}

describe('scanDrift', () => {
  it('liste non déclarées et sous-dossiers ; ignore _*.md à toute profondeur ; déclarée exclue ; action invalide signalée', () => {
    const base = layout('cas', {
      'consignes/declaree.md': 'x',
      'consignes/libre.md': 'x',
      'consignes/_statut.md': 'x',
      'consignes/sous/Profonde.MD': 'x',
      'consignes/sous/_cache.md': 'x',
      'consignes/invalide.md': 'x {{inconnu}}',
      'consignes/note.txt': 'x',
      'actions.yaml': [
        'drift:',
        '  - { dir: consignes, glob: "**/*.md", ignore: ["_*.md"] }',
        'actions:',
        '  - { id: a, label: A, runner: claude, prompt_file: CONSIGNES/Declaree.md }',
        '  - { id: b, label: B, runner: claude, prompt_file: consignes/invalide.md }',
      ].join('\n'),
    });
    const registry = loadRegistry(path.join(base, 'actions.yaml'));
    const scan = scanDrift(registry.drift, registry.promptRefs);
    assert.deepEqual(scan.errors, []);
    const byRel = Object.fromEntries(scan.undeclared.map((entry) => [entry.relative, entry]));
    assert.deepEqual(Object.keys(byRel).sort(), ['invalide.md', 'libre.md', 'sous/Profonde.MD']);
    assert.equal(byRel['libre.md']!.state, 'non-declaree');
    assert.equal(byRel['invalide.md']!.state, 'action-invalide');
    assert.deepEqual(byRel['invalide.md']!.action, { file: path.join(base, 'actions.yaml'), line: 5 });
    assert.ok(scan.dirs.length >= 2, 'dossier et sous-dossier signés');
  });

  it('prompt_file d’une action au runner faux, ou avec prompt en plus : « action invalide », pas « non déclarée »', () => {
    const base = layout('runner-faux', {
      'c/faux.md': 'x', 'c/double.md': 'x',
      'actions.yaml': [
        'drift:',
        '  - { dir: c, glob: "*.md" }',
        'actions:',
        '  - { id: a, label: A, runner: claud, prompt_file: c/faux.md }',
        '  - { id: b, label: B, runner: claude, prompt: P, prompt_file: c/double.md }',
      ].join('\n'),
    });
    const registry = loadRegistry(path.join(base, 'actions.yaml'));
    const scan = scanDrift(registry.drift, registry.promptRefs);
    assert.deepEqual(scan.undeclared.map((entry) => [entry.relative, entry.state, entry.action?.line]), [
      ['double.md', 'action-invalide', 5],
      ['faux.md', 'action-invalide', 4],
    ]);
  });

  it('motif ignore avec / : sur le chemin relatif', () => {
    const dir = layout('ignore', { 'a/x.md': '', 'b/x.md': '' });
    const config: DriftConfig = { dir, glob: '**/*.md', ignore: ['a/*.md'], source: { file: 'f', line: 1 } };
    assert.deepEqual(scanDrift([config], []).undeclared.map((entry) => entry.relative), ['b/x.md']);
  });

  it('jonction vers un dossier hors de dir : jamais suivie', () => {
    const outside = layout('dehors', { 'secret.md': '' });
    const dir = layout('avec-jonction', { 'ici.md': '' });
    symlinkSync(outside, path.join(dir, 'lien'), 'junction');
    const config: DriftConfig = { dir, glob: '**/*.md', ignore: [], source: { file: 'f', line: 1 } };
    assert.deepEqual(scanDrift([config], []).undeclared.map((entry) => entry.relative), ['ici.md']);
  });

  it('profondeur bornée à 8 niveaux ; 2 000 entrées lues au plus avec une erreur visible', () => {
    // Fichier dans DRIFT_MAX_DEPTH dossiers imbriqués : vu ; dans un de plus : ignoré (limite exacte).
    const atLimit = Array.from({ length: DRIFT_MAX_DEPTH }, (_, i) => `n${i}`).join('/');
    const beyond = `${atLimit}/n${DRIFT_MAX_DEPTH}`;
    const dir = layout('profond', { [`${atLimit}/limite.md`]: '', [`${beyond}/trop.md`]: '' });
    const config: DriftConfig = { dir, glob: '**/*.md', ignore: [], source: { file: 'f', line: 1 } };
    assert.deepEqual(scanDrift([config], []).undeclared.map((entry) => entry.relative), [`${atLimit}/limite.md`]);

    const big = path.join(root, 'grand');
    mkdirSync(big);
    for (let i = 0; i <= DRIFT_MAX_ENTRIES; i++) writeFileSync(path.join(big, `f${i}.md`), '');
    const scan = scanDrift([{ dir: big, glob: '*.md', ignore: [], source: { file: 'f', line: 1 } }], []);
    assert.ok(scan.undeclared.length <= DRIFT_MAX_ENTRIES);
    assert.ok(scan.errors.some((issue) => /dossier trop grand, liste tronquée/.test(issue.message)));
  });

  it('dossier absent : erreur drift visible, aucune exception', () => {
    const scan = scanDrift([{ dir: path.join(root, 'absent'), glob: '*.md', ignore: [], source: { file: 'r.yaml', line: 3 } }], []);
    assert.equal(scan.undeclared.length, 0);
    assert.equal(scan.errors[0]!.field, 'drift');
    assert.equal(scan.errors[0]!.line, 3);
    assert.deepEqual(scan.dirs, [{ path: path.join(root, 'absent'), mtimeMs: null }]);
  });
});
