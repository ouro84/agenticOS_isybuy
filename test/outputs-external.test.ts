// Pièces produites hors du cwd (#250, ADR-0033, ADR-0015) : la collecte et la garde d'ouverture travaillent sur le cwd
// plus les racines déclarées de l'action DU REGISTRE (`Action.outputRoots`), jamais sur celles d'un meta.json. Dossiers
// temporaires seulement ; aucune dépendance à un autre lecteur que celui de tmpdir().

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, statSync, symlinkSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import type { ScriptAction } from '../src/registry/schema.ts';
import { collectOutputs } from '../src/runners/outputs.ts';
import { createApp } from '../src/server/app.ts';
import type { IndexReader } from '../src/server/app.ts';
import { MarksStore } from '../src/server/marks.ts';
import type { FileOpener, OpenFs } from '../src/server/open.ts';
import { resolveRunOutput, rootsOf } from '../src/server/open.ts';
import { SearchIndex } from '../src/server/search.ts';

const HOST = { host: '127.0.0.1:1' };
const MUTATING = { ...HOST, 'x-izy-os': '1' };

let base: string;
let cwd: string;
let sorties: string;
let ailleurs: string;

const action = (outputRoots: { root: string; glob: string }[], over: Partial<ScriptAction> = {}): ScriptAction => ({
  id: 'prepa', label: 'Préparer', runner: 'script', provider: 'P', cwd, params: [], timeoutMs: 1, allowedTools: [], outputs: [], outputRoots,
  command: 'x.ps1', args: [], source: { file: 'f', line: 1 }, ...over,
});

const write = (dir: string, name: string, content = 'x'): string => {
  mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
  const target = path.join(dir, name);
  writeFileSync(target, content);
  return target;
};
const age = (file: string, ms: number) => {
  const past = new Date(Date.now() - ms);
  utimesSync(file, past, past);
};

before(() => {
  base = mkdtempSync(path.join(tmpdir(), 'izy-os-outputs-ext-'));
  cwd = path.join(base, 'cwd');
  sorties = path.join(base, 'sorties');
  ailleurs = path.join(base, 'ailleurs');
  for (const dir of [cwd, sorties, ailleurs]) mkdirSync(dir);
});
after(() => rmSync(base, { recursive: true, force: true }));

describe('rootsOf', () => {
  it('cwd d’abord, puis les racines déclarées dans l’ordre', () => {
    assert.deepEqual(rootsOf(action([{ root: sorties, glob: '*.pptx' }, { root: ailleurs, glob: '*.md' }])), [cwd, sorties, ailleurs]);
    assert.deepEqual(rootsOf(action([])), [cwd]);
  });
  it('une action sans outputRoots (instantané ancien, doublure de test) : le cwd seul', () => {
    assert.deepEqual(rootsOf({ id: 'a', cwd } as unknown as ScriptAction), [cwd]);
  });
});

