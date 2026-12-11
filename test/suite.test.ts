// Module « suite d'un run » (#191) : refus préfixés par genre, une seule lecture du parent (écarts gardés explicites),
// ordre des étapes, plan de lancement de Continuer et d'Autoriser, héritage de Rejouer. En process, sans faux claude.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import type { Action, ClaudeAction, ScriptAction } from '../src/registry/schema.ts';
import { proposalsFingerprint, readProposals } from '../src/runs/proposals.ts';
import type { Proposal } from '../src/runs/proposals.ts';
import { takeRunsSnapshot } from '../src/runs/reader.ts';
import type { RunsSnapshot } from '../src/runs/reader.ts';
import type { RunMeta } from '../src/runs/store.ts';
import { NOTE_LIMIT, planRun, planSuite, PROMPT_LIMIT, readSuiteParent } from '../src/runs/suite.ts';
import type { PromptLimit, SuiteInput, SuiteIo } from '../src/runs/suite.ts';

const SID = '0f8e2c1a-1111-4222-8333-44445555eeee';
const T1 = 'mcp__claude_ai_Atlassian_MCP__editJiraIssue';
const FP = 'a'.repeat(64);
const PARENT = '20261201-100000-agent-abcd';

let scratch: string;
let runs: string;
let subjects: string;
let configDir: string;
let workDir: string;
const saved: Record<string, string | undefined> = {};

before(() => {
  scratch = mkdtempSync(path.join(tmpdir(), 'izy-os-suite-'));
  runs = path.join(scratch, 'runs');
  subjects = path.join(scratch, 'sujets');
  configDir = path.join(scratch, 'claude-config');
  workDir = path.join(scratch, 'work');
  for (const dir of [runs, subjects, workDir, path.join(configDir, 'projects', 'C--projet')]) mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(configDir, 'projects', 'C--projet', `${SID}.jsonl`), '{}\n');
  for (const id of ['sujet-a', 'sujet-b']) {
    mkdirSync(path.join(subjects, id));
    writeFileSync(path.join(subjects, id, 'sujet.yaml'), `titre: Sujet ${id}\nparcours: produit\nstatut: actif\njira: [IDT-5]\n`);
  }
  for (const name of ['IZY_OS_RUNS_DIR', 'IZY_OS_SUBJECTS_DIR']) saved[name] = process.env[name];
  process.env.IZY_OS_RUNS_DIR = runs;
  process.env.IZY_OS_SUBJECTS_DIR = subjects;
});

