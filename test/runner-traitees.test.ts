// Fragment `prompts/_traitees.md` (#30, ADR-0031, lot B) : le runner l'ajoute après `_statut.md` pour une action à
// paramètre `questions` et pour ses suites, jamais ailleurs (non-régression M5 : consigne et prompt système identiques à
// l'octet, `test/fixtures/m5/`). De bout en bout par le faux claude (AGENTICOS_CLAUDE).

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { questionsFingerprint, readQuestions } from '../src/runs/questions.ts';

const root = path.join(import.meta.dirname, '..');
const cli = path.join(root, 'src', 'cli.ts');
const fakeClaude = path.join(import.meta.dirname, 'fixtures', 'fake-claude.mjs');
const SID = '0f8e2c1a-1111-4222-8333-444455556666';

const statut = readFileSync(path.join(root, 'prompts', '_statut.md'), 'utf8').trimEnd();
const treatedFragment = readFileSync(path.join(root, 'prompts', '_traitees.md'), 'utf8').trimEnd();
const skillPreamble = readFileSync(path.join(root, 'prompts', '_skill.md'), 'utf8').trimEnd();
const fingerprintFile = (name: string) => readFileSync(path.join(import.meta.dirname, 'fixtures', 'm5', name), 'utf8').replace(/\r\n/g, '\n');
const same = (text: string) => text.replace(/\r\n/g, '\n');

let scratch: string;
let registryFile: string;
let runsDir: string;
let lockDir: string;
let out: string;
let config: string;
let claudeConfig: string;

before(() => {
  scratch = mkdtempSync(path.join(tmpdir(), 'agenticos-traitees-'));
  runsDir = path.join(scratch, 'runs');
  lockDir = path.join(scratch, 'lock');
  claudeConfig = path.join(scratch, 'claude');
  out = path.join(scratch, 'out');
  config = path.join(scratch, 'config.yaml');
  for (const dir of [lockDir, runsDir, out, path.join(claudeConfig, 'projects', 'p')]) mkdirSync(dir, { recursive: true });
  writeFileSync(config, '{}\n');
  writeFileSync(path.join(claudeConfig, 'projects', 'p', `${SID}.jsonl`), '{}\n');
  registryFile = path.join(scratch, 'actions.yaml');
  writeFileSync(registryFile, [
    'actions:',
    '  - { id: source, label: Source, runner: claude, prompt: Source. }',
    '  - { id: ordinaire, label: Ordinaire, runner: claude, prompt: Bonjour. }',
    '  - { id: skill-ordinaire, label: Skill ordinaire, runner: claude, skill: product-spec }',
    '  - id: revision',
    '    label: Révision',
    '    runner: claude',
    '    prompt: "Révise la spec. {{questions}}"',
    '    params:',
    '      - { name: questions, type: questions, required: true }',
    '  - id: revision-skill',
    '    label: Révision par skill',
    '    runner: claude',
    '    skill: product-spec',
    '    skill_args: "révision {{questions}}"',
    '    params:',
    '      - { name: questions, type: questions, required: true }',
    '',
  ].join('\n'));
});
after(() => rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));

const recorded = (name: string) => path.join(out, name);
const stdin = () => readFileSync(recorded('stdin.txt'), 'utf8');

function cliRun(args: string[], scenario: string, extraEnv: NodeJS.ProcessEnv = {}) {
  for (const name of ['args.json', 'stdin.txt', 'sysprompt.md']) rmSync(recorded(name), { force: true });
  const env: NodeJS.ProcessEnv = {
    ...process.env, AGENTICOS_CONFIG: config, AGENTICOS_RUNS_DIR: runsDir, AGENTICOS_LOCK_DIR: lockDir, AGENTICOS_CLAUDE: fakeClaude,
    CLAUDE_CONFIG_DIR: claudeConfig, FAKE_CLAUDE_SCENARIO: scenario, FAKE_CLAUDE_ARGS: recorded('args.json'),
    FAKE_CLAUDE_STDIN: recorded('stdin.txt'), FAKE_CLAUDE_SYSPROMPT: recorded('sysprompt.md'), ...extraEnv,
  };
  assert.equal(env.AGENTICOS_CLAUDE, fakeClaude, 'jamais de claude réel');
  const result = spawnSync(process.execPath, [cli, ...args], { cwd: tmpdir(), encoding: 'utf8', env, timeout: 90_000 });
  const id = /^Run (\S+)/m.exec(result.stdout)?.[1];
  assert.ok(id, result.stdout + result.stderr);
  return id;
}

