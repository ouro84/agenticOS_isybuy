// Instantané d'action relu (#190, ADR-0015, ADR-0019) : revalidé une fois par readActionSnapshot, avec les mêmes refus,
// au mot près, que le formatage des arguments (claudeArgs, proposableToolsLine, runPrepare). En process, sans claude.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Action, ClaudeAction, ClaudeSnapshot, PrepareStep, ScriptAction } from '../src/registry/schema.ts';
import {
  claudeSnapshotProblem, isAgentName, isDeviceOrNetworkPath, isExitCode, isPrepareCommandExtension, isPrepareTimeoutMs, prepareProblem,
  readActionSnapshot,
} from '../src/registry/snapshot.ts';
import { claudeArgs, proposableToolsLine } from '../src/runners/claude.ts';
import { prepareProblem as prepareProblemOfRunner } from '../src/runners/prepare.ts';
import { LaunchError } from '../src/runners/process.ts';

const SID = '0f8e2c1a-1111-4222-8333-444455556666';
const base: ClaudeAction = {
  id: 'a', label: 'A', runner: 'claude', provider: 'P', cwd: '.', params: [], timeoutMs: 1, outputs: [], outputRoots: [], allowedTools: [],
  prompt: 'x', source: { file: 'f', line: 1 },
};
const step = (over: Partial<PrepareStep> = {}): PrepareStep => ({ command: 'C:\\prep\\prepare.ps1', args: ['{{prepare_dir}}'], timeoutMs: 60_000, successCodes: [0], ...over });
const read = (action: unknown, hasParent = false) => readActionSnapshot(action, { hasParent });

/** Message du refus de claudeArgs pour cet instantané, ou null s'il est formaté. */
function argsRefusal(action: ClaudeSnapshot): string | null {
  try {
    claudeArgs(action);
    return null;
  } catch (error) {
    assert.ok(error instanceof LaunchError, String(error));
    return error.message;
  }
}

describe('readActionSnapshot : instantané claude', () => {
  it('instantané valide : le même objet, rien de normalisé', () => {
    const action = { ...base, model: 'opus', mcp: 'claudeai', hooks: 'keep', settingSources: ['project'], agent: 'fiche', resume: SID, addDirs: ['C:\\docs'], allowedTools: ['Read'] } as ClaudeSnapshot;
    const result = read(action);
    assert.ok(result.ok);
    assert.equal(result.action, action);
  });

  it('chaque champ trafiqué : refusé avec le message même de claudeArgs', () => {
    const forged: Partial<ClaudeSnapshot>[] = [
      { hooks: 'all' as never }, { hooks: 1 as never },
      { model: '--quelque-chose' }, { model: 'opus\n--dangerously-skip-permissions' }, { model: 42 as never },
      { mcp: '--dangerously-skip-permissions' as never }, { mcp: 1 as never },
      { settingSources: [] }, { settingSources: ['project', 'project'] }, { settingSources: ['--x' as never] }, { settingSources: 'project' as never },
      { agent: '--x' }, { agent: 'Fiche' }, { agent: 3 as never },
      { resume: '--dangerously-skip-permissions' }, { resume: 'abc' },
      { addDirs: ['relatif'] }, { addDirs: ['-x'] }, { addDirs: [42 as never] }, { addDirs: ['C:\\'] },
      { allowedTools: ['-p'] }, { allowedTools: ['Read\nBash'] }, { allowedTools: [42 as never] }, { allowedTools: [''] },
    ];
    for (const patch of forged) {
      const action = { ...base, ...patch } as ClaudeSnapshot;
      const expected = argsRefusal(action);
      assert.notEqual(expected, null, JSON.stringify(patch));
      assert.deepEqual(read(action), { ok: false, problem: expected }, JSON.stringify(patch));
    }
  });

  it('premier refus dans l’ordre des arguments, comme claudeArgs', () => {
    const action = { ...base, model: '-x', mcp: 'y' as never, allowedTools: ['-p'] } as ClaudeSnapshot;
    assert.deepEqual(read(action), { ok: false, problem: argsRefusal(action) });
    assert.match(argsRefusal(action) ?? '', /^modèle invalide/);
  });

  it('suite autorisée : l’agent de l’instantané est ignoré, comme dans claudeArgs', () => {
    const action = { ...base, chief: true, agent: '--x' } as ClaudeSnapshot;
    assert.ok(read(action).ok);
    assert.equal(argsRefusal(action), null);
  });

  it('addDirs ou allowedTools qui ne sont pas des listes : laissés au formatage, que la composition peut remplacer', () => {
    for (const patch of [{ addDirs: 'C:\\docs' }, { addDirs: null }, { allowedTools: 'Bash' }, { allowedTools: null }]) {
      const action = { ...base, ...patch } as unknown as ClaudeSnapshot;
      assert.ok(read(action).ok, JSON.stringify(patch));
      assert.notEqual(claudeSnapshotProblem(action), null, JSON.stringify(patch));
      assert.equal(claudeSnapshotProblem(action, 'entries'), null, JSON.stringify(patch));
      assert.equal(argsRefusal(action), claudeSnapshotProblem(action));
    }
  });

  it('outils proposables trafiqués : refusés avec le message de proposableToolsLine', () => {
    for (const tools of ['mcp__x__y', ['Bash'], ['mcp__x__*'], [42]]) {
      const action = { ...base, proposableTools: tools } as unknown as ClaudeSnapshot;
      let expected = '';
      assert.throws(() => proposableToolsLine(action), (error) => error instanceof LaunchError && (expected = error.message) !== '');
      assert.deepEqual(read(action), { ok: false, problem: expected }, JSON.stringify(tools));
    }
    assert.ok(read({ ...base, proposableTools: ['mcp__x__createJiraIssue'] }).ok);
  });
});

