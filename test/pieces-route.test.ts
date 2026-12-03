/// <reference lib="dom" />
// Décisions sur les pièces proposées (#77, ADR-0053, D302 à D304) : POST /api/runs/:id/pieces, pieces dans le détail d'un
// run, pendingPieces et collect sur la fiche d'un sujet, groupe `pieces` de la file « À décider ». Application Hono sans
// réseau ; un double du launcher joue `sujet attach --url` (il écrit les `documents` comme lui) ; les runs sont des
// meta.json écrits à la main dans un dossier temporaire (AGENTICOS_RUNS_DIR). Jamais le vrai CLI ici.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, beforeEach, describe, it } from 'node:test';
import { loadRegistry } from '../src/registry/load.ts';
import type { Journey } from '../src/registry/schema.ts';
import { piecesFingerprint, pieceId } from '../src/runs/pieces.ts';
import type { Piece } from '../src/runs/pieces.ts';
import { normalizeMeta } from '../src/runs/store.ts';
import { createApp } from '../src/server/app.ts';
import type { IndexReader } from '../src/server/app.ts';
import { LaunchGate } from '../src/server/launch-gate.ts';
import { launchByCli } from '../src/server/launcher.ts';
import type { LaunchRequest, LaunchResult, Launcher } from '../src/server/launcher.ts';
import { MarksStore } from '../src/server/marks.ts';
import { decidePieces, loadPieceDecisions, PIECES_FILE } from '../src/server/pieces.ts';
import { SearchIndex } from '../src/server/search.ts';
import { SubjectIndex } from '../src/server/subjects.ts';
import { runMeta } from './fixtures/runs/setup.ts';

const HOST = { host: '127.0.0.1:1' };
const WRITE = { ...HOST, 'x-agenticos': '1', 'content-type': 'application/json' };
const ENV_NAMES = ['AGENTICOS_RUNS_DIR', 'AGENTICOS_SUBJECTS_DIR', 'AGENTICOS_STATE_DIR', 'AGENTICOS_LOCK_DIR'];
const savedEnv: Record<string, string | undefined> = {};

let root: string;
let runsDir: string;
let subjectsDir: string;
let registry: ReturnType<typeof loadRegistry>;
let runs: Record<string, any>[];
let calls: LaunchRequest[];
let launcher: Launcher;
let counter = 0;
const reportBodies = new Map<string, string>();

const journeys: Journey[] = [{
  id: 'produit', label: 'Produit', provider: 'AgentPO', source: { file: 'x.yaml', line: 1 },
  steps: [{ id: 'discovery', label: 'Discovery', after: [], params: {}, source: { file: 'x.yaml', line: 2 } }],
}];

function writeSubject(id: string, status = 'actif', documents: string[] = []): void {
  mkdirSync(path.join(subjectsDir, id), { recursive: true });
  const docs = documents.length === 0 ? [] : ['documents:', ...documents.map((url) => `  - { url: "${url}" }`)];
  writeFileSync(path.join(subjectsDir, id, 'sujet.yaml'), [`titre: Sujet ${id}`, 'parcours: produit', `statut: ${status}`, 'createdAt: 2026-11-24T10:00:00.000Z', ...docs].join('\n') + '\n', 'utf8');
}
const subjectDocs = (id: string): string[] => [...readFileSync(path.join(subjectsDir, id, 'sujet.yaml'), 'utf8').matchAll(/url: "([^"]+)"/g)].map((m) => m[1]);

const mkPiece = (subject: string, url: string, extra: Partial<Piece> = {}): Piece => ({
  id: pieceId(subject, url), subject, title: `Titre ${url.slice(-6)}`, url, source: 'SharePoint', reason: null, ...extra,
});
const A = mkPiece('refonte', 'https://sharepoint.example/aaaaaa');
const B = mkPiece('refonte', 'https://sharepoint.example/bbbbbb');
const C = mkPiece('pointage', 'https://sharepoint.example/cccccc');
const stamp = (minute: number) => new Date(Date.UTC(2026, 11, 3, 10, minute, 0)).toISOString();

