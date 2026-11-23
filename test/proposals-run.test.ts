// Propositions d'un run (M3 lot C, ADR-0015) : ligne « Outils proposables », A_VALIDER lu par le worker, meta.json,
// suite simple, CR plafonné. De bout en bout par le faux claude (AGENTICOS_CLAUDE) : jamais de claude réel.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import type { ClaudeAction, ClaudeSnapshot } from '../src/registry/schema.ts';
import { LaunchError } from '../src/runners/process.ts';
import { proposableToolsLine, runClaude } from '../src/runners/claude.ts';
import { buildContinuation } from '../src/runs/continue.ts';
import { capReportBody, MAX_REPORT_BODY_BYTES } from '../src/runs/report.ts';
import { normalizeMeta } from '../src/runs/store.ts';
import type { RunMeta } from '../src/runs/store.ts';

const root = path.join(import.meta.dirname, '..');
const cli = path.join(root, 'src', 'cli.ts');
const fakeClaude = path.join(import.meta.dirname, 'fixtures', 'fake-claude.mjs');
const SID = '0f8e2c1a-1111-4222-8333-44445555cccc';
const T1 = 'mcp__claude_ai_Atlassian_MCP__editJiraIssue';
const T2 = 'mcp__claude_ai_Atlassian_MCP__addOrEditJiraIssueComment';
const T3 = 'mcp__claude_ai_Atlassian_MCP__transitionJiraIssue';

const statut = readFileSync(path.join(root, 'prompts', '_statut.md'), 'utf8').trimEnd();
const skillPreamble = readFileSync(path.join(root, 'prompts', '_skill.md'), 'utf8').trimEnd();

let scratch: string;
let regDir: string;
let registryFile: string;
let runsDir: string;
let lockDir: string;
let config: string;
let out: string;

before(() => {
  scratch = mkdtempSync(path.join(tmpdir(), 'agenticos-proposals-'));
  regDir = path.join(scratch, 'reg');
  runsDir = path.join(scratch, 'runs');
  lockDir = path.join(scratch, 'lock');
  config = path.join(scratch, 'config');
  out = path.join(scratch, 'out');
  for (const dir of [regDir, lockDir, out, path.join(config, 'projects', 'p')]) mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(regDir, 'SKILL.md'), '---\nname: revue\n---\n# Revue\nCorps du skill.\n');
  registryFile = path.join(regDir, 'actions.yaml');
  writeFileSync(registryFile, [
    'actions:',
    `  - { id: propose, label: Propose, runner: claude, prompt: Bonjour., proposable_tools: [${T1}, ${T2}] }`,
    '  - { id: aucun, label: Aucun, runner: claude, prompt: Bonjour. }',
    `  - { id: skill-propose, label: Skill propose, runner: claude, skill: product-spec, proposable_tools: [${T1}] }`,
    `  - { id: fichier-propose, label: Fichier propose, runner: claude, skill_file: SKILL.md, proposable_tools: [${T1}] }`,
    '',
  ].join('\n'));
});
after(() => rmSync(scratch, { recursive: true, force: true }));

const recorded = (name: string) => path.join(out, name);

function cliRun(args: string[], extra: NodeJS.ProcessEnv = {}, input?: string) {
  for (const name of ['args.json', 'stdin.txt', 'sysprompt.md']) rmSync(recorded(name), { force: true });
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    AGENTICOS_RUNS_DIR: runsDir,
    AGENTICOS_LOCK_DIR: lockDir,
    AGENTICOS_CLAUDE: fakeClaude,
    CLAUDE_CONFIG_DIR: config,
    FAKE_CLAUDE_ARGS: recorded('args.json'),
    FAKE_CLAUDE_STDIN: recorded('stdin.txt'),
    FAKE_CLAUDE_SYSPROMPT: recorded('sysprompt.md'),
    ...extra,
  };
  assert.equal(env.AGENTICOS_CLAUDE, fakeClaude, 'jamais de claude réel');
  const result = spawnSync(process.execPath, [cli, ...args, '--registry', registryFile], {
    cwd: tmpdir(), encoding: 'utf8', env, ...(input !== undefined && { input }), timeout: 60_000,
  });
  return { code: result.status, stdout: result.stdout, stderr: result.stderr, id: /^Run (\S+)/m.exec(result.stdout)?.[1] };
}

const readMetaOf = (id: string) => JSON.parse(readFileSync(path.join(runsDir, id, 'meta.json'), 'utf8')) as RunMeta;
const stdin = () => readFileSync(recorded('stdin.txt'), 'utf8');
const sysprompt = () => readFileSync(recorded('sysprompt.md'), 'utf8');

