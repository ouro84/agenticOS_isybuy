// Routes du suivi post-livraison (#159, ADR-0057) : GET /api/subjects/:id/suivi, résumé de la fiche, POST .../clore,
// et entrée « Brouillons » d'un run qui a rangé un bilan. Serveur applicatif en mémoire, lanceur simulé.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, beforeEach, describe, it } from 'node:test';
import { loadRegistry } from '../src/registry/load.ts';
import { createApp } from '../src/server/app.ts';
import type { IndexReader } from '../src/server/app.ts';
import { cliArgs } from '../src/server/launcher.ts';
import type { LaunchRequest } from '../src/server/launcher.ts';
import { MarksStore } from '../src/server/marks.ts';
import { SearchIndex } from '../src/server/search.ts';
import { SubjectIndex } from '../src/server/subjects.ts';
import { recordReleves, referenceMondays, requestClose } from '../src/subjects/followup.ts';
import { isBrouillonRun } from '../src/server/decide.ts';

const HOST = { host: '127.0.0.1:1' };
const POST = { ...HOST, 'x-agenticos': '1' };
const MEP = '2026-09-02';
let root: string;
let subjectsDir: string;
let registryFile: string;
const calls: LaunchRequest[] = [];
let runs: any[] = [];

const week = (debut: string, sessions = 10) => ({ debut, sessions, utilisateurs: 3, part: 2, clients: 1, gestes: [{ nom: 'Supprimer', sessions: 2 }], qualite: null });
const opening = (extra: Record<string, unknown> = {}) => ({
  sujet: 'panier', version: { id: '10234', nom: 'IDT 2026.12', mep: MEP }, perimetre: { pages: ['a.php'], gestes: ['Supprimer'], source: 's' },
  reference: referenceMondays(MEP).map((d) => week(d, 5)), semaines: [week('2026-09-07', 8)], ...extra,
});
const fakeRun = (id: string, extra: Record<string, unknown> = {}) => ({
  folder: id, hasTranscript: false, transcriptSize: null, metaStat: { mtimeMs: 1, size: 1 }, marksStat: null, reportCache: null, marks: { readAt: null },
  meta: { schemaVersion: 1, id, actionId: 'suivi', provider: 'Test', runner: 'claude', status: 'OK', cause: null, params: {}, createdAt: '2026-12-10T10:00:00.000Z',
    startedAt: null, endedAt: null, durationMs: null, costUsd: null, sessionId: null, parentRunId: null, action: { label: 'suivi', provides: 'releves' }, ...extra },
});

function makeApp(withAction = true) {
  const index = { list: () => runs, get: (id: string) => runs.find((r) => r.folder === id), report: () => null, errors: () => [], epoch: 1, startedAt: 0 } as unknown as IndexReader;
  const marks = new MarksStore({ index: { ...index, setMarks: () => {} } as never });
  const registry = loadRegistry(registryFile);
  return createApp({
    index, marks, search: new SearchIndex(), distDir: root, getPort: () => 1,
    registry: { actions: withAction ? registry.actions : [], journeys: [] }, registryFile,
    launch: async (request) => { calls.push(request); return { ok: true, id: request.command === 'subject-followup-close' ? 'panier' : 'run-lance' }; },
    subjects: new SubjectIndex({ dir: subjectsDir }),
  });
}
const get = async (app: ReturnType<typeof makeApp>, target: string) => { const r = await app.request(target, { headers: HOST }); return { status: r.status, json: (await r.json()) as any }; };
const clore = async (app: ReturnType<typeof makeApp>, id: string, version: string) => {
  const r = await app.request(`/api/subjects/${id}/suivi/${version}/clore`, { method: 'POST', headers: POST });
  return { status: r.status, json: (await r.json()) as any };
};
function subject(id: string, statut = 'actif'): void {
  mkdirSync(path.join(subjectsDir, id), { recursive: true });
  writeFileSync(path.join(subjectsDir, id, 'sujet.yaml'), `titre: Sujet ${id}\nparcours: produit\nstatut: ${statut}\n`);
}
// Les semaines doivent être closes : les routes lisent avec l'heure réelle ; MEP de 2026-12-02 et lundi 07/12 clos depuis le 14/12/2026.
const NOW = new Date('2026-12-22T10:00:00Z');