/** Écrit un run final et l'ajoute à l'index factice. `provides: null` : action ordinaire. */
function writeRun(pieces: Piece[] | null, options: { provides?: string | null; minute?: number; status?: string; piecesError?: string | null } = {}): string {
  const id = `20261203-1${String(++counter).padStart(5, '0')}-collecte-${String(counter).padStart(4, '0')}`;
  const provides = options.provides === undefined ? 'pieces' : options.provides;
  const action = {
    id: 'collecte', label: 'Collecte', provider: 'Fixture', runner: 'claude', cwd: root, params: [], timeoutMs: 60_000, allowedTools: ['Read'], outputs: [],
    source: { file: 'test', line: 1 }, prompt: 'Cherche.', ...(provides !== null && { provides }),
  };
  mkdirSync(path.join(runsDir, id));
  const raw = runMeta(id, {
    runner: 'claude', actionId: 'collecte', action, status: options.status ?? 'OK', cause: null, createdAt: stamp(options.minute ?? 1), startedAt: stamp(options.minute ?? 1),
    endedAt: stamp(options.minute ?? 1), durationMs: 1_000, pid: null, sessionId: null,
    ...(pieces !== null && { pieces, piecesError: options.piecesError ?? null }),
  });
  writeFileSync(path.join(runsDir, id, 'meta.json'), JSON.stringify(raw));
  const meta = normalizeMeta(raw)!;
  runs.push({ folder: id, hasTranscript: false, transcriptSize: null, metaStat: { mtimeMs: 1, size: 1 }, marksStat: null, reportCache: null, marks: { readAt: null }, meta });
  return id;
}
const decisionsPath = (id: string) => path.join(runsDir, id, PIECES_FILE);

function makeApp(options: { gate?: LaunchGate; launch?: Launcher | null; subjects?: Pick<SubjectIndex, 'current'> } = {}) {
  const index = {
    list: () => runs, get: (id: string) => runs.find((run) => run.folder === id), report: (id: string) => (reportBodies.has(id) ? { frontmatter: {}, body: reportBodies.get(id) } : null), errors: () => [], epoch: 1, startedAt: 0,
  } as unknown as IndexReader;
  const marks = new MarksStore({ index: { ...index, setMarks: () => {} } as never });
  const launch = options.launch === null ? undefined : (options.launch ?? ((request: LaunchRequest) => launcher(request)));
  return createApp({
    index, marks, search: new SearchIndex(), distDir: root, getPort: () => 1,
    registry: { actions: registry.actions, journeys }, registryFile: path.join(root, 'actions.yaml'),
    ...(launch !== undefined && { launch }),
    ...(options.gate !== undefined && { gate: options.gate }),
    subjects: options.subjects ?? new SubjectIndex({ dir: subjectsDir }),
  });
}
type TestApp = ReturnType<typeof makeApp>;

const send = async (app: TestApp, target: string, init: { method?: string; headers?: Record<string, string>; body?: string } = {}) => {
  const res = await app.request(target, { method: init.method ?? 'GET', headers: init.headers ?? HOST, ...(init.body !== undefined && { body: init.body }) });
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* texte */ }
  return { status: res.status, json, text };
};
const decide = (app: TestApp, runId: string, body: unknown, headers: Record<string, string> = WRITE) =>
  send(app, `/api/runs/${runId}/pieces`, { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) });
const detail = async (app: TestApp, runId: string) => (await send(app, `/api/runs/${runId}`)).json;
const fp = (...pieces: Piece[]) => piecesFingerprint(pieces);

/** Double de `sujet attach --url` : ajoute l'URL aux documents du sujet, comme le CLI. */
function attachCli(request: LaunchRequest): LaunchResult {
  if (request.command !== 'subject-attach' || request.url === undefined) return { ok: true, id: 'autre' };
  const file = path.join(subjectsDir, request.subjectId, 'sujet.yaml');
  const text = readFileSync(file, 'utf8');
  const docs = subjectDocs(request.subjectId);
  writeSubject(request.subjectId, /statut: clos/.test(text) ? 'clos' : 'actif', [...docs, request.url]);
  return { ok: true, id: request.url };
}

before(() => {
  for (const name of ENV_NAMES) savedEnv[name] = process.env[name];
  root = mkdtempSync(path.join(tmpdir(), 'agenticos-pieces-route-'));
  runsDir = path.join(root, 'runs');
  subjectsDir = path.join(root, 'sujets');
  for (const dir of [runsDir, subjectsDir, path.join(root, 'state')]) mkdirSync(dir, { recursive: true });
  Object.assign(process.env, {
    AGENTICOS_RUNS_DIR: runsDir, AGENTICOS_SUBJECTS_DIR: subjectsDir, AGENTICOS_STATE_DIR: path.join(root, 'state'), AGENTICOS_LOCK_DIR: path.join(root, 'verrou'),
  });
  writeFileSync(path.join(root, 'actions.yaml'), [
    'actions:', '  - id: collecte', '    label: Collecte', '    runner: claude', `    cwd: ${JSON.stringify(root)}`, '    prompt: Cherche.', '    fournit: pieces', '',
  ].join('\n'));
  registry = loadRegistry(path.join(root, 'actions.yaml'));
  assert.deepEqual(registry.errors, []);
});
after(() => {
  for (const name of ENV_NAMES) {
    if (savedEnv[name] === undefined) delete process.env[name];
    else process.env[name] = savedEnv[name];
  }
  rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});
