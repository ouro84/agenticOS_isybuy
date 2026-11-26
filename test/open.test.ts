// Ouvrir le fichier source d'une question (#29) : résolution bornée aux dossiers de l'action (resolveOpenable) et
// route POST /api/runs/:id/questions/:qid/open. L'ouvreur est toujours simulé : aucun fichier n'est ouvert pour de vrai.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import type { Action } from '../src/registry/schema.ts';
import type { OpenFs } from '../src/server/open.ts';
import type { Question } from '../src/runs/questions.ts';
import {
  MAX_PREVIEW_BYTES, OPENABLE_EXTENSIONS, PREVIEW_EXTENSIONS, realRootCache, resolveOpenable, resolveRunOutput, resolveUnderRoots,
} from '../src/server/open.ts';
import { startServer } from '../src/server/serve.ts';
import type { ServerHandle } from '../src/server/serve.ts';
import { runMeta } from './fixtures/runs/setup.ts';
import { waitUntil } from './helpers/wait.ts';

let root: string;
let cwd: string;
let outside: string;

const touch = (file: string) => {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, 'x');
  return file;
};

describe('resolveOpenable', () => {
  before(() => {
    root = mkdtempSync(path.join(tmpdir(), 'agenticos-open-'));
    cwd = path.join(root, 'cwd');
    outside = path.join(root, 'dehors');
    mkdirSync(cwd, { recursive: true });
    mkdirSync(outside, { recursive: true });
    touch(path.join(cwd, 'livrable.md'));
    touch(path.join(cwd, 'LIVRABLE.MD'));
    touch(path.join(cwd, 'livrable.ps1'));
    touch(path.join(cwd, 'sans-extension'));
    touch(path.join(outside, 'autre.md'));
    mkdirSync(path.join(cwd, 'dossier.md'));
  });
  after(() => rmSync(root, { recursive: true, force: true }));

  it('fichier .md sous le cwd (relatif ou absolu) : ok, chemin réel', () => {
    const relative = resolveOpenable('livrable.md', [cwd]);
    assert.equal(relative.ok, true);
    if (relative.ok) assert.equal(relative.file.toLowerCase(), path.join(cwd, 'livrable.md').toLowerCase());
    assert.equal(resolveOpenable(path.join(cwd, 'livrable.md'), [cwd]).ok, true);
  });

  it('ancre #fragment coupée avant résolution', () => {
    assert.equal(resolveOpenable('livrable.md#section-2', [cwd]).ok, true);
  });

  it('extension comparée sans casse', () => {
    assert.equal(resolveOpenable('LIVRABLE.MD', [cwd]).ok, true);
  });

  it('.. qui sort du cwd : outside', () => {
    assert.deepEqual(resolveOpenable(path.join('..', 'dehors', 'autre.md'), [cwd]), { ok: false, reason: 'outside' });
    assert.deepEqual(resolveOpenable(path.join(outside, 'autre.md'), [cwd]), { ok: false, reason: 'outside' });
  });

  it('jonction sous le cwd qui pointe dehors : outside', (t) => {
    const link = path.join(cwd, 'lien');
    try {
      symlinkSync(outside, link, 'junction');
    } catch {
      t.skip('jonction impossible à créer');
      return;
    }
    assert.deepEqual(resolveOpenable(path.join('lien', 'autre.md'), [cwd]), { ok: false, reason: 'outside' });
  });

  it('extension hors liste (.ps1, aucune) : extension', () => {
    assert.deepEqual(resolveOpenable('livrable.ps1', [cwd]), { ok: false, reason: 'extension' });
    assert.deepEqual(resolveOpenable('sans-extension', [cwd]), { ok: false, reason: 'extension' });
  });

  it('absent : missing ; dossier : not-file', () => {
    assert.deepEqual(resolveOpenable('absent.md', [cwd]), { ok: false, reason: 'missing' });
    assert.deepEqual(resolveOpenable('dossier.md', [cwd]), { ok: false, reason: 'not-file' });
  });

  it('plusieurs racines : un fichier sous la seconde passe ; racine absente ignorée', () => {
    const file = path.join(outside, 'autre.md');
    assert.equal(resolveOpenable(file, [path.join(root, 'nulle-part'), cwd, outside]).ok, true);
  });

  it('UNC, appareil, pipe : outside sans aucun appel au système de fichiers', () => {
    const calls: string[] = [];
    const spy = {
      realpath: (file: string) => {
        calls.push(file);
        throw new Error('fs touché');
      },
      isFile: (file: string) => {
        calls.push(file);
        throw new Error('fs touché');
      },
    };
    for (const source of [
      '\\\\hote.invalide\\partage\\x.md', '//hote.invalide/partage/x.md', '\\\\?\\C:\\Windows\\x.md', '\\\\.\\pipe\\x',
      '\\\\?\\UNC\\hote.invalide\\p\\x.md', path.join(outside, 'autre.md'),
    ]) {
      assert.deepEqual(resolveOpenable(source, [cwd], spy), { ok: false, reason: 'outside' }, source);
    }
    assert.deepEqual(calls, []);
  });

  it('flux de données alterné (x.exe:s.md) : refusé', () => {
    const calls: string[] = [];
    const spy = { realpath: (file: string) => (calls.push(file), file), isFile: () => true };
    assert.deepEqual(resolveOpenable(path.join(cwd, 'x.exe:s.md'), [cwd], spy), { ok: false, reason: 'extension' });
    assert.deepEqual(resolveOpenable('livrable.md:flux', [cwd], spy), { ok: false, reason: 'extension' });
    assert.deepEqual(calls, []);
    assert.deepEqual(resolveOpenable(path.join(cwd, 'x.exe:s.md'), [cwd]), { ok: false, reason: 'extension' });
  });

  it('source vide ou trop longue : missing', () => {
    assert.deepEqual(resolveOpenable('', [cwd]), { ok: false, reason: 'missing' });
    assert.deepEqual(resolveOpenable('#seul', [cwd]), { ok: false, reason: 'missing' });
    assert.deepEqual(resolveOpenable(`${'a'.repeat(501)}.md`, [cwd]), { ok: false, reason: 'missing' });
  });
});

