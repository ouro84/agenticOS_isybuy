// Routes des fichiers produits (#40, ADR-0033) : aperçu, ouverture, sélection dans l'explorateur. Application Hono sans
// réseau ; index simulé, dossiers temporaires, fausses fonctions d'ouverture. Les chemins ne viennent jamais du client :
// un run et une position `n` de `meta.outputs`, revalidés contre le `cwd` de l'action du REGISTRE.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import type { ScriptAction } from '../src/registry/schema.ts';
import { createApp } from '../src/server/app.ts';
import type { IndexReader } from '../src/server/app.ts';
import { MarksStore } from '../src/server/marks.ts';
import { SearchIndex } from '../src/server/search.ts';

const MAX = 1_048_576;
const HOST = { host: '127.0.0.1:1' };
const WRITE = { ...HOST, 'x-izy-os': '1' };

let root: string;
let work: string;
let outside: string;
let runs: ReturnType<typeof fakeRun>[] = [];

const action = (cwd: string): ScriptAction => ({
  id: 'spec', label: 'Spec', runner: 'script', provider: 'P', cwd, params: [], timeoutMs: 1, allowedTools: [], outputs: ['*.md'], outputRoots: [],
  command: 'x.ps1', args: [], source: { file: 'f', line: 1 },
});

function fakeRun(id: string, outputs: unknown, extra: Record<string, unknown> = {}) {
  return {
    folder: id, hasTranscript: false, transcriptSize: null, metaStat: { mtimeMs: 1, size: 1 }, marksStat: null, reportCache: null,
    marks: { readAt: null },
    meta: {
      schemaVersion: 1, id, actionId: 'spec', provider: 'Test', runner: 'script', status: 'OK', cause: null, params: {},
      createdAt: '2026-11-24T10:00:00.000Z', startedAt: null, endedAt: null, durationMs: null, costUsd: null,
      sessionId: null, parentRunId: null, action: { label: 'Spec', cwd: work }, outputs, ...extra,
    },
  };
}

interface Calls { opened: string[]; revealed: string[] }
function makeApp(options: {
  openFile?: ((file: string) => void) | null; revealFile?: ((file: string) => void) | null;
  previewIo?: { size: (fd: number) => number; read: (fd: number, max: number) => Buffer };
  registryCwd?: string | null;
} = {}) {
  const index = {
    list: () => runs, get: (id: string) => runs.find((run) => run.folder === id), report: () => null, errors: () => [], epoch: 1, startedAt: 0,
  } as unknown as IndexReader;
  const marks = new MarksStore({ index: { ...index, setMarks: () => {} } as never });
  const actions = options.registryCwd === null ? [] : [action(options.registryCwd ?? work)];
  return createApp({
    index, marks, search: new SearchIndex(), distDir: root, getPort: () => 1, registry: { actions, journeys: [] },
    ...(options.openFile && { openFile: options.openFile }),
    ...(options.revealFile && { revealFile: options.revealFile }),
    ...(options.previewIo && { previewIo: options.previewIo }),
  });
}

