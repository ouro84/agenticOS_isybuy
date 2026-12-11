// Route GET /api/runs/:id/outputs/:n (#98) : le fichier produit est revalidé contre le registre comme les routes preview,
// open et reveal, servi avec un type sûr et des en-têtes durcis. Application Hono sans réseau, dossiers temporaires.

import assert from 'node:assert/strict';
import { closeSync, mkdirSync, mkdtempSync, openSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { after, before, describe, it } from 'node:test';
import { Hono } from 'hono';
import type { ScriptAction } from '../src/registry/schema.ts';
import { createApp, streamFile } from '../src/server/app.ts';
import type { IndexReader, PreviewIo } from '../src/server/app.ts';
import { MarksStore } from '../src/server/marks.ts';
import type { FileOpener, OpenFs } from '../src/server/open.ts';
import { safeDisplayName, servedHeaders } from '../src/server/open.ts';
import { SearchIndex } from '../src/server/search.ts';

const HOST = { host: '127.0.0.1:1' };

let root: string;
let work: string;
let outside: string;
let runs: ReturnType<typeof fakeRun>[] = [];

const action = (cwd: string): ScriptAction => ({
  id: 'spec', label: 'Spec', runner: 'script', provider: 'P', cwd, params: [], timeoutMs: 1, allowedTools: [], outputs: ['*.md'], outputRoots: [],
  command: 'x.ps1', args: [], source: { file: 'f', line: 1 },
});

function fakeRun(id: string, outputs: unknown, metaCwd: string = work) {
  return {
    folder: id, hasTranscript: false, transcriptSize: null, metaStat: { mtimeMs: 1, size: 1 }, marksStat: null, reportCache: null,
    marks: { readAt: null },
    meta: {
      schemaVersion: 1, id, actionId: 'spec', provider: 'Test', runner: 'script', status: 'OK', cause: null, params: {},
      createdAt: '2026-11-24T10:00:00.000Z', startedAt: null, endedAt: null, durationMs: null, costUsd: null,
      sessionId: null, parentRunId: null, action: { label: 'Spec', cwd: metaCwd }, outputs,
    },
  };
}

function makeApp(options: { registryCwd?: string | null; documentsFs?: OpenFs; openFile?: FileOpener; revealFile?: FileOpener; previewIo?: PreviewIo } = {}) {
  const index = {
    list: () => runs, get: (id: string) => runs.find((run) => run.folder === id), report: () => null, errors: () => [], epoch: 1, startedAt: 0,
  } as unknown as IndexReader;
  const marks = new MarksStore({ index: { ...index, setMarks: () => {} } as never });
  const actions = options.registryCwd === null ? [] : [action(options.registryCwd ?? work)];
  return createApp({
    index, marks, search: new SearchIndex(), distDir: root, getPort: () => 1, registry: { actions, journeys: [] },
    ...(options.documentsFs && { documentsFs: options.documentsFs }),
    ...(options.openFile && { openFile: options.openFile }),
    ...(options.revealFile && { revealFile: options.revealFile }),
    ...(options.previewIo && { previewIo: options.previewIo }),
  });
}

const file = (name: string, content: string | Buffer = 'x', dir = work): string => {
  const target = path.join(dir, name);
  writeFileSync(target, content);
  return target;
};
const get = async (app: ReturnType<typeof makeApp>, target: string) => {
  const res = await app.request(target, { headers: HOST });
  const body = await res.text();
  let json: any = null;
  try { json = JSON.parse(body); } catch { /* texte */ }
  return { status: res.status, json, body, headers: res.headers };
};
const countingFs = (): { fs: OpenFs; seen: string[] } => {
  const seen: string[] = [];
  return { seen, fs: { realpath: (f) => { seen.push(f); return realpathSync(f); }, isFile: (f) => statSync(f).isFile() } };
};

before(() => {
  root = mkdtempSync(path.join(tmpdir(), 'izy-os-outputs-route-'));
  work = path.join(root, 'work');
  outside = path.join(root, 'dehors');
  mkdirSync(work);
  mkdirSync(outside);
});
after(() => rmSync(root, { recursive: true, force: true }));

describe('servedHeaders', () => {
  it('texte inline en text/plain, nom encodé', () => {
    const h = servedHeaders('C:\\x\\sortie.md', 'sortie.md');
    assert.equal(h['Content-Type'], 'text/plain; charset=utf-8');
    assert.equal(h['Content-Disposition'], "inline; filename*=UTF-8''sortie.md");
    assert.equal(h['X-Content-Type-Options'], 'nosniff');
    assert.equal(h['Cache-Control'], 'no-store');
  });
  it('nom nettoyé : contrôles remplacés, 200 caractères, jamais de chemin', () => {
    const h = servedHeaders('C:\\x\\a.md', 'C:\\dossier\\a"\n b.md');
    assert.ok(!/[\r\n]/.test(h['Content-Disposition']));
    assert.ok(!h['Content-Disposition'].includes('dossier'));
    assert.ok(servedHeaders('C:\\x\\a.md', `${'a'.repeat(300)}.md`)['Content-Disposition'].length < 400);
  });
});

describe('GET /api/runs/:id/outputs/:n', () => {
  it('200 : .md en text/plain inline avec nosniff et no-store', async () => {
    runs = [fakeRun('run-1', [file('sortie.md', '# Sortie')])];
    const r = await get(makeApp(), '/api/runs/run-1/outputs/0');
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('content-type'), 'text/plain; charset=utf-8');
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(r.headers.get('cache-control'), 'no-store');
    assert.equal(r.headers.get('content-disposition'), "inline; filename*=UTF-8''sortie.md");
    assert.match(r.body, /^# Sortie/);
  });

  it('types inline : pdf, png, jpg, csv, yaml', async () => {
    const names = ['a.pdf', 'a.png', 'a.jpg', 'a.csv', 'a.yaml'];
    runs = [fakeRun('run-1', names.map((n) => file(n)))];
    const app = makeApp();
    const expected = ['application/pdf', 'image/png', 'image/jpeg', 'text/plain; charset=utf-8', 'text/plain; charset=utf-8'];
    for (const [i, type] of expected.entries()) {
      const r = await get(app, `/api/runs/run-1/outputs/${i}`);
      assert.equal(r.status, 200, names[i]);
      assert.equal(r.headers.get('content-type'), type, names[i]);
      assert.match(String(r.headers.get('content-disposition')), /^inline/, names[i]);
    }
  });

  it('.html, .docx, .xlsx, .pptx : octet-stream en attachment', async () => {
    const names = ['a.html', 'a.docx', 'a.xlsx', 'a.pptx'];
    runs = [fakeRun('run-1', names.map((n) => file(n)))];
    const app = makeApp();
    for (const [i, name] of names.entries()) {
      const r = await get(app, `/api/runs/run-1/outputs/${i}`);
      assert.equal(r.status, 200, name);
      assert.equal(r.headers.get('content-type'), 'application/octet-stream', name);
      assert.match(String(r.headers.get('content-disposition')), /^attachment/, name);
      assert.equal(r.headers.get('x-content-type-options'), 'nosniff', name);
    }
  });

  it('meta.json forgé : action.cwd étranger, le cwd du registre seul compte (403 outside)', async () => {
    const foreign = file('a.md', 'x', outside);
    runs = [fakeRun('run-1', [foreign], outside)];
    const r = await get(makeApp(), '/api/runs/run-1/outputs/0');
    assert.equal(r.status, 403);
    assert.equal(r.json.reason, 'outside');
    assert.ok(!r.body.includes(root));
  });

  it('action retirée du registre ou cwd vide : 404 action-absente', async () => {
    runs = [fakeRun('run-1', [file('a.md')])];
    const none = await get(makeApp({ registryCwd: null }), '/api/runs/run-1/outputs/0');
    assert.equal(none.status, 404);
    assert.equal(none.json.code, 'action-absente');
    const empty = await get(makeApp({ registryCwd: '' }), '/api/runs/run-1/outputs/0');
    assert.equal(empty.status, 404);
    assert.equal(empty.json.code, 'action-absente');
  });

  it('UNC, appareil, relatif : refusés sans appel au système de fichiers', async () => {
    const { fs, seen } = countingFs();
    runs = [fakeRun('run-1', ['\\\\hote\\partage\\a.md', '//hote/a.md', '\\\\?\\C:\\a.md', '..\\autre\\a.md'])];
    const app = makeApp({ documentsFs: fs });
    for (let n = 0; n < 4; n++) {
      const r = await get(app, `/api/runs/run-1/outputs/${n}`);
      assert.equal(r.status, 404, String(n));
      assert.equal(r.json.code, 'unknown', String(n));
    }
    assert.deepEqual(seen, []);
  });

  it('chemin absolu hors du cwd : 403 outside ; flux alterné : 403 extension', async () => {
    const out = file('a.md', 'x', outside);
    runs = [fakeRun('run-1', [out, `${path.join(work, 'a.md')}:flux`])];
    const app = makeApp();
    const a = await get(app, '/api/runs/run-1/outputs/0');
    assert.equal(a.status, 403);
    assert.equal(a.json.reason, 'outside');
    const b = await get(app, '/api/runs/run-1/outputs/1');
    assert.equal(b.status, 403);
    assert.equal(b.json.reason, 'extension');
  });

  it('lien ou jonction sortant du cwd : 403 outside', async () => {
    const target = file('secret.md', 'x', outside);
    const link = path.join(work, 'lien.md');
    let linked = true;
    try { symlinkSync(target, link, 'file'); } catch { linked = false; }
    const fake: OpenFs = { realpath: (f) => (f === link ? target : realpathSync(f)), isFile: () => true };
    runs = [fakeRun('run-1', [link])];
    const r = await get(makeApp({ documentsFs: fake }), '/api/runs/run-1/outputs/0');
    assert.equal(r.status, 403, `lien réel : ${linked}`);
    assert.equal(r.json.reason, 'outside');
  });

  it('.log et .svg : 403 extension', async () => {
    runs = [fakeRun('run-1', [file('a.log'), file('a.svg')])];
    const app = makeApp();
    for (const n of [0, 1]) {
      const r = await get(app, `/api/runs/run-1/outputs/${n}`);
      assert.equal(r.status, 403);
      assert.equal(r.json.reason, 'extension');
    }
  });

  it('n invalide, hors liste, id inconnu ou legacy : 404 unknown', async () => {
    runs = [fakeRun('run-1', [file('a.md')])];
    const app = makeApp();
    for (const target of ['/api/runs/run-1/outputs/01a', '/api/runs/run-1/outputs/1000', '/api/runs/run-1/outputs/-1', '/api/runs/run-1/outputs/5',
      '/api/runs/inconnu/outputs/0', '/api/runs/legacy:x/outputs/0']) {
      const r = await get(app, target);
      assert.equal(r.status, 404, target);
      assert.equal(r.json?.code, 'unknown', target);
    }
  });

  it('fichier absent ou répertoire : 404 absent', async () => {
    mkdirSync(path.join(work, 'dossier.md'), { recursive: true });
    runs = [fakeRun('run-1', [path.join(work, 'nul.md'), path.join(work, 'dossier.md')])];
    const app = makeApp();
    for (const n of [0, 1]) {
      const r = await get(app, `/api/runs/run-1/outputs/${n}`);
      assert.equal(r.status, 404);
      assert.equal(r.json.code, 'absent');
    }
  });

  it('nom avec .. ou apostrophe : entête propre, aucun chemin', async () => {
    const odd = file("a..b'c(1).md");
    runs = [fakeRun('run-1', [odd])];
    const r = await get(makeApp(), '/api/runs/run-1/outputs/0');
    assert.equal(r.status, 200);
    const disposition = String(r.headers.get('content-disposition'));
    assert.ok(!/[\r\n]/.test(disposition));
    assert.ok(!disposition.includes(work) && !disposition.includes('\\'));
  });

  it('aucune réponse d’erreur ne contient le chemin absolu', async () => {
    runs = [fakeRun('run-1', [path.join(work, 'nul.md'), file('a.log'), file('a.md', 'x', outside)])];
    const app = makeApp();
    for (const n of [0, 1, 2]) {
      const r = await get(app, `/api/runs/run-1/outputs/${n}`);
      assert.ok(!r.body.includes(root), String(n));
    }
  });
});

describe('plafond de 50 entrées (#98)', () => {
  it('n >= 50 : 404 unknown sur GET, preview, open et reveal, comme la liste ; 49 reste servi', async () => {
    const entries = Array.from({ length: 51 }, (_, i) => file(`p${i}.md`));
    runs = [fakeRun('run-1', entries)];
    const opened: string[] = [];
    const app = makeApp({ openFile: (f) => opened.push(f), revealFile: (f) => opened.push(f) });
    assert.equal((await get(app, '/api/runs/run-1/outputs/49')).status, 200);
    for (const suffix of ['', '/preview']) {
      const r = await get(app, `/api/runs/run-1/outputs/50${suffix}`);
      assert.equal(r.status, 404, suffix);
      assert.equal(r.json.code, 'unknown', suffix);
    }
    for (const action of ['open', 'reveal']) {
      const res = await app.request(`/api/runs/run-1/outputs/50/${action}`, { method: 'POST', headers: { ...HOST, 'x-izy-os': '1' } });
      assert.equal(res.status, 404, action);
      assert.equal((await res.json()).code, 'unknown', action);
    }
    assert.deepEqual(opened, []);
  });
});

describe('HEAD : aucun descripteur ouvert (#98)', () => {
  it('la route outputs ne rouvre rien pour un HEAD, un seul descripteur pour un GET', async () => {
    runs = [fakeRun('run-1', [file('h.md', 'contenu')])];
    let opens = 0;
    const fs: OpenFs = { realpath: (f) => realpathSync(f), isFile: (f) => statSync(f).isFile(), openRead: (f) => { opens++; return openSync(f, 'r'); } };
    const app = makeApp({ documentsFs: fs });
    const head = await app.request('/api/runs/run-1/outputs/0', { method: 'HEAD', headers: HOST });
    assert.equal(head.status, 200);
    assert.equal(opens, 0, 'HEAD sans descripteur');
    const res = await get(app, '/api/runs/run-1/outputs/0');
    assert.equal(res.body, 'contenu');
    assert.equal(opens, 1);
  });

  it('streamFile : le flux est détruit quand la requête est annulée', async () => {
    const stream = new Readable({ read() {} });
    const app = new Hono();
    app.get('/x', (c) => streamFile(c, 'f', { 'Content-Type': 'text/plain' }, () => stream));
    const controller = new AbortController();
    await app.request('/x', { signal: controller.signal });
    assert.equal(stream.destroyed, false);
    controller.abort();
    assert.equal(stream.destroyed, true);
  });

  it('streamFile (aussi utilisé par la route transcript) : HEAD n’ouvre aucun flux, GET en ouvre un', async () => {
    let opened = 0;
    const open = () => { opened++; return Readable.from([Buffer.from('abc')]); };
    const app = new Hono();
    app.get('/x', (c) => streamFile(c, 'f', { 'Content-Type': 'text/plain' }, open));
    assert.equal((await app.request('/x', { method: 'HEAD' })).status, 200);
    assert.equal(opened, 0);
    assert.equal(await (await app.request('/x')).text(), 'abc');
    assert.equal(opened, 1);
  });
});

describe('nom servi et en-têtes en profondeur (#98)', () => {
  it('filename* vient du fichier réel validé, pas du nom listé (.exe listé, .docx réel)', async () => {
    const real = file('vrai.docx');
    const listed = path.join(work, 'faux.exe');
    const fs: OpenFs = { realpath: (f) => (f === listed ? real : realpathSync(f)), isFile: (f) => statSync(f).isFile() };
    runs = [fakeRun('run-1', [listed])];
    const res = await makeApp({ documentsFs: fs }).request('/api/runs/run-1/outputs/0', { headers: HOST });
    assert.equal(res.status, 200);
    const disposition = String(res.headers.get('content-disposition'));
    assert.match(disposition, /vrai\.docx$/);
    assert.ok(!disposition.includes('exe'));
  });

  it('substitut isolé : jamais de 500, remplacé par ?', () => {
    const name = 'a\ud800b.md';
    assert.equal(safeDisplayName(name), 'a?b.md');
    assert.doesNotThrow(() => servedHeaders('C:\\x\\a.md', name));
    assert.equal(servedHeaders('C:\\x\\a.md', name)['Content-Disposition'], "inline; filename*=UTF-8''a%3Fb.md");
    assert.equal(safeDisplayName('e\u0301 😀.md'), 'e\u0301 😀.md', 'une paire valide est gardée');
  });

  it('CORP same-origin, X-Frame-Options DENY ; CSP sandbox pour texte et image, pas pour le PDF', () => {
    for (const name of ['a.md', 'a.txt', 'a.csv', 'a.png', 'a.jpg', 'a.jpeg']) {
      const h = servedHeaders(`C:\\x\\${name}`, name);
      assert.equal(h['Cross-Origin-Resource-Policy'], 'same-origin', name);
      assert.equal(h['X-Frame-Options'], 'DENY', name);
      assert.equal(h['Content-Security-Policy'], "default-src 'none'; sandbox", name);
    }
    const pdf = servedHeaders('C:\\x\\a.pdf', 'a.pdf');
    assert.equal(pdf['Cross-Origin-Resource-Policy'], 'same-origin');
    assert.equal(pdf['X-Frame-Options'], 'DENY');
    assert.equal(pdf['Content-Security-Policy'], undefined);
  });

  it('la route porte ces en-têtes', async () => {
    runs = [fakeRun('run-1', [file('e.md')])];
    const res = await makeApp().request('/api/runs/run-1/outputs/0', { headers: HOST });
    assert.equal(res.headers.get('cross-origin-resource-policy'), 'same-origin');
    assert.equal(res.headers.get('x-frame-options'), 'DENY');
    assert.equal(res.headers.get('content-security-policy'), "default-src 'none'; sandbox");
  });
});

describe('course entre vérification et lecture (#98)', () => {
  /** Faux système de fichiers : le premier realpath du fichier est vrai, les suivants passent par `later`. */
  const racing = (target: string, later: () => string) => {
    let calls = 0;
    const closed: number[] = [];
    const fs: OpenFs = {
      realpath: (f) => (f === target && ++calls > 1 ? later() : realpathSync(f)),
      isFile: (f) => statSync(f).isFile(),
      close: (fd) => { closed.push(fd); closeSync(fd); },
    };
    return { fs, closed };
  };
  const plain: OpenFs = { realpath: (f) => realpathSync(f), isFile: (f) => statSync(f).isFile() };

  it('chemin qui change de fichier après l’ouverture : 404 absent, descripteur fermé', async () => {
    const target = realpathSync(file('r1.md', 'un'));
    const other = realpathSync(file('r2.md', 'deux'));
    runs = [fakeRun('run-1', [target])];
    const { fs, closed } = racing(target, () => other);
    const r = await get(makeApp({ documentsFs: fs }), '/api/runs/run-1/outputs/0');
    assert.equal(r.status, 404);
    assert.equal(r.json.code, 'absent');
    assert.equal(closed.length, 1);
  });

  it('chemin qui sort de la racine après l’ouverture : 404 absent', async () => {
    const target = realpathSync(file('r3.md', 'un'));
    const out = realpathSync(file('r4.md', 'dehors', outside));
    runs = [fakeRun('run-1', [target])];
    const r = await get(makeApp({ documentsFs: racing(target, () => out).fs }), '/api/runs/run-1/outputs/0');
    assert.equal(r.status, 404);
    assert.equal(r.json.code, 'absent');
  });

  it('descripteur ouvert sur un autre fichier que le chemin (échange avant l’ouverture) : 404 absent', async () => {
    const target = realpathSync(file('r5.md', 'un'));
    const other = realpathSync(file('r6.md', 'deux'));
    runs = [fakeRun('run-1', [target])];
    const fs: OpenFs = { ...plain, openRead: () => openSync(other, 'r') };
    const r = await get(makeApp({ documentsFs: fs }), '/api/runs/run-1/outputs/0');
    assert.equal(r.status, 404);
    assert.equal(r.json.code, 'absent');
  });

  it('sans course : 200 et contenu servi depuis le descripteur vérifié', async () => {
    const target = file('r7.md', 'stable');
    runs = [fakeRun('run-1', [target])];
    const r = await get(makeApp({ documentsFs: plain }), '/api/runs/run-1/outputs/0');
    assert.equal(r.status, 200);
    assert.equal(r.body, 'stable');
  });

  it('dernier composant devenu lien vers un autre fichier sous la racine : 404 absent (descripteur = chemin revalidé)', async () => {
    const target = realpathSync(file('r10.md', 'un'));
    const other = realpathSync(file('r11.md', 'deux'));
    runs = [fakeRun('run-1', [target])];
    let calls = 0;
    const fs: OpenFs = {
      realpath: (f) => (f === target && ++calls > 1 ? other : realpathSync(f)),
      isFile: (f) => statSync(f).isFile(),
      openRead: () => openSync(other, 'r'),
    };
    const r = await get(makeApp({ documentsFs: fs }), '/api/runs/run-1/outputs/0');
    assert.equal(r.status, 404);
    assert.equal(r.json.code, 'absent');
  });

  it('preview : lit dans le descripteur vérifié (taille par fstat, lecture par fd), puis le ferme', async () => {
    const target = realpathSync(file('r12.md', 'contenu'));
    runs = [fakeRun('run-1', [target])];
    const seen: unknown[] = [];
    const closed: number[] = [];
    const fs: OpenFs = { ...plain, close: (fd) => { closed.push(fd); closeSync(fd); } };
    const previewIo: PreviewIo = {
      size: (fd) => { seen.push(typeof fd); return 7; },
      read: (fd, max) => { seen.push(typeof fd); return Buffer.from('contenu'.slice(0, max)); },
    };
    const r = await get(makeApp({ documentsFs: fs, previewIo }), '/api/runs/run-1/outputs/0/preview');
    assert.equal(r.status, 200);
    assert.equal(r.json.content, 'contenu');
    assert.deepEqual(seen, ['number', 'number']);
    assert.equal(closed.length, 1);
  });

  it('preview : même garde', async () => {
    const target = realpathSync(file('r8.md', 'un'));
    const other = realpathSync(file('r9.md', 'deux'));
    runs = [fakeRun('run-1', [target])];
    const r = await get(makeApp({ documentsFs: racing(target, () => other).fs }), '/api/runs/run-1/outputs/0/preview');
    assert.equal(r.status, 404);
    assert.equal(r.json.code, 'absent');
    const ok = await get(makeApp({ documentsFs: plain }), '/api/runs/run-1/outputs/0/preview');
    assert.equal(ok.status, 200);
    assert.equal(ok.json.content, 'un');
  });
});