/** Faux système de fichiers qui note chaque appel et lève : preuve qu'un refus n'y touche pas. */
function spyFs() {
  const calls: string[] = [];
  return {
    calls,
    fs: {
      realpath: (file: string) => {
        calls.push(file);
        throw new Error('fs touché');
      },
      isFile: (file: string) => {
        calls.push(file);
        throw new Error('fs touché');
      },
    },
  };
}

describe('résolution des fichiers produits (#40, ADR-0033)', () => {
  let dir: string;
  let work: string;
  let elsewhere: string;
  const stub = (cwdOf: string): Action => ({ id: 'agent', cwd: cwdOf } as unknown as Action);
  const meta = (...outputs: unknown[]) => ({ actionId: 'agent', outputs: outputs as string[] });

  before(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'agenticos-prod-'));
    work = path.join(dir, 'work');
    elsewhere = path.join(dir, 'ailleurs');
    for (const name of ['a#b.md', 'rapport.md', 'RAPPORT.MD', path.join('sorties', 'spec.md'), 'tableau.docx', 'image.png', 'photo.jpeg', 'photo.JPG', 'classeur.xlsx', 'deck.pptx',
      'macro.docm', 'macro.xlsm', 'macro.pptm', 'dessin.svg', 'page.htm', 'appli.hta', 'raccourci.lnk', 'lien.url', 'x.js', 'x.ps1', 'x.bat', 'x.cmd', 'x.exe']) {
      touch(path.join(work, name));
    }
    mkdirSync(path.join(work, 'dossier.md'), { recursive: true });
    touch(path.join(elsewhere, 'secret.md'));
  });
  after(() => rmSync(dir, { recursive: true, force: true }));

  describe('resolveUnderRoots', () => {
    it('# dans le nom : le nom n’est pas coupé (aucun retrait d’ancre)', () => {
      const found = resolveUnderRoots(path.join(work, 'a#b.md'), [work]);
      assert.equal(found.ok, true);
      if (found.ok) assert.equal(found.file.toLowerCase(), path.join(work, 'a#b.md').toLowerCase());
      assert.deepEqual(resolveUnderRoots(path.join(work, 'rapport.md#section'), [work]), { ok: false, reason: 'missing' });
    });

    it('chemin absolu ou relatif sous la racine : ok ; au-dessus ou ailleurs : outside', () => {
      assert.equal(resolveUnderRoots(path.join(work, 'rapport.md'), [work]).ok, true);
      assert.equal(resolveUnderRoots(path.join('sorties', 'spec.md'), [work]).ok, true);
      assert.deepEqual(resolveUnderRoots(path.join(elsewhere, 'secret.md'), [work]), { ok: false, reason: 'outside' });
      assert.deepEqual(resolveUnderRoots(path.join('..', 'ailleurs', 'secret.md'), [work]), { ok: false, reason: 'outside' });
    });

    it('longueur maximale passée en paramètre ; vide ou NUL : missing', () => {
      const long = path.join(work, `${'a'.repeat(600)}.md`);
      assert.deepEqual(resolveUnderRoots(long, [work], undefined, 500), { ok: false, reason: 'missing' });
      assert.deepEqual(resolveUnderRoots('', [work]), { ok: false, reason: 'missing' });
      assert.deepEqual(resolveUnderRoots(`${path.join(work, 'rapport.md')}\u0000.png`, [work]), { ok: false, reason: 'missing' });
    });

    it('UNC et appareil : outside sans aucun appel au système de fichiers', () => {
      const { calls, fs } = spyFs();
      for (const raw of ['\\\\hote.invalide\\p\\x.md', '//hote.invalide/p/x.md', '\\\\?\\C:\\Windows\\x.md', '\\\\.\\pipe\\x', '//?/C:/Windows/x.md', '//./pipe/x']) {
        assert.deepEqual(resolveUnderRoots(raw, [work], fs), { ok: false, reason: 'outside' }, raw);
      }
      assert.deepEqual(calls, []);
    });

    it('flux de données alterné : extension, sans appel au système de fichiers', () => {
      const { calls, fs } = spyFs();
      assert.deepEqual(resolveUnderRoots(path.join(work, 'x.exe:s.md'), [work], fs), { ok: false, reason: 'extension' });
      assert.deepEqual(calls, []);
    });
  });

  describe('resolveOpenable (comportement inchangé)', () => {
    it('retire encore l’ancre et borne encore à 500 caractères', () => {
      assert.equal(resolveOpenable('rapport.md#section-2', [work]).ok, true);
      assert.deepEqual(resolveOpenable('#seul', [work]), { ok: false, reason: 'missing' });
      assert.deepEqual(resolveOpenable(`${'a'.repeat(501)}.md`, [work]), { ok: false, reason: 'missing' });
    });
  });

  describe('liste blanche d’extensions', () => {
    it('contient exactement les quatorze extensions de l’ADR-0033', () => {
      assert.deepEqual([...OPENABLE_EXTENSIONS].sort(),
        ['.csv', '.docx', '.html', '.jpeg', '.jpg', '.json', '.md', '.pdf', '.png', '.pptx', '.txt', '.xlsx', '.yaml', '.yml']);
      assert.deepEqual([...PREVIEW_EXTENSIONS], ['.md', '.txt', '.json']);
      for (const extension of PREVIEW_EXTENSIONS) assert.ok((OPENABLE_EXTENSIONS as readonly string[]).includes(extension));
      assert.equal(MAX_PREVIEW_BYTES, 1_048_576);
    });

    it('nouvelles extensions admises (sans casse)', () => {
      for (const name of ['tableau.docx', 'classeur.xlsx', 'deck.pptx', 'image.png', 'photo.jpeg', 'photo.JPG']) {
        assert.equal(resolveUnderRoots(path.join(work, name), [work]).ok, true, name);
        assert.equal(resolveOpenable(name, [work]).ok, true, name);
      }
    });

    it('formats à macros, SVG, scripts et exécutables : extension', () => {
      for (const name of ['macro.docm', 'macro.xlsm', 'macro.pptm', 'dessin.svg', 'page.htm', 'appli.hta', 'raccourci.lnk', 'lien.url', 'x.js', 'x.ps1', 'x.bat', 'x.cmd', 'x.exe']) {
        assert.deepEqual(resolveUnderRoots(path.join(work, name), [work]), { ok: false, reason: 'extension' }, name);
        assert.deepEqual(resolveOpenable(name, [work]), { ok: false, reason: 'extension' }, name);
      }
    });
  });

  describe('resolveRunOutput', () => {
    const rapport = () => path.join(work, 'rapport.md');

    it('n hors forme ou hors bornes, entrée invalide : unknown', () => {
      const outputs = [rapport()];
      for (const n of ['', '-1', '1.5', '1e1', '0x1', ' 0', '0 ', '0\n', '1000', '٠', 'a']) {
        assert.deepEqual(resolveRunOutput(meta(...outputs), n, stub(work)), { ok: false, reason: 'unknown' }, JSON.stringify(n));
      }
      assert.deepEqual(resolveRunOutput(meta(...outputs), '1', stub(work)), { ok: false, reason: 'unknown' });
      assert.deepEqual(resolveRunOutput({ actionId: 'agent', outputs: null }, '0', stub(work)), { ok: false, reason: 'unknown' });
      assert.equal(resolveRunOutput(meta(...outputs), '0', stub(work)).ok, true);
      assert.equal(resolveRunOutput(meta(...outputs), '000', stub(work)).ok, true);
    });

    it('entrée de meta.outputs relative, non texte, avec contrôle ou de plus de 1 000 caractères : unknown, sans toucher au disque', () => {
      const { calls, fs } = spyFs();
      const longPath = `${work}\\${'a'.repeat(1000)}.md`;
      for (const entry of ['rapport.md', 42, null, { path: rapport() }, `${rapport()}\n`, `${work}\\a\u0007.md`, longPath]) {
        assert.deepEqual(resolveRunOutput(meta(entry), '0', stub(work), fs), { ok: false, reason: 'unknown' }, JSON.stringify(entry));
      }
      assert.deepEqual(calls, []);
    });

    it('action absente ou cwd vide : action-absente', () => {
      assert.deepEqual(resolveRunOutput(meta(rapport()), '0', undefined), { ok: false, reason: 'action-absente' });
      assert.deepEqual(resolveRunOutput(meta(rapport()), '0', stub('')), { ok: false, reason: 'action-absente' });
    });

    it('le cwd du registre fait foi : le même chemin est outside sous un autre cwd', () => {
      const file = path.join(elsewhere, 'secret.md');
      assert.deepEqual(resolveRunOutput(meta(file), '0', stub(work)), { ok: false, reason: 'outside' });
      assert.equal(resolveRunOutput(meta(file), '0', stub(elsewhere)).ok, true);
    });

    it('seul le cwd est une racine : aucun autre dossier ne passe', () => {
      assert.deepEqual(resolveRunOutput(meta(path.join(dir, 'racine.md')), '0', stub(work)), { ok: false, reason: 'outside' });
    });

    it('jonction sous le cwd qui pointe dehors : outside', (t) => {
      const link = path.join(work, 'jonction');
      try {
        symlinkSync(elsewhere, link, 'junction');
      } catch {
        t.skip('jonction impossible à créer');
        return;
      }
      assert.deepEqual(resolveRunOutput(meta(path.join(link, 'secret.md')), '0', stub(work)), { ok: false, reason: 'outside' });
    });

    it('racine sans lecteur ou lecteur sans séparateur (\\foo, /foo, C:foo) : unknown, sans toucher au disque', () => {
      const { calls, fs } = spyFs();
      for (const entry of ['\\foo', '/foo', '\\foo\\x.md', '/foo/x.md', 'C:foo', 'C:foo.md', 'c:x.md', ':\\x.md', '1:\\x.md']) {
        assert.deepEqual(resolveRunOutput(meta(entry), '0', stub(work), fs), { ok: false, reason: 'unknown' }, entry);
      }
      assert.deepEqual(calls, []);
      assert.equal(resolveRunOutput(meta(rapport().replaceAll('\\', '/')), '0', stub(work)).ok, true);
    });

    it('UNC, appareil et flux alterné forgés dans meta.outputs : refusés sans appel au système de fichiers', () => {
      const { calls, fs } = spyFs();
      for (const entry of ['\\\\hote.invalide\\p\\x.md', '//hote.invalide/p/x.md', '\\\\?\\C:\\Windows\\x.md', '\\\\.\\pipe\\x', '\\\\?\\UNC\\hote.invalide\\p\\x.md']) {
        assert.deepEqual(resolveRunOutput(meta(entry), '0', stub(work), fs), { ok: false, reason: 'unknown' }, entry);
      }
      assert.deepEqual(resolveRunOutput(meta(path.join(work, 'x.exe:s.md')), '0', stub(work), fs), { ok: false, reason: 'extension' });
      assert.deepEqual(calls, []);
    });

    it('.. qui sort du cwd : outside', () => {
      assert.deepEqual(resolveRunOutput(meta(path.join(work, '..', 'ailleurs', 'secret.md')), '0', stub(work)), { ok: false, reason: 'outside' });
    });

    it('fichier absent : absent ; dossier : not-file ; extension refusée : extension', () => {
      assert.deepEqual(resolveRunOutput(meta(path.join(work, 'supprime.md')), '0', stub(work)), { ok: false, reason: 'absent' });
      assert.deepEqual(resolveRunOutput(meta(path.join(work, 'dossier.md')), '0', stub(work)), { ok: false, reason: 'not-file' });
      assert.deepEqual(resolveRunOutput(meta(path.join(work, 'x.ps1')), '0', stub(work)), { ok: false, reason: 'extension' });
    });

    it('# dans le nom d’un fichier produit : ok', () => {
      assert.equal(resolveRunOutput(meta(path.join(work, 'a#b.md')), '0', stub(work)).ok, true);
    });

    it('rend le chemin réel et le dossier relatif au cwd réel (vide à la racine, null jamais pour un refus)', () => {
      const nested = resolveRunOutput(meta(path.join(work, 'sorties', 'spec.md')), '0', stub(work));
      assert.equal(nested.ok, true);
      if (nested.ok) {
        assert.equal(nested.file.toLowerCase(), path.join(work, 'sorties', 'spec.md').toLowerCase());
        assert.equal(nested.folder, 'sorties');
      }
      const top = resolveRunOutput(meta(rapport()), '0', stub(work));
      assert.equal(top.ok && top.folder, '');
    });

    const countingFs = () => {
      const seen: string[] = [];
      const fs: OpenFs = { realpath: (file) => { seen.push(file); return realpathSync(file); }, isFile: (file) => statSync(file).isFile() };
      return { seen, fs };
    };
    const ofCwd = (seen: string[], cwdOf: string) => seen.filter((file) => file === cwdOf).length;

    it('un seul realpath du cwd par appel (racines et dossier), puis un seul pour toute une série avec realRootCache', () => {
      const single = countingFs();
      const alone = resolveRunOutput(meta(path.join(work, 'sorties', 'spec.md')), '0', stub(work), single.fs);
      assert.equal(ofCwd(single.seen, work), 1, 'mémo local : le cwd n’est résolu qu’une fois pour les racines et le dossier');
      assert.equal(single.seen.length, 2);

      const series = countingFs();
      const cache = realRootCache(series.fs);
      const first = resolveRunOutput(meta(path.join(work, 'sorties', 'spec.md')), '0', stub(work), series.fs, cache);
      const second = resolveRunOutput(meta(rapport()), '0', stub(work), series.fs, cache);
      assert.deepEqual(first, alone);
      assert.equal(second.ok && second.folder, '');
      assert.equal(ofCwd(series.seen, work), 1);
      assert.equal(series.seen.length, 3, 'cwd une fois, plus un realpath par fichier');
    });

    it('avec realRootCache, les garanties restent (hors racine, absent, extension, racine absente) et un échec de racine est mémorisé', () => {
      const { seen, fs } = countingFs();
      const cache = realRootCache(fs);
      assert.deepEqual(resolveRunOutput(meta(path.join(elsewhere, 'secret.md')), '0', stub(work), fs, cache), { ok: false, reason: 'outside' });
      assert.deepEqual(resolveRunOutput(meta(path.join(work, 'supprime.md')), '0', stub(work), fs, cache), { ok: false, reason: 'absent' });
      assert.deepEqual(resolveRunOutput(meta(path.join(work, 'x.ps1')), '0', stub(work), fs, cache), { ok: false, reason: 'extension' });
      assert.equal(ofCwd(seen, work), 1);
      const gone = path.join(dir, 'racine-absente');
      const lost = countingFs();
      const lostCache = realRootCache(lost.fs);
      for (let i = 0; i < 3; i++) {
        assert.deepEqual(resolveRunOutput(meta(path.join(gone, 'x.md')), '0', stub(gone), lost.fs, lostCache), { ok: false, reason: 'absent' });
      }
      assert.equal(ofCwd(lost.seen, gone), 1, 'une racine introuvable n’est pas re-résolue');
    });

    it('un chemin refusé d’avance ne résout pas le cwd, même avec realRootCache', () => {
      const { seen, fs } = countingFs();
      const cache = realRootCache(fs);
      resolveRunOutput(meta(path.join(work, 'x.exe:s.md')), '0', stub(work), fs, cache);
      resolveRunOutput(meta(path.join(elsewhere, 'secret.md')), '0', stub(work), fs, cache);
      resolveRunOutput(meta('\\\\hote.invalide\\p\\x.md'), '0', stub(work), fs, cache);
      assert.deepEqual(seen, []);
    });

    it('chaque position désigne son entrée', () => {
      const result = resolveRunOutput(meta(path.join(elsewhere, 'secret.md'), rapport()), '1', stub(work));
      assert.equal(result.ok, true);
      if (result.ok) assert.equal(result.file.toLowerCase(), rapport().toLowerCase());
    });
  });

  describe('scripts d’ouverture', () => {
    const scriptsDir = path.join(import.meta.dirname, '..', 'scripts');
    const read = (name: string) => readFileSync(path.join(scriptsDir, name));
    const extensionsOf = (name: string): string[] => {
      const text = read(name).toString('latin1');
      const found = /-notmatch '\(\?i\)\\\.\(([a-z0-9|]+)\)\\z'/.exec(text);
      assert.ok(found, `${name} : expression d’extensions introuvable`);
      return found[1]!.split('|').map((extension) => `.${extension}`).sort();
    };
    const expected = () => [...OPENABLE_EXTENSIONS].sort();

    it('Open-File.ps1 et Show-InExplorer.ps1 : mêmes extensions que OPENABLE_EXTENSIONS', () => {
      assert.deepEqual(extensionsOf('Open-File.ps1'), expected());
      assert.deepEqual(extensionsOf('Show-InExplorer.ps1'), expected());
    });

    it('en ASCII, sans BOM (lus en ANSI par PowerShell 5.1)', () => {
      for (const name of ['Open-File.ps1', 'Show-InExplorer.ps1']) {
        const bytes = read(name);
        assert.ok(bytes.length > 0, name);
        assert.ok(bytes.every((byte) => byte < 0x80), `${name} : octet non ASCII`);
      }
    });

    it('Show-InExplorer.ps1 : chemin par l’environnement, jamais en argument ; fins de motif en \\z', () => {
      const text = read('Show-InExplorer.ps1').toString('latin1');
      assert.match(text, /\$env:AGENTICOS_REVEAL_PATH/);
      assert.doesNotMatch(text, /\$args\b/);
      assert.match(text, /explorer\.exe/);
      assert.match(text, /\/select,/);
      assert.doesNotMatch(text, /\$'/);
    });
  });
});

