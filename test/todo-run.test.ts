// To-do Notion d'un run (#37, ADR-0030) : fragment _todo.md, todo.json écrit par le worker, non-régression M5 d'une
// action sans `fournit`. De bout en bout par le faux claude (AGENTICOS_CLAUDE) : jamais de claude réel.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { parseTodoFile, TODO_FILE } from '../src/runs/todo.ts';

const root = path.join(import.meta.dirname, '..');
const cli = path.join(root, 'src', 'cli.ts');
const fakeClaude = path.join(import.meta.dirname, 'fixtures', 'fake-claude.mjs');

const statut = readFileSync(path.join(root, 'prompts', '_statut.md'), 'utf8').trimEnd();
const todoFragment = readFileSync(path.join(root, 'prompts', '_todo.md'), 'utf8').trimEnd();
const skillPreamble = readFileSync(path.join(root, 'prompts', '_skill.md'), 'utf8').trimEnd();

let scratch: string;
let registryFile: string;
let runsDir: string;
let out: string;
let config: string;
let claudeConfig: string;
let lockDir: string;

before(() => {
  scratch = mkdtempSync(path.join(tmpdir(), 'agenticos-todo-'));
  runsDir = path.join(scratch, 'runs');
  lockDir = path.join(scratch, 'lock');
  claudeConfig = path.join(scratch, 'claude');
  out = path.join(scratch, 'out');
  config = path.join(scratch, 'config.yaml');
  for (const dir of [lockDir, out, path.join(claudeConfig, 'projects', 'p')]) mkdirSync(dir, { recursive: true });
  writeFileSync(config, '{}\n');
  registryFile = path.join(scratch, 'actions.yaml');
  writeFileSync(registryFile, [
    'actions:',
    '  - { id: notion-todo, label: To-do, runner: claude, prompt: Lis la base., fournit: todo }',
    '  - { id: ordinaire, label: Ordinaire, runner: claude, prompt: Bonjour. }',
    '  - { id: skill-ordinaire, label: Skill ordinaire, runner: claude, skill: product-spec }',
    '',
  ].join('\n'));
});
after(() => rmSync(scratch, { recursive: true, force: true }));

const recorded = (name: string) => path.join(out, name);

function cliRun(actionId: string, scenario: string, extraEnv: NodeJS.ProcessEnv = {}) {
  for (const name of ['args.json', 'stdin.txt', 'sysprompt.md']) rmSync(recorded(name), { force: true });
  const env: NodeJS.ProcessEnv = {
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
    ...extraEnv,
  };
  assert.equal(env.AGENTICOS_CLAUDE, fakeClaude, 'jamais de claude réel');
  const result = spawnSync(process.execPath, [cli, 'run', actionId, '--registry', registryFile], {
    cwd: tmpdir(), encoding: 'utf8', env, timeout: 60_000,
  });
  const id = /^Run (\S+)/m.exec(result.stdout)?.[1];
  // Le code de sortie suit le verdict (PARTIEL, PANNE : non nul) ; le statut se lit dans meta.json.
  assert.ok(id, result.stdout);
  return id;
}

const metaOf = (id: string) => JSON.parse(readFileSync(path.join(runsDir, id, 'meta.json'), 'utf8')) as Record<string, unknown>;
const todoPath = (id: string) => path.join(runsDir, id, TODO_FILE);
const transcript = (id: string) => readFileSync(path.join(runsDir, id, 'transcript.jsonl'), 'utf8');
const stdin = () => readFileSync(recorded('stdin.txt'), 'utf8');

