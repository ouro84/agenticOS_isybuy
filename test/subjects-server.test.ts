// Sujets côté serveur (#36, lot B, ADR-0029) : index relu à la demande, rattachement, routes, lancement avec sujet.
// Les sujet.yaml s'écrivent en texte dans un dossier temporaire ; actions chargées d'un manifeste, parcours en mémoire.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { loadRegistry } from '../src/registry/load.ts';
import type { Journey } from '../src/registry/schema.ts';
import { createApp } from '../src/server/app.ts';
import type { IndexReader } from '../src/server/app.ts';
import { cliArgs } from '../src/server/launcher.ts';
import type { LaunchRequest } from '../src/server/launcher.ts';
import { MarksStore } from '../src/server/marks.ts';
import { SearchIndex } from '../src/server/search.ts';
import { attachmentOf, SubjectIndex } from '../src/server/subjects.ts';
import type { SubjectSnapshot } from '../src/server/subjects.ts';
import { listSubjects, subjectsSignature } from '../src/subjects/store.ts';

let root: string;
let subjectsDir: string;
let registryFile: string;
let registry: ReturnType<typeof loadRegistry>;
const calls: LaunchRequest[] = [];

const HOST = { host: '127.0.0.1:1' };
const POST_HEADERS = { ...HOST, 'content-type': 'application/json', 'x-agenticos': '1' };
let tick = 0;

function writeSubject(id: string, lines: string[]): void {
  const dir = path.join(subjectsDir, id);
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'sujet.yaml');
  writeFileSync(file, lines.join('\n'), 'utf8');
  // Chaque écriture un peu plus tard : la signature (mtime) change même sur un disque à granularité grossière.
  const at = new Date(Date.parse('2026-01-01T00:00:00Z') + ++tick * 5_000);
  utimesSync(file, at, at);
}

const subjectYaml = (title: string, extra: string[] = [], status = 'actif', created = '2026-11-24T10:00:00.000Z') =>
  [`titre: ${title}`, 'parcours: produit', `statut: ${status}`, `createdAt: ${created}`, ...extra];

/** Run en mémoire : le strict nécessaire à runSummary. */
function fakeRun(id: string, actionId: string, params: Record<string, string>, extra: Record<string, unknown> = {}) {
  return {
    folder: id, hasTranscript: false, transcriptSize: null, metaStat: { mtimeMs: 1, size: 1 }, marksStat: null, reportCache: null,
    marks: { readAt: null },
    meta: {
      schemaVersion: 1, id, actionId, provider: 'Test', runner: 'claude', status: 'OK', cause: null, params,
      createdAt: `2026-11-24T10:0${id.length % 10}:00.000Z`, startedAt: null, endedAt: null, durationMs: null, costUsd: null,
      sessionId: null, parentRunId: null, action: { label: actionId }, ...extra,
    },
  };
}

let runs: ReturnType<typeof fakeRun>[] = [];
const fakeIndex = (): IndexReader => ({
  list: () => runs, get: (id: string) => runs.find((run) => run.folder === id), report: () => null, errors: () => [], epoch: 1, startedAt: 0,
} as unknown as IndexReader);