const metaOf = (id: string) => JSON.parse(readFileSync(path.join(runsDir, id, 'meta.json'), 'utf8')) as Record<string, any>;

function origin(): string {
  return cliRun(['run', 'source', '--registry', registryFile], 'a-repondre-deux');
}

function send(target: string, scenario = 'traitees-ok', extraEnv: NodeJS.ProcessEnv = {}): string {
  const originId = origin();
  const fingerprint = questionsFingerprint(readQuestions(metaOf(originId).questions) ?? []);
  return cliRun(['run', target, `--questions-from=${originId}`, `--expect=${fingerprint}`, '--registry', registryFile], scenario, extraEnv);
}

describe('runner : fragment _traitees.md d’une cible', () => {
  it('mode classique : préambule, fragment, outils proposables, consigne, dans cet ordre', () => {
    const id = send('revision');
    const prompt = metaOf(id).action.prompt as string;
    assert.ok(prompt.startsWith('Révise la spec. '));
    assert.equal(same(stdin()), same(`${statut}\n\n${treatedFragment}\n\nOutils proposables : aucun\n\n${prompt}`));
  });

  it('mode skill nommé : le fragment est dans le prompt système, après le préambule', () => {
    const id = send('revision-skill');
    assert.equal(same(readFileSync(path.join(runsDir, id, 'system-prompt.md'), 'utf8')), same(`${statut}\n\n${treatedFragment}\n\nOutils proposables : aucun\n\n${skillPreamble}\n`));
    assert.ok(stdin().startsWith('/product-spec révision '));
  });

  it('une suite de la cible garde le fragment (l’instantané garde les déclarations de paramètres)', () => {
    const id = send('revision', 'traitees-ok', { FAKE_CLAUDE_SESSION_ID: SID });
    const promptFile = path.join(scratch, 'suite.txt');
    writeFileSync(promptFile, 'Reprends.');
    const suite = cliRun(['continue', id, '--prompt-file', promptFile, '--registry', registryFile], 'ok');
    assert.equal(metaOf(suite).parentRunId, id);
    assert.ok(stdin().includes(treatedFragment), 'fragment dans la consigne de la suite');
    assert.ok(stdin().endsWith('Reprends.'));
  });
});

describe('non-régression M5 : action sans paramètre questions', () => {
  it('consigne (stdin) et system-prompt.md identiques aux empreintes de test/fixtures/m5/, sans trace du fragment', () => {
    cliRun(['run', 'ordinaire', '--registry', registryFile], 'ok');
    assert.equal(same(stdin()), fingerprintFile('ordinaire.stdin.txt'));
    assert.ok(!stdin().includes('traitees'));
    const id = cliRun(['run', 'skill-ordinaire', '--registry', registryFile], 'ok');
    assert.equal(same(stdin()), fingerprintFile('skill-ordinaire.stdin.txt'));
    assert.equal(same(readFileSync(path.join(runsDir, id, 'system-prompt.md'), 'utf8')), fingerprintFile('skill-ordinaire.system-prompt.md'));
  });

  it('meta.json : aucune clé de l’envoi', () => {
    const meta = metaOf(cliRun(['run', 'ordinaire', '--registry', registryFile], 'ok'));
    for (const key of ['questionsFrom', 'treatedQuestions', 'treatedQuestionsError']) assert.equal(key in meta, false, key);
  });
});
