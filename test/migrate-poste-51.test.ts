// Script de migration du poste d'Arnaud (#51, ADR-0066, D489) : configuration, runs, fournisseurs, shim npm et verrous,
// joués dans des dossiers temporaires. Tâches planifiées, serveur, pull et build sont sautés ici (-Skip*) : ils se
// prouvent sur le poste, à la bascule (D492). Le vrai profil n'est jamais touché : chaque emplacement est passé en paramètre.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

const SCRIPT = path.resolve(import.meta.dirname, '..', 'scripts', 'Migrate-Poste-51.ps1');
const POWERSHELL = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');

let base: string;
before(() => {
  base = mkdtempSync(path.join(tmpdir(), 'izy-os-migrate-'));
});
after(() => rmSync(base, { recursive: true, force: true }));

function write(file: string, content: string): string {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
  return file;
}

interface Bench {
  root: string;
  legacyConfig: string;
  config: string;
  runsTarget: string;
  npm: string;
  locks: string;
  qa: string;
}

let count = 0;
function bench(status = 'OK'): Bench {
  const dir = path.join(base, `b${++count}`);
  const root = path.join(dir, 'Projets', 'AgenticOS');
  write(path.join(root, 'src', 'cli.ts'), '// cli');
  write(path.join(root, 'runs', '20261201-100000-sante-aaaa', 'meta.json'), JSON.stringify({ id: '20261201-100000-sante-aaaa', status }));
  const qa = path.join(dir, 'Projets', 'AgentQA');
  write(path.join(qa, '.agenticos', 'actions.yaml'), 'provider: AgentQA\nactions: []\n');
  spawnSync('git', ['init', '-q'], { cwd: qa });
  spawnSync('git', ['add', '.'], { cwd: qa });
  const legacyConfig = path.join(dir, 'profil', '.agenticos');
  write(path.join(legacyConfig, 'fournisseurs', 'brief-matinal', 'actions.yaml'), 'actions: []\n');
  write(path.join(legacyConfig, 'config.yaml'), [
    '# Configuration du poste',
    "operatorName: 'Arnaud'",
    "taskFolders: ['\\AgentPO\\', '\\AgenticOS\\']",
    'providers:',
    `  - '${path.join(qa, '.agenticos', 'actions.yaml')}'`,
    `  - '${path.join(legacyConfig, 'fournisseurs', 'brief-matinal', 'actions.yaml')}'`,
    'poste:',
    '  AgentPO:',
    "    specs: 'C:\\Specs'",
    `    agenticos: '${root}'`,
    '',
  ].join('\r\n'));
  const npm = path.join(dir, 'npm');
  write(path.join(npm, 'agenticos.cmd'), '"%dp0%\\node_modules\\agenticos\\bin\\agenticos.js" %*\r\n');
  write(path.join(npm, 'agenticos.ps1'), '& "node$exe"  "$basedir/node_modules/agenticos/bin/agenticos.js" $args\r\n');
  write(path.join(npm, 'agenticos'), 'exec node  "$basedir/node_modules/agenticos/bin/agenticos.js" "$@"\n');
  mkdirSync(path.join(npm, 'node_modules'), { recursive: true });
  symlinkSync(root, path.join(npm, 'node_modules', 'agenticos'), 'junction');
  const locks = path.join(dir, 'LocalAppData', 'AgenticOS');
  mkdirSync(path.join(locks, 'locks', 'abc'), { recursive: true });
  return { root, legacyConfig, config: path.join(dir, 'profil', '.izy-os'), runsTarget: path.join(dir, 'profil', 'izy', 'runs'), npm, locks, qa };
}

function migrate(b: Bench, ...extra: string[]): { status: number | null; out: string } {
  const child = spawnSync(POWERSHELL, [
    '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', SCRIPT,
    '-Root', b.root, '-LegacyConfigDir', b.legacyConfig, '-ConfigDir', b.config, '-RunsTarget', b.runsTarget,
    '-NpmDir', b.npm, '-LegacyLockDir', b.locks, '-SkipTasks', '-SkipServer', '-SkipPull', '-SkipBuild', ...extra,
  ], { encoding: 'utf8', windowsHide: true });
  return { status: child.status, out: `${child.stdout}\n${child.stderr}` };
}

