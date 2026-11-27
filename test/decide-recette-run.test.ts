// Run d'une action fournit: recette (#41, lot A, ADR-0038) : le runner ne change pas, seul l'instantané porte le rôle.
// Faux claude (AGENTICOS_CLAUDE) : jamais de claude réel.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

const root = path.join(import.meta.dirname, '..');
const cli = path.join(root, 'src', 'cli.ts');
const fakeClaude = path.join(import.meta.dirname, 'fixtures', 'fake-claude.mjs');
const registryFile = path.join(import.meta.dirname, 'fixtures', 'decide', 'actions.yaml');
const todoFragment = readFileSync(path.join(root, 'prompts', '_todo.md'), 'utf8').trimEnd();

let scratch: string;
let runsDir: string;
let out: string;
let config: string;
let claudeConfig: string;
let lockDir: string;

before(() => {
  scratch = mkdtempSync(path.join(tmpdir(), 'agenticos-decide-recette-'));
  runsDir = path.join(scratch, 'runs');
  lockDir = path.join(scratch, 'lock');
  claudeConfig = path.join(scratch, 'claude');
  out = path.join(scratch, 'out');
  config = path.join(scratch, 'config.yaml');
  for (const dir of [lockDir, out, path.join(claudeConfig, 'projects', 'p')]) mkdirSync(dir, { recursive: true });
  writeFileSync(config, '{}\n');
});
after(() => rmSync(scratch, { recursive: true, force: true }));

const recorded = (name: string) => path.join(out, name);
const baseEnv = (scenario: string): NodeJS.ProcessEnv => ({
  ...process.env,
  AGENTICOS_CONFIG: config,
  AGENTICOS_RUNS_DIR: runsDir,
  AGENTICOS_LOCK_DIR: lockDir,
  AGENTICOS_CLAUDE: fakeClaude,
  CLAUDE_CONFIG_DIR: claudeConfig,
  FAKE_CLAUDE_SCENARIO: scenario,
  FAKE_CLAUDE_ARGS: recorded('args.json'),
  FAKE_CLAUDE_STDIN: recorded('stdin.txt'),
  FAKE_CLAUDE_SYSPROMPT: recorded('sysprompt.md'),
});
const clean = () => { for (const name of ['args.json', 'stdin.txt', 'sysprompt.md']) rmSync(recorded(name), { force: true }); };
const metaOf = (id: string) => JSON.parse(readFileSync(path.join(runsDir, id, 'meta.json'), 'utf8')) as Record<string, unknown>;
const stdin = () => readFileSync(recorded('stdin.txt'), 'utf8');

function runRecette(extraEnv: NodeJS.ProcessEnv = {}) {
  clean();
  const env = { ...baseEnv('ok'), ...extraEnv };
  assert.equal(env.AGENTICOS_CLAUDE, fakeClaude, 'jamais de claude réel');
  const result = spawnSync(process.execPath, [cli, 'run', 'recette-test', '--registry', registryFile, '--ticket', 'IDT-1'], {
    cwd: tmpdir(), encoding: 'utf8', env, timeout: 60_000,
  });
  const id = /^Run (\S+)/m.exec(result.stdout)?.[1];
  assert.ok(id, result.stdout + result.stderr);
  return id;
}

describe('run d’une action fournit: recette', () => {
  it('meta.action.provides vaut « recette » dans meta.json du run', () => {
    const id = runRecette();
    assert.equal((metaOf(id).action as { provides?: string }).provides, 'recette');
  });

  it('la consigne du run ne contient pas le fragment _todo.md (rien de nouveau côté runner)', () => {
    runRecette();
    assert.ok(!stdin().includes(todoFragment));
    assert.ok(!stdin().includes('```todo'));
    assert.match(stdin(), /Prépare la recette de IDT-1\./);
  });

  it('une suite (agenticos continue) n’a pas provides dans son instantané', () => {
    const sid = '1a2b3c4d-1111-4222-8333-444455556666';
    const parent = runRecette({ FAKE_CLAUDE_SESSION_ID: sid });
    const parentMeta = metaOf(parent);
    assert.equal(parentMeta.sessionId, sid);
    writeFileSync(path.join(claudeConfig, 'projects', 'p', `${sid}.jsonl`), '{}\n');
    const promptFile = path.join(scratch, 'suite.txt');
    writeFileSync(promptFile, 'Reprends.');
    clean();
    const result = spawnSync(process.execPath, [cli, 'continue', parent, '--prompt-file', promptFile, '--registry', registryFile], {
      cwd: tmpdir(), encoding: 'utf8', timeout: 60_000, env: { ...baseEnv('ok') },
    });
    const id = /^Run (\S+)/m.exec(result.stdout)?.[1];
    assert.ok(id, result.stdout + result.stderr);
    const suite = metaOf(id);
    assert.equal(suite.parentRunId, parent);
    assert.equal('provides' in (suite.action as object), false);
  });
});
