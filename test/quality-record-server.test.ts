/// <reference lib="dom" />
// Mesure de qualité enregistrée par middleware (#42, ADR-0039, D220) : après Autoriser, Refuser, Répondre, Valider la révision
// et Recette faite, et seulement sur une réponse de succès. Chaque geste est rejoué avec quatre états du magasin de marques
// (réel, recorder absent, qui échoue, qui lève) : réponse (statut, en-têtes, corps) et effets (marks.json hors `qualite`,
// meta.json, appels du lanceur) doivent rester identiques. Serveur réel sur un port libre ; le lanceur est simulé.

import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { after, afterEach, before, describe, it, mock } from 'node:test';
import { LiveRegistry } from '../src/registry/live.ts';
import { questionsFingerprint } from '../src/runs/questions.ts';
import type { Question } from '../src/runs/questions.ts';
import { createApp } from '../src/server/app.ts';
import type { LaunchRequest, Launcher } from '../src/server/launcher.ts';
import { startServer } from '../src/server/serve.ts';
import type { ServerHandle } from '../src/server/serve.ts';
import { runMeta } from './fixtures/runs/setup.ts';
import { waitUntil } from './helpers/wait.ts';

const SID = '0f8e2c1a-3333-4222-8333-44445555eeee';
const T1 = 'mcp__claude_ai_Atlassian_MCP__editJiraIssue';
const T2 = 'mcp__claude_ai_Atlassian_MCP__addOrEditJiraIssueComment';
const ENV_NAMES = ['AGENTICOS_RUNS_DIR', 'AGENTICOS_STATE_DIR', 'AGENTICOS_LOCK_DIR', 'CLAUDE_CONFIG_DIR'];
const savedEnv: Record<string, string | undefined> = {};
const execFileAsync = promisify(execFile);
const WRITE = { 'x-agenticos': '1', 'content-type': 'application/json' };

let root: string;
let runsDir: string;
let work: string;
let registryFile: string;
let siteDir: string;
let server: ServerHandle;
let launcher: Launcher = async () => ({ ok: false, status: 503, error: 'lanceur non simulé' });
const calls: LaunchRequest[] = [];
let counter = 0;

interface Reply { status: number; json: any; body: string; headers: Record<string, string> }

function send(target: string, options: { method?: string; headers?: Record<string, string>; body?: string } = {}): Promise<Reply> {
  return new Promise<Reply>((resolve, reject) => {
    const req = request({
      host: '127.0.0.1', port: server.port, path: target, method: options.method ?? 'GET',
      headers: { host: `127.0.0.1:${server.port}`, ...options.headers }, setHost: false,
    }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => (body += chunk));
      res.on('end', () => {
        let json: unknown = null;
        try { json = JSON.parse(body); } catch { /* texte */ }
        const headers: Record<string, string> = {};
        for (const [name, value] of Object.entries(res.headers)) if (typeof value === 'string' && !['date', 'connection', 'keep-alive'].includes(name)) headers[name] = value;
        resolve({ status: res.statusCode ?? 0, json, body, headers });
      });
    });
    req.on('error', reject);
    req.end(options.body);
  }).then(async (reply) => {
    if ((options.method ?? 'GET') !== 'GET') await new Promise((resolve) => setImmediate(resolve)); // l'écriture différée du serveur est partie avant la lecture du client
    return reply;
  });
}

const post = (target: string, body: unknown) => send(target, { method: 'POST', headers: WRITE, body: typeof body === 'string' ? body : JSON.stringify(body) });
const del = (target: string) => send(target, { method: 'DELETE', headers: { 'x-agenticos': '1' } });
const detail = async (id: string): Promise<any> => (await send(`/api/runs/${encodeURIComponent(id)}`)).json;
const authorize = async (id: string, body: Record<string, unknown>) => post(`/api/runs/${id}/authorize`, { expect: (await detail(id)).proposals.fingerprint, ...body });
const answer = (id: string, body: unknown) => post(`/api/runs/${id}/answer`, body);
const decide = (id: string, body: unknown = { outcome: 'refused' }) => post(`/api/runs/${id}/decision`, body);
const marksOf = (id: string): any => {
  try { return JSON.parse(readFileSync(path.join(runsDir, id, 'marks.json'), 'utf8')); } catch { return null; }
};
const qualiteOf = (id: string): unknown => marksOf(id)?.qualite ?? null;

async function waitDetail(id: string): Promise<any> {
  return waitUntil(async () => {
    const reply = await send(`/api/runs/${encodeURIComponent(id)}`);
    return reply.status === 200 ? reply.json : undefined;
  }, { what: `détail de ${id}` });
}