async function waitFinal(id: string, timeoutMs = 30_000): Promise<RunMeta> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const meta = readMetaOf(id);
    if (meta.status !== 'EN_COURS') return meta;
    if (Date.now() > deadline) throw new Error(`run ${id} toujours EN_COURS`);
    await sleep(100);
  }
}

describe('worker : propositions d’un verdict A_VALIDER', () => {
  it('a-valider : deux propositions sans issue, pas d’erreur, statut A_VALIDER', () => {
    const result = cliRun(['run', 'propose'], { FAKE_CLAUDE_SCENARIO: 'a-valider' });
    assert.equal(result.code, 3, result.stderr);
    const meta = readMetaOf(result.id!);
    assert.equal(meta.status, 'A_VALIDER');
    assert.equal(meta.proposalsError, null);
    assert.equal(meta.proposals!.length, 2);
    assert.deepEqual(meta.proposals!.map((item) => [item.n, item.tool, item.target, item.issue]), [
      [1, T1, 'IDT-1234', null],
      [2, T2, 'IDT-1234', null],
    ]);
    assert.equal(meta.proposals![0].preview, 'labels : ajouter « a-affiner »');
    assert.equal(meta.authorization, null);
    assert.equal(meta.schemaVersion, 1);
  });

  it('a-valider-piege : l’outil large porte une issue, les autres items restent cochables', () => {
    const meta = readMetaOf(cliRun(['run', 'propose'], { FAKE_CLAUDE_SCENARIO: 'a-valider-piege' }).id!);
    assert.equal(meta.status, 'A_VALIDER');
    assert.equal(meta.proposals!.length, 3);
    assert.equal(meta.proposals![0].issue, null);
    assert.equal(meta.proposals![1].tool, 'Bash(*)');
    assert.notEqual(meta.proposals![1].issue, null);
    assert.equal(meta.proposals![2].issue, null);
  });

  it('a-valider-sans-bloc : proposals null, proposalsError renseigné, verdict inchangé', () => {
    const meta = readMetaOf(cliRun(['run', 'propose'], { FAKE_CLAUDE_SCENARIO: 'a-valider-sans-bloc' }).id!);
    assert.equal(meta.status, 'A_VALIDER');
    assert.equal(meta.proposals, null);
    assert.match(meta.proposalsError!, /Aucun bloc/);
  });

  it('verdict OK avec un bloc dans le rapport : les deux champs restent null', () => {
    const result = cliRun(['run', 'propose'], { FAKE_CLAUDE_SCENARIO: 'ok-avec-bloc' });
    assert.equal(result.code, 0, result.stderr);
    const meta = readMetaOf(result.id!);
    assert.equal(meta.status, 'OK');
    assert.equal(meta.proposals, null);
    assert.equal(meta.proposalsError, null);
  });

  it('CR de plus de 1 Mo : report.md tronqué avec la taille d’origine, propositions lues sur le texte complet', () => {
    const PAD = 700_000;
    const fixture = JSON.parse(readFileSync(path.join(root, 'test', 'fixtures', 'claude', 'a-valider.jsonl'), 'utf8').trim().split('\n')[2]) as { result: string };
    const cut = fixture.result.indexOf('\n');
    const original = `${fixture.result.slice(0, cut)}\n${'é'.repeat(PAD)}${fixture.result.slice(cut)}`;
    const size = Buffer.byteLength(original, 'utf8');
    assert.ok(size > MAX_REPORT_BODY_BYTES);
    const result = cliRun(['run', 'propose'], { FAKE_CLAUDE_SCENARIO: 'a-valider', FAKE_CLAUDE_PAD: String(PAD) });
    const meta = readMetaOf(result.id!);
    assert.equal(meta.status, 'A_VALIDER');
    assert.equal(meta.proposals!.length, 2, 'le bloc, au-delà du plafond, est analysé avant la troncature');
    const report = readFileSync(path.join(runsDir, result.id!, 'report.md'), 'utf8');
    assert.ok(!report.includes('�'), 'coupe sur une frontière de caractère');
    assert.ok(report.includes(`${size} octets à l'origine`), 'taille d’origine dans la note');
    assert.ok(!report.includes('```propositions'), 'le bloc tronqué n’est plus dans le CR');
    assert.ok(Buffer.byteLength(report, 'utf8') < MAX_REPORT_BODY_BYTES + 4_000);
    assert.match(report, /> Compte rendu tronqué par AgenticOS/);
  });
});

