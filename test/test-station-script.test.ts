// scripts/Test-Station.ps1 (#223, ADR-0063) : étage PowerShell du diagnostic, lancé pour de vrai sur des racines
// temporaires. Le contexte de l'app est forcé par IZY_OS_DIAG_APP, APPDATA et LOCALAPPDATA pointent vers des dossiers
// temporaires ; l'étage Node et le diagnostic d'un fournisseur sont de faux scripts. Le vrai Planificateur n'est jamais
// lu : une racine temporaire n'a pas de scripts\Install-StartupTask.ps1.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';

const SCRIPT = path.resolve(import.meta.dirname, '..', 'scripts', 'Test-Station.ps1');
const POWERSHELL = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const windows = { skip: process.platform !== 'win32', timeout: 120_000 };

const base = mkdtempSync(path.join(tmpdir(), 'izy-os-diag-'));
after(() => rmSync(base, { recursive: true, force: true }));

interface Control { id: string; etat: string; gravite: string; constat: string; correction?: { code: string; mode: string; commande?: string; dossier?: string } }
interface Result { format: number; contexte: Record<string, unknown>; controles: Control[]; resume: Record<string, number> }

let counter = 0;
function fresh(name: string): string {
  const dir = path.join(base, `${++counter}-${name}`);
  mkdirSync(dir, { recursive: true });
  return dir;
}

function run(root: string, env: Record<string, string> = {}): { status: number | null; result: Result; stdout: string } {
  const profile = fresh('profil');
  const child = spawnSync(POWERSHELL, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', SCRIPT, '-Root', root], {
    encoding: 'utf8', timeout: 110_000,
    env: {
      ...process.env, IZY_OS_DIAG_APP: 'non', APPDATA: path.join(profile, 'Roaming'), LOCALAPPDATA: path.join(profile, 'Local'),
      OneDrive: '', OneDriveCommercial: '', OneDriveConsumer: '', ...env,
    },
  });
  assert.ok(child.stdout.trim() !== '', `sortie vide ; erreur : ${child.stderr}`);
  return { status: child.status, result: JSON.parse(child.stdout) as Result, stdout: child.stdout };
}

const byId = (result: Result) => new Map(result.controles.map((control) => [control.id, control]));

/** Racine prête pour l'étage Node : package.json, node_modules installé, faux src\cli.ts qui rend `output`. */
function nodeReadyRoot(output: string): string {
  const root = fresh('racine');
  writeFileSync(path.join(root, 'package.json'), '{}');
  mkdirSync(path.join(root, 'node_modules'));
  writeFileSync(path.join(root, 'node_modules', '.package-lock.json'), '{}');
  mkdirSync(path.join(root, 'src'));
  writeFileSync(path.join(root, 'src', 'cli.ts'), output);
  return root;
}

const fakeStage = (contexte: unknown, controles: unknown[]) => `
const args = process.argv.slice(2);
if (args[0] !== 'diagnostic' || args[1] !== '--json') process.exit(2);
const controles = ${JSON.stringify(controles)};
controles.push({ id: 'args', etat: 'ok', gravite: 'facultatif', constat: args.join(' ') });
process.stdout.write(JSON.stringify({ format: 1, contexte: ${JSON.stringify(contexte)}, controles }) + '\\n');
process.exit(1);
`;

