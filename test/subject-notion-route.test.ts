// Cycle Notion d'un sujet côté serveur (#38, lot F, ADR-0037) : `notionLink` et `notionItem` du détail, POST
// /api/subjects/:id/notion/propose et /notion/link, et D162 (la to-do voit comme suivi l'item qu'un sujet à l'état
// a-rattacher attend). Runs écrits à la main dans un index factice ; un double du launcher joue le CLI (il écrit la ligne
// `notion` de sujet.yaml comme `sujet lier`). Le test n'écrit dans `sujets/` que par ce double.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, beforeEach, describe, it } from 'node:test';
import { loadRegistry } from '../src/registry/load.ts';
import type { Journey } from '../src/registry/schema.ts';
import { createApp } from '../src/server/app.ts';
import type { IndexReader } from '../src/server/app.ts';
import { LaunchGate } from '../src/server/launch-gate.ts';
import type { LaunchRequest, LaunchResult, Launcher } from '../src/server/launcher.ts';
import { MarksStore } from '../src/server/marks.ts';
import { SearchIndex } from '../src/server/search.ts';
import { SubjectIndex } from '../src/server/subjects.ts';
import { TodoService } from '../src/server/todo.ts';

let root: string;
let subjectsDir: string;
let registryFile: string;
let registry: ReturnType<typeof loadRegistry>;
let calls: LaunchRequest[];
let runs: any[];
let reports: Record<string, string>;
let todoItems: { title: string; url: string; status: string | null; horizon: string | null; jiraUrl: null; jiraKey: null }[];
let launcher: Launcher;
let withAction: boolean;
let runsRoot: string;
const savedRunsDir = process.env.AGENTICOS_RUNS_DIR;
let noJiraRegistry: ReturnType<typeof loadRegistry>;
let useNoJira: boolean;

/** Transcript fabriqué d'un run : une création de page dont le résultat cite `urls`. */
function writeCreatedPages(runId: string, ...urls: string[]): void {
  mkdirSync(path.join(runsRoot, runId), { recursive: true });
  const lines = [
    { stream: 'claude', event: { type: 'assistant', message: { content: [{ type: 'tool_use', id: 'tu1', name: 'mcp__claude_ai_Notion__notion-create-pages', input: {} }] } } },
    { stream: 'claude', event: { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'tu1', content: JSON.stringify({ pages: urls.map((url) => ({ url })) }) }] } } },
  ];
  writeFileSync(path.join(runsRoot, runId, 'transcript.jsonl'), lines.map((line) => JSON.stringify(line)).join('\n') + '\n');
}

const HOST = { host: '127.0.0.1:1' };
const POST_HEADERS = { ...HOST, 'content-type': 'application/json', 'x-agenticos': '1' };
const PAGE_A = 'https://www.notion.so/Facturation-0123456789abcdef0123456789abcdef';
const PAGE_B = 'https://www.notion.so/Paiement-fedcba9876543210fedcba9876543210';
const JIRA_BASE = 'https://jira.example.com/browse/';

const journeys: Journey[] = [{
  id: 'produit', label: 'Sujet produit', provider: 'AgentPO', source: { file: 'x.yaml', line: 1 },
  steps: [{ id: 'discovery', label: 'Discovery', after: [], params: {}, source: { file: 'x.yaml', line: 2 } }],
}];
const todoAction = { id: 'notion-todo', label: 'To-do Notion', runner: 'claude', provider: 'AgentPO', provides: 'todo', params: [] };

function writeSubject(id: string, extra: string[] = [], status = 'actif'): void {
  mkdirSync(path.join(subjectsDir, id), { recursive: true });
  writeFileSync(path.join(subjectsDir, id, 'sujet.yaml'), [`titre: Sujet ${id}`, 'parcours: produit', `statut: ${status}`, 'createdAt: 2026-11-24T10:00:00.000Z', ...extra].join('\n') + '\n', 'utf8');
}
const yamlOf = (id: string) => readFileSync(path.join(subjectsDir, id, 'sujet.yaml'), 'utf8');

let seq = 0;
function addRun(id: string, subjectId: string | null, status: string, extra: { parent?: string; authorized?: boolean; refusedAt?: string; at?: string; actionId?: string } = {}) {
  seq++;
  const createdAt = extra.at ?? `2026-11-26T10:${String(seq % 60).padStart(2, '0')}:00.000Z`;
  runs.push({
    folder: id, hasTranscript: false, transcriptSize: null, metaStat: { mtimeMs: 1, size: 1 }, marksStat: null, reportCache: null, marks: { readAt: null },
    ...(extra.refusedAt !== undefined && { decision: { outcome: 'refused', at: extra.refusedAt } }),
    meta: {
      schemaVersion: 1, id, actionId: extra.actionId ?? 'proposer', provider: 'notion-sujets', runner: 'claude', status, cause: null, params: {},
      ...(subjectId !== null && { subjectId }),
      createdAt, startedAt: createdAt, endedAt: status === 'EN_COURS' ? null : createdAt, durationMs: null, costUsd: null, sessionId: null,
      parentRunId: extra.parent ?? null,
      ...(extra.authorized && { authorization: { allowed: [1], refused: [], tools: ['mcp__claude_ai_Notion__notion-create-pages'], at: createdAt } }),
      action: { label: 'Proposer' },
    },
  });
}

