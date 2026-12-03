// Toast « Plafond atteint » (#45, ADR-0050) : émis par le worker du run dont le rang égale le plafond du jour. Décision
// pure, lancement injecté, script fixe en -DryRun. Aucun test ici n'affiche un vrai toast.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import type { ScriptAction } from '../src/registry/schema.ts';
import { createRun, runPath } from '../src/runs/store.ts';
import { notifyCapReached, planCapToast } from '../src/runs/toast.ts';
import type { ToastPlan } from '../src/runs/toast.ts';

process.env.AGENTICOS_RUNS_DIR = mkdtempSync(path.join(tmpdir(), 'agenticos-toast-cap-runs-'));
process.env.AGENTICOS_LOCK_DIR = mkdtempSync(path.join(tmpdir(), 'agenticos-toast-cap-lock-'));

const ID = '20261202-101010-refine-ab12';
const forced = { AGENTICOS_TOAST_FORCE: '1', SystemRoot: 'C:\\Windows' };
const action: ScriptAction = {
  id: 'essai', label: 'Essai', runner: 'script', provider: 'Test', cwd: tmpdir(), params: [], timeoutMs: 60_000,
  allowedTools: [], outputs: [], command: process.execPath, args: ['-e', 'process.exit(0)'], source: { file: 'test', line: 1 },
};
const invocation = { argv: ['run', 'essai'], cwd: tmpdir(), detached: true };
const trigger = (rang: number) => ({ source: 'sonde-jira', cle: `k${rang}`, at: '2026-12-02T10:00:00.000Z', rang });
const transcript = (id: string) => (existsSync(runPath(id, 'transcript.jsonl')) ? readFileSync(runPath(id, 'transcript.jsonl'), 'utf8') : '');
const spy = () => {
  const calls: Array<{ plan: ToastPlan; id: string }> = [];
  return { calls, launch: (plan: ToastPlan, id: string) => (calls.push({ plan, id }), 4242) };
};

describe('planCapToast', () => {
  it('plan : script fixe, données par l’environnement, jamais en argument', () => {
    const decision = planCapToast({ id: ID, cap: 10 }, { env: forced, platform: 'win32', root: 'C:\\dev\\agenticos' });
    assert.ok('plan' in decision);
    assert.match(decision.plan.args.join(' '), /Show-Toast\.ps1$/);
    assert.equal(decision.plan.env.AGENTICOS_TOAST_KIND, 'plafond');
    assert.equal(decision.plan.env.AGENTICOS_TOAST_RUN_ID, ID);
    assert.equal(decision.plan.env.AGENTICOS_TOAST_CAP, '10');
    assert.ok(!decision.plan.args.some((arg) => arg.includes(ID) || arg === '10'));
  });

  it('un toast ordinaire n’a pas de AGENTICOS_TOAST_KIND', async () => {
    const { planToast } = await import('../src/runs/toast.ts');
    const decision = planToast({ id: ID, status: 'PANNE', cause: 'x', label: 'Essai' }, { env: forced, platform: 'win32' });
    assert.ok('plan' in decision);
    assert.equal(Object.hasOwn(decision.plan.env, 'AGENTICOS_TOAST_KIND'), false);
  });

  it('sans SystemRoot ni SYSTEMROOT : C:\\Windows par défaut', async () => {
    const { planToast } = await import('../src/runs/toast.ts');
    const bare = { AGENTICOS_TOAST_FORCE: '1' };
    const cap = planCapToast({ id: ID, cap: 10 }, { env: bare, platform: 'win32' });
    assert.ok('plan' in cap);
    assert.ok(cap.plan.command.startsWith('C:\\Windows\\System32\\'), cap.plan.command);
    const ordinary = planToast({ id: ID, status: 'PANNE', cause: 'x', label: 'Essai' }, { env: bare, platform: 'win32' });
    assert.ok('plan' in ordinary);
    assert.ok(ordinary.plan.command.startsWith('C:\\Windows\\System32\\'), ordinary.plan.command);
  });

  it('désactivation de test, identifiant hors forme, plafond hors bornes : rien', () => {
    assert.ok('skip' in planCapToast({ id: ID, cap: 10 }, { env: { AGENTICOS_RUNS_DIR: 'x' }, platform: 'win32' }));
    assert.ok('skip' in planCapToast({ id: ID, cap: 10 }, { env: { AGENTICOS_NO_TOAST: '1' }, platform: 'win32' }));
    assert.ok('skip' in planCapToast({ id: ID, cap: 10 }, { env: {}, platform: 'linux' }));
    for (const id of ['..\\x', `${ID}"`, '']) assert.ok('skip' in planCapToast({ id, cap: 10 }, { env: forced, platform: 'win32' }), id);
    for (const cap of [0, -1, 101, 2.5, Number.NaN]) assert.ok('skip' in planCapToast({ id: ID, cap }, { env: forced, platform: 'win32' }), String(cap));
  });
});