beforeEach(() => {
  runs = [];
  calls = [];
  reportBodies.clear();
  rmSync(runsDir, { recursive: true, force: true });
  mkdirSync(runsDir);
  for (const name of ['refonte', 'pointage']) rmSync(path.join(subjectsDir, name), { recursive: true, force: true });
  writeSubject('refonte');
  writeSubject('pointage');
  launcher = async (request) => {
    calls.push(request);
    return attachCli(request);
  };
});

describe('POST /api/runs/:id/pieces : nominal', () => {
  it('joint les pièces cochées une à une par sujet attach --url, écarte les autres, écrit pieces.json', async () => {
    const id = writeRun([A, B, C]);
    // Le double mesure le chevauchement : le CLI ne doit jamais tourner deux fois en même temps (séquentiel).
    let active = 0;
    let overlap = 0;
    launcher = async (request) => {
      calls.push(request);
      active++;
      overlap = Math.max(overlap, active);
      await new Promise((resolve) => setTimeout(resolve, 15));
      active--;
      return attachCli(request);
    };
    const app = makeApp();
    const { status, json } = await decide(app, id, { fingerprint: fp(A, B, C), joindre: [A.id, C.id], ecarter: [B.id] });
    assert.equal(status, 200, JSON.stringify(json));
    const byId = Object.fromEntries((json.results as { id: string; outcome: string }[]).map((r) => [r.id, r.outcome]));
    assert.deepEqual(byId, { [A.id]: 'ajoutee', [C.id]: 'ajoutee', [B.id]: 'ecartee' });
    assert.equal(overlap, 1, 'lancements séquentiels');
    assert.deepEqual(calls.map((call) => (call as { command: string }).command), ['subject-attach', 'subject-attach']);
    assert.deepEqual(calls.map((call) => { const r = call as { subjectId: string; url: string; title: string }; return [r.subjectId, r.url, r.title]; }), [
      ['refonte', A.url, A.title], ['pointage', C.url, C.title],
    ]);
    assert.deepEqual(subjectDocs('refonte'), [A.url]);
    const file = JSON.parse(readFileSync(decisionsPath(id), 'utf8'));
    assert.equal(file.schemaVersion, 1);
    assert.deepEqual(Object.fromEntries(Object.entries(file.decisions).map(([k, v]) => [k, (v as { outcome: string }).outcome])), { [A.id]: 'ajoutee', [B.id]: 'ecartee', [C.id]: 'ajoutee' });
    assert.match((file.decisions[A.id] as { at: string }).at, /^\d{4}-\d\d-\d\dT/);
    assert.equal(Object.hasOwn(file, 'lastError'), false);
  });

  it('le détail du run expose les pièces, leur état et l’empreinte', async () => {
    const id = writeRun([A, B, C]);
    const app = makeApp();
    const before = (await detail(app, id)).pieces;
    assert.equal(before.fingerprint, fp(A, B, C));
    assert.deepEqual(before.pending, { pieces: 3, subjects: 2 });
    assert.deepEqual(before.items.map((item: any) => [item.id, item.state, item.subject.id, item.subject.title]), [
      [A.id, 'a-trancher', 'refonte', 'Sujet refonte'], [B.id, 'a-trancher', 'refonte', 'Sujet refonte'], [C.id, 'a-trancher', 'pointage', 'Sujet pointage'],
    ]);
    await decide(app, id, { fingerprint: fp(A, B, C), joindre: [A.id], ecarter: [B.id] });
    const after = (await detail(app, id)).pieces;
    assert.deepEqual(after.items.map((item: any) => item.state), ['ajoutee', 'ecartee', 'a-trancher']);
    assert.deepEqual(after.pending, { pieces: 1, subjects: 1 });
  });

  it('le compte rendu d’un run fournit: pieces ne montre pas le bloc brut ; un autre run garde le sien ; report.md reste intact', async () => {
    const fence = String.fromCharCode(96).repeat(3);
    const body = `# Collecte\n\nDeux liens trouvés.\n\n${fence}pieces\n[{"sujet":"refonte","titre":"CDC","url":"https://sharepoint.example/aaaaaa","source":"SharePoint"}]\n${fence}\n\nFin.`;
    const collecte = writeRun([A]);
    const ordinaire = writeRun(null, { provides: null });
    reportBodies.set(collecte, body);
    reportBodies.set(ordinaire, body);
    const app = makeApp();
    const shown = (await detail(app, collecte)).report.body as string;
    assert.ok(!shown.includes('pieces'), shown);
    assert.ok(!shown.includes('sharepoint.example'), shown);
    assert.match(shown, /Deux liens trouvés\./);
    assert.match(shown, /Fin\./);
    const kept = (await detail(app, ordinaire)).report.body as string;
    assert.ok(kept.includes(fence + 'pieces'), 'un run sans le rôle pieces garde son compte rendu tel quel');
  });

  it('un run ordinaire : pieces null dans le détail', async () => {
    const id = writeRun(null, { provides: null });
    assert.equal((await detail(makeApp(), id)).pieces, null);
  });

  it('tout écarter (joindre vide) : aucun lancement', async () => {
    const id = writeRun([A, B]);
    const { status, json } = await decide(makeApp(), id, { fingerprint: fp(A, B), joindre: [], ecarter: [A.id, B.id] });
    assert.equal(status, 200);
    assert.deepEqual(json.results.map((r: any) => r.outcome), ['ecartee', 'ecartee']);
    assert.equal(calls.length, 0);
  });
});

