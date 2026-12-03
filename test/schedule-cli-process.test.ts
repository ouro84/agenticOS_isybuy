// `agenticos schedule` lancé comme process (#75) : câblage, codes de sortie et messages. Aucun cas n'atteint le
// Planificateur : chaque demande est refusée avant toute lecture (usage, validation, dossier hors `taskFolders`).

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

const cli = path.join(import.meta.dirname, '..', 'src', 'cli.ts');
let scratch: string;
let registryFile: string;
let configFile: string;

before(() => {
  scratch = mkdtempSync(path.join(tmpdir(), 'agenticos-schedule-cli-'));
  for (const dir of ['runs', 'state', 'lock']) mkdirSync(path.join(scratch, dir), { recursive: true });
  registryFile = path.join(scratch, 'actions.yaml');
  writeFileSync(registryFile, [
    'actions:',
    '  - { id: simple, label: Simple, runner: claude, prompt: Bonjour. }',
    '  - { id: besoin, label: Besoin, runner: claude, prompt: Bonjour., params: [{ name: texte, type: text, required: true }] }',
    '',
  ].join('\n'));
  configFile = path.join(scratch, 'config.yaml');
  writeFileSync(configFile, `registry: ${registryFile}\n`);
});
after(() => rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));

/** `taskFolders` impose un dossier que `scheduleFolder` n'est pas : rien ne peut aller jusqu'à la lecture du Planificateur. */
function schedule(args: string[], folders = '\\Zz\\') {
  // Jamais la variable qui lève la garde de test : le CLI réel refuse alors de lire ou d'écrire le vrai Planificateur.
  const inherited = { ...process.env };
  delete inherited.AGENTICOS_SCHEDULER_REAL;
  const run = spawnSync(process.execPath, [cli, 'schedule', ...args, '--registry', registryFile], {
    encoding: 'utf8', timeout: 60_000,
    env: {
      ...inherited, AGENTICOS_RUNS_DIR: path.join(scratch, 'runs'), AGENTICOS_STATE_DIR: path.join(scratch, 'state'),
      AGENTICOS_LOCK_DIR: path.join(scratch, 'lock'), AGENTICOS_CONFIG: configFile, AGENTICOS_TASK_FOLDERS: folders,
    },
  });
  return { code: run.status, out: run.stdout, err: run.stderr };
}

describe('agenticos schedule (process)', () => {
  it('erreur d’usage : code 2 et aide', () => {
    for (const args of [[], ['purge', 'simple'], ['set', 'simple'], ['set', 'simple', '--modele', 'mensuel'], ['enable', 'simple', '--heure', '07:30'], ['set', 'simple', '--inconnue', 'x']]) {
      const result = schedule(args);
      assert.equal(result.code, 2, args.join(' '));
      assert.match(result.err, /Usage : agenticos/);
    }
  });

  it('refus motivé : code 2 et « Planification impossible : » sur stderr, première ligne', () => {
    const cases: Array<[string[], RegExp]> = [
      [['set', 'inconnue', '--modele', 'quotidien', '--heure', '07:30'], /action inconnue/],
      [['set', 'besoin', '--modele', 'quotidien', '--heure', '07:30'], /texte.*obligatoire/],
      [['set', 'simple', '--modele', 'quotidien', '--heure', '07:30', '--param', 'x=y'], /pas modifiable/],
      [['delete', 'serveur'], /action inconnue/],
      [['reprendre', 'prune'], /action inconnue/],
    ];
    for (const [args, pattern] of cases) {
      const result = schedule(args, '\\AgenticOS\\');
      assert.equal(result.code, 2, args.join(' '));
      assert.match(result.err.split(/\r?\n/)[0]!, /^Planification impossible : /);
      assert.match(result.err, pattern);
      assert.equal(result.out, '');
    }
  });

  it('scheduleFolder absent de taskFolders : refus avant toute lecture, même pour une demande valide', () => {
    for (const args of [['set', 'simple', '--modele', 'quotidien', '--heure', '07:30'], ['enable', 'simple'], ['disable', 'simple'], ['delete', 'simple'], ['reprendre', 'simple']]) {
      const result = schedule(args);
      assert.equal(result.code, 2, args.join(' '));
      assert.match(result.err, /Planification impossible : scheduleFolder .* ne figure pas dans taskFolders/);
    }
  });

  it('garde de test : une demande valide qui irait jusqu’au Planificateur échoue (code 1) sur la garde, sans lire ni écrire', () => {
    for (const args of [['enable', 'simple'], ['set', 'simple', '--modele', 'quotidien', '--heure', '07:30']]) {
      const result = schedule(args, '\\AgenticOS\\');
      assert.equal(result.code, 1, args.join(' '));
      assert.match(result.err, /Planification impossible : lecture du Planificateur impossible \(Lecture du vrai Planificateur refusée sous node --test/);
      assert.equal(result.out, '');
    }
  });

  it('valeur de paramètre ou modèle invalide : refus avant la lecture', () => {
    const result = schedule(['set', 'simple', '--modele', 'quotidien', '--heure', '25:99'], '\\AgenticOS\\');
    assert.equal(result.code, 2);
  });
});