function makeApp(options: { subjects?: SubjectIndex | null; jiraBrowseUrl?: string | null } = {}) {
  const index = fakeIndex();
  const marks = new MarksStore({ index: { ...index, setMarks: () => {} } as never });
  const journeys: Journey[] = [{
    id: 'produit', label: 'Sujet produit', provider: 'AgentPO', source: { file: 'x.yaml', line: 1 },
    steps: [
      { id: 'discovery', label: 'Discovery', after: [], params: {}, source: { file: 'x.yaml', line: 2 } },
      {
        id: 'spec', label: 'Spécification', action: 'spec', after: ['discovery'], source: { file: 'x.yaml', line: 3 },
        params: { besoin: 'Spécifier « {{sujet.titre}} » ({{sujet.jira}})' },
      },
      { id: 'qa', label: 'Testabilité', declaredAction: 'absente', after: ['spec'], params: {}, source: { file: 'x.yaml', line: 4 } },
      // Même action que « spec » : les runs restent à la première étape qui la porte.
      { id: 'relecture', label: 'Relecture', action: 'spec', after: ['qa'], params: {}, source: { file: 'x.yaml', line: 5 } },
      // Action présente au registre mais non lançable (cloud-trigger) : jalon dont la raison diffère de « absente ».
      { id: 'nuage', label: 'Nuage', declaredAction: 'nuage', after: ['relecture'], params: {}, source: { file: 'x.yaml', line: 6 } },
    ],
  }];
  return createApp({
    index, marks, search: new SearchIndex(), distDir: root, getPort: () => 1,
    registry: { actions: registry.actions, journeys },
    registryFile, launch: async (request) => { calls.push(request); return { ok: true, id: 'run-lance' }; },
    ...(options.subjects === null ? {} : { subjects: options.subjects ?? new SubjectIndex({ dir: subjectsDir }) }),
    ...(options.jiraBrowseUrl !== undefined && { jiraBrowseUrl: options.jiraBrowseUrl }),
  });
}

const getJson = async (app: ReturnType<typeof makeApp>, target: string) => {
  const res = await app.request(target, { headers: HOST });
  return { status: res.status, json: (await res.json()) as any, headers: res.headers };
};
const post = async (app: ReturnType<typeof makeApp>, body: unknown) => {
  const res = await app.request('/api/runs', { method: 'POST', headers: POST_HEADERS, body: JSON.stringify(body) });
  return { status: res.status, json: (await res.json()) as any };
};

before(() => {
  root = mkdtempSync(path.join(tmpdir(), 'agenticos-subjects-server-'));
  subjectsDir = path.join(root, 'sujets');
  mkdirSync(subjectsDir);
  registryFile = path.join(root, 'actions.yaml');
  writeFileSync(registryFile, [
    'actions:',
    '  - { id: spec, label: Rédiger une spec, runner: claude, prompt: "{{besoin}}", params: [{ name: besoin, required: false }] }',
    '  - { id: nuage, label: Routine cloud, runner: cloud-trigger, trigger_id: trig_test }',
  ].join('\n'), 'utf8');
  registry = loadRegistry(registryFile);
  assert.deepEqual(registry.errors, []);
  writeSubject('facturation', subjectYaml('Facturation électronique', ['jira: [IDT-1, IDT-2]']));
  writeSubject('ancien', subjectYaml('Ancien sujet', ['jira: [IDT-1]'], 'clos', '2026-01-01T00:00:00.000Z'));
  writeSubject('autre', subjectYaml('Autre sujet', ['jira: [IDT-7]'], 'actif', '2026-11-25T10:00:00.000Z'));
  writeSubject('casse', ['titre: Cassé', 'parcours: produit', 'statut: nimporte']);
});

after(() => rmSync(root, { recursive: true, force: true }));

describe('SubjectIndex', () => {
  it('B5 : signature recalculée à chaque appel, liste relue seulement si elle a changé', () => {
    const dir = path.join(root, 'index-cache');
    mkdirSync(dir);
    let listed = 0;
    let signature = 'a';
    const index = new SubjectIndex({
      dir, signature: () => signature, list: (d) => { listed++; return listSubjects(d); },
    });
    const first = index.current();
    assert.equal(index.current(), first, 'même instantané tant que la signature est stable');
    assert.equal(listed, 1);
    signature = 'b';
    assert.notEqual(index.current(), first);
    assert.equal(listed, 2);
  });

  it('B5 : modifier sujet.yaml est vu à l’appel suivant, sans redémarrage', () => {
    const dir = path.join(root, 'index-live');
    mkdirSync(path.join(dir, 's1'), { recursive: true });
    const file = path.join(dir, 's1', 'sujet.yaml');
    const stamp = (n: number) => utimesSync(file, new Date(2026, 0, 1, 0, 0, n), new Date(2026, 0, 1, 0, 0, n));
    writeFileSync(file, subjectYaml('Premier').join('\n'));
    stamp(1);
    const index = new SubjectIndex({ dir, signature: subjectsSignature });
    assert.equal(index.current().byId.get('s1')?.title, 'Premier');
    writeFileSync(file, subjectYaml('Second', ['jira: [IDT-5]']).join('\n'));
    stamp(2);
    const snapshot = index.current();
    assert.equal(snapshot.byId.get('s1')?.title, 'Second');
    assert.deepEqual(snapshot.jiraIndex.get('IDT-5'), ['s1']);
  });

  it('dossier absent ou signature qui lève : instantané vide, jamais d’exception', () => {
    assert.equal(new SubjectIndex({ dir: path.join(root, 'nulle-part') }).current().listing.subjects.length, 0);
    const boom = new SubjectIndex({ dir: root, signature: () => { throw new Error('x'); } });
    assert.equal(boom.current().byId.size, 0);
  });

  it('jiraIndex : actifs et clos, illisibles écartés', () => {
    const snapshot = new SubjectIndex({ dir: subjectsDir }).current();
    assert.deepEqual([...snapshot.jiraIndex.get('IDT-1')!].sort(), ['ancien', 'facturation']);
    assert.ok(snapshot.invalidById.has('casse'));
    assert.ok(!snapshot.byId.has('casse'));
  });
});