const q = (n: number, patch: Partial<Question> = {}): Question => ({
  n, id: `q${n}`, text: `Question ${n} ?`, type: 'unique',
  options: [{ id: 'A', label: 'Option A' }, { id: 'B', label: 'Option B' }],
  recommended: ['A'], reason: null, missingSource: null, source: null, theme: null, ref: null, blocking: true, origin: 'block', issue: null,
  ...patch,
});
const QUESTIONS = [q(1), q(2, { type: 'libre', options: [], recommended: [] })];
const FP = questionsFingerprint(QUESTIONS);
const TEL_QUEL = { q1: { state: 'answered', choice: ['A'] }, q2: { state: 'answered', text: 'Texte libre' } };

const newId = (action = 'agent') => `20261127-2${String(++counter).padStart(5, '0')}-${action}-${String(counter).padStart(4, '0')}`;
const snapshot = (extra: Record<string, unknown> = {}) => ({
  id: 'agent', label: 'Agent de test', provider: 'Fixture', runner: 'claude', cwd: work, params: [], timeoutMs: 60_000,
  allowedTools: ['Read'], outputs: [], source: { file: 'test', line: 1 }, prompt: 'Analyse.', proposableTools: [T1, T2], ...extra,
});
const proposal = (n: number, tool: string, patch: Record<string, unknown> = {}) => ({
  n, tool, target: `IDT-${n}`, preview: `aperçu ${n}`, previewTruncated: false, issue: null, ...patch,
});

async function writeRun(patch: Record<string, unknown> = {}, action = 'agent', marks?: Record<string, unknown>): Promise<string> {
  const id = newId(action);
  mkdirSync(path.join(runsDir, id));
  if (marks) writeFileSync(path.join(runsDir, id, 'marks.json'), JSON.stringify({ readAt: null, ...marks }));
  const at = new Date(Date.UTC(2026, 10, 27, 10, 0, counter)).toISOString();
  writeFileSync(path.join(runsDir, id, 'meta.json'), JSON.stringify(runMeta(id, {
    runner: 'claude', status: 'A_VALIDER', cause: 'à valider', createdAt: at, startedAt: at, endedAt: at, durationMs: 1_000,
    pid: null, sessionId: SID, action: snapshot(), proposals: [proposal(1, T1), proposal(2, T2)], proposalsError: null, authorization: null,
    ...patch,
  })));
  await waitDetail(id);
  return id;
}
const writeProposalRun = () => writeRun();
const writeQuestionRun = () => writeRun({ status: 'A_REPONDRE', cause: 'questions', questions: QUESTIONS, questionsError: null, proposals: null });
const writeRecette = (patch: Record<string, unknown> = {}) => writeRun({
  proposals: null, status: 'OK', cause: null, action: snapshot({ id: 'recette', provides: 'recette' }), actionId: 'recette', ...patch,
}, 'recette');
const writeTarget = async () => {
  const origin = await writeQuestionRun();
  const target = await writeRun({
    status: 'OK', cause: null, proposals: null, action: snapshot({ id: 'revise', params: [{ name: 'retours', type: 'questions', required: true }] }),
    params: { retours: 'texte composé' }, actionId: 'revise', questionsFrom: { runId: origin, fingerprint: FP, ids: ['q1', 'q2'] },
  }, 'revise');
  return { target, origin };
};

// --- états du magasin de marques ---

type Variant = 'reel' | 'absent' | 'echoue' | 'leve';
const store = () => server.marks as unknown as Record<string, unknown>;
function setVariant(variant: Variant): void {
  delete store().recordQuality;
  delete store().clearQuality;
  if (variant === 'absent') { store().recordQuality = undefined; store().clearQuality = undefined; }
  if (variant === 'echoue') {
    store().recordQuality = () => ({ ok: false, error: 'écriture refusée' });
    store().clearQuality = () => ({ ok: false, error: 'écriture refusée' });
  }
  if (variant === 'leve') {
    store().recordQuality = () => { throw new Error('boum'); };
    store().clearQuality = () => { throw new Error('boum'); };
  }
}
const VARIANTS: Variant[] = ['reel', 'absent', 'echoue', 'leve'];

/** Rend une réponse et ses effets sous une forme comparable entre deux runs jumeaux (ids et dates normalisés). */
const norm = (text: string, ids: string[]) => {
  let out = text;
  ids.forEach((id, i) => { out = out.split(id).join(`<R${i}>`); });
  out = out.replace(/(<<<|>>>)[0-9a-f]{16}/g, '$1<delim>');
  return out.replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z/g, '<at>');
};
function snapshotOf(reply: Reply, ids: string[]) {
  const effects = ids.map((id) => {
    const marks = marksOf(id);
    if (marks) delete marks.qualite;
    const empty = marks !== null && Object.keys(marks).length === 1 && marks.readAt === null;
    return { marks: marks === null || empty ? null : norm(JSON.stringify(marks), ids), meta: norm(readFileSync(path.join(runsDir, id, 'meta.json'), 'utf8'), ids) };
  });
  return {
    status: reply.status, headers: reply.headers, body: norm(reply.body, ids), effects,
    calls: norm(JSON.stringify(calls), ids),
  };
}