describe('POST /api/runs/:id/pieces : refus', () => {
  it('empreinte changée : 409 pieces-changed, rien n’est lancé ni écrit', async () => {
    const id = writeRun([A, B]);
    const { status, json } = await decide(makeApp(), id, { fingerprint: fp(A), joindre: [A.id], ecarter: [] });
    assert.equal(status, 409);
    assert.equal(json.code, 'pieces-changed');
    assert.equal(calls.length, 0);
    assert.equal(loadPieceDecisions(id)?.decisions && Object.keys(loadPieceDecisions(id)!.decisions).length, 0);
  });

  it('ids inconnus, hors motif, en double ou dans les deux listes : 422, rien n’est lancé', async () => {
    const id = writeRun([A, B]);
    const app = makeApp();
    const base = { fingerprint: fp(A, B) };
    const unknown = await decide(app, id, { ...base, joindre: ['0123456789abcdef'], ecarter: [] });
    assert.deepEqual([unknown.status, unknown.json.code], [422, 'unknown-piece']);
    const shape = await decide(app, id, { ...base, joindre: [], ecarter: ['../../etc'] });
    assert.deepEqual([shape.status, shape.json.code], [422, 'unknown-piece']);
    const twice = await decide(app, id, { ...base, joindre: [A.id, A.id], ecarter: [] });
    assert.deepEqual([twice.status, twice.json.code], [422, 'duplicate']);
    const both = await decide(app, id, { ...base, joindre: [A.id], ecarter: [A.id] });
    assert.deepEqual([both.status, both.json.code], [422, 'duplicate']);
    assert.equal(calls.length, 0);
  });

  it('double décision : une pièce déjà tranchée est refusée en 422, sans second lancement', async () => {
    const id = writeRun([A, B]);
    const app = makeApp();
    const first = await decide(app, id, { fingerprint: fp(A, B), joindre: [A.id], ecarter: [] });
    assert.equal(first.status, 200);
    const again = await decide(app, id, { fingerprint: fp(A, B), joindre: [A.id], ecarter: [] });
    assert.deepEqual([again.status, again.json.code], [422, 'already-decided']);
    const ecartee = await decide(app, id, { fingerprint: fp(A, B), joindre: [], ecarter: [A.id, B.id] });
    assert.deepEqual([ecartee.status, ecartee.json.code], [422, 'already-decided']);
    assert.equal(calls.length, 1);
    const left = await decide(app, id, { fingerprint: fp(A, B), joindre: [], ecarter: [B.id] });
    assert.equal(left.status, 200, 'la pièce restante se tranche encore');
  });

  it('sujet clos au moment du geste : refusee, reste à trancher avec son message ; les autres pièces passent', async () => {
    const id = writeRun([A, C]);
    const app = makeApp();
    writeSubject('pointage', 'clos');
    const { status, json } = await decide(app, id, { fingerprint: fp(A, C), joindre: [A.id, C.id], ecarter: [] });
    assert.equal(status, 200);
    const byId = Object.fromEntries((json.results as any[]).map((r) => [r.id, r]));
    assert.equal(byId[A.id].outcome, 'ajoutee');
    assert.equal(byId[C.id].outcome, 'refusee');
    assert.match(byId[C.id].message, /Sujet clos : pointage/);
    assert.equal(calls.length, 1, 'aucun lancement pour la pièce refusée');
    const view = (await detail(app, id)).pieces;
    const item = view.items.find((i: any) => i.id === C.id);
    assert.equal(item.state, 'a-trancher');
    assert.match(item.message, /Sujet clos/);
    assert.deepEqual(view.pending, { pieces: 1, subjects: 1 });
  });

  it('sujet supprimé entre l’affichage et le geste : refusee, aucun lancement', async () => {
    const id = writeRun([A, B]);
    const app = makeApp();
    rmSync(path.join(subjectsDir, 'refonte'), { recursive: true, force: true });
    const { json } = await decide(app, id, { fingerprint: fp(A, B), joindre: [A.id, B.id], ecarter: [] });
    assert.deepEqual(json.results.map((r: any) => r.outcome), ['refusee', 'refusee']);
    assert.match(json.results[0].message, /Sujet introuvable : refonte/);
    assert.equal(calls.length, 0);
  });

  it('refus du CLI (code 2) : refusee avec la raison, reste à trancher ; verrou (503) : message « réessayer »', async () => {
    const id = writeRun([A, B]);
    const app = makeApp();
    launcher = async (request) => {
      calls.push(request);
      return (request as { url?: string }).url === A.url
        ? { ok: false, status: 422, error: 'Ajout impossible : 50 documents au plus', code: 'cli-refused', reason: '50 documents au plus' }
        : { ok: false, status: 503, error: 'le CLI a échoué' };
    };
    const { status, json } = await decide(app, id, { fingerprint: fp(A, B), joindre: [A.id, B.id], ecarter: [] });
    assert.equal(status, 200);
    assert.deepEqual(json.results, [
      { id: A.id, outcome: 'refusee', message: '50 documents au plus' },
      { id: B.id, outcome: 'refusee', message: 'Le CLI n’a pas pu ajouter le lien : réessayer dans un instant.' },
    ]);
    const file = JSON.parse(readFileSync(decisionsPath(id), 'utf8'));
    assert.deepEqual(file.decisions, {});
    assert.equal(file.lastError[A.id], '50 documents au plus');
    // Nouvelle tentative : le CLI répond, la pièce passe et son message disparaît.
    launcher = async (request) => { calls.push(request); return attachCli(request); };
    const retry = await decide(app, id, { fingerprint: fp(A, B), joindre: [A.id], ecarter: [B.id] });
    assert.equal(retry.json.results.find((r: any) => r.id === A.id).outcome, 'ajoutee');
    const after = JSON.parse(readFileSync(decisionsPath(id), 'utf8'));
    assert.equal(Object.hasOwn(after.lastError ?? {}, A.id), false);
    assert.equal(Object.hasOwn(after.lastError ?? {}, B.id), false);
  });

  it('porte pleine : 429 sans rien écrire quand rien n’a pu partir ; écarter seul passe quand même', async () => {
    const id = writeRun([A, B]);
    const app = makeApp({ gate: new LaunchGate(0) });
    const full = await decide(app, id, { fingerprint: fp(A, B), joindre: [A.id], ecarter: [] });
    assert.equal(full.status, 429);
    assert.equal(calls.length, 0);
    const mixed = await decide(app, id, { fingerprint: fp(A, B), joindre: [A.id], ecarter: [B.id] });
    assert.equal(mixed.status, 200);
    assert.deepEqual(Object.fromEntries(mixed.json.results.map((r: any) => [r.id, r.outcome])), { [B.id]: 'ecartee', [A.id]: 'refusee' });
    assert.match(mixed.json.results.find((r: any) => r.id === A.id).message, /Trop de lancements/);
  });

  it('corps : champ inconnu, types, listes trop longues, vide : 400 ; 8 Ko : 413 ; pas du JSON : 415 ; run introuvable : 404', async () => {
    const id = writeRun([A]);
    const app = makeApp();
    const good = { fingerprint: fp(A), joindre: [], ecarter: [A.id] };
    assert.equal((await decide(app, id, { ...good, extra: 1 })).status, 400);
    assert.equal((await decide(app, id, { ...good, fingerprint: 1 })).status, 400);
    assert.equal((await decide(app, id, { ...good, joindre: 'x' })).status, 400);
    assert.equal((await decide(app, id, { ...good, ecarter: Array.from({ length: 51 }, (_, n) => String(n)) })).status, 400);
    assert.equal((await decide(app, id, { fingerprint: fp(A), joindre: [], ecarter: [] })).status, 400);
    assert.equal((await decide(app, id, '[1]')).status, 400);
    assert.equal((await decide(app, id, `{"fingerprint":"${'x'.repeat(9000)}","joindre":[],"ecarter":[]}`)).status, 413);
    assert.equal((await decide(app, id, JSON.stringify(good), { ...WRITE, 'content-type': 'text/plain' })).status, 415);
    assert.equal((await decide(app, '20261203-999999-inconnu-0001', good)).status, 404);
  });

  it('un run qui ne propose rien (action ordinaire, ou bloc absent) : 409 no-pieces', async () => {
    const ordinary = writeRun(null, { provides: null });
    const empty = writeRun(null);
    const app = makeApp();
    for (const id of [ordinary, empty]) {
      const { status, json } = await decide(app, id, { fingerprint: 'x', joindre: [], ecarter: ['0123456789abcdef'] });
      assert.deepEqual([status, json.code], [409, 'no-pieces']);
    }
  });

  it('pieces.json illisible : 503, jamais écrasé', async () => {
    const id = writeRun([A]);
    writeFileSync(decisionsPath(id), '{ pas du json');
    const { status } = await decide(makeApp(), id, { fingerprint: fp(A), joindre: [], ecarter: [A.id] });
    assert.equal(status, 503);
    assert.equal(readFileSync(decisionsPath(id), 'utf8'), '{ pas du json');
    assert.equal(calls.length, 0);
  });

  it('sans lanceur : 503', async () => {
    const id = writeRun([A]);
    const { status } = await decide(makeApp({ launch: null }), id, { fingerprint: fp(A), joindre: [], ecarter: [A.id] });
    assert.equal(status, 503);
  });
});

