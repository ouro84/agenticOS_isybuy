// Route POST /api/subjects (#38, lot F, ADR-0037) : validation du corps, `sujet new` par le launcher, id pris (-2 à -9),
// id sans slug, verrou de titre, plafond de lancements, garde. Un double du launcher joue le CLI ; un dernier test passe
// par le vrai CLI sur un dossier temporaire (AGENTICOS_CONFIG et AGENTICOS_SUBJECTS_DIR). Aucun vrai claude.

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, beforeEach, describe, it } from 'node:test';
import type { Journey } from '../src/registry/schema.ts';
import { createApp } from '../src/server/app.ts';
import type { IndexReader } from '../src/server/app.ts';
import { LaunchGate } from '../src/server/launch-gate.ts';
import { launchByCli } from '../src/server/launcher.ts';
import type { LaunchRequest, LaunchResult, Launcher } from '../src/server/launcher.ts';
import { MarksStore } from '../src/server/marks.ts';
import { SearchIndex } from '../src/server/search.ts';
import { SubjectIndex } from '../src/server/subjects.ts';

let root: string;
let subjectsDir: string;
let calls: LaunchRequest[];
let launcher: Launcher;
let journeys: Journey[];
let clock: number;

const REGISTRY_FILE = path.join(import.meta.dirname, 'fixtures', 'registry', 'parcours', 'actions.yaml');
const HOST = { host: '127.0.0.1:1' };
const POST_HEADERS = { ...HOST, 'content-type': 'application/json', 'x-agenticos': '1' };

const journey = (id: string): Journey => ({
  id, label: `Parcours ${id}`, provider: 'AgentPO', source: { file: 'x.yaml', line: 1 },
  steps: [{ id: 'discovery', label: 'Discovery', after: [], params: {}, source: { file: 'x.yaml', line: 2 } }],
});

function makeApp(options: { gate?: LaunchGate; launch?: Launcher | null } = {}) {
  const index = { list: () => [], get: () => undefined, report: () => null, errors: () => [], epoch: 1, startedAt: 0 } as unknown as IndexReader;
  const marks = new MarksStore({ index: { ...index, setMarks: () => {} } as never });
  const launch = options.launch === null ? undefined : (options.launch ?? ((request: LaunchRequest) => launcher(request)));
  return createApp({
    index, marks, search: new SearchIndex(), distDir: root, getPort: () => 1,
    registry: { actions: [], journeys },
    registryFile: REGISTRY_FILE,
    ...(launch !== undefined && { launch }),
    ...(options.gate !== undefined && { gate: options.gate }),
    subjects: new SubjectIndex({ dir: subjectsDir }),
    now: () => clock,
  });
}

type TestApp = ReturnType<typeof makeApp>;
const post = async (app: TestApp, body: unknown, headers: Record<string, string> = POST_HEADERS) => {
  const res = await app.request('/api/subjects', { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) });
  return { status: res.status, json: (await res.json()) as any };
};
const valid = { title: 'Facturation électronique', journeyId: 'produit' };
const taken = (id: string): LaunchResult => ({ ok: false, status: 409, error: `Sujet déjà existant : ${id}`, code: 'taken' });
const created = (request: LaunchRequest): LaunchResult => ({ ok: true, id: (request as { id?: string }).id ?? 'sans-id' });

before(() => {
  root = mkdtempSync(path.join(tmpdir(), 'agenticos-subject-create-'));
  subjectsDir = path.join(root, 'sujets');
  mkdirSync(subjectsDir);
});
after(() => rmSync(root, { recursive: true, force: true }));
beforeEach(() => {
  calls = [];
  journeys = [journey('produit')];
  clock = new Date(2026, 10, 27, 12, 0, 0).getTime();
  launcher = async (request) => { calls.push(request); return created(request); };
});