/** Rejoue `scenario` sous chaque état du magasin ; chaque rejeu a ses propres runs. Rend les résultats par état. */
async function underAllVariants<T>(scenario: () => Promise<{ reply: Reply; ids: string[]; extra?: T }>) {
  const out = {} as Record<Variant, { snap: ReturnType<typeof snapshotOf>; ids: string[]; extra?: T }>;
  for (const variant of VARIANTS) {
    setVariant(variant);
    calls.length = 0;
    const { reply, ids, extra } = await scenario();
    out[variant] = { snap: snapshotOf(reply, ids), ids, extra };
    assert.ok(calls.length <= 1, `un seul appel au lanceur par geste (${variant}) : ${calls.length}`);
  }
  setVariant('reel');
  return out;
}
function assertSameResponse(out: Record<Variant, { snap: ReturnType<typeof snapshotOf> }>) {
  for (const variant of VARIANTS) assert.deepEqual(out[variant].snap, out.reel.snap, `réponse et effets identiques sous « ${variant} »`);
}

before(async () => {
  for (const name of ENV_NAMES) savedEnv[name] = process.env[name];
  root = mkdtempSync(path.join(tmpdir(), 'agenticos-quality-record-'));
  runsDir = path.join(root, 'runs');
  work = path.join(root, 'work');
  const config = path.join(root, 'config');
  const site = path.join(root, 'site');
  siteDir = site;
  for (const dir of [runsDir, path.join(root, 'state'), work, site, path.join(config, 'projects', 'C--work')]) mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(site, 'index.html'), '<!doctype html><title>test</title>');
  writeFileSync(path.join(config, 'projects', 'C--work', `${SID}.jsonl`), '{}\n');
  registryFile = path.join(root, 'actions.yaml');
  writeFileSync(registryFile, [
    'actions:',
    '  - id: agent', '    label: Agent de test', '    runner: claude', `    cwd: ${JSON.stringify(work)}`,
    '    prompt: "Analyse."', '    allowedTools: [Read]', `    proposable_tools: [${T1}, ${T2}]`,
    '  - id: revise', '    label: Réviser', '    runner: claude', `    cwd: ${JSON.stringify(work)}`,
    '    prompt: "Révise : {{retours}}"', '    allowedTools: [Read]', '    params:', '      - { name: retours, type: questions, required: true }',
    '  - id: recette', '    label: Recette', '    runner: claude', `    cwd: ${JSON.stringify(work)}`,
    '    prompt: "Recette."', '    allowedTools: [Read]', '    provides: recette', '',
  ].join('\n'));
  Object.assign(process.env, {
    AGENTICOS_RUNS_DIR: runsDir, AGENTICOS_STATE_DIR: path.join(root, 'state'),
    AGENTICOS_LOCK_DIR: path.join(root, 'verrou'), CLAUDE_CONFIG_DIR: config,
  });
  server = await startServer({
    port: 0, distDir: site, webDir: path.join(root, 'pas-de-web'), registryFile,
    launch: (req) => { calls.push(req); return launcher(req); },
  });
});

afterEach(() => {
  setVariant('reel');
  mock.restoreAll();
  launcher = async () => ({ ok: false, status: 503, error: 'lanceur non simulé' });
});

after(async () => {
  await server?.close();
  for (const name of ENV_NAMES) {
    if (savedEnv[name] === undefined) delete process.env[name];
    else process.env[name] = savedEnv[name];
  }
  try { rmSync(root, { recursive: true, force: true }); } catch { /* Windows */ }
});

