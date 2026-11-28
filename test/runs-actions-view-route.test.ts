// Routes enrichies de #79 (ADR-0034, lot C1) : GET /api/runs pose subjectId, subjectInferred et subjects ; GET /api/actions
// pose journeys et description. Les routes d'un seul run ne posent pas subjectId. Index et sujets en mémoire ou en dossier temporaire.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { loadRegistry } from '../src/registry/load.ts';
import type { Journey } from '../src/registry/schema.ts';
import { createApp } from '../src/server/app.ts';
import type { IndexReader } from '../src/server/app.ts';
import { MarksStore } from '../src/server/marks.ts';
import { SearchIndex } from '../src/server/search.ts';
import { SubjectIndex } from '../src/server/subjects.ts';

let root: string;
let subjectsDir: string;
let registry: ReturnType<typeof loadRegistry>;

const HOST = { host: '127.0.0.1:1' };
let tick = 0;

function writeSubject(id: string, lines: string[]): void {
  const dir = path.join(subjectsDir, id);
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'sujet.yaml');
  writeFileSync(file, lines.join('\n'), 'utf8');
  const at = new Date(Date.parse('2026-01-01T00:00:00Z') + ++tick * 5_000);
  utimesSync(file, at, at);
}

const subjectYaml = (title: string, extra: string[] = [], status = 'actif') =>
  [`titre: ${title}`, 'parcours: produit', `statut: ${status}`, 'createdAt: 2026-11-24T10:00:00.000Z', ...extra];

/** Run en mémoire : le strict nécessaire à runSummary. */
function fakeRun(id: string, actionId: string, params: Record<string, string>, extra: Record<string, unknown> = {}) {
  return {
    folder: id, hasTranscript: false, transcriptSize: null, metaStat: { mtimeMs: 1, size: 1 }, marksStat: null, reportCache: null,
    marks: { readAt: null },
    meta: {
      schemaVersion: 1, id, actionId, provider: 'Test', runner: 'claude', status: 'OK', cause: null, params,
      createdAt: `2026-11-24T10:${id.length.toString().padStart(2, '0')}:00.000Z`, startedAt: null, endedAt: null, durationMs: null, costUsd: null,
      sessionId: null, parentRunId: null,
      action: { label: actionId, params: [{ name: 'cle', type: 'string', required: true }] },
      ...extra,
    },
  };
}

const runs = [
  fakeRun('explicite', 'spec', { cle: 'IDT-9' }, { subjectId: 'facturation' }),
  fakeRun('deduit-', 'spec', { cle: 'IDT-7' }),
  fakeRun('ambigu--', 'spec', { cle: 'IDT-1' }),
  fakeRun('sans-sujet', 'spec', { cle: 'IDT-404' }),
  fakeRun('supprime', 'spec', { cle: 'x' }, { subjectId: 'disparu' }),
];
const fakeIndex = (): IndexReader => ({
  list: () => runs, get: (id: string) => runs.find((run) => run.folder === id), report: () => null, errors: () => [], epoch: 1, startedAt: 0,
} as unknown as IndexReader);

function makeApp(options: { subjects?: SubjectIndex | null } = {}) {
  const index = fakeIndex();
  const marks = new MarksStore({ index: { ...index, setMarks: () => {} } as never });
  const journeys: Journey[] = [
    {
      id: 'produit', label: 'Sujet produit', provider: 'AgentPO', source: { file: 'x.yaml', line: 1 },
      steps: [
        { id: 'discovery', label: 'Discovery', after: [], params: {}, source: { file: 'x.yaml', line: 2 } },
        { id: 'spec', label: 'Spécification', action: 'spec', after: ['discovery'], params: {}, source: { file: 'x.yaml', line: 3 } },
      ],
    },
    {
      id: 'veille', label: 'Veille', provider: 'AgentPO', source: { file: 'x.yaml', line: 9 },
      steps: [{ id: 'lire', label: 'Lire', action: 'nuage', after: [], params: {}, source: { file: 'x.yaml', line: 10 } }],
    },
  ];
  return createApp({
    index, marks, search: new SearchIndex(), distDir: root, getPort: () => 1,
    registry: { actions: registry.actions, journeys },
    ...(options.subjects === null ? {} : { subjects: options.subjects ?? new SubjectIndex({ dir: subjectsDir }) }),
  });
}