describe('worker : questions d’un CR (#29)', () => {
  it('a-repondre : statut A_REPONDRE, une question, pas de propositions', () => {
    const result = cliRun(['run', 'propose'], { FAKE_CLAUDE_SCENARIO: 'a-repondre' });
    const meta = readMetaOf(result.id!);
    assert.equal(meta.status, 'A_REPONDRE');
    assert.equal(meta.questions!.length, 1);
    assert.equal(meta.questions![0].id, 'q1');
    assert.equal(meta.questionsError, null);
    assert.equal(meta.proposals, null);
  });

  it('A_REPONDRE avec un bloc propositions : les propositions ne sont jamais lues', () => {
    const meta = readMetaOf(cliRun(['run', 'propose'], { FAKE_CLAUDE_SCENARIO: 'a-repondre-avec-propositions' }).id!);
    assert.equal(meta.status, 'A_REPONDRE');
    assert.equal(meta.questions!.length, 1);
    assert.equal(meta.proposals, null);
    assert.equal(meta.proposalsError, null);
  });

  it('OK avec un bloc questions : questions rangées, statut OK', () => {
    const meta = readMetaOf(cliRun(['run', 'propose'], { FAKE_CLAUDE_SCENARIO: 'ok-avec-questions' }).id!);
    assert.equal(meta.status, 'OK');
    assert.equal(meta.questions!.length, 1);
  });

  it('bloc questions présent mais inutilisable : questions null, questionsError renseigné', () => {
    const meta = readMetaOf(cliRun(['run', 'propose'], { FAKE_CLAUDE_SCENARIO: 'ok-questions-invalides' }).id!);
    assert.equal(meta.questions, null);
    assert.match(meta.questionsError!, /JSON/);
  });

  it('CR sans aucune question : questions et questionsError à null', () => {
    const meta = readMetaOf(cliRun(['run', 'propose'], { FAKE_CLAUDE_SCENARIO: 'ok' }).id!);
    assert.equal(meta.questions, null);
    assert.equal(meta.questionsError, null);
  });
});

describe('capReportBody', () => {
  it('inchangé s’il tient ; sinon coupé sur une frontière de caractère, note en fin', () => {
    assert.equal(capReportBody('abc', 3), 'abc');
    const body = 'é'.repeat(10); // 20 octets
    const cap5 = capReportBody(body, 5); // coupe au milieu du 3e caractère : reculer à 4 octets
    assert.ok(cap5.startsWith('éé\n\n> Compte rendu tronqué par AgenticOS : 20 octets à l\'origine, 4 conservés.'), cap5);
    assert.ok(!cap5.includes('�'));
    assert.ok(capReportBody(body, 6).startsWith('ééé\n\n'));
    assert.ok(capReportBody('a'.repeat(9), 4).startsWith('aaaa\n\n> '));
  });
});

describe('runner : ligne « Outils proposables »', () => {
  it('mode classique : entre le préambule et la consigne, avec la liste puis avec « aucun »', () => {
    assert.equal(cliRun(['run', 'propose']).code, 0);
    assert.equal(stdin(), `${statut}\n\nOutils proposables : ${T1}, ${T2}\n\nBonjour.`);
    assert.equal(cliRun(['run', 'aucun']).code, 0);
    assert.equal(stdin(), `${statut}\n\nOutils proposables : aucun\n\nBonjour.`);
  });

  it('skill nommé : dans le prompt système, entre _statut.md et _skill.md ; stdin = la commande seule', () => {
    assert.equal(cliRun(['run', 'skill-propose']).code, 0);
    assert.equal(stdin(), '/product-spec');
    assert.equal(sysprompt(), `${statut}\n\nOutils proposables : ${T1}\n\n${skillPreamble}\n`);
  });

  it('skill_file : sur stdin, entre le préambule et _skill.md', () => {
    assert.equal(cliRun(['run', 'fichier-propose']).code, 0);
    assert.ok(stdin().startsWith(`${statut}\n\nOutils proposables : ${T1}\n\n${skillPreamble}\n\nApplique le skill ci-dessous.`), stdin().slice(0, 200));
    assert.equal(existsSync(recorded('sysprompt.md')), false);
  });

  it('nom d’outil invalide dans l’instantané → LaunchError, claude jamais lancé', async () => {
    const snapshot = {
      id: 'x', label: 'x', provider: 'P', runner: 'claude', cwd: regDir, params: [], timeoutMs: 10_000, allowedTools: [], outputs: [],
      prompt: 'Bonjour.', source: { file: 'f', line: 1 },
    } as ClaudeSnapshot;
    const run = (tools: unknown) => runClaude({ ...snapshot, proposableTools: tools as string[] }, {
      onSpawn: () => assert.fail('claude lancé'), onEvent: () => {}, onSession: () => {}, env: { AGENTICOS_CLAUDE: fakeClaude },
    });
    for (const tools of [['Bash(*)'], ['mcp__x__*'], [T1, 'mcp__x__a b'], ['--settings'], [42], 'mcp__x__a']) {
      await assert.rejects(run(tools), (error) => error instanceof LaunchError && /proposable/.test(error.message), JSON.stringify(tools));
    }
    assert.equal(proposableToolsLine({ proposableTools: [T1] }), `Outils proposables : ${T1}`);
    assert.equal(proposableToolsLine({}), 'Outils proposables : aucun');
    assert.equal(proposableToolsLine({ proposableTools: [] }), 'Outils proposables : aucun');
  });
});

