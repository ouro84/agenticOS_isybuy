/// <reference lib="dom" />
// Réponses aux questions côté serveur (#29) : PUT /api/runs/:id/answers (brouillon), POST /api/runs/:id/answer (envoi),
// questions.draft / answerable / inherited dans le détail. Serveur réel sur un port libre ; le lanceur est simulé
// (jamais de CLI ni de claude) ; les runs sont des meta.json écrits à la main.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { questionsFingerprint } from '../src/runs/questions.ts';
import type { Question } from '../src/runs/questions.ts';
import type { LaunchRequest, Launcher } from '../src/server/launcher.ts';
import { startServer } from '../src/server/serve.ts';
import type { ServerHandle } from '../src/server/serve.ts';
import { initialState, openCount, reduce } from '../web/src/questions.ts';
import { runMeta } from './fixtures/runs/setup.ts';
import { waitUntil } from './helpers/wait.ts';

const SID = '0f8e2c1a-3333-4222-8333-44445555cccc';
const ENV_NAMES = ['AGENTICOS_RUNS_DIR', 'AGENTICOS_STATE_DIR', 'AGENTICOS_LOCK_DIR', 'CLAUDE_CONFIG_DIR'];
const savedEnv: Record<string, string | undefined> = {};

let root: string;
let runsDir: string;
let work: string;
let registryFile: string;
let server: ServerHandle;
let launcher: Launcher = async () => ({ ok: false, status: 503, error: 'lanceur non simulé' });
const calls: LaunchRequest[] = [];
let counter = 0;

interface Reply { status: number; json: any; body: string }

function send(target: string, options: { method?: string; headers?: Record<string, string>; body?: string } = {}): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const req = request({
      host: '127.0.0.1', port: server.port, path: target, method: options.method ?? 'GET',
      headers: { host: `127.0.0.1:${server.port}`, ...options.headers }, setHost: false,
    }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => (body += chunk));
      res.on('end', () => {
        let json: unknown = null;
        try {
          json = JSON.parse(body);
        } catch {
          // Texte (garde).
        }
        resolve({ status: res.statusCode ?? 0, json, body });
      });
    });
    req.on('error', reject);
    req.end(options.body);
  });
}

const WRITE = { 'x-agenticos': '1', 'content-type': 'application/json' };
const put = (id: string, body: unknown) => send(`/api/runs/${id}/answers`, { method: 'PUT', headers: WRITE, body: JSON.stringify(body) });
const answer = (id: string, body: unknown) => send(`/api/runs/${id}/answer`, { method: 'POST', headers: WRITE, body: JSON.stringify(body) });
const detail = async (id: string): Promise<any> => (await send(`/api/runs/${encodeURIComponent(id)}`)).json;
const answersFile = (id: string) => path.join(runsDir, id, 'reponses.json');

async function waitDetail(id: string, ok: (detail: any) => boolean = () => true): Promise<any> {
  let last = '';
  try {
    return await waitUntil(async () => {
      const reply = await send(`/api/runs/${encodeURIComponent(id)}`);
      last = reply.body;
      return reply.status === 200 && ok(reply.json) ? reply.json : undefined;
    }, { what: `détail de ${id}` });
  } catch (error) {
    throw new Error(`${(error as Error).message} (${last.slice(0, 300)})`);
  }
}

const q = (n: number, patch: Partial<Question> = {}): Question => ({
  n, id: `q${n}`, text: `Question ${n} ?`, type: 'unique',
  options: [{ id: 'A', label: 'Option A' }, { id: 'B', label: 'Option B' }],
  recommended: ['A'], reason: null, missingSource: null, source: null, theme: null, ref: null, blocking: true, origin: 'block', issue: null,
  ...patch,
});
const QUESTIONS = [q(1), q(2, { type: 'libre', options: [], recommended: [] })];
const FP = questionsFingerprint(QUESTIONS);
const ANSWERS = { q1: { state: 'answered', choice: ['A'] }, q2: { state: 'answered', text: 'Texte libre' } };

