/// <reference lib="dom" />
// Envoi des questions d'un run à une action compatible (#30, ADR-0031, lot C) : POST /api/runs/:id/send, verrou de l'origine,
// validation de la révision (marque `accepted`), état des questions, boîte CR. Serveur réel sur un port libre ; le lanceur est
// simulé (jamais de CLI ni de claude) ; origines et cibles sont des meta.json écrits à la main.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { questionsFingerprint } from '../src/runs/questions.ts';
import type { Question } from '../src/runs/questions.ts';
import { cliArgs } from '../src/server/launcher.ts';
import type { LaunchRequest, Launcher } from '../src/server/launcher.ts';
import { startServer } from '../src/server/serve.ts';
import type { ServerHandle } from '../src/server/serve.ts';
import { runMeta } from './fixtures/runs/setup.ts';
import { waitUntil } from './helpers/wait.ts';

const SID = '0f8e2c1a-3333-4222-8333-44445555dddd';
const ENV_NAMES = ['AGENTICOS_SUBJECTS_DIR', 'AGENTICOS_RUNS_DIR', 'AGENTICOS_STATE_DIR', 'AGENTICOS_LOCK_DIR', 'CLAUDE_CONFIG_DIR'];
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
const post = (target: string, body: unknown) => send(target, { method: 'POST', headers: WRITE, body: JSON.stringify(body) });
const sendQuestions = (id: string, body: unknown) => post(`/api/runs/${id}/send`, body);
const decide = (id: string, outcome: string) => post(`/api/runs/${id}/decision`, { outcome });
const undecide = (id: string) => send(`/api/runs/${id}/decision`, { method: 'DELETE', headers: WRITE });
const detail = async (id: string): Promise<any> => (await send(`/api/runs/${encodeURIComponent(id)}`)).json;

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
  n, id: `q${n}`, text: `Question secrète ${n} ?`, type: 'unique',
  options: [{ id: 'A', label: 'Option A' }, { id: 'B', label: 'Option B' }],
  recommended: ['A'], reason: null, missingSource: null, source: null, theme: null, ref: null, blocking: true, origin: 'block', issue: null,
  ...patch,
});
const QUESTIONS = [q(1), q(2, { type: 'libre', options: [], recommended: [] })];
const FP = questionsFingerprint(QUESTIONS);

const stamp = () => new Date(Date.UTC(2026, 10, 23, 10, 0, ++counter)).toISOString();
const newId = (action: string) => `20261123-2${String(++counter).padStart(5, '0')}-${action}-${String(counter).padStart(4, '0')}`;
const snapshot = (extra: Record<string, unknown> = {}) => ({
  id: 'agent', label: 'Agent de test', provider: 'Fixture', runner: 'claude', cwd: work, params: [], timeoutMs: 60_000,
  allowedTools: ['Read'], outputs: [], source: { file: 'test', line: 1 }, prompt: 'Analyse.', ...extra,
});
const reviseSnapshot = () => snapshot({
  id: 'revise', label: 'Réviser', params: [{ name: 'retours', type: 'questions', required: true }],
});

async function writeRunMeta(id: string, patch: Record<string, unknown>): Promise<string> {
  mkdirSync(path.join(runsDir, id));
  const at = stamp();
  writeFileSync(path.join(runsDir, id, 'meta.json'), JSON.stringify(runMeta(id, {
    runner: 'claude', status: 'OK', cause: null, createdAt: at, startedAt: at, endedAt: at, durationMs: 1_000, pid: null, sessionId: SID,
    action: snapshot(), ...patch,
  })));
  await waitDetail(id);
  return id;
}

/** Origine finale A_REPONDRE portant les questions. */
const writeOrigin = (patch: Record<string, unknown> = {}, questions: Question[] | null = QUESTIONS) => writeRunMeta(newId('agent'), {
  status: 'A_REPONDRE', cause: 'questions', questions, questionsError: null, ...patch,
});