describe('notifyCapReached : le run dont le rang égale le plafond', () => {
  const started = (rang: number | null) => createRun(action, {}, invocation, rang === null ? {} : { declencheur: trigger(rang) }).id;

  it('rang = plafond : un toast lancé, tracé dans le transcript', () => {
    const id = started(3);
    const { calls, launch } = spy();
    notifyCapReached(id, { env: forced, platform: 'win32', launch, cap: 3 });
    assert.equal(calls.length, 1);
    assert.equal(calls[0]!.id, id);
    assert.equal(calls[0]!.plan.env.AGENTICOS_TOAST_CAP, '3');
    assert.match(transcript(id), /toast Plafond atteint lancé \(pid 4242\)/);
  });

  it('rang sous le plafond : rien, ni appel ni trace', () => {
    const id = started(2);
    const { calls, launch } = spy();
    notifyCapReached(id, { env: forced, platform: 'win32', launch, cap: 3 });
    assert.equal(calls.length, 0);
    assert.ok(!/Plafond/.test(transcript(id)));
  });

  it('run sans declencheur (manuel, planifié, Rejouer) : rien, même au plafond', () => {
    const id = started(null);
    const { calls, launch } = spy();
    notifyCapReached(id, { env: forced, platform: 'win32', launch, cap: 1 });
    assert.equal(calls.length, 0);
    assert.ok(!/Plafond/.test(transcript(id)));
  });

  it('plafond 0 (tout coupé) : jamais de toast', () => {
    const id = started(1);
    const { calls, launch } = spy();
    notifyCapReached(id, { env: forced, platform: 'win32', launch, cap: 0 });
    assert.equal(calls.length, 0);
  });

  it('désactivé par l’environnement de test : le lanceur n’est pas appelé, la raison est tracée', () => {
    const id = started(2);
    const { calls, launch } = spy();
    notifyCapReached(id, { env: { AGENTICOS_RUNS_DIR: 'x' }, platform: 'win32', launch, cap: 2 });
    assert.equal(calls.length, 0);
    assert.match(transcript(id), /toast Plafond atteint ignoré : AGENTICOS_RUNS_DIR défini/);
  });

  it('un lanceur qui lève est avalé et tracé ; un run inconnu ne lève pas', () => {
    const id = started(1);
    assert.doesNotThrow(() => notifyCapReached(id, { env: forced, platform: 'win32', cap: 1, launch: () => { throw new Error('powershell.exe introuvable'); } }));
    assert.match(transcript(id), /toast Plafond atteint en échec : powershell\.exe introuvable/);
    assert.doesNotThrow(() => notifyCapReached('20990101-000000-absent-0000', { env: forced, platform: 'win32', launch: () => 1, cap: 1 }));
  });
});

describe('scripts/Show-Toast.ps1 en -DryRun, toast du plafond', { skip: process.platform !== 'win32' }, () => {
  const script = path.join(import.meta.dirname, '..', 'scripts', 'Show-Toast.ps1');
  const dryRun = (env: Record<string, string>) => {
    const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, '-DryRun'], {
      env: { ...process.env, ...env }, encoding: 'latin1',
    });
    return { code: result.status, out: result.stdout, err: result.stderr };
  };
  const good = { AGENTICOS_TOAST_KIND: 'plafond', AGENTICOS_TOAST_RUN_ID: ID, AGENTICOS_TOAST_CAP: '10', AGENTICOS_TOAST_PORT: '4680' };

  it('XML : « Plafond atteint », le nombre de départs, clic vers le run', () => {
    const result = dryRun(good);
    assert.equal(result.code, 0, result.err);
    assert.match(result.out, /<text>Plafond atteint<\/text>/);
    assert.match(result.out, /<text>10 d[^\x00-\x7f]{1,2}parts automatiques aujourd(?:'|&apos;)hui ; les suivants attendront demain<\/text>/);
    assert.match(result.out, /activationType="protocol" launch="http:\/\/127\.0\.0\.1:4680\/runs\/20261202-101010-refine-ab12"/);
  });

  it('refuse un identifiant ou un plafond invalide, sans sortie XML', () => {
    for (const patch of [
      { AGENTICOS_TOAST_RUN_ID: `${ID}\n` }, { AGENTICOS_TOAST_RUN_ID: '..\\x" onclick="y' },
      { AGENTICOS_TOAST_CAP: '0' }, { AGENTICOS_TOAST_CAP: '101' }, { AGENTICOS_TOAST_CAP: '10\n' }, { AGENTICOS_TOAST_CAP: 'dix' }, { AGENTICOS_TOAST_CAP: '' },
    ]) {
      const result = dryRun({ ...good, ...patch });
      assert.equal(result.code, 2, JSON.stringify(patch));
      assert.equal(result.out.trim(), '');
    }
  });

  it('un kind inconnu est refusé ; le script reste en ASCII', () => {
    assert.equal(dryRun({ ...good, AGENTICOS_TOAST_KIND: 'autre', AGENTICOS_TOAST_STATUS: 'PANNE' }).code, 2);
    assert.ok([...readFileSync(script)].every((byte) => byte < 0x80), 'Show-Toast.ps1 reste en ASCII');
  });
});