describe('POST /api/runs/:id/pieces : un seul tri à la fois par run', () => {
  it('deux POST concurrents, le lanceur bloqué : le second reçoit 409 busy avec un motif propre aux pièces, le premier aboutit', async () => {
    const id = writeRun([A, B]);
    let release!: () => void;
    const blocked = new Promise<void>((resolve) => { release = resolve; });
    let started!: () => void;
    const reached = new Promise<void>((resolve) => { started = resolve; });
    launcher = async (request) => {
      calls.push(request);
      started();
      await blocked;
      return attachCli(request);
    };
    const app = makeApp();
    const first = decide(app, id, { fingerprint: fp(A, B), joindre: [A.id], ecarter: [B.id] });
    await reached;
    const second = await decide(app, id, { fingerprint: fp(A, B), joindre: [A.id], ecarter: [B.id] });
    assert.equal(second.status, 409);
    assert.equal(second.json.code, 'busy');
    assert.match(second.json.reason, /un tri de pièces de ce run est déjà en cours/);
    assert.doesNotMatch(second.json.reason, /envoi|réponse/);
    assert.equal(calls.length, 1, 'un seul lancement : le second POST n’a rien lancé');
    release();
    const done = await first;
    assert.equal(done.status, 200, JSON.stringify(done.json));
    // Libéré en fin de requête : un nouveau tri du même run n’est plus « busy » (ici : pièces déjà tranchées, 422).
    const third = await decide(app, id, { fingerprint: fp(A, B), joindre: [A.id], ecarter: [B.id] });
    assert.equal(third.status, 422);
  });
});

