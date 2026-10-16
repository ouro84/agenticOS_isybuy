import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { loadRegistry } from '../src/registry/load.ts';
import type { ScriptAction } from '../src/registry/schema.ts';
import { collectOutputs } from '../src/runners/outputs.ts';
import { appendixSections } from '../src/runs/report.ts';

const cli = path.join(import.meta.dirname, '..', 'src', 'cli.ts');
const scripts = path.join(import.meta.dirname, 'fixtures', 'scripts');

function actionIn(cwd: string, outputs: string[]): ScriptAction {
  return {
    id: 'a', label: 'A', runner: 'script', provider: 'P', cwd, params: [], timeoutMs: 1, allowedTools: [], outputs,
    command: 'x.ps1', args: [], source: { file: 'f', line: 1 },
  };
}

describe('collectOutputs', () => {
  it('liste les fichiers récents qui correspondent, exclut les anciens', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'agenticos-outputs-'));
    mkdirSync(path.join(dir, 'journal'));
    const start = new Date();
    const recent = path.join(dir, 'journal', 'graphe-2026-10-13.log');
    const old = path.join(dir, 'journal', 'graphe-2026-10-01.log');
    writeFileSync(recent, 'x');
    writeFileSync(old, 'x');
    const past = new Date(Date.now() - 3_600_000);
    utimesSync(old, past, past);
    writeFileSync(path.join(dir, 'journal', 'autre.txt'), 'x');

    assert.deepEqual(collectOutputs(actionIn(dir, ['journal/graphe-*.log']), start.toISOString()), [recent]);
    assert.deepEqual(collectOutputs(actionIn(dir, ['journal/rien-*.log']), start.toISOString()), []);
  });

  it('encode les liens file:/// (espaces, accents)', () => {
    const section = appendixSections({ permissionDenials: null, outputs: ['C:\\Users\\A\\OneDrive - iSYBUY\\journal\\été.log'] });
    assert.equal(section, '## Fichiers produits\n\n- [été.log](file:///C:/Users/A/OneDrive%20-%20iSYBUY/journal/%C3%A9t%C3%A9.log)');
    assert.equal(appendixSections({ permissionDenials: null, outputs: [] }), '');
  });

  it('refuse au chargement un glob absolu ou qui remonte', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'agenticos-outputs-reg-'));
    writeFileSync(path.join(dir, 'x.ps1'), '');
    const file = path.join(dir, 'actions.yaml');
    writeFileSync(file, [
      'actions:',
      '  - id: bon',
      '    label: Bon',
      '    runner: script',
      '    command: x.ps1',
      '    outputs: [journal/*.log]',
      '  - id: remonte',
      '    label: Remonte',
      '    runner: script',
      '    command: x.ps1',
      '    outputs: [journal/../../secret/*]',
      '  - id: absolu',
      '    label: Absolu',
      '    runner: script',
      '    command: x.ps1',
      '    outputs: ["C:/Windows/*.log"]',
    ].join('\n'));
    const registry = loadRegistry(file);
    assert.deepEqual(registry.actions.map((action) => action.id), ['bon']);
    assert.deepEqual(registry.errors.map((issue) => [issue.field, issue.line]), [['outputs', 11], ['outputs', 16]]);
  });

  it('un run script voit ses fichiers produits dans le CR', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'agenticos-outputs-run-'));
    const runs = mkdtempSync(path.join(tmpdir(), 'agenticos-outputs-runs-'));
    const registry = path.join(dir, 'actions.yaml');
    writeFileSync(registry, `actions:\n  - { id: produit, label: Produit, runner: script, cwd: '${dir}', command: '${path.join(scripts, 'produit.ps1')}', outputs: ['*.log'] }\n`);
    const result = spawnSync(process.execPath, [cli, 'run', 'produit', '--registry', registry], {
      // Verrou de la file dans un dossier temporaire, jamais dans le vrai %LOCALAPPDATA%.
      encoding: 'utf8', env: { ...process.env, AGENTICOS_RUNS_DIR: runs, AGENTICOS_LOCK_DIR: mkdtempSync(path.join(tmpdir(), 'agenticos-outputs-lock-')) },
    });
    assert.equal(result.status, 0, result.stdout + result.stderr);
    const id = /^Run (\S+)/m.exec(result.stdout)![1];
    const meta = JSON.parse(readFileSync(path.join(runs, id, 'meta.json'), 'utf8'));
    assert.deepEqual(meta.outputs, [path.join(dir, 'produit.log')]);
    assert.match(readFileSync(path.join(runs, id, 'report.md'), 'utf8'), /## Fichiers produits\n\n- \[produit\.log\]\(file:\/\/\//);
  });
});