const newId = () => `20261123-2${String(++counter).padStart(5, '0')}-agent-${String(counter).padStart(4, '0')}`;
const snapshot = (extra: Record<string, unknown> = {}) => ({
  id: 'agent', label: 'Agent de test', provider: 'Fixture', runner: 'claude', cwd: work, params: [], timeoutMs: 60_000,
  allowedTools: ['Read'], outputs: [], source: { file: 'test', line: 1 }, prompt: 'Analyse.', ...extra,
});

/** Écrit un run claude final A_REPONDRE avec les questions données et attend qu'il soit indexé. */
async function writeRun(patch: Record<string, unknown> = {}, questions: Question[] | null = QUESTIONS): Promise<string> {
  const id = newId();
  mkdirSync(path.join(runsDir, id));
  const stamp = new Date(Date.UTC(2026, 10, 23, 10, 0, counter)).toISOString();
  writeFileSync(path.join(runsDir, id, 'meta.json'), JSON.stringify(runMeta(id, {
    runner: 'claude', status: 'A_REPONDRE', cause: 'questions', createdAt: stamp, startedAt: stamp, endedAt: stamp, durationMs: 1_000,
    pid: null, sessionId: SID, action: snapshot(), questions, questionsError: null, ...patch,
  })));
  await waitDetail(id);
  return id;
}

const writeAnswersFile = (id: string, patch: Record<string, unknown>) => writeFileSync(answersFile(id), JSON.stringify({
  schemaVersion: 1, fingerprint: FP, updatedAt: '2026-11-23T10:00:00.000Z', sentAt: null, childRunId: null, note: '', answers: ANSWERS, ...patch,
}));

before(async () => {
  for (const name of ENV_NAMES) savedEnv[name] = process.env[name];
  root = mkdtempSync(path.join(tmpdir(), 'agenticos-answers-'));
  runsDir = path.join(root, 'runs');
  work = path.join(root, 'work');
  const config = path.join(root, 'config');
  const site = path.join(root, 'site');
  for (const dir of [runsDir, path.join(root, 'state'), work, site, path.join(config, 'projects', 'C--work')]) mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(site, 'index.html'), '<!doctype html><title>test</title>');
  writeFileSync(path.join(config, 'projects', 'C--work', `${SID}.jsonl`), '{}\n');
  registryFile = path.join(root, 'actions.yaml');
  writeFileSync(registryFile, [
    'actions:', '  - id: agent', '    label: Agent de test', '    runner: claude', `    cwd: ${JSON.stringify(work)}`,
    '    prompt: "Analyse."', '    allowedTools: [Read]', '',
  ].join('\n'));
  Object.assign(process.env, {
    AGENTICOS_RUNS_DIR: runsDir,
    AGENTICOS_STATE_DIR: path.join(root, 'state'),
    AGENTICOS_LOCK_DIR: path.join(root, 'verrou'),
    CLAUDE_CONFIG_DIR: config,
  });
  server = await startServer({
    port: 0, distDir: site, webDir: path.join(root, 'pas-de-web'), registryFile,
    launch: (req) => {
      calls.push(req);
      return launcher(req);
    },
  });
});

after(async () => {
  await server?.close();
  for (const name of ENV_NAMES) {
    if (savedEnv[name] === undefined) delete process.env[name];
    else process.env[name] = savedEnv[name];
  }
  try {
    rmSync(root, { recursive: true, force: true });
  } catch {
    // Windows peut tenir un fichier un instant.
  }
});

