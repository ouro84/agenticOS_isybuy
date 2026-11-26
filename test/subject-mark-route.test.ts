// Routes de marque d'étape (#39, lot C, ADR-0032) : POST|DELETE /api/subjects/:id/steps/:step/mark.
// Pré-contrôles du serveur, traduction de la sortie du CLI, plafond de lancements en vol. Un double du launcher joue le
// CLI (il écrit etapes.json comme lui) ; un dernier test passe par le vrai CLI.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import { loadRegistry } from '../src/registry/load.ts';
import type { Journey } from '../src/registry/schema.ts';
import { createApp } from '../src/server/app.ts';
import type { IndexReader } from '../src/server/app.ts';
import { LaunchGate } from '../src/server/launch-gate.ts';
import { launchByCli } from '../src/server/launcher.ts';
import type { LaunchRequest, LaunchResult, Launcher } from '../src/server/launcher.ts';
import { MarksStore } from '../src/server/marks.ts';
import { SearchIndex } from '../src/server/search.ts';
import { SubjectIndex } from '../src/server/subjects.ts';
import { serializeStepMarks } from '../src/subjects/marks.ts';
import type { StepMark } from '../src/subjects/marks.ts';

let root: string;
let subjectsDir: string;
let registryFile: string;
let registry: ReturnType<typeof loadRegistry>;
let calls: LaunchRequest[];
let runs: unknown[];
/** Comportement du double du launcher, remplacé par test. */
let launcher: Launcher;

const HOST = { host: '127.0.0.1:1' };
const POST_HEADERS = { ...HOST, 'content-type': 'application/json', 'x-agenticos': '1' };
const markUrl = (id: string, step: string) => `/api/subjects/${id}/steps/${step}/mark`;

function writeSubject(id: string, status = 'actif'): void {
  mkdirSync(path.join(subjectsDir, id), { recursive: true });
  writeFileSync(path.join(subjectsDir, id, 'sujet.yaml'), [`titre: Sujet ${id}`, 'parcours: produit', `statut: ${status}`, 'createdAt: 2026-11-24T10:00:00.000Z'].join('\n'), 'utf8');
}

const marksPath = (id: string) => path.join(subjectsDir, id, 'etapes.json');
const writeMarksFile = (id: string, marks: Record<string, StepMark>) => writeFileSync(marksPath(id), serializeStepMarks(marks), 'utf8');

/** Double du CLI : écrit etapes.json comme `sujet marquer` et rend la ligne de confirmation. */
const fakeMarkCli = (request: LaunchRequest): LaunchResult => {
  if (request.command !== 'subject-mark') return { ok: true, id: 'autre' };
  const file = marksPath(request.subjectId);
  let marks: Record<string, StepMark> = {};
  try {
    marks = JSON.parse(readFileSync(file, 'utf8')).marks;
  } catch { /* aucune marque encore */ }
  if (request.state === null) delete marks[request.stepId];
  else marks[request.stepId] = { state: request.state, at: new Date().toISOString() };
  writeMarksFile(request.subjectId, marks);
  return { ok: true, id: request.subjectId };
};

function fakeRun(id: string, actionId: string, subjectId: string, status = 'OK') {
  return {
    folder: id, hasTranscript: false, transcriptSize: null, metaStat: { mtimeMs: 1, size: 1 }, marksStat: null, reportCache: null, marks: { readAt: null },
    meta: {
      schemaVersion: 1, id, actionId, provider: 'Test', runner: 'claude', status, cause: null, params: {}, subjectId,
      createdAt: '2026-11-24T10:05:00.000Z', startedAt: null, endedAt: null, durationMs: null, costUsd: null, sessionId: null, parentRunId: null,
      action: { label: actionId },
    },
  };
}

const journeys: Journey[] = [{
  id: 'produit', label: 'Sujet produit', provider: 'AgentPO', source: { file: 'x.yaml', line: 1 },
  steps: [
    { id: 'discovery', label: 'Discovery', after: [], params: {}, source: { file: 'x.yaml', line: 2 } },
    { id: 'spec', label: 'Spécification', action: 'spec', after: ['discovery'], params: {}, source: { file: 'x.yaml', line: 3 } },
    { id: 'livre', label: 'Livré', after: ['spec'], params: {}, source: { file: 'x.yaml', line: 4 } },
  ],
}];

