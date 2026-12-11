// Fin de run (#250, ADR-0015) : le worker relit l'instantané du run (qui ne porte jamais de racine d'outputs) mais prend les
// racines déclarées de l'action COURANTE du registre de la configuration. Registre illisible ou action absente : aucune
// pièce hors cwd, le run finit normalement. Runs réels par le CLI, dossiers temporaires, configuration de test.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

const cli = path.join(import.meta.dirname, '..', 'src', 'cli.ts');

let scratch: string;
let runs: string;
let lock: string;
let state: string;
let counter = 0;

before(() => {
  scratch = mkdtempSync(path.join(tmpdir(), 'izy-os-worker-roots-'));
  runs = path.join(scratch, 'runs');
  lock = path.join(scratch, 'lock');
  state = path.join(scratch, 'state');
  for (const dir of [runs, lock, state]) mkdirSync(dir);
});
after(() => rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));

interface Bench { registry: string; sorties: string; run: () => { code: number | null; id: string; out: string } }

/** Un poste : cwd, dossier de sortie réglé par la valeur de poste `sorties`, registre racine, configuration, et un script
 *  qui écrit un .md dans le dossier de sortie puis exécute `after` (PowerShell) avant de finir. */
function bench(options: { after?: (registry: string) => string; outputs?: string } = {}): Bench {
  const root = path.join(scratch, `b${++counter}`);
  const cwd = path.join(root, 'cwd');
  const sorties = path.join(root, 'sorties');
  for (const dir of [cwd, sorties]) mkdirSync(dir, { recursive: true });
  const registry = path.join(root, 'actions.yaml');
  const script = path.join(root, 'produit.ps1');
  writeFileSync(script, [
    `Set-Content -Path ${JSON.stringify(path.join(sorties, 'support.md'))} -Value 'support'`,
    `Set-Content -Path ${JSON.stringify(path.join(cwd, 'local.md'))} -Value 'local'`,
    options.after?.(registry) ?? '',
    'Write-Output "fait"',
  ].join('\r\n'));
  writeFileSync(registry, [
    'provider: AgentX',
    'poste:',
    '  sorties:',
    '    type: dossier',
    'actions:',
    `  - id: produit`,
    '    label: Produit',
    '    runner: script',
    `    cwd: ${JSON.stringify(cwd)}`,
    `    command: ${JSON.stringify(script)}`,
    `    outputs: ${options.outputs ?? JSON.stringify(['*.md', '{{poste.sorties}}/*.md'])}`,
    '',
  ].join('\n'));
  const config = path.join(root, 'config.yaml');
  writeFileSync(config, `registry: ${JSON.stringify(registry)}\nposte: { AgentX: { sorties: ${JSON.stringify(sorties)} } }\n`);
  const run = () => {
    const result = spawnSync(process.execPath, [cli, 'run', 'produit', '--registry', registry], {
      encoding: 'utf8', timeout: 90_000,
      env: { ...process.env, IZY_OS_RUNS_DIR: runs, IZY_OS_STATE_DIR: state, IZY_OS_LOCK_DIR: lock, IZY_OS_CONFIG: config },
    });
    return { code: result.status, id: /^Run (\S+)/m.exec(result.stdout)?.[1] ?? '', out: result.stdout + result.stderr };
  };
  return { registry, sorties, run };
}

const metaOf = (id: string) => JSON.parse(readFileSync(path.join(runs, id, 'meta.json'), 'utf8')) as { status: string; outputs: string[]; action: Record<string, unknown> };
const names = (files: string[]) => files.map((file) => path.basename(file)).sort();

describe('le worker collecte les pièces des racines déclarées en fin de run', () => {
  it('une racine à valeur de poste : meta.outputs contient le chemin absolu de la pièce hors cwd, et l\'instantané n\'en garde pas la racine', () => {
    const b = bench();
    const result = b.run();
    assert.equal(result.code, 0, result.out);
    const meta = metaOf(result.id);
    assert.equal(meta.status, 'OK');
    assert.deepEqual(names(meta.outputs), ['local.md', 'support.md']);
    assert.ok(meta.outputs.some((file) => file.toLowerCase() === path.join(b.sorties, 'support.md').toLowerCase()));
    assert.equal('outputRoots' in meta.action, false);
  });

  it('registre illisible à la fin du run : le run finit normalement, aucune pièce hors cwd', () => {
    const b = bench({ after: (registry) => `Set-Content -Path ${JSON.stringify(registry)} -Value ': : [ pas du yaml'` });
    const result = b.run();
    assert.equal(result.code, 0, result.out);
    const meta = metaOf(result.id);
    assert.equal(meta.status, 'OK');
    assert.deepEqual(names(meta.outputs), ['local.md']);
  });

  it('action absente du registre courant à la fin du run : aucune pièce hors cwd', () => {
    const b = bench({ after: (registry) => `Set-Content -Path ${JSON.stringify(registry)} -Value 'actions: []'` });
    const result = b.run();
    assert.equal(result.code, 0, result.out);
    const meta = metaOf(result.id);
    assert.equal(meta.status, 'OK');
    assert.deepEqual(names(meta.outputs), ['local.md']);
  });

  it('sans référence de poste : comportement inchangé (cwd seul)', () => {
    const b = bench({ outputs: JSON.stringify(['*.md']) });
    const result = b.run();
    assert.equal(result.code, 0, result.out);
    assert.deepEqual(names(metaOf(result.id).outputs), ['local.md']);
  });
});
