// Pièces jointes choisies au lancement (#133, ADR-0045, lot B) : POST /api/runs { pieces }, GET /api/actions (subjectContext),
// détail d'un run (subjectPieces), arguments du CLI (--piece=<entrée> collé). Lanceur simulé : aucun process.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { loadRegistry } from '../src/registry/load.ts';
import { createApp } from '../src/server/app.ts';
import type { IndexReader } from '../src/server/app.ts';
import { cliArgs } from '../src/server/launcher.ts';
import type { LaunchRequest } from '../src/server/launcher.ts';
import { MarksStore } from '../src/server/marks.ts';
import { SearchIndex } from '../src/server/search.ts';
import { SubjectIndex } from '../src/server/subjects.ts';
import { runDetail } from '../src/server/view.ts';
import type { IndexedRun } from '../src/server/index.ts';

let root: string;
let subjectsDir: string;
let registryFile: string;
let registry: ReturnType<typeof loadRegistry>;
const calls: LaunchRequest[] = [];

const HOST = { host: '127.0.0.1:1' };
const POST_HEADERS = { ...HOST, 'content-type': 'application/json', 'x-agenticos': '1' };

function makeApp() {
  const index = { list: () => [], get: () => undefined, report: () => null, errors: () => [], epoch: 1, startedAt: 0 } as unknown as IndexReader;
  const marks = new MarksStore({ index: { ...index, setMarks: () => {} } as never });
  return createApp({
    index, marks, search: new SearchIndex(), distDir: root, getPort: () => 1,
    registry: { actions: registry.actions, journeys: [] },
    registryFile, launch: async (request) => { calls.push(request); return { ok: true, id: 'run-lance' }; },
    subjects: new SubjectIndex({ dir: subjectsDir }),
  });
}
const post = async (body: unknown) => {
  const res = await makeApp().request('/api/runs', { method: 'POST', headers: POST_HEADERS, body: JSON.stringify(body) });
  return { status: res.status, json: (await res.json()) as any };
};

before(() => {
  root = mkdtempSync(path.join(tmpdir(), 'agenticos-launch-pieces-'));
  subjectsDir = path.join(root, 'sujets');
  mkdirSync(path.join(subjectsDir, 's1'), { recursive: true });
  writeFileSync(path.join(subjectsDir, 's1', 'sujet.yaml'), 'titre: Sujet un\nparcours: produit\nstatut: actif\ncreatedAt: 2026-11-24T10:00:00.000Z\n');
  registryFile = path.join(root, 'actions.yaml');
  writeFileSync(registryFile, [
    'actions:',
    '  - { id: avec, label: Avec, runner: claude, prompt: Bonjour, contexte_sujet: true }',
    '  - { id: skill, label: Skill, runner: claude, skill: product-spec, contexte_sujet: true }',
    '  - { id: sans, label: Sans, runner: claude, prompt: Bonjour }',
    '',
  ].join('\n'), 'utf8');
  registry = loadRegistry(registryFile);
  assert.deepEqual(registry.errors, []);
});
after(() => rmSync(root, { recursive: true, force: true }));