describe('collectOutputs sur les racines déclarées', () => {
  it('un .pptx écrit sous une racine déclarée après le début du run est rendu en chemin absolu', () => {
    const start = new Date().toISOString();
    const deck = write(sorties, 'a1/deck.pptx');
    assert.deepEqual(collectOutputs(action([{ root: sorties, glob: 'a1/*.pptx' }]), start), [deck]);
  });

  it('un fichier plus ancien de plus de 2 s n’est pas pris, un de moins de 2 s l’est', () => {
    const start = new Date().toISOString();
    const vieux = write(sorties, 'a2/vieux.pptx');
    const limite = write(sorties, 'a2/limite.pptx');
    age(vieux, 10_000);
    age(limite, 1_000);
    assert.deepEqual(collectOutputs(action([{ root: sorties, glob: 'a2/*.pptx' }]), start), [limite]);
  });

  it('borne haute facultative : au-delà de endedAt + 2 s, non ; dans la marge, oui ; sans endedAt, comportement actuel', () => {
    const startedAt = new Date(Date.now() - 60_000).toISOString();
    const endedAt = new Date(Date.now() - 30_000).toISOString();
    const dedans = write(sorties, 'a3/dedans.pptx');
    const marge = write(sorties, 'a3/marge.pptx');
    const apres = write(sorties, 'a3/apres.pptx');
    age(dedans, 40_000);
    age(marge, 29_000);
    age(apres, 20_000);
    const racines = [{ root: sorties, glob: 'a3/*.pptx' }];
    assert.deepEqual(collectOutputs(action(racines), startedAt, endedAt), [dedans, marge].sort());
    assert.deepEqual(collectOutputs(action(racines), startedAt), [apres, dedans, marge].sort());
    // La borne s'applique aussi au cwd.
    const locale = write(cwd, 'a3-locale.md');
    age(locale, 20_000);
    assert.deepEqual(collectOutputs(action([], { outputs: ['a3-locale.md'] }), startedAt, endedAt), []);
    assert.deepEqual(collectOutputs(action([], { outputs: ['a3-locale.md'] }), startedAt), [locale]);
  });

  it('cwd d’abord, puis les racines dans l’ordre déclaré, chacun trié ; un doublon n’apparaît qu’une fois', () => {
    const start = new Date().toISOString();
    const c2 = write(cwd, 'a4/b.md');
    const c1 = write(cwd, 'a4/a.md');
    const s2 = write(sorties, 'a4/z.pptx');
    const s1 = write(sorties, 'a4/y.pptx');
    const o1 = write(ailleurs, 'a4/m.md');
    const found = collectOutputs(
      action([{ root: sorties, glob: 'a4/*.pptx' }, { root: ailleurs, glob: 'a4/*.md' }, { root: sorties, glob: 'a4/y.pptx' }], { outputs: ['a4/*.md'] }),
      start,
    );
    assert.deepEqual(found, [c1, c2, s1, s2, o1]);
  });

  it('50 pièces au plus, la coupe garde les premières dans cet ordre (cwd avant racines)', () => {
    const start = new Date().toISOString();
    for (let i = 0; i < 30; i++) write(cwd, `a5/c${String(i).padStart(2, '0')}.md`);
    for (let i = 0; i < 30; i++) write(sorties, `a5/s${String(i).padStart(2, '0')}.pptx`);
    const found = collectOutputs(action([{ root: sorties, glob: 'a5/*.pptx' }], { outputs: ['a5/*.md'] }), start);
    assert.equal(found.length, 50);
    assert.equal(found.filter((file) => file.startsWith(cwd)).length, 30);
    assert.equal(found[0], path.join(cwd, 'a5', 'c00.md'));
    assert.equal(found[49], path.join(sorties, 'a5', 's19.pptx'));
  });

  it('une racine absente ne donne aucune pièce et ne lève rien', () => {
    const start = new Date().toISOString();
    assert.deepEqual(collectOutputs(action([{ root: path.join(base, 'inexistant'), glob: '*.pptx' }]), start), []);
  });

  it('un lien ou une jonction qui sort de la racine n’est pas suivi', (t) => {
    const start = new Date().toISOString();
    const secret = write(ailleurs, 'a6/secret.pptx');
    const lien = path.join(sorties, 'a6-lien');
    try {
      symlinkSync(path.dirname(secret), lien, 'junction');
    } catch {
      t.skip('jonction impossible à créer');
      return;
    }
    assert.deepEqual(collectOutputs(action([{ root: sorties, glob: 'a6-lien/*.pptx' }]), start), []);
    assert.deepEqual(collectOutputs(action([], { cwd: sorties, outputs: ['a6-lien/*.pptx'] }), start), []);
  });

  it('les appels du worker (deux arguments) restent valides', () => {
    const start = new Date().toISOString();
    const local = write(cwd, 'a7.md');
    assert.deepEqual(collectOutputs(action([], { outputs: ['a7.md'] }), start), [local]);
  });
});

