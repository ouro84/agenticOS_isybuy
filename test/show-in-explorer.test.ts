// Scripts d'ouverture des fichiers produits (#40, ADR-0033) : les refus de scripts/Show-InExplorer.ps1 et d'Open-File.ps1.
// Windows seulement. Le cas qui ouvre l'explorateur ou une application n'est jamais lancé en test : seuls les codes de
// refus (2) et d'introuvable (3) sont exercés, avant tout Start-Process.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

const windows = process.platform === 'win32';
const scripts = path.join(import.meta.dirname, '..', 'scripts');

function runScript(name: string, variable: string, value: string | undefined, more: Record<string, string> = {}): { code: number | null; stderr: string } {
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env[variable];
  delete env.AGENTICOS_REVEAL_ROOT;
  Object.assign(env, more);
  if (value !== undefined) env[variable] = value;
  const result = spawnSync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(scripts, name)],
    { env, encoding: 'utf8', windowsHide: true, timeout: 60_000 },
  );
  return { code: result.status, stderr: result.stderr ?? '' };
}

describe('scripts/Show-InExplorer.ps1', { skip: !windows && 'Windows seulement' }, () => {
  let dir: string;
  let existing: string;
  const reveal = (value: string | undefined) => runScript('Show-InExplorer.ps1', 'AGENTICOS_REVEAL_PATH', value);

  before(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'agenticos-reveal-'));
    existing = path.join(dir, 'present.md');
    writeFileSync(existing, 'x');
  });
  after(() => rmSync(dir, { recursive: true, force: true }));

  it('variable absente ou vide : code 2', () => {
    assert.equal(reveal(undefined).code, 2);
    assert.equal(reveal('').code, 2);
  });

  it('chemin relatif : code 2', () => {
    assert.equal(reveal('present.md').code, 2);
    assert.equal(reveal('..\\present.md').code, 2);
    assert.equal(reveal('\\present.md').code, 2);
  });

  it('UNC et appareil : code 2', () => {
    for (const value of ['\\\\hote.invalide\\p\\x.md', '//hote.invalide/p/x.md', '\\\\?\\C:\\Windows\\x.md', '\\\\.\\pipe\\x']) {
      assert.equal(reveal(value).code, 2, value);
    }
  });

  it('extension hors liste blanche : code 2, même si le fichier existe', () => {
    for (const name of ['x.exe', 'x.ps1', 'x.bat', 'x.docm', 'x.svg', 'x.lnk', 'x.md.exe', 'sans-extension']) {
      const file = path.join(dir, name);
      writeFileSync(file, 'x');
      assert.equal(reveal(file).code, 2, name);
    }
  });

  it('flux de données alterné : code 2', () => {
    assert.equal(reveal(`${existing}:flux.md`).code, 2);
    assert.equal(reveal(path.join(dir, 'x.exe:s.md')).code, 2);
  });

  it('saut de ligne final, caractère de contrôle, jokers : code 2 (fin de motif en \\z)', () => {
    assert.equal(reveal(`${existing}\n`).code, 2);
    assert.equal(reveal(`${existing}\r\n`).code, 2);
    assert.equal(reveal(path.join(dir, 'a\u0007.md')).code, 2);
    assert.equal(reveal(path.join(dir, 'a*.md')).code, 2);
    assert.equal(reveal(path.join(dir, 'a?.md')).code, 2);
  });

  it('chemin de plus de 1 000 caractères : code 2', () => {
    assert.equal(reveal(path.join(dir, `${'a'.repeat(1000)}.md`)).code, 2);
  });

  it('fichier absent, ou dossier portant une extension admise : code 3', () => {
    assert.equal(reveal(path.join(dir, 'absent.md')).code, 3);
    assert.equal(reveal(path.join(dir, 'absent.docx')).code, 3);
    mkdirSync(path.join(dir, 'dossier.md'));
    assert.equal(reveal(path.join(dir, 'dossier.md')).code, 3);
  });
});