describe('Autoriser', () => {
  it('tout accordé sans note : tel-quel sur le parent ; réponse, effets et lanceur identiques sous les quatre états', async () => {
    launcher = async () => ({ ok: true, id: '20990101-000000-suite-0001' });
    const out = await underAllVariants(async () => {
      const id = await writeProposalRun();
      return { reply: await authorize(id, { allow: [1, 2], note: '' }), ids: [id], extra: id };
    });
    assertSameResponse(out);
    assert.equal(out.reel.snap.status, 202);
    assert.deepEqual(qualiteOf(out.reel.extra!), { verdict: 'tel-quel', geste: 'autoriser', at: (qualiteOf(out.reel.extra!) as any).at });
    for (const variant of ['absent', 'echoue', 'leve'] as const) assert.equal(qualiteOf(out[variant].extra!), null);
  });

  it('une proposition écartée : retouche ; une note : retouche avec le texte envoyé', async () => {
    launcher = async () => ({ ok: true, id: '20990101-000000-suite-0001' });
    const partial = await writeProposalRun();
    assert.equal((await authorize(partial, { allow: [1] })).status, 202);
    assert.equal((qualiteOf(partial) as any).verdict, 'retouche');
    assert.equal((qualiteOf(partial) as any).texte, undefined);
    const noted = await writeProposalRun();
    assert.equal((await authorize(noted, { allow: [1, 2], note: 'Précision « é »' })).status, 202);
    assert.equal((qualiteOf(noted) as any).texte, 'Précision « é »');
    assert.equal((qualiteOf(noted) as any).geste, 'autoriser');
  });

  it('lanceur simulé en refus (409, 503) : aucune marque', async () => {
    const id = await writeProposalRun();
    launcher = async () => ({ ok: false, status: 409, error: 'autorisation impossible', code: 'cli-refused', reason: 'déjà refusé' });
    assert.equal((await authorize(id, { allow: [1, 2] })).status, 409);
    launcher = async () => ({ ok: false, status: 503, error: 'CLI en échec' });
    assert.equal((await authorize(id, { allow: [1, 2] })).status, 503);
    assert.equal(marksOf(id), null);
  });

  it('empreinte changée entre la route et le middleware : aucune marque, une ligne journalisée', async () => {
    const id = await writeProposalRun();
    const journal = mock.method(console, 'error', () => undefined);
    launcher = async () => {
      // La suite est lancée ; pendant ce temps le meta.json du parent change de propositions, l'index le voit.
      const file = path.join(runsDir, id, 'meta.json');
      const meta = JSON.parse(readFileSync(file, 'utf8'));
      meta.proposals = [proposal(1, T1), proposal(2, T2, { preview: 'aperçu modifié' })];
      writeFileSync(file, JSON.stringify(meta));
      const before = (await detail(id)).proposals.fingerprint;
      await waitUntil(async () => ((await detail(id)).proposals.fingerprint !== before ? true : undefined), { what: 'empreinte modifiée' });
      return { ok: true, id: '20990101-000000-suite-0001' };
    };
    const reply = await authorize(id, { allow: [1, 2] });
    assert.equal(reply.status, 202);
    assert.equal(marksOf(id), null);
    assert.equal(journal.mock.calls.filter((call) => String(call.arguments[0]).includes('mesure de qualité non enregistrée')).length, 1);
  });

  it('écriture de la marque impossible (marks.json illisible) : la route répond 202, /api/health porte qualite:<id>', async () => {
    launcher = async () => ({ ok: true, id: '20990101-000000-suite-0001' });
    const id = await writeProposalRun();
    writeFileSync(path.join(runsDir, id, 'marks.json'), '{ pas du json');
    mock.method(console, 'error', () => undefined);
    assert.equal((await authorize(id, { allow: [1, 2] })).status, 202);
    assert.equal(readFileSync(path.join(runsDir, id, 'marks.json'), 'utf8'), '{ pas du json');
    const health = (await send('/api/health')).json;
    assert.ok(health.errors.some((error: any) => error.id === `qualite:${id}`), JSON.stringify(health.errors));
  });
});

describe('Répondre', () => {
  it('suivre les recommandations : tel-quel ; réponse, effets et lanceur identiques sous les quatre états', async () => {
    launcher = async () => ({ ok: true, id: '20990101-000000-suite-0002' });
    const out = await underAllVariants(async () => {
      const id = await writeQuestionRun();
      return { reply: await answer(id, { expect: FP, answers: TEL_QUEL, note: '' }), ids: [id], extra: id };
    });
    assertSameResponse(out);
    assert.equal(out.reel.snap.status, 202);
    assert.equal((qualiteOf(out.reel.extra!) as any).verdict, 'tel-quel');
    assert.equal((qualiteOf(out.reel.extra!) as any).geste, 'repondre');
    for (const variant of ['absent', 'echoue', 'leve'] as const) assert.equal(qualiteOf(out[variant].extra!), null);
  });

  it('un autre choix : retouche ; la note envoyée devient le texte (corps relu après la route)', async () => {
    launcher = async () => ({ ok: true, id: '20990101-000000-suite-0002' });
    const other = await writeQuestionRun();
    assert.equal((await answer(other, { expect: FP, answers: { ...TEL_QUEL, q1: { state: 'answered', choice: ['B'] } }, note: '' })).status, 202);
    assert.equal((qualiteOf(other) as any).verdict, 'retouche');
    const noted = await writeQuestionRun();
    assert.equal((await answer(noted, { expect: FP, answers: TEL_QUEL, note: 'Ma note' })).status, 202);
    assert.equal((qualiteOf(noted) as any).texte, 'Ma note');
  });

  it('lanceur simulé en refus : aucune marque', async () => {
    const id = await writeQuestionRun();
    launcher = async () => ({ ok: false, status: 409, error: 'déjà en cours', runId: '20990101-000000-suite-0003' });
    assert.equal((await answer(id, { expect: FP, answers: TEL_QUEL, note: '' })).status, 409);
    assert.equal(marksOf(id), null);
  });
});