describe('POST /api/subjects : création', () => {
  it('201 { id } et lance subject-new avec l’id du titre', async () => {
    const { status, json } = await post(makeApp(), valid);
    assert.equal(status, 201);
    assert.deepEqual(json, { id: 'facturation-electronique' });
    assert.deepEqual(calls, [{
      command: 'subject-new', title: 'Facturation électronique', journeyId: 'produit', notion: null, jiraKey: null,
      id: 'facturation-electronique', registryFile: REGISTRY_FILE,
    }]);
  });

  it('titre rogné ; titre qui commence par « - » transmis tel quel (valeur collée côté CLI)', async () => {
    const { status } = await post(makeApp(), { title: '  -x --registry=y  ', journeyId: 'produit' });
    assert.equal(status, 201);
    assert.equal((calls[0] as { title: string }).title, '-x --registry=y');
    assert.equal((calls[0] as { id: string }).id, 'x-registry-y');
  });

  it('clés Jira et documents transmis dans l’ordre, un titre de document peut contenir « | »', async () => {
    const jira = ['IDT-1', 'IDT-2', 'MT-3', 'IDT-1', 'MA-5'];
    const documents = [{ title: 'A|B', url: 'https://x.test/d' }, { title: null, url: 'https://y.test/e' }, { url: 'https://z.test/f' }];
    const { status } = await post(makeApp(), { ...valid, jira, documents });
    assert.equal(status, 201);
    const request = calls[0] as { jiraKeys: string[]; documents: { title: string | null; url: string }[] };
    assert.deepEqual(request.jiraKeys, ['IDT-1', 'IDT-2', 'MT-3', 'MA-5']);
    assert.deepEqual(request.documents, [{ title: 'A|B', url: 'https://x.test/d' }, { title: null, url: 'https://y.test/e' }, { title: null, url: 'https://z.test/f' }]);
  });

  it('id pris : relance en -2 puis -3, 201 avec le premier libre', async () => {
    launcher = async (request) => {
      calls.push(request);
      const id = (request as { id: string }).id;
      return id === 'facturation-electronique' || id === 'facturation-electronique-2' ? taken(id) : created(request);
    };
    const { status, json } = await post(makeApp(), valid);
    assert.equal(status, 201);
    assert.equal(json.id, 'facturation-electronique-3');
    assert.deepEqual(calls.map((call) => (call as { id: string }).id), ['facturation-electronique', 'facturation-electronique-2', 'facturation-electronique-3']);
  });

  it('les 9 ids pris : 409 après neuf lancements', async () => {
    launcher = async (request) => { calls.push(request); return taken((request as { id: string }).id); };
    const { status, json } = await post(makeApp(), valid);
    assert.equal(status, 409);
    assert.equal(json.code, 'taken');
    assert.equal(calls.length, 9);
    assert.equal((calls[8] as { id: string }).id, 'facturation-electronique-9');
  });

  it('titre sans slug (emoji seul) : id sujet-AAAAMMJJ à la date de l’horloge, puis -2', async () => {
    launcher = async (request) => {
      calls.push(request);
      return (request as { id: string }).id === 'sujet-20261127' ? taken('sujet-20261127') : created(request);
    };
    const { status, json } = await post(makeApp(), { title: '🚀', journeyId: 'produit' });
    assert.equal(status, 201);
    assert.equal(json.id, 'sujet-20261127-2');
  });

  it('refus du CLI (422) renvoyé avec son message, sans nouvelle tentative', async () => {
    launcher = async (request) => { calls.push(request); return { ok: false, status: 422, error: 'document 1 : URL refusée' }; };
    const { status, json } = await post(makeApp(), valid);
    assert.equal(status, 422);
    assert.equal(json.error, 'document 1 : URL refusée');
    assert.equal(calls.length, 1);
  });

  it('CLI en panne : 503', async () => {
    launcher = async () => ({ ok: false, status: 503, error: 'le CLI a échoué' });
    assert.equal((await post(makeApp(), valid)).status, 503);
  });

  it('parcours inconnu : 422, rien lancé', async () => {
    const { status, json } = await post(makeApp(), { ...valid, journeyId: 'autre' });
    assert.equal(status, 422);
    assert.match(json.error, /parcours inconnu/);
    assert.equal(calls.length, 0);
  });

  it('aucun parcours au registre : 409', async () => {
    journeys = [];
    assert.equal((await post(makeApp(), valid)).status, 409);
    assert.equal(calls.length, 0);
  });

  it('deux créations simultanées du même titre : la seconde est refusée sans second lancement', async () => {
    let release!: () => void;
    const hold = new Promise<void>((resolve) => { release = resolve; });
    launcher = async (request) => { calls.push(request); await hold; return created(request); };
    const app = makeApp();
    const first = post(app, valid);
    await new Promise((resolve) => setImmediate(resolve));
    const second = await post(app, { ...valid, title: ' FACTURATION  électronique ' });
    assert.equal(second.status, 409);
    assert.equal(second.json.code, 'in-progress');
    release();
    assert.equal((await first).status, 201);
    assert.equal(calls.length, 1);
    // Verrou rendu : un nouveau clic passe.
    assert.equal((await post(makeApp(), valid)).status, 201);
  });

  it('plafond de lancements en vol : 429', async () => {
    const gate = new LaunchGate(0);
    const { status } = await post(makeApp({ gate }), valid);
    assert.equal(status, 429);
    assert.equal(calls.length, 0);
  });

  it('le résultat n’est pas attendu dans l’index des runs', async () => {
    const gate = new LaunchGate();
    const started = Date.now();
    await post(makeApp({ gate }), valid);
    assert.equal(gate.errors.size, 0);
    assert.ok(Date.now() - started < 1_500);
  });

  it('sans lanceur : 503', async () => {
    assert.equal((await post(makeApp({ launch: null }), valid)).status, 503);
  });
});

