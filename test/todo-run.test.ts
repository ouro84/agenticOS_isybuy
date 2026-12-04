// To-do Notion d'un run (#37, ADR-0030) : fragment _todo.md, todo.json écrit par le worker, non-régression M5 d'une
// action sans `fournit`. De bout en bout par le faux claude (AGENTICOS_CLAUDE) : jamais de claude réel.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { AGENDA_FILE, parseAgendaFile } from '../src/runs/agenda.ts';
import { ATTENTES_FILE, parseAttentesFile } from '../src/runs/attentes.ts';
import { providedPreamblePath } from '../src/runners/claude.ts';
import { isQuietTodoRead, parseTodoFile, TODO_FILE } from '../src/runs/todo.ts';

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
    '  - { id: agenda-jour, label: Agenda, runner: claude, prompt: Lis agenda., fournit: agenda }',
    '  - { id: attentes-jour, label: Attentes, runner: claude, prompt: Lis les attentes., fournit: attentes }',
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

describe('worker : agenda.json et attentes.json (#48, ADR-0055)', () => {
  const agendaFragment = readFileSync(path.join(root, 'prompts', '_agenda.md'), 'utf8').trimEnd();
  const attentesFragment = readFileSync(path.join(root, 'prompts', '_attentes.md'), 'utf8').trimEnd();
  const F = '```';
  const agendaBlock = JSON.stringify({
    jours: ['2026-12-04'], tronque: false,
    reunions: [{ debut: '2026-12-04T10:00:00+01:00', fin: '2026-12-04T11:00:00+01:00', titre: 'Suivi QA', lien: 'https://t.example.com/j', action: null }],
  });
  const attentesBlock = JSON.stringify({ tronque: false, items: [{ source: 'Teams', titre: 'Question', url: 'https://x.example.com/1', depuis: '2026-12-01' }] });
  const result = (status: string, name: string, body: string) => `STATUT: ${status} — lu\n\nTexte.\n\n${F}${name}\n${body}\n${F}`;
  const feedPath = (id: string, file: string) => path.join(runsDir, id, file);

  it('agenda : OK avec bloc, agenda.json écrit et revalidable ; la consigne porte _agenda.md après le préambule', () => {
    const id = cliRun('agenda-jour', 'ok', { FAKE_CLAUDE_RESULT: result('OK', 'agenda', agendaBlock) });
    assert.equal(metaOf(id).status, 'OK');
    const parsed = parseAgendaFile(JSON.parse(readFileSync(feedPath(id, AGENDA_FILE), 'utf8')));
    assert.equal(parsed?.meetings.length, 1);
    assert.equal(parsed?.meetings[0]!.start, '2026-12-04T09:00:00.000Z');
    assert.equal(existsSync(feedPath(id, ATTENTES_FILE)), false);
    assert.equal(existsSync(todoPath(id)), false);
    assert.equal(Object.keys(metaOf(id)).some((key) => /agenda/i.test(key)), false, 'aucune clé nouvelle dans meta.json');
    assert.deepEqual(readdirSync(path.join(runsDir, id)).filter((name) => name.endsWith('.tmp')), []);
    assert.equal(stdin(), `${statut}\n\n${agendaFragment}\n\nOutils proposables : aucun\n\nLis agenda.`);
  });

  it('attentes : PARTIEL tronqué, attentes.json écrit ; la consigne porte _attentes.md', () => {
    const block = JSON.stringify({ tronque: true, items: [{ source: 'Teams', titre: 'Q', url: 'https://x.example.com/1' }] });
    const id = cliRun('attentes-jour', 'ok', { FAKE_CLAUDE_RESULT: result('PARTIEL', 'attentes', block) });
    assert.equal(metaOf(id).status, 'PARTIEL');
    const parsed = parseAttentesFile(JSON.parse(readFileSync(feedPath(id, ATTENTES_FILE), 'utf8')));
    assert.equal(parsed?.truncated, true);
    assert.equal(parsed?.items.length, 1);
    assert.equal(existsSync(feedPath(id, AGENDA_FILE)), false);
    assert.equal(stdin(), `${statut}\n\n${attentesFragment}\n\nOutils proposables : aucun\n\nLis les attentes.`);
  });

  it('PANNE sans bloc : pas de fichier, ligne system au transcript, verdict conservé', () => {
    const id = cliRun('agenda-jour', 'ok', { FAKE_CLAUDE_RESULT: 'STATUT: PANNE — agenda muet' });
    assert.equal(metaOf(id).status, 'PANNE');
    assert.equal(existsSync(feedPath(id, AGENDA_FILE)), false);
    assert.match(transcript(id), /agenda : aucun bloc agenda/);
  });

  it('bloc illisible : pas de fichier, ligne system, verdict OK intact', () => {
    const id = cliRun('attentes-jour', 'ok', { FAKE_CLAUDE_RESULT: result('OK', 'attentes', '{ pas du json') });
    assert.equal(metaOf(id).status, 'OK');
    assert.equal(existsSync(feedPath(id, ATTENTES_FILE)), false);
    assert.match(transcript(id), /attentes : bloc inexploitable/);
  });

  it('un bloc agenda dans le CR d’une action sans rôle n’écrit aucun fichier ; sa consigne reste identique à l’octet', () => {
    const id = cliRun('ordinaire', 'ok', { FAKE_CLAUDE_RESULT: result('OK', 'agenda', agendaBlock) });
    assert.equal(existsSync(feedPath(id, AGENDA_FILE)), false);
    assert.equal(existsSync(feedPath(id, ATTENTES_FILE)), false);
    assert.equal(stdin(), `${statut}\n\nOutils proposables : aucun\n\nBonjour.`);
    assert.ok(!stdin().includes(agendaFragment) && !stdin().includes(attentesFragment));
  });

  it('le snapshot du run porte fournit', () => {
    assert.equal((metaOf(cliRun('agenda-jour', 'ok')).action as { provides?: string }).provides, 'agenda');
    assert.equal((metaOf(cliRun('attentes-jour', 'ok')).action as { provides?: string }).provides, 'attentes');
  });
});