describe('attachmentOf', () => {
  let snapshot: SubjectSnapshot;
  before(() => { snapshot = new SubjectIndex({ dir: subjectsDir }).current(); });

  it('B3 : subjectId présent → explicite ; absent ou illisible → missing', () => {
    assert.deepEqual(attachmentOf({ params: {}, subjectId: 'facturation' }, snapshot), { kind: 'explicite', id: 'facturation', title: 'Facturation électronique', missing: false });
    assert.deepEqual(attachmentOf({ params: {}, subjectId: 'disparu' }, snapshot), { kind: 'explicite', id: 'disparu', title: null, missing: true });
    assert.equal((attachmentOf({ params: {}, subjectId: 'casse' }, snapshot) as { missing: boolean }).missing, true);
    // Illisible distingué d'introuvable : champ additionnel, `missing` reste vrai.
    assert.deepEqual(attachmentOf({ params: {}, subjectId: 'casse' }, snapshot), { kind: 'explicite', id: 'casse', title: null, missing: true, unreadable: true });
    assert.equal('unreadable' in attachmentOf({ params: {}, subjectId: 'disparu' }, snapshot)!, false);
  });

  it('B3 : valeur égale à la clé d’un seul sujet → déduit', () => {
    assert.deepEqual(attachmentOf({ params: { cle: 'IDT-7' } }, snapshot), { kind: 'deduit', id: 'autre', title: 'Autre sujet', key: 'IDT-7' });
  });

  it('B3 : clé portée par deux sujets → ambigu', () => {
    const found = attachmentOf({ params: { cle: 'IDT-1' } }, snapshot);
    assert.equal(found?.kind, 'ambigu');
    assert.deepEqual((found as { keys: string[] }).keys, ['IDT-1']);
    assert.deepEqual((found as { candidates: { id: string }[] }).candidates.map((c) => c.id), ['ancien', 'facturation']);
  });

  it('B3 : jamais pour une valeur contenue, une casse différente ou sans paramètre', () => {
    assert.equal(attachmentOf({ params: { cle: 'IDT-7,IDT-8' } }, snapshot), null);
    assert.equal(attachmentOf({ params: { cle: 'idt-7' } }, snapshot), null);
    assert.equal(attachmentOf({ params: { cle: ' IDT-7' } }, snapshot), null);
    assert.equal(attachmentOf({ params: {} }, snapshot), null);
    assert.equal(attachmentOf({ params: null as never }, snapshot), null);
  });

  it('un subjectId explicite l’emporte sur la déduction ; valeur non texte ignorée', () => {
    assert.equal(attachmentOf({ params: { cle: 'IDT-7' }, subjectId: 'facturation' }, snapshot)?.kind, 'explicite');
    assert.equal(attachmentOf({ params: { cle: 7 as never } }, snapshot), null);
  });
});