describe('POST /api/subjects : corps', () => {
  const bad = async (body: unknown, status = 400) => {
    const reply = await post(makeApp(), body);
    assert.equal(reply.status, status, JSON.stringify(reply.json));
    assert.equal(calls.length, 0);
    return reply.json.error as string;
  };

  it('champ inconnu : 400', async () => assert.match(await bad({ ...valid, notion: 'https://www.notion.so/x' }), /champ inconnu : notion/));
  it('corps non objet : 400', async () => { await bad([]); await bad('"x"'); await bad('pas du json'); });
  it('titre absent, vide, multi-ligne ou de 121 caractères : 400', async () => {
    await bad({ journeyId: 'produit' });
    await bad({ title: '   ', journeyId: 'produit' });
    await bad({ title: 'a\nb', journeyId: 'produit' });
    await bad({ title: 'a'.repeat(121), journeyId: 'produit' });
    await bad({ title: 'a\u0000b', journeyId: 'produit' });
  });
  it('titre de 120 caractères accepté', async () => {
    assert.equal((await post(makeApp(), { title: 'a'.repeat(120), journeyId: 'produit' })).status, 201);
  });
  it('journeyId absent ou hors motif : 400', async () => {
    await bad({ title: 'x' });
    await bad({ title: 'x', journeyId: '../etc' });
    await bad({ title: 'x', journeyId: 3 });
  });
  it('jira : pas une liste, clé mal formée, 21 clés : 400', async () => {
    await bad({ ...valid, jira: 'IDT-1' });
    await bad({ ...valid, jira: ['idt-1'] });
    await bad({ ...valid, jira: [3] });
    await bad({ ...valid, jira: Array.from({ length: 21 }, (_, n) => `IDT-${n + 1}`) });
  });
  it('documents : URL javascript:, avec identifiants, avec « | », champ inconnu, 51 liens : 400', async () => {
    await bad({ ...valid, documents: [{ url: 'javascript:alert(1)' }] });
    await bad({ ...valid, documents: [{ url: 'https://u:p@x.test/' }] });
    await bad({ ...valid, documents: [{ url: 'https://x.test/a|b' }] });
    await bad({ ...valid, documents: [{ url: 'https://x.test/', extra: 1 }] });
    await bad({ ...valid, documents: [{ title: 'a\nb', url: 'https://x.test/' }] });
    await bad({ ...valid, documents: Array.from({ length: 51 }, (_, n) => ({ url: `https://x.test/${n}` })) });
  });
  it('50 documents de 2 000 caractères (titre de 120) passent la limite du corps (C3)', async () => {
    const documents = Array.from({ length: 50 }, (_, n) => ({ title: 'T'.repeat(120), url: `https://x.test/${'a'.repeat(1900)}${String(n).padStart(2, '0')}` }));
    assert.ok(documents.every((doc) => doc.url.length <= 2000));
    const reply = await post(makeApp(), { ...valid, documents });
    assert.equal(reply.status, 201, JSON.stringify(reply.json));
  });
  it('corps de plus de 128 Ko : 413 avec le plafond dans le message', async () => {
    const reply = await post(makeApp(), { ...valid, documents: Array.from({ length: 50 }, (_, n) => ({ title: 'é'.repeat(120), url: `https://x.test/${'a'.repeat(2400)}${n}` })) });
    assert.equal(reply.status, 413);
    assert.match(reply.json.error, /128 Ko/);
    assert.equal(calls.length, 0);
  });
  it('sans application/json : 415 ; sans X-AgenticOS ou avec un Origin étranger : refusé par la garde', async () => {
    const app = makeApp();
    const body = JSON.stringify(valid);
    assert.equal((await app.request('/api/subjects', { method: 'POST', headers: { ...HOST, 'content-type': 'text/plain', 'x-agenticos': '1' }, body })).status, 415);
    assert.equal((await app.request('/api/subjects', { method: 'POST', headers: { ...HOST, 'content-type': 'application/json' }, body })).status, 403);
    assert.equal((await app.request('/api/subjects', { method: 'POST', headers: { ...POST_HEADERS, origin: 'http://evil.test' }, body })).status, 403);
    assert.equal((await app.request('/api/subjects', { method: 'POST', headers: { ...POST_HEADERS, host: 'evil.test' }, body })).status, 403);
    assert.equal(calls.length, 0);
  });
  it('un id « subjects » n’est pas capté par la route /api/subjects/:id', async () => {
    const res = await makeApp().request('/api/subjects', { method: 'GET', headers: HOST });
    assert.equal(res.status, 200);
  });
});