describe('POST /api/runs : pieces', () => {
  it('pieces transmises au lanceur, sans doublon ; vide : rien', async () => {
    calls.length = 0;
    const ok = await post({ actionId: 'avec', subjectId: 's1', pieces: ['pj:cahier.pdf', 'lien:https://a.example/x', 'pj:cahier.pdf'] });
    assert.equal(ok.status, 202, JSON.stringify(ok.json));
    assert.deepEqual((calls[0] as { pieces?: string[] }).pieces, ['pj:cahier.pdf', 'lien:https://a.example/x']);
    const skill = await post({ actionId: 'skill', subjectId: 's1', pieces: ['pj:a.pdf'] });
    assert.equal(skill.status, 202);
    const empty = await post({ actionId: 'sans', subjectId: 's1', pieces: [] });
    assert.equal(empty.status, 202);
    assert.equal(Object.hasOwn(calls[2], 'pieces'), false);
  });

  const refusals: [string, unknown][] = [
    ['action sans la clé', { actionId: 'sans', subjectId: 's1', pieces: ['pj:a.pdf'] }],
    ['sans sujet', { actionId: 'avec', pieces: ['pj:a.pdf'] }],
    ['entrée hors forme', { actionId: 'avec', subjectId: 's1', pieces: ['a.pdf'] }],
    ['chemin dans un nom', { actionId: 'avec', subjectId: 's1', pieces: ['pj:../x'] }],
    ['URL non http', { actionId: 'avec', subjectId: 's1', pieces: ['lien:javascript:alert(1)'] }],
    ['non-liste', { actionId: 'avec', subjectId: 's1', pieces: 'pj:a.pdf' }],
    ['entrée non texte', { actionId: 'avec', subjectId: 's1', pieces: [3] }],
    ['plus de 50', { actionId: 'avec', subjectId: 's1', pieces: Array.from({ length: 51 }, (_, i) => `pj:f${i}.txt`) }],
  ];
  for (const [label, body] of refusals) {
    it(`${label} → 400 code pieces, aucun lancement`, async () => {
      calls.length = 0;
      const reply = await post(body);
      assert.equal(reply.status, 400, JSON.stringify(reply.json));
      assert.equal(reply.json.code, 'pieces');
      assert.equal(typeof reply.json.error, 'string');
      assert.equal(calls.length, 0);
    });
  }

  it('50 pièces : accepté', async () => {
    const reply = await post({ actionId: 'avec', subjectId: 's1', pieces: Array.from({ length: 50 }, (_, i) => `pj:f${i}.txt`) });
    assert.equal(reply.status, 202);
  });
});

describe('GET /api/actions : subjectContext', () => {
  it('true pour une action claude qui déclare la clé, false sinon', async () => {
    const res = await makeApp().request('/api/actions', { headers: HOST });
    const items = ((await res.json()) as { items: { id: string; subjectContext: boolean }[] }).items;
    const flag = (id: string) => items.find((item) => item.id === id)?.subjectContext;
    assert.equal(flag('avec'), true);
    assert.equal(flag('skill'), true);
    assert.equal(flag('sans'), false);
  });
});

describe('détail d’un run : subjectPieces', () => {
  const entry = (extra: Record<string, unknown>) => ({
    folder: 'r1', hasTranscript: false, transcriptSize: null, marks: { readAt: null },
    meta: {
      schemaVersion: 1, id: 'r1', actionId: 'avec', provider: 'Test', runner: 'claude', status: 'OK', cause: null, params: {},
      createdAt: '2026-11-24T10:00:00.000Z', startedAt: null, endedAt: null, durationMs: null, costUsd: null, sessionId: null,
      parentRunId: null, action: { label: 'Avec' }, ...extra,
    },
  }) as unknown as IndexedRun;
  it('liste vide si absent ; entrées valides seules si le meta a été modifié', () => {
    assert.deepEqual(runDetail(entry({}), null).subjectPieces, []);
    assert.deepEqual(runDetail(entry({ subjectPieces: ['pj:a.pdf', 'pj:..\\x', 'lien:javascript:1', 7, 'lien:https://a.example/'] }), null).subjectPieces, ['pj:a.pdf', 'lien:https://a.example/']);
    assert.deepEqual(runDetail(entry({ subjectPieces: 'pj:a.pdf' }), null).subjectPieces, []);
  });
});

describe('arguments du CLI : --piece', () => {
  it('une option collée par pièce, après --sujet et avant --modele ; sans pièce, la ligne est celle d’avant', () => {
    const base = { actionId: 'avec', params: {}, registryFile: 'actions.yaml', subjectId: 's1' };
    assert.deepEqual(
      cliArgs({ ...base, pieces: ['pj:a b.pdf', 'lien:https://a.example/?x=1'], model: 'opus' }, 'cli.ts'),
      ['cli.ts', 'run', 'avec', '--sujet=s1', '--piece=pj:a b.pdf', '--piece=lien:https://a.example/?x=1', '--modele=opus', '--detach', '--registry', 'actions.yaml'],
    );
    assert.deepEqual(cliArgs(base, 'cli.ts'), ['cli.ts', 'run', 'avec', '--sujet=s1', '--detach', '--registry', 'actions.yaml']);
  });
});