describe('GET /api/subjects', () => {
  it('B1 : sujets valides triés (actifs, création décroissante), illisibles, clés partagées, prefill du parcours', async () => {
    runs = [fakeRun('r1', 'spec', {}, { subjectId: 'facturation' }), fakeRun('r22', 'spec', { besoin: 'IDT-7' })];
    const { status, json, headers } = await getJson(makeApp({ jiraBrowseUrl: 'https://j.example/browse/' }), '/api/subjects');
    assert.equal(status, 200);
    assert.equal(headers.get('cache-control'), 'no-store');
    assert.deepEqual(json.items.map((item: { id: string }) => item.id), ['autre', 'facturation', 'ancien']);
    const facturation = json.items.find((item: { id: string }) => item.id === 'facturation');
    assert.deepEqual(facturation.journey, { id: 'produit', label: 'Sujet produit' });
    assert.equal(facturation.runs, 1);
    assert.deepEqual(facturation.prefill, { spec: { stepId: 'spec', params: { besoin: 'Spécifier « Facturation électronique » (IDT-1)' } } });
    assert.equal(json.items.find((item: { id: string }) => item.id === 'autre').runs, 1, 'run déduit compté');
    assert.equal(json.invalid.length, 1);
    assert.equal(json.invalid[0].id, 'casse');
    assert.ok(json.issues.some((issue: { id: string; message: string }) => issue.id === 'jira:IDT-1' && /2 sujets/.test(issue.message)));
    assert.equal(json.jiraBrowseUrl, 'https://j.example/browse/');
    assert.ok(!JSON.stringify(json).includes(root), 'aucun chemin absolu');
  });

  it('D15 : lastRun = run rattaché le plus récent (explicite ou déduit), null sans run', async () => {
    runs = [
      fakeRun('r1', 'spec', {}, { subjectId: 'facturation', startedAt: '2026-11-24T11:00:00.000Z' }),
      fakeRun('r2', 'spec', { besoin: 'IDT-2' }, { startedAt: '2026-11-24T12:00:00.000Z', status: 'ECHEC' }),
      fakeRun('r3', 'spec', { besoin: 'IDT-7' }, { startedAt: '2026-11-24T09:00:00.000Z' }),
    ];
    const { json } = await getJson(makeApp(), '/api/subjects');
    const by = (id: string) => json.items.find((item: { id: string }) => item.id === id);
    assert.deepEqual(by('facturation').lastRun, { id: 'r2', actionId: 'spec', status: 'ECHEC', createdAt: runs[1]!.meta.createdAt, startedAt: '2026-11-24T12:00:00.000Z' });
    assert.equal(by('autre').lastRun.startedAt, '2026-11-24T09:00:00.000Z', 'début du run, pas sa création');
    assert.equal(by('autre').lastRun.id, 'r3', 'run déduit');
    assert.equal(by('ancien').lastRun, null);
  });

  it('accueil : steps (même forme que la page du sujet) et unread = CR non lus rattachés', async () => {
    const read = { ...fakeRun('r2', 'spec', { besoin: 'IDT-2' }, { startedAt: '2026-11-24T12:00:00.000Z' }), marks: { readAt: '2026-11-24T13:00:00.000Z' as string | null } } as unknown as ReturnType<typeof fakeRun>;
    runs = [
      fakeRun('r1', 'spec', {}, { subjectId: 'facturation', startedAt: '2026-11-24T11:00:00.000Z' }),
      read,
      fakeRun('r3', 'spec', { besoin: 'IDT-7' }, { startedAt: '2026-11-24T09:00:00.000Z', status: 'EN_COURS' }),
    ];
    const app = makeApp();
    const list = (await getJson(app, '/api/subjects')).json;
    const by = (id: string) => list.items.find((item: { id: string }) => item.id === id);
    const detail = (await getJson(app, '/api/subjects/facturation')).json;
    assert.deepEqual(by('facturation').steps, detail.journey.steps, 'même logique que la page du sujet');
    assert.equal(by('facturation').unread, 1, 'r1 non lu, r2 lu');
    assert.equal(by('autre').unread, 0, 'run en cours : pas un CR à relire');
    assert.equal(by('ancien').unread, 0);
    assert.equal(by('autre').steps[1].lastRun.status, 'EN_COURS');
  });

  it('503 sans index de sujets', async () => {
    const { status, json } = await getJson(makeApp({ subjects: null }), '/api/subjects');
    assert.equal(status, 503);
    assert.deepEqual(json, { error: 'sujets indisponibles' });
  });

  it('garde Host/Origin sur la route nouvelle', async () => {
    const app = makeApp();
    assert.equal((await app.request('/api/subjects', { headers: { host: 'evil.example' } })).status, 403);
    assert.equal((await app.request('/api/subjects/facturation', { headers: { host: 'evil.example' } })).status, 403);
  });
});