function makeApp(options: { subjects?: SubjectIndex | null; launch?: Launcher | null; gate?: LaunchGate; registryFile?: string | null } = {}) {
  const index = {
    list: () => runs, get: (id: string) => (runs as { folder: string }[]).find((run) => run.folder === id), report: () => null, errors: () => [], epoch: 1, startedAt: 0,
  } as unknown as IndexReader;
  const marks = new MarksStore({ index: { ...index, setMarks: () => {} } as never });
  const launch = options.launch === null ? undefined : (options.launch ?? ((request: LaunchRequest) => launcher(request)));
  return createApp({
    index, marks, search: new SearchIndex(), distDir: root, getPort: () => 1,
    registry: { actions: registry.actions, journeys },
    ...(options.registryFile === null ? {} : { registryFile: options.registryFile ?? registryFile }),
    ...(launch !== undefined && { launch }),
    ...(options.gate !== undefined && { gate: options.gate }),
    ...(options.subjects === null ? {} : { subjects: options.subjects ?? new SubjectIndex({ dir: subjectsDir }) }),
  });
}

type TestApp = ReturnType<typeof makeApp>;
const send = async (app: TestApp, method: 'POST' | 'DELETE', id: string, step: string, body?: unknown, headers: Record<string, string> = POST_HEADERS) => {
  const res = await app.request(markUrl(id, step), { method, headers, ...(body !== undefined && { body: typeof body === 'string' ? body : JSON.stringify(body) }) });
  return { status: res.status, json: (await res.json()) as any };
};

before(() => {
  root = mkdtempSync(path.join(tmpdir(), 'agenticos-subject-mark-'));
  subjectsDir = path.join(root, 'sujets');
  mkdirSync(subjectsDir);
  registryFile = path.join(root, 'actions.yaml');
  writeFileSync(registryFile, [
    'actions:',
    '  - { id: spec, label: Rédiger une spec, runner: claude, prompt: "{{besoin}}", params: [{ name: besoin, required: false }] }',
  ].join('\n'), 'utf8');
  registry = loadRegistry(registryFile);
  assert.deepEqual(registry.errors, []);
  writeSubject('facturation');
  writeSubject('ancien', 'clos');
  writeFileSync(path.join(subjectsDir, 'casse'), '');
  mkdirSync(path.join(subjectsDir, 'casse2'));
  writeFileSync(path.join(subjectsDir, 'casse2', 'sujet.yaml'), ['titre: Cassé', 'parcours: produit', 'statut: nimporte'].join('\n'), 'utf8');
});
after(() => rmSync(root, { recursive: true, force: true }));
beforeEach(() => {
  calls = [];
  runs = [];
  launcher = async (request) => { calls.push(request); return fakeMarkCli(request); };
});
afterEach(() => rmSync(marksPath('facturation'), { force: true }));

