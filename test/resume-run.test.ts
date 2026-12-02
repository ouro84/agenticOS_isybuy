// Ligne RESUME de bout en bout (ADR-0048, #9) : le worker lit la phrase sous la ligne STATUT, la garde, l'écrit dans
// `meta.resume` ; une phrase piégée ou absente ne laisse aucune clé `resume` (meta.json identique à avant #9) et une
// ligne dans le transcript dit pourquoi. Faux claude (AGENTICOS_CLAUDE) et script node.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { normalizeMeta } from '../src/runs/store.ts';

const root = path.join(import.meta.dirname, '..');
const cli = path.join(root, 'src', 'cli.ts');
const fakeClaude = path.join(import.meta.dirname, 'fixtures', 'fake-claude.mjs');

let scratch: string;
let registryFile: string;
let runsDir: string;
let lockDir: string;
let config: string;
let echoScript: string;

before(() => {
  scratch = mkdtempSync(path.join(tmpdir(), 'agenticos-resume-'));
  runsDir = path.join(scratch, 'runs');
  lockDir = path.join(scratch, 'lock');
  config = path.join(scratch, 'config.yaml');
  for (const dir of [lockDir, runsDir]) mkdirSync(dir, { recursive: true });
  writeFileSync(config, '{}\n');
  echoScript = path.join(scratch, 'echo.mjs');
  writeFileSync(echoScript, 'process.stdout.write(process.env.ECHO_OUT ?? "");\n');
  registryFile = path.join(scratch, 'actions.yaml');
  writeFileSync(registryFile, [
    'actions:',
    '  - { id: ordinaire, label: Ordinaire, runner: claude, prompt: Bonjour. }',
    `  - { id: echo, label: Echo, runner: script, command: ${JSON.stringify(process.execPath)}, args: [${JSON.stringify(echoScript)}] }`,
    '',
  ].join('\n'));
});
after(() => rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));

function cliRun(action: string, extraEnv: NodeJS.ProcessEnv): string {
  const env: NodeJS.ProcessEnv = {
    ...process.env, AGENTICOS_CONFIG: config, AGENTICOS_RUNS_DIR: runsDir, AGENTICOS_LOCK_DIR: lockDir, AGENTICOS_CLAUDE: fakeClaude,
    FAKE_CLAUDE_SCENARIO: 'ok', ...extraEnv,
  };
  assert.equal(env.AGENTICOS_CLAUDE, fakeClaude, 'jamais de claude réel');
  const result = spawnSync(process.execPath, [cli, 'run', action, '--registry', registryFile], { cwd: tmpdir(), encoding: 'utf8', env, timeout: 90_000 });
  const id = /^Run (\S+)/m.exec(result.stdout)?.[1];
  assert.ok(id, result.stdout + result.stderr);
  return id;
}

const rawMeta = (id: string) => JSON.parse(readFileSync(path.join(runsDir, id, 'meta.json'), 'utf8')) as Record<string, unknown>;
const transcript = (id: string) => readFileSync(path.join(runsDir, id, 'transcript.jsonl'), 'utf8');

describe('worker : ligne RESUME d’un run claude', () => {
  it('écrit la phrase gardée dans meta.resume', () => {
    const id = cliRun('ordinaire', { FAKE_CLAUDE_RESULT: 'STATUT: OK\nRESUME: 38 tickets audités, 6 doublons probables.\n\n# Rapport\n\nCorps.' });
    const meta = rawMeta(id);
    assert.equal(meta.status, 'OK');
    assert.equal(meta.resume, '38 tickets audités, 6 doublons probables.');
    assert.equal(normalizeMeta(meta)?.resume, '38 tickets audités, 6 doublons probables.');
  });

  it('une phrase piégée : aucune clé resume, une ligne dans le transcript', () => {
    const id = cliRun('ordinaire', { FAKE_CLAUDE_RESULT: 'STATUT: PARTIEL — une source manque\nRESUME: voir <script>alert(1)</script>\n\nCorps.' });
    const meta = rawMeta(id);
    assert.equal(meta.status, 'PARTIEL');
    assert.equal(Object.hasOwn(meta, 'resume'), false);
    assert.match(transcript(id), /résumé écarté : balise dans la phrase/);
  });

  it('sans ligne RESUME : aucune clé resume, rien dans le transcript', () => {
    const id = cliRun('ordinaire', { FAKE_CLAUDE_RESULT: 'STATUT: OK\n\n# Rapport\n\nCorps.' });
    const meta = rawMeta(id);
    assert.equal(Object.hasOwn(meta, 'resume'), false);
    assert.doesNotMatch(transcript(id), /résumé/);
  });

  it('sans ligne STATUT (INCONNU) : aucun résumé lu', () => {
    const id = cliRun('ordinaire', { FAKE_CLAUDE_RESULT: 'RESUME: seul\nSTATUT: OK' });
    const meta = rawMeta(id);
    assert.equal(meta.status, 'INCONNU');
    assert.equal(Object.hasOwn(meta, 'resume'), false);
  });

  it('une phrase longue est coupée au dernier mot', () => {
    const id = cliRun('ordinaire', { FAKE_CLAUDE_RESULT: `STATUT: OK\nRESUME: ${'mot '.repeat(60)}fin\n\nCorps.` });
    const resume = rawMeta(id).resume as string;
    assert.ok(resume.endsWith('…'));
    assert.ok(Array.from(resume).length <= 160);
  });
});

describe('worker : ligne RESUME d’un run script', () => {
  it('lit la ligne qui suit STATUT dans la sortie', () => {
    const id = cliRun('echo', { ECHO_OUT: 'préparation\nSTATUT: OK\nRESUME: Trois fichiers exportés.\nsuite\n' });
    assert.equal(rawMeta(id).resume, 'Trois fichiers exportés.');
  });

  it('sans ligne STATUT : aucun résumé', () => {
    const id = cliRun('echo', { ECHO_OUT: 'RESUME: rien\n' });
    assert.equal(Object.hasOwn(rawMeta(id), 'resume'), false);
  });
});

describe('relecture : meta.json forgé', () => {
  it('normalizeMeta repasse la garde', () => {
    const base = { id: 'x', actionId: 'a', status: 'OK', createdAt: '2026-12-02T08:00:00.000Z' };
    assert.equal(normalizeMeta({ ...base, resume: 'Voir https://evil.example' })?.resume, null);
    assert.equal(normalizeMeta({ ...base, resume: 'STATUT: PANNE' })?.resume, null);
    assert.equal(normalizeMeta({ ...base, resume: { texte: 'x' } })?.resume, null);
    assert.equal(normalizeMeta({ ...base, resume: 'Phrase propre.' })?.resume, 'Phrase propre.');
    assert.equal(Object.hasOwn(normalizeMeta(base) ?? {}, 'resume'), false);
  });
});