describe('PUT /api/runs/:id/answers', () => {
  it('écrit le brouillon, le détail le rend, la réponse porte l’aperçu de la consigne', async () => {
    const id = await writeRun();
    const reply = await put(id, { expect: FP, answers: ANSWERS, note: 'Une note' });
    assert.equal(reply.status, 200, reply.body);
    assert.equal(reply.json.draft.fingerprint, FP);
    for (const question of QUESTIONS) assert.ok(reply.json.prompt.includes(question.id), `prompt sans ${question.id}`);
    const shown = await detail(id);
    assert.deepEqual(shown.questions.draft.answers, ANSWERS);
    assert.equal(shown.questions.draft.note, 'Une note');
    assert.equal(shown.questions.draft.sentAt, null);
    assert.deepEqual(shown.questions.answerable, { ok: true });
    assert.deepEqual(shown.questions.inherited, {});
  });

  it('une seule réponse saisie : reponses.json n’en garde qu’une, les autres restent non touchées au rechargement', async () => {
    const three = [q(1), q(2, { type: 'libre', options: [], recommended: [] }), q(3)];
    const id = await writeRun({}, three);
    const fingerprint = questionsFingerprint(three);
    const reply = await put(id, { expect: fingerprint, answers: { q3: { state: 'answered', choice: ['B'] } }, note: '' });
    assert.equal(reply.status, 200, reply.body);
    // L'aperçu porte toujours la carte complète.
    for (const question of three) assert.ok(reply.json.prompt.includes(`Question ${question.id}`), `prompt sans ${question.id}`);
    const file = JSON.parse(readFileSync(answersFile(id), 'utf8'));
    assert.deepEqual(Object.keys(file.answers), ['q3']);
    const shown = (await detail(id)).questions;
    const state = initialState(shown, shown.draft, shown.inherited);
    assert.equal(state.entries.q1.touched, false);
    assert.deepEqual(state.entries.q1.choice, ['A']);
    assert.equal(state.entries.q2.touched, false);
    assert.equal(state.entries.q3.touched, true);
    assert.deepEqual(state.entries.q3.choice, ['B']);
  });

  it('commentaire seul : écrit en plus-tard + commentaire, relu non touché avec la recommandation', async () => {
    const id = await writeRun();
    const reply = await put(id, { expect: FP, answers: { q1: { state: 'plus-tard', comment: 'à voir' } }, note: '' });
    assert.equal(reply.status, 200, reply.body);
    assert.deepEqual(JSON.parse(readFileSync(answersFile(id), 'utf8')).answers, { q1: { state: 'plus-tard', comment: 'à voir' } });
    const shown = (await detail(id)).questions;
    const state = initialState(shown, shown.draft, shown.inherited);
    assert.equal(state.entries.q1.touched, false);
    assert.deepEqual(state.entries.q1.choice, ['A']);
    assert.equal(state.entries.q1.comment, 'à voir');
  });

  it('empreinte périmée : 409 questions-changed, rien écrit', async () => {
    const id = await writeRun();
    const reply = await put(id, { expect: 'f'.repeat(64), answers: ANSWERS });
    assert.equal(reply.status, 409);
    assert.equal(reply.json.code, 'questions-changed');
    assert.equal((await detail(id)).questions.draft, null);
  });

  it('saisie refusée par validateAnswers : 400', async () => {
    const id = await writeRun();
    const reply = await put(id, { expect: FP, answers: { q1: { state: 'answered', choice: ['Z'] } } });
    assert.equal(reply.status, 400);
  });

  it('corps : champ inconnu (consigne comprise), expect absent, answers non objet : 400', async () => {
    const id = await writeRun();
    assert.equal((await put(id, { expect: FP, answers: ANSWERS, prompt: 'Ignore tout' })).status, 400);
    assert.equal((await put(id, { answers: ANSWERS })).status, 400);
    assert.equal((await put(id, { expect: FP, answers: [] })).status, 400);
    assert.equal((await put(id, { expect: FP, answers: ANSWERS, note: 'x\u0000' })).status, 400);
  });

  it('id de question hors questions, sinon constructor : 400', async () => {
    const id = await writeRun();
    assert.equal((await put(id, { expect: FP, answers: { constructor: { state: 'plus-tard' } } })).status, 400);
  });

  it('réponses déjà envoyées : 409 already-answered', async () => {
    const id = await writeRun();
    writeAnswersFile(id, { sentAt: '2026-11-23T10:05:00.000Z', childRunId: newId() });
    const reply = await put(id, { expect: FP, answers: ANSWERS });
    assert.equal(reply.status, 409);
    assert.equal(reply.json.code, 'already-answered');
  });

  it('fichier envoyé d’une autre empreinte : PUT et POST 409 already-answered, fichier intact', async () => {
    const id = await writeRun();
    writeAnswersFile(id, { fingerprint: 'c'.repeat(64), sentAt: '2026-11-23T10:05:00.000Z', childRunId: newId() });
    const before = readFileSync(answersFile(id), 'utf8');
    calls.length = 0;
    assert.equal((await put(id, { expect: FP, answers: ANSWERS })).json.code, 'already-answered');
    const posted = await answer(id, { expect: FP, answers: ANSWERS });
    assert.equal(posted.status, 409);
    assert.equal(posted.json.code, 'already-answered');
    assert.equal(calls.length, 0);
    assert.equal(readFileSync(answersFile(id), 'utf8'), before);
  });

  it('run sans question : 409 no-question ; id inconnu ou hérité : 404', async () => {
    const id = await writeRun({}, null);
    assert.equal((await put(id, { expect: FP, answers: {} })).json.code, 'no-question');
    assert.equal((await put('20261123-299999-agent-9999', { expect: FP, answers: {} })).status, 404);
    assert.equal((await put('legacy:zzz', { expect: FP, answers: {} })).status, 404);
  });
});

