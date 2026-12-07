// Lecture par requête (#193) : le module créé une fois par requête mémoïse liste, résumés, drapeaux et rattachements, lit le
// registre et les sujets une seule fois, et rend les vues qui les partagent. En process : faux index en mémoire, sujets et
// runs dans un dossier temporaire, aucun port.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { loadRegistry } from '../src/registry/load.ts';
import type { Journey } from '../src/registry/schema.ts';
import { staticRegistry } from '../src/server/app.ts';
import type { RegistryView } from '../src/server/app.ts';
import type { IndexedRun } from '../src/server/index.ts';
import { createReading, sendIndexOf } from '../src/server/reading.ts';
import type { ReadingDeps, ReadingIndex } from '../src/server/reading.ts';
import { SubjectIndex } from '../src/server/subjects.ts';
import type { SubjectSnapshot } from '../src/server/subjects.ts';
import { buildInbox, byStartDesc, inboxFlagsOf, runSummary } from '../src/server/view.ts';

const NOW = Date.parse('2026-11-24T12:00:00.000Z');
const ENV = 'AGENTICOS_RUNS_DIR';

let root: string;
let subjectsDir: string;
let savedRunsDir: string | undefined;
let registryView: () => RegistryView;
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

/** Run en mémoire : le strict nécessaire aux vues de lecture. */
function fakeRun(id: string, minute: number, extra: Record<string, unknown> = {}, readAt: string | null = null): IndexedRun {
  const at = `2026-11-24T10:${String(minute).padStart(2, '0')}:00.000Z`;
  return {
    folder: id, hasTranscript: false, transcriptSize: null, metaStat: { mtimeMs: 1, size: 1 }, marksStat: null, reportCache: null,
    marks: { readAt },
    meta: {
      schemaVersion: 1, id, actionId: 'spec', provider: 'Test', runner: 'claude', status: 'OK', cause: null, params: {},
      createdAt: at, startedAt: at, endedAt: `2026-11-24T11:${String(minute).padStart(2, '0')}:00.000Z`, durationMs: 1000, costUsd: null,
      sessionId: null, parentRunId: null,
      action: { label: 'Rédiger une spec', params: [{ name: 'cle', type: 'string', required: true }] },
      ...extra,
    },
  } as unknown as IndexedRun;
}

/** Ordre de l'index (création décroissante) ; débuts volontairement dans un autre ordre pour distinguer les deux tris. */
const RUNS: IndexedRun[] = [
  fakeRun('r-explicite', 40, { subjectId: 'facturation', params: { cle: 'IDT-9' }, startedAt: '2026-11-24T09:00:00.000Z' }),
  fakeRun('r-deduit', 30, { params: { cle: 'IDT-7' } }),
  fakeRun('r-lu', 20, { subjectId: 'facturation', params: { cle: 'IDT-9' } }, '2026-11-24T11:30:00.000Z'),
  fakeRun('r-en-cours', 10, { status: 'EN_COURS', endedAt: null, durationMs: null, params: { cle: 'IDT-404' } }),
];

/** Faux index qui compte ses lectures : `list` trie à chaque appel dans le vrai. */
function countingIndex(runs: IndexedRun[] = RUNS) {
  const counts = { list: 0, get: 0 };
  const index: ReadingIndex = {
    list: () => {
      counts.list += 1;
      return [...runs];
    },
    get: (id: string) => {
      counts.get += 1;
      return runs.find((run) => run.folder === id);
    },
    report: () => null,
  } as unknown as ReadingIndex;
  return { index, counts };
}

function readingWith(overrides: Partial<ReadingDeps> = {}, runs: IndexedRun[] = RUNS) {
  const { index, counts } = countingIndex(runs);
  const reads = { registry: 0, subjects: 0 };
  const subjects = new SubjectIndex({ dir: subjectsDir });
  const reading = createReading({
    index,
    registry: () => {
      reads.registry += 1;
      return registryView();
    },
    subjects: (): SubjectSnapshot | null => {
      reads.subjects += 1;
      return subjects.current();
    },
    now: () => NOW,
    labelsOf: (view) => new Map(view.registry.actions.map((action) => [action.id, action.label])),
    jiraBrowseUrl: null,
    continuability: () => ({ ok: false, code: 'test', reason: 'test' }) as never,
    ...overrides,
  });
  return { reading, counts, reads, index };
}