/** Double du CLI `sujet lier` : écrit la ligne notion comme lui, refuse un lien déjà posé. */
const fakeLinkCli = (request: LaunchRequest): LaunchResult => {
  if (request.command !== 'subject-link') return { ok: true, id: 'run-lance' };
  const file = path.join(subjectsDir, request.subjectId, 'sujet.yaml');
  const text = readFileSync(file, 'utf8');
  writeFileSync(file, `${text.replace(/\n?$/, '\n')}notion: ${request.notion}\n`, 'utf8');
  return { ok: true, id: request.subjectId };
};

function makeApp(options: { gate?: LaunchGate; todo?: TodoService } = {}) {
  const index = {
    list: () => runs, get: (id: string) => runs.find((run) => run.folder === id), report: (id: string) => (id in reports ? { frontmatter: {}, body: reports[id] } : null),
    errors: () => [], epoch: 1, startedAt: 0,
  } as unknown as IndexReader;
  const marks = new MarksStore({ index: { ...index, setMarks: () => {} } as never });
  const actions = withAction ? (useNoJira ? noJiraRegistry : registry).actions : [];
  const todo = options.todo ?? {
    view: () => ({ available: true, items: todoItems.map((item) => ({ ...item, subjectId: null })) }),
    refresh: async () => ({ status: 200, body: {} }), follow: async () => ({ status: 200, body: {} }),
  };
  return {
    index,
    app: createApp({
      index, marks, search: new SearchIndex(), distDir: root, getPort: () => 1,
      registry: { actions, journeys }, registryFile, launch: (request) => launcher(request),
      subjects: new SubjectIndex({ dir: subjectsDir }), jiraBrowseUrl: JIRA_BASE, todo: todo as never,
      ...(options.gate !== undefined && { gate: options.gate }),
    }),
  };
}
type TestApp = ReturnType<typeof makeApp>['app'];

const detail = async (app: TestApp, id: string) => {
  const res = await app.request(`/api/subjects/${id}`, { headers: HOST });
  return { status: res.status, json: (await res.json()) as any };
};
const post = async (app: TestApp, url: string, body: unknown = {}, headers: Record<string, string> = POST_HEADERS) => {
  const res = await app.request(url, { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) });
  return { status: res.status, json: (await res.json()) as any };
};
const propose = (app: TestApp, id: string, body: unknown = {}) => post(app, `/api/subjects/${id}/notion/propose`, body);
const link = (app: TestApp, id: string, url: unknown) => post(app, `/api/subjects/${id}/notion/link`, { url });

before(() => {
  root = mkdtempSync(path.join(tmpdir(), 'agenticos-subject-notion-'));
  subjectsDir = path.join(root, 'sujets');
  mkdirSync(subjectsDir);
  registryFile = path.join(root, 'actions.yaml');
  writeFileSync(registryFile, [
    'actions:',
    '  - id: proposer',
    '    label: Proposer dans Notion',
    '    runner: claude',
    '    fournit: proposition-notion',
    '    model: haiku',
    '    prompt: "{{titre}} {{jira}}"',
    '    params:',
    '      - { name: titre, type: text, required: true }',
    '      - { name: jira, type: text }',
    '    allowedTools: [mcp__claude_ai_Notion__notion-fetch]',
    '    proposable_tools: [mcp__claude_ai_Notion__notion-create-pages]',
  ].join('\n'), 'utf8');
  registry = loadRegistry(registryFile);
  assert.deepEqual(registry.errors, []);
  // Transcripts fabriqués (S1) : lus par run, sous AGENTICOS_RUNS_DIR.
  runsRoot = path.join(root, 'runs');
  mkdirSync(runsRoot);
  process.env.AGENTICOS_RUNS_DIR = runsRoot;
  const noJiraFile = path.join(root, 'sans-jira.yaml');
  writeFileSync(noJiraFile, [
    'actions:',
    '  - id: proposer',
    '    label: Proposer dans Notion',
    '    runner: claude',
    '    fournit: proposition-notion',
    '    prompt: "{{titre}}"',
    '    params:',
    '      - { name: titre, type: text, required: true }',
  ].join('\n'), 'utf8');
  noJiraRegistry = loadRegistry(noJiraFile);
  assert.deepEqual(noJiraRegistry.errors, []);
});
after(() => {
  if (savedRunsDir === undefined) delete process.env.AGENTICOS_RUNS_DIR;
  else process.env.AGENTICOS_RUNS_DIR = savedRunsDir;
  rmSync(root, { recursive: true, force: true });
});
beforeEach(() => {
  rmSync(runsRoot, { recursive: true, force: true });
  mkdirSync(runsRoot);
  useNoJira = false;
  for (const name of ['actif', 'clos', 'lie', 'jira', 'cr', 'echec', 'dd']) rmSync(path.join(subjectsDir, name), { recursive: true, force: true });
  calls = [];
  runs = [];
  reports = {};
  todoItems = [];
  seq = 0;
  withAction = true;
  launcher = async (request) => { calls.push(request); return fakeLinkCli(request); };
});