const file = (name: string, content: string | Buffer, dir = work): string => {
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
const post = async (app: ReturnType<typeof makeApp>, target: string, headers: Record<string, string> = WRITE) => {
  const res = await app.request(target, { method: 'POST', headers });
  const body = await res.text();
  let json: any = null;
  try { json = JSON.parse(body); } catch { /* texte */ }
  return { status: res.status, json, body };
};

before(() => {
  root = mkdtempSync(path.join(tmpdir(), 'izy-os-doc-route-'));
  work = path.join(root, 'work');
  outside = path.join(root, 'dehors');
  mkdirSync(work);
  mkdirSync(outside);
});
after(() => rmSync(root, { recursive: true, force: true }));

describe('GET /api/runs/:id/outputs/:n/preview', () => {
  it('200 : .md avec BOM (BOM retiré), en-têtes no-store et nosniff, corps sans chemin', async () => {
    const md = file('note.md', Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('# Titre\n\nCorps é\n', 'utf8')]));
    runs = [fakeRun('run-1', [md])];
    const { status, json, headers, body } = await get(makeApp(), '/api/runs/run-1/outputs/0/preview');
    assert.equal(status, 200, body);
    assert.deepEqual(json, { runId: 'run-1', n: 0, name: 'note.md', kind: 'markdown', size: Buffer.byteLength('# Titre\n\nCorps é\n') + 3, content: '# Titre\n\nCorps é\n' });
    assert.equal(headers.get('cache-control'), 'no-store');
    assert.equal(headers.get('x-content-type-options'), 'nosniff');
    assert.ok(!body.includes(root), 'aucun chemin absolu');
  });

  it('200 : .json et .txt, kind selon l’extension, JSON non réindenté', async () => {
    const json = file('donnees.json', '{"a":1,"b":[2]}');
    const txt = file('lisez.txt', 'texte brut');
    runs = [fakeRun('run-1', [json, txt])];
    const app = makeApp();
    const first = await get(app, '/api/runs/run-1/outputs/0/preview');
    assert.equal(first.json.kind, 'json');
    assert.equal(first.json.content, '{"a":1,"b":[2]}');
    assert.equal((await get(app, '/api/runs/run-1/outputs/1/preview')).json.kind, 'text');
  });

  it('un fichier de 1 Mo exactement passe, 1 Mo + 1 octet donne 413 { code, size, max }', async () => {
    const exact = file('exact.txt', Buffer.alloc(MAX, 0x61));
    const big = file('gros.txt', Buffer.alloc(MAX + 1, 0x61));
    runs = [fakeRun('run-1', [exact, big])];
    const app = makeApp();
    assert.equal((await get(app, '/api/runs/run-1/outputs/0/preview')).status, 200);
    const refused = await get(app, '/api/runs/run-1/outputs/1/preview');
    assert.equal(refused.status, 413);
    assert.equal(refused.json.code, 'too-large');
    assert.equal(refused.json.size, MAX + 1);
    assert.equal(refused.json.max, MAX);
  });

  it('un fichier qui grossit entre stat et lecture donne 413 (lecture bornée à 1 Mo + 1 octet)', async () => {
    const grown = file('grossit.txt', Buffer.alloc(MAX + 50, 0x61));
    runs = [fakeRun('run-1', [grown])];
    let requested = 0;
    const app = makeApp({
      previewIo: {
        size: () => 10,
        read: (target, max) => {
          requested = max;
          return Buffer.alloc(max, 0x61);
        },
      },
    });
    const { status, json } = await get(app, '/api/runs/run-1/outputs/0/preview');
    assert.equal(status, 413);
    assert.equal(json.code, 'too-large');
    assert.equal(requested, MAX + 1);
  });

  it('413 sans lecture quand stat dépasse déjà 1 Mo', async () => {
    const big = file('gros2.txt', 'x');
    runs = [fakeRun('run-1', [big])];
    let read = 0;
    const app = makeApp({ previewIo: { size: () => MAX + 1, read: () => { read++; return Buffer.alloc(0); } } });
    assert.equal((await get(app, '/api/runs/run-1/outputs/0/preview')).status, 413);
    assert.equal(read, 0);
  });

  it('415 no-preview pour une extension ouvrable mais sans aperçu (.csv)', async () => {
    const csv = file('table.csv', 'a;b\n1;2\n');
    runs = [fakeRun('run-1', [csv])];
    const { status, json } = await get(makeApp(), '/api/runs/run-1/outputs/0/preview');
    assert.equal(status, 415);
    assert.equal(json.code, 'no-preview');
  });

  it('415 not-text : UTF-8 invalide et caractère NUL', async () => {
    const bad = file('mauvais.txt', Buffer.from([0x61, 0xff, 0xfe, 0x62]));
    const nul = file('nul.md', Buffer.from('a\u0000b', 'utf8'));
    runs = [fakeRun('run-1', [bad, nul])];
    const app = makeApp();
    for (const n of [0, 1]) {
      const { status, json } = await get(app, `/api/runs/run-1/outputs/${n}/preview`);
      assert.equal(status, 415, `n=${n}`);
      assert.equal(json.code, 'not-text');
    }
  });

  it('404 : n hors bornes ou hors forme, run inconnu, id legacy:, fichier supprimé, action absente du registre', async () => {
    const gone = file('disparu.md', 'x');
    const here = file('ici.md', 'x');
    runs = [fakeRun('run-1', [here, gone]), fakeRun('run-2', [here], { actionId: 'retiree' })];
    rmSync(gone);
    const app = makeApp();
    const code = async (target: string) => {
      const reply = await get(app, target);
      assert.equal(reply.status, 404, target);
      assert.ok(!reply.body.includes(root), 'aucun chemin absolu');
      return reply.json.code;
    };
    assert.equal(await code('/api/runs/run-1/outputs/2/preview'), 'unknown');
    assert.equal(await code('/api/runs/run-1/outputs/abc/preview'), 'unknown');
    assert.equal(await code('/api/runs/run-1/outputs/0001/preview'), 'unknown');
    assert.equal(await code('/api/runs/inconnu/outputs/0/preview'), 'unknown');
    assert.equal(await code('/api/runs/legacy:x/outputs/0/preview'), 'unknown');
    assert.equal(await code('/api/runs/run-1/outputs/1/preview'), 'absent');
    assert.equal(await code('/api/runs/run-2/outputs/0/preview'), 'action-absente');
  });

  it('un répertoire à la place du fichier : 404 absent', async () => {
    const dir = path.join(work, 'dossier.md');
    mkdirSync(dir);
    runs = [fakeRun('run-1', [dir])];
    const { status, json } = await get(makeApp(), '/api/runs/run-1/outputs/0/preview');
    assert.equal(status, 404);
    assert.equal(json.code, 'absent');
  });

  it('403 outside : fichier hors du cwd du REGISTRE, même si le meta.json déclare un autre cwd ; corps sans chemin', async () => {
    const elsewhere = file('secret.md', 'secret', outside);
    runs = [fakeRun('run-1', [elsewhere], { action: { label: 'Spec', cwd: outside } })];
    const { status, json, body } = await get(makeApp(), '/api/runs/run-1/outputs/0/preview');
    assert.equal(status, 403);
    assert.equal(json.reason, 'outside');
    assert.ok(!body.includes(root) && !body.includes('secret.md'));
  });

  it('403 outside : jonction du cwd vers un dossier extérieur', async () => {
    file('piege.md', 'piege', outside);
    const link = path.join(work, 'lien');
    symlinkSync(outside, link, 'junction');
    runs = [fakeRun('run-1', [path.join(link, 'piege.md')])];
    const { status, json, body } = await get(makeApp(), '/api/runs/run-1/outputs/0/preview');
    assert.equal(status, 403);
    assert.equal(json.reason, 'outside');
    assert.ok(!body.includes(root));
    rmSync(link, { recursive: true });
  });

  it('403 extension : .svg et flux alterné', async () => {
    const svg = file('image.svg', '<svg/>');
    const stream = `${file('base.md', 'x')}:cache.md`;
    runs = [fakeRun('run-1', [svg, stream])];
    const app = makeApp();
    for (const n of [0, 1]) {
      const { status, json } = await get(app, `/api/runs/run-1/outputs/${n}/preview`);
      assert.equal(status, 403, `n=${n}`);
      assert.equal(json.reason, 'extension');
    }
  });

  it('meta.outputs forgé (UNC, appareil, racine sans lecteur, lecteur relatif, relatif, non texte) : 404 unknown, aucun accès disque', async () => {
    runs = [fakeRun('run-1', [
      '\\\\hote\\partage\\x.md', '\\\\?\\C:\\x.md', '\\\\.\\C:\\x.md', '\\x.md', '/x.md', 'C:x.md', '..\\x.md', 'x.md', 42, null,
      `C:\\${'a'.repeat(1001)}.md`, 'C:\\a\u0001.md',
    ])];
    const app = makeApp();
    for (let n = 0; n < 12; n++) {
      const { status, json, body } = await get(app, `/api/runs/run-1/outputs/${n}/preview`);
      assert.equal(status, 404, `n=${n}`);
      assert.equal(json.code, 'unknown', `n=${n}`);
      assert.ok(!body.includes('hote') && !body.includes(root));
    }
  });
});

