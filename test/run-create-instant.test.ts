// createRun partage l'instant de la décision (#45, ADR-0050) : à 23:59:59,9 le rang, le comptage du jour, l'id et
// `createdAt` tombent dans la même journée, même si le worker démarre après minuit.

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import type { ScriptAction } from '../src/registry/schema.ts';
import { createRun } from '../src/runs/store.ts';

const runsDir = mkdtempSync(path.join(tmpdir(), 'izy-os-instant-runs-'));
process.env.IZY_OS_RUNS_DIR = runsDir;
after(() => rmSync(runsDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));

const action: ScriptAction = {
  id: 'essai', label: 'Essai', runner: 'script', provider: 'Test', cwd: tmpdir(), params: [], timeoutMs: 60_000,
  allowedTools: [], outputs: [], outputRoots: [], command: process.execPath, args: ['-e', 'process.exit(0)'], source: { file: 'test', line: 1 },
};
const invocation = { argv: ['run', 'essai'], cwd: tmpdir(), detached: true };

describe('createRun : instant passé par l’appelant', () => {
  it('id et createdAt portent l’instant donné (23:59:59,9), pas l’heure de l’appel', () => {
    const now = new Date(2026, 11, 2, 23, 59, 59, 900).getTime();
    const meta = createRun(action, {}, invocation, {}, now);
    assert.equal(meta.createdAt, new Date(now).toISOString());
    assert.match(meta.id, /^20261202-235959-essai-/);
  });

  it('sans instant : l’heure courante, comme avant', () => {
    const before = Date.now();
    const meta = createRun(action, {}, invocation);
    const created = Date.parse(meta.createdAt);
    assert.ok(created >= before && created <= Date.now());
  });
});