before(() => {
  root = mkdtempSync(path.join(tmpdir(), 'agenticos-reading-'));
  savedRunsDir = process.env[ENV];
  process.env[ENV] = path.join(root, 'runs');
  mkdirSync(path.join(root, 'runs'));
  subjectsDir = path.join(root, 'sujets');
  mkdirSync(subjectsDir);
  const registryFile = path.join(root, 'actions.yaml');
  writeFileSync(registryFile, [
    'actions:',
    '  - id: spec',
    '    label: Rédiger une spec',
    '    runner: claude',
    '    prompt: "{{cle}}"',
    '    params: [{ name: cle, required: true }]',
  ].join('\n'), 'utf8');
  const registry = loadRegistry(registryFile);
  assert.deepEqual(registry.errors, []);
  const journeys: Journey[] = [{
    id: 'produit', label: 'Sujet produit', provider: 'AgentPO', source: { file: 'x.yaml', line: 1 },
    steps: [
      { id: 'discovery', label: 'Discovery', after: [], params: {}, source: { file: 'x.yaml', line: 2 } },
      { id: 'spec', label: 'Spécification', action: 'spec', after: ['discovery'], params: {}, source: { file: 'x.yaml', line: 3 } },
    ],
  }];
  registryView = staticRegistry({ actions: registry.actions, journeys });
  writeSubject('facturation', subjectYaml('Facturation électronique', ['jira: [IDT-9]']));
  writeSubject('autre', subjectYaml('Autre sujet', ['jira: [IDT-7]']));
  writeSubject('ancien', subjectYaml('Ancien sujet', [], 'clos'));
  writeSubject('casse', ['titre: Cassé', 'parcours: produit', 'statut: nimporte']);
});

after(() => {
  if (savedRunsDir === undefined) delete process.env[ENV];
  else process.env[ENV] = savedRunsDir;
  rmSync(root, { recursive: true, force: true });
});

describe('lecture par requête : mémoïsation (#193)', () => {
  it('toutes les vues d’une requête partagent une seule liste de l’index, un registre et un instantané des sujets', () => {
    const { reading, counts, reads } = readingWith();
    reading.inbox();
    reading.decideQueue();
    reading.quality(30);
    reading.subjectList();
    reading.subjectDetail('facturation');
    reading.attachedRuns();
    reading.proposalsOf('r-explicite');
    assert.equal(counts.list, 1, 'index.list() trié une seule fois');
    assert.equal(reads.registry, 1, 'registre lu une fois (ADR-0013)');
    assert.equal(reads.subjects, 1, 'instantané des sujets lu une fois');
  });

  it('un résumé par run et par requête : candidats, rattachements et file partagent le même objet', () => {
    const { reading } = readingWith();
    const fromCandidates = reading.candidates().find(({ summary }) => summary.id === 'r-explicite')!.summary;
    const fromSubject = reading.attachedRuns().get('facturation')!.find(({ summary }) => summary.id === 'r-explicite')!.summary;
    assert.equal(fromSubject, fromCandidates);
    assert.equal(reading.summaryOf(RUNS[0]!), fromCandidates);
    assert.equal(reading.candidates(), reading.candidates(), 'candidats calculés une fois');
    assert.equal(reading.flags(), reading.flags(), 'drapeaux calculés une fois');
  });

  it('/api/quality ne recalcule pas la file « À décider » de la requête', () => {
    const { reading, counts } = readingWith();
    const queue = reading.decideQueue();
    const gets = counts.get;
    reading.quality(30);
    assert.equal(counts.get, gets, 'aucune relecture de run : la file mémoïsée sert');
    assert.equal(reading.decideQueue(), queue);
  });

  it('deux requêtes, deux lectures : rien n’est gardé d’une requête à l’autre (ADR-0002, ADR-0009)', () => {
    const { index, counts } = countingIndex();
    const deps = {
      index, registry: registryView, subjects: () => null, now: () => NOW,
      labelsOf: (view: RegistryView) => new Map(view.registry.actions.map((action) => [action.id, action.label])),
    };
    createReading(deps).inbox();
    createReading(deps).inbox();
    assert.equal(counts.list, 2);
  });
});

describe('lecture par requête : santé (#193)', () => {
  it('réconciliation sans résumé ni tri par début : id, statut et CR, dans l’ordre de l’index', () => {
    const { reading, counts, reads } = readingWith();
    const candidates = reading.reconcileCandidates();
    assert.deepEqual(candidates.map(({ summary }) => summary), RUNS.map((run) => ({ id: run.folder, status: run.meta.status })));
    assert.equal(candidates[3]!.source, null, 'run en cours : pas de corps');
    assert.deepEqual(candidates[0]!.source, { id: 'r-explicite', file: path.join(root, 'runs', 'r-explicite', 'report.md') });
    assert.equal(reading.runs().length, RUNS.length);
    assert.equal(counts.list, 1, 'un seul tri de l’index pour la santé');
    assert.equal(reads.registry, 0, 'registre non lu tant qu’aucune vue ne le demande');
    assert.equal(reads.subjects, 0);
  });
});