describe('resolveRunOutput sur les racines déclarées', () => {
  const meta = (...outputs: unknown[]) => ({ actionId: 'prepa', outputs: outputs as string[] });

  it('pièce sous la racine déclarée : ok, dossier relatif à cette racine ; sous le cwd : relatif au cwd', () => {
    const deck = write(sorties, 'b1/deck.pptx');
    const note = write(cwd, 'b1/note.md');
    const racines = action([{ root: sorties, glob: '**/*.pptx' }]);
    const found = resolveRunOutput(meta(deck, note), '0', racines);
    assert.equal(found.ok, true);
    if (found.ok) {
      assert.equal(found.file.toLowerCase(), deck.toLowerCase());
      assert.equal(found.folder, 'b1');
    }
    const local = resolveRunOutput(meta(deck, note), '1', racines);
    assert.equal(local.ok && local.folder, 'b1');
    const top = resolveRunOutput(meta(write(sorties, 'haut.pptx')), '0', racines);
    assert.equal(top.ok && top.folder, '');
  });

  it('la racine retirée du registre (valeur de poste changée) : outside, jamais ok', () => {
    const deck = write(sorties, 'b2/deck.pptx');
    assert.equal(resolveRunOutput(meta(deck), '0', action([{ root: sorties, glob: '**/*.pptx' }])).ok, true);
    assert.deepEqual(resolveRunOutput(meta(deck), '0', action([])), { ok: false, reason: 'outside' });
    assert.deepEqual(resolveRunOutput(meta(deck), '0', action([{ root: ailleurs, glob: '*.pptx' }])), { ok: false, reason: 'outside' });
  });

  it('extension hors liste blanche sous une racine déclarée : extension', () => {
    const exe = write(sorties, 'b3/x.exe');
    assert.deepEqual(resolveRunOutput(meta(exe), '0', action([{ root: sorties, glob: '**/*' }])), { ok: false, reason: 'extension' });
  });

  it('flux alterné sous une racine déclarée : extension, sans toucher au disque', () => {
    const calls: string[] = [];
    const fs: OpenFs = { realpath: (f) => { calls.push(f); throw new Error('fs touché'); }, isFile: (f) => { calls.push(f); throw new Error('fs touché'); } };
    assert.deepEqual(resolveRunOutput(meta(path.join(sorties, 'x.exe:s.pptx')), '0', action([{ root: sorties, glob: '*' }]), fs), { ok: false, reason: 'extension' });
    assert.deepEqual(calls, []);
  });

  it('UNC et appareil : refusés sans aucun accès au disque, même avec une racine déclarée', () => {
    const calls: string[] = [];
    const fs: OpenFs = { realpath: (f) => { calls.push(f); throw new Error('fs touché'); }, isFile: (f) => { calls.push(f); throw new Error('fs touché'); } };
    const declared = action([{ root: sorties, glob: '*.pptx' }]);
    for (const entry of ['\\\\hote.invalide\\p\\x.pptx', '//hote.invalide/p/x.pptx', '\\\\?\\C:\\Windows\\x.pptx', '\\\\.\\pipe\\x']) {
      const result = resolveRunOutput(meta(entry), '0', declared, fs);
      assert.equal(result.ok, false, entry);
    }
    assert.deepEqual(calls, []);
  });

  it('jonction sous la racine déclarée qui pointe dehors : outside', (t) => {
    const secret = write(ailleurs, 'b4/secret.pptx');
    const lien = path.join(sorties, 'b4-lien');
    try {
      symlinkSync(path.dirname(secret), lien, 'junction');
    } catch {
      t.skip('jonction impossible à créer');
      return;
    }
    assert.deepEqual(resolveRunOutput(meta(path.join(lien, 'secret.pptx')), '0', action([{ root: sorties, glob: '**/*.pptx' }])), { ok: false, reason: 'outside' });
  });

  it('racine déclarée absente du disque : le cwd et les autres racines gardent leur accès', () => {
    const note = write(cwd, 'b5.md');
    const declared = action([{ root: path.join(base, 'inexistant'), glob: '*.pptx' }]);
    assert.equal(resolveRunOutput(meta(note), '0', declared).ok, true);
  });
});

