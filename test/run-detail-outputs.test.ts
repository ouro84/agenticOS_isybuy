// Détail d'un run (#98) : `outputs` ne porte plus de chemin absolu, seulement { n, name, state } ; `meta.outputs` n'est plus
// renvoyé. `state` vient de `resolveRunOutput` contre le registre, avec un seul realpath du cwd par requête.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import type { ScriptAction } from '../src/registry/schema.ts';
import { pathToFileURL } from 'node:url';
import { appendixSections } from '../src/runs/report.ts';
import { createApp } from '../src/server/app.ts';
import type { IndexReader } from '../src/server/app.ts';
import { MarksStore } from '../src/server/marks.ts';
import type { OpenFs } from '../src/server/open.ts';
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

function fakeRun(id: string, outputs: unknown, actionId = 'spec') {
  return {
    folder: id, hasTranscript: false, transcriptSize: null, metaStat: { mtimeMs: 1, size: 1 }, marksStat: null, reportCache: null,
    marks: { readAt: null },
    meta: {
      schemaVersion: 1, id, actionId, provider: 'Test', runner: 'script', status: 'OK', cause: null, params: {},
      createdAt: '2026-11-24T10:00:00.000Z', startedAt: null, endedAt: null, durationMs: null, costUsd: null,
      sessionId: null, parentRunId: null, action: { label: 'Spec', cwd: work }, outputs, permissionDenials: null,
    },
  };
}

function makeApp(documentsFs?: OpenFs, report: { frontmatter: Record<string, unknown>; body: string } | null = null) {
  const index = {
    list: () => runs, get: (id: string) => runs.find((run) => run.folder === id), report: () => report, errors: () => [], epoch: 1, startedAt: 0,
  } as unknown as IndexReader;
  const marks = new MarksStore({ index: { ...index, setMarks: () => {} } as never });
  return createApp({
    index, marks, search: new SearchIndex(), distDir: root, getPort: () => 1, registry: { actions: [action(work)], journeys: [] },
    ...(documentsFs && { documentsFs }),
  });
}

const file = (name: string, dir = work): string => {
  const target = path.join(dir, name);
  writeFileSync(target, 'x');
  return target;
};
const detail = async (app: ReturnType<typeof makeApp>, id = 'run-1') => {
  const res = await app.request(`/api/runs/${id}`, { headers: HOST });
  const body = await res.text();
  return { status: res.status, body, json: JSON.parse(body) };
};

before(() => {
  root = mkdtempSync(path.join(tmpdir(), 'izy-os-run-detail-outputs-'));
  work = path.join(root, 'work');
  outside = path.join(root, 'dehors');
  mkdirSync(work);
  mkdirSync(outside);
});
after(() => rmSync(root, { recursive: true, force: true }));

describe('GET /api/runs/:id : fichiers produits', () => {
  it('{ n, name, state } sans path, et aucun chemin absolu dans la réponse', async () => {
    runs = [fakeRun('run-1', [file('a.md')])];
    const { status, json, body } = await detail(makeApp());
    assert.equal(status, 200, body);
    assert.deepEqual(json.outputs, [{ n: 0, name: 'a.md', state: 'ok' }]);
    assert.ok(!('outputs' in json.meta), 'meta sans outputs');
    const outputsText = JSON.stringify(json.outputs);
    for (const forbidden of [root, JSON.stringify(root).slice(1, -1), root.replaceAll(path.sep, '/'), path.basename(root)]) {
      assert.ok(!outputsText.includes(forbidden), `aucun chemin dans outputs : ${forbidden}`);
    }
    assert.ok(!body.includes(JSON.stringify(path.join(work, 'a.md')).slice(1, -1)), 'le fichier produit n’apparaît nulle part dans la réponse');
  });

  it('le nom garde les lettres ordinaires (rapport final é.txt)', async () => {
    runs = [fakeRun('run-1', [file('rapport final é.txt')])];
    assert.equal((await detail(makeApp())).json.outputs[0].name, 'rapport final é.txt');
  });

  it('un état par entrée : ok, absent, outside, extension, unknown', async () => {
    runs = [fakeRun('run-1', [file('a.md'), path.join(work, 'nul.md'), file('b.md', outside), file('c.log'), 'relatif.md'])];
    const { json } = await detail(makeApp());
    assert.deepEqual(json.outputs.map((o: { state: string }) => o.state), ['ok', 'absent', 'outside', 'extension', 'unknown']);
    assert.deepEqual(json.outputs.map((o: { n: number }) => o.n), [0, 1, 2, 3, 4]);
  });

  it('répertoire : absent ; action retirée du registre : action-absente', async () => {
    mkdirSync(path.join(work, 'd.md'), { recursive: true });
    runs = [fakeRun('run-1', [path.join(work, 'd.md')]), fakeRun('run-2', [file('a.md')], 'retiree')];
    const app = makeApp();
    assert.equal((await detail(app, 'run-1')).json.outputs[0].state, 'absent');
    assert.equal((await detail(app, 'run-2')).json.outputs[0].state, 'action-absente');
  });

  it('ni mutation de l’entrée indexée ni run sans fichiers', async () => {
    const run = fakeRun('run-1', [file('a.md')]);
    runs = [run, fakeRun('run-2', null)];
    const app = makeApp();
    await detail(app);
    assert.deepEqual(run.meta.outputs, [path.join(work, 'a.md')]);
    assert.deepEqual((await detail(app, 'run-2')).json.outputs, []);
  });

  it('cwd résolu une seule fois pour 50 entrées', async () => {
    const seen: string[] = [];
    const fs: OpenFs = { realpath: (f) => { seen.push(f); return realpathSync(f); }, isFile: (f) => statSync(f).isFile() };
    const entries = Array.from({ length: 50 }, (_, i) => file(`m${i}.md`));
    runs = [fakeRun('run-1', entries)];
    const { json } = await detail(makeApp(fs));
    assert.equal(json.outputs.length, 50);
    assert.equal(seen.filter((f) => f === work).length, 1);
  });
});