describe('POST /api/runs/:id/pieces : sujets indisponibles', () => {
  it('l’instantané des sujets disparaît en cours de requête : 503 { error: sujets indisponibles }, rien n’est lancé ni écrit', async () => {
    // La garde d'écriture et la route lisent l'instantané à des moments différents : on le retire à chaque rang d'appel
    // jusqu'à toucher celui de la route (le « ! » d'avant plantait en 500).
    const seen = new Set<string>();
    for (let drop = 1; drop <= 12; drop++) {
      const id = writeRun([A]);
      const real = new SubjectIndex({ dir: subjectsDir });
      let reads = 0;
      const app = makeApp({ subjects: { current: () => (++reads === drop ? (null as never) : real.current()) } });
      const { status, json } = await decide(app, id, { fingerprint: fp(A), joindre: [], ecarter: [A.id] });
      assert.notEqual(status, 500, `rang ${drop}`);
      seen.add(`${status} ${json?.error}`);
    }
    assert.ok(seen.has('503 sujets indisponibles'), [...seen].join(' | '));
    assert.equal(calls.length, 0, 'ecarter seul ne lance rien');
  });
});

describe('POST /api/runs/:id/pieces : garde', () => {
  it('sans X-AgenticOS, depuis une autre origine ou en cross-site : refusé avant la route, rien n’est lancé', async () => {
    const id = writeRun([A]);
    const app = makeApp();
    const body = { fingerprint: fp(A), joindre: [A.id], ecarter: [] };
    const noHeader = await decide(app, id, body, { ...HOST, 'content-type': 'application/json' });
    assert.equal(noHeader.status, 403);
    const foreign = await decide(app, id, body, { ...WRITE, origin: 'https://evil.example' });
    assert.equal(foreign.status, 403);
    const crossSite = await decide(app, id, body, { ...WRITE, 'sec-fetch-site': 'cross-site' });
    assert.equal(crossSite.status, 403);
    const wrongHost = await decide(app, id, body, { ...WRITE, host: 'evil.example' });
    assert.equal(wrongHost.status, 403);
    assert.equal(calls.length, 0);
    assert.equal(loadPieceDecisions(id)?.decisions && Object.keys(loadPieceDecisions(id)!.decisions).length, 0);
  });
});