describe('vrai CLI : création locale', () => {
  const saved = { config: process.env.AGENTICOS_CONFIG, subjects: process.env.AGENTICOS_SUBJECTS_DIR };
  let scratch: string;
  let realDir: string;

  before(() => {
    scratch = mkdtempSync(path.join(tmpdir(), 'agenticos-subject-create-cli-'));
    realDir = path.join(scratch, 'sujets');
    writeFileSync(path.join(scratch, 'config.yaml'), '');
    process.env.AGENTICOS_CONFIG = path.join(scratch, 'config.yaml');
    process.env.AGENTICOS_SUBJECTS_DIR = realDir;
  });
  after(() => {
    for (const [name, value] of [['AGENTICOS_CONFIG', saved.config], ['AGENTICOS_SUBJECTS_DIR', saved.subjects]] as const) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    rmSync(scratch, { recursive: true, force: true });
  });

  it('crée le sujet (jira, documents, titre en « - »), un second du même titre prend -2, un emoji seul prend sujet-AAAAMMJJ', async () => {
    const index = { list: () => [], get: () => undefined, report: () => null, errors: () => [], epoch: 1, startedAt: 0 } as unknown as IndexReader;
    const app = createApp({
      index, marks: new MarksStore({ index: { ...index, setMarks: () => {} } as never }), search: new SearchIndex(), distDir: root, getPort: () => 1,
      registry: { actions: [], journeys }, registryFile: REGISTRY_FILE, launch: (request) => launchByCli(request),
      subjects: new SubjectIndex({ dir: realDir }), now: () => clock,
    });
    const body = { title: '-x | y', journeyId: 'produit', jira: ['IDT-7', 'MT-8'], documents: [{ title: 'A|B', url: 'https://x.test/d' }] };
    const first = await post(app, body);
    assert.equal(first.status, 201, JSON.stringify(first.json));
    assert.equal(first.json.id, 'x-y');
    const text = readFileSync(path.join(realDir, 'x-y', 'sujet.yaml'), 'utf8');
    assert.match(text, /^titre: -x \| y$/m);
    assert.match(text, /IDT-7/);
    assert.match(text, /MT-8/);
    assert.match(text, /A\|B/);
    assert.match(text, /https:\/\/x\.test\/d/);

    const second = await post(app, body);
    assert.equal(second.status, 201, JSON.stringify(second.json));
    assert.equal(second.json.id, 'x-y-2');

    const emoji = await post(app, { title: '🚀', journeyId: 'produit' });
    assert.equal(emoji.status, 201, JSON.stringify(emoji.json));
    assert.equal(emoji.json.id, 'sujet-20261127');
    assert.ok(existsSync(path.join(realDir, 'sujet-20261127', 'sujet.yaml')));

    const refused = await post(app, { title: 'Ok', journeyId: 'produit', documents: [{ url: 'ftp://x.test/' }] });
    assert.equal(refused.status, 400);
  });
});