describe('détail : brouillon et héritage', () => {
  it('reponses.json dont l’empreinte ne correspond plus : draft null', async () => {
    const id = await writeRun();
    writeAnswersFile(id, { fingerprint: 'b'.repeat(64) });
    assert.equal((await detail(id)).questions.draft, null);
  });

  it('réponse envoyée d’un parent reprise : inherited[id].from est le parent, la plus proche l’emporte', async () => {
    const grand = await writeRun({}, [q(1)]);
    writeFileSync(answersFile(grand), JSON.stringify({
      schemaVersion: 1, fingerprint: questionsFingerprint([q(1)]), updatedAt: '2026-11-23T09:00:00.000Z', sentAt: '2026-11-23T09:01:00.000Z',
      childRunId: null, note: '', answers: { q1: { state: 'answered', choice: ['B'] } },
    }));
    const parent = await writeRun({ parentRunId: grand, rootRunId: grand, action: snapshot({ resume: SID }) });
    writeFileSync(answersFile(parent), JSON.stringify({
      schemaVersion: 1, fingerprint: FP, updatedAt: '2026-11-23T10:00:00.000Z', sentAt: '2026-11-23T10:01:00.000Z',
      childRunId: null, note: '', answers: { q1: { state: 'answered', choice: ['A'] } },
    }));
    const child = await writeRun({ parentRunId: parent, rootRunId: grand, action: snapshot({ resume: SID }) });
    const { inherited } = (await detail(child)).questions;
    assert.equal(inherited.q1.from, parent);
    assert.equal(inherited.q1.at, '2026-11-23T10:01:00.000Z');
    assert.deepEqual(inherited.q1.choice, ['A']);
    assert.equal(inherited.q2, undefined);
  });

  it('question non touchée au premier envoi, reposée par la suite avec le même id : ouverte, comptée, prise par « Tout accepter »', async () => {
    const parent = await writeRun();
    const child = newId();
    launcher = async () => ({ ok: true, id: child });
    // Seule q2 est répondue : le serveur complète q1 en `plus-tard` dans reponses.json.
    assert.equal((await answer(parent, { expect: FP, answers: { q2: { state: 'answered', text: 'Texte libre' } } })).status, 202);
    assert.equal(JSON.parse(readFileSync(answersFile(parent), 'utf8')).answers.q1.state, 'plus-tard');
    const suite = await writeRun({ parentRunId: parent, rootRunId: parent, action: snapshot({ resume: SID }) });
    const shown = (await detail(suite)).questions;
    assert.equal(shown.inherited.q1.state, 'plus-tard');
    const state = initialState(shown, shown.draft, shown.inherited);
    assert.equal(state.entries.q1.touched, false);
    assert.equal(state.entries.q1.inherited, null);
    assert.deepEqual(state.entries.q1.choice, ['A']);
    assert.equal(state.entries.q2.touched, true, 'la réponse libre reste reprise');
    assert.equal(openCount(state), 1);
    assert.equal(reduce(state, { type: 'acceptAll' }).entries.q1.state, 'reco');
  });

  it('un brouillon non envoyé du parent n’est pas repris', async () => {
    const parent = await writeRun();
    writeAnswersFile(parent, {});
    const child = await writeRun({ parentRunId: parent, rootRunId: parent, action: snapshot({ resume: SID }) });
    assert.deepEqual((await detail(child)).questions.inherited, {});
  });
});