describe('Refuser (décision)', () => {
  it('rejete avec motif et texte ; réponse et effets identiques sous les quatre états', async () => {
    const out = await underAllVariants(async () => {
      const id = await writeProposalRun();
      return { reply: await decide(id, { outcome: 'refused', motif: 'inexact', texte: 'Le ticket est faux' }), ids: [id], extra: id };
    });
    assertSameResponse(out);
    assert.equal(out.reel.snap.status, 200);
    const mark = qualiteOf(out.reel.extra!) as any;
    assert.deepEqual({ ...mark, at: undefined }, { verdict: 'rejete', geste: 'refuser', motif: 'inexact', texte: 'Le ticket est faux', at: undefined });
    assert.equal(mark.at, marksOf(out.reel.extra!).decision.at);
    for (const variant of ['absent', 'echoue', 'leve'] as const) assert.equal(qualiteOf(out[variant].extra!), null);
  });

  it('sans motif ni texte : rejete seul ; refus répété avec un autre motif : la marque est remplacée', async () => {
    const id = await writeProposalRun();
    assert.equal((await decide(id)).status, 200);
    assert.deepEqual({ ...(qualiteOf(id) as any), at: undefined }, { verdict: 'rejete', geste: 'refuser', at: undefined });
    assert.equal((await decide(id, { outcome: 'refused', motif: 'deja-fait' })).status, 200);
    assert.equal((qualiteOf(id) as any).motif, 'deja-fait');
  });

  it('annuler le refus retire la marque ; un autre geste annulé ne retire rien', async () => {
    const id = await writeProposalRun();
    await decide(id, { outcome: 'refused', motif: 'inexact' });
    assert.notEqual(qualiteOf(id), null);
    const reply = await del(`/api/runs/${id}/decision`);
    assert.equal(reply.status, 200);
    assert.equal(reply.json.decision, null);
    assert.equal(qualiteOf(id), null);
    const authorized = await writeProposalRun();
    launcher = async () => ({ ok: true, id: '20990101-000000-suite-0001' });
    await authorize(authorized, { allow: [1, 2] });
    const mark = qualiteOf(authorized);
    await del(`/api/runs/${authorized}/decision`);
    assert.deepEqual(qualiteOf(authorized), mark);
  });

  it('classement d’un A_REPONDRE (hors racine de révision) : aucune marque, même avec motif et texte', async () => {
    const id = await writeQuestionRun();
    const reply = await decide(id, { outcome: 'refused', motif: 'pas-maintenant', texte: 'plus tard' });
    assert.equal(reply.status, 200, reply.body);
    assert.equal(qualiteOf(id), null);
  });

  it('corps : motif inconnu, texte non chaîne, trop long (2 001 points de code), NUL, motif avec accepted : 400 ; au-delà de 12 Ko : 413', async () => {
    const id = await writeProposalRun();
    for (const body of [
      { outcome: 'refused', motif: 'autre' }, { outcome: 'refused', texte: 3 }, { outcome: 'refused', texte: 'a'.repeat(2001) },
      { outcome: 'refused', texte: 'x\u0000' }, { outcome: 'accepted', motif: 'inexact' }, { outcome: 'accepted', texte: 'x' },
      { outcome: 'refused', autre: 1 },
    ]) assert.equal((await decide(id, body)).status, 400, JSON.stringify(body).slice(0, 60));
    assert.equal((await decide(id, { outcome: 'refused', texte: 'a'.repeat(2000) })).status, 200);
    const other = await writeProposalRun();
    assert.equal((await decide(other, { outcome: 'refused', texte: 'a'.repeat(13 * 1024) })).status, 413);
    assert.equal(marksOf(other), null);
  });
});