describe('Test-Station.ps1 : fichier', () => {
  it('en ASCII pur (un .ps1 sans BOM est lu en ANSI)', () => {
    assert.ok(readFileSync(SCRIPT).every((byte) => byte < 0x80));
  });

  it('winget : la source winget, jamais msstore (#227, passe 1 : code 59 dans la source msstore)', () => {
    const lines = readFileSync(SCRIPT, 'utf8').split('\n').filter((line) => /"winget \$?\w+ --id/.test(line));
    assert.ok(lines.length > 0);
    for (const line of lines) assert.match(line, /--source winget/, line.trim());
  });

  it('aucun verbe d’écriture, d’installation ni de téléchargement dans le script lui-même', () => {
    const code = readFileSync(SCRIPT, 'utf8').replace(/<#[\s\S]*?#>/, '').split('\n').filter((line) => !line.trim().startsWith('#')).join('\n');
    for (const verb of ['Set-Content', 'Add-Content', 'Out-File', 'New-Item', 'Remove-Item', 'Copy-Item', 'Move-Item', 'Set-ItemProperty',
      'Register-ScheduledTask', 'Unregister-ScheduledTask', 'Start-ScheduledTask', 'Invoke-WebRequest', 'Invoke-RestMethod', 'Invoke-Expression', 'Start-Process']) {
      assert.ok(!code.includes(verb), verb);
    }
    // Les commandes de correction ne sont que des textes : winget, npm et Install-StartupTask ne sont jamais lancés.
    assert.doesNotMatch(code, /Invoke-Captured\s+\S*(winget|npm)/i);
    assert.doesNotMatch(code, /\[(System\.)?IO\.File\]::(Write|Append|Create|Delete|Move|Copy)/i);
    // git status sans verrou : il réécrirait sinon .git\index.
    assert.match(code, /'--no-optional-locks', '-C', \$Root, 'status'/);
    const installerCalls = code.split('\n').filter((line) => line.includes('Invoke-Captured') && line.includes('$installer'));
    assert.equal(installerCalls.length, 1);
    assert.match(installerCalls[0]!, /'-Verify'/, 'Install-StartupTask.ps1 n’est lancé qu’en contrôle');
  });
});

describe('Test-Station.ps1 : racine vide', () => {
  it('JSON ASCII au format 1, clone en écart, étages suivants ignorés, code 1', windows, () => {
    const root = fresh('vide');
    const { status, result, stdout } = run(root);
    assert.equal(status, 1);
    assert.ok(/^[\x20-\x7e\r\n]*$/.test(stdout), 'sortie en ASCII pur');
    assert.equal(result.format, 1);
    assert.equal(result.contexte.racine, root);
    assert.equal(result.contexte.appDesktop, false);
    const ids = result.controles.map((control) => control.id);
    assert.deepEqual(ids.slice(0, 5), ['app-desktop', 'node', 'npm', 'git', 'dossier']);
    const controls = byId(result);
    assert.equal(controls.get('app-desktop')!.etat, 'ok');
    assert.equal(controls.get('dossier')!.etat, 'ok');
    assert.deepEqual([controls.get('clone')!.etat, controls.get('clone')!.correction?.code], ['ecart', 'cloner-izy-os']);
    assert.equal(controls.get('node-modules')!.etat, 'ignore');
    assert.equal(controls.get('etage-node')!.etat, 'ignore');
    assert.equal(controls.get('tache-serveur')!.etat, 'ignore');
    assert.ok(result.resume.bloquants >= 1);
  });

  it('racine introuvable : code 2', windows, () => {
    const child = spawnSync(POWERSHELL, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', SCRIPT, '-Root', path.join(base, 'absente')], { encoding: 'utf8', timeout: 60_000 });
    assert.equal(child.status, 2);
    assert.match(JSON.parse(child.stdout).erreur, /racine introuvable/);
  });
});

describe('Test-Station.ps1 : erreur imprévue', () => {
  it('JSON partiel avec l’erreur et code 2, jamais 1', windows, () => {
    const child = spawnSync(POWERSHELL, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', SCRIPT, '-Root', fresh('trap')], {
      encoding: 'utf8', timeout: 60_000, env: { ...process.env, IZY_OS_DIAG_APP: 'Claude_1.0.0.0_x64__abc123', LOCALAPPDATA: '' },
    });
    assert.equal(child.status, 2);
    const partial = JSON.parse(child.stdout);
    assert.match(partial.erreur, /^diagnostic interrompu : /);
    assert.equal(partial.contexte.racine !== undefined, true);
  });
});

describe('Test-Station.ps1 : node_modules et OneDrive', () => {
  it('dépendances absentes, puis package-lock.json plus récent : Install-Dependencies.ps1, qui garde une jonction (D508)', windows, () => {
    const root = fresh('modules');
    writeFileSync(path.join(root, 'package.json'), '{}');
    const absent = byId(run(root).result).get('node-modules')!;
    assert.deepEqual(absent.correction, {
      code: 'lancer-npm-ci', mode: 'commande', dossier: root,
      commande: `powershell -NoProfile -ExecutionPolicy Bypass -File '${path.join(root, 'scripts', 'Install-Dependencies.ps1')}'`,
    });
    mkdirSync(path.join(root, 'node_modules'));
    writeFileSync(path.join(root, 'node_modules', '.package-lock.json'), '{}');
    writeFileSync(path.join(root, 'package-lock.json'), '{}');
    utimesSync(path.join(root, 'node_modules', '.package-lock.json'), new Date('2026-01-01'), new Date('2026-01-01'));
    assert.equal(byId(run(root).result).get('node-modules')!.correction?.code, 'lancer-npm-ci');
  });

  it('dans OneDrive : écart bloquant ; avec node_modules en jonction : avertissement', windows, () => {
    const drive = fresh('OneDrive');
    const root = path.join(drive, 'izy-os');
    mkdirSync(root);
    const plain = byId(run(root, { OneDrive: drive }).result).get('dossier')!;
    assert.deepEqual([plain.etat, plain.gravite, plain.correction?.code], ['ecart', 'bloquant', 'deplacer-hors-onedrive']);
    const outside = fresh('modules-hors-onedrive');
    symlinkSync(outside, path.join(root, 'node_modules'), 'junction');
    const junction = byId(run(root, { OneDriveCommercial: drive }).result).get('dossier')!;
    assert.deepEqual([junction.etat, junction.gravite], ['avertissement', 'facultatif']);
  });
});

describe('Test-Station.ps1 : app desktop', () => {
  it('contexte forcé : copie virtuelle de claude signalée, npm link en geste de terminal, drapeaux passés à l’étage Node', windows, () => {
    const profile = fresh('profil-app');
    const local = path.join(profile, 'Local');
    const virtual = path.join(local, 'Packages', 'Claude_abc123', 'LocalCache', 'Roaming', 'npm', 'node_modules', '@anthropic-ai', 'claude-code', 'bin');
    mkdirSync(virtual, { recursive: true });
    writeFileSync(path.join(virtual, 'claude.exe'), '');
    const root = nodeReadyRoot(fakeStage({ port: 4999, scheduleFolder: '\\iZy\\', fournisseurs: [] }, []));
    const { result } = run(root, { IZY_OS_DIAG_APP: 'Claude_1.2.3.0_x64__abc123', LOCALAPPDATA: local, APPDATA: path.join(profile, 'Roaming') });
    const controls = byId(result);
    assert.equal(result.contexte.appDesktop, true);
    assert.equal(controls.get('app-desktop')!.etat, 'avertissement');
    assert.match(controls.get('app-desktop')!.constat, /claude\.exe \(npm global\)/);
    assert.equal(controls.get('npm-link')!.correction?.mode, 'terminal');
    assert.equal(controls.get('args')!.constat, 'diagnostic --json --app-desktop --copie-virtuelle-claude');
  });
});

describe('Test-Station.ps1 : étage Node et fournisseurs', () => {
  it('fusionne l’étage Node puis le diagnostic d’un fournisseur chargé, ids préfixés, contrôles hors format écartés', windows, () => {
    const providerDir = fresh('Fourni');
    mkdirSync(path.join(providerDir, '.izy-os'));
    writeFileSync(path.join(providerDir, '.izy-os', 'INSTALL.md'), '# Procédure\n');
    writeFileSync(path.join(providerDir, '.izy-os', 'Test-Station.ps1'), [
      'param([string]$IzyOs, [switch]$AppDesktop)',
      '$controles = @(',
      "  [ordered]@{ id = 'python'; etat = 'ecart'; gravite = 'bloquant'; constat = ('racine ' + $IzyOs); correction = [ordered]@{ code = 'installer-python'; mode = 'commande'; commande = 'winget install --id Python.Python.3.12 -e' } },",
      "  [ordered]@{ id = 'mauvais id !'; etat = 'ok'; gravite = 'bloquant'; constat = 'x' },",
      "  [ordered]@{ id = 'jeton'; etat = 'peut-etre'; gravite = 'bloquant'; constat = 'x' },",
      "  [ordered]@{ id = 'casse'; etat = 'ECART'; gravite = 'bloquant'; constat = 'x' },",
      "  [ordered]@{ id = 'procedure'; etat = 'ok'; gravite = 'facultatif'; constat = 'id deja pris' }",
      ')',
      "[Console]::Out.WriteLine((ConvertTo-Json -InputObject ([ordered]@{ format = 1; controles = $controles }) -Depth 5 -Compress))",
      'exit 1',
    ].join('\r\n'));
    const silent = fresh('Muet');
    const root = nodeReadyRoot(fakeStage(
      { port: 4999, scheduleFolder: '\\iZy\\', fournisseurs: [{ nom: 'Fourni', dossier: providerDir }, { nom: 'Muet', dossier: silent }, { nom: 'Mon Fourni', dossier: silent }] },
      [{ id: 'serveur', etat: 'ecart', gravite: 'bloquant', constat: 'muet', correction: { code: 'demarrer-serveur', mode: 'commande', commande: 'Start-ScheduledTask' } }],
    ));
    const { status, result } = run(root);
    assert.equal(status, 1);
    assert.equal(result.contexte.port, 4999);
    assert.equal(result.contexte.scheduleFolder, '\\iZy\\');
    const controls = byId(result);
    assert.equal(controls.get('etage-node'), undefined, 'étage Node lu');
    assert.equal(controls.get('args')!.constat, 'diagnostic --json');
    assert.equal(controls.get('serveur')!.correction?.code, 'demarrer-serveur');
    assert.equal(controls.get('Fourni:procedure')!.etat, 'ok');
    const python = controls.get('Fourni:python')!;
    assert.deepEqual([python.etat, python.correction?.code, python.constat], ['ecart', 'installer-python', `racine ${root}`]);
    assert.match(controls.get('Fourni:diagnostic')!.constat, /3 controle\(s\) de Fourni hors format/);
    assert.equal(controls.get('Fourni:procedure#2')!.constat, 'id deja pris');
    assert.match(controls.get('fournisseur-non-diagnostique')!.constat, /Mon Fourni/);
    assert.equal(controls.get('Muet:procedure')!.correction?.code, 'procedure-fournisseur-absente');
    const ids = result.controles.map((control) => control.id);
    // La tâche serveur se corrige avant de démarrer le serveur : elle précède l'étage Node.
    assert.ok(ids.indexOf('tache-serveur') < ids.indexOf('serveur') && ids.indexOf('serveur') < ids.indexOf('Fourni:python'));
    assert.equal(new Set(ids).size, ids.length, 'ids uniques');
  });

  it('étage Node ou fournisseur illisible : écart bloquant qui le dit', windows, () => {
    const broken = fresh('Casse');
    mkdirSync(path.join(broken, '.izy-os'));
    writeFileSync(path.join(broken, '.izy-os', 'Test-Station.ps1'), "Write-Output 'pas du JSON'");
    const root = nodeReadyRoot(fakeStage({ port: 4680, scheduleFolder: '\\izy-os\\', fournisseurs: [{ nom: 'Casse', dossier: broken }] }, []));
    const providerControl = byId(run(root).result).get('Casse:diagnostic')!;
    assert.deepEqual([providerControl.etat, providerControl.gravite, providerControl.correction?.code], ['ecart', 'bloquant', 'diagnostic-fournisseur-illisible']);

    const garbage = nodeReadyRoot('process.stdout.write("rien");');
    const stage = byId(run(garbage).result).get('etage-node')!;
    assert.deepEqual([stage.etat, stage.correction?.code], ['ecart', 'relancer-diagnostic']);
  });
});
