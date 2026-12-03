// GET /api/decide (#41, ADR-0038, D187, D191, D192, D216 à D218) : la file calculée à la lecture, sur un jeu des quatre types.
// Serveur réel sur un port libre, registre du lot A, sujets et runs écrits à la main ; jamais de claude.

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { questionsFingerprint } from '../src/runs/questions.ts';
import type { Question } from '../src/runs/questions.ts';
import { startServer } from '../src/server/serve.ts';
import type { ServerHandle } from '../src/server/serve.ts';
import { runMeta } from './fixtures/runs/setup.ts';
import { waitUntil } from './helpers/wait.ts';

const SID = '0f8e2c1a-3333-4222-8333-44445555eeee';
const ENV_NAMES = ['AGENTICOS_SUBJECTS_DIR', 'AGENTICOS_RUNS_DIR', 'AGENTICOS_STATE_DIR', 'AGENTICOS_LOCK_DIR', 'CLAUDE_CONFIG_DIR'];
const savedEnv: Record<string, string | undefined> = {};
const fixtureRegistry = readFileSync(path.join(import.meta.dirname, 'fixtures', 'decide', 'actions.yaml'), 'utf8');
/**
 * Forme de /api/inbox sur le jeu de ce fichier, figée contre les régressions (D192). Générée par le code courant, elle ne
 * prouve pas l'égalité avec `main`. Régénérer : supprimer la fixture puis `GENERATE_INBOX=1 node --test test/decide-route.test.ts`.
 */
const FROZEN_INBOX = path.join(import.meta.dirname, 'fixtures', 'decide', 'inbox-main.json');

let root: string;
let runsDir: string;
let subjectsDir: string;
let work: string;
let server: ServerHandle;
let counter = 0;

interface Reply { status: number; json: any; body: string }

function get(target: string): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port: server.port, path: target, headers: { host: `127.0.0.1:${server.port}` }, setHost: false }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => (body += chunk));
      res.on('end', () => {
        let json: unknown = null;
        try { json = JSON.parse(body); } catch { /* texte */ }
        resolve({ status: res.statusCode ?? 0, json, body });
      });
    });
    req.on('error', reject);
    req.end();
  });
}

const q = (n: number, blocking: boolean): Question => ({
  n, id: `q${n}`, text: `Question ${n} ?`, type: 'unique', options: [{ id: 'A', label: 'A' }, { id: 'B', label: 'B' }],
  recommended: ['A'], reason: null, missingSource: null, source: null, theme: null, ref: null, blocking, origin: 'block', issue: null,
});
const QUESTIONS = [q(1, true), q(2, false)];
const FP = questionsFingerprint(QUESTIONS);
const REVISE_PARAMS = [{ name: 'retours', type: 'questions', required: true }];

const snapshot = (actionId: string, extra: Record<string, unknown> = {}) => ({
  id: actionId, label: actionId, provider: 'Fixture', runner: 'claude', cwd: work, params: [], timeoutMs: 60_000,
  allowedTools: ['Read'], outputs: [], source: { file: 'test', line: 1 }, prompt: 'Test.', ...extra,
});
const stamp = (minute: number) => new Date(Date.UTC(2026, 10, 27, 10, minute, 0)).toISOString();

async function writeRun(actionId: string, minute: number, patch: Record<string, unknown> = {}, extra: Record<string, unknown> = {}): Promise<string> {
  const id = `20261127-1${String(++counter).padStart(5, '0')}-${actionId}-${String(counter).padStart(4, '0')}`;
  mkdirSync(path.join(runsDir, id));
  writeFileSync(path.join(runsDir, id, 'meta.json'), JSON.stringify(runMeta(id, {
    runner: 'claude', status: 'OK', cause: null, createdAt: stamp(minute), startedAt: stamp(minute), endedAt: stamp(minute), durationMs: 1_000,
    pid: null, sessionId: null, actionId, action: snapshot(actionId, extra), ...patch,
  })));
  await waitUntil(async () => ((await get(`/api/runs/${id}`)).status === 200 ? true : undefined), { what: `détail de ${id}` });
  return id;
}