describe('lecture par requête : vues (#193)', () => {
  it('boîte CR : candidats triés par début décroissant et drapeaux d’envoi, comme buildInbox', () => {
    const { reading, index } = readingWith();
    const expected = buildInbox(RUNS.map(runSummary).sort(byStartDesc), inboxFlagsOf(RUNS, sendIndexOf(index)));
    assert.deepEqual(reading.inbox(), expected);
    assert.deepEqual(reading.inbox().items.map((item) => item.id), ['r-deduit', 'r-explicite']);
  });

  it('file « À décider » vide sur ce jeu, jour local de l’horloge', () => {
    const { reading } = readingWith();
    assert.deepEqual(reading.decideQueue(), {
      items: [], total: 0, byKind: { question: 0, proposition: 0, revision: 0, recette: 0, pieces: 0, brouillon: 0 },
    });
  });

  it('sans index des sujets : 503 pour la liste et la fiche', () => {
    const { reading } = readingWith({ subjects: () => null });
    assert.deepEqual(reading.subjectList(), { status: 503, body: { error: 'sujets indisponibles' } });
    assert.deepEqual(reading.subjectDetail('facturation'), { status: 503, body: { error: 'sujets indisponibles' } });
    assert.deepEqual(reading.attachedTo('facturation'), []);
  });

  it('liste des sujets : actifs d’abord, runs rattachés (explicites et déduits), CR non lus', () => {
    const { reading } = readingWith();
    const reply = reading.subjectList();
    assert.equal(reply.status, 200);
    const items = reply.body.items as { id: string; runs: number; unread: number; lastRun: { id: string } | null }[];
    assert.deepEqual(items.map((item) => item.id), ['autre', 'facturation', 'ancien']);
    const facturation = items.find((item) => item.id === 'facturation')!;
    assert.equal(facturation.runs, 2);
    assert.equal(facturation.unread, 1);
    assert.equal(facturation.lastRun?.id, 'r-lu', 'dernier run par début');
    assert.equal(items.find((item) => item.id === 'autre')!.runs, 1);
    assert.equal((reply.body.invalid as unknown[]).length, 1);
    assert.equal(reply.body.jiraBrowseUrl, null);
  });

  it('fiche d’un sujet : contrôles dans l’ordre, runs triés par début avec leur mode', () => {
    const { reading } = readingWith();
    assert.deepEqual(reading.subjectDetail('../x'), { status: 404, body: { error: 'sujet introuvable' } });
    assert.equal(reading.subjectDetail('casse').status, 422);
    assert.deepEqual(reading.subjectDetail('inconnu'), { status: 404, body: { error: 'sujet introuvable' } });
    const reply = reading.subjectDetail('facturation');
    assert.equal(reply.status, 200);
    const runs = reply.body.runs as { id: string; attachment: string }[];
    assert.deepEqual(runs.map((run) => [run.id, run.attachment]), [['r-lu', 'explicite'], ['r-explicite', 'explicite']]);
    assert.equal(reply.body.runsTotal, 2);
    assert.deepEqual(reply.body.pendingPieces, []);
    assert.equal(reply.body.collect, null);
    assert.equal(reply.body.followup, null);
  });

  it('rattachements d’un seul sujet : mêmes runs, même ordre que la carte de tous les sujets', () => {
    const alone = readingWith().reading.attachedTo('facturation');
    const all = readingWith().reading.attachedRuns().get('facturation');
    assert.deepEqual(alone, all);
  });

  it('propositions sur le registre de la requête : null sans run ni propositions', () => {
    const { reading, reads } = readingWith();
    assert.equal(reading.proposalsOf('inconnu'), null);
    assert.equal(reading.proposalsOf('r-explicite'), null);
    const proposals = [{ n: 1, tool: 'mcp__x__y', reason: 'besoin', blocking: false }];
    const withProposals = readingWith({}, [fakeRun('r-propose', 5, { status: 'A_VALIDER', proposals })]).reading;
    const result = withProposals.proposalsOf('r-propose');
    assert.equal(typeof result?.fingerprint, 'string');
    assert.ok(Array.isArray(result?.grantable));
    assert.equal(reads.registry, 1);
  });
});