describe('POST /api/subjects/:id/steps/:step/mark', () => {
  it('200 { id, step, mark } : la marque est relue dans etapes.json après la sortie du CLI', async () => {
    const started = Date.now();
    const gate = new LaunchGate();
    const { status, json } = await send(makeApp({ gate }), 'POST', 'facturation', 'discovery', { state: 'fait' });
    assert.equal(status, 200);
    assert.deepEqual(Object.keys(json), ['id', 'step', 'mark']);
    assert.equal(json.id, 'facturation');
    assert.equal(json.step, 'discovery');
    assert.equal(json.mark.state, 'fait');
    assert.ok(!Number.isNaN(Date.parse(json.mark.at)));
    assert.deepEqual(json.mark, JSON.parse(readFileSync(marksPath('facturation'), 'utf8')).marks.discovery);
    assert.deepEqual(calls, [{ command: 'subject-mark', subjectId: 'facturation', stepId: 'discovery', state: 'fait', registryFile }]);
    assert.equal(gate.errors.size, 0, 'le résultat n’est pas attendu dans l’index des runs');
    assert.ok(Date.now() - started < 1_500, 'aucune attente de 2 s de l’index');
  });

  it('sans-objet est accepté ; le GET suivant voit la marque', async () => {
    const app = makeApp();
    assert.equal((await send(app, 'POST', 'facturation', 'livre', { state: 'sans-objet' })).json.mark.state, 'sans-objet');
    const detail = await (await app.request('/api/subjects/facturation', { headers: HOST })).json() as any;
    assert.equal(detail.timeline.steps.find((step: { id: string }) => step.id === 'livre').mark.state, 'sans-objet');
  });

  it('étape en cours (run) : 409 running, rien lancé', async () => {
    runs = [fakeRun('run-1', 'spec', 'facturation', 'EN_COURS')];
    const { status, json } = await send(makeApp(), 'POST', 'facturation', 'spec', { state: 'fait' });
    assert.equal(status, 409);
    assert.equal(json.code, 'running');
    assert.deepEqual(calls, []);
    assert.equal((await send(makeApp(), 'DELETE', 'facturation', 'spec')).json.code, 'running');
    assert.deepEqual(calls, []);
  });

  it('limite acceptée : un run en cours masqué par une marque plus récente (posée par le CLI direct) ne bloque pas le marquage', async () => {
    runs = [fakeRun('run-1', 'spec', 'facturation', 'EN_COURS')];
    writeMarksFile('facturation', { spec: { state: 'fait', at: '2026-11-25T10:00:00.000Z' } });
    const { status, json } = await send(makeApp(), 'POST', 'facturation', 'spec', { state: 'sans-objet' });
    assert.equal(status, 200);
    assert.equal(json.mark.state, 'sans-objet');
    assert.equal(calls.length, 1);
  });

  it('étape terminée : se marque', async () => {
    runs = [fakeRun('run-1', 'spec', 'facturation', 'ECHEC')];
    assert.equal((await send(makeApp(), 'POST', 'facturation', 'spec', { state: 'fait' })).status, 200);
    assert.equal(calls.length, 1);
  });

  it('sujet clos : 409 closed, rien lancé (POST et DELETE)', async () => {
    const app = makeApp();
    const post = await send(app, 'POST', 'ancien', 'discovery', { state: 'fait' });
    assert.equal(post.status, 409);
    assert.equal(post.json.code, 'closed');
    const del = await send(app, 'DELETE', 'ancien', 'discovery');
    assert.equal(del.status, 409);
    assert.equal(del.json.code, 'closed');
    assert.deepEqual(calls, []);
  });

  it('étape inconnue du parcours : 404 unknown-step ; id ou étape hors motif : 404 ; rien lancé', async () => {
    const app = makeApp();
    const unknown = await send(app, 'POST', 'facturation', 'fantome', { state: 'fait' });
    assert.equal(unknown.status, 404);
    assert.equal(unknown.json.code, 'unknown-step');
    assert.equal((await send(app, 'POST', 'facturation', 'MAJ', { state: 'fait' })).status, 404);
    assert.equal((await send(app, 'POST', 'facturation', 'a%20b', { state: 'fait' })).status, 404);
    assert.equal((await send(app, 'POST', 'MAJ', 'discovery', { state: 'fait' })).status, 404);
    assert.equal((await send(app, 'POST', 'disparu', 'discovery', { state: 'fait' })).status, 404);
    assert.deepEqual(calls, []);
  });

  it('sujet illisible : 422 ; parcours inconnu du registre : 404 unknown-step', async () => {
    const app = makeApp();
    assert.equal((await send(app, 'POST', 'casse2', 'discovery', { state: 'fait' })).status, 422);
    writeSubject('sans-parcours');
    writeFileSync(path.join(subjectsDir, 'sans-parcours', 'sujet.yaml'), ['titre: Orphelin', 'parcours: inexistant', 'statut: actif'].join('\n'), 'utf8');
    const orphan = await send(app, 'POST', 'sans-parcours', 'discovery', { state: 'fait' });
    assert.equal(orphan.status, 404);
    assert.equal(orphan.json.code, 'unknown-step');
    rmSync(path.join(subjectsDir, 'sans-parcours'), { recursive: true });
    assert.deepEqual(calls, []);
  });

  it('corps invalide : 400, rien lancé', async () => {
    const app = makeApp();
    for (const body of [{ state: 'x' }, { state: 'fait', extra: 1 }, { state: 'FAIT' }, { state: 1 }, {}, [], 'null', '{pas du json', { etat: 'fait' }]) {
      const { status } = await send(app, 'POST', 'facturation', 'discovery', body);
      assert.equal(status, 400, JSON.stringify(body));
    }
    assert.deepEqual(calls, []);
  });

  it('type de contenu autre que JSON : 415 ; corps de plus de 1 Ko : 413', async () => {
    const app = makeApp();
    assert.equal((await send(app, 'POST', 'facturation', 'discovery', '{"state":"fait"}', { ...HOST, 'content-type': 'text/plain', 'x-agenticos': '1' })).status, 415);
    assert.equal((await send(app, 'POST', 'facturation', 'discovery', { state: 'fait', pad: 'x'.repeat(2_000) })).status, 413);
    assert.deepEqual(calls, []);
  });

  it('503 sans index de sujets, sans lanceur ou sans registre', async () => {
    assert.equal((await send(makeApp({ subjects: null }), 'POST', 'facturation', 'discovery', { state: 'fait' })).status, 503);
    assert.equal((await send(makeApp({ launch: null }), 'POST', 'facturation', 'discovery', { state: 'fait' })).status, 503);
    assert.equal((await send(makeApp({ registryFile: null }), 'DELETE', 'facturation', 'discovery')).status, 503);
  });

  it('garde Host/Origin : hôte étranger refusé (403)', async () => {
    const res = await makeApp().request(markUrl('facturation', 'discovery'), { method: 'POST', headers: { ...POST_HEADERS, host: 'evil.example' }, body: '{"state":"fait"}' });
    assert.equal(res.status, 403);
    assert.deepEqual(calls, []);
  });

  it('5e marquage simultané : 429 ; le plafond se libère ensuite', async () => {
    const release: (() => void)[] = [];
    launcher = (request) => new Promise((resolve) => { release.push(() => resolve(fakeMarkCli(request))); });
    const app = makeApp({ gate: new LaunchGate(4) });
    const pending = ['discovery', 'spec', 'livre', 'discovery'].map((step) => send(app, 'POST', 'facturation', step, { state: 'fait' }));
    while (release.length < 4) await new Promise((resolve) => setTimeout(resolve, 5));
    const fifth = await send(app, 'POST', 'facturation', 'discovery', { state: 'fait' });
    assert.equal(fifth.status, 429);
    for (const free of release) free();
    assert.deepEqual((await Promise.all(pending)).map((reply) => reply.status), [200, 200, 200, 200]);
    launcher = async (request) => fakeMarkCli(request);
    assert.equal((await send(app, 'POST', 'facturation', 'discovery', { state: 'fait' })).status, 200);
  });

  it('refus du CLI « Marquage impossible : » : 409 cli-refused avec la raison', async () => {
    launcher = async () => ({ ok: false, status: 409, error: 'marquage impossible', code: 'cli-refused', reason: 'sujet clos' });
    const { status, json } = await send(makeApp(), 'POST', 'facturation', 'discovery', { state: 'fait' });
    assert.equal(status, 409);
    assert.deepEqual(json, { error: 'marquage impossible', code: 'cli-refused', reason: 'sujet clos' });
  });

  it('autres sorties du CLI : 400 (usage), 503 (panne) rendus tels quels', async () => {
    launcher = async () => ({ ok: false, status: 400, error: 'état attendu' });
    assert.deepEqual(await send(makeApp(), 'POST', 'facturation', 'discovery', { state: 'fait' }), { status: 400, json: { error: 'état attendu' } });
    launcher = async () => ({ ok: false, status: 503, error: 'le CLI a échoué' });
    assert.equal((await send(makeApp(), 'POST', 'facturation', 'discovery', { state: 'fait' })).status, 503);
  });

  it('etapes.json illisible après la sortie du CLI : 503, jamais une marque inventée', async () => {
    launcher = async () => { writeFileSync(marksPath('facturation'), '{ cassé', 'utf8'); return { ok: true, id: 'facturation' }; };
    const { status, json } = await send(makeApp(), 'POST', 'facturation', 'discovery', { state: 'fait' });
    assert.equal(status, 503);
    assert.match(json.error, /etapes\.json/);
  });
});