describe('suite simple : proposableTools', () => {
  const registryAction = (proposableTools?: string[]) => ({
    id: 'propose', label: 'Propose', provider: 'P', runner: 'claude', cwd: regDir, params: [], timeoutMs: 60_000, allowedTools: ['Read'], outputs: [],
    prompt: 'Bonjour.', source: { file: 'f', line: 1 }, ...(proposableTools && { proposableTools }),
  }) as ClaudeAction;
  const parent = (proposableTools?: unknown) => ({
    status: 'A_VALIDER' as const, sessionId: SID,
    action: { ...registryAction(), prompt: 'Bonjour.', ...(proposableTools !== undefined && { proposableTools }) } as ClaudeSnapshot,
  });

  it('ceux du registre au départ de la suite (ADR-0022), ordre du registre ; forçable à vide pour une suite autorisée', () => {
    const suite = buildContinuation(parent([T2, 'mcp__x__retire', T1]), 'Suite.', registryAction([T1, T2, T3]));
    assert.deepEqual(suite.proposableTools, [T1, T2, T3]);
    assert.deepEqual(buildContinuation(parent([T1]), 'Suite.', registryAction([T2])).proposableTools, [T2], 'ajouté au registre : gagné');
    assert.deepEqual(buildContinuation(parent([T1]), 'Suite.', registryAction()).proposableTools, [], 'retiré du registre : perdu');
    assert.deepEqual(buildContinuation(parent(), 'Suite.', registryAction([T1])).proposableTools, [T1], 'parent sans le champ');
    assert.deepEqual(buildContinuation(parent([T1, 'mcp__x__forge']), 'Suite.', registryAction([T1])).proposableTools, [T1], 'parent trafiqué');
    assert.deepEqual(buildContinuation(parent([T1, T2]), 'Suite.', registryAction([T1, T2]), [], { noProposals: true }).proposableTools, []);
  });

  it('CLI : la ligne de la suite liste les outils proposables du registre, pas ceux du parent', async () => {
    writeFileSync(path.join(config, 'projects', 'p', `${SID}.jsonl`), '{}\n');
    const first = cliRun(['run', 'propose'], { FAKE_CLAUDE_SESSION_ID: SID });
    const base = readMetaOf(first.id!);
    const id = `${base.id.slice(0, 15)}-fab-inter`;
    mkdirSync(path.join(runsDir, id));
    writeFileSync(path.join(runsDir, id, 'meta.json'), JSON.stringify({
      ...base, id, action: { ...base.action, proposableTools: [T2, T3, T1] },
    }));
    const next = cliRun(['continue', id], {}, 'Précision.');
    assert.equal(next.code, 0, next.stderr);
    const suite = await waitFinal(next.id!);
    assert.deepEqual((suite.action as ClaudeSnapshot).proposableTools, [T1, T2]);
    assert.equal(stdin(), `${statut}\n\nOutils proposables : ${T1}, ${T2}\n\nPrécision.`);
  });
});

describe('meta.json : champs de M3', () => {
  const base = {
    id: '20261117-100000-x-abcd', actionId: 'x', status: 'OK', createdAt: '2026-11-17T10:00:00.000Z', schemaVersion: 1,
    action: { id: 'x', runner: 'claude' }, runner: 'claude',
  };

  it('meta.json ancien sans les nouveaux champs : relu sans erreur, valeurs null', () => {
    const meta = normalizeMeta(base)!;
    assert.equal(meta.proposals, null);
    assert.equal(meta.proposalsError, null);
    assert.equal(meta.authorization, null);
  });

  it('formes valides conservées, formes invalides ramenées à null', () => {
    const proposals = [{ n: 1, tool: T1, target: 'IDT-1', preview: 'x', previewTruncated: false, issue: null }];
    const authorization = { allowed: [1], refused: [2], tools: [T1], at: '2026-11-17T10:05:00.000Z' };
    const good = normalizeMeta({ ...base, proposals, proposalsError: 'x', authorization })!;
    assert.deepEqual(good.proposals, proposals);
    assert.equal(good.proposalsError, 'x');
    assert.deepEqual(good.authorization, authorization);
    const bad = normalizeMeta({ ...base, proposals: [{ n: 'un' }], proposalsError: 5, authorization: { allowed: 'x', refused: [], tools: [], at: 'a' } })!;
    assert.equal(bad.proposals, null);
    assert.equal(bad.proposalsError, null);
    assert.equal(bad.authorization, null);
    assert.equal(normalizeMeta({ ...base, proposals: 'oui' })!.proposals, null);
  });
});