describe('decidePieces : revalidation à l’instant du geste', () => {
  it('une URL déjà jointe aux documents relus : refusee sans lancement ; URL à identifiants : refusee', async () => {
    const id = writeRun([A]);
    writeSubject('refonte', 'actif', [A.url]);
    const launched: unknown[] = [];
    const attach = async (request: unknown) => { launched.push(request); return { busy: false as const, result: { ok: true as const, id: 'x' } }; };
    const results = await decidePieces(id, [A], { schemaVersion: 1, decisions: {} }, [A.id], [], { attach, dir: subjectsDir, now: () => new Date(0) });
    assert.deepEqual(results, [{ id: A.id, outcome: 'refusee', message: 'URL déjà jointe à ce sujet' }]);
    const withCredentials = { ...A, url: 'https://user:secret@example.test/x', id: pieceId('refonte', 'https://user:secret@example.test/x') };
    writeSubject('refonte');
    const refused = await decidePieces(id, [withCredentials], { schemaVersion: 1, decisions: {} }, [withCredentials.id], [], { attach, dir: subjectsDir, now: () => new Date(0) });
    assert.equal(refused?.[0].outcome, 'refusee');
    assert.equal(launched.length, 0);
  });
});

describe('GET /api/subjects/:id : pendingPieces et collect', () => {
  it('les pièces à trancher du sujet, plus récent d’abord, une seule fois par pièce, avec run et empreinte ; collect = action du rôle', async () => {
    const older = writeRun([A, B, C], { minute: 1 });
    const newer = writeRun([A, mkPiece('refonte', 'https://sharepoint.example/dddddd')], { minute: 5 });
    const app = makeApp();
    const { status, json } = await send(app, '/api/subjects/refonte');
    assert.equal(status, 200, JSON.stringify(json).slice(0, 300));
    assert.deepEqual(json.collect, { actionId: 'collecte' });
    const pending = json.pendingPieces as any[];
    assert.deepEqual(pending.map((p) => [p.id === A.id ? 'A' : p.id === B.id ? 'B' : 'D', p.runId]), [['A', newer], ['D', newer], ['B', older]]);
    assert.equal(pending[0].runCreatedAt, stamp(5));
    assert.equal(pending[0].fingerprint, fp(A, mkPiece('refonte', 'https://sharepoint.example/dddddd')));
    assert.equal(pending[2].fingerprint, fp(A, B, C));
    assert.equal(Object.hasOwn(pending[0], 'subject'), false);
    assert.deepEqual(Object.keys(pending[0]).sort(), ['fingerprint', 'id', 'reason', 'runCreatedAt', 'runId', 'source', 'title', 'url']);
    // La pièce C appartient à l'autre sujet.
    assert.equal(pending.some((p) => p.id === C.id), false);
  });

  it('une pièce tranchée ou déjà jointe n’y figure plus ; l’autre sujet garde les siennes ; les ids de ce sujet seuls se décident', async () => {
    const id = writeRun([A, B, C]);
    const app = makeApp();
    await decide(app, id, { fingerprint: fp(A, B, C), joindre: [], ecarter: [A.id] });
    writeSubject('refonte', 'actif', [B.url]);
    const refonte = (await send(app, '/api/subjects/refonte')).json;
    assert.deepEqual(refonte.pendingPieces, []);
    const pointage = (await send(app, '/api/subjects/pointage')).json;
    assert.deepEqual(pointage.pendingPieces.map((p: any) => p.id), [C.id]);
    // La fiche envoie les ids de son sujet : les autres pièces du run restent à trancher.
    const { json } = await decide(app, id, { fingerprint: fp(A, B, C), joindre: [C.id], ecarter: [] });
    assert.deepEqual(json.results, [{ id: C.id, outcome: 'ajoutee' }]);
  });

  it('20 pièces au plus', async () => {
    const many = Array.from({ length: 10 }, (_, n) => mkPiece('refonte', `https://sharepoint.example/m${n}`));
    const more = Array.from({ length: 10 }, (_, n) => mkPiece('refonte', `https://sharepoint.example/n${n}`));
    const extra = [mkPiece('refonte', 'https://sharepoint.example/zz')];
    writeRun(many, { minute: 1 });
    writeRun(more, { minute: 2 });
    writeRun(extra, { minute: 3 });
    const { json } = await send(makeApp(), '/api/subjects/refonte');
    assert.equal(json.pendingPieces.length, 20);
  });

  it('collect null sans action du rôle', async () => {
    const app = createApp({
      index: { list: () => [], get: () => undefined, report: (id: string) => (reportBodies.has(id) ? { frontmatter: {}, body: reportBodies.get(id) } : null), errors: () => [], epoch: 1, startedAt: 0 } as unknown as IndexReader,
      marks: new MarksStore({ index: { list: () => [], setMarks: () => {} } as never }), search: new SearchIndex(), distDir: root, getPort: () => 1,
      registry: { actions: [], journeys }, subjects: new SubjectIndex({ dir: subjectsDir }),
    });
    const { json } = await send(app as unknown as TestApp, '/api/subjects/refonte');
    assert.equal(json.collect, null);
    assert.deepEqual(json.pendingPieces, []);
  });
});

