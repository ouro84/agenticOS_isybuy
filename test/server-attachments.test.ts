// Pièces jointes d'un sujet côté serveur (#76, lot S, ADR-0044) : dépôt en flux, ajout de lien, ouverture, affichage et
// aperçu des pièces, dossier pj/, groupe `pj` du détail. Application Hono sans réseau ; un double du launcher joue le CLI
// (il lit le dépôt temporaire pendant le lancement). Le test n'écrit dans `sujets/` que pour préparer ses sujets et ses pièces.

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, beforeEach, describe, it } from 'node:test';
import type { Journey } from '../src/registry/schema.ts';
import { createApp } from '../src/server/app.ts';
import type { IndexReader } from '../src/server/app.ts';
import { cleanupDeposits, pjAccessOf, resolvePj } from '../src/server/attachments.ts';
import { LaunchGate } from '../src/server/launch-gate.ts';
import type { LaunchRequest, LaunchResult, Launcher } from '../src/server/launcher.ts';
import { MarksStore } from '../src/server/marks.ts';
import { SearchIndex } from '../src/server/search.ts';
import { SubjectIndex } from '../src/server/subjects.ts';

const MAX = 25 * 1024 * 1024;
const HOST = { host: '127.0.0.1:1' };
const BIN = { ...HOST, 'x-agenticos': '1', 'content-type': 'application/octet-stream' };
const JSON_POST = { ...HOST, 'x-agenticos': '1', 'content-type': 'application/json' };

let root: string;
let subjectsDir: string;
let depositDir: string;
let calls: LaunchRequest[];
let deposits: { existed: boolean; content: string }[];
let launcher: Launcher;
let revealed: string[];
let revealEnv: (Record<string, string> | undefined)[];
let opened: string[];

const journeys: Journey[] = [{
  id: 'produit', label: 'Produit', provider: 'AgentPO', source: { file: 'x.yaml', line: 1 },
  steps: [{ id: 'discovery', label: 'Discovery', after: [], params: {}, source: { file: 'x.yaml', line: 2 } }],
}];

function writeSubject(id: string, status = 'actif'): void {
  mkdirSync(path.join(subjectsDir, id), { recursive: true });
  writeFileSync(path.join(subjectsDir, id, 'sujet.yaml'), [`titre: Sujet ${id}`, 'parcours: produit', `statut: ${status}`, 'createdAt: 2026-11-24T10:00:00.000Z'].join('\n') + '\n', 'utf8');
}
const pjFile = (id: string, name: string, content: string | Buffer = 'x'): string => {
  const dir = path.join(subjectsDir, id, 'pj');
  mkdirSync(dir, { recursive: true });
  const target = path.join(dir, name);
  writeFileSync(target, content);
  return target;
};

function makeApp(options: { gate?: LaunchGate; launch?: Launcher | null } = {}) {
  const index = { list: () => [], get: () => undefined, report: () => null, errors: () => [], epoch: 1, startedAt: 0 } as unknown as IndexReader;
  const marks = new MarksStore({ index: { ...index, setMarks: () => {} } as never });
  const launch = options.launch === null ? undefined : (options.launch ?? ((request: LaunchRequest) => launcher(request)));
  return createApp({
    index, marks, search: new SearchIndex(), distDir: root, getPort: () => 1,
    registry: { actions: [], journeys }, registryFile: path.join(root, 'actions.yaml'),
    ...(launch !== undefined && { launch }),
    ...(options.gate !== undefined && { gate: options.gate }),
    subjects: new SubjectIndex({ dir: subjectsDir }),
    depositDir,
    openFile: (file) => { opened.push(file); },
    revealFile: (file, env) => { revealed.push(file); revealEnv.push(env); },
  });
}
type TestApp = ReturnType<typeof makeApp>;