describe('GET /api/subjects/:id : notionLink et notionItem', () => {
  it('aucun run : proposable, notionItem null', async () => {
    writeSubject('actif');
    const { json } = await detail(makeApp().app, 'actif');
    assert.deepEqual(json.notionLink, { kind: 'proposable', refusedAt: null, failedRunId: null });
    assert.equal(json.notionItem, null);
  });

  it('racine EN_COURS : en-cours ; A_VALIDER : a-decider ; refusée : proposable avec refusedAt', async () => {
    writeSubject('actif');
    addRun('r1', 'actif', 'EN_COURS');
    assert.deepEqual((await detail(makeApp().app, 'actif')).json.notionLink, { kind: 'en-cours', runId: 'r1' });
    runs = [];
    addRun('r1', 'actif', 'A_VALIDER');
    assert.deepEqual((await detail(makeApp().app, 'actif')).json.notionLink, { kind: 'a-decider', runId: 'r1' });
    runs = [];
    addRun('r1', 'actif', 'A_VALIDER', { refusedAt: '2026-11-26T12:00:00.000Z' });
    assert.deepEqual((await detail(makeApp().app, 'actif')).json.notionLink, { kind: 'proposable', refusedAt: '2026-11-26T12:00:00.000Z', failedRunId: null });
  });

  it('suite autorisée en cours : en-cours sur la suite', async () => {
    writeSubject('actif');
    addRun('r1', 'actif', 'A_VALIDER');
    addRun('r2', 'actif', 'EN_COURS', { parent: 'r1', authorized: true });
    assert.deepEqual((await detail(makeApp().app, 'actif')).json.notionLink, { kind: 'en-cours', runId: 'r2' });
  });

  it('la suite est retrouvée par son parent même sans subjectId propre', async () => {
    writeSubject('actif');
    addRun('r1', 'actif', 'A_VALIDER');
    addRun('r2', null, 'OK', { parent: 'r1', authorized: true });
    reports.r2 = `Page créée : ${PAGE_A}`;
    assert.deepEqual((await detail(makeApp().app, 'actif')).json.notionLink, { kind: 'a-rattacher', runId: 'r2', candidate: { url: PAGE_A } });
  });

  it('suite OK : une URL = candidate ; deux URL ou aucune = champ de saisie (candidate null)', async () => {
    writeSubject('actif');
    addRun('r1', 'actif', 'A_VALIDER');
    addRun('r2', 'actif', 'OK', { parent: 'r1', authorized: true });
    reports.r2 = `Page : ${PAGE_A}`;
    assert.deepEqual((await detail(makeApp().app, 'actif')).json.notionLink, { kind: 'a-rattacher', runId: 'r2', candidate: { url: PAGE_A } });
    reports.r2 = `Deux : ${PAGE_A} et ${PAGE_B}`;
    assert.deepEqual((await detail(makeApp().app, 'actif')).json.notionLink, { kind: 'a-rattacher', runId: 'r2', candidate: null });
    reports.r2 = 'Aucune URL';
    assert.deepEqual((await detail(makeApp().app, 'actif')).json.notionLink, { kind: 'a-rattacher', runId: 'r2', candidate: null });
    delete reports.r2;
    assert.deepEqual((await detail(makeApp().app, 'actif')).json.notionLink, { kind: 'a-rattacher', runId: 'r2', candidate: null });
  });

  it('suite autorisée en échec : proposable avec failedRunId, et la candidate si le CR en porte une seule (D163)', async () => {
    writeSubject('actif');
    addRun('r1', 'actif', 'A_VALIDER');
    addRun('r2', 'actif', 'ECHEC', { parent: 'r1', authorized: true });
    assert.deepEqual((await detail(makeApp().app, 'actif')).json.notionLink, { kind: 'proposable', refusedAt: null, failedRunId: 'r2', failedIsContinuation: true });
    reports.r2 = `Créée avant l'échec : ${PAGE_A}`;
    assert.deepEqual((await detail(makeApp().app, 'actif')).json.notionLink, { kind: 'proposable', refusedAt: null, failedRunId: 'r2', failedIsContinuation: true, candidate: { url: PAGE_A } });
  });

  it('notion rempli : lie, et notionItem lu dans le cache de la to-do (même page, autre forme d’URL)', async () => {
    writeSubject('lie', [`notion: ${PAGE_A}`]);
    todoItems = [
      { title: 'Paiement', url: PAGE_B, status: 'Idée', horizon: null, jiraUrl: null, jiraKey: null },
      { title: 'Facturation', url: 'https://www.notion.so/ws/0123456789abcdef0123456789abcdef?pvs=4', status: 'En cours', horizon: 'Now', jiraUrl: null, jiraKey: null },
    ];
    const { json } = await detail(makeApp().app, 'lie');
    assert.deepEqual(json.notionLink, { kind: 'lie', url: PAGE_A });
    assert.deepEqual(json.notionItem, { title: 'Facturation', status: 'En cours', horizon: 'Now' });
  });

  it('lié mais absent du cache : notionItem null', async () => {
    writeSubject('lie', [`notion: ${PAGE_A}`]);
    assert.equal((await detail(makeApp().app, 'lie')).json.notionItem, null);
  });

  it('sujet clos ou sans action du rôle : indisponible', async () => {
    writeSubject('clos', [], 'clos');
    assert.deepEqual((await detail(makeApp().app, 'clos')).json.notionLink, { kind: 'indisponible' });
    writeSubject('actif');
    withAction = false;
    assert.deepEqual((await detail(makeApp().app, 'actif')).json.notionLink, { kind: 'indisponible' });
  });
});