describe('worker : todo.json d’une action fournit: todo', () => {
  it('OK avec bloc : todo.json écrit, revalidable, verdict OK, aucune clé nouvelle dans meta.json', () => {
    const id = cliRun('notion-todo', 'todo-ok');
    const meta = metaOf(id);
    assert.equal(meta.status, 'OK');
    const parsed = parseTodoFile(JSON.parse(readFileSync(todoPath(id), 'utf8')));
    assert.equal(parsed.error, null);
    assert.equal(parsed.list?.truncated, false);
    assert.equal(parsed.list?.items.length, 3);
    assert.equal(parsed.list?.items[0].jiraKey, 'IDT-1234');
    assert.equal(parsed.list?.items[2].horizon, null, 'horizon inconnu relu en null');
    assert.equal(Object.keys(meta).some((key) => /todo/i.test(key)), false, 'aucun champ todo dans meta.json');
    assert.deepEqual(readdirSync(path.join(runsDir, id)).filter((name) => name.endsWith('.tmp')), [], 'pas de reste d’écriture atomique');
  });

  it('PARTIEL tronqué : todo.json avec truncated true, verdict PARTIEL conservé', () => {
    const id = cliRun('notion-todo', 'todo-partiel');
    assert.equal(metaOf(id).status, 'PARTIEL');
    const parsed = parseTodoFile(JSON.parse(readFileSync(todoPath(id), 'utf8')));
    assert.equal(parsed.list?.truncated, true);
    assert.equal(parsed.list?.items.length, 2);
  });

  it('PANNE sans bloc : pas de fichier, ligne system au transcript, verdict PANNE conservé', () => {
    const id = cliRun('notion-todo', 'todo-panne');
    assert.equal(metaOf(id).status, 'PANNE');
    assert.equal(existsSync(todoPath(id)), false);
    assert.match(transcript(id), /to-do : aucun bloc todo/);
  });

  it('bloc illisible : pas de fichier, ligne system au transcript, verdict OK intact', () => {
    const id = cliRun('notion-todo', 'todo-illisible');
    assert.equal(metaOf(id).status, 'OK');
    assert.equal(existsSync(todoPath(id)), false);
    assert.match(transcript(id), /bloc inexploitable/);
  });

  it('la consigne porte le fragment _todo.md après le préambule, avant la ligne des outils proposables', () => {
    cliRun('notion-todo', 'todo-ok');
    assert.equal(stdin(), `${statut}\n\n${todoFragment}\n\nOutils proposables : aucun\n\nLis la base.`);
  });

  it('le snapshot du run porte fournit ; la suite d’une action sans fournit ne l’a pas', () => {
    const id = cliRun('notion-todo', 'todo-ok');
    assert.equal((metaOf(id).action as { provides?: string }).provides, 'todo');
  });
});

describe('une suite (continue) d’un run de to-do ne fournit pas la to-do', () => {
  it('snapshot de la suite sans provides, aucun todo.json, consigne sans fragment ; le parent garde le sien', () => {
    const sid = '0f8e2c1a-1111-4222-8333-444455556666';
    const parent = cliRun('notion-todo', 'todo-ok', { FAKE_CLAUDE_SESSION_ID: sid });
    const parentMeta = metaOf(parent);
    assert.equal(parentMeta.sessionId, sid);
    assert.equal((parentMeta.action as { provides?: string }).provides, 'todo');
    assert.equal(existsSync(todoPath(parent)), true);
    // La suite reprend la session du parent : le fichier de session doit exister (ADR-0012).
    writeFileSync(path.join(claudeConfig, 'projects', 'p', `${parentMeta.sessionId as string}.jsonl`), '{}\n');
    const promptFile = path.join(scratch, 'suite.txt');
    writeFileSync(promptFile, 'Reprends.');
    for (const name of ['args.json', 'stdin.txt', 'sysprompt.md']) rmSync(recorded(name), { force: true });
    const result = spawnSync(process.execPath, [cli, 'continue', parent, '--prompt-file', promptFile, '--registry', registryFile], {
      cwd: tmpdir(), encoding: 'utf8', timeout: 60_000,
      env: {
        ...process.env, AGENTICOS_CONFIG: config, AGENTICOS_RUNS_DIR: runsDir, AGENTICOS_LOCK_DIR: lockDir, AGENTICOS_CLAUDE: fakeClaude,
        CLAUDE_CONFIG_DIR: claudeConfig, FAKE_CLAUDE_SCENARIO: 'todo-ok', FAKE_CLAUDE_ARGS: recorded('args.json'),
        FAKE_CLAUDE_STDIN: recorded('stdin.txt'), FAKE_CLAUDE_SYSPROMPT: recorded('sysprompt.md'),
      },
    });
    const id = /^Run (\S+)/m.exec(result.stdout)?.[1];
    assert.ok(id, result.stdout + result.stderr);
    const suite = metaOf(id);
    assert.equal(suite.parentRunId, parent);
    assert.equal('provides' in (suite.action as object), false, 'la suite ne porte pas fournit');
    assert.equal(existsSync(todoPath(id)), false, 'aucun todo.json pour la suite, même avec un bloc dans son CR');
    assert.doesNotMatch(transcript(id), /to-do :/);
    assert.ok(!stdin().includes('```todo'), 'consigne de la suite sans fragment');
    assert.ok(!stdin().includes(todoFragment));
  });
});