/** Corps binaire accepté par `Request` (un `Buffer` ne l'est pas pour le typage). */
const bytes = (body: Buffer | string): BodyInit => (typeof body === 'string' ? body : new Uint8Array(body));
const upload = async (app: TestApp, id: string, query: string, body: Buffer | string, headers: Record<string, string> = BIN) => {
  const res = await app.request(`/api/subjects/${id}/attachments${query}`, { method: 'POST', headers: { 'content-length': String(Buffer.byteLength(body)), ...headers }, body: bytes(body) });
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* texte */ }
  return { status: res.status, json, text };
};
const send = async (app: TestApp, target: string, init: { method?: string; headers?: Record<string, string>; body?: string } = {}) => {
  const res = await app.request(target, { method: init.method ?? 'GET', headers: init.headers ?? HOST, ...(init.body !== undefined && { body: init.body }) });
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* texte */ }
  return { status: res.status, json, text };
};
const postJson = (app: TestApp, target: string, body: unknown) => send(app, target, { method: 'POST', headers: JSON_POST, body: typeof body === 'string' ? body : JSON.stringify(body) });
const leftovers = () => (existsSync(depositDir) ? readdirSync(depositDir) : []);

before(() => {
  root = mkdtempSync(path.join(tmpdir(), 'agenticos-attach-'));
  subjectsDir = path.join(root, 'sujets');
  depositDir = path.join(root, 'state', 'depots');
  mkdirSync(subjectsDir);
});
after(() => rmSync(root, { recursive: true, force: true }));
beforeEach(() => {
  calls = [];
  deposits = [];
  revealed = [];
  revealEnv = [];
  opened = [];
  rmSync(depositDir, { recursive: true, force: true });
  for (const name of readdirSync(subjectsDir)) rmSync(path.join(subjectsDir, name), { recursive: true, force: true });
  writeSubject('refonte');
  launcher = async (request) => {
    calls.push(request);
    const file = (request as { file?: string }).file;
    if (file !== undefined) deposits.push({ existed: existsSync(file), content: existsSync(file) ? readFileSync(file, 'utf8') : '' });
    return { ok: true, id: (request as { name?: string }).name ?? 'x' };
  };
});