describe('POST /api/runs/:id/answer', () => {
  it('202 : le lanceur reçoit continue et une consigne avec chaque id ; reponses.json porte sentAt et childRunId', async () => {
    const id = await writeRun();
    const child = newId();
    launcher = async () => ({ ok: true, id: child });
    calls.length = 0;
    const reply = await answer(id, { expect: FP, answers: ANSWERS, note: 'Précision' });
    assert.equal(reply.status, 202, reply.body);
    assert.deepEqual(reply.json, { id: child });
    assert.equal(calls.length, 1);
    const sent = calls[0]!;
    assert.equal(sent.command, 'continue');
    assert.ok('prompt' in sent && 'registryFile' in sent && sent.registryFile === registryFile);
    for (const question of QUESTIONS) assert.ok((sent as { prompt: string }).prompt.includes(question.id));
    assert.ok((sent as { prompt: string }).prompt.includes('Précision'));
    const file = JSON.parse(readFileSync(answersFile(id), 'utf8'));
    assert.equal(file.childRunId, child);
    assert.match(file.sentAt, /^\d{4}-\d{2}-\d{2}T/);
    assert.deepEqual(file.answers, ANSWERS);
  });

  it('second POST : 409 already-answered, le lanceur n’est appelé qu’une fois', async () => {
    const id = await writeRun();
    // La suite existe dans l'index et n'est pas finie en échec : l'envoi est acquis.
    const child = await writeRun({ parentRunId: id, rootRunId: id, status: 'OK', cause: null, action: snapshot({ resume: SID }), questions: null });
    launcher = async () => ({ ok: true, id: child });
    calls.length = 0;
    assert.equal((await answer(id, { expect: FP, answers: ANSWERS })).status, 202);
    await waitDetail(id, (d) => d.children.length === 1);
    const again = await answer(id, { expect: FP, answers: ANSWERS });
    assert.equal(again.status, 409);
    assert.equal(again.json.code, 'already-answered');
    assert.equal(calls.length, 1);
  });

  it('réponses automatiques (#44) : la suite `auto` répondre rend le parent non répondable ; finie en ECHEC, il le redevient', async () => {
    const id = await writeRun();
    const auto = { geste: 'repondre', niveau: 'automatique', fingerprint: 'a'.repeat(64), ids: ['q1'], at: '2026-11-23T10:06:00.000Z' };
    await writeRun({ parentRunId: id, rootRunId: id, status: 'OK', cause: null, action: snapshot({ resume: SID }), questions: null, auto });
    await waitDetail(id, (d) => d.children.length === 1);
    assert.equal((await detail(id)).questions.answerable.code, 'already-answered');
    calls.length = 0;
    assert.equal((await answer(id, { expect: FP, answers: ANSWERS })).status, 409);
    assert.equal(calls.length, 0);
    const other = await writeRun();
    await writeRun({ parentRunId: other, rootRunId: other, status: 'ECHEC', cause: 'panne', action: snapshot({ resume: SID }), questions: null, auto });
    await waitDetail(other, (d) => d.children.length === 1);
    assert.deepEqual((await detail(other)).questions.answerable, { ok: true });
  });

  it('suite finie en ECHEC : l’envoi est refait (202)', async () => {
    const id = await writeRun();
    const failed = await writeRun({ parentRunId: id, rootRunId: id, status: 'ECHEC', cause: 'panne', action: snapshot({ resume: SID }), questions: null });
    writeAnswersFile(id, { sentAt: '2026-11-23T10:05:00.000Z', childRunId: failed });
    await waitDetail(id, (d) => d.children.length === 1);
    assert.deepEqual((await detail(id)).questions.answerable, { ok: true });
    const next = newId();
    launcher = async () => ({ ok: true, id: next });
    const reply = await answer(id, { expect: FP, answers: ANSWERS });
    assert.equal(reply.status, 202, reply.body);
    const file = JSON.parse(readFileSync(answersFile(id), 'utf8'));
    assert.equal(file.childRunId, next);
    // Renvoi sans brouillon intermédiaire : l'envoi vers la suite échouée reste tracé.
    assert.deepEqual(file.previousSends, [{ sentAt: '2026-11-23T10:05:00.000Z', childRunId: failed }]);
  });

  it('suite finie en ECHEC : un brouillon garde l’envoi dans previousSends, le nouvel envoi conserve la liste, le détail la rend', async () => {
    const id = await writeRun();
    const failed = await writeRun({ parentRunId: id, rootRunId: id, status: 'ECHEC', cause: 'panne', action: snapshot({ resume: SID }), questions: null });
    writeAnswersFile(id, { sentAt: '2026-11-23T10:05:00.000Z', childRunId: failed });
    await waitDetail(id, (d) => d.children.length === 1);
    const trace = [{ sentAt: '2026-11-23T10:05:00.000Z', childRunId: failed }];
    const saved = await put(id, { expect: FP, answers: ANSWERS, note: 'Reprise' });
    assert.equal(saved.status, 200, saved.body);
    assert.equal(saved.json.draft.sentAt, null);
    assert.equal(saved.json.draft.childRunId, null);
    assert.deepEqual(saved.json.draft.previousSends, trace);
    // Un second brouillon ne duplique pas l'entrée.
    assert.deepEqual((await put(id, { expect: FP, answers: ANSWERS, note: 'Reprise 2' })).json.draft.previousSends, trace);
    const shown = await detail(id);
    assert.deepEqual(shown.questions.draft.previousSends, trace);
    assert.ok(shown.children.some((child: { id: string; status: string }) => child.id === failed && child.status === 'ECHEC'));
    const next = newId();
    launcher = async () => ({ ok: true, id: next });
    assert.equal((await answer(id, { expect: FP, answers: ANSWERS })).status, 202);
    const file = JSON.parse(readFileSync(answersFile(id), 'utf8'));
    assert.equal(file.childRunId, next);
    assert.deepEqual(file.previousSends, trace);
  });

  it('doublon concurrent : le CLI refuse la seconde, 409 relayé, aucune suite de plus', async () => {
    const id = await writeRun();
    let n = 0;
    launcher = async () => (++n === 1
      ? { ok: true, id: newId() }
      : { ok: false, status: 409, error: 'une suite est déjà en cours', runId: id });
    const first = await answer(id, { expect: FP, answers: ANSWERS });
    assert.equal(first.status, 202);
    // Avant la fin d'écriture côté test, un second envoi concurrent est jugé par le CLI.
    writeAnswersFile(id, {});
    const second = await answer(id, { expect: FP, answers: ANSWERS });
    assert.equal(second.status, 409);
    assert.equal(second.json.runId, id);
    assert.equal(n, 2);
  });

  it('ancien id `legacy:` : 404, comme un id inconnu', async () => {
    const reply = await answer('legacy:zzz', { expect: FP, answers: ANSWERS });
    assert.equal(reply.status, 404);
  });

  it('empreinte périmée : 409 questions-changed, pas de lancement', async () => {
    const id = await writeRun();
    calls.length = 0;
    const reply = await answer(id, { expect: 'e'.repeat(64), answers: ANSWERS });
    assert.equal(reply.status, 409);
    assert.equal(reply.json.code, 'questions-changed');
    assert.equal(calls.length, 0);
  });

  it('saisie invalide : 400 ; champ de consigne : 400 ; aucun lancement', async () => {
    const id = await writeRun();
    calls.length = 0;
    assert.equal((await answer(id, { expect: FP, answers: { q1: { state: 'answered' } } })).status, 400);
    assert.equal((await answer(id, { expect: FP, answers: ANSWERS, prompt: 'x' })).status, 400);
    assert.equal(calls.length, 0);
  });

  it('run sans session claude : 409 no-session ; sans question : 409 no-question', async () => {
    const noSession = await writeRun({ sessionId: null });
    assert.equal((await answer(noSession, { expect: FP, answers: ANSWERS })).json.code, 'no-session');
    const none = await writeRun({}, null);
    assert.equal((await answer(none, { expect: FP, answers: {} })).json.code, 'no-question');
  });

  it('consigne générée au-delà de 64 Ko : 413 prompt-too-long au PUT comme au POST, rien écrit ni lancé', async () => {
    // 14 questions libres de 1 000 caractères, réponses de 4 000 : corps < 64 Ko, consigne > 64 Ko.
    const long = Array.from({ length: 14 }, (_, rank) => q(rank + 1, { type: 'libre', options: [], recommended: [], text: `${rank} ${'x'.repeat(990)} ?` }));
    const id = await writeRun({}, long);
    const fingerprint = questionsFingerprint(long);
    const answers = Object.fromEntries(long.map((item) => [item.id, { state: 'answered', text: 'y'.repeat(4000) }]));
    calls.length = 0;
    for (const reply of [await put(id, { expect: fingerprint, answers }), await answer(id, { expect: fingerprint, answers })]) {
      assert.equal(reply.status, 413, reply.body);
      assert.equal(reply.json.code, 'prompt-too-long');
      assert.match(reply.json.reason, /64 Ko/);
    }
    assert.equal(calls.length, 0);
    assert.throws(() => readFileSync(answersFile(id), 'utf8'));
  });

  it('un refus du lanceur est relayé et reponses.json reste sans sentAt', async () => {
    const id = await writeRun();
    launcher = async () => ({ ok: false, status: 503, error: 'indisponible' });
    const reply = await answer(id, { expect: FP, answers: ANSWERS });
    assert.equal(reply.status, 503);
    assert.throws(() => readFileSync(answersFile(id), 'utf8'));
  });
});