describe('POST /api/subjects/:id/notion/propose', () => {
  it('202 { id } : lance l’action du rôle avec --sujet ; titre et jira relus de sujet.yaml, jamais du corps', async () => {
    writeSubject('jira', ['jira:', '  - IDT-12', '  - IDT-13']);
    launcher = async (request) => { calls.push(request); return { ok: true, id: 'run-1' }; };
    const { status, json } = await propose(makeApp().app, 'jira', { titre: 'Autre', jira: 'MT-1', params: { titre: 'Autre' } });
    assert.equal(status, 202, JSON.stringify(json));
    assert.deepEqual(json, { id: 'run-1' });
    assert.deepEqual(calls, [{
      actionId: 'proposer', params: { titre: 'Sujet jira', jira: `${JIRA_BASE}IDT-12` }, registryFile, subjectId: 'jira',
    }]);
  });

  it('sans clé Jira : seul le titre est transmis', async () => {
    writeSubject('actif');
    launcher = async (request) => { calls.push(request); return { ok: true, id: 'run-1' }; };
    assert.equal((await propose(makeApp().app, 'actif')).status, 202);
    assert.deepEqual((calls[0] as { params: object }).params, { titre: 'Sujet actif' });
  });

  it('lance l’action trouvée par son rôle, quel que soit son id', async () => {
    writeSubject('actif');
    launcher = async (request) => { calls.push(request); return { ok: true, id: 'run-1' }; };
    await propose(makeApp().app, 'actif');
    assert.equal((calls[0] as { actionId: string }).actionId, registry.actions.find((a) => a.runner === 'claude' && a.provides === 'proposition-notion')!.id);
  });

  it('proposition en cours : 409 wrong-state avec l’id du run, rien de lancé', async () => {
    writeSubject('actif');
    addRun('r1', 'actif', 'EN_COURS');
    const { status, json } = await propose(makeApp().app, 'actif');
    assert.equal(status, 409);
    assert.equal(json.code, 'wrong-state');
    assert.equal(json.kind, 'en-cours');
    assert.equal(json.runId, 'r1');
    assert.equal(calls.length, 0);
  });

  it('proposition à décider (A_VALIDER) : 409 ; refusée ou en échec : relance permise', async () => {
    writeSubject('actif');
    addRun('r1', 'actif', 'A_VALIDER');
    assert.equal((await propose(makeApp().app, 'actif')).status, 409);
    runs = [];
    addRun('r1', 'actif', 'A_VALIDER', { refusedAt: '2026-11-26T12:00:00.000Z' });
    assert.equal((await propose(makeApp().app, 'actif')).status, 202);
    runs = [];
    addRun('r1', 'actif', 'ECHEC');
    assert.equal((await propose(makeApp().app, 'actif')).status, 202);
  });

  it('deux clics simultanés : un seul lancement, le second reçoit 409 in-progress', async () => {
    writeSubject('actif');
    let release!: () => void;
    const hold = new Promise<void>((resolve) => { release = resolve; });
    launcher = async (request) => { calls.push(request); await hold; return { ok: true, id: 'run-1' }; };
    const { app } = makeApp();
    const first = propose(app, 'actif');
    await new Promise((resolve) => setImmediate(resolve));
    const second = await propose(app, 'actif');
    assert.equal(second.status, 409);
    assert.equal(second.json.code, 'in-progress');
    release();
    assert.equal((await first).status, 202);
    assert.equal(calls.length, 1);
  });

  it('doublon vu par le CLI (code 4) : 409 avec l’id du run existant', async () => {
    writeSubject('actif');
    launcher = async () => ({ ok: false, status: 409, error: 'un run identique est déjà en cours', runId: 'r-existant' });
    const { status, json } = await propose(makeApp().app, 'actif');
    assert.equal(status, 409);
    assert.equal(json.runId, 'r-existant');
  });

  it('sujet clos, sujet déjà lié : 409', async () => {
    writeSubject('clos', [], 'clos');
    writeSubject('lie', [`notion: ${PAGE_A}`]);
    assert.equal((await propose(makeApp().app, 'clos')).status, 409);
    const linked = await propose(makeApp().app, 'lie');
    assert.equal(linked.status, 409);
    assert.equal(linked.json.kind, 'lie');
    assert.equal(calls.length, 0);
  });

  it('sans action du rôle : 404 no-action ; sujet inconnu ou id hors motif : 404', async () => {
    writeSubject('actif');
    withAction = false;
    const none = await propose(makeApp().app, 'actif');
    assert.equal(none.status, 404);
    assert.equal(none.json.code, 'no-action');
    withAction = true;
    assert.equal((await propose(makeApp().app, 'absent')).status, 404);
    assert.equal((await propose(makeApp().app, '..%2Fx')).status, 404);
  });

  it('plafond de lancements en vol : 429', async () => {
    writeSubject('actif');
    assert.equal((await propose(makeApp({ gate: new LaunchGate(0) }).app, 'actif')).status, 429);
  });

  it('sans application/json : 415 ; sans X-AgenticOS : 403', async () => {
    writeSubject('actif');
    const { app } = makeApp();
    const url = '/api/subjects/actif/notion/propose';
    assert.equal((await app.request(url, { method: 'POST', headers: { ...HOST, 'content-type': 'text/plain', 'x-agenticos': '1' }, body: '{}' })).status, 415);
    assert.equal((await app.request(url, { method: 'POST', headers: { ...HOST, 'content-type': 'application/json' }, body: '{}' })).status, 403);
    assert.equal(calls.length, 0);
  });
});