describe('POST /api/subjects/:id/attachments : dépôt', () => {
  it('201 { name } ; le CLI reçoit le dépôt sous <stateDir>\\depots, le nom du client en --nom ; dépôt supprimé après', async () => {
    const { status, json } = await upload(makeApp(), 'refonte', '?nom=' + encodeURIComponent('rapport final.pdf'), 'contenu');
    assert.equal(status, 201);
    assert.deepEqual(json, { name: 'rapport final.pdf' });
    assert.equal(calls.length, 1);
    const request = calls[0] as { command: string; subjectId: string; file: string; name: string };
    assert.equal(request.command, 'subject-attach');
    assert.equal(request.subjectId, 'refonte');
    assert.equal(request.name, 'rapport final.pdf');
    assert.equal(path.dirname(request.file), depositDir);
    assert.match(path.basename(request.file), /^[0-9a-f-]{36}\.part$/);
    assert.deepEqual(deposits, [{ existed: true, content: 'contenu' }]);
    assert.deepEqual(leftovers(), []);
    assert.equal(existsSync(path.join(subjectsDir, 'refonte', 'pj')), false, 'le serveur n\'écrit rien dans sujets/');
  });

  it('un chemin envoyé par le client n\'atteint jamais le launcher : le nom hostile reste dans --nom seulement', async () => {
    await upload(makeApp(), 'refonte', '?nom=' + encodeURIComponent('..\\..\\evil.pdf'), 'x');
    const request = calls[0] as { file: string; name: string };
    assert.equal(request.name, '..\\..\\evil.pdf');
    assert.equal(path.dirname(request.file), depositDir);
  });

  it('413 sur Content-Length au-dessus de 25 Mo, sans lecture ni lancement', async () => {
    const res = await makeApp().request('/api/subjects/refonte/attachments?nom=a.pdf', {
      method: 'POST', headers: { ...BIN, 'content-length': String(MAX + 1) }, body: 'petit',
    });
    assert.equal(res.status, 413);
    assert.equal(calls.length, 0);
    assert.deepEqual(leftovers(), []);
  });

  it('413 quand le flux dépasse la taille déclarée ; dépôt retiré, aucun lancement', async () => {
    const res = await makeApp().request('/api/subjects/refonte/attachments?nom=a.pdf', {
      method: 'POST', headers: { ...BIN, 'content-length': '5' }, body: bytes(Buffer.alloc(40, 1)),
    });
    assert.equal(res.status, 413);
    assert.equal(calls.length, 0);
    assert.deepEqual(leftovers(), []);
  });

  it('413 à 25 Mo + 1 octet réellement envoyés (taille déclarée juste), dépôt retiré', async () => {
    const size = MAX + 1;
    const res = await makeApp().request('/api/subjects/refonte/attachments?nom=gros.pdf', {
      method: 'POST', headers: { ...BIN, 'content-length': String(size) }, body: bytes(Buffer.alloc(size, 1)),
    });
    assert.equal(res.status, 413);
    assert.equal(calls.length, 0);
    assert.deepEqual(leftovers(), []);
  });

  it('accepte exactement 25 Mo', async () => {
    const { status } = await upload(makeApp(), 'refonte', '?nom=pile.bin', Buffer.alloc(MAX, 2));
    assert.equal(status, 201);
    assert.deepEqual(leftovers(), []);
  });

  it('400 quand le flux est plus court que Content-Length ; dépôt retiré', async () => {
    const res = await makeApp().request('/api/subjects/refonte/attachments?nom=a.pdf', {
      method: 'POST', headers: { ...BIN, 'content-length': '50' }, body: bytes(Buffer.alloc(10, 1)),
    });
    assert.equal(res.status, 400);
    assert.equal(calls.length, 0);
    assert.deepEqual(leftovers(), []);
  });

  it('411 sans Content-Length', async () => {
    const res = await makeApp().request('/api/subjects/refonte/attachments?nom=a.pdf', { method: 'POST', headers: BIN, body: 'x' });
    assert.equal(res.status, 411);
    assert.equal(calls.length, 0);
  });

  it('400 sans nom ou avec un nom vide', async () => {
    assert.equal((await upload(makeApp(), 'refonte', '', 'x')).status, 400);
    assert.equal((await upload(makeApp(), 'refonte', '?nom=', 'x')).status, 400);
    assert.equal((await upload(makeApp(), 'refonte', '?nom=a%00b.pdf', 'x')).status, 400);
    assert.equal(calls.length, 0);
  });

  it('404 sujet inconnu ou id hors motif, sans lire le corps', async () => {
    assert.equal((await upload(makeApp(), 'inconnu', '?nom=a.pdf', 'x')).status, 404);
    assert.equal((await upload(makeApp(), 'A..B', '?nom=a.pdf', 'x')).status, 404);
    assert.equal(calls.length, 0);
  });

  it('422 pour un sujet clos, sans lancement', async () => {
    writeSubject('ferme', 'clos');
    const { status } = await upload(makeApp(), 'ferme', '?nom=a.pdf', 'x');
    assert.equal(status, 422);
    assert.equal(calls.length, 0);
  });

  it('422 avant de lire le corps : extension de la liste noire ou nom refusé, sans dépôt ni lancement', async () => {
    const app = makeApp();
    for (const nom of ['setup.EXE', 'macro.xll', 'dossier\\x.ps1', 'a.txt‮.exe', '  . ']) {
      const { status, json } = await upload(app, 'refonte', '?nom=' + encodeURIComponent(nom), 'x');
      assert.equal(status, 422, nom);
      assert.match(json.error, /^Ajout impossible : /);
    }
    assert.equal(calls.length, 0);
    assert.equal(existsSync(depositDir), false, 'aucun dépôt temporaire créé');
  });

  it('429 au-delà de 4 dépôts en cours, avant de lire le corps ; les 4 premiers aboutissent', async () => {
    let release: () => void = () => {};
    const blocked = new Promise<void>((resolve) => { release = resolve; });
    launcher = async (request) => {
      calls.push(request);
      await blocked;
      return { ok: true, id: (request as { name?: string }).name ?? 'x' };
    };
    const app = makeApp({ gate: new LaunchGate(100) });
    const first = [1, 2, 3, 4].map((n) => upload(app, 'refonte', `?nom=f${n}.pdf`, 'x'));
    await new Promise((resolve) => setTimeout(resolve, 100));
    const fifth = await upload(app, 'refonte', '?nom=f5.pdf', 'x');
    assert.equal(fifth.status, 429);
    assert.equal(calls.length, 4);
    release();
    assert.deepEqual((await Promise.all(first)).map((result) => result.status), [201, 201, 201, 201]);
    assert.equal((await upload(app, 'refonte', '?nom=f6.pdf', 'x')).status, 201, 'le compteur redescend');
    assert.deepEqual(leftovers(), []);
  });

  it('Windows : le dépôt porte la marque Internet (Zone.Identifier, ZoneId=3, CRLF) quand le CLI le lit', { skip: process.platform !== 'win32' && 'Windows seulement' }, async () => {
    let stream: string | null = null;
    launcher = async (request) => {
      calls.push(request);
      try { stream = readFileSync(`${(request as { file: string }).file}:Zone.Identifier`, 'utf8'); } catch { stream = null; }
      return { ok: true, id: 'x' };
    };
    assert.equal((await upload(makeApp(), 'refonte', '?nom=a.pdf', 'contenu')).status, 201);
    assert.equal(stream, '[ZoneTransfer]\r\nZoneId=3\r\n');
  });

  it('422 avec le message du CLI (type refusé) ; dépôt retiré', async () => {
    launcher = async (request) => {
      calls.push(request);
      return { ok: false, status: 422, error: 'Ajout impossible : type de fichier refusé (.exe)', code: 'cli-refused', reason: 'type de fichier refusé (.exe)' } satisfies LaunchResult;
    };
    const { status, json } = await upload(makeApp(), 'refonte', '?nom=a.exe', 'MZ');
    assert.equal(status, 422);
    assert.equal(json.error, 'Ajout impossible : type de fichier refusé (.exe)');
    assert.equal(json.reason, 'type de fichier refusé (.exe)');
    assert.deepEqual(leftovers(), []);
  });

  it('503 quand le CLI échoue (verrou), dépôt retiré', async () => {
    launcher = async () => ({ ok: false, status: 503, error: 'le CLI a échoué' });
    const { status } = await upload(makeApp(), 'refonte', '?nom=a.pdf', 'x');
    assert.equal(status, 503);
    assert.deepEqual(leftovers(), []);
  });

  it('503 sans lanceur', async () => {
    assert.equal((await upload(makeApp({ launch: null }), 'refonte', '?nom=a.pdf', 'x')).status, 503);
  });

  it('429 au-delà du plafond de lancements en vol ; dépôt retiré', async () => {
    const { status } = await upload(makeApp({ gate: new LaunchGate(0) }), 'refonte', '?nom=a.pdf', 'x');
    assert.equal(status, 429);
    assert.equal(calls.length, 0);
    assert.deepEqual(leftovers(), []);
  });

  it('garde : Sec-Fetch-Site cross-site → 403, sans X-AgenticOS → 403, Origin étrangère → 403 ; rien n\'est reçu', async () => {
    const app = makeApp();
    for (const headers of [
      { ...BIN, 'sec-fetch-site': 'cross-site' },
      { ...BIN, 'sec-fetch-site': 'same-site' },
      { ...HOST, 'content-type': 'application/octet-stream' },
      { ...BIN, origin: 'http://evil.example' },
    ]) {
      const { status } = await upload(app, 'refonte', '?nom=a.pdf', 'x', headers);
      assert.equal(status, 403, JSON.stringify(headers));
    }
    assert.equal(calls.length, 0);
    assert.deepEqual(leftovers(), []);
  });

  it('cleanupDeposits retire les .part de plus de 24 h, garde les récents et le reste', () => {
    mkdirSync(depositDir, { recursive: true });
    const old = path.join(depositDir, 'vieux.part');
    const recent = path.join(depositDir, 'recent.part');
    const other = path.join(depositDir, 'autre.txt');
    for (const file of [old, recent, other]) writeFileSync(file, 'x');
    const removed = cleanupDeposits(depositDir, Date.now() + 23 * 3600_000, 24 * 3600_000);
    assert.equal(removed, 0, 'tous les fichiers ont moins de 24 h');
    assert.equal(cleanupDeposits(depositDir, Date.now() + 25 * 3600_000), 2);
    assert.ok(existsSync(other));
    assert.equal(cleanupDeposits(path.join(root, 'absent')), 0);
  });
});