before(() => {
  root = mkdtempSync(path.join(tmpdir(), 'agenticos-followup-server-'));
  subjectsDir = path.join(root, 'sujets');
  registryFile = path.join(root, 'actions.yaml');
  writeFileSync(registryFile, 'actions:\n  - { id: suivi, label: Suivi, runner: claude, prompt: Relève., fournit: releves, contexte_sujets: suivis }\n');
});
after(() => rmSync(root, { recursive: true, force: true }));
beforeEach(() => {
  rmSync(subjectsDir, { recursive: true, force: true });
  mkdirSync(subjectsDir, { recursive: true });
  subject('panier');
  calls.length = 0;
  runs = [fakeRun('run-lance')];
});

describe('GET /api/subjects/:id/suivi', () => {
  it('sans suivi : vide ; sujet inconnu 404', async () => {
    const app = makeApp();
    const r = await get(app, '/api/subjects/panier/suivi');
    assert.equal(r.status, 200);
    assert.deepEqual(r.json, { subjectId: 'panier', title: 'Sujet panier', actionId: 'suivi', livraisons: [], warnings: [], unreadable: false });
    assert.equal((await get(app, '/api/subjects/nope/suivi')).status, 404);
    assert.equal((await get(app, '/api/subjects/..%2Fx/suivi')).status, 404);
  });
  it('livraisons triées, écarts calculés, run en cours', async () => {
    await recordReleves([opening(), opening({ version: { id: '5', nom: 'IDT ancienne', mep: '2026-08-19' }, reference: referenceMondays('2026-08-19').map((d) => week(d, 5)), semaines: [] }),
      { sujet: 'panier', version: { id: '7', nom: 'att', mep: '2026-09-02' }, attente: 'Quel écran ?' }], { runId: 'r1', now: NOW, scope: null, dir: subjectsDir });
    runs.push(fakeRun('run-en-cours', { status: 'EN_COURS', subjectId: 'panier' }));
    // « Bilan en cours » : seulement sur une livraison dont la clôture est demandée (M8) ; un relevé ordinaire en cours n'y touche pas.
    const plain = await get(makeApp(), '/api/subjects/panier/suivi');
    assert.deepEqual(plain.json.livraisons.map((l: any) => l.closing), [null, null, null]);
    assert.equal((await requestClose('panier', '10234', NOW, { dir: subjectsDir })).ok, true);
    const r = await get(makeApp(), '/api/subjects/panier/suivi');
    assert.equal(r.status, 200);
    assert.deepEqual(r.json.livraisons.map((l: any) => [l.version.id, l.etat]), [['10234', 'ouvert'], ['5', 'ouvert'], ['7', 'attente']]);
    const first = r.json.livraisons[0];
    assert.equal(first.ecarts.sessions.ref, 5);
    assert.equal(first.ecarts.sessions.dernier, 8);
    assert.deepEqual(first.closing, { runId: 'run-en-cours', status: 'EN_COURS' });
    assert.equal(r.json.livraisons[1].closing, null);
    assert.equal(r.json.livraisons[2].ecarts, null);
    assert.deepEqual(r.json.livraisons[2].attente, { texte: 'Quel écran ?', runId: 'r1' });
  });
  it('suivi.json illisible : unreadable, pas d\'erreur', async () => {
    mkdirSync(path.join(subjectsDir, 'panier'), { recursive: true });
    writeFileSync(path.join(subjectsDir, 'panier', 'suivi.json'), '{oups');
    const r = await get(makeApp(), '/api/subjects/panier/suivi');
    assert.equal(r.status, 200);
    assert.equal(r.json.unreadable, true);
    assert.equal((await get(makeApp(), '/api/subjects/panier')).json.followup, null);
  });
});

describe('GET /api/subjects/:id : followup', () => {
  it('null sans suivi, résumé avec', async () => {
    const app = makeApp();
    assert.equal((await get(app, '/api/subjects/panier')).json.followup, null);
    await recordReleves([opening({ resume: 'Ça monte.' })], { runId: 'r1', now: NOW, scope: null, dir: subjectsDir });
    const f = (await get(app, '/api/subjects/panier')).json.followup;
    assert.equal(f.livraisons.length, 1);
    // 8 cases de référence puis 12 cases indexées par lundi suivi, null quand la semaine n'est pas relevée (M6).
    assert.deepEqual(f.livraisons[0].sparkline, [5, 5, 5, 5, 5, 5, 5, 5, 8, ...Array.from({ length: 11 }, () => null)]);
    assert.deepEqual({ ...f.livraisons[0], sparkline: null }, {
      versionId: '10234', nom: 'IDT 2026.12', mep: MEP, etat: 'ouvert', semaines: 1, resume: 'Ça monte.', dernierSessions: 8, dernierVsRefPct: 60,
      sparkline: null, verdict: null, attenteRunId: null,
    });
  });
});

