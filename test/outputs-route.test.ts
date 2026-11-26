// Route GET /api/runs/:id/outputs/:n (#98) : le fichier produit est revalidé contre le registre comme les routes preview,
// open et reveal, servi avec un type sûr et des en-têtes durcis. Application Hono sans réseau, dossiers temporaires.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import type { ScriptAction } from '../src/registry/schema.ts';
import { createApp } from '../src/server/app.ts';
import type { IndexReader } from '../src/server/app.ts';
import { MarksStore } from '../src/server/marks.ts';
import type { OpenFs } from '../src/server/open.ts';
import { servedHeaders } from '../src/server/open.ts';
import { SearchIndex } from '../src/server/search.ts';

const HOST = { host: '127.0.0.1:1' };

let root: string;
let work: string;
let outside: string;
let runs: ReturnType<typeof fakeRun>[] = [];

const action = (cwd: string): ScriptAction => ({
  id: 'spec', label: 'Spec', runner: 'script', provider: 'P', cwd, params: [], timeoutMs: 1, allowedTools: [], outputs: ['*.md'],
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

function makeApp(options: { registryCwd?: string | null; documentsFs?: OpenFs } = {}) {
  const index = {
    list: () => runs, get: (id: string) => runs.find((run) => run.folder === id), report: () => null, errors: () => [], epoch: 1, startedAt: 0,
  } as unknown as IndexReader;
  const marks = new MarksStore({ index: { ...index, setMarks: () => {} } as never });
  const actions = options.registryCwd === null ? [] : [action(options.registryCwd ?? work)];
  return createApp({
    index, marks, search: new SearchIndex(), distDir: root, getPort: () => 1, registry: { actions, journeys: [] },
    ...(options.documentsFs && { documentsFs: options.documentsFs }),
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
  root = mkdtempSync(path.join(tmpdir(), 'agenticos-outputs-route-'));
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
      assert.ok([403, 404].includes(r.status), String(n));
      assert.notEqual(r.status, 200);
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