describe('POST /api/runs/:id/outputs/:n/open et /reveal', () => {
  for (const verb of ['open', 'reveal'] as const) {
    const flag = verb === 'open' ? 'opened' : 'revealed';
    const wire = (fn: ((file: string) => void) | null) => makeApp(verb === 'open' ? { openFile: fn } : { revealFile: fn });

    it(`${verb} : 202 { ${flag}: true }, la fonction reçoit le chemin réel du fichier`, async () => {
      const target = file('ouvrir.md', 'x');
      runs = [fakeRun('run-1', [target])];
      const received: string[] = [];
      const reply = await post(wire((f) => received.push(f)), `/api/runs/run-1/outputs/0/${verb}`);
      assert.equal(reply.status, 202, reply.body);
      assert.deepEqual(reply.json, { [flag]: true });
      assert.deepEqual(received, [realpathSync(target)]);
    });

    it(`${verb} : 403 sans X-Izy-Os, rien d’appelé`, async () => {
      runs = [fakeRun('run-1', [file('ouvrir.md', 'x')])];
      const received: string[] = [];
      const reply = await post(wire((f) => received.push(f)), `/api/runs/run-1/outputs/0/${verb}`, HOST);
      assert.equal(reply.status, 403);
      assert.deepEqual(received, []);
    });

    it(`${verb} : 503 sans fonction configurée`, async () => {
      runs = [fakeRun('run-1', [file('ouvrir.md', 'x')])];
      const reply = await post(wire(null), `/api/runs/run-1/outputs/0/${verb}`);
      assert.equal(reply.status, 503);
      assert.ok(!reply.body.includes(root));
    });

    it(`${verb} : 404 run inconnu, id legacy:, n hors bornes ; 403 hors du cwd ; jamais de chemin ni d’appel`, async () => {
      const elsewhere = file('dehors.md', 'x', outside);
      runs = [fakeRun('run-1', [file('ouvrir.md', 'x'), elsewhere])];
      const received: string[] = [];
      const app = wire((f) => received.push(f));
      for (const target of ['inconnu/outputs/0', 'legacy:x/outputs/0', 'run-1/outputs/9']) {
        const reply = await post(app, `/api/runs/${target}/${verb}`);
        assert.equal(reply.status, 404, target);
        assert.equal(reply.json.code, 'unknown');
      }
      const refused = await post(app, `/api/runs/run-1/outputs/1/${verb}`);
      assert.equal(refused.status, 403);
      assert.equal(refused.json.reason, 'outside');
      assert.ok(!refused.body.includes(root));
      assert.deepEqual(received, []);
    });

    it(`${verb} : 404 absent pour un fichier supprimé ; 403 extension pour un .svg`, async () => {
      const gone = file('gone.md', 'x');
      const svg = file('forme.svg', '<svg/>');
      runs = [fakeRun('run-1', [gone, svg])];
      rmSync(gone);
      const app = wire(() => {});
      assert.equal((await post(app, `/api/runs/run-1/outputs/0/${verb}`)).json.code, 'absent');
      const refused = await post(app, `/api/runs/run-1/outputs/1/${verb}`);
      assert.equal(refused.status, 403);
      assert.equal(refused.json.reason, 'extension');
    });

    it(`${verb} : 500 quand le lancement lève, sans chemin`, async () => {
      runs = [fakeRun('run-1', [file('ouvrir.md', 'x')])];
      const reply = await post(wire(() => { throw new Error(`échec ${work}`); }), `/api/runs/run-1/outputs/0/${verb}`);
      assert.equal(reply.status, 500);
      assert.ok(!reply.body.includes(root));
    });
  }
});