describe('GET /api/subjects : pastille de suivi (#131)', () => {
  it('null sans suivi, livraison en tête avec son écart, null si suivi.json illisible', async () => {
    const app = makeApp();
    const item = async () => (await get(app, '/api/subjects')).json.items.find((entry: { id: string }) => entry.id === 'panier');
    assert.equal((await item()).followup, null);
    await recordReleves([opening()], { runId: 'r1', now: NOW, scope: null, dir: subjectsDir });
    assert.deepEqual((await item()).followup, { versionId: '10234', nom: 'IDT 2026.12', etat: 'ouvert', dernierVsRefPct: 60 });
    writeFileSync(path.join(subjectsDir, 'panier', 'suivi.json'), '{ pas du json');
    assert.equal((await item()).followup, null);
  });
});

describe('POST /api/subjects/:id/suivi/:version/clore', () => {
  it('lance la clôture puis l\'action de suivi sur le sujet ; rend { runId }', async () => {
    await recordReleves([opening()], { runId: 'r1', now: NOW, scope: null, dir: subjectsDir });
    const r = await clore(makeApp(), 'panier', '10234');
    assert.equal(r.status, 202);
    assert.deepEqual(r.json, { runId: 'run-lance' });
    assert.equal(calls.length, 2);
    assert.equal(calls[0].command, 'subject-followup-close');
    assert.equal(calls[1].command, undefined);
    assert.deepEqual(cliArgs(calls[0]).slice(1), ['sujet', 'suivi', 'clore', '--', 'panier', '10234']);
    assert.equal((calls[1] as any).subjectId, 'panier');
    assert.equal((calls[1] as any).actionId, 'suivi');
  });
  it('refus sans lancement : version hors motif 422, sujet inconnu 404, suivi inconnu 404, sujet clos 409, action absente 409', async () => {
    await recordReleves([opening()], { runId: 'r1', now: NOW, scope: null, dir: subjectsDir });
    const app = makeApp();
    assert.equal((await clore(app, 'panier', 'abc')).status, 422);
    assert.equal((await clore(app, 'nope', '1')).status, 404);
    assert.equal((await clore(app, 'panier', '999')).status, 404);
    subject('vieux', 'clos');
    assert.equal((await clore(app, 'vieux', '1')).status, 409);
    const none = await clore(makeApp(false), 'panier', '10234');
    assert.equal(none.status, 409);
    assert.equal(none.json.code, 'no-action');
    assert.equal(calls.length, 0);
  });
  it('suivi en attente ou déjà clos : 409', async () => {
    await recordReleves([{ sujet: 'panier', version: { id: '7', nom: 'att', mep: MEP }, attente: 'Quoi ?' }, opening()], { runId: 'r1', now: NOW, scope: null, dir: subjectsDir });
    await recordReleves([{ sujet: 'panier', version: { id: '10234', nom: 'x', mep: MEP }, bilan: { verdict: 'succes', texte: 'ok' } }], { runId: 'r2', now: NOW, scope: null, dir: subjectsDir }); // prématuré : ignoré
    const app = makeApp();
    assert.equal((await clore(app, 'panier', '7')).json.code, 'not-open');
    assert.equal(calls.length, 0);
  });
  it('sans en-tête de lancement : refusé', async () => {
    const r = await makeApp().request('/api/subjects/panier/suivi/1/clore', { method: 'POST', headers: HOST });
    assert.ok(r.status >= 400);
    assert.equal(calls.length, 0);
  });
});

describe('« Brouillons » d\'un relevé avec bilan', () => {
  const index = { get: () => undefined };
  it('seul un run releves avec bilans > 0 est un brouillon', () => {
    assert.equal(isBrouillonRun(fakeRun('a', { releves: { enregistres: 1, ecartes: 0, avertissements: [], bilans: 1, suivis: [] } }) as any, index), true);
    assert.equal(isBrouillonRun(fakeRun('b', { releves: { enregistres: 1, ecartes: 0, avertissements: [], bilans: 0, suivis: [] } }) as any, index), false);
    assert.equal(isBrouillonRun({ ...fakeRun('c', { releves: { bilans: 2 }, action: { provides: 'pieces' } }) } as any, index), false);
  });
});