describe('POST /api/runs/:id/questions/:qid/open', () => {
  const ENV_NAMES = ['AGENTICOS_RUNS_DIR', 'AGENTICOS_STATE_DIR', 'AGENTICOS_LOCK_DIR'];
  const savedEnv: Record<string, string | undefined> = {};
  let runsDir: string;
  let work: string;
  let extra: string;
  let server: ServerHandle;
  let counter = 0;
  const opened: string[] = [];

  const send = (target: string, method = 'POST', headers: Record<string, string> = { 'x-agenticos': '1' }): Promise<{ status: number; json: any }> =>
    new Promise((resolve, reject) => {
      const req = request({
        host: '127.0.0.1', port: server.port, path: target, method, headers: { host: `127.0.0.1:${server.port}`, ...headers }, setHost: false,
      }, (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => (body += chunk));
        res.on('end', () => {
          let json: unknown = null;
          try {
            json = JSON.parse(body);
          } catch {
            // Texte (garde).
          }
          resolve({ status: res.statusCode ?? 0, json });
        });
      });
      req.on('error', reject);
      req.end();
    });

  const q = (n: number, source: string | null): Question => ({
    n, id: `q${n}`, text: `Question ${n} ?`, type: 'libre', options: [], recommended: [], reason: null, missingSource: null, source,
    theme: null, ref: null, blocking: true, origin: 'block', issue: null,
  });

  const snapshot = (cwdOf: string) => ({
    id: 'agent', label: 'Agent de test', provider: 'Fixture', runner: 'claude', cwd: cwdOf, params: [], timeoutMs: 60_000,
    allowedTools: ['Read'], outputs: [], source: { file: 'test', line: 1 }, prompt: 'Analyse.',
  });

  async function writeRun(questions: Question[], cwdOf = work, patch: Record<string, unknown> = {}): Promise<string> {
    const id = `20261123-3${String(++counter).padStart(5, '0')}-agent-${String(counter).padStart(4, '0')}`;
    mkdirSync(path.join(runsDir, id));
    const stamp = new Date(Date.UTC(2026, 10, 23, 11, 0, counter)).toISOString();
    writeFileSync(path.join(runsDir, id, 'meta.json'), JSON.stringify(runMeta(id, {
      runner: 'claude', status: 'A_REPONDRE', cause: 'questions', createdAt: stamp, startedAt: stamp, endedAt: stamp, durationMs: 1_000,
      pid: null, sessionId: '0f8e2c1a-3333-4222-8333-44445555cccc', action: snapshot(cwdOf), questions, questionsError: null, ...patch,
    })));
    await waitUntil(async () => (await send(`/api/runs/${id}`, 'GET', {})).status === 200, { what: `run ${id} indexé` });
    return id;
  }

  before(async () => {
    for (const name of ENV_NAMES) savedEnv[name] = process.env[name];
    root = mkdtempSync(path.join(tmpdir(), 'agenticos-open-srv-'));
    runsDir = path.join(root, 'runs');
    work = path.join(root, 'work');
    extra = path.join(root, 'extra');
    const site = path.join(root, 'site');
    for (const dir of [runsDir, path.join(root, 'state'), work, extra, site]) mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(site, 'index.html'), '<!doctype html><title>test</title>');
    touch(path.join(work, 'doc.md'));
    touch(path.join(work, 'script.ps1'));
    touch(path.join(extra, 'annexe.md'));
    touch(path.join(root, 'secret.md'));
    const registryFile = path.join(root, 'actions.yaml');
    writeFileSync(registryFile, [
      'actions:', '  - id: agent', '    label: Agent de test', '    runner: claude', `    cwd: ${JSON.stringify(work)}`,
      '    prompt: "Analyse."', '    allowedTools: [Read]', `    add_dirs: [${JSON.stringify(extra)}, "{{dossier}}"]`, "    params: [{ name: dossier, type: path }]", '',
    ].join('\n'));
    Object.assign(process.env, {
      AGENTICOS_RUNS_DIR: runsDir, AGENTICOS_STATE_DIR: path.join(root, 'state'), AGENTICOS_LOCK_DIR: path.join(root, 'verrou'),
    });
    server = await startServer({
      port: 0, distDir: site, webDir: path.join(root, 'pas-de-web'), registryFile,
      openFile: (file) => {
        opened.push(file);
      },
    });
  });

  after(async () => {
    await server?.close();
    for (const name of ENV_NAMES) {
      if (savedEnv[name] === undefined) delete process.env[name];
      else process.env[name] = savedEnv[name];
    }
    try {
      rmSync(root, { recursive: true, force: true });
    } catch {
      // Windows peut tenir un fichier un instant.
    }
  });

  it('source sous le cwd : 202, l’ouvreur reçoit le chemin résolu', async () => {
    const id = await writeRun([q(1, 'doc.md#intro')]);
    const before = opened.length;
    const reply = await send(`/api/runs/${id}/questions/q1/open`);
    assert.equal(reply.status, 202, JSON.stringify(reply.json));
    assert.equal(opened.length, before + 1);
    assert.equal(opened.at(-1)?.toLowerCase(), path.join(work, 'doc.md').toLowerCase());
  });

  it('source sous un addDirs littéral du registre : 202', async () => {
    const id = await writeRun([q(1, path.join(extra, 'annexe.md'))]);
    assert.equal((await send(`/api/runs/${id}/questions/q1/open`)).status, 202);
  });

  it('refus : 403 outside / extension, 404 missing ; l’ouvreur n’est jamais appelé', async () => {
    const id = await writeRun([
      q(1, path.join('..', 'secret.md')), q(2, 'script.ps1'), q(3, 'absent.md'), q(4, null),
    ]);
    const before = opened.length;
    const outsideReply = await send(`/api/runs/${id}/questions/q1/open`);
    assert.equal(outsideReply.status, 403);
    assert.equal(outsideReply.json.reason, 'outside');
    const extensionReply = await send(`/api/runs/${id}/questions/q2/open`);
    assert.equal(extensionReply.status, 403);
    assert.equal(extensionReply.json.reason, 'extension');
    assert.equal((await send(`/api/runs/${id}/questions/q3/open`)).status, 404);
    assert.equal((await send(`/api/runs/${id}/questions/q4/open`)).status, 404);
    assert.equal((await send(`/api/runs/${id}/questions/q9/open`)).status, 404);
    assert.equal(opened.length, before);
  });

  it('run inconnu, id mal formé, action retirée du registre : 404', async () => {
    assert.equal((await send('/api/runs/20261123-999999-agent-0000/questions/q1/open')).status, 404);
    assert.equal((await send('/api/runs/legacy:x/questions/q1/open')).status, 404);
    const id = await writeRun([q(1, 'doc.md')], work, { actionId: 'retiree' });
    assert.equal((await send(`/api/runs/${id}/questions/q1/open`)).status, 404);
  });

  it('meta.json au cwd modifié : le dossier du registre fait foi', async () => {
    const id = await writeRun([q(1, 'secret.md')], root);
    const before = opened.length;
    assert.equal((await send(`/api/runs/${id}/questions/q1/open`)).status, 404);
    assert.equal(opened.length, before);
  });

  it('garde : sans X-AgenticOS ou avec un Origin étranger, 403 et rien d’ouvert', async () => {
    const id = await writeRun([q(1, 'doc.md')]);
    const before = opened.length;
    assert.equal((await send(`/api/runs/${id}/questions/q1/open`, 'POST', {})).status, 403);
    assert.equal((await send(`/api/runs/${id}/questions/q1/open`, 'POST', { 'x-agenticos': '1', origin: 'http://evil.example' })).status, 403);
    assert.equal(opened.length, before);
  });
});