describe('Valider la révision', () => {
  it('tel-quel sur la racine de la chaîne ; réponse et effets identiques sous les quatre états ; DELETE retire la marque', async () => {
    const out = await underAllVariants(async () => {
      const { target, origin } = await writeTarget();
      return { reply: await decide(target, { outcome: 'accepted' }), ids: [target, origin], extra: target };
    });
    assertSameResponse(out);
    assert.equal(out.reel.snap.status, 200);
    const target = out.reel.extra!;
    assert.deepEqual({ ...(qualiteOf(target) as any), at: undefined }, { verdict: 'tel-quel', geste: 'valider-revision', at: undefined });
    assert.equal((qualiteOf(target) as any).at, marksOf(target).decision.at);
    for (const variant of ['absent', 'echoue', 'leve'] as const) assert.equal(qualiteOf(out[variant].extra!), null);
    assert.equal((await decide(target, { outcome: 'accepted' })).status, 200, 'idempotent');
    assert.equal((await del(`/api/runs/${target}/decision`)).status, 200);
    assert.equal(qualiteOf(target), null);
  });

  it('refuser la racine d’une révision : rejete (la racine cible porte le jugement)', async () => {
    const { target } = await writeTarget();
    assert.equal((await decide(target, { outcome: 'refused', motif: 'incomplet' })).status, 200);
    assert.equal((qualiteOf(target) as any).verdict, 'rejete');
    assert.equal((qualiteOf(target) as any).motif, 'incomplet');
  });

  it('un run qui n’est pas une cible : 409 de la route, aucune marque', async () => {
    const id = await writeRun({ status: 'OK', cause: null, proposals: null });
    assert.equal((await decide(id, { outcome: 'accepted' })).status, 409);
    assert.equal(marksOf(id), null);
  });
});

describe('Recette faite', () => {
  it('tel-quel (recette) ; réponse et effets identiques sous les quatre états ; DELETE retire la marque', async () => {
    const out = await underAllVariants(async () => {
      const id = await writeRecette();
      return { reply: await post(`/api/runs/${id}/recette`, { outcome: 'done' }), ids: [id], extra: id };
    });
    assertSameResponse(out);
    assert.equal(out.reel.snap.status, 200);
    const id = out.reel.extra!;
    assert.deepEqual({ ...(qualiteOf(id) as any), at: undefined }, { verdict: 'tel-quel', geste: 'recette', at: undefined });
    assert.equal((qualiteOf(id) as any).at, marksOf(id).recette.doneAt);
    for (const variant of ['absent', 'echoue', 'leve'] as const) assert.equal(qualiteOf(out[variant].extra!), null);
    assert.equal((await del(`/api/runs/${id}/recette`)).status, 200);
    assert.equal(qualiteOf(id), null);
  });

  it('Classer : aucune marque ; Classer après Recette faite (sans Annuler) retire la marque tel-quel ; une autre marque reste', async () => {
    const id = await writeRecette();
    assert.equal((await post(`/api/runs/${id}/recette`, { outcome: 'classed' })).status, 200);
    assert.equal(qualiteOf(id), null);
    const done = await writeRecette();
    assert.equal((await post(`/api/runs/${done}/recette`, { outcome: 'done' })).status, 200);
    assert.notEqual(qualiteOf(done), null);
    assert.equal((await post(`/api/runs/${done}/recette`, { outcome: 'classed' })).status, 200);
    assert.equal(qualiteOf(done), null);
    launcher = async () => ({ ok: true, id: '20990101-000000-suite-0001' });
    const proposals = await writeProposalRun();
    await authorize(proposals, { allow: [1, 2] });
    const mark = qualiteOf(proposals);
    assert.notEqual(mark, null);
    // Une marque d'un autre geste sur une recette n'est pas retirée par l'annulation de la recette.
    writeFileSync(path.join(runsDir, id, 'marks.json'), JSON.stringify({ readAt: null, recette: { classedAt: '2026-11-27T10:00:00.000Z' }, qualite: mark }));
    await del(`/api/runs/${id}/recette`);
    assert.deepEqual(qualiteOf(id), mark);
  });

  it('recette refusée par la route (409, 400) : aucune marque', async () => {
    const notRecette = await writeRun({ status: 'OK', cause: null, proposals: null });
    assert.equal((await post(`/api/runs/${notRecette}/recette`, { outcome: 'done' })).status, 409);
    assert.equal(marksOf(notRecette), null);
    const failed = await writeRecette({ status: 'ECHEC' });
    assert.equal((await post(`/api/runs/${failed}/recette`, { outcome: 'done' })).status, 409);
    assert.equal((await post(`/api/runs/${failed}/recette`, { outcome: 'autre' })).status, 400);
    assert.equal(marksOf(failed), null);
  });
});