describe('readActionSnapshot : étape de préparation', () => {
  it('étape valide acceptée ; trafiquée refusée par prepareProblem, avant les arguments de claude', () => {
    assert.ok(read({ ...base, prepare: step() }).ok);
    const forged = { ...base, model: '-x', prepare: step({ command: 'C:\\outil.cmd' }) };
    assert.deepEqual(read(forged), { ok: false, problem: prepareProblem(forged.prepare) });
    assert.deepEqual(read({ ...base, prepare: 'x' }), { ok: false, problem: 'étape de préparation illisible' });
  });

  it('dans une suite : refusée, même valide', () => {
    assert.deepEqual(read({ ...base, prepare: step() }, true), { ok: false, problem: 'préparation refusée : une suite ne rejoue jamais l’étape de préparation' });
    assert.ok(read(base, true).ok);
  });

  it('le runner garde son export : la même fonction', () => {
    assert.equal(prepareProblemOfRunner, prepareProblem);
  });
});

describe('readActionSnapshot : racines d’outputs (#250, ADR-0015)', () => {
  it('un instantané ne fournit jamais de racine : forgée ou absente, outputRoots vaut []', () => {
    const forged = { ...base, outputRoots: [{ root: 'C:\\Windows', glob: '*.dll' }] } as ClaudeSnapshot;
    const result = read(forged);
    assert.ok(result.ok);
    assert.equal(result.action, forged);
    assert.deepEqual(result.action.outputRoots, []);
    const old = { ...base } as unknown as Record<string, unknown>;
    delete old.outputRoots;
    const reread = read(old);
    assert.ok(reread.ok);
    assert.deepEqual(reread.action.outputRoots, []);
  });
});

describe('readActionSnapshot : autres runners et instantané illisible', () => {
  it('script : rendu tel quel, commande et arguments non revalidés (écart E3, à trancher)', () => {
    const script = { id: 's', label: 'S', runner: 'script', provider: 'P', cwd: '.', params: [], timeoutMs: 1, outputs: [], allowedTools: [], command: '-x', args: ['--y'], source: { file: 'f', line: 1 } } as unknown as ScriptAction;
    const result = read(script);
    assert.ok(result.ok);
    assert.equal(result.action, script);
  });

  it('runner inconnu ou cloud-trigger : rendu tel quel (écart E2 gardé ; le worker refuse cloud-trigger)', () => {
    for (const runner of ['cloud-trigger', 'autre']) {
      const action = { ...base, runner, model: '-x' } as unknown as Action;
      assert.ok(read(action).ok, runner);
    }
  });

  it('instantané qui n’est pas un objet : refusé', () => {
    for (const raw of [null, 'x', 1, []]) assert.deepEqual(read(raw), { ok: false, problem: 'instantané d’action illisible' });
  });
});

describe('validateurs partagés avec le chargeur', () => {
  it('bornes de la préparation', () => {
    assert.deepEqual([0, 255, 2].map(isExitCode), [true, true, true]);
    assert.deepEqual([-1, 256, 1.5, '0'].map(isExitCode), [false, false, false, false]);
    assert.deepEqual([1_000, 3_600_000].map(isPrepareTimeoutMs), [true, true]);
    assert.deepEqual([999, 3_600_001, Infinity, '60000'].map(isPrepareTimeoutMs), [false, false, false, false]);
    assert.equal(isPrepareCommandExtension('C:\\x\\A.PS1'), true);
    assert.equal(isPrepareCommandExtension('C:\\x\\a.cmd'), false);
    assert.equal(isDeviceOrNetworkPath('\\\\?\\C:\\x.ps1'), true);
    assert.equal(isDeviceOrNetworkPath('//serveur/x.ps1'), true);
    assert.equal(isDeviceOrNetworkPath('C:\\x.ps1'), false);
  });

  it('nom de fiche d’agent', () => {
    assert.equal(isAgentName('product-agent-delivery'), true);
    assert.equal(isAgentName('-x'), false);
    assert.equal(isAgentName(1), false);
  });
});