describe('POST /api/subjects/:id/notion/link', () => {
  const ready = (candidateReport = `Page créée : ${PAGE_A}`) => {
    writeSubject('actif');
    addRun('r1', 'actif', 'A_VALIDER');
    addRun('r2', 'actif', 'OK', { parent: 'r1', authorized: true });
    reports.r2 = candidateReport;
  };

  it('candidate acceptée : lance subject-link, 200 { subjectId, notion } relus de sujet.yaml', async () => {
    ready();
    const { status, json } = await link(makeApp().app, 'actif', PAGE_A);
    assert.equal(status, 200, JSON.stringify(json));
    assert.deepEqual(json, { subjectId: 'actif', notion: PAGE_A });
    assert.deepEqual(calls, [{ command: 'subject-link', subjectId: 'actif', notion: PAGE_A }]);
    assert.match(yamlOf('actif'), new RegExp(`^notion: ${PAGE_A}$`, 'm'));
  });

  it('le résultat n’est pas attendu dans l’index des runs', async () => {
    ready();
    const gate = new LaunchGate();
    const started = Date.now();
    await link(makeApp({ gate }).app, 'actif', PAGE_A);
    assert.equal(gate.errors.size, 0);
    assert.ok(Date.now() - started < 1_500);
  });

  it('URL saisie acceptée quand le CR n’a pas de candidate unique', async () => {
    ready(`Deux : ${PAGE_A} ${PAGE_B}`);
    const { status, json } = await link(makeApp().app, 'actif', PAGE_B);
    assert.equal(status, 200);
    assert.equal(json.notion, PAGE_B);
  });

  it('URL hors Notion, ftp, avec identifiants, sans identifiant de page : 422 avec reason, rien de lancé', async () => {
    ready();
    for (const url of ['https://example.com/x-0123456789abcdef0123456789abcdef', 'ftp://www.notion.so/x-0123456789abcdef0123456789abcdef',
      'https://u:p@www.notion.so/x-0123456789abcdef0123456789abcdef', 'https://www.notion.so/page-sans-id']) {
      const { status, json } = await link(makeApp().app, 'actif', url);
      assert.equal(status, 422, url);
      assert.equal(typeof json.reason, 'string');
    }
    assert.equal(calls.length, 0);
  });

  it('état autre que a-rattacher : 409 wrong-state', async () => {
    writeSubject('actif');
    const none = await link(makeApp().app, 'actif', PAGE_A);
    assert.equal(none.status, 409);
    assert.equal(none.json.code, 'wrong-state');
    addRun('r1', 'actif', 'A_VALIDER');
    assert.equal((await link(makeApp().app, 'actif', PAGE_A)).status, 409);
    assert.equal(calls.length, 0);
  });

  it('sujet déjà lié ou clos : 409', async () => {
    writeSubject('lie', [`notion: ${PAGE_A}`]);
    writeSubject('clos', [], 'clos');
    assert.equal((await link(makeApp().app, 'lie', PAGE_B)).status, 409);
    assert.equal((await link(makeApp().app, 'clos', PAGE_B)).status, 409);
    assert.equal(calls.length, 0);
  });

  it('suite en échec dont le CR porte une seule URL (D163) : seule cette page est acceptée', async () => {
    writeSubject('echec');
    addRun('r1', 'echec', 'A_VALIDER');
    addRun('r2', 'echec', 'ECHEC', { parent: 'r1', authorized: true });
    reports.r2 = `Créée : ${PAGE_A}`;
    const other = await link(makeApp().app, 'echec', PAGE_B);
    assert.equal(other.status, 422);
    assert.equal(calls.length, 0);
    const same = await link(makeApp().app, 'echec', PAGE_A);
    assert.equal(same.status, 200, JSON.stringify(same.json));
    assert.equal(same.json.notion, PAGE_A);
  });

  it('suite en échec sans candidate : 409', async () => {
    writeSubject('echec');
    addRun('r1', 'echec', 'A_VALIDER');
    addRun('r2', 'echec', 'ECHEC', { parent: 'r1', authorized: true });
    assert.equal((await link(makeApp().app, 'echec', PAGE_A)).status, 409);
  });

  it('refus du CLI : 422 avec reason ; CLI en panne : 503', async () => {
    ready();
    launcher = async () => ({ ok: false, status: 422, error: 'rattachement impossible', code: 'cli-refused', reason: 'le fichier a changé' });
    const refused = await link(makeApp().app, 'actif', PAGE_A);
    assert.equal(refused.status, 422);
    assert.equal(refused.json.reason, 'le fichier a changé');
    launcher = async () => ({ ok: false, status: 503, error: 'le CLI a échoué' });
    assert.equal((await link(makeApp().app, 'actif', PAGE_A)).status, 503);
  });

  it('corps invalide : champ inconnu, url absente ou non texte, trop longue : 400', async () => {
    ready();
    const { app } = makeApp();
    assert.equal((await post(app, '/api/subjects/actif/notion/link', { url: PAGE_A, x: 1 })).status, 400);
    assert.equal((await post(app, '/api/subjects/actif/notion/link', {})).status, 400);
    assert.equal((await post(app, '/api/subjects/actif/notion/link', { url: 3 })).status, 400);
    assert.equal((await post(app, '/api/subjects/actif/notion/link', { url: `https://www.notion.so/${'a'.repeat(2001)}` })).status, 400);
    assert.equal((await post(app, '/api/subjects/actif/notion/link', 'pas du json')).status, 400);
    assert.equal(calls.length, 0);
  });

  it('sujet inconnu : 404 ; plafond : 429', async () => {
    assert.equal((await link(makeApp().app, 'absent', PAGE_A)).status, 404);
    ready();
    assert.equal((await link(makeApp({ gate: new LaunchGate(0) }).app, 'actif', PAGE_A)).status, 429);
  });
});