describe('POST /api/subjects/:id/links : lien', () => {
  it('201 { ok } ; lance subject-attach --url avec le titre rogné', async () => {
    const { status, json } = await postJson(makeApp(), '/api/subjects/refonte/links', { titre: '  Maquette  ', url: 'https://x.test/a' });
    assert.equal(status, 201);
    assert.deepEqual(json, { ok: true });
    assert.deepEqual(calls, [{ command: 'subject-attach', subjectId: 'refonte', url: 'https://x.test/a', title: 'Maquette' }]);
  });

  it('titre absent ou null : pas de titre transmis', async () => {
    await postJson(makeApp(), '/api/subjects/refonte/links', { url: 'https://x.test/a' });
    await postJson(makeApp(), '/api/subjects/refonte/links', { titre: null, url: 'https://x.test/b' });
    assert.deepEqual(calls.map((call) => Object.keys(call)), [['command', 'subjectId', 'url'], ['command', 'subjectId', 'url']]);
  });

  it('champ inconnu → 400 ; url absente → 400 ; JSON invalide → 400 ; mauvais type → 415', async () => {
    assert.equal((await postJson(makeApp(), '/api/subjects/refonte/links', { url: 'https://x.test', extra: 1 })).status, 400);
    assert.equal((await postJson(makeApp(), '/api/subjects/refonte/links', { titre: 'x' })).status, 400);
    assert.equal((await postJson(makeApp(), '/api/subjects/refonte/links', '{oups')).status, 400);
    const res = await send(makeApp(), '/api/subjects/refonte/links', { method: 'POST', headers: { ...HOST, 'x-agenticos': '1', 'content-type': 'text/plain' }, body: '{}' });
    assert.equal(res.status, 415);
    assert.equal(calls.length, 0);
  });

  it('corps de plus de 8 Ko → 413', async () => {
    const { status } = await postJson(makeApp(), '/api/subjects/refonte/links', { url: 'https://x.test/' + 'a'.repeat(9000) });
    assert.equal(status, 413);
    assert.equal(calls.length, 0);
  });

  it('422 avec le message du CLI ; 404 sujet inconnu', async () => {
    launcher = async () => ({ ok: false, status: 422, error: 'Ajout impossible : lien déjà présent', code: 'cli-refused', reason: 'lien déjà présent' });
    const refused = await postJson(makeApp(), '/api/subjects/refonte/links', { url: 'https://x.test/a' });
    assert.equal(refused.status, 422);
    assert.equal(refused.json.error, 'Ajout impossible : lien déjà présent');
    assert.equal((await postJson(makeApp(), '/api/subjects/inconnu/links', { url: 'https://x.test/a' })).status, 404);
  });

  it('403 sans X-AgenticOS', async () => {
    const { status } = await send(makeApp(), '/api/subjects/refonte/links', { method: 'POST', headers: { ...HOST, 'content-type': 'application/json' }, body: '{"url":"https://x.test"}' });
    assert.equal(status, 403);
  });
});