describe('liens symboliques vers un partage réseau (#98)', () => {
  const R = 'C:\\racine';
  const enoent = () => Object.assign(new Error('absent'), { code: 'ENOENT' });
  /** Faux fs : `links` associe un chemin à la cible lue par readlink ; tout autre chemin n'est pas un lien. Note realpath. */
  const fsWithLinks = (links: Record<string, string>) => {
    const realpaths: string[] = [];
    const fs: OpenFs = {
      realpath: (file) => (realpaths.push(file), file),
      isFile: () => true,
      lstat: (file) => {
        if (file === R || file in links || file.startsWith(`${R}\\`)) return { isSymbolicLink: () => file in links };
        throw enoent();
      },
      readlink: (file) => {
        const target = links[file];
        if (target === undefined) throw enoent();
        return target;
      },
    };
    return { fs, realpaths };
  };

  for (const target of ['\\\\srv\\partage\\d', '//srv/partage/d', '\\\\?\\UNC\\srv\\partage\\d', '\\\\.\\pipe\\x', '\\\\?\\C:\\Windows', '\\??\\UNC\\srv\\p']) {
    it(`lien vers ${target} : outside, sans suivre le lien`, () => {
      const { fs, realpaths } = fsWithLinks({ [`${R}\\lien`]: target });
      assert.deepEqual(resolveUnderRoots(`${R}\\lien\\a.md`, [R], fs), { ok: false, reason: 'outside' });
      assert.deepEqual(realpaths.filter((p) => p.startsWith(`${R}\\lien`)), [], 'aucun realpath sur le chemin du lien');
    });
  }

  it('lien en milieu de chemin et lien final vers un partage : outside', () => {
    const a = fsWithLinks({ [`${R}\\d\\lien`]: '\\\\srv\\p' });
    assert.deepEqual(resolveUnderRoots(`${R}\\d\\lien\\sous\\a.md`, [R], a.fs), { ok: false, reason: 'outside' });
    const b = fsWithLinks({ [`${R}\\a.md`]: '\\\\srv\\p\\a.md' });
    assert.deepEqual(resolveUnderRoots(`${R}\\a.md`, [R], b.fs), { ok: false, reason: 'outside' });
  });

  it('chaîne : un lien local qui mène à un lien vers un partage est refusé aussi', () => {
    const { fs, realpaths } = fsWithLinks({ [`${R}\\l1`]: `${R}\\l2`, [`${R}\\l2`]: '\\\\srv\\p' });
    assert.deepEqual(resolveUnderRoots(`${R}\\l1\\a.md`, [R], fs), { ok: false, reason: 'outside' });
    assert.deepEqual(realpaths.filter((p) => p.includes('l1') || p.includes('l2')), []);
  });

  it('lien vers un dossier local : le parcours le laisse passer (realpath tranche ensuite)', () => {
    const { fs } = fsWithLinks({ [`${R}\\lien`]: `${R}\\vrai` });
    assert.deepEqual(resolveUnderRoots(`${R}\\lien\\a.md`, [R], fs), { ok: true, file: `${R}\\lien\\a.md` });
  });

  it('boucle de liens : refusée, pas de blocage', () => {
    const { fs } = fsWithLinks({ [`${R}\\a`]: `${R}\\b`, [`${R}\\b`]: `${R}\\a` });
    assert.deepEqual(resolveUnderRoots(`${R}\\a\\x.md`, [R], fs), { ok: false, reason: 'outside' });
  });

  it('le refus vaut aussi pour le source d’une question (#29)', () => {
    const { fs } = fsWithLinks({ [`${R}\\lien`]: '\\\\srv\\p' });
    assert.deepEqual(resolveOpenable(`${R}\\lien\\a.md#L3`, [R], fs), { ok: false, reason: 'outside' });
  });

  it('avec le vrai système de fichiers : un fichier ordinaire passe, un composant absent laisse missing', () => {
    const base = mkdtempSync(path.join(tmpdir(), 'agenticos-liens-'));
    try {
      const present = touch(path.join(base, 'reel', 'ok.md'));
      assert.equal(resolveUnderRoots(present, [base]).ok, true);
      assert.deepEqual(resolveUnderRoots(path.join(base, 'nulle', 'part.md'), [base]), { ok: false, reason: 'missing' });
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });
});
