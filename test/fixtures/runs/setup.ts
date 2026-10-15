// Copie de la fixture runs/ dans un dossier temporaire, chemins absolus réécrits (`__ROOT__` → dossier temporaire).

import { cpSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const FIXTURE = import.meta.dirname;

export interface RunsFixture {
  root: string;
  runs: string;
  work: string;
  site: string;
}

function rewrite(dir: string, root: string): void {
  const escaped = JSON.stringify(root).slice(1, -1);
  for (const name of readdirSync(dir)) {
    const file = path.join(dir, name);
    if (statSync(file).isDirectory()) rewrite(file, root);
    else if (name.endsWith('.json')) writeFileSync(file, readFileSync(file, 'utf8').replaceAll('__ROOT__', escaped));
  }
}

/** Nouvelle copie à chaque appel ; pose AGENTICOS_RUNS_DIR sur son runs/ (seule source du dossier des runs). */
export function copyRunsFixture(): RunsFixture {
  const root = mkdtempSync(path.join(tmpdir(), 'agenticos-fixture-'));
  for (const name of ['runs', 'work', 'site', 'dehors.txt']) {
    cpSync(path.join(FIXTURE, name), path.join(root, name), { recursive: true });
  }
  rewrite(path.join(root, 'runs'), root);
  process.env.AGENTICOS_RUNS_DIR = path.join(root, 'runs');
  return { root, runs: path.join(root, 'runs'), work: path.join(root, 'work'), site: path.join(root, 'site') };
}

/** meta.json minimal et valide, pour les runs créés pendant un test. */
export function runMeta(id: string, patch: Record<string, unknown> = {}): Record<string, unknown> {
  const actionId = id.split('-').slice(2, -1).join('-') || 'essai';
  return {
    schemaVersion: 1, id, actionId, provider: 'Fixture', runner: 'script', params: {},
    action: {
      id: actionId, label: `Action ${actionId}`, provider: 'Fixture', cwd: tmpdir(), params: [], timeoutMs: 60_000,
      allowedTools: [], outputs: [], source: { file: 'test', line: 1 }, runner: 'script', command: 'x.ps1', args: [],
    },
    invocation: { argv: ['run', actionId], cwd: tmpdir(), detached: true },
    status: 'EN_COURS', cause: null, createdAt: new Date().toISOString(), startedAt: new Date().toISOString(),
    endedAt: null, durationMs: null, exitCode: null, pid: process.pid, childPid: null, costUsd: null,
    sessionId: null, parentRunId: null, permissionDenials: null, outputs: null,
    ...patch,
  };
}

/** Attend qu'une condition soit vraie, en sondant toutes les 50 ms. */
export async function waitFor(condition: () => boolean | Promise<boolean>, timeoutMs = 3_000, label = 'condition'): Promise<number> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await condition()) return Date.now() - start;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`${label} non atteinte en ${timeoutMs} ms`);
}