const writeMarks = (id: string, marks: Record<string, unknown>) => writeFileSync(path.join(runsDir, id, 'marks.json'), JSON.stringify({ readAt: null, ...marks }));
const queue = async () => (await get('/api/decide')).json as { items: any[]; total: number; byKind: Record<string, number> };
const find = (list: { items: any[] }, id: string) => list.items.find((item) => item.run.id === id);
const until = <T>(read: () => Promise<T>, ok: (value: T) => boolean, what: string): Promise<T> =>
  waitUntil(async () => { const value = await read(); return ok(value) ? value : undefined; }, { what });

before(async () => {
  for (const name of ENV_NAMES) savedEnv[name] = process.env[name];
  root = mkdtempSync(path.join(tmpdir(), 'agenticos-decide-route-'));
  runsDir = path.join(root, 'runs');
  subjectsDir = path.join(root, 'sujets');
  work = path.join(root, 'work');
  const config = path.join(root, 'config');
  const site = path.join(root, 'site');
  for (const dir of [runsDir, path.join(root, 'state'), work, site, path.join(config, 'projects', 'C--work'), path.join(subjectsDir, 'sx')]) mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(site, 'index.html'), '<!doctype html><title>test</title>');
  writeFileSync(path.join(config, 'projects', 'C--work', `${SID}.jsonl`), '{}\n');
  writeFileSync(path.join(subjectsDir, 'sx', 'sujet.yaml'), [
    'titre: Sujet de test', 'parcours: parcours-test', 'statut: actif', 'createdAt: 2026-11-24T10:00:00.000Z', 'jira: [IDT-1]', '',
  ].join('\n'));
  // Sujets des cas limites : deux sujets pour une même clé (ambigu), un sujet à etapes.json illisible.
  for (const [id, jira] of [['sa', 'IDT-7'], ['sb', 'IDT-7'], ['sz', 'IDT-8']] as const) {
    mkdirSync(path.join(subjectsDir, id), { recursive: true });
    writeFileSync(path.join(subjectsDir, id, 'sujet.yaml'), [`titre: Sujet ${id}`, 'parcours: parcours-test', 'statut: actif', 'createdAt: 2026-11-24T10:00:00.000Z', `jira: [${jira}]`, ''].join('\n'));
  }
  writeFileSync(path.join(subjectsDir, 'sz', 'etapes.json'), '{ pas du json');
  const registryFile = path.join(root, 'actions.yaml');
  // `cwd` du registre = celui des instantanés : sinon Autoriser est refusé (cwd-changed).
  const withCwd = fixtureRegistry.replaceAll('    runner: claude', `    runner: claude\n    cwd: ${JSON.stringify(work)}`);
  writeFileSync(registryFile, withCwd.replace('\nparcours:', [
    '  - id: revise', '    label: Réviser', '    runner: claude', `    cwd: ${JSON.stringify(work)}`, '    prompt: "Révise : {{retours}}"', '    params:',
    '      - { name: retours, type: questions, required: true }', '', 'parcours:',
  ].join('\n')));
  Object.assign(process.env, {
    AGENTICOS_SUBJECTS_DIR: subjectsDir, AGENTICOS_RUNS_DIR: runsDir, AGENTICOS_STATE_DIR: path.join(root, 'state'),
    AGENTICOS_LOCK_DIR: path.join(root, 'verrou'), CLAUDE_CONFIG_DIR: config,
  });
  server = await startServer({
    port: 0, distDir: site, webDir: path.join(root, 'pas-de-web'), registryFile,
    launch: async () => ({ ok: false, status: 503, error: 'non simulé' }),
  });
});

after(async () => {
  await server?.close();
  for (const name of ENV_NAMES) {
    if (savedEnv[name] === undefined) delete process.env[name];
    else process.env[name] = savedEnv[name];
  }
  try { rmSync(root, { recursive: true, force: true }); } catch { /* Windows */ }
});

const PROPOSAL = { n: 1, tool: 'mcp__test__ecrire', target: 'T', preview: 'p', previewTruncated: false, issue: null };
const WRITE_TOOLS = { proposableTools: ['mcp__test__ecrire'] };