describe('pièces de pj/ : open, reveal, preview, dossier', () => {
  it('open et reveal d\'un fichier listé : 202, chemin réel sous pj/', async () => {
    const file = pjFile('refonte', 'notes.md', '# Titre');
    const app = makeApp();
    assert.equal((await postJson(app, '/api/subjects/refonte/pj/open', { name: 'notes.md' })).status, 202);
    assert.equal((await postJson(app, '/api/subjects/refonte/pj/reveal', { name: 'notes.md' })).status, 202);
    assert.equal(opened.length, 1);
    assert.equal(path.dirname(opened[0]).toLowerCase(), path.dirname(file).toLowerCase());
    assert.equal(revealed.length, 1);
  });

  it('nom absent du listing, nom avec séparateur ou traversée : 404 unknown, rien d\'ouvert', async () => {
    pjFile('refonte', 'notes.md');
    writeFileSync(path.join(subjectsDir, 'refonte', 'secret.md'), 'x');
    const app = makeApp();
    for (const name of ['absent.md', '..\\secret.md', '../secret.md', 'sous\\notes.md', 'C:\\Windows\\win.ini', '', 'NOTES.MD.', 12]) {
      const res = await postJson(app, '/api/subjects/refonte/pj/open', { name });
      assert.equal(res.status, 404, String(name));
      assert.equal(res.json.code, 'unknown');
    }
    assert.deepEqual(opened, []);
  });

  it('extension hors liste blanche (.mp4) : listée, mais open et reveal → 403 extension', async () => {
    pjFile('refonte', 'demo.mp4');
    const app = makeApp();
    for (const route of ['open', 'reveal']) {
      const res = await postJson(app, `/api/subjects/refonte/pj/${route}`, { name: 'demo.mp4' });
      assert.equal(res.status, 403);
      assert.equal(res.json.reason, 'extension');
    }
    assert.deepEqual(opened.concat(revealed), []);
  });

  it('.html : ouverture refusée (open-blocked), révélation permise', async () => {
    pjFile('refonte', 'page.html', '<p>x</p>');
    const app = makeApp();
    const open = await postJson(app, '/api/subjects/refonte/pj/open', { name: 'page.html' });
    assert.equal(open.status, 403);
    assert.deepEqual(open.json, { error: 'open-blocked', reason: 'html' });
    assert.equal((await postJson(app, '/api/subjects/refonte/pj/reveal', { name: 'page.html' })).status, 202);
    assert.deepEqual(opened, []);
    assert.equal(revealed.length, 1);
  });

  it('corps : champ inconnu → 400 ; sans ouvreur → 503', async () => {
    pjFile('refonte', 'notes.md');
    assert.equal((await postJson(makeApp(), '/api/subjects/refonte/pj/open', { name: 'notes.md', path: 'x' })).status, 400);
    const index = { list: () => [], get: () => undefined, report: () => null, errors: () => [], epoch: 1, startedAt: 0 } as unknown as IndexReader;
    const bare = createApp({
      index, marks: new MarksStore({ index: { ...index, setMarks: () => {} } as never }), search: new SearchIndex(), distDir: root, getPort: () => 1,
      registry: { actions: [], journeys }, subjects: new SubjectIndex({ dir: subjectsDir }),
    });
    assert.equal((await postJson(bare, '/api/subjects/refonte/pj/open', { name: 'notes.md' })).status, 503);
  });

  it('403 sans X-AgenticOS', async () => {
    pjFile('refonte', 'notes.md');
    const { status } = await send(makeApp(), '/api/subjects/refonte/pj/open', { method: 'POST', headers: { ...HOST, 'content-type': 'application/json' }, body: '{"name":"notes.md"}' });
    assert.equal(status, 403);
    assert.deepEqual(opened, []);
  });

  it('preview d\'un .md : 200 avec le texte, sans BOM, sans chemin', async () => {
    pjFile('refonte', 'notes.md', Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('# Bonjour')]));
    const { status, json, text } = await send(makeApp(), '/api/subjects/refonte/pj/preview?nom=notes.md');
    assert.equal(status, 200);
    assert.equal(json.name, 'notes.md');
    assert.equal(json.kind, 'markdown');
    assert.equal(json.content, '# Bonjour');
    assert.equal(json.subjectId, 'refonte');
    assert.ok(!text.includes(subjectsDir));
  });

  it('preview : > 1 Mo → 413 ; .pdf → 415 no-preview ; UTF-8 invalide → 415 not-text ; inconnu → 404 ; .mp4 → 403', async () => {
    pjFile('refonte', 'gros.txt', Buffer.alloc(1_048_577, 97));
    pjFile('refonte', 'doc.pdf', '%PDF');
    pjFile('refonte', 'bin.txt', Buffer.from([0xff, 0xfe, 0x41]));
    pjFile('refonte', 'demo.mp4');
    const app = makeApp();
    assert.equal((await send(app, '/api/subjects/refonte/pj/preview?nom=gros.txt')).status, 413);
    assert.equal((await send(app, '/api/subjects/refonte/pj/preview?nom=doc.pdf')).json.code, 'no-preview');
    assert.equal((await send(app, '/api/subjects/refonte/pj/preview?nom=bin.txt')).json.code, 'not-text');
    assert.equal((await send(app, '/api/subjects/refonte/pj/preview?nom=absent.md')).status, 404);
    assert.equal((await send(app, '/api/subjects/refonte/pj/preview?nom=' + encodeURIComponent('..\\sujet.yaml'))).status, 404);
    assert.equal((await send(app, '/api/subjects/refonte/pj/preview?nom=demo.mp4')).status, 403);
    assert.equal((await send(app, '/api/subjects/refonte/pj/preview')).status, 404);
  });

  it('folder/reveal : 404 sans dossier pj/, 202 avec — le chemin vient de l\'id et de subjectsDir', async () => {
    const app = makeApp();
    const none = await send(app, '/api/subjects/refonte/pj/folder/reveal', { method: 'POST', headers: { ...HOST, 'x-agenticos': '1' } });
    assert.equal(none.status, 404);
    pjFile('refonte', 'a.md');
    const ok = await send(app, '/api/subjects/refonte/pj/folder/reveal', { method: 'POST', headers: { ...HOST, 'x-agenticos': '1' } });
    assert.equal(ok.status, 202);
    assert.deepEqual(revealed, [path.join(subjectsDir, 'refonte', 'pj')]);
    assert.deepEqual(revealEnv, [{ AGENTICOS_REVEAL_ROOT: subjectsDir }], 'la racine des sujets vient du serveur, jamais du client');
    assert.equal((await send(app, '/api/subjects/inconnu/pj/folder/reveal', { method: 'POST', headers: { ...HOST, 'x-agenticos': '1' } })).status, 404);
  });

  it('folder/reveal : 403 sans X-AgenticOS', async () => {
    pjFile('refonte', 'a.md');
    assert.equal((await send(makeApp(), '/api/subjects/refonte/pj/folder/reveal', { method: 'POST', headers: HOST })).status, 403);
    assert.deepEqual(revealed, []);
  });
});