describe('scripts/Show-InExplorer.ps1 : mode dossier pj (#76)', { skip: !windows && 'Windows seulement' }, () => {
  let dir: string;
  let root: string;
  const BS = String.fromCharCode(92);
  /** Chemin `<racine>\<id>\pj` ; la racine des sujets est passée par AGENTICOS_REVEAL_ROOT comme le fait le serveur. */
  const reveal = (value: string | undefined, rootValue: string | null = root) => runScript('Show-InExplorer.ps1', 'AGENTICOS_REVEAL_PATH', value, rootValue === null ? {} : { AGENTICOS_REVEAL_ROOT: rootValue });

  before(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'agenticos-revealpj-'));
    root = path.join(dir, 'sujets');
    mkdirSync(root);
  });
  after(() => rmSync(dir, { recursive: true, force: true }));

  it('reste en ASCII, fins de motif en \\z, lien et jonction détectés par LinkType (pas par l\'attribut ReparsePoint)', () => {
    const source = readFileSync(path.join(scripts, 'Show-InExplorer.ps1'));
    assert.ok(source.every((byte) => byte < 128));
    const text = source.toString('latin1');
    assert.ok(text.includes("'(?i)\\\\pj\\z'"));
    assert.ok(text.includes('LinkType'));
    assert.ok(!text.includes('ReparsePoint'), 'un dossier OneDrive Files On-Demand porte ReparsePoint sans être un lien');
  });

  it('sans AGENTICOS_REVEAL_ROOT, ou racine illisible : code 2', () => {
    mkdirSync(path.join(root, 'a', 'pj'), { recursive: true });
    const pj = path.join(root, 'a', 'pj');
    assert.equal(reveal(pj, null).code, 2);
    assert.equal(reveal(pj, '').code, 2);
    assert.equal(reveal(pj, 'sujets').code, 2);
  });

  it('forme exacte <racine>\\<id>\\pj exigée : autre racine, profondeur, id hors motif, « .. » : code 2', () => {
    const other = path.join(dir, 'ailleurs');
    for (const pj of [
      path.join(other, 'a', 'pj'),
      path.join(root, 'pj'),
      path.join(root, 'a', 'b', 'pj'),
      path.join(root, 'A', 'pj'),
      path.join(root, '-a', 'pj'),
      path.join(root, 'a_b', 'pj'),
      path.join(root, 'a'.repeat(65), 'pj'),
      `${root}${BS}a${BS}..${BS}a${BS}pj`,
      `${root}${BS}..${BS}sujets${BS}a${BS}pj`,
      `${root}x${BS}a${BS}pj`,
    ]) assert.equal(reveal(pj).code, 2, pj);
  });

  it('dossier pj absent : code 3', () => {
    assert.equal(reveal(path.join(root, 'absent', 'pj')).code, 3);
  });

  it('dossier qui ne s\'appelle pas pj : code 2 (extension refusée), comme avant', () => {
    mkdirSync(path.join(dir, 'autre'));
    assert.equal(reveal(path.join(dir, 'autre')).code, 2);
  });

  it('pj jonction ou lien symbolique : code 2, sans ouvrir l\'explorateur ; le dossier du sujet jonction aussi', () => {
    const target = path.join(dir, 'cible');
    mkdirSync(target);
    mkdirSync(path.join(root, 'lie'));
    symlinkSync(target, path.join(root, 'lie', 'pj'), 'junction');
    assert.equal(reveal(path.join(root, 'lie', 'pj')).code, 2);
    const real = path.join(dir, 'reel');
    mkdirSync(path.join(real, 'pj'), { recursive: true });
    symlinkSync(real, path.join(root, 'deplace'), 'junction');
    assert.equal(reveal(path.join(root, 'deplace', 'pj')).code, 2);
  });
});

describe('scripts/Open-File.ps1 : extensions élargies',{ skip: !windows && 'Windows seulement' }, () => {
  let dir: string;
  const open = (value: string) => runScript('Open-File.ps1', 'AGENTICOS_OPEN_PATH', value);

  before(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'agenticos-openfile-'));
  });
  after(() => rmSync(dir, { recursive: true, force: true }));

  it('formats à macros, SVG et raccourcis : code 2', () => {
    for (const name of ['x.docm', 'x.xlsm', 'x.pptm', 'x.svg', 'x.htm', 'x.hta', 'x.lnk', 'x.url']) {
      const file = path.join(dir, name);
      writeFileSync(file, 'x');
      assert.equal(open(file).code, 2, name);
    }
  });

  it('nouvelles extensions admises : un fichier absent donne 3, pas 2 (la liste passe, l’ouverture n’est pas lancée)', () => {
    for (const name of ['absent.docx', 'absent.xlsx', 'absent.pptx', 'absent.png', 'absent.jpg', 'absent.jpeg', 'ABSENT.JPG']) {
      assert.equal(open(path.join(dir, name)).code, 3, name);
    }
  });
});
