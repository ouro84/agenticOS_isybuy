// Bloc `traitees` d'un run (#30, ADR-0031, lot B) : le worker écrit `treatedQuestions` et `treatedQuestionsError` dans
// meta.json, pour une action à paramètre `questions` seulement, filtrés aux ids envoyés (ceux de la racine pour une suite).
// De bout en bout par le faux claude (AGENTICOS_CLAUDE) : jamais de claude réel.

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

let scratch: string;
let registryFile: string;
let runsDir: string;
let lockDir: string;
let config: string;
let claudeConfig: string;

before(() => {
  scratch = mkdtempSync(path.join(tmpdir(), 'agenticos-treated-'));
  runsDir = path.join(scratch, 'runs');
  lockDir = path.join(scratch, 'lock');
  claudeConfig = path.join(scratch, 'claude');
  config = path.join(scratch, 'config.yaml');
  for (const dir of [lockDir, runsDir, path.join(claudeConfig, 'projects', 'p')]) mkdirSync(dir, { recursive: true });
  writeFileSync(config, '{}\n');
  writeFileSync(path.join(claudeConfig, 'projects', 'p', `${SID}.jsonl`), '{}\n');
  registryFile = path.join(scratch, 'actions.yaml');
  writeFileSync(registryFile, [
    'actions:',
    '  - { id: source, label: Source, runner: claude, prompt: Source. }',
    '  - id: revision',
    '    label: Révision',
    '    runner: claude',
    '    prompt: "Révise la spec. {{questions}}"',
    '    params:',
    '      - { name: questions, type: questions, required: true }',
    '',
  ].join('\n'));
});
after(() => rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));

function cliRun(args: string[], extraEnv: NodeJS.ProcessEnv = {}) {
  const env: NodeJS.ProcessEnv = {
    ...process.env, AGENTICOS_CONFIG: config, AGENTICOS_RUNS_DIR: runsDir, AGENTICOS_LOCK_DIR: lockDir, AGENTICOS_CLAUDE: fakeClaude,
    CLAUDE_CONFIG_DIR: claudeConfig, ...extraEnv,
  };
  assert.equal(env.AGENTICOS_CLAUDE, fakeClaude, 'jamais de claude réel');
  const result = spawnSync(process.execPath, [cli, ...args], { cwd: tmpdir(), encoding: 'utf8', env, timeout: 90_000 });
  const id = /^Run (\S+)/m.exec(result.stdout)?.[1];
  return { code: result.status, stdout: result.stdout, stderr: result.stderr, id };
}

const metaOf = (id: string) => JSON.parse(readFileSync(path.join(runsDir, id, 'meta.json'), 'utf8')) as Record<string, any>;
const transcript = (id: string) => readFileSync(path.join(runsDir, id, 'transcript.jsonl'), 'utf8');

function origin(): string {
  const result = cliRun(['run', 'source', '--registry', registryFile], { FAKE_CLAUDE_SCENARIO: 'a-repondre-deux' });
  assert.ok(result.id, result.stdout + result.stderr);
  return result.id;
}

function send(originId: string, scenario: string, extraEnv: NodeJS.ProcessEnv = {}): string {
  const fingerprint = questionsFingerprint(readQuestions(metaOf(originId).questions) ?? []);
  const result = cliRun(['run', 'revision', `--questions-from=${originId}`, `--expect=${fingerprint}`, '--registry', registryFile], { FAKE_CLAUDE_SCENARIO: scenario, ...extraEnv });
  assert.ok(result.id, result.stdout + result.stderr);
  return result.id;
}

function continueRun(parent: string, scenario: string): string {
  const promptFile = path.join(scratch, `suite-${parent}.txt`);
  writeFileSync(promptFile, 'Reprends.');
  const result = cliRun(['continue', parent, '--prompt-file', promptFile, '--registry', registryFile], { FAKE_CLAUDE_SCENARIO: scenario });
  assert.ok(result.id, result.stdout + result.stderr);
  return result.id;
}

describe('worker : bloc traitees d’une cible', () => {
  it('un id hors envoi est écarté de treatedQuestions, avec une ligne system ; le verdict reste celui de l’agent', () => {
    const target = send(origin(), 'traitees-ok');
    const meta = metaOf(target);
    assert.equal(meta.status, 'OK');
    assert.deepEqual(meta.treatedQuestions, [{ id: 'q1', summary: 'La section 3 couvre le périmètre.' }]);
    assert.equal(meta.treatedQuestionsError, null);
    assert.match(transcript(target), /id zz absent des questions envoyées/);
  });

  it('sans bloc traitees : treatedQuestions null, pas d’erreur', () => {
    const target = send(origin(), 'ok');
    const meta = metaOf(target);
    assert.equal(meta.treatedQuestions, null);
    assert.equal(meta.treatedQuestionsError, null);
    assert.equal(meta.status, 'OK');
  });
});

describe('worker : suite (Continuer) d’une cible', () => {
  it('filtre sur les ids de la racine, relus dans son meta.json', () => {
    const target = send(origin(), 'traitees-ok', { FAKE_CLAUDE_SESSION_ID: SID });
    assert.equal(metaOf(target).sessionId, SID);
    const suite = continueRun(target, 'traitees-deux');
    const meta = metaOf(suite);
    assert.equal(meta.parentRunId, target);
    assert.equal('questionsFrom' in meta, false, 'la suite ne porte pas le lien');
    assert.deepEqual(meta.treatedQuestions, [{ id: 'q2', summary: 'La section 4 donne l\'échéance.' }]);
    assert.match(transcript(suite), /id qx absent des questions envoyées/);
  });

  it('questionsFrom de la racine mal formé (meta.json modifié) : aucun id envoyé, rien de traité, sans exception', () => {
    const target = send(origin(), 'traitees-ok', { FAKE_CLAUDE_SESSION_ID: SID });
    const file = path.join(runsDir, target, 'meta.json');
    writeFileSync(file, JSON.stringify({ ...metaOf(target), questionsFrom: { runId: 'x', fingerprint: 'nope', ids: [] } }, null, 2));
    const suite = continueRun(target, 'traitees-deux');
    const meta = metaOf(suite);
    assert.equal(meta.status, 'OK');
    assert.deepEqual(meta.treatedQuestions, []);
    assert.match(transcript(suite), /id q2 absent des questions envoyées/);
  });
});

describe('worker : une action sans paramètre questions', () => {
  it('un bloc traitees dans son CR n’écrit ni treatedQuestions ni treatedQuestionsError', () => {
    const result = cliRun(['run', 'source', '--registry', registryFile], { FAKE_CLAUDE_SCENARIO: 'traitees-ok' });
    assert.ok(result.id);
    const meta = metaOf(result.id);
    assert.equal('treatedQuestions' in meta, false);
    assert.equal('treatedQuestionsError' in meta, false);
    assert.doesNotMatch(transcript(result.id), /traitées/);
  });
});