describe('GET /api/subjects/:id', () => {
  it('B2 : 404 (hors motif, absent), 422 (illisible), 503', async () => {
    const app = makeApp();
    assert.deepEqual((await getJson(app, '/api/subjects/introuvable')).json, { error: 'sujet introuvable' });
    assert.equal((await getJson(app, '/api/subjects/introuvable')).status, 404);
    assert.equal((await getJson(app, '/api/subjects/..%2Fx')).status, 404);
    assert.equal((await getJson(app, '/api/subjects/MAJUSCULE')).status, 404);
    const broken = await getJson(app, '/api/subjects/casse');
    assert.equal(broken.status, 422);
    assert.match(broken.json.error, /^sujet illisible : /);
    assert.equal((await getJson(makeApp({ subjects: null }), '/api/subjects/facturation')).status, 503);
  });

  it('B2 : fiche, étapes (action ou jalon), runs explicites et déduits avec leur mode', async () => {
    runs = [
      fakeRun('run-a', 'spec', {}, { subjectId: 'facturation', startedAt: '2026-11-24T11:00:00.000Z' }),
      fakeRun('run-b', 'spec', { besoin: 'IDT-2' }, { startedAt: '2026-11-24T12:00:00.000Z' }),
      fakeRun('run-c', 'spec', { besoin: 'IDT-7' }),
      fakeRun('run-d', 'spec', { besoin: 'IDT-1' }),
    ];
    const { status, json } = await getJson(makeApp({ jiraBrowseUrl: null }), '/api/subjects/facturation');
    assert.equal(status, 200);
    assert.equal(json.subject.title, 'Facturation électronique');
    assert.deepEqual(json.subject.jira, ['IDT-1', 'IDT-2']);
    assert.equal(json.journeyMissing, false);
    assert.equal(json.jiraBrowseUrl, null);
    const [discovery, spec, qa, relecture, nuage] = json.journey.steps;
    assert.equal(discovery.kind, 'jalon');
    assert.equal(discovery.action, null);
    assert.equal(spec.kind, 'action');
    assert.deepEqual(spec.action, { id: 'spec', label: 'Rédiger une spec' });
    assert.deepEqual(spec.after, ['discovery']);
    assert.equal(spec.runs, 2);
    assert.equal(spec.lastRun.id, 'run-b', 'le plus récent');
    assert.equal(qa.kind, 'jalon');
    assert.equal(qa.declaredAction, 'absente');
    assert.equal(qa.reason, 'absente', 'action déclarée introuvable au registre');
    assert.equal(nuage.kind, 'jalon');
    assert.equal(nuage.declaredAction, 'nuage');
    assert.equal(nuage.reason, 'non-lancable', 'action présente mais cloud-trigger');
    assert.equal(discovery.reason, null);
    assert.equal(spec.reason, null);
    // Deux étapes sur la même action : les runs vont à la première seulement.
    assert.equal(relecture.kind, 'action');
    assert.deepEqual(relecture.action, { id: 'spec', label: 'Rédiger une spec' });
    assert.equal(relecture.runs, 0);
    assert.equal(relecture.lastRun, null);
    assert.deepEqual(json.runs.map((run: { id: string; attachment: string }) => [run.id, run.attachment]), [['run-b', 'deduit'], ['run-a', 'explicite']]);
    assert.equal(json.runsTotal, 2, 'IDT-1 ambigu : run-d non rattaché');
  });

  it('parcours inconnu du registre : journey null, journeyMissing', async () => {
    writeSubject('sans-parcours', ['titre: Orphelin', 'parcours: inexistant', 'statut: actif']);
    const app = makeApp();
    const { json } = await getJson(app, '/api/subjects/sans-parcours');
    assert.equal(json.journey, null);
    assert.equal(json.journeyMissing, true);
    const list = (await getJson(app, '/api/subjects')).json;
    const item = list.items.find((entry: { id: string }) => entry.id === 'sans-parcours');
    assert.equal(item.journey, null);
    assert.ok(item.warnings.some((w: string) => /parcours inconnu/.test(w)));
    rmSync(path.join(subjectsDir, 'sans-parcours'), { recursive: true });
  });
});