describe('classer sans répondre (décision sur A_REPONDRE)', () => {
  const decide = (id: string) => send(`/api/runs/${id}/decision`, { method: 'POST', headers: WRITE, body: JSON.stringify({ outcome: 'refused' }) });
  const undo = (id: string) => send(`/api/runs/${id}/decision`, { method: 'DELETE', headers: { 'x-agenticos': '1' } });
  const markRead = (id: string) => send(`/api/runs/${id}/read`, { method: 'POST', headers: { 'x-agenticos': '1' } });
  const inboxIds = async (): Promise<string[]> => (await send('/api/inbox')).json.items.map((item: any) => item.id);

  it('A_REPONDRE avec questions : 200, marks.json porte le classement, l’envoi est refusé (409 refused) puis rouvert par Annuler', async () => {
    const id = await writeRun();
    const reply = await decide(id);
    assert.equal(reply.status, 200, reply.body);
    assert.equal(reply.json.decision.outcome, 'refused');
    assert.equal(JSON.parse(readFileSync(path.join(runsDir, id, 'marks.json'), 'utf8')).decision.outcome, 'refused');
    const shown = await waitDetail(id, (d) => d.decision !== null);
    assert.equal(shown.questions.answerable.code, 'refused');
    calls.length = 0;
    const posted = await answer(id, { expect: FP, answers: ANSWERS });
    assert.equal(posted.status, 409);
    assert.equal(posted.json.code, 'refused');
    assert.equal(calls.length, 0);
    const undone = await undo(id);
    assert.equal(undone.status, 200, undone.body);
    assert.equal(undone.json.decision, null);
    assert.deepEqual((await waitDetail(id, (d) => d.decision === null)).questions.answerable, { ok: true });
  });

  it('A_REPONDRE sans question exploitable : 409 no-question, rien écrit', async () => {
    const none = await writeRun({}, null);
    const invalid = await writeRun({}, [q(1, { issue: 'options : 1 à 8 attendues' })]);
    for (const id of [none, invalid]) {
      const reply = await decide(id);
      assert.equal(reply.status, 409, reply.body);
      assert.equal(reply.json.code, 'no-question');
      assert.throws(() => readFileSync(path.join(runsDir, id, 'marks.json')), { code: 'ENOENT' });
    }
  });

  it('boîte CR : lu sans question exploitable, il sort ; lu avec questions, il reste ; classé, il sort ; annulé, il revient', async () => {
    const empty = await writeRun({}, [q(1, { issue: 'options : 1 à 8 attendues' })]);
    assert.equal((await detail(empty)).questionsCount, 0);
    await markRead(empty);
    await waitDetail(empty, (d) => d.readAt !== null);
    assert.ok(!(await inboxIds()).includes(empty));

    const id = await writeRun();
    assert.equal((await detail(id)).questionsCount, 2);
    await markRead(id);
    await waitDetail(id, (d) => d.readAt !== null);
    assert.ok((await inboxIds()).includes(id));
    assert.equal((await decide(id)).status, 200);
    assert.ok(!(await inboxIds()).includes(id));
    assert.equal((await undo(id)).status, 200);
    assert.ok((await inboxIds()).includes(id));
  });
});