describe('D162 : l’item à rattacher est vu comme suivi par la to-do', () => {
  const harness = () => {
    const created = makeApp();
    const todo = new TodoService({
      registry: () => ({ registry: { actions: [todoAction, ...registry.actions], journeys } as never }),
      index: created.index as never,
      subjects: new SubjectIndex({ dir: subjectsDir }),
      launch: (request) => launcher(request),
      registryFile,
      readTodo: () => ({ sig: 'x', raw: { schemaVersion: 1, truncated: false, items: todoItems } }),
      log: () => undefined,
    });
    return { todo, app: makeApp({ todo }).app };
  };
  const todoView = (todo: TodoService) => {
    const view = todo.view();
    assert.ok(view.available);
    return view;
  };

  it('a-rattacher avec candidate : « Suivre » mène au sujet et ne crée rien ; après le lien, même résultat par le champ notion', async () => {
    writeSubject('actif');
    addRun('todo-1', null, 'OK', { actionId: 'notion-todo', at: '2026-11-26T09:00:00.000Z' });
    addRun('r1', 'actif', 'A_VALIDER');
    addRun('r2', 'actif', 'OK', { parent: 'r1', authorized: true });
    reports.r2 = `Page créée : ${PAGE_A}`;
    todoItems = [
      { title: 'Facturation', url: 'https://www.notion.so/ws/0123456789abcdef0123456789abcdef?pvs=4', status: 'Idée', horizon: null, jiraUrl: null, jiraKey: null },
      { title: 'Paiement', url: PAGE_B, status: 'Idée', horizon: null, jiraUrl: null, jiraKey: null },
    ];
    const { todo, app } = harness();
    const before = todoView(todo);
    assert.equal(before.items[0]!.subjectId, 'actif');
    assert.equal(before.items[1]!.subjectId, null);
    const viaRoute = await (await app.request('/api/todo', { headers: HOST })).json() as any;
    assert.equal(viaRoute.items[0].subjectId, 'actif');
    assert.deepEqual(await todo.follow(todoItems[0]!.url), { status: 200, body: { subjectId: 'actif', existing: true } });
    assert.equal(calls.length, 0, 'rien créé');

    const linked = await link(app, 'actif', PAGE_A);
    assert.equal(linked.status, 200, JSON.stringify(linked.json));
    assert.equal(todoView(todo).items[0]!.subjectId, 'actif');
    assert.equal(todoView(todo).items[1]!.subjectId, null);
  });

  it('sans candidate unique, l’item n’est pas vu comme suivi (champ de saisie)', async () => {
    writeSubject('actif');
    addRun('todo-1', null, 'OK', { actionId: 'notion-todo', at: '2026-11-26T09:00:00.000Z' });
    addRun('r1', 'actif', 'A_VALIDER');
    addRun('r2', 'actif', 'OK', { parent: 'r1', authorized: true });
    reports.r2 = `Deux : ${PAGE_A} ${PAGE_B}`;
    todoItems = [{ title: 'Facturation', url: PAGE_A, status: 'Idée', horizon: null, jiraUrl: null, jiraKey: null }];
    assert.equal(todoView(harness().todo).items[0]!.subjectId, null);
  });

  it('proposition seulement à décider, ou sujet clos : l’item n’est pas vu comme suivi', async () => {
    writeSubject('actif');
    addRun('todo-1', null, 'OK', { actionId: 'notion-todo', at: '2026-11-26T09:00:00.000Z' });
    addRun('r1', 'actif', 'A_VALIDER');
    todoItems = [{ title: 'Facturation', url: PAGE_A, status: 'Idée', horizon: null, jiraUrl: null, jiraKey: null }];
    reports.r1 = PAGE_A;
    assert.equal(todoView(harness().todo).items[0]!.subjectId, null);
  });
});