describe('routes des pièces hors cwd', () => {
  let runs: ReturnType<typeof fakeRun>[] = [];

  function fakeRun(id: string, outputs: unknown) {
    return {
      folder: id, hasTranscript: false, transcriptSize: null, metaStat: { mtimeMs: 1, size: 1 }, marksStat: null, reportCache: null,
      marks: { readAt: null },
      meta: {
        schemaVersion: 1, id, actionId: 'prepa', provider: 'Test', runner: 'script', status: 'OK', cause: null, params: {},
        createdAt: '2026-12-11T10:00:00.000Z', startedAt: null, endedAt: null, durationMs: null, costUsd: null,
        sessionId: null, parentRunId: null,
        // Un meta.json forgé ne fait jamais foi : ni outputRoots, ni cwd.
        action: { label: 'Préparer', cwd: ailleurs, outputRoots: [{ root: ailleurs, glob: '*' }] }, outputs, permissionDenials: null,
      },
    };
  }

  function makeApp(roots: { root: string; glob: string }[], hooks: { openFile?: FileOpener; revealFile?: FileOpener; documentsFs?: OpenFs } = {}) {
    const index = {
      list: () => runs, get: (id: string) => runs.find((run) => run.folder === id), report: () => null, errors: () => [], epoch: 1, startedAt: 0,
    } as unknown as IndexReader;
    const marks = new MarksStore({ index: { ...index, setMarks: () => {} } as never });
    return createApp({
      index, marks, search: new SearchIndex(), distDir: base, getPort: () => 1, registry: { actions: [action(roots)], journeys: [] },
      ...(hooks.openFile && { openFile: hooks.openFile }),
      ...(hooks.revealFile && { revealFile: hooks.revealFile }),
      ...(hooks.documentsFs && { documentsFs: hooks.documentsFs }),
    });
  }

  const declared = () => [{ root: sorties, glob: '**/*.pptx' }];

  it('open et reveal d’une pièce hors cwd : 202, l’ouvreur reçoit le fichier réel', async () => {
    const deck = realpathSync(write(sorties, 'c1/deck.pptx'));
    runs = [fakeRun('run-1', [deck])];
    const opened: string[] = [];
    const revealed: string[] = [];
    const app = makeApp(declared(), { openFile: (f) => opened.push(f), revealFile: (f) => revealed.push(f) });
    const open = await app.request('/api/runs/run-1/outputs/0/open', { method: 'POST', headers: MUTATING });
    assert.equal(open.status, 202);
    const reveal = await app.request('/api/runs/run-1/outputs/0/reveal', { method: 'POST', headers: MUTATING });
    assert.equal(reveal.status, 202);
    assert.deepEqual(opened, [deck]);
    assert.deepEqual(revealed, [deck]);
  });

  it('GET du fichier : servi en attachment pour un .pptx, sous la racine déclarée', async () => {
    runs = [fakeRun('run-1', [write(sorties, 'c2/deck.pptx', 'binaire')])];
    const res = await makeApp(declared()).request('/api/runs/run-1/outputs/0', { headers: HOST });
    assert.equal(res.status, 200);
    assert.equal(await res.text(), 'binaire');
    assert.match(String(res.headers.get('content-disposition')), /^attachment/);
    assert.equal(res.headers.get('content-type'), 'application/octet-stream');
  });

  it('aperçu d’un .md sous une racine déclarée', async () => {
    runs = [fakeRun('run-1', [write(sorties, 'c3/note.md', '# Note')])];
    const res = await makeApp([{ root: sorties, glob: '**/*.md' }]).request('/api/runs/run-1/outputs/0/preview', { headers: HOST });
    assert.equal(res.status, 200);
    assert.equal((await res.json() as { content: string }).content, '# Note');
  });

  it('racine retirée du registre : 403 outside sur GET, open et reveal ; l’ouvreur n’est pas appelé ; le meta.json forgé ne compte pas', async () => {
    runs = [fakeRun('run-1', [write(sorties, 'c4/deck.pptx')])];
    const called: string[] = [];
    const app = makeApp([], { openFile: (f) => called.push(f), revealFile: (f) => called.push(f) });
    const get = await app.request('/api/runs/run-1/outputs/0', { headers: HOST });
    assert.equal(get.status, 403);
    assert.equal((await get.json() as { reason: string }).reason, 'outside');
    for (const geste of ['open', 'reveal']) {
      const res = await app.request(`/api/runs/run-1/outputs/0/${geste}`, { method: 'POST', headers: MUTATING });
      assert.equal(res.status, 403, geste);
    }
    assert.deepEqual(called, []);
  });

  it('.exe sous une racine déclarée : 403 extension ; .html servi mais jamais ouvert (open-blocked), reveal permis', async () => {
    runs = [fakeRun('run-1', [write(sorties, 'c5/x.exe'), write(sorties, 'c5/page.html')])];
    const opened: string[] = [];
    const app = makeApp([{ root: sorties, glob: '**/*' }], { openFile: (f) => opened.push(f), revealFile: (f) => opened.push(f) });
    const exe = await app.request('/api/runs/run-1/outputs/0/open', { method: 'POST', headers: MUTATING });
    assert.equal(exe.status, 403);
    assert.equal((await exe.json() as { reason: string }).reason, 'extension');
    const html = await app.request('/api/runs/run-1/outputs/1/open', { method: 'POST', headers: MUTATING });
    assert.equal(html.status, 403);
    assert.equal((await html.json() as { error: string }).error, 'open-blocked');
    const reveal = await app.request('/api/runs/run-1/outputs/1/reveal', { method: 'POST', headers: MUTATING });
    assert.equal(reveal.status, 202);
    assert.equal(opened.length, 1);
  });

  it('outputStatesOf : ok, puis absent après suppression, outside si la racine disparaît du registre', async () => {
    const deck = write(sorties, 'c6/deck.pptx');
    runs = [fakeRun('run-1', [deck])];
    const state = async (app: ReturnType<typeof makeApp>) => {
      const res = await app.request('/api/runs/run-1', { headers: HOST });
      assert.equal(res.status, 200);
      return ((await res.json()) as { outputs: { n: number; state: string }[] }).outputs.map((entry) => entry.state);
    };
    assert.deepEqual(await state(makeApp(declared())), ['ok']);
    assert.deepEqual(await state(makeApp([])), ['outside']);
    unlinkSync(deck);
    assert.deepEqual(await state(makeApp(declared())), ['absent']);
  });

  it('aucune réponse ne cite le chemin absolu', async () => {
    runs = [fakeRun('run-1', [write(sorties, 'c7/deck.pptx')])];
    const app = makeApp([]);
    const get = await app.request('/api/runs/run-1/outputs/0', { headers: HOST });
    assert.ok(!(await get.text()).includes(base));
    const detail = await makeApp(declared()).request('/api/runs/run-1', { headers: HOST });
    const { outputs } = await detail.json() as { outputs: unknown };
    assert.deepEqual(outputs, [{ n: 0, name: 'deck.pptx', state: 'ok' }]);
    assert.ok(!JSON.stringify(outputs).includes(path.basename(base)));
  });

  it('un seul realpath par racine et par requête de détail', async () => {
    runs = [fakeRun('run-1', [write(sorties, 'c8/a.pptx'), write(sorties, 'c8/b.pptx'), write(cwd, 'c8-c.md')])];
    const seen: string[] = [];
    const fs: OpenFs = { realpath: (f) => { seen.push(f); return realpathSync(f); }, isFile: (f) => statSync(f).isFile() };
    const res = await makeApp([{ root: sorties, glob: '**/*.pptx' }], { documentsFs: fs }).request('/api/runs/run-1', { headers: HOST });
    assert.equal(res.status, 200);
    assert.equal(seen.filter((f) => f === sorties).length, 1);
    assert.equal(seen.filter((f) => f === cwd).length, 1);
  });
});