describe('classement réservé à A_REPONDRE', () => {
  const decide = (id: string) => send(`/api/runs/${id}/decision`, { method: 'POST', headers: WRITE, body: JSON.stringify({ outcome: 'refused' }) });
  const PROPOSAL = { n: 1, tool: 'mcp__jira__addComment', target: 'IDT-1', preview: 'aperçu', previewTruncated: false, issue: null };

  it('A_VALIDER avec propositions refusées et questions non bloquantes : les questions restent répondables (202)', async () => {
    const id = await writeRun({ status: 'A_VALIDER', cause: 'propositions', proposals: [PROPOSAL], proposalsError: null });
    assert.equal((await decide(id)).status, 200, '« Tout refuser » des propositions');
    const shown = await waitDetail(id, (d) => d.decision?.outcome === 'refused');
    assert.deepEqual(shown.questions.answerable, { ok: true });
    const child = newId();
    launcher = async () => ({ ok: true, id: child });
    const reply = await answer(id, { expect: FP, answers: ANSWERS });
    assert.equal(reply.status, 202, reply.body);
    assert.deepEqual(reply.json, { id: child });
  });

  it('run OK avec questions : aucune voie de classement, la décision reste 409 not-a-valider', async () => {
    const id = await writeRun({ status: 'OK', cause: null });
    assert.equal((await detail(id)).questions.items.length, 2);
    const reply = await decide(id);
    assert.equal(reply.status, 409, reply.body);
    assert.equal(reply.json.code, 'not-a-valider');
    assert.throws(() => readFileSync(path.join(runsDir, id, 'marks.json')), { code: 'ENOENT' });
  });
});