describe('GET /api/runs/:id — subject', () => {
  it('B3 : explicite, déduit, ambigu, null ; null sans index de sujets', async () => {
    runs = [
      fakeRun('e1', 'spec', {}, { subjectId: 'facturation' }),
      fakeRun('d1', 'spec', { besoin: 'IDT-7' }),
      fakeRun('a1', 'spec', { besoin: 'IDT-1' }),
      fakeRun('n1', 'spec', { besoin: 'rien' }),
    ];
    const app = makeApp();
    assert.equal((await getJson(app, '/api/runs/e1')).json.subject.kind, 'explicite');
    assert.equal((await getJson(app, '/api/runs/d1')).json.subject.kind, 'deduit');
    assert.equal((await getJson(app, '/api/runs/a1')).json.subject.kind, 'ambigu');
    assert.equal((await getJson(app, '/api/runs/n1')).json.subject, null);
    assert.equal((await getJson(makeApp({ subjects: null }), '/api/runs/e1')).json.subject, null);
  });
});

describe('POST /api/runs — subjectId', () => {
  it('B4 : 400 pour un motif non respecté ou un non-texte', async () => {
    const app = makeApp();
    for (const subjectId of ['../x', 'MAJ', '', 'a b', 5, null, ['a']]) {
      const res = await post(app, { actionId: 'spec', params: {}, subjectId });
      assert.equal(res.status, 400, JSON.stringify(subjectId));
      assert.equal(res.json.error, 'subjectId invalide');
    }
    assert.equal(calls.length, 0);
  });

  it('B4 : 404 absent, 422 illisible, 409 clos, 503 sans index ; aucun lancement', async () => {
    const app = makeApp();
    assert.deepEqual(await post(app, { actionId: 'spec', params: {}, subjectId: 'disparu' }), { status: 404, json: { error: 'sujet introuvable' } });
    assert.deepEqual(await post(app, { actionId: 'spec', params: {}, subjectId: 'casse' }), { status: 422, json: { error: 'sujet illisible' } });
    assert.deepEqual(await post(app, { actionId: 'spec', params: {}, subjectId: 'ancien' }), { status: 409, json: { error: 'sujet clos' } });
    assert.deepEqual(await post(makeApp({ subjects: null }), { actionId: 'spec', params: {}, subjectId: 'facturation' }), { status: 503, json: { error: 'sujets indisponibles' } });
    assert.equal(calls.length, 0);
  });

  it('B4 : accepté, la requête au CLI porte le sujet ; sans subjectId, aucune clé ni --sujet', async () => {
    const app = makeApp();
    const accepted = await post(app, { actionId: 'spec', params: { besoin: 'x' }, subjectId: 'facturation' });
    assert.equal(accepted.status, 202);
    assert.equal((calls.at(-1) as { subjectId?: string }).subjectId, 'facturation');
    const plain = await post(app, { actionId: 'spec', params: { besoin: 'x' } });
    assert.equal(plain.status, 202);
    const last = calls.at(-1) as unknown as Record<string, unknown>;
    assert.ok(!('subjectId' in last));
    assert.ok(!cliArgs(last as never).some((arg) => arg.startsWith('--sujet')));
  });

  it('champ inconnu toujours refusé (400)', async () => {
    const res = await post(makeApp(), { actionId: 'spec', params: {}, sujet: 'facturation' });
    assert.equal(res.status, 400);
    assert.match(res.json.error, /champ inattendu/);
  });
});