describe('DELETE /api/subjects/:id/steps/:step/mark', () => {
  it('annule : requête state null, 200 { id, step, mark: null }, marque retirée du fichier', async () => {
    writeMarksFile('facturation', { discovery: { state: 'fait', at: '2026-11-24T10:00:00.000Z' }, livre: { state: 'sans-objet', at: '2026-11-24T10:00:00.000Z' } });
    const { status, json } = await send(makeApp(), 'DELETE', 'facturation', 'discovery', undefined, { ...HOST, 'x-agenticos': '1' });
    assert.equal(status, 200);
    assert.deepEqual(json, { id: 'facturation', step: 'discovery', mark: null });
    assert.deepEqual(calls, [{ command: 'subject-mark', subjectId: 'facturation', stepId: 'discovery', state: null, registryFile }]);
    assert.deepEqual(Object.keys(JSON.parse(readFileSync(marksPath('facturation'), 'utf8')).marks), ['livre']);
  });

  it('sans marque : 200 mark null (le CLI n’écrit rien)', async () => {
    assert.deepEqual((await send(makeApp(), 'DELETE', 'facturation', 'discovery', undefined, { ...HOST, 'x-agenticos': '1' })).json, { id: 'facturation', step: 'discovery', mark: null });
  });

  it('un corps éventuel est ignoré', async () => {
    assert.equal((await send(makeApp(), 'DELETE', 'facturation', 'discovery', { state: 'x' })).status, 200);
  });
});