after(() => {
  for (const [name, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  rmSync(scratch, { recursive: true, force: true });
});

const claudeAction = (overrides: Partial<ClaudeAction> = {}): ClaudeAction => ({
  id: 'agent', label: 'Agent', runner: 'claude', provider: 'P', cwd: workDir, params: [], timeoutMs: 60_000,
  allowedTools: ['Read'], outputs: [], outputRoots: [], prompt: 'Consigne', model: 'haiku', source: { file: 'f', line: 1 }, ...overrides,
});

const item = (n: number): Proposal => ({ n, tool: T1, target: `IDT-${n}`, preview: 'labels', previewTruncated: false, issue: null });

const parentMeta = (overrides: Partial<RunMeta> & Record<string, unknown> = {}): RunMeta => ({
  schemaVersion: 1, id: PARENT, actionId: 'agent', provider: 'P', runner: 'claude', params: { a: '1' },
  action: claudeAction(), invocation: { argv: [], cwd: workDir, detached: true },
  status: 'OK', cause: null, createdAt: '2026-12-01T09:00:00.000Z', startedAt: '2026-12-01T09:00:01.000Z', queuedAt: null,
  host: 'PC-TEST', endedAt: '2026-12-01T09:01:00.000Z', durationMs: 59_000, exitCode: 0, pid: 1, childPid: 2,
  costUsd: 0.1, sessionId: SID, parentRunId: null, permissionDenials: null, outputs: null,
  ...overrides,
} as RunMeta);

function writeRun(id: string, content: unknown): void {
  mkdirSync(path.join(runs, id), { recursive: true });
  writeFileSync(path.join(runs, id, 'meta.json'), typeof content === 'string' ? content : JSON.stringify(content), 'utf8');
}

const io = (overrides: Partial<SuiteIo> = {}): SuiteIo => ({ loadActions: () => [claudeAction()], host: 'pc-test', configDir, ...overrides });
const prompt = (text: string, seen?: PromptLimit[]): SuiteInput['readPrompt'] => async (limit) => {
  seen?.push(limit);
  return { bytes: Buffer.from(text, 'utf8') };
};
const noRegistry = (): readonly Action[] => {
  throw new Error('registre lu trop tôt');
};
const messageOf = (outcome: Awaited<ReturnType<typeof planSuite>>): string => (outcome.ok ? 'plan' : outcome.message);

describe('planSuite : formes de l’entrée, avant toute lecture', () => {
  const cases: [Parameters<typeof planSuite>[0], SuiteInput, string][] = [
    ['continuer', { expect: FP }, 'Continuer impossible : --expect ne s’emploie qu’avec --allow'],
    ['autoriser', { allow: '1,x' }, 'Autoriser impossible : --allow attend des numéros de proposition séparés par des virgules, par exemple 1,3'],
    ['autoriser', { allow: '1,1', expect: FP }, 'Autoriser impossible : --allow : un numéro est donné deux fois'],
    ['autoriser', { allow: '1' }, 'Autoriser impossible : --expect <empreinte des propositions affichées> est obligatoire avec --allow'],
    ['autoriser', { allow: '1', expect: 'ABC' }, 'Autoriser impossible : --expect attend l’empreinte des propositions (64 caractères hexadécimaux minuscules)'],
    ['auto', { allow: '1', expect: FP }, 'Automatique impossible : --auto exclut --allow'],
    ['auto', { promptFile: 'x.txt', expect: FP }, 'Automatique impossible : --auto exclut --prompt-file : la consigne est composée par le CLI'],
    ['auto', {}, 'Automatique impossible : --expect <empreinte des questions ou des propositions> est obligatoire avec --auto'],
    ['auto', { expect: 'zz' }, 'Automatique impossible : --expect attend une empreinte (64 caractères hexadécimaux minuscules)'],
  ];
  for (const [kind, input, expected] of cases) {
    it(`${kind} ${JSON.stringify(input)}`, async () => {
      // Id invalide exprès : la forme de l'entrée passe avant celle de l'id.
      assert.equal(messageOf(await planSuite(kind, '..', input, io({ loadActions: noRegistry }))), expected);
    });
  }
});

describe('planSuite : lecture du parent, une règle pour les trois genres', () => {
  const inputs: [Parameters<typeof planSuite>[0], SuiteInput, string][] = [
    ['continuer', {}, 'Continuer impossible : '],
    ['autoriser', { allow: '1', expect: FP }, 'Autoriser impossible : '],
    ['auto', { expect: FP }, 'Automatique impossible : '],
  ];
  it('id invalide, run introuvable, meta.json avec BOM (E1 de #188 gardé : markOrphan lève)', async () => {
    writeRun('20261201-090000-agent-bom1', `﻿${JSON.stringify(parentMeta({ id: '20261201-090000-agent-bom1' }))}`);
    for (const [kind, input, prefix] of inputs) {
      const plan = (id: string) => planSuite(kind, id, input, io({ loadActions: noRegistry }));
      assert.equal(messageOf(await plan('a..b')), `${prefix}id de run invalide : "a..b"`);
      assert.equal(messageOf(await plan('20261201-090000-agent-zzzz')), `${prefix}run introuvable : 20261201-090000-agent-zzzz`);
      assert.equal(messageOf(await plan('20261201-090000-agent-bom1')), `${prefix}run illisible : 20261201-090000-agent-bom1 (contenu invalide)`);
    }
  });

  it('meta incomplet : le geste automatique le refuse, Continuer le garde (différence explicite)', async () => {
    const id = '20261201-090000-agent-inco';
    writeRun(id, { id, status: 'OK', runner: 'claude' });
    assert.equal(messageOf(await planSuite('auto', id, { expect: FP }, io({ loadActions: noRegistry }))), `Automatique impossible : run illisible : ${id}`);
    const read = async () => ({ error: 'consigne lue' });
    assert.equal(messageOf(await planSuite('continuer', id, { readPrompt: read }, io({ loadActions: noRegistry }))), 'Continuer impossible : consigne lue');
    assert.equal(readSuiteParent(id, false).ok, true);
    assert.deepEqual(readSuiteParent(id, true), { ok: false, reason: `run illisible : ${id}` });
  });
});

describe('planSuite : ordre des étapes', () => {
  it('consigne lue après le parent, avec la borne du genre ; registre lu après la consigne', async () => {
    writeRun(PARENT, parentMeta());
    const seen: PromptLimit[] = [];
    assert.equal(messageOf(await planSuite('continuer', PARENT, { readPrompt: prompt('   ', seen) }, io({ loadActions: noRegistry }))), 'Continuer impossible : consigne vide');
    assert.equal(messageOf(await planSuite('autoriser', PARENT, { allow: '1', expect: FP, readPrompt: prompt('\u0000', seen) }, io({ loadActions: noRegistry }))),
      'Autoriser impossible : précision : caractère NUL refusé');
    assert.deepEqual(seen, [PROMPT_LIMIT, NOTE_LIMIT]);
  });

  it('refus de checkContinuable avec le préfixe du genre', async () => {
    writeRun(PARENT, parentMeta());
    const outcome = await planSuite('continuer', PARENT, { readPrompt: prompt('Suite') }, io({ loadActions: () => [] }));
    assert.equal(messageOf(outcome), 'Continuer impossible : action retirée du registre ou invalide : agent');
  });
});

describe('planSuite : plan de lancement', () => {
  it('Continuer : instantané repris, paramètres du parent, lien et héritage (sujet, modèle)', async () => {
    writeRun(PARENT, parentMeta({ subjectId: 'sujet-a', modelChoice: 'sonnet' }));
    const warnings: string[] = [];
    const outcome = await planSuite('continuer', PARENT, { readPrompt: prompt('Fais la suite') }, io({ warn: (line) => warnings.push(line) }));
    assert.ok(outcome.ok);
    assert.equal(outcome.plan.snapshot.resume, SID);
    assert.equal(outcome.plan.snapshot.prompt, 'Fais la suite');
    assert.equal(outcome.plan.snapshot.model, 'sonnet');
    assert.deepEqual(outcome.plan.params, { a: '1' });
    assert.deepEqual(outcome.plan.link, { parentRunId: PARENT, rootRunId: PARENT, subjectId: 'sujet-a', modelChoice: 'sonnet' });
    assert.equal(outcome.plan.guard({} as RunsSnapshot), null);
    assert.deepEqual(warnings, []);
  });

  it('Continuer : sujet du parent disparu → avertissement, run non rattaché', async () => {
    writeRun(PARENT, parentMeta({ subjectId: 'sujet-parti' }));
    const warnings: string[] = [];
    const outcome = await planSuite('continuer', PARENT, { readPrompt: prompt('Suite') }, io({ warn: (line) => warnings.push(line) }));
    assert.ok(outcome.ok);
    assert.deepEqual(outcome.plan.link, { parentRunId: PARENT, rootRunId: PARENT });
    assert.match(warnings.join('\n'), /sujet sujet-parti du run d'origine introuvable/);
  });

  it('Autoriser : outils du registre accordés, lien authorization, garde sous verrou passante', async () => {
    const proposals = [item(1), item(2)];
    writeRun(PARENT, parentMeta({ status: 'A_VALIDER', proposals, action: claudeAction({ proposableTools: [T1] }), subjectId: 'sujet-b' }));
    const expect = proposalsFingerprint(readProposals(proposals)!);
    const registry = [claudeAction({ proposableTools: [T1] })];
    const outcome = await planSuite('autoriser', PARENT, { allow: '1', expect, readPrompt: prompt('') }, io({ loadActions: () => registry }));
    assert.ok(outcome.ok, messageOf(outcome));
    assert.equal(outcome.plan.link.parentRunId, PARENT);
    assert.deepEqual(outcome.plan.link.authorization?.allowed, [1]);
    assert.deepEqual(outcome.plan.link.authorization?.refused, [2]);
    assert.deepEqual(outcome.plan.link.authorization?.tools, [T1]);
    assert.equal(outcome.plan.link.subjectId, 'sujet-b');
    assert.ok(outcome.plan.snapshot.allowedTools.includes(T1));
    assert.equal(outcome.plan.guard(takeRunsSnapshot(runs)), null);
  });
});

describe('planRun : Rejouer, sujet, pièces, modèle', () => {
  const ORIGIN = '20261201-080000-agent-orig';
  const declaring = claudeAction({ subjectContext: true });

  it('Rejouer reprend le sujet et les pièces de l’origine ; un autre sujet n’en hérite aucune', () => {
    writeRun(ORIGIN, parentMeta({ id: ORIGIN, subjectId: 'sujet-a', subjectPieces: ['pj:note.txt'] }));
    const replay = planRun(declaring, { params: {}, cwd: workDir, replayOf: ORIGIN, pieces: [] });
    assert.ok(replay.ok);
    assert.deepEqual(replay.link, { replayOf: ORIGIN, subjectId: 'sujet-a', subjectPieces: ['pj:note.txt'] });
    const same = planRun(declaring, { params: {}, cwd: workDir, replayOf: ORIGIN, subject: 'sujet-a', pieces: [] });
    assert.ok(same.ok);
    assert.deepEqual(same.link.subjectPieces, ['pj:note.txt']);
    const other = planRun(declaring, { params: {}, cwd: workDir, replayOf: ORIGIN, subject: 'sujet-b', pieces: [] });
    assert.ok(other.ok);
    assert.deepEqual(other.link, { replayOf: ORIGIN, subjectId: 'sujet-b' });
  });

  it('origine avec BOM : rien d’hérité, sans avertissement (lecture propre à Rejouer, gardée)', () => {
    const bom = '20261201-080000-agent-obom';
    writeRun(bom, `﻿${JSON.stringify(parentMeta({ id: bom, subjectId: 'sujet-a' }))}`);
    const warnings: string[] = [];
    const plan = planRun(declaring, { params: {}, cwd: workDir, replayOf: bom, pieces: [] }, { warn: (line) => warnings.push(line) });
    assert.ok(plan.ok);
    assert.deepEqual(plan.link, { replayOf: bom });
    assert.deepEqual(warnings, []);
  });

  it('refus : modèle hors claude, pièce sans contexte_sujet, pièce sans sujet, sujet introuvable', () => {
    const script = { id: 'tache', label: 'Tâche', runner: 'script', provider: 'P', cwd: workDir, params: [], timeoutMs: 1000, command: 'node', args: [], outputs: [], source: { file: 'f', line: 1 } } as unknown as ScriptAction;
    const refusal = (action: Action, request: Partial<Parameters<typeof planRun>[1]>) => {
      const plan = planRun(action, { params: {}, cwd: workDir, pieces: [], ...request });
      return plan.ok ? 'plan' : plan.message;
    };
    assert.equal(refusal(script, { modelChoice: 'opus' }), '--modele : action claude seulement (tache est une action script)');
    assert.equal(refusal(claudeAction(), { subject: 'sujet-a', pieces: ['pj:a.txt'] }), "--piece : l'action agent ne déclare pas contexte_sujet");
    assert.equal(refusal(declaring, { pieces: ['pj:a.txt'] }), '--piece : un sujet est nécessaire (--sujet <id>, ou le sujet du run rejoué)');
    assert.equal(refusal(declaring, { subject: 'sujet-absent' }), 'Sujet introuvable : sujet-absent');
    const ok = planRun(claudeAction(), { params: {}, cwd: workDir, pieces: [], modelChoice: 'opus' });
    assert.ok(ok.ok);
    assert.deepEqual(ok.link, { replayOf: null, modelChoice: 'opus' });
  });
});