describe('GET /api/decide : groupe pieces', () => {
  it('un run avec des pièces à trancher entre après la recette, avec les nombres ; il sort quand tout est tranché', async () => {
    const id = writeRun([A, B, C]);
    const empty = writeRun([]);
    const app = makeApp();
    const queue = (await send(app, '/api/decide')).json;
    const item = queue.items.find((entry: any) => entry.run.id === id);
    assert.equal(item.kind, 'pieces');
    assert.deepEqual(item.pieces, { total: 3, subjects: 2 });
    assert.equal(item.subject, null);
    assert.equal(queue.byKind.pieces >= 1, true);
    assert.equal(queue.items.some((entry: any) => entry.run.id === empty), false, 'aucune pièce : pas dans la file');
    await decide(app, id, { fingerprint: fp(A, B, C), joindre: [], ecarter: [A.id, B.id] });
    const partial = (await send(app, '/api/decide')).json.items.find((entry: any) => entry.run.id === id);
    assert.deepEqual(partial.pieces, { total: 1, subjects: 1 });
    await decide(app, id, { fingerprint: fp(A, B, C), joindre: [], ecarter: [C.id] });
    const done = (await send(app, '/api/decide')).json;
    assert.equal(done.items.some((entry: any) => entry.run.id === id), false);
  });

  it('l’ordre des groupes place pieces après recette', async () => {
    const { DECIDE_ORDER } = await import('../src/server/decide.ts');
    assert.deepEqual(DECIDE_ORDER, ['question', 'proposition', 'revision', 'recette', 'pieces', 'brouillon']);
  });
});

describe('POST /api/runs/:id/pieces : par le vrai CLI (sujet attach --url)', () => {
  it('la pièce jointe arrive dans sujet.yaml (écrit par le CLI seul), le même lien d’un autre run se lit déjà ajouté', async () => {
    const config = path.join(root, 'config.yaml');
    writeFileSync(config, '{}\n');
    const saved = process.env.AGENTICOS_CONFIG;
    process.env.AGENTICOS_CONFIG = config;
    try {
      const id = writeRun([A, B]);
      const app = makeApp({ launch: (request) => launchByCli(request) });
      const { status, json } = await decide(app, id, { fingerprint: fp(A, B), joindre: [A.id], ecarter: [B.id] });
      assert.equal(status, 200, JSON.stringify(json));
      assert.deepEqual(Object.fromEntries(json.results.map((r: any) => [r.id, r.outcome])), { [A.id]: 'ajoutee', [B.id]: 'ecartee' });
      const yaml = readFileSync(path.join(subjectsDir, 'refonte', 'sujet.yaml'), 'utf8');
      assert.ok(yaml.includes(A.url), yaml);
      assert.ok(yaml.includes(A.title), 'le titre de la pièce devient le titre du lien');
      // Même lien proposé par un autre run, ajouté entre-temps : l'URL est déjà jointe, la pièce se lit ajoutée sans geste.
      const other = writeRun([A], { minute: 9 });
      const view = (await detail(app, other)).pieces;
      assert.equal(view.items[0].state, 'ajoutee');
    } finally {
      if (saved === undefined) delete process.env.AGENTICOS_CONFIG; else process.env.AGENTICOS_CONFIG = saved;
    }
  });
});