const getJson = async (app: ReturnType<typeof makeApp>, target: string) => {
  const res = await app.request(target, { headers: HOST });
  return { status: res.status, json: (await res.json()) as any };
};

before(() => {
  root = mkdtempSync(path.join(tmpdir(), 'agenticos-runs-actions-view-'));
  subjectsDir = path.join(root, 'sujets');
  mkdirSync(subjectsDir);
  const registryFile = path.join(root, 'actions.yaml');
  writeFileSync(registryFile, [
    'actions:',
    '  - id: spec',
    '    label: Rédiger une spec',
    '    description: "Transforme un besoin brut en spécification prête à relire."',
    '    details:',
    '      depart: "Un besoin brut, une demande client ou un compte rendu."',
    '      arrivee: "Une US au gabarit, prête à passer le DOR."',
    '    runner: claude',
    '    prompt: "{{cle}}"',
    '    params: [{ name: cle, required: true }]',
    '    outputs: ["docs/*.md"]',
    '  - { id: nuage, label: Routine cloud, runner: cloud-trigger, trigger_id: trig_test }',
  ].join('\n'), 'utf8');
  registry = loadRegistry(registryFile);
  assert.deepEqual(registry.errors, []);
  writeSubject('facturation', subjectYaml('Facturation électronique', ['jira: [IDT-1, IDT-2]']));
  writeSubject('ancien', subjectYaml('Ancien sujet', ['jira: [IDT-1]'], 'clos'));
  writeSubject('autre', subjectYaml('Autre sujet', ['jira: [IDT-7]']));
  writeSubject('abc', subjectYaml('Abricot', ['jira: [IDT-30]']));
  writeSubject('casse', ['titre: Cassé', 'parcours: produit', 'statut: nimporte']);
});

after(() => rmSync(root, { recursive: true, force: true }));

