// Garde du chargeur (#44, ADR-0047, revue de sécurité) : une action claude dont le cwd ou un add_dirs contient
// `state/` (autonomie.json) ou `runs/` (marques, meta) et qui déclare une écriture sans borne (Write, Edit, MultiEdit,
// NotebookEdit sans chemin, Bash ou PowerShell nus) pourrait s'accorder des outils ou lever une suspension : avertissement.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { loadRegistry } from '../src/registry/load.ts';

let root: string;
const saved = { state: process.env.AGENTICOS_STATE_DIR, runs: process.env.AGENTICOS_RUNS_DIR };

before(() => {
  root = mkdtempSync(path.join(tmpdir(), 'agenticos-reg-guard-'));
  mkdirSync(path.join(root, 'state'));
  mkdirSync(path.join(root, 'runs'));
  mkdirSync(path.join(root, 'ailleurs'));
  process.env.AGENTICOS_STATE_DIR = path.join(root, 'state');
  process.env.AGENTICOS_RUNS_DIR = path.join(root, 'runs');
});
after(() => {
  if (saved.state === undefined) delete process.env.AGENTICOS_STATE_DIR; else process.env.AGENTICOS_STATE_DIR = saved.state;
  if (saved.runs === undefined) delete process.env.AGENTICOS_RUNS_DIR; else process.env.AGENTICOS_RUNS_DIR = saved.runs;
  rmSync(root, { recursive: true, force: true });
});

const load = (line: string) => {
  const file = path.join(root, 'actions.yaml');
  writeFileSync(file, `actions:\n  - ${line}\n`, 'utf8');
  return loadRegistry(file);
};
const guarded = (registry: ReturnType<typeof loadRegistry>) =>
  (registry.warnings ?? []).filter((w) => /autonomie\.json|state|runs/.test(w.message) && w.field === 'allowedTools');

describe('garde du chargeur : cwd ou add_dirs contenant state/ ou runs/', () => {
  it('cwd à la racine (contient state/ et runs/) et Edit nu : avertissement', () => {
    const reg = load('{ id: a, label: A, runner: claude, prompt: x, allowedTools: [Edit] }');
    assert.equal(reg.errors.length, 0, JSON.stringify(reg.errors));
    assert.equal(guarded(reg).length, 1, JSON.stringify(reg.warnings));
  });
  it('Bash nu ou Write(**) : avertissement ; Edit(specs/**), Read, outil MCP : rien', () => {
    assert.equal(guarded(load('{ id: a, label: A, runner: claude, prompt: x, allowedTools: [Bash] }')).length, 1);
    assert.equal(guarded(load('{ id: a, label: A, runner: claude, prompt: x, allowedTools: ["Write(**)"] }')).length, 1);
    assert.equal(guarded(load('{ id: a, label: A, runner: claude, prompt: x, allowedTools: ["Edit(specs/**)", Read, mcp__s__t] }')).length, 0);
  });
  it('cwd ailleurs : rien ; add_dirs vers state/ avec Edit nu : avertissement', () => {
    assert.equal(guarded(load('{ id: a, label: A, runner: claude, prompt: x, cwd: ailleurs, allowedTools: [Edit] }')).length, 0);
    const reg = load(`{ id: a, label: A, runner: claude, prompt: x, cwd: ailleurs, add_dirs: [${JSON.stringify(path.join(root, 'state'))}], allowedTools: [Edit] }`);
    assert.equal(guarded(reg).length, 1, JSON.stringify(reg.warnings));
  });
});