describe('bout en bout par le vrai CLI (#39)', () => {
  // Passe par le vrai CLI (`sujet marquer`) ; les variables d'environnement posées sont restaurées en `finally`.
  it('POST puis DELETE : mark puis null', async () => {
    const saved = { subjects: process.env.AGENTICOS_SUBJECTS_DIR, config: process.env.AGENTICOS_CONFIG };
    const e2eDir = mkdtempSync(path.join(tmpdir(), 'agenticos-mark-e2e-'));
    try {
      const subjects = path.join(e2eDir, 'sujets');
      mkdirSync(path.join(subjects, 'facturation'), { recursive: true });
      writeFileSync(path.join(subjects, 'facturation', 'sujet.yaml'), ['titre: Facturation', 'parcours: produit', 'statut: actif', 'createdAt: 2026-11-24T10:00:00.000Z'].join('\n'), 'utf8');
      const manifest = path.join(e2eDir, 'actions.yaml');
      writeFileSync(manifest, [
        'provider: Test',
        'actions:',
        '  - { id: spec, label: Rédiger une spec, runner: claude, prompt: "{{besoin}}", params: [{ name: besoin, required: false }] }',
        'parcours:',
        '  - id: produit',
        '    label: Sujet produit',
        '    etapes:',
        '      - { id: discovery, label: Discovery }',
        '      - { id: spec, label: Spécification, action: spec, apres: [discovery] }',
      ].join('\n'), 'utf8');
      const config = path.join(e2eDir, 'config.yaml');
      writeFileSync(config, '', 'utf8');
      process.env.AGENTICOS_SUBJECTS_DIR = subjects;
      process.env.AGENTICOS_CONFIG = config;
      const app = createApp({
        index: { list: () => [], get: () => undefined, report: () => null, errors: () => [], epoch: 1, startedAt: 0 } as unknown as IndexReader,
        marks: new MarksStore({ index: { list: () => [], setMarks: () => {} } as never }), search: new SearchIndex(), distDir: root, getPort: () => 1,
        registry: { actions: loadRegistry(manifest).actions, journeys: loadRegistry(manifest).journeys ?? [] },
        registryFile: manifest, launch: (request) => launchByCli(request), subjects: new SubjectIndex({ dir: subjects }),
      });
      const posted = await send(app, 'POST', 'facturation', 'discovery', { state: 'fait' });
      assert.equal(posted.status, 200, JSON.stringify(posted.json));
      assert.equal(posted.json.mark.state, 'fait');
      const deleted = await send(app, 'DELETE', 'facturation', 'discovery', undefined, { ...HOST, 'x-agenticos': '1' });
      assert.equal(deleted.status, 200, JSON.stringify(deleted.json));
      assert.equal(deleted.json.mark, null);
    } finally {
      if (saved.subjects === undefined) delete process.env.AGENTICOS_SUBJECTS_DIR; else process.env.AGENTICOS_SUBJECTS_DIR = saved.subjects;
      if (saved.config === undefined) delete process.env.AGENTICOS_CONFIG; else process.env.AGENTICOS_CONFIG = saved.config;
      rmSync(e2eDir, { recursive: true, force: true });
    }
  });
});