describe('GET /api/runs : sujet et paramètre principal (ADR-0034 §1)', () => {
  const itemsById = async (app: ReturnType<typeof makeApp>) => {
    const { json } = await getJson(app, '/api/runs');
    return { json, byId: new Map<string, any>(json.items.map((item: any) => [item.id, item])) };
  };

  it('subjectId explicite : l’id, subjectInferred faux', async () => {
    const { byId } = await itemsById(makeApp());
    assert.equal(byId.get('explicite').subjectId, 'facturation');
    assert.equal(byId.get('explicite').subjectInferred, false);
  });

  it('subjectId déduit d’une clé Jira : l’id, subjectInferred vrai', async () => {
    const { byId } = await itemsById(makeApp());
    assert.equal(byId.get('deduit-').subjectId, 'autre');
    assert.equal(byId.get('deduit-').subjectInferred, true);
  });

  it('ambigu ou sans sujet : null, subjectInferred faux ; un sujet explicite supprimé garde son id brut', async () => {
    const { byId } = await itemsById(makeApp());
    for (const id of ['ambigu--', 'sans-sujet']) {
      assert.equal(byId.get(id).subjectId, null, id);
      assert.equal(byId.get(id).subjectInferred, false, id);
    }
    assert.equal(byId.get('supprime').subjectId, 'disparu');
    assert.equal(byId.get('supprime').subjectInferred, false);
  });

  it('sans index des sujets : subjectId nul partout et subjects vide', async () => {
    const { json, byId } = await itemsById(makeApp({ subjects: null }));
    assert.deepEqual(json.subjects, []);
    for (const item of byId.values()) {
      assert.equal(item.subjectId, null, item.id);
      assert.equal(item.subjectInferred, false, item.id);
    }
  });

  it('subjects : actifs d’abord puis clos, par titre, illisibles écartés', async () => {
    const { json } = await itemsById(makeApp());
    assert.deepEqual(json.subjects, [
      { id: 'abc', title: 'Abricot', status: 'actif' },
      { id: 'autre', title: 'Autre sujet', status: 'actif' },
      { id: 'facturation', title: 'Facturation électronique', status: 'actif' },
      { id: 'ancien', title: 'Ancien sujet', status: 'clos' },
    ]);
  });

  it('paramPreview sort dans la liste, les champs existants restent', async () => {
    const { json, byId } = await itemsById(makeApp());
    assert.deepEqual(byId.get('deduit-').paramPreview, { name: 'cle', value: 'IDT-7', truncated: false, others: 0 });
    for (const key of ['items', 'total', 'overall', 'indexed', 'actions', 'subjects']) assert.ok(key in json, key);
    for (const key of ['id', 'actionId', 'label', 'provider', 'status', 'createdAt', 'readAt']) assert.ok(key in byId.get('deduit-'), key);
  });

  it('la liste ne modifie pas les résumés partagés : une seconde lecture donne le même résultat', async () => {
    const app = makeApp();
    const first = await getJson(app, '/api/runs');
    const second = await getJson(app, '/api/runs');
    assert.deepEqual(second.json.items, first.json.items);
  });

  it('les routes d’un seul run ne posent pas subjectId', async () => {
    const app = makeApp();
    const { status, json } = await getJson(app, '/api/runs/explicite');
    assert.equal(status, 200);
    const summary = json.summary ?? json;
    assert.ok(!('subjectId' in summary), 'GET /api/runs/:id');
    assert.ok(!('subjectInferred' in summary));
    assert.ok(!('subjectId' in json));
  });
});

describe('GET /api/actions : description, details et parcours (ADR-0034 §2 et §3, ADR-0040)', () => {
  it('description : le texte, ou null sans description', async () => {
    const { json } = await getJson(makeApp(), '/api/actions');
    const byId = new Map<string, any>(json.items.map((item: any) => [item.id, item]));
    assert.equal(byId.get('spec').description, 'Transforme un besoin brut en spécification prête à relire.');
    assert.equal(byId.get('nuage').description, null);
  });

  it('details et outputs (ADR-0040) : le texte du fournisseur, les globs déclarés ; null et [] sans eux', async () => {
    const { json } = await getJson(makeApp(), '/api/actions');
    const byId = new Map<string, any>(json.items.map((item: any) => [item.id, item]));
    assert.deepEqual(byId.get('spec').details, {
      depart: 'Un besoin brut, une demande client ou un compte rendu.',
      arrivee: 'Une US au gabarit, prête à passer le DOR.',
    });
    assert.deepEqual(byId.get('spec').outputs, ['docs/*.md']);
    assert.equal(byId.get('nuage').details, null);
    assert.deepEqual(byId.get('nuage').outputs, []);
  });

  it('journeys : ordre du registre, étapes dans l’ordre, actionId nul pour un jalon, after des étapes, rien d’autre', async () => {
    const { json } = await getJson(makeApp(), '/api/actions');
    assert.deepEqual(json.journeys, [
      {
        id: 'produit', label: 'Sujet produit', provider: 'AgentPO',
        steps: [
          { id: 'discovery', label: 'Discovery', actionId: null, after: [] },
          { id: 'spec', label: 'Spécification', actionId: 'spec', after: ['discovery'] },
        ],
      },
      { id: 'veille', label: 'Veille', provider: 'AgentPO', steps: [{ id: 'lire', label: 'Lire', actionId: 'nuage', after: [] }] },
    ]);
    assert.ok(Array.isArray(json.registryErrors));
  });
});