describe('POST /api/runs/:id/outputs/:n/open : .html refusé', () => {
  it('403 { error: open-blocked, reason: html }, sans chemin ni appel, quelle que soit la casse ; reveal reste accepté', async () => {
    const page = file('page.html', '<img src="https://exemple.test/x.png">');
    const upper = file('PAGE2.HTML', '<p>x</p>');
    const docx = file('doc.docx', 'x');
    runs = [fakeRun('run-1', [page, upper, docx])];
    const opened: string[] = [];
    const revealed: string[] = [];
    const app = makeApp({ openFile: (f) => opened.push(f), revealFile: (f) => revealed.push(f) });
    for (const n of [0, 1]) {
      const refused = await post(app, `/api/runs/run-1/outputs/${n}/open`);
      assert.equal(refused.status, 403, `n=${n}`);
      assert.deepEqual(refused.json, { error: 'open-blocked', reason: 'html' });
      assert.ok(!refused.body.includes(root));
    }
    assert.deepEqual(opened, []);
    assert.equal((await post(app, '/api/runs/run-1/outputs/2/open')).status, 202);
    assert.equal((await post(app, '/api/runs/run-1/outputs/0/reveal')).status, 202);
    assert.deepEqual(opened, [realpathSync(docx)]);
    assert.deepEqual(revealed, [realpathSync(page)]);
  });

  it('un .html absent reste un 404 absent (le refus ne devance pas la revalidation)', async () => {
    const gone = file('disparu.html', 'x');
    runs = [fakeRun('run-1', [gone])];
    rmSync(gone);
    const reply = await post(makeApp({ openFile: () => {} }), '/api/runs/run-1/outputs/0/open');
    assert.equal(reply.status, 404);
    assert.equal(reply.json.code, 'absent');
  });
});

describe('GET /api/runs/:id/outputs/:n (route existante)', () => {
  it('sert le fichier du meta.json sous son cwd, 403 outside hors du cwd (#98)', async () => {
    const mine = file('serve.md', 'contenu servi');
    const elsewhere = file('serve-dehors.md', 'non', outside);
    runs = [fakeRun('run-1', [mine, elsewhere])];
    const app = makeApp();
    const served = await get(app, '/api/runs/run-1/outputs/0');
    assert.equal(served.status, 200);
    assert.equal(served.body, 'contenu servi');
    const refused = await get(app, '/api/runs/run-1/outputs/1');
    assert.equal(refused.status, 403);
    assert.equal(refused.json.reason, 'outside');
  });
});
