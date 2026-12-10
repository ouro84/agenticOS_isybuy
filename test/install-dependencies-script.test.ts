// scripts/Install-Dependencies.ps1 (#50, D508) : `npm ci` dans la racine, ou à côté de la cible quand node_modules est une
// jonction (copie OneDrive dont les dépendances vivent hors OneDrive). Un faux npm note le dossier où il tourne.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';

const SCRIPT = path.resolve(import.meta.dirname, '..', 'scripts', 'Install-Dependencies.ps1');
const POWERSHELL = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const windows = { skip: process.platform !== 'win32', timeout: 60_000 };

// Nom long : sur un runner, TEMP est un nom court 8.3 (RUNNER~1) que cmd.exe rend en nom long (%CD%).
const base = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'izy-os-deps-')));
after(() => rmSync(base, { recursive: true, force: true }));

let counter = 0;
function fresh(name: string): string {
  const dir = path.join(base, `${++counter}-${name}`);
  mkdirSync(dir, { recursive: true });
  return dir;
}

/** Faux npm : écrit son dossier courant et ses arguments dans le marqueur, sort sur le code demandé. */
function fakeNpm(code = 0): { npm: string; marker: string } {
  const dir = fresh('npm');
  const marker = path.join(dir, 'marqueur.txt');
  const npm = path.join(dir, 'npm.cmd');
  writeFileSync(npm, `@echo off\r\necho %CD%^|%*> "${marker}"\r\nexit /b ${code}\r\n`);
  return { npm, marker };
}

function clone(): string {
  const root = fresh('racine');
  writeFileSync(path.join(root, 'package.json'), '{"name":"izy-os"}');
  writeFileSync(path.join(root, 'package-lock.json'), '{"lockfileVersion":3}');
  return root;
}

function run(root: string, npm: string) {
  return spawnSync(POWERSHELL, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', SCRIPT, '-Root', root, '-Npm', npm], { encoding: 'utf8', timeout: 50_000 });
}

describe('Install-Dependencies.ps1', () => {
  it('lance npm ci dans la racine', windows, () => {
    const root = clone();
    const { npm, marker } = fakeNpm();
    const child = run(root, npm);
    assert.equal(child.status, 0, child.stdout + child.stderr);
    assert.equal(readFileSync(marker, 'utf8').trim(), `${root}|ci`);
  });

  it('jonction : copie package.json et package-lock.json à côté de la cible, y lance npm ci, garde la jonction', windows, () => {
    const root = clone();
    const outside = fresh('hors-onedrive');
    const target = path.join(outside, 'node_modules');
    mkdirSync(target);
    symlinkSync(target, path.join(root, 'node_modules'), 'junction');
    const { npm, marker } = fakeNpm();
    const child = run(root, npm);
    assert.equal(child.status, 0, child.stdout + child.stderr);
    assert.equal(readFileSync(marker, 'utf8').trim(), `${outside}|ci`);
    assert.equal(readFileSync(path.join(outside, 'package-lock.json'), 'utf8'), '{"lockfileVersion":3}');
    assert.equal(readFileSync(path.join(outside, 'package.json'), 'utf8'), '{"name":"izy-os"}');
    assert.ok(lstatSync(path.join(root, 'node_modules')).isSymbolicLink(), 'la jonction reste');
    assert.equal(path.resolve(readlinkSync(path.join(root, 'node_modules'))), path.resolve(target));
    assert.match(child.stdout, /jonction/);
  });

  it('refuse une jonction dont la cible n’est pas un dossier node_modules', windows, () => {
    const root = clone();
    const odd = fresh('cible-bizarre');
    symlinkSync(odd, path.join(root, 'node_modules'), 'junction');
    const { npm, marker } = fakeNpm();
    const child = run(root, npm);
    assert.equal(child.status, 2);
    assert.throws(() => readFileSync(marker));
  });

  it('un npm qui avertit sur stderr (redirigé, comme sous la session ou le CLI) ne fait pas échouer le script', windows, () => {
    const root = clone();
    const dir = fresh('npm-bavard');
    const npm = path.join(dir, 'npm.cmd');
    writeFileSync(npm, '@echo off\r\necho npm warn deprecated inflight@1.0.6 1>&2\r\necho added 1 package\r\nexit /b 0\r\n');
    const child = run(root, npm);
    assert.equal(child.status, 0, child.stdout + child.stderr);
    assert.match(child.stdout, /Dependances installees/);
  });

  it('rend le code de npm quand il échoue', windows, () => {
    const root = clone();
    const { npm } = fakeNpm(1);
    assert.equal(run(root, npm).status, 1);
  });

  it('refuse une racine sans package-lock.json', windows, () => {
    const root = fresh('vide');
    const { npm } = fakeNpm();
    assert.equal(run(root, npm).status, 2);
  });
});