/** Racine de cible d'un envoi de `origin`. */
const writeTarget = (origin: string, patch: Record<string, unknown> = {}, ids = ['q1', 'q2'], fingerprint = FP) => writeRunMeta(newId('revise'), {
  action: reviseSnapshot(), params: { retours: 'texte composé' }, actionId: 'revise',
  questionsFrom: { runId: origin, fingerprint, ids }, ...patch,
});

const writeMarks = (id: string, marks: Record<string, unknown>) => writeFileSync(path.join(runsDir, id, 'marks.json'), JSON.stringify({ readAt: null, ...marks }));
const marksOf = (id: string) => JSON.parse(readFileSync(path.join(runsDir, id, 'marks.json'), 'utf8'));
const lockOf = async (id: string, locked: boolean) => waitDetail(id, (shown) => shown.send.lock.locked === locked);

before(async () => {
  for (const name of ENV_NAMES) savedEnv[name] = process.env[name];
  root = mkdtempSync(path.join(tmpdir(), 'agenticos-send-'));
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
    '    prompt: "Analyse."', '    allowedTools: [Read]',
    '  - id: revise', '    label: Réviser', '    runner: claude', `    cwd: ${JSON.stringify(work)}`,
    '    prompt: "Révise : {{retours}}"', '    allowedTools: [Read]', '    params:',
    '      - { name: retours, type: questions, required: true }', '',
  ].join('\n'));
  mkdirSync(path.join(root, 'sujets', 'sx'), { recursive: true });
  writeFileSync(path.join(root, 'sujets', 'sx', 'sujet.yaml'), [
    'titre: Sujet', 'parcours: produit', 'statut: actif', 'createdAt: 2026-11-24T10:00:00.000Z', '',
  ].join('\n'));
  Object.assign(process.env, {
    AGENTICOS_SUBJECTS_DIR: path.join(root, 'sujets'),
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

describe('cliArgs de send-questions', () => {
  it('valeurs collées à leur option, aucun texte de question', () => {
    const args = cliArgs({ command: 'send-questions', actionId: 'revise', originRunId: '20261123-200001-agent-0001', expect: FP, registryFile: 'r.yaml' }, 'cli.ts');
    assert.deepEqual(args, ['cli.ts', 'run', 'revise', '--questions-from=20261123-200001-agent-0001', `--expect=${FP}`, '--detach', '--registry', 'r.yaml']);
    assert.ok(!args.join(' ').includes('Question'));
  });
});

describe('POST /api/runs/:id/send', () => {
  it('202 { id } : le lanceur reçoit l’action, l’origine et l’empreinte, sans texte de question', async () => {
    const origin = await writeOrigin();
    launcher = async () => ({ ok: true, id: origin });
    calls.length = 0;
    const reply = await sendQuestions(origin, { target: 'revise', expect: FP });
    assert.equal(reply.status, 202, reply.body);
    assert.deepEqual(calls, [{ command: 'send-questions', actionId: 'revise', originRunId: origin, expect: FP, registryFile }]);
    assert.ok(!JSON.stringify(calls).includes('secrète'));
  });

  it('refus rapides : corps, action, questions changées, rien à envoyer', async () => {
    const origin = await writeOrigin();
    calls.length = 0;
    assert.equal((await sendQuestions(origin, { target: 'revise', expect: FP, texte: 'x' })).status, 400);
    assert.equal((await sendQuestions(origin, { target: 'revise', expect: 'abc' })).status, 400);
    assert.equal((await sendQuestions(origin, { target: 'inconnue', expect: FP })).status, 404);
    assert.equal((await sendQuestions(origin, { target: 'agent', expect: FP })).status, 404, 'action sans paramètre questions');
    const changed = await sendQuestions(origin, { target: 'revise', expect: 'a'.repeat(64) });
    assert.equal(changed.status, 409);
    assert.equal(changed.json.code, 'questions-changed');
    const bare = await writeOrigin({}, null);
    const none = await sendQuestions(bare, { target: 'revise', expect: FP });
    assert.equal(none.json.code, 'no-question');
    assert.equal(calls.length, 0, 'aucun lancement');
  });

  it('classement sans réponse d’un A_REPONDRE : 409 refused', async () => {
    const origin = await writeOrigin();
    writeMarks(origin, { decision: { outcome: 'refused', at: '2026-11-23T11:00:00.000Z' } });
    await waitDetail(origin, (shown) => shown.decision?.outcome === 'refused');
    assert.equal((await sendQuestions(origin, { target: 'revise', expect: FP })).json.code, 'refused');
  });

  it('CLI : refus de précondition → 409 cli-refused, doublon → 409 runId', async () => {
    const origin = await writeOrigin();
    launcher = async () => ({ ok: false, status: 409, error: 'envoi impossible', code: 'cli-refused', reason: 'x' });
    assert.equal((await sendQuestions(origin, { target: 'revise', expect: FP })).json.code, 'cli-refused');
    launcher = async () => ({ ok: false, status: 409, error: 'un envoi des questions de ce run est déjà en cours', runId: 'autre' });
    const dup = await sendQuestions(origin, { target: 'revise', expect: FP });
    assert.equal(dup.status, 409);
    assert.equal(dup.json.runId, 'autre');
  });
});

describe('verrou de l’origine', () => {
  it('envoi à valider : send → 409 locked (targetRunId), PUT answers et POST answer → 409 sent, détail grisé', async () => {
    const origin = await writeOrigin();
    const target = await writeTarget(origin);
    const shown = await lockOf(origin, true);
    assert.equal(shown.send.lock.targetRunId, target);
    assert.equal(shown.send.lock.state, 'to-validate');
    assert.equal(shown.questions.answerable.code, 'sent');
    assert.deepEqual(shown.sends.map((entry: any) => entry.rootId), [target]);
    assert.equal(shown.questionStates.q1.state, 'sent');
    const again = await sendQuestions(origin, { target: 'revise', expect: FP });
    assert.equal(again.status, 409);
    assert.equal(again.json.code, 'locked');
    assert.equal(again.json.targetRunId, target);
    const body = { expect: FP, answers: { q1: { state: 'answered', choice: ['A'] } }, note: '' };
    const put = await send(`/api/runs/${origin}/answers`, { method: 'PUT', headers: WRITE, body: JSON.stringify(body) });
    assert.equal(put.status, 409);
    assert.equal(put.json.code, 'sent');
    const answer = await post(`/api/runs/${origin}/answer`, body);
    assert.equal(answer.status, 409);
    assert.equal(answer.json.code, 'sent');
  });

  it('la cible voit son origine, sa racine et valide', async () => {
    const origin = await writeOrigin();
    const target = await writeTarget(origin);
    const shown = await waitDetail(target, (d) => d.target !== null);
    assert.equal(shown.target.originRunId, origin);
    assert.equal(shown.target.rootRunId, target);
    assert.equal(shown.target.state, 'to-validate');
    assert.equal(shown.target.validatable, true);
  });

  it('un run ordinaire dont le meta.json porte un questionsFrom ajouté à la main : ni cible, ni verrou', async () => {
    const origin = await writeOrigin();
    const fake = await writeRunMeta(newId('agent'), { questionsFrom: { runId: origin, fingerprint: FP, ids: ['q1'] } });
    const shown = await waitDetail(origin);
    assert.equal(shown.send.lock.locked, false);
    assert.equal((await detail(fake)).target, null);
    const reply = await decide(fake, 'accepted');
    assert.equal(reply.json.code, 'not-a-target');
  });

  it('questionsFrom mal formé : origine non verrouillée, erreur d’index, aucune exception', async () => {
    const origin = await writeOrigin();
    const bad = await writeTarget(origin, { questionsFrom: { runId: origin, fingerprint: 'zz', ids: [] } });
    const shown = await waitDetail(origin);
    assert.equal(shown.send.lock.locked, false);
    assert.equal((await detail(bad)).target, null);
    const health = (await send('/api/health')).json;
    assert.ok(health.errors.some((error: any) => error.id === `${bad}/questionsFrom`), JSON.stringify(health.errors));
    assert.equal((await decide(bad, 'accepted')).json.code, 'not-a-target');
  });

  it('questionsFrom qui désigne le run lui-même : ignoré avec une erreur d’index', async () => {
    const id = newId('revise');
    await writeRunMeta(id, { action: reviseSnapshot(), actionId: 'revise', questionsFrom: { runId: id, fingerprint: FP, ids: ['q1'] } });
    assert.equal((await detail(id)).target, null);
    assert.equal((await decide(id, 'accepted')).json.code, 'not-a-target');
    const health = (await send('/api/health')).json;
    assert.ok(health.errors.some((error: any) => error.id === `${id}/questionsFrom`));
  });

  it('empreinte qui ne colle plus : origine non verrouillée, avertissement sur les deux CR', async () => {
    const origin = await writeOrigin();
    const target = await writeTarget(origin, {}, ['q1', 'q2'], 'f'.repeat(64));
    const shown = await waitDetail(origin, (d) => d.send.warnings.length > 0);
    assert.equal(shown.send.lock.locked, false);
    assert.ok(shown.send.warnings[0].includes(target));
    const targetShown = await waitDetail(target, (d) => d.target !== null && d.target.warnings.length > 0);
    assert.ok(targetShown.target.warnings[0].includes(origin));
    assert.equal(targetShown.target.validatable, 'stale');
    assert.equal((await decide(target, 'accepted')).json.code, 'not-a-target');
  });
});

describe('validation de la révision', () => {
  it('accepted écrit la marque de la racine, libère l’origine, traite les questions déclarées, DELETE retire la marque', async () => {
    const origin = await writeOrigin();
    const target = await writeTarget(origin, { treatedQuestions: [{ id: 'q1', summary: 'Spec révisée' }] });
    await lockOf(origin, true);
    const reply = await decide(target, 'accepted');
    assert.equal(reply.status, 200, reply.body);
    assert.equal(reply.json.decision.outcome, 'accepted');
    assert.equal(marksOf(target).decision.outcome, 'accepted');
    const shown = await lockOf(origin, false);
    assert.equal(shown.send.lock.state, 'validated');
    assert.equal(shown.questionStates.q1.state, 'treated');
    assert.equal(shown.questionStates.q1.summary, 'Spec révisée');
    assert.equal(shown.questionStates.q2.state, 'untreated');
    assert.equal((await decide(target, 'accepted')).status, 200, 'idempotent');
    // Questions traitées exclues de la saisie : q1 hors de la consigne, q2 répondable.
    const put = await send(`/api/runs/${origin}/answers`, {
      method: 'PUT', headers: WRITE, body: JSON.stringify({ expect: FP, answers: { q2: { state: 'answered', text: 'ok' } }, note: '' }),
    });
    assert.equal(put.status, 200, put.body);
    assert.ok(!put.json.prompt.includes('Question secrète 1'));
    assert.ok(put.json.prompt.includes('Question secrète 2'));
    const removed = await undecide(target);
    assert.equal(removed.status, 200);
    assert.equal(removed.json.decision, null);
    assert.equal((await lockOf(origin, true)).send.lock.targetRunId, target);
  });

  it('point de revue : révision A_VALIDER, « Autoriser et continuer » écrit une suite, « Valider la révision » passe', async () => {
    const origin = await writeOrigin();
    const target = await writeTarget(origin, {
      status: 'A_VALIDER', cause: 'a-valider', proposals: [{ n: 1, tool: 'mcp__x__write', target: 'T', preview: 'p', previewTruncated: false, issue: null }],
    });
    const child = await writeRunMeta(newId('revise'), {
      action: reviseSnapshot(), actionId: 'revise', parentRunId: target, rootRunId: target,
      authorization: { allowed: [1], refused: [], tools: ['mcp__x__write'], at: '2026-11-23T10:30:00.000Z' },
    });
    const shown = await waitDetail(target, (d) => d.decision?.outcome === 'authorized');
    assert.equal(shown.target.validatable, true);
    assert.equal((await detail(child)).target.rootRunId, target);
    const reply = await decide(target, 'accepted');
    assert.equal(reply.status, 200, reply.body);
    // Une cible dont une suite autorisée a écrit se valide, elle ne se classe plus.
    await undecide(target);
    const refused = await decide(target, 'refused');
    assert.equal(refused.status, 409);
    assert.equal(refused.json.code, 'already-authorized');
  });

  it('suite : accepted sur une suite → not-a-target ; sur un envoi antérieur rouvert → superseded', async () => {
    const origin = await writeOrigin();
    const first = await writeTarget(origin, { status: 'ECHEC', cause: 'x' });
    const second = await writeTarget(origin);
    await waitDetail(first, (d) => d.target?.validatable === 'superseded');
    assert.equal((await decide(first, 'accepted')).json.code, 'superseded');
    assert.equal((await decide(second, 'accepted')).status, 200);
    const child = await writeRunMeta(newId('revise'), { action: reviseSnapshot(), actionId: 'revise', parentRunId: second, rootRunId: second });
    assert.equal((await decide(child, 'accepted')).json.code, 'not-a-target');
  });

  it('chaîne dont le dernier run est TIMEOUT → failed ; EN_COURS → running ; classée → already-decided', async () => {
    const origin = await writeOrigin();
    const failed = await writeTarget(origin, { status: 'TIMEOUT', cause: 'délai' });
    assert.equal((await decide(failed, 'accepted')).json.code, 'failed');
    const origin2 = await writeOrigin();
    const running = await writeTarget(origin2, { status: 'EN_COURS', endedAt: null, pid: process.pid, startedAt: new Date().toISOString() });
    assert.equal((await decide(running, 'accepted')).json.code, 'running');
    assert.equal((await decide(running, 'refused')).json.code, 'running');
    const origin3 = await writeOrigin();
    const done = await writeTarget(origin3);
    assert.equal((await decide(done, 'refused')).status, 200, 'Classer une cible OK : le refus existant');
    assert.equal((await decide(done, 'accepted')).json.code, 'already-decided');
    assert.equal((await lockOf(origin3, false)).send.lock.state, 'reopened');
    assert.equal((await decide(origin3, 'accepted')).json.code, 'not-a-target');
  });

  it('refus sur une racine acceptée → already-decided', async () => {
    const origin = await writeOrigin();
    const target = await writeTarget(origin);
    assert.equal((await decide(target, 'accepted')).status, 200);
    const reply = await decide(target, 'refused');
    assert.equal(reply.status, 409);
    assert.equal(reply.json.code, 'already-decided');
  });
});

describe('corrections de revue', () => {
  it('superseded : comparaison par date lue, envois écartés ignorés', async () => {
    const origin = await writeOrigin();
    // Chaîne de caractères plus grande, instant plus ancien : le décalage horaire ne trompe pas la comparaison.
    const first = await writeTarget(origin, { createdAt: '2026-11-23T12:00:00.000+01:00' });
    const second = await writeTarget(origin, { createdAt: '2026-11-23T11:30:00.000Z' });
    await waitDetail(first, (d) => d.target?.validatable === 'superseded');
    assert.equal((await decide(first, 'accepted')).json.code, 'superseded');
    assert.equal((await decide(second, 'accepted')).status, 200);
    const origin2 = await writeOrigin();
    const kept = await writeTarget(origin2);
    await writeTarget(origin2, {}, ['q1'], 'f'.repeat(64));
    await waitDetail(origin2, (d) => d.send.warnings.length > 0);
    assert.equal((await decide(kept, 'accepted')).status, 200, 'l’envoi écarté ne supplante rien');
  });

  it('marque accepted sur un run non racine : refus → 409 already-decided, pas 503', async () => {
    const origin = await writeOrigin();
    writeMarks(origin, { decision: { outcome: 'accepted', at: '2026-11-23T11:00:00.000Z' } });
    await waitDetail(origin, (d) => d.marks.decision?.outcome === 'accepted');
    const reply = await decide(origin, 'refused');
    assert.equal(reply.status, 409);
    assert.equal(reply.json.code, 'already-decided');
  });

  it('page sujet : unread passe les mêmes drapeaux d’envoi que la boîte', async () => {
    const origin = await writeOrigin({ subjectId: 'sx' });
    await writeTarget(origin, { subjectId: 'sx' });
    await lockOf(origin, true);
    const subjects = (await send('/api/subjects')).json.items as { id: string; unread: number }[];
    assert.equal(subjects.find((item) => item.id === 'sx')!.unread, 1, 'origine verrouillée exclue, cible à valider comptée');
  });
});

describe('routes sans rapport', () => {
  it('Rejouer une cible → not-replayable ; POST /api/runs → questions-only ; /api/actions marque l’action', async () => {
    const origin = await writeOrigin();
    const target = await writeTarget(origin);
    const replay = await post(`/api/runs/${target}/replay`, {});
    assert.equal(replay.status, 409);
    assert.equal(replay.json.code, 'not-replayable');
    const launch = await post('/api/runs', { actionId: 'revise', params: { retours: 'x' } });
    assert.equal(launch.status, 409);
    assert.equal(launch.json.code, 'questions-only');
    const actions = (await send('/api/actions')).json.items;
    assert.equal(actions.find((a: any) => a.id === 'revise').questionsOnly, true);
    assert.equal('questionsOnly' in actions.find((a: any) => a.id === 'agent'), false);
  });

  it('un run sans envoi garde ses champs, avec les valeurs vides des nouveaux', async () => {
    const plain = await writeOrigin({}, null);
    const shown = await waitDetail(plain);
    assert.deepEqual(shown.send, { compatible: [], preview: null, lock: { locked: false, targetRunId: null, state: null }, unavailable: null, warnings: [] });
    assert.deepEqual(shown.questionStates, {});
    assert.deepEqual(shown.sends, []);
    assert.equal(shown.target, null);
  });

  it('origine : actions compatibles et aperçu (compte, brouillons, octets)', async () => {
    const origin = await writeOrigin();
    const shown = await waitDetail(origin);
    assert.deepEqual(shown.send.compatible, [{ id: 'revise', label: 'Réviser' }]);
    assert.equal(shown.send.preview.count, 2);
    assert.equal(shown.send.preview.withDraft, 0);
    assert.ok(shown.send.preview.bytes > 100);
  });
});

describe('boîte CR (D56)', () => {
  const inbox = async () => (await send('/api/inbox')).json.items.map((item: any) => item.id) as string[];

  it('origine verrouillée hors boîte ; cible finie sans marque dans la boîte, lue ou non ; validation la retire', async () => {
    const origin = await writeOrigin();
    assert.ok((await inbox()).includes(origin), 'A_REPONDRE avec questions : dans la boîte');
    const target = await writeTarget(origin);
    await lockOf(origin, true);
    let ids = await inbox();
    assert.ok(!ids.includes(origin), 'origine verrouillée hors boîte');
    assert.ok(ids.includes(target), 'cible à valider dans la boîte');
    assert.equal((await post(`/api/runs/${target}/read`, {})).status, 200);
    ids = await inbox();
    assert.ok(ids.includes(target), 'lue, elle reste tant que non validée');
    await decide(target, 'accepted');
    await lockOf(origin, false);
    ids = await inbox();
    assert.ok(!ids.includes(target), 'validée et lue : sortie');
    assert.ok(ids.includes(origin), 'questions non traitées : l’origine revient (ADR-0025)');
  });
});

describe('vague de corrections finale (#30)', () => {
  const inbox = async () => (await send('/api/inbox')).json.items.map((item: any) => item.id) as string[];

  it('I2 : envoi A TIMEOUT puis envoi B validé : A sort de la boîte une fois lu', async () => {
    const origin = await writeOrigin();
    const first = await writeTarget(origin, { status: 'TIMEOUT', cause: 'délai' });
    const second = await writeTarget(origin);
    await waitDetail(first, (d) => d.target?.validatable === 'superseded');
    assert.equal((await post(`/api/runs/${first}/read`, {})).status, 200);
    assert.ok(!(await inbox()).includes(first), 'envoi dépassé lu : règle ordinaire, hors boîte');
    assert.ok((await inbox()).includes(second), 'le dernier envoi attend sa validation');
    assert.equal((await decide(second, 'accepted')).status, 200);
  });

  it('M3 : DELETE decision retire une marque accepted sans passer par checkDecidable', async () => {
    const run = await writeRunMeta(newId('agent'), { status: 'OK' });
    writeMarks(run, { decision: { outcome: 'accepted', at: '2026-11-23T11:00:00.000Z' } });
    await waitDetail(run, (d) => d.marks.decision?.outcome === 'accepted');
    const reply = await undecide(run);
    assert.equal(reply.status, 200, reply.body);
    assert.equal(marksOf(run).decision ?? null, null);
  });

  it('M8 : reponses.json illisible : 409 answers-unreadable, aucun lancement', async () => {
    const origin = await writeOrigin();
    writeFileSync(path.join(runsDir, origin, 'reponses.json'), '{ cassé');
    calls.length = 0;
    const reply = await sendQuestions(origin, { target: 'revise', expect: FP });
    assert.equal(reply.status, 409);
    assert.equal(reply.json.code, 'answers-unreadable');
    assert.equal(calls.length, 0);
  });

  it('M9 : origine classée ou réponses déjà parties : le détail porte la raison, rien ne l’annonce prête', async () => {
    const refused = await writeOrigin();
    writeMarks(refused, { decision: { outcome: 'refused', at: '2026-11-23T11:00:00.000Z' } });
    const shownRefused = await waitDetail(refused, (d) => d.decision?.outcome === 'refused');
    assert.equal(shownRefused.send.unavailable.code, 'refused');
    assert.match(shownRefused.send.unavailable.reason, /classées sans réponse/);
    const answered = await writeOrigin();
    writeFileSync(path.join(runsDir, answered, 'reponses.json'), JSON.stringify({
      schemaVersion: 1, fingerprint: FP, updatedAt: '2026-11-23T11:00:00.000Z', sentAt: '2026-11-23T11:01:00.000Z', childRunId: null, note: '', answers: {},
    }));
    const shownAnswered = await waitDetail(answered, (d) => d.send?.unavailable?.code === 'already-answered');
    assert.equal(shownAnswered.send.unavailable.code, 'already-answered');
    const free = await waitDetail(await writeOrigin(), (d) => d.send !== undefined);
    assert.equal(free.send.unavailable, null);
  });

  it('M2 : meta.params non textuel : ni 503 ni aperçu null', async () => {
    const origin = await writeOrigin({ params: { objet: 5, texte: 'ok' } });
    const shown = await waitDetail(origin, (d) => d.send?.compatible?.length > 0);
    assert.notEqual(shown.send.preview, null, 'aperçu présent');
    launcher = async () => ({ ok: true, id: origin });
    assert.equal((await sendQuestions(origin, { target: 'revise', expect: FP })).status, 202);
  });

  it('ruling 17 : un envoi en vol verrouille l’origine : le second envoi et la réponse reçoivent 409 busy, puis le verrou tombe', async () => {
    const origin = await writeOrigin();
    let release: (() => void) | undefined;
    launcher = () => new Promise((resolve) => {
      release = () => resolve({ ok: true, id: origin });
    });
    calls.length = 0;
    const first = sendQuestions(origin, { target: 'revise', expect: FP });
    await waitUntil(() => calls.length === 1 || undefined, { what: 'premier lancement en vol' });
    const second = await sendQuestions(origin, { target: 'revise', expect: FP });
    assert.equal(second.status, 409);
    assert.equal(second.json.code, 'busy');
    const answer = await post(`/api/runs/${origin}/answer`, { expect: FP, answers: { q1: { state: 'answered', choice: ['A'] } }, note: '' });
    assert.equal(answer.status, 409);
    assert.equal(answer.json.code, 'busy');
    release?.();
    assert.equal((await first).status, 202);
    launcher = async () => ({ ok: true, id: origin });
    assert.notEqual((await sendQuestions(origin, { target: 'revise', expect: FP })).json?.code, 'busy', 'verrou libéré');
  });
});