describe('GET /api/decide', () => {
  it('quatre types : chacun dans son groupe, plus ancien d’abord ; révision sur sa racine, validable', async () => {
    const recette = await writeRun('recette-test', 5, { params: { ticket: 'IDT-1' } }, { provides: 'recette' });
    const proposal = await writeRun('ecriture-test', 4, { status: 'A_VALIDER', cause: 'a-valider', sessionId: SID, proposals: [PROPOSAL] }, WRITE_TOOLS);
    const noSession = await writeRun('ecriture-test', 3, { status: 'A_VALIDER', cause: 'a-valider', sessionId: null, proposals: [PROPOSAL] }, WRITE_TOOLS);
    const question = await writeRun('questions-test', 2, { status: 'A_REPONDRE', cause: 'questions', questions: QUESTIONS, questionsError: null });
    const origin = await writeRun('questions-test', 1, { status: 'A_REPONDRE', cause: 'questions', questions: QUESTIONS, questionsError: null });
    const root1 = await writeRun('revise', 6, { params: { retours: 'x' }, questionsFrom: { runId: origin, fingerprint: FP, ids: ['q1', 'q2'] } }, { params: REVISE_PARAMS });
    const last = await writeRun('revise', 7, { parentRunId: root1, rootRunId: root1 }, { params: REVISE_PARAMS });
    const list = await until(queue, (value) => [last, recette, noSession, proposal].every((id) => find(value, id) !== undefined), 'file complète');

    assert.deepEqual(list.items.map((item) => item.kind), ['question', 'proposition', 'proposition', 'revision', 'recette']);
    assert.deepEqual(list.items.map((item) => item.run.id), [question, noSession, proposal, last, recette]);
    assert.equal(list.total, 5);
    assert.deepEqual(list.byKind, { question: 1, proposition: 2, revision: 1, recette: 1, pieces: 0, brouillon: 0 });
    assert.equal(find(list, origin), undefined, 'origine verrouillée par l’envoi : absente');

    const asked = find(list, question);
    assert.deepEqual(asked.questions, { total: 2, blocking: 1 });
    assert.equal(asked.decideOn, question);
    assert.equal(asked.waitingSince, stamp(2));
    assert.equal(asked.subject, null);

    const review = find(list, last);
    assert.equal(review.decideOn, root1, 'le geste vise la racine de la chaîne');
    assert.equal(review.validatable, true);
    assert.equal(find(list, root1), undefined, 'un seul élément par chaîne : le dernier run');

    const granted = find(list, proposal);
    assert.equal(granted.proposals.total, 1);
    assert.equal(granted.proposals.grantable, 1);
    assert.equal(granted.proposals.authorizable, true);
    assert.deepEqual(granted.proposals.tools, ['mcp__test__ecrire']);
    assert.equal(find(list, noSession).proposals.authorizable, false, 'sans session : pas d’autorisation');

    assert.deepEqual(find(list, recette).subject, { id: 'sx', title: 'Sujet de test', inferred: true });
  });

  it('chaîne en échec : validatable false, decideOn reste la racine', async () => {
    const origin = await writeRun('questions-test', 11, { status: 'A_REPONDRE', cause: 'questions', questions: QUESTIONS, questionsError: null });
    const rootId = await writeRun('revise', 12, { status: 'ECHEC', cause: 'erreur', params: { retours: 'x' }, questionsFrom: { runId: origin, fingerprint: FP, ids: ['q1'] } }, { params: REVISE_PARAMS });
    const list = await until(queue, (value) => find(value, rootId) !== undefined, 'révision en échec');
    const item = find(list, rootId);
    assert.equal(item.kind, 'revision');
    assert.equal(item.decideOn, rootId);
    assert.equal(item.validatable, false);
  });

  it('recette : lue, présente ; marquée (doneAt, classedAt), mal formée, ECHEC, sans rôle', async () => {
    const done = await writeRun('recette-test', 21, {}, { provides: 'recette' });
    const classed = await writeRun('recette-test', 22, {}, { provides: 'recette' });
    const broken = await writeRun('recette-test', 23, {}, { provides: 'recette' });
    const failed = await writeRun('recette-test', 24, { status: 'ECHEC', cause: 'erreur' }, { provides: 'recette' });
    const read = await writeRun('recette-test', 25, {}, { provides: 'recette' });
    const plain = await writeRun('questions-test', 26, {}, {});
    writeMarks(done, { recette: { doneAt: stamp(30) } });
    writeMarks(classed, { recette: { classedAt: stamp(30) } });
    writeMarks(broken, { recette: { doneAt: stamp(30), classedAt: stamp(31) } });
    writeMarks(read, { readAt: stamp(40) });
    const list = await until(queue, (value) => find(value, read) !== undefined && find(value, done) === undefined && find(value, classed) === undefined, 'marques relues');
    assert.equal(find(list, read).kind, 'recette', 'une recette lue reste à faire');
    assert.equal(find(list, broken).kind, 'recette', 'marque mal formée : la recette reste');
    assert.equal(find(list, failed), undefined);
    assert.equal(find(list, plain), undefined, 'run sans rôle recette');
  });

  it('suite d’une recette (instantané sans provides) : la racine sort, la suite finie entre ; suite d’une autre action : absente', async () => {
    const first = await writeRun('recette-test', 31, {}, { provides: 'recette' });
    const next = await writeRun('recette-test', 32, { parentRunId: first, rootRunId: first, status: 'PARTIEL' });
    const other = await writeRun('questions-test', 33, { parentRunId: first, rootRunId: first });
    const list = await until(queue, (value) => find(value, next) !== undefined, 'suite de recette');
    assert.equal(find(list, first), undefined, 'avec suite : sortie (D217)');
    assert.equal(find(list, next).kind, 'recette');
    assert.equal(find(list, other), undefined, 'autre action : pas une recette');
  });

  it('étape du sujet marquée fait après le run : absente ; run postérieur à la marque : présent (D218)', async () => {
    const early = await writeRun('recette-test', 41, { params: { ticket: 'IDT-1' } }, { provides: 'recette' });
    const late = await writeRun('recette-test', 51, { params: { ticket: 'IDT-1' } }, { provides: 'recette' });
    await until(queue, (value) => find(value, early) !== undefined && find(value, late) !== undefined, 'deux recettes');
    writeFileSync(path.join(subjectsDir, 'sx', 'etapes.json'), JSON.stringify({ schemaVersion: 1, marks: { recette: { state: 'fait', at: stamp(45) } } }));
    const list = await until(queue, (value) => find(value, early) === undefined, 'marque d’étape relue');
    assert.equal(find(list, late).kind, 'recette', 'marque d’étape antérieure au run : sans effet');
  });
});