describe('écriture après la réponse (D220)', () => {
  it('la réponse ne dépend pas de la durée de l’écriture : un magasin qui bloque 2 s répond en moins de 1 s', async () => {
    const id = await writeProposalRun();
    // La suite existe déjà dans l'index : la route ne l'attend pas (sinon son délai d'ingestion fausserait la mesure).
    const child = await writeRun({ parentRunId: id, rootRunId: id, status: 'OK', cause: null, proposals: null });
    launcher = async () => ({ ok: true, id: child });
    const fingerprint = (await detail(id)).proposals.fingerprint;
    const started: number[] = [];
    store().recordQuality = (runId: string, mark: unknown) => {
      started.push(Date.now());
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 2000);
      return { ok: true, quality: mark, runId };
    };
    const script = [
      "const http = require('http');",
      'const [port, id, fp] = process.argv.slice(1);',
      'const t = Date.now();',
      "const body = JSON.stringify({ allow: [1, 2], expect: fp, note: '' });",
      "const req = http.request({ host: '127.0.0.1', port, path: '/api/runs/' + id + '/authorize', method: 'POST',",
      "  headers: { host: '127.0.0.1:' + port, 'x-agenticos': '1', 'content-type': 'application/json' } }, (res) => {",
      "  res.resume(); res.on('end', () => console.log(JSON.stringify({ status: res.statusCode, ms: Date.now() - t })));",
      '});',
      'req.end(body);',
    ].join('\n');
    const { stdout } = await execFileAsync(process.execPath, ['-e', script, String(server.port), id, fingerprint]);
    const seen = JSON.parse(stdout);
    assert.equal(seen.status, 202);
    assert.ok(seen.ms < 1000, `réponse reçue en ${seen.ms} ms : l’écriture lente ne doit pas la retenir`);
    await waitUntil(() => (started.length === 1 ? true : undefined), { what: 'écriture lancée après la réponse' });
  });

  it('une écriture qui lève : la réponse reste 202 et /api/health porte qualite:<id>', async () => {
    launcher = async () => ({ ok: true, id: '20990101-000000-suite-0001' });
    mock.method(console, 'error', () => undefined);
    setVariant('leve');
    const id = await writeProposalRun();
    assert.equal((await authorize(id, { allow: [1, 2] })).status, 202);
    await waitUntil(async () => ((await send('/api/health')).json.errors.some((e: any) => e.id === `qualite:${id}`) ? true : undefined), { what: `qualite:${id}` });
  });

  it('mesure perdue (empreinte changée) : journalisée ET signalée dans /api/health', async () => {
    const id = await writeProposalRun();
    const journal = mock.method(console, 'error', () => undefined);
    launcher = async () => {
      const file = path.join(runsDir, id, 'meta.json');
      const meta = JSON.parse(readFileSync(file, 'utf8'));
      meta.proposals = [proposal(1, T1), proposal(2, T2, { preview: 'autre aperçu' })];
      writeFileSync(file, JSON.stringify(meta));
      const before = (await detail(id)).proposals.fingerprint;
      await waitUntil(async () => ((await detail(id)).proposals.fingerprint !== before ? true : undefined), { what: 'empreinte modifiée' });
      return { ok: true, id: '20990101-000000-suite-0001' };
    };
    assert.equal((await authorize(id, { allow: [1, 2] })).status, 202);
    assert.equal(marksOf(id), null);
    assert.equal(journal.mock.calls.filter((call) => String(call.arguments[0]).includes('mesure de qualité non enregistrée')).length, 1);
    assert.ok((await send('/api/health')).json.errors.some((e: any) => e.id === `qualite:${id}`));
  });
});