describe('resolvePj et pjAccessOf : ensemble des noms listés', () => {
  it('avec `listed` : le dossier est lu une fois par l appelant ; sans `listed` : le listing du dossier fait foi', () => {
    pjFile('refonte', 'vrai.md');
    const ghost = new Set(['fantome.md']);
    assert.deepEqual(resolvePj('refonte', 'fantome.md', subjectsDir, undefined, ghost), { ok: false, reason: 'absent' });
    assert.deepEqual(resolvePj('refonte', 'vrai.md', subjectsDir, undefined, ghost), { ok: false, reason: 'unknown' });
    assert.deepEqual(resolvePj('refonte', 'fantome.md', subjectsDir), { ok: false, reason: 'unknown' });
    const listed = new Set(['vrai.md']);
    const resolved = resolvePj('refonte', 'vrai.md', subjectsDir, undefined, listed);
    assert.ok(resolved.ok);
    assert.deepEqual(pjAccessOf('refonte', 'vrai.md', subjectsDir, undefined, listed), { preview: true, open: true, reveal: true, reason: null });
    assert.equal(pjAccessOf('refonte', 'autre.md', subjectsDir, undefined, listed).reason, 'unknown');
  });
});

describe('GET /api/subjects/:id : groupe pj', () => {
  it('nom avec caractère invisible : jamais listé, avertissement à part', async () => {
    pjFile('refonte', `a${String.fromCharCode(0x200b)}b.md`);
    pjFile('refonte', 'ok.md');
    const { json } = await send(makeApp(), '/api/subjects/refonte');
    assert.deepEqual(json.documents.groups[0].documents.map((doc: any) => doc.id), ['pj:ok.md']);
    assert.deepEqual(json.documents.warnings, ['1 fichier de pj ignoré : nom avec caractère invisible']);
  });

  it('groupe pj en tête, liens puis fichiers ; attachments writable et folderExists', async () => {
    mkdirSync(path.join(subjectsDir, 'refonte'), { recursive: true });
    writeFileSync(path.join(subjectsDir, 'refonte', 'sujet.yaml'), [
      'titre: Refonte', 'parcours: produit', 'statut: actif', 'createdAt: 2026-11-24T10:00:00.000Z', 'documents:', '  - url: https://x.test/a', '    titre: Figma',
    ].join('\n') + '\n', 'utf8');
    pjFile('refonte', 'cdc.pdf', 'pdf');
    pjFile('refonte', 'demo.mp4', 'v');
    const { status, json } = await send(makeApp(), '/api/subjects/refonte');
    assert.equal(status, 200);
    const docs = json.documents;
    assert.equal(docs.groups[0].kind, 'pj');
    assert.equal(docs.groups[0].label, 'Pièces jointes');
    assert.deepEqual(docs.groups[0].documents.map((doc: any) => doc.id).sort(), ['lien:0', 'pj:cdc.pdf', 'pj:demo.mp4']);
    assert.deepEqual(docs.groups[0].documents.slice(0, 1).map((doc: any) => doc.source), ['lien']);
    const mp4 = docs.groups[0].documents.find((doc: any) => doc.id === 'pj:demo.mp4');
    assert.equal(mp4.access.reason, 'extension');
    assert.equal(mp4.access.open, false);
    const pdf = docs.groups[0].documents.find((doc: any) => doc.id === 'pj:cdc.pdf');
    assert.deepEqual(pdf.access, { preview: false, open: true, reveal: true, reason: null });
    assert.equal(pdf.size, 3);
    assert.deepEqual(docs.attachments, { maxBytes: MAX, writable: true, folderExists: true });
    assert.equal(JSON.stringify(json).includes(subjectsDir.replaceAll('\\', '\\\\')), false, 'aucun chemin absolu dans la réponse');
  });

  it('sujet clos : writable faux ; sans pj/ : folderExists faux, groupe absent', async () => {
    writeSubject('ferme', 'clos');
    const { json } = await send(makeApp(), '/api/subjects/ferme');
    assert.deepEqual(json.documents.attachments, { maxBytes: MAX, writable: false, folderExists: false });
    assert.deepEqual(json.documents.groups, []);
  });

  it('entrées ignorées (sous-dossier, .part) : avertissement sans nom ; jamais listées', async () => {
    pjFile('refonte', 'ok.md');
    mkdirSync(path.join(subjectsDir, 'refonte', 'pj', 'sous-dossier'));
    pjFile('refonte', '.abc.part', 'x');
    const { json } = await send(makeApp(), '/api/subjects/refonte');
    assert.deepEqual(json.documents.groups[0].documents.map((doc: any) => doc.id), ['pj:ok.md']);
    assert.ok(json.documents.warnings.includes('2 entrées de pj ignorées'));
  });
});