describe('GET /api/runs/:id : section « Fichiers produits » du CR (#98)', () => {
  it('la section écrite par report.ts disparaît de l’affichage : ni file:/// ni dossier racine dans toute la réponse', async () => {
    const a = file('a.md');
    const b = file('b.md');
    const appendix = appendixSections({ permissionDenials: [{ tool_name: 'Bash', tool_input: { command: 'ls' } }], outputs: [a, b] });
    assert.match(appendix, /file:\/\/\//, 'le fixture porte bien la section');
    const run = fakeRun('run-1', [a, b]);
    // Le cwd de l'action reste dans meta.action : on le retire du fixture pour juger tout le corps de la réponse.
    (run.meta as { action: unknown }).action = { label: 'Spec' };
    runs = [run];
    const body = `# Compte rendu\n\nTout est dit.\n\n${appendix}`;
    const { json, body: text } = await detail(makeApp(undefined, { frontmatter: {}, body }));
    assert.match(json.report.body, /Tout est dit\./);
    assert.match(json.report.body, /## Permissions refusées/, 'l’autre section reste');
    assert.ok(!json.report.body.includes('Fichiers produits'));
    for (const forbidden of [
      'file:///', root, JSON.stringify(root).slice(1, -1), root.replaceAll(path.sep, '/'), path.basename(root), pathToFileURL(root).href,
    ]) {
      assert.ok(!text.includes(forbidden), `réponse sans : ${forbidden}`);
    }
  });

  it('une section de même titre qui ne suit pas le format du rapport reste intacte', async () => {
    runs = [fakeRun('run-1', [file('a.md')])];
    const body = '# CR\n\n## Fichiers produits\n\nVoir le dossier livrable, tout est prêt.\n';
    assert.equal((await detail(makeApp(undefined, { frontmatter: {}, body }))).json.report.body, body);
    const mixed = `# CR\n\n## Fichiers produits\n\n- [a.md](file:///C:/x/a.md)\n- et une phrase de l’agent\n`;
    assert.equal((await detail(makeApp(undefined, { frontmatter: {}, body: mixed }))).json.report.body, mixed);
  });

  it('sans fichier produit déclaré (meta.outputs vide), une section de même titre au bon format reste intacte', async () => {
    runs = [fakeRun('run-1', [])];
    const body = '# CR\n\n## Fichiers produits\n\n- [a.md](file:///C:/x/a.md)\n';
    assert.equal((await detail(makeApp(undefined, { frontmatter: {}, body }))).json.report.body, body);
  });

  it('un lien UNC file://serveur/partage/… est retiré aussi', async () => {
    runs = [fakeRun('run-1', ['\\\\serveur\\partage\\a.md'])];
    const body = '# CR\n\nTexte.\n\n## Fichiers produits\n\n- [a.md](file://serveur/partage/a.md)\n';
    assert.equal((await detail(makeApp(undefined, { frontmatter: {}, body }))).json.report.body, '# CR\n\nTexte.');
  });

  it('seule la dernière section est retirée ; un corps sans section est rendu tel quel', async () => {
    const a = file('a.md');
    runs = [fakeRun('run-1', [a])];
    const earlier = '## Fichiers produits\n\nMes notes.\n\n## Suite\n\nTexte.';
    const withAppendix = `${earlier}\n\n${appendixSections({ permissionDenials: null, outputs: [a] })}`;
    const shown = (await detail(makeApp(undefined, { frontmatter: {}, body: withAppendix }))).json.report.body;
    assert.equal(shown, earlier);
    assert.equal((await detail(makeApp(undefined, { frontmatter: {}, body: 'Rien.' }))).json.report.body, 'Rien.');
  });

  it('nom d’un fichier avec substitut isolé : pas de 500, remplacé par ?', async () => {
    runs = [fakeRun('run-1', ['C:\\w\\a\ud800b.md'])];
    const { status, json } = await detail(makeApp());
    assert.equal(status, 200);
    assert.equal(json.outputs[0].name, 'a?b.md');
  });
});