describe('non-régression M5 : action sans fournit', () => {
  /** Empreintes générées par le code d'origin/main (9354cfc, avant #37) : fichiers de test/fixtures/m5/. Fins de ligne normalisées. */
  const fingerprint = (name: string) => readFileSync(path.join(import.meta.dirname, 'fixtures', 'm5', name), 'utf8').replace(/\r\n/g, '\n');
  const same = (actual: string) => actual.replace(/\r\n/g, '\n');

  it('consigne (stdin) et system-prompt.md d’une action sans fournit : identiques à ceux d’origin/main, octet pour octet', () => {
    cliRun('ordinaire', 'ok');
    assert.equal(same(stdin()), fingerprint('ordinaire.stdin.txt'));
    const id = cliRun('skill-ordinaire', 'ok');
    assert.equal(same(stdin()), fingerprint('skill-ordinaire.stdin.txt'));
    assert.equal(same(readFileSync(path.join(runsDir, id, 'system-prompt.md'), 'utf8')), fingerprint('skill-ordinaire.system-prompt.md'));
  });

  it('consigne (stdin) identique à l’octet : préambule, outils proposables, consigne', () => {
    const id = cliRun('ordinaire', 'ok');
    assert.equal(stdin(), `${statut}\n\nOutils proposables : aucun\n\nBonjour.`);
    assert.ok(!stdin().includes('```todo'));
    assert.equal(existsSync(todoPath(id)), false);
  });

  it('mode skill : system-prompt.md identique (préambule puis consigne commune), aucune trace de la to-do', () => {
    const id = cliRun('skill-ordinaire', 'ok');
    const file = path.join(runsDir, id, 'system-prompt.md');
    assert.equal(readFileSync(file, 'utf8'), `${statut}\n\nOutils proposables : aucun\n\n${skillPreamble}\n`);
    assert.equal(existsSync(todoPath(id)), false);
  });

  it('meta.json : mêmes clés qu’un run de to-do (aucune clé ajoutée par #37), snapshot sans provides', () => {
    const plain = metaOf(cliRun('ordinaire', 'ok'));
    const todo = metaOf(cliRun('notion-todo', 'todo-ok'));
    assert.deepEqual(Object.keys(todo).sort(), Object.keys(plain).sort());
    assert.equal('provides' in (plain.action as object), false);
  });

  it('un bloc todo dans le CR d’une action sans fournit n’écrit aucun fichier', () => {
    const id = cliRun('ordinaire', 'todo-ok');
    assert.equal(existsSync(todoPath(id)), false);
    assert.doesNotMatch(transcript(id), /to-do :/);
    const files = readdirSync(path.join(runsDir, id)).sort();
    assert.equal(files.includes(TODO_FILE), false);
  });
});