describe('S1 : candidate lue dans le transcript, pages connues écartées', () => {
  const OTHER = 'https://www.notion.so/Modele-dddddddddddddddddddddddddddddddd';
  const ready = () => {
    writeSubject('actif');
    addRun('r1', 'actif', 'A_VALIDER');
    addRun('r2', 'actif', 'OK', { parent: 'r1', authorized: true });
  };

  it('le résultat de notion-create-pages l’emporte sur une URL (modèle lu) citée dans le CR', async () => {
    ready();
    reports.r2 = `Modèle lu : ${OTHER}`;
    writeCreatedPages('r2', PAGE_A);
    assert.deepEqual((await detail(makeApp().app, 'actif')).json.notionLink, { kind: 'a-rattacher', runId: 'r2', candidate: { url: PAGE_A } });
  });

  it('sans résultat d’outil, le CR ne donne une candidate que sur notion.so ou www.notion.so', async () => {
    ready();
    reports.r2 = `Page : https://equipe.notion.site/Facture-${'c'.repeat(32)}`;
    assert.deepEqual((await detail(makeApp().app, 'actif')).json.notionLink, { kind: 'a-rattacher', runId: 'r2', candidate: null });
    reports.r2 = `Page : ${PAGE_A}`;
    assert.deepEqual((await detail(makeApp().app, 'actif')).json.notionLink, { kind: 'a-rattacher', runId: 'r2', candidate: { url: PAGE_A } });
  });

  it('une candidate déjà dans le cache de la to-do est écartée (saisie manuelle possible)', async () => {
    ready();
    reports.r2 = `Page : ${PAGE_A}`;
    todoItems = [{ title: 'Facturation', url: PAGE_A, status: 'Idée', horizon: null, jiraUrl: null, jiraKey: null }];
    const { json } = await detail(makeApp().app, 'actif');
    assert.deepEqual(json.notionLink, { kind: 'a-rattacher', runId: 'r2', candidate: null });
    assert.equal((await link(makeApp().app, 'actif', PAGE_B)).status, 200);
  });
});

describe('C1 : chaînes « Continuer »', () => {
  it('A : racine, continuation, suite autorisée OK : a-rattacher sur le dernier maillon', async () => {
    writeSubject('actif');
    addRun('r1', 'actif', 'A_VALIDER');
    addRun('r2', 'actif', 'A_VALIDER', { parent: 'r1' });
    addRun('r3', 'actif', 'OK', { parent: 'r2', authorized: true });
    reports.r3 = `Créée : ${PAGE_A}`;
    assert.deepEqual((await detail(makeApp().app, 'actif')).json.notionLink, { kind: 'a-rattacher', runId: 'r3', candidate: { url: PAGE_A } });
  });

  it('A : continuation en cours : en-cours ; à valider : a-decider sur la continuation', async () => {
    writeSubject('actif');
    addRun('r1', 'actif', 'A_VALIDER');
    addRun('r2', 'actif', 'EN_COURS', { parent: 'r1' });
    assert.deepEqual((await detail(makeApp().app, 'actif')).json.notionLink, { kind: 'en-cours', runId: 'r2' });
    runs = [];
    addRun('r1', 'actif', 'A_VALIDER');
    addRun('r2', 'actif', 'A_VALIDER', { parent: 'r1' });
    assert.deepEqual((await detail(makeApp().app, 'actif')).json.notionLink, { kind: 'a-decider', runId: 'r2' });
  });

  it('B : suite autorisée finie en A_VALIDER : a-decider, pas un échec ; la proposition est refusée (409)', async () => {
    writeSubject('actif');
    addRun('r1', 'actif', 'A_VALIDER');
    addRun('r2', 'actif', 'A_VALIDER', { parent: 'r1', authorized: true });
    assert.deepEqual((await detail(makeApp().app, 'actif')).json.notionLink, { kind: 'a-decider', runId: 'r2' });
    const proposed = await propose(makeApp().app, 'actif');
    assert.equal(proposed.status, 409);
    assert.equal(proposed.json.kind, 'a-decider');
    assert.equal(calls.length, 0);
  });

  it('B : suite autorisée OK puis continuation à valider : a-decider sur la continuation', async () => {
    writeSubject('actif');
    addRun('r1', 'actif', 'A_VALIDER');
    addRun('r2', 'actif', 'OK', { parent: 'r1', authorized: true });
    addRun('r3', 'actif', 'A_VALIDER', { parent: 'r2' });
    assert.deepEqual((await detail(makeApp().app, 'actif')).json.notionLink, { kind: 'a-decider', runId: 'r3' });
  });

  it('un maillon profond est rattaché au sujet de la racine même sans subjectId propre', async () => {
    writeSubject('actif');
    addRun('r1', 'actif', 'A_VALIDER');
    addRun('r2', null, 'A_VALIDER', { parent: 'r1' });
    addRun('r3', null, 'EN_COURS', { parent: 'r2', authorized: true });
    assert.deepEqual((await detail(makeApp().app, 'actif')).json.notionLink, { kind: 'en-cours', runId: 'r3' });
  });
});