describe('envois de questions dans la frise (#39, D68)', () => {
  const question = { n: 1, id: 'q1', text: 'Quel périmètre ?', type: 'libre', options: [], recommended: [], reason: null, missingSource: null, source: null, theme: null, blocking: false, origin: 'block', issue: null };
  const REV_PARAMS = [{ name: 'retours', type: 'questions', required: true }];
  const sendJourney: Journey[] = [{
    id: 'produit', label: 'Sujet produit', provider: 'AgentPO', source: { file: 'x.yaml', line: 1 },
    steps: [
      { id: 'spec', label: 'Spécification', action: 'spec', after: [], params: {}, source: { file: 'x.yaml', line: 2 } },
      { id: 'revision', label: 'Révision', action: 'rev', after: ['spec'], params: {}, source: { file: 'x.yaml', line: 3 } },
      { id: 'livre', label: 'Livré', after: ['revision'], params: {}, source: { file: 'x.yaml', line: 4 } },
    ],
  }];
  let sendRegistry: ReturnType<typeof loadRegistry>;
  let fingerprint: string;
  before(async () => {
    const file = path.join(root, 'envois.yaml');
    writeFileSync(file, [
      'actions:',
      '  - { id: spec, label: Rédiger une spec, runner: claude, prompt: "{{besoin}}", params: [{ name: besoin, required: false }] }',
      '  - { id: rev, label: Réviser, runner: claude, skill: product-spec, skill_args: "révise : {{retours}}", params: [{ name: retours, type: questions, required: true }] }',
    ].join('\n'), 'utf8');
    sendRegistry = loadRegistry(file);
    assert.deepEqual(sendRegistry.errors, []);
    const { questionsFingerprint, readQuestions } = await import('../src/runs/questions.ts');
    fingerprint = questionsFingerprint(readQuestions([question])!);
  });

  type Over = { meta?: Record<string, unknown>; marks?: Record<string, unknown> };
  const run = (id: string, actionId: string, over: Over = {}) => {
    const base = fakeRun(id, actionId, 'facturation');
    return { ...base, marks: { readAt: null, ...over.marks }, meta: { ...base.meta, ...over.meta } };
  };
  const origin = () => run('orig', 'spec', { meta: { status: 'A_REPONDRE', createdAt: '2026-11-24T10:00:00.000Z', endedAt: '2026-11-24T10:10:00.000Z', questions: [question] } });
  const target = (over: Over = {}, from: string = fingerprint) => run('root1', 'rev', {
    ...over,
    meta: {
      createdAt: '2026-11-24T11:00:00.000Z', endedAt: '2026-11-24T11:10:00.000Z', action: { label: 'rev', params: REV_PARAMS },
      questionsFrom: { runId: 'orig', ids: ['q1'], fingerprint: from }, ...over.meta,
    },
  });
  const child = (status = 'OK') => run('child1', 'rev', {
    meta: { status, parentRunId: 'root1', createdAt: '2026-11-24T12:00:00.000Z', endedAt: status === 'EN_COURS' ? null : '2026-11-24T12:20:00.000Z', action: { label: 'rev', params: REV_PARAMS } },
  });

  const appWith = (list: ReturnType<typeof run>[]) => {
    const find = (id: string) => list.find((item) => item.folder === id);
    const index = {
      list: () => list, get: find, report: () => null, errors: () => [], epoch: 1, startedAt: 0,
      targetsOf: (id: string) => list.filter((item) => (item.meta as { questionsFrom?: { runId: string } }).questionsFrom?.runId === id && !item.meta.parentRunId),
      chainOf: (id: string) => list.filter((item) => item.folder === id || item.meta.parentRunId === id),
      rootOf: (id: string) => (find(id)?.meta.parentRunId as string | null) ?? id,
    } as unknown as IndexReader;
    return createApp({
      index, marks: new MarksStore({ index: { ...index, setMarks: () => {} } as never }), search: new SearchIndex(), distDir: root, getPort: () => 1,
      registry: { actions: sendRegistry.actions, journeys: sendJourney }, registryFile,
      launch: async (request) => { calls.push(request); return fakeMarkCli(request); }, subjects: new SubjectIndex({ dir: subjectsDir }),
    });
  };
  const stepsOf = async (app: ReturnType<typeof appWith>) => {
    const json = await (await app.request('/api/subjects/facturation', { headers: HOST })).json() as any;
    return Object.fromEntries(json.timeline.steps.map((step: { id: string }) => [step.id, step])) as Record<string, any>;
  };

  it('envoi à valider : étape de révision fait, rappel revision-a-valider, run d’origine et plus récent de la chaîne', async () => {
    const steps = await stepsOf(appWith([origin(), target(), child()]));
    assert.equal(steps.revision.state, 'fait');
    assert.equal(steps.revision.note, 'revision-a-valider');
    assert.deepEqual(steps.revision.origin, { runId: 'orig' });
    assert.equal(steps.revision.ruling.kind, 'envoi');
    assert.equal(steps.revision.ruling.targetRunId, 'root1');
    assert.equal(steps.revision.ruling.latestRunId, 'child1');
    assert.equal(steps.revision.ruling.sendState, 'to-validate');
    assert.equal(steps.revision.doneAt, '2026-11-24T12:20:00.000Z', 'fin du run le plus récent de la chaîne');
  });

  it('envoi rouvert (racine refusée) : étape à reprendre, revision-rouverte', async () => {
    const steps = await stepsOf(appWith([origin(), target({ marks: { decision: { outcome: 'refused', at: '2026-11-24T13:00:00.000Z' } } })]));
    assert.equal(steps.revision.state, 'a-reprendre');
    assert.equal(steps.revision.note, 'revision-rouverte');
    assert.equal(steps.revision.ruling.sendState, 'reopened');
  });

  it('envoi validé (racine acceptée) : étape faite sans rappel', async () => {
    const steps = await stepsOf(appWith([origin(), target({ marks: { decision: { outcome: 'accepted', at: '2026-11-24T13:00:00.000Z' } } })]));
    assert.equal(steps.revision.state, 'fait');
    assert.equal(steps.revision.note, null);
  });

  it('empreinte qui ne colle plus : envoi ignoré, étape à faire, origine = run porteur de questions', async () => {
    const steps = await stepsOf(appWith([origin(), target({}, 'f'.repeat(64))]));
    assert.equal(steps.revision.state, 'a-faire');
    assert.equal(steps.revision.ruling, null);
    assert.deepEqual(steps.revision.origin, { runId: 'orig' });
  });

  it('envoi en cours : étape en cours et POST de marque refusé en 409 running', async () => {
    const app = appWith([origin(), target(), child('EN_COURS')]);
    assert.equal((await stepsOf(app)).revision.state, 'en-cours');
    const refused = await send(app as unknown as TestApp, 'POST', 'facturation', 'revision', { state: 'fait' });
    assert.equal(refused.status, 409);
    assert.equal(refused.json.code, 'running');
    assert.deepEqual(calls, []);
  });
});