describe('providedPreamblePath et lecture silencieuse (#48)', () => {
  it('providedPreamblePath : fragment du rôle todo, agenda, attentes ; null sinon', () => {
    assert.equal(providedPreamblePath('todo'), path.join(root, 'prompts', '_todo.md'));
    assert.equal(providedPreamblePath('agenda'), path.join(root, 'prompts', '_agenda.md'));
    assert.equal(providedPreamblePath('attentes'), path.join(root, 'prompts', '_attentes.md'));
    for (const other of ['recette', 'brouillon', 'pieces', 'proposition-notion', undefined, null, 'toString', '']) assert.equal(providedPreamblePath(other), null);
  });

  it('isQuietTodoRead : OK et PARTIEL silencieux pour todo, agenda, attentes ; le reste reste visible', () => {
    for (const provides of ['todo', 'agenda', 'attentes']) {
      assert.equal(isQuietTodoRead({ provides }, 'OK'), true, provides);
      assert.equal(isQuietTodoRead({ provides }, 'PARTIEL'), true, provides);
      for (const status of ['PANNE', 'ECHEC', 'TIMEOUT', 'A_REPONDRE', 'A_VALIDER']) assert.equal(isQuietTodoRead({ provides }, status), false, `${provides} ${status}`);
    }
    for (const action of [{ provides: 'recette' }, { provides: 'brouillon' }, {}, null, 'x', undefined]) assert.equal(isQuietTodoRead(action, 'OK'), false);
  });

  it('isQuietTodoRead : rapatriement cloud silencieux sur OK seulement (PARTIEL : un compte rendu n’est pas revenu)', () => {
    assert.equal(isQuietTodoRead({ provides: 'depots' }, 'OK'), true);
    for (const status of ['PARTIEL', 'PANNE', 'ECHEC']) assert.equal(isQuietTodoRead({ provides: 'depots' }, status), false, status);
  });
});
