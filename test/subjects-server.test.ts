// Sujets côté serveur (#36, lot B, ADR-0029) : index relu à la demande, rattachement, routes, lancement avec sujet.
// Les sujet.yaml s'écrivent en texte dans un dossier temporaire ; actions chargées d'un manifeste, parcours en mémoire.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { loadRegistry } from '../src/registry/load.ts';
import type { Journey } from '../src/registry/schema.ts';
import { createApp } from '../src/server/app.ts';
import type { IndexReader } from '../src/server/app.ts';
import { cliArgs } from '../src/server/launcher.ts';
import type { OpenFs } from '../src/server/open.ts';
import type { LaunchRequest } from '../src/server/launcher.ts';
import { MarksStore } from '../src/server/marks.ts';
import { SearchIndex } from '../src/server/search.ts';
import { attachmentOf, SubjectIndex } from '../src/server/subjects.ts';
import type { SubjectSnapshot } from '../src/server/subjects.ts';
import { currentStepOf } from '../src/subjects/resume.ts';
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

function makeApp(options: { subjects?: SubjectIndex | null; jiraBrowseUrl?: string | null; documentsFs?: OpenFs } = {}) {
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
    ...(options.documentsFs && { documentsFs: options.documentsFs }),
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
    '  - { id: spec, label: Rédiger une spec, runner: claude, prompt: "{{besoin}}", params: [{ name: besoin, required: false }, { name: cle, from_subject: jira }], outputs: ["docs/*.md"] }',
    '  - { id: nuage, label: Routine cloud, runner: cloud-trigger, trigger_id: trig_test }',
    // #119 : `cle` prend la clé Jira du sujet, hors parcours ; `besoin` de « spec » n'en dépend pas.
    '  - { id: revue, label: Relire un ticket, runner: claude, prompt: "{{cle}}", params: [{ name: cle, from_subject: jira, pattern: "IDT-[0-9]+" }] }',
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
    // #119 : l'étape fournit `besoin`, le manifeste complète avec `cle` (declared) ; « revue » n'est pas dans le parcours (stepId null).
    assert.deepEqual(facturation.prefill, {
      spec: { stepId: 'spec', params: { besoin: 'Spécifier « Facturation électronique » (IDT-1)', cle: 'IDT-1' }, declared: ['cle'] },
      revue: { stepId: null, params: { cle: 'IDT-1' }, declared: ['cle'] },
    });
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
    assert.deepEqual(by('facturation').lastRun, { id: 'r2', actionId: 'spec', status: 'ECHEC', createdAt: runs[1]!.meta.createdAt, startedAt: '2026-11-24T12:00:00.000Z', stepId: 'spec', stepLabel: 'Spécification' });
    assert.equal(by('autre').lastRun.startedAt, '2026-11-24T09:00:00.000Z', 'début du run, pas sa création');
    assert.equal(by('autre').lastRun.id, 'r3', 'run déduit');
    assert.equal(by('autre').lastRun.stepId, 'spec');
    assert.equal(by('autre').lastRun.stepLabel, 'Spécification');
    assert.equal(by('ancien').lastRun, null);
  });

  it('lastRun : action portée par deux étapes → la première ; par aucune → stepId et stepLabel null', async () => {
    runs = [fakeRun('r1', 'spec', {}, { subjectId: 'facturation' })];
    let by = (json: any, id: string) => json.items.find((item: { id: string }) => item.id === id);
    let { json } = await getJson(makeApp(), '/api/subjects');
    assert.equal(by(json, 'facturation').lastRun.stepId, 'spec', 'la première étape qui porte l’action, pas « relecture »');
    runs = [fakeRun('r2', 'action-hors-parcours', {}, { subjectId: 'facturation' })];
    ({ json } = await getJson(makeApp(), '/api/subjects'));
    assert.equal(by(json, 'facturation').lastRun.actionId, 'action-hors-parcours');
    assert.equal(by(json, 'facturation').lastRun.stepId, null);
    assert.equal(by(json, 'facturation').lastRun.stepLabel, null);
  });

  it('accueil : next (même calcul que la page du sujet), plus de steps, et unread = CR non lus rattachés', async () => {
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
    assert.deepEqual(by('facturation').next, detail.timeline.next, 'même calcul que la page du sujet');
    assert.ok(!('steps' in by('facturation')), 'steps retiré de la liste');
    assert.equal(by('facturation').unread, 1, 'r1 non lu, r2 lu');
    assert.equal(by('autre').unread, 0, 'run en cours : pas un CR à relire');
    assert.equal(by('ancien').unread, 0);
    assert.deepEqual(by('autre').next.running, ['spec'], 'run en cours : étape en cours');
    assert.equal(by('ancien').next.end, 'closed');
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
    const [discovery, spec, qa, relecture, nuage] = json.timeline.steps;
    assert.ok(!('steps' in json.journey), 'journey.steps retiré : la frise est dans timeline');
    assert.deepEqual(json.journey, { id: 'produit', label: 'Sujet produit', provider: 'AgentPO' });
    assert.equal(discovery.kind, 'jalon');
    assert.equal(discovery.action, null);
    assert.equal(spec.kind, 'action');
    assert.deepEqual(spec.action, { id: 'spec', label: 'Rédiger une spec', questionsOnly: false });
    assert.deepEqual(spec.after, ['discovery']);
    assert.equal(spec.runs, 2);
    assert.equal(spec.ruling.runId, 'run-b', 'le plus récent par ordre de l’index à date égale');
    assert.equal(spec.state, 'fait');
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
    assert.deepEqual(relecture.action, { id: 'spec', label: 'Rédiger une spec', questionsOnly: false });
    assert.equal(relecture.runs, 0);
    assert.equal(relecture.ruling, null);
    assert.deepEqual(json.timeline.warnings, []);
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

describe('frise et marques (#39, ADR-0032)', () => {
  const marksFile = (id: string) => path.join(subjectsDir, id, 'etapes.json');
  const writeMarks = (id: string, text: string, second: number) => {
    writeFileSync(marksFile(id), text, 'utf8');
    const at = new Date(Date.parse('2026-02-01T00:00:00Z') + second * 1_000);
    utimesSync(marksFile(id), at, at);
  };
  const stepsOf = (json: any) => Object.fromEntries(json.timeline.steps.map((step: { id: string }) => [step.id, step]));

  it('une marque posée sur le disque est visible au GET suivant (la signature inclut etapes.json)', async () => {
    runs = [];
    const app = makeApp();
    const before = (await getJson(app, '/api/subjects/facturation')).json;
    assert.equal(stepsOf(before).discovery.mark, null);
    assert.equal(stepsOf(before).discovery.state, 'a-faire');
    writeMarks('facturation', JSON.stringify({ schemaVersion: 1, marks: { discovery: { state: 'fait', at: '2026-11-24T12:00:00.000Z' } } }), 1);
    const after = (await getJson(app, '/api/subjects/facturation')).json;
    assert.deepEqual(stepsOf(after).discovery.mark, { state: 'fait', at: '2026-11-24T12:00:00.000Z' });
    assert.equal(stepsOf(after).discovery.state, 'fait');
    assert.equal(after.timeline.next.anchor.stepId, 'discovery');
    // Marque retirée : le GET suivant la voit disparaître.
    rmSync(marksFile('facturation'));
    assert.equal(stepsOf((await getJson(app, '/api/subjects/facturation')).json).discovery.mark, null);
  });

  it('la signature change avec etapes.json (création, modification, retrait)', () => {
    const none = subjectsSignature(subjectsDir);
    writeMarks('autre', JSON.stringify({ schemaVersion: 1, marks: {} }), 2);
    const created = subjectsSignature(subjectsDir);
    assert.notEqual(created, none);
    writeMarks('autre', JSON.stringify({ schemaVersion: 1, marks: { qa: { state: 'sans-objet', at: '2026-11-24T12:00:00.000Z' } } }), 3);
    assert.notEqual(subjectsSignature(subjectsDir), created);
    rmSync(marksFile('autre'));
    assert.equal(subjectsSignature(subjectsDir), none);
  });

  it('etapes.json illisible : 200, aucune marque, avertissement dans timeline.warnings', async () => {
    runs = [];
    writeMarks('facturation', '{ pas du json', 4);
    const app = makeApp();
    const { status, json } = await getJson(app, '/api/subjects/facturation');
    assert.equal(status, 200);
    assert.ok(json.timeline.steps.every((step: { mark: unknown }) => step.mark === null));
    assert.equal(json.timeline.warnings.length, 1);
    assert.match(json.timeline.warnings[0], /etapes\.json/);
    assert.ok(!JSON.stringify(json).includes(root), 'aucun chemin absolu');
    assert.equal((await getJson(app, '/api/subjects')).status, 200, 'la liste ne tombe pas non plus');
    rmSync(marksFile('facturation'));
  });

  it('schemaVersion 2 : aucune marque, avertissement ; marque d’étape inconnue : ignorée avec avertissement', async () => {
    runs = [];
    writeMarks('facturation', JSON.stringify({ schemaVersion: 2, marks: { discovery: { state: 'fait', at: '2026-11-24T12:00:00.000Z' } } }), 5);
    const app = makeApp();
    const v2 = (await getJson(app, '/api/subjects/facturation')).json;
    assert.equal(stepsOf(v2).discovery.mark, null);
    assert.equal(v2.timeline.warnings.length, 1);
    writeMarks('facturation', JSON.stringify({ schemaVersion: 1, marks: { fantome: { state: 'fait', at: '2026-11-24T12:00:00.000Z' } } }), 6);
    const unknown = (await getJson(app, '/api/subjects/facturation')).json;
    assert.equal(unknown.timeline.warnings.length, 1);
    assert.match(unknown.timeline.warnings[0], /fantome/);
    rmSync(marksFile('facturation'));
  });

  it('sujet clos : frise en lecture seule (end closed, ni principale ni lancement)', async () => {
    runs = [];
    const { json } = await getJson(makeApp(), '/api/subjects/ancien');
    assert.equal(json.timeline.next.end, 'closed');
    assert.equal(json.timeline.next.principal, null);
    assert.ok(json.timeline.steps.every((step: { launch: unknown; replay: unknown }) => step.launch === null && step.replay === null));
  });

  it('parcours inconnu : timeline null, et next null dans la liste', async () => {
    writeSubject('sans-parcours-2', ['titre: Orphelin', 'parcours: inexistant', 'statut: actif']);
    const app = makeApp();
    assert.equal((await getJson(app, '/api/subjects/sans-parcours-2')).json.timeline, null);
    const item = (await getJson(app, '/api/subjects')).json.items.find((entry: { id: string }) => entry.id === 'sans-parcours-2');
    assert.equal(item.next, null);
    rmSync(path.join(subjectsDir, 'sans-parcours-2'), { recursive: true });
  });

  it('refus d’un A_VALIDER lu de l’index : l’étape est à reprendre ; marque plus récente qu’un run : fait', async () => {
    runs = [fakeRun('run-v', 'spec', {}, { subjectId: 'facturation', status: 'A_VALIDER', endedAt: '2026-11-24T10:30:00.000Z' })];
    (runs[0] as unknown as { decision: unknown }).decision = { outcome: 'refused', at: '2026-11-24T10:40:00.000Z' };
    const app = makeApp();
    assert.equal(stepsOf((await getJson(app, '/api/subjects/facturation')).json).spec.state, 'a-reprendre');
    runs = [fakeRun('run-v', 'spec', {}, { subjectId: 'facturation', status: 'ECHEC' })];
    assert.equal(stepsOf((await getJson(app, '/api/subjects/facturation')).json).spec.state, 'a-reprendre');
    writeMarks('facturation', JSON.stringify({ schemaVersion: 1, marks: { spec: { state: 'fait', at: '2026-11-25T00:00:00.000Z' } } }), 7);
    const marked = stepsOf((await getJson(app, '/api/subjects/facturation')).json).spec;
    assert.equal(marked.state, 'fait');
    assert.equal(marked.ruling.kind, 'marque');
    rmSync(marksFile('facturation'));
  });
});

describe('documents, étape courante et « à reprendre » (#40, ADR-0033)', () => {
  const docFile = (name: string, content = 'x') => {
    mkdirSync(path.join(root, 'docs'), { recursive: true });
    const target = path.join(root, 'docs', name);
    writeFileSync(target, content);
    return target;
  };
  const stepsOf = (json: any) => Object.fromEntries(json.timeline.steps.map((step: { id: string }) => [step.id, step]));
  const question = { n: 1, id: 'q1', text: 'Question ?', type: 'unique', options: [{ id: 'A', label: 'A' }, { id: 'B', label: 'B' }], recommended: ['A'], reason: null, missingSource: null, source: null, theme: null, ref: null, blocking: true, origin: 'block', issue: null };

  it('le détail rend documents : groupe de l’étape, nom, dossier relatif, accès ; aucun chemin absolu', async () => {
    const note = docFile('note.md');
    runs = [fakeRun('run-doc', 'spec', {}, { subjectId: 'facturation', outputs: [note] })];
    const { status, json } = await getJson(makeApp(), '/api/subjects/facturation');
    assert.equal(status, 200);
    const documents = json.documents;
    assert.equal(documents.total, 1);
    assert.equal(documents.runsTotal, 1);
    assert.equal(documents.partial, false);
    assert.deepEqual(documents.undeclared, []);
    assert.equal(documents.groups.length, 1);
    assert.equal(documents.groups[0].key, 'etape:spec');
    const [doc] = documents.groups[0].documents;
    assert.equal(doc.name, 'note.md');
    assert.equal(doc.folder, 'docs');
    assert.equal(doc.id, 'run:run-doc:0');
    assert.deepEqual(doc.access, { preview: true, open: true, reveal: true, reason: null });
    assert.ok(!JSON.stringify(json).includes(root), 'aucun chemin absolu');
  });

  it('un .html produit par un run reste visible et révélable, mais ni ouvrable ni en aperçu, sans raison de refus (ressource distante possible)', async () => {
    const page = docFile('rapport.html', '<img src="https://exemple.test/x.png">');
    const upper = docFile('RAPPORT2.HTML', '<p>x</p>');
    const doc = docFile('rapport.docx', 'x');
    runs = [fakeRun('run-doc', 'spec', {}, { subjectId: 'facturation', outputs: [page, upper, doc] })];
    const { json } = await getJson(makeApp(), '/api/subjects/facturation');
    const byName = Object.fromEntries(json.documents.groups[0].documents.map((entry: any) => [entry.name, entry.access]));
    assert.deepEqual(byName['rapport.html'], { preview: false, open: false, reveal: true, reason: null });
    assert.deepEqual(byName['RAPPORT2.HTML'], { preview: false, open: false, reveal: true, reason: null });
    assert.deepEqual(byName['rapport.docx'], { preview: false, open: true, reveal: true, reason: null });
  });

  it('realpath du cwd : un seul appel par cwd distinct et par requête, pas un par fichier ni un second pour le dossier', async () => {
    const files = [docFile('c1.md'), docFile('c2.md'), docFile('c3.md')];
    runs = [
      fakeRun('run-doc-a', 'spec', {}, { subjectId: 'facturation', outputs: [files[0], files[1]] }),
      fakeRun('run-doc-b', 'spec', {}, { subjectId: 'facturation', outputs: [files[2]], createdAt: '2026-11-24T09:00:00.000Z' }),
    ];
    const cwd = registry.actions.find((candidate) => candidate.id === 'spec')!.cwd as string;
    const seen: string[] = [];
    const documentsFs = { realpath: (target: string) => { seen.push(target); return realpathSync(target); }, isFile: (target: string) => statSync(target).isFile() };
    const { json } = await getJson(makeApp({ documentsFs }), '/api/subjects/facturation');
    assert.equal(json.documents.total, 3);
    assert.ok(json.documents.groups[0].documents.every((entry: any) => entry.access.open && entry.folder === 'docs'));
    assert.equal(seen.filter((target) => target === cwd).length, 1, `realpath du cwd : ${seen.length} appels au total`);
    assert.equal(seen.length, 1 + files.length);
  });

  it('fichier hors du cwd du registre ou supprimé : la ligne reste, grisée, avec sa raison', async () => {
    const gone = docFile('disparu.md');
    rmSync(gone);
    runs = [fakeRun('run-doc', 'spec', {}, { subjectId: 'facturation', outputs: [gone, path.join(tmpdir(), 'hors-registre.md')] })];
    const { status, json } = await getJson(makeApp(), '/api/subjects/facturation');
    assert.equal(status, 200);
    const reasons = Object.fromEntries(json.documents.groups[0].documents.map((doc: any) => [doc.name, doc.access.reason]));
    assert.deepEqual(reasons, { 'disparu.md': 'absent', 'hors-registre.md': 'outside' });
    assert.ok(json.documents.groups[0].documents.every((doc: any) => !doc.access.open && !doc.access.reveal && !doc.access.preview));
  });

  it('liens de sujet.yaml en tête de groups ; sujet sans run : documents vides', async () => {
    writeSubject('avec-liens', subjectYaml('Avec liens', ['documents:', '  - titre: Cahier des charges', '    url: https://example.test/cahier']));
    runs = [];
    const { json } = await getJson(makeApp(), '/api/subjects/avec-liens');
    assert.equal(json.documents.groups[0].kind, 'liens');
    assert.equal(json.documents.groups[0].documents[0].name, 'Cahier des charges');
    assert.equal(json.documents.total, 1);
    assert.equal(json.documents.runsTotal, 0);
    rmSync(path.join(subjectsDir, 'avec-liens'), { recursive: true });
    const bare = (await getJson(makeApp(), '/api/subjects/autre')).json.documents;
    assert.deepEqual([bare.groups, bare.total, bare.runsTotal, bare.partial, bare.truncated, bare.undeclared, bare.warnings], [[], 0, 0, false, false, [], []]);
  });

  it('parcours inconnu : 200, tout est « hors parcours »', async () => {
    writeSubject('sans-parcours-3', ['titre: Orphelin', 'parcours: inexistant', 'statut: actif']);
    const note = docFile('orphelin.md');
    runs = [fakeRun('run-doc', 'spec', {}, { subjectId: 'sans-parcours-3', outputs: [note] })];
    const { status, json } = await getJson(makeApp(), '/api/subjects/sans-parcours-3');
    assert.equal(status, 200);
    assert.deepEqual(json.documents.groups.map((group: any) => group.kind), ['hors-parcours']);
    assert.deepEqual(json.documents.undeclared, []);
    rmSync(path.join(subjectsDir, 'sans-parcours-3'), { recursive: true });
  });

  it('plus de 50 entrées de meta.outputs : seules les 50 premières sont prises, sans erreur', async () => {
    const many = Array.from({ length: 60 }, (_, i) => docFile(`m${i}.md`));
    runs = [fakeRun('run-doc', 'spec', {}, { subjectId: 'facturation', outputs: many })];
    const { status, json } = await getJson(makeApp(), '/api/subjects/facturation');
    assert.equal(status, 200);
    assert.equal(json.documents.total, 50);
    assert.deepEqual(json.documents.warnings, []);
  });

  it('un run dont la lecture de meta.outputs lève ne fait jamais échouer la route : 200, les autres documents restent', async () => {
    const fine = docFile('sain.md');
    const hostile = fakeRun('run-hostile', 'spec', {}, { subjectId: 'facturation', outputs: [fine] });
    const refuse = (): never => { throw new Error('lecture impossible'); };
    (hostile.meta as Record<string, unknown>).outputs = new Proxy([fine], { get: (target, key, receiver) => (typeof key === 'string' && /^\d+$/.test(key) ? refuse() : Reflect.get(target, key, receiver)) });
    runs = [fakeRun('run-sain', 'spec', {}, { subjectId: 'facturation', outputs: [fine], createdAt: '2026-11-24T09:00:00.000Z' }), hostile];
    const { status, json } = await getJson(makeApp(), '/api/subjects/facturation');
    assert.equal(status, 200);
    assert.equal(json.documents.total, 1);
    assert.equal(json.documents.groups[0].documents[0].head.runId, 'run-sain');
  });

  it('la liste rend currentStep (même calcul que la page) et toResume par item', async () => {
    runs = [];
    const app = makeApp();
    const list = (await getJson(app, '/api/subjects')).json;
    for (const id of ['facturation', 'autre', 'ancien']) {
      const item = list.items.find((entry: { id: string }) => entry.id === id);
      const detail = (await getJson(app, `/api/subjects/${id}`)).json;
      assert.deepEqual(item.currentStep, currentStepOf(detail.timeline), id);
      assert.deepEqual(item.toResume, [], id);
    }
    const facturation = list.items.find((entry: { id: string }) => entry.id === 'facturation');
    assert.equal(typeof facturation.currentStep.stepId, 'string', 'sujet sans run : l’entrée du parcours');
  });

  it('toResume : échec sans rejeu, et questions ouvertes, avec étape et libellés du registre', async () => {
    runs = [
      fakeRun('r-echec', 'spec', {}, { subjectId: 'facturation', status: 'ECHEC', createdAt: '2026-11-24T10:00:00.000Z' }),
      fakeRun('r-quest', 'spec', {}, { subjectId: 'autre', status: 'A_REPONDRE', questions: [question], createdAt: '2026-11-24T11:00:00.000Z' }),
    ];
    const list = (await getJson(makeApp(), '/api/subjects')).json;
    const by = (id: string) => list.items.find((item: { id: string }) => item.id === id);
    assert.deepEqual(by('facturation').toResume, [{
      reason: 'echec', runId: 'r-echec', stepId: 'spec', stepLabel: 'Spécification', actionLabel: 'Rédiger une spec', status: 'ECHEC', count: 1,
    }]);
    assert.deepEqual(by('autre').toResume, [{
      reason: 'questions', runId: 'r-quest', stepId: 'spec', stepLabel: 'Spécification', actionLabel: 'Rédiger une spec', status: 'A_REPONDRE', count: 1,
    }]);
    assert.deepEqual(by('ancien').toResume, []);
    assert.equal(stepsOf((await getJson(makeApp(), '/api/subjects/facturation')).json).spec.state, 'a-reprendre');
  });

  it('sujet clos : toResume vide même avec un échec ; parcours inconnu : currentStep null, toResume sans étape', async () => {
    writeSubject('sans-parcours-4', ['titre: Orphelin', 'parcours: inexistant', 'statut: actif']);
    runs = [
      fakeRun('r-clos', 'spec', {}, { subjectId: 'ancien', status: 'ECHEC' }),
      fakeRun('r-orph', 'spec', {}, { subjectId: 'sans-parcours-4', status: 'ECHEC' }),
    ];
    const list = (await getJson(makeApp(), '/api/subjects')).json;
    const by = (id: string) => list.items.find((item: { id: string }) => item.id === id);
    assert.deepEqual(by('ancien').toResume, []);
    assert.equal(by('sans-parcours-4').currentStep, null);
    assert.deepEqual(by('sans-parcours-4').toResume.map((item: any) => [item.reason, item.stepId, item.stepLabel, item.actionLabel]), [['echec', null, null, 'Rédiger une spec']]);
    rmSync(path.join(subjectsDir, 'sans-parcours-4'), { recursive: true });
  });
});