describe('Migrate-Poste-51.ps1 (#51, D489)', { skip: process.platform !== 'win32' }, () => {
  it('migre configuration, runs, fournisseurs, shim et verrous', () => {
    const b = bench();
    const { status, out } = migrate(b);
    assert.equal(status, 0, out);
    // Configuration : dossier déplacé, ancienne copie gardée, clés réécrites.
    assert.equal(existsSync(b.legacyConfig), false);
    assert.ok(existsSync(path.join(b.config, 'config.yaml.avant-51')));
    assert.ok(existsSync(path.join(b.config, 'fournisseurs', 'brief-matinal', 'actions.yaml')));
    const config = readFileSync(path.join(b.config, 'config.yaml'), 'utf8');
    assert.match(config, /^taskFolders: \['\\izy-os\\'\]\r?$/m);
    assert.match(config, /\\AgentQA\\\.izy-os\\actions\.yaml'/);
    assert.match(config, /\\\.izy-os\\fournisseurs\\brief-matinal\\actions\.yaml'/);
    // Plus aucun ancien nom technique ; le chemin du dépôt garde son nom (D488).
    assert.doesNotMatch(config, /\.agenticos|^\s+agenticos:|'\\AgenticOS\\'/im);
    assert.match(config, /^ {4}specs: 'C:\\Specs'\r?$/m);
    assert.ok(config.includes(`runsDir: '${b.runsTarget}'`), config);
    // Sujets restés dans le dépôt (D487) : écrits en clair, car le dépôt ne s'appelle pas izy-os (D488) et AgentPO lit la clé.
    // Racine résolue par le script en chemin long : le dossier temporaire du runner GitHub est en 8.3 (RUNNER~1).
    const sujets = [path.join(b.root, 'sujets'), path.join(realpathSync.native(b.root), 'sujets')];
    assert.ok(sujets.some((dir) => config.includes(`subjectsDir: '${dir}'`)), config);
    // Runs déplacés hors du dépôt.
    assert.equal(existsSync(path.join(b.root, 'runs')), false);
    assert.ok(existsSync(path.join(b.runsTarget, '20261201-100000-sante-aaaa', 'meta.json')));
    // Fournisseur AgentQA : dossier renommé et indexé par git.
    assert.ok(existsSync(path.join(b.qa, '.izy-os', 'actions.yaml')));
    assert.equal(existsSync(path.join(b.qa, '.agenticos')), false);
    const staged = spawnSync('git', ['diff', '--cached', '--name-status'], { cwd: b.qa, encoding: 'utf8' }).stdout;
    assert.match(staged, /\.izy-os\/actions\.yaml/);
    // Shim npm : ancien retiré (le lien seul, jamais le dépôt), nouveau posé.
    assert.equal(existsSync(path.join(b.npm, 'agenticos.cmd')), false);
    assert.equal(existsSync(path.join(b.npm, 'node_modules', 'agenticos')), false);
    assert.ok(existsSync(path.join(b.root, 'src', 'cli.ts')), 'le dépôt reste intact');
    assert.match(readFileSync(path.join(b.npm, 'izy-os.cmd'), 'utf8'), /node_modules\\izy-os\\bin\\izy-os\.js/);
    assert.match(readFileSync(path.join(b.npm, 'izy-os.ps1'), 'utf8'), /node_modules\/izy-os\/bin\/izy-os\.js/);
    assert.match(readFileSync(path.join(b.npm, 'izy-os'), 'utf8'), /node_modules\/izy-os\/bin\/izy-os\.js/);
    const link = path.join(b.npm, 'node_modules', 'izy-os');
    assert.ok(lstatSync(link).isSymbolicLink());
    assert.equal(path.resolve(readlinkSync(link)).toLowerCase(), path.resolve(b.root).toLowerCase());
    // Verrous de l'ancien nom retirés.
    assert.equal(existsSync(b.locks), false);
  });

  it('une seconde passe ne change rien et réussit', () => {
    const b = bench();
    assert.equal(migrate(b).status, 0);
    const config = readFileSync(path.join(b.config, 'config.yaml'), 'utf8');
    const { status, out } = migrate(b);
    assert.equal(status, 0, out);
    assert.equal(readFileSync(path.join(b.config, 'config.yaml'), 'utf8'), config);
    assert.ok(existsSync(path.join(b.runsTarget, '20261201-100000-sante-aaaa', 'meta.json')));
  });

  it('-WhatIf ne touche à rien', () => {
    const b = bench();
    const { status, out } = migrate(b, '-WhatIf');
    assert.equal(status, 0, out);
    assert.ok(existsSync(path.join(b.legacyConfig, 'config.yaml')));
    assert.equal(existsSync(b.config), false);
    assert.ok(existsSync(path.join(b.root, 'runs', '20261201-100000-sante-aaaa', 'meta.json')));
    assert.ok(existsSync(path.join(b.npm, 'agenticos.cmd')));
    assert.ok(existsSync(path.join(b.qa, '.agenticos', 'actions.yaml')));
    assert.ok(existsSync(b.locks));
  });

  it('-WhatIf montre les lignes de config.yaml qui changeraient', () => {
    const b = bench();
    const { out } = migrate(b, '-WhatIf');
    assert.match(out, /VOIR\s*\| config\.yaml \+ taskFolders: \['\\izy-os\\'\]/);
    assert.match(out, /VOIR\s*\| config\.yaml - \s+agenticos: /);
    assert.match(out, /VOIR\s*\| config\.yaml \+ runsDir: /);
    assert.doesNotMatch(out, /FAIT/);
  });

  it('reprend une passe interrompue après la réécriture de la configuration', () => {
    const b = bench();
    // Passe interrompue : configuration déjà déplacée et réécrite, AgentQA pas encore renommé, runs encore dans le dépôt.
    const legacy = readFileSync(path.join(b.legacyConfig, 'config.yaml'), 'utf8');
    mkdirSync(b.config, { recursive: true });
    write(path.join(b.config, 'config.yaml'), legacy.replaceAll('\\.agenticos\\', '\\.izy-os\\'));
    rmSync(b.legacyConfig, { recursive: true, force: true });
    const { status, out } = migrate(b);
    assert.equal(status, 0, out);
    assert.ok(existsSync(path.join(b.qa, '.izy-os', 'actions.yaml')), out);
    assert.ok(existsSync(path.join(b.runsTarget, '20261201-100000-sante-aaaa', 'meta.json')));
    // Seconde passe sans refus, même avec subjectsDir qui cite le dossier du dépôt.
    assert.equal(migrate(b).status, 0);
  });

  it('refuse une ligne .agenticos qu’il ne sait pas migrer, sans rien toucher', () => {
    const b = bench();
    const file = path.join(b.legacyConfig, 'config.yaml');
    write(file, `${readFileSync(file, 'utf8')}providerRoots: ['C:\\Autre\\.agenticos\\x']\r\n`);
    const { status, out } = migrate(b);
    assert.equal(status, 2, out);
    assert.match(out, /non reconnue/);
    assert.ok(existsSync(file));
    assert.ok(existsSync(path.join(b.npm, 'agenticos.cmd')));
  });

  it('refuse de tourner quand un run est EN_COURS, sans rien toucher', () => {
    const b = bench('EN_COURS');
    const { status, out } = migrate(b);
    assert.equal(status, 2, out);
    assert.match(out, /EN_COURS/);
    assert.ok(existsSync(path.join(b.legacyConfig, 'config.yaml')));
    assert.ok(existsSync(path.join(b.root, 'runs', '20261201-100000-sante-aaaa', 'meta.json')));
  });
});