describe('cas limites du rattachement au sujet', () => {
  it('sujet ambigu ou introuvable : subject null, la recette reste dans la file', async () => {
    const ambiguous = await writeRun('recette-test', 61, { params: { ticket: 'IDT-7' } }, { provides: 'recette' });
    const missing = await writeRun('recette-test', 62, { subjectId: 'inconnu' }, { provides: 'recette' });
    const list = await until(queue, (value) => find(value, ambiguous) !== undefined && find(value, missing) !== undefined, 'recettes sans sujet');
    assert.equal(find(list, ambiguous).subject, null);
    assert.equal(find(list, missing).subject, null);
  });

  it('etapes.json illisible : la recette reste, avec son sujet', async () => {
    const run = await writeRun('recette-test', 63, { params: { ticket: 'IDT-8' } }, { provides: 'recette' });
    const list = await until(queue, (value) => find(value, run) !== undefined, 'recette du sujet à etapes.json illisible');
    assert.equal(find(list, run).kind, 'recette');
    assert.deepEqual(find(list, run).subject, { id: 'sz', title: 'Sujet sz', inferred: true });
  });
});

describe('lecture seule et /api/inbox (D192)', () => {
  const files = (dir: string): string[] => readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => {
      const file = path.join(entry.parentPath, entry.name);
      const stats = statSync(file);
      return `${file}:${stats.mtimeMs}:${stats.size}`;
    })
    .sort();

  it('GET /api/decide n’écrit aucun fichier (runs, sujets, état)', async () => {
    await queue();
    const before = files(root);
    await queue();
    await queue();
    assert.deepEqual(files(root), before);
  });

  it('forme de GET /api/inbox figée contre les régressions, octet pour octet', async () => {
    const reply = await get('/api/inbox');
    assert.equal(reply.status, 200);
    if (process.env.GENERATE_INBOX === '1' && !existsSync(FROZEN_INBOX)) writeFileSync(FROZEN_INBOX, reply.body);
    assert.equal(reply.body, readFileSync(FROZEN_INBOX, 'utf8'));
  });
});