describe('C2 : contrat du rôle à l’envoi', () => {
  it('jira n’est envoyé que si l’action le déclare', async () => {
    writeSubject('jira', ['jira:', '  - IDT-12']);
    launcher = async (request) => { calls.push(request); return { ok: true, id: 'run-1' }; };
    useNoJira = true;
    assert.equal((await propose(makeApp().app, 'jira')).status, 202);
    assert.deepEqual((calls[0] as { params: object }).params, { titre: 'Sujet jira' });
  });
});

describe('C5 : états et refus', () => {
  it('notion illisible dans sujet.yaml (« notion ignorée ») : indisponible avec motif, aucune proposition', async () => {
    writeSubject('cr', ['notion: ftp://x']);
    const { json } = await detail(makeApp().app, 'cr');
    assert.equal(json.notionLink.kind, 'indisponible');
    assert.match(json.notionLink.reason, /notion/);
    const proposed = await propose(makeApp().app, 'cr');
    assert.equal(proposed.status, 409);
    assert.equal(proposed.json.kind, 'indisponible');
    assert.equal(calls.length, 0);
  });

  it('to-do indisponible : notionItem absent du détail (la page du sujet, pas un statut inconnu)', async () => {
    writeSubject('lie', [`notion: ${PAGE_A}`]);
    const todo = { view: () => ({ available: false }), refresh: async () => ({ status: 200, body: {} }), follow: async () => ({ status: 200, body: {} }) };
    const { json } = await detail(makeApp({ todo: todo as never }).app, 'lie');
    assert.equal('notionItem' in json, false);
    const known = await detail(makeApp().app, 'lie');
    assert.equal(known.json.notionItem, null);
  });

  it('409 wrong-state : pas de runId pour une page à rattacher', async () => {
    writeSubject('actif');
    addRun('r1', 'actif', 'A_VALIDER');
    addRun('r2', 'actif', 'OK', { parent: 'r1', authorized: true });
    const rattacher = await propose(makeApp().app, 'actif');
    assert.equal(rattacher.status, 409);
    assert.equal(rattacher.json.kind, 'a-rattacher');
    assert.equal('runId' in rattacher.json, false);
  });

  it('D162 étendu : la candidate d’une suite en échec (D163) fait voir l’item comme suivi', async () => {
    writeSubject('actif');
    addRun('todo-1', null, 'OK', { actionId: 'notion-todo', at: '2026-11-26T09:00:00.000Z' });
    addRun('r1', 'actif', 'A_VALIDER');
    addRun('r2', 'actif', 'ECHEC', { parent: 'r1', authorized: true });
    writeCreatedPages('r2', PAGE_A);
    todoItems = [{ title: 'Facturation', url: PAGE_A, status: 'Idée', horizon: null, jiraUrl: null, jiraKey: null }];
    const created = makeApp();
    const todo = new TodoService({
      registry: () => ({ registry: { actions: [todoAction, ...registry.actions], journeys } as never }),
      index: created.index as never, subjects: new SubjectIndex({ dir: subjectsDir }), launch: (request) => launcher(request), registryFile,
      readTodo: () => ({ sig: 'x', raw: { schemaVersion: 1, truncated: false, items: todoItems } }), log: () => undefined,
    });
    const view = todo.view();
    assert.ok(view.available);
    assert.equal(view.items[0]!.subjectId, 'actif');
  });
});

describe('C5 : l’action du rôle ne se lance pas depuis POST /api/runs ni le catalogue', () => {
  it('POST /api/runs sur l’action du rôle : 400, rien de lancé', async () => {
    const { status, json } = await post(makeApp().app, '/api/runs', { actionId: 'proposer', params: { titre: 'x' } });
    assert.equal(status, 400);
    assert.match(json.error, /page d’un sujet/);
    assert.equal(calls.length, 0);
  });

  it('l’action est marquée providesProposal dans le catalogue', async () => {
    const res = await makeApp().app.request('/api/actions', { headers: HOST });
    const body = (await res.json()) as { items: { id: string; providesProposal?: boolean }[] };
    assert.equal(body.items.find((item) => item.id === 'proposer')?.providesProposal, true);
  });
});