describe('ordre des runs et porte de lancement (#39)', () => {
  it('le run qui fait foi est le plus récent par createdAt, pas par début', async () => {
    const ancien = fakeRun('run-ancien', 'spec', 'facturation', 'ECHEC');
    const recent = fakeRun('run-recent', 'spec', 'facturation', 'OK');
    Object.assign(ancien.meta, { createdAt: '2026-11-24T10:01:00.000Z', startedAt: '2026-11-24T12:00:00.000Z' });
    Object.assign(recent.meta, { createdAt: '2026-11-24T10:09:00.000Z', startedAt: '2026-11-24T09:00:00.000Z' });
    runs = [ancien, recent];
    const json = await (await makeApp().request('/api/subjects/facturation', { headers: HOST })).json() as any;
    const spec = json.timeline.steps.find((step: { id: string }) => step.id === 'spec');
    assert.equal(spec.ruling.runId, 'run-recent');
    assert.equal(spec.state, 'fait');
  });

  it('LaunchGate : subject-mark n’attend jamais le résultat dans l’index', async () => {
    let looked = 0;
    const gate = new LaunchGate();
    const outcome = await gate.launch(async () => ({ ok: true, id: 'facturation' }), { command: 'subject-mark', subjectId: 'facturation', stepId: 'spec', state: 'fait', registryFile }, {
      get: () => { looked++; return undefined; }, ingest: () => { looked++; return undefined; },
    });
    assert.equal(outcome.busy, false);
    assert.equal(looked, 0);
    assert.equal(gate.errors.size, 0);
  });
});