describe('application montée sans recordQuality dans MarksAccess', () => {
  const bare = () => {
    const m = server.marks;
    const marks = {
      markRun: m.markRun.bind(m), markLegacy: m.markLegacy.bind(m), legacyMarks: m.legacyMarks.bind(m), legacyReadAt: m.legacyReadAt.bind(m),
      decide: m.decide.bind(m), accept: m.accept.bind(m), recette: m.recette.bind(m), errors: m.errors.bind(m), warnings: m.warnings.bind(m),
    };
    const live = new LiveRegistry(registryFile);
    return createApp({
      index: server.index, marks, search: server.search, registry: () => live.current(), registryFile, distDir: siteDir,
      getPort: () => server.port, launch: (req) => { calls.push(req); return launcher(req); },
    });
  };
  const viaBare = async (app: ReturnType<typeof bare>, method: string, target: string, body?: unknown): Promise<Reply> => {
    const response = await app.request(`http://127.0.0.1:${server.port}${target}`, {
      method, headers: { host: `127.0.0.1:${server.port}`, 'x-agenticos': '1', ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const headers: Record<string, string> = {};
    response.headers.forEach((value, name) => { if (name !== 'date') headers[name] = value; });
    const text = await response.text();
    let json: unknown = null;
    try { json = JSON.parse(text); } catch { /* texte */ }
    return { status: response.status, json, body: text, headers };
  };
  const compare = async (make: () => Promise<string[]>, gesture: (id: string, transport: 'http' | 'bare') => Promise<Reply>, setup?: () => void) => {
    const app = bare();
    setup?.();
    const [withIds] = [await make()];
    calls.length = 0;
    const withReply = await gesture(withIds[0]!, 'http');
    delete withReply.headers['content-length']; // l'application nue n'a pas de serveur HTTP devant elle
    const withSnap = snapshotOf(withReply, withIds);
    const withoutIds = await make();
    calls.length = 0;
    const withoutReply = await gesture(withoutIds[0]!, 'bare');
    delete withoutReply.headers['content-length'];
    const withoutSnap = snapshotOf(withoutReply, withoutIds);
    // Les ids de chaque jumeau sont normalisés par leur rang : les deux instantanés doivent être égaux.
    assert.deepEqual(withoutSnap, withSnap);
    await new Promise((resolve) => setImmediate(resolve));
    return { app, withIds, withoutIds };
  };

  it('Autoriser et Refuser : mêmes réponse, effets et lanceur ; la marque n’existe qu’avec le middleware', async () => {
    launcher = async () => ({ ok: true, id: '20990101-000000-suite-0001' });
    let app!: ReturnType<typeof bare>;
    const authorizeVia = async (id: string, transport: 'http' | 'bare') => {
      const expect = (await detail(id)).proposals.fingerprint;
      return transport === 'http' ? post(`/api/runs/${id}/authorize`, { allow: [1, 2], expect, note: '' }) : viaBare(app, 'POST', `/api/runs/${id}/authorize`, { allow: [1, 2], expect, note: '' });
    };
    app = bare();
    const result = await compare(async () => [await writeProposalRun()], authorizeVia);
    assert.notEqual(qualiteOf(result.withIds[0]!), null);
    assert.equal(qualiteOf(result.withoutIds[0]!), null);
    const refuseVia = (id: string, transport: 'http' | 'bare') => (transport === 'http' ? decide(id, { outcome: 'refused', motif: 'inexact' }) : viaBare(app, 'POST', `/api/runs/${id}/decision`, { outcome: 'refused', motif: 'inexact' }));
    const refused = await compare(async () => [await writeProposalRun()], refuseVia);
    assert.notEqual(qualiteOf(refused.withIds[0]!), null);
    assert.equal(qualiteOf(refused.withoutIds[0]!), null);
  });

  it('Répondre, Valider la révision et Recette faite : mêmes réponse et effets sans le middleware', async () => {
    launcher = async () => ({ ok: true, id: '20990101-000000-suite-0002' });
    const app = bare();
    const answerVia = (id: string, transport: 'http' | 'bare') => (transport === 'http' ? answer(id, { expect: FP, answers: TEL_QUEL, note: '' }) : viaBare(app, 'POST', `/api/runs/${id}/answer`, { expect: FP, answers: TEL_QUEL, note: '' }));
    const answered = await compare(async () => [await writeQuestionRun()], answerVia);
    assert.notEqual(qualiteOf(answered.withIds[0]!), null);
    assert.equal(qualiteOf(answered.withoutIds[0]!), null);
    const acceptVia = (id: string, transport: 'http' | 'bare') => (transport === 'http' ? decide(id, { outcome: 'accepted' }) : viaBare(app, 'POST', `/api/runs/${id}/decision`, { outcome: 'accepted' }));
    const accepted = await compare(async () => { const { target, origin } = await writeTarget(); return [target, origin]; }, acceptVia);
    assert.notEqual(qualiteOf(accepted.withIds[0]!), null);
    assert.equal(qualiteOf(accepted.withoutIds[0]!), null);
    const recetteVia = (id: string, transport: 'http' | 'bare') => (transport === 'http' ? post(`/api/runs/${id}/recette`, { outcome: 'done' }) : viaBare(app, 'POST', `/api/runs/${id}/recette`, { outcome: 'done' }));
    const done = await compare(async () => [await writeRecette()], recetteVia);
    assert.notEqual(qualiteOf(done.withIds[0]!), null);
    assert.equal(qualiteOf(done.withoutIds[0]!), null);
  });
});

describe('détail du run', () => {
  it('GET /api/runs/:id ne sert pas la marque qualite brute', async () => {
    const id = await writeRun({}, 'agent', { qualite: { verdict: 'tel-quel', geste: 'autoriser', at: '2026-11-27T10:00:00.000Z', forge: '<script>' } });
    assert.equal(marksOf(id).qualite.forge, '<script>');
    const shown = await waitUntil(async () => {
      const reply = await send(`/api/runs/${id}`);
      return reply.status === 200 && reply.json.marks ? reply.json : undefined;
    }, { what: 'détail' });
    assert.equal('qualite' in shown.marks, false);
  });
});
