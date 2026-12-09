// `agenticos fournisseur` lancé comme process (#11) : code de sortie, stdout et stderr. Configuration, état et verrou
// dans un dossier temporaire ; jamais le poste réel.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

const cli = path.join(import.meta.dirname, '..', 'src', 'cli.ts');
let scratch: string;
let roots: string;
let state: string;
let configFile: string;

const write = (file: string, text: string): string => {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
  return file;
};
const quote = (value: string): string => `'${value.replaceAll("'", "''")}'`;

before(() => {
  scratch = mkdtempSync(path.join(tmpdir(), 'agenticos-fed-cli-'));
  roots = path.join(scratch, 'racine');
  state = path.join(scratch, 'state');
  for (const dir of ['runs', 'state', 'lock']) mkdirSync(path.join(scratch, dir), { recursive: true });
  const registry = write(path.join(scratch, 'os', 'actions.yaml'), 'actions:\n  - { id: simple, label: Simple, runner: claude, prompt: Bonjour. }\n');
  write(path.join(roots, 'AgentQA', '.agenticos', 'actions.yaml'), 'actions:\n  - { id: qa-a, label: QA, runner: claude, prompt: Bonjour. }\n');
  configFile = write(path.join(scratch, 'config.yaml'), `registry: ${quote(registry)}\nproviderRoots: [${quote(roots)}]\n`);
});
after(() => rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));

function fournisseur(args: string[]) {
  const run = spawnSync(process.execPath, [cli, 'fournisseur', ...args], {
    encoding: 'utf8', timeout: 60_000,
    env: {
      ...process.env, AGENTICOS_RUNS_DIR: path.join(scratch, 'runs'), AGENTICOS_STATE_DIR: state,
      AGENTICOS_LOCK_DIR: path.join(scratch, 'lock'), AGENTICOS_CONFIG: configFile,
    },
  });
  return { code: run.status, out: run.stdout, err: run.stderr };
}

describe('agenticos fournisseur (process)', () => {
  it('accepter : code 0, une ligne sur stdout, rien sur stderr, fichier écrit', () => {
    const result = fournisseur(['accepter', '--dossier', path.join(roots, 'AgentQA')]);
    assert.equal(result.code, 0, result.err);
    assert.equal(result.err, '');
    assert.match(result.out, /^Fournisseur AgentQA accepté/);
    const written = JSON.parse(readFileSync(path.join(state, 'fournisseurs.json'), 'utf8'));
    assert.equal(written.providers[0].decision, 'accepte');
  });

  it('refuser puis refuser : la seconde fois déjà dans cet état, code 0', () => {
    assert.equal(fournisseur(['refuser', '--dossier', path.join(roots, 'AgentQA')]).code, 0);
    const again = fournisseur(['refuser', '--dossier', path.join(roots, 'AgentQA')]);
    assert.equal(again.code, 0);
    assert.match(again.out, /déjà refusé/);
  });

  it('dossier non découvert : code 2, stdout vide, une seule ligne préfixée sur stderr', () => {
    const result = fournisseur(['accepter', '--dossier', path.join(scratch, 'ailleurs')]);
    assert.equal(result.code, 2);
    assert.equal(result.out, '');
    assert.equal(result.err.trim().split('\n').length, 1);
    assert.ok(result.err.startsWith('Fournisseur impossible : '));
  });

  it('erreur d’usage : code 2 et aide', () => {
    for (const args of [[], ['accepter'], ['accepter', '--dossier', 'relatif'], ['effacer', '--dossier', roots]]) {
      const result = fournisseur(args);
      assert.equal(result.code, 2, args.join(' '));
      assert.match(result.err, /Usage : agenticos/);
    }
  });
});
