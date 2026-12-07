// Écart E5 de #197, tranché le 7 décembre 2026 : le CLI applique la règle du serveur. Une suite automatique
// `geste: 'repondre'` (ADR-0047) de l'origine refuse l'envoi tant qu'elle n'a pas fini en état technique, avec le refus
// existant des réponses déjà parties (code 2, « Envoi impossible : … ») ; un libellé d'action vide cède la place à l'id.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { parseQuestionsBlock, questionsFingerprint, storedQuestions } from '../src/runs/questions.ts';
import type { Question } from '../src/runs/questions.ts';
import { takeRunsSnapshot } from '../src/runs/reader.ts';
import { prepareSend, sendGuard } from '../src/runs/send-guard.ts';

const cli = path.join(import.meta.dirname, '..', 'src', 'cli.ts');
const fakeClaude = path.join(import.meta.dirname, 'fixtures', 'fake-claude.mjs');
const ORIGIN = '20261201-100000-source-aaaa';
const CHILD = '20261201-101000-source-bbbb';
const ALREADY = 'Envoi impossible : les réponses de ce run sont déjà parties par Continuer : une suite est en cours ou terminée';
const questions = storedQuestions(parseQuestionsBlock('```questions\n[{"id":"q1","question":"Un ?","type":"libre"}]\n```\n').questions) as Question[];
const FP = questionsFingerprint(questions);
const target = {
  id: 'revision', label: 'Révision', runner: 'claude', provider: 'P', cwd: '.', timeoutMs: 1, allowedTools: [], outputs: [], prompt: 'x',
  params: [{ name: 'questions', type: 'questions', required: true }],
} as never;

let scratch: string;
let runs: string;
const prior = process.env.AGENTICOS_RUNS_DIR;

function writeMeta(id: string, meta: Record<string, unknown>): void {
  mkdirSync(path.join(runs, id), { recursive: true });
  writeFileSync(path.join(runs, id, 'meta.json'), JSON.stringify({
    schemaVersion: 1, id, actionId: 'source', provider: 'P', runner: 'claude', status: 'OK', cause: null, params: {},
    createdAt: '2026-12-01T10:00:00.000Z', endedAt: '2026-12-01T10:05:00.000Z',
    action: { id: 'source', label: 'Source', runner: 'claude', provider: 'P', cwd: '.', timeoutMs: 1, allowedTools: [], outputs: [], params: [] },
    ...meta,
  }));
}

const origin = (label = 'Source') => writeMeta(ORIGIN, {
  status: 'A_REPONDRE', questions,
  action: { id: 'source', label, runner: 'claude', provider: 'P', cwd: '.', timeoutMs: 1, allowedTools: [], outputs: [], params: [] },
});
const automaticChild = (status: string) => writeMeta(CHILD, {
  status, parentRunId: ORIGIN, rootRunId: ORIGIN, createdAt: '2026-12-01T10:10:00.000Z',
  auto: { geste: 'repondre', niveau: 'automatique', fingerprint: FP, ids: ['q1'], at: '2026-12-01T10:10:00.000Z' },
});
const prepare = () => prepareSend({ originId: ORIGIN, expect: FP, target }, { runsDir: runs });

before(() => {
  scratch = mkdtempSync(path.join(tmpdir(), 'agenticos-send-e5-'));
  runs = path.join(scratch, 'runs');
  mkdirSync(runs);
  process.env.AGENTICOS_RUNS_DIR = runs;
});
after(() => {
  if (prior === undefined) delete process.env.AGENTICOS_RUNS_DIR;
  else process.env.AGENTICOS_RUNS_DIR = prior;
  rmSync(scratch, { recursive: true, force: true });
});

describe('prepareSend : suite automatique de l’origine (E5 aligné sur le serveur)', () => {
  it('sans suite automatique : préparation réussie', () => {
    origin();
    rmSync(path.join(runs, CHILD), { recursive: true, force: true });
    assert.equal(prepare().ok, true);
  });

  it('suite automatique finie (OK) ou à répondre : refus des réponses déjà parties', () => {
    origin();
    for (const status of ['OK', 'A_REPONDRE']) {
      automaticChild(status);
      assert.deepEqual(prepare(), { ok: false, reason: ALREADY }, status);
    }
  });

  it('suite automatique finie en état technique (ECHEC, TIMEOUT, ARRETE) : l’envoi repart', () => {
    origin();
    for (const status of ['ECHEC', 'TIMEOUT', 'ARRETE']) {
      automaticChild(status);
      assert.equal(prepare().ok, true, status);
    }
  });

  it('suite qui n’est pas un geste « repondre » : ignorée', () => {
    origin();
    writeMeta(CHILD, { status: 'OK', parentRunId: ORIGIN, rootRunId: ORIGIN, createdAt: '2026-12-01T10:10:00.000Z' });
    assert.equal(prepare().ok, true);
  });
});

describe('prepareSend : libellé de l’origine non vide (E5 aligné sur le serveur)', () => {
  it('libellé vide : l’id de l’action le remplace dans le texte composé', () => {
    rmSync(path.join(runs, CHILD), { recursive: true, force: true });
    origin('');
    const empty = prepare();
    assert.ok(empty.ok);
    origin('Source');
    const named = prepare();
    assert.ok(named.ok);
    assert.ok(named.prepared.text.includes('Source'));
    // Même texte qu'avec un libellé égal à l'id : le libellé vide n'apparaît jamais.
    origin('source');
    const asId = prepare();
    assert.ok(asId.ok);
    const fence = (text: string) => text.replace(/[0-9a-f]{16}/g, 'F');
    assert.equal(fence(empty.prepared.text), fence(asId.prepared.text));
  });
});

/** runs/ vidé, sauf l'origine récrite. */
function reset(): void {
  for (const name of readdirSync(runs)) rmSync(path.join(runs, name), { recursive: true, force: true });
  origin();
}

describe('revue de #197 : id du dossier, échec fermé, contrôle sous le verrou', () => {
  it('meta.json d’origine dont l’id diffère du dossier : marks.json, reponses.json et suites lus depuis le dossier', () => {
    reset();
    const forged = (id: string) => writeMeta(ORIGIN, {
      id, status: 'A_REPONDRE', questions,
      action: { id: 'source', label: 'Source', runner: 'claude', provider: 'P', cwd: '.', timeoutMs: 1, allowedTools: [], outputs: [], params: [] },
    });
    // Classement posé sur le dossier de l'origine.
    forged('20261201-090000-autre-zzzz');
    writeFileSync(path.join(runs, ORIGIN, 'marks.json'), JSON.stringify({ decision: { outcome: 'refused', at: '2026-12-01T10:06:00.000Z' } }));
    assert.deepEqual(prepare(), { ok: false, reason: "Envoi impossible : les questions du run d'origine sont classées sans réponse : annuler le classement d'abord" });
    rmSync(path.join(runs, ORIGIN, 'marks.json'));
    // reponses.json illisible dans le dossier de l'origine, id hors de runs/ dans le meta.json.
    forged('..\\x');
    writeFileSync(path.join(runs, ORIGIN, 'reponses.json'), '{ cassé');
    assert.deepEqual(prepare(), { ok: false, reason: 'Envoi impossible : reponses.json illisible' });
    rmSync(path.join(runs, ORIGIN, 'reponses.json'));
    // Suite automatique rattachée au dossier de l'origine.
    forged('20261201-090000-autre-zzzz');
    automaticChild('OK');
    assert.deepEqual(prepare(), { ok: false, reason: ALREADY });
  });

  it('suites illisibles (meta.json corrompu d’un run voisin) : refus, échec fermé', () => {
    reset();
    mkdirSync(path.join(runs, '20261201-101500-source-cccc'));
    writeFileSync(path.join(runs, '20261201-101500-source-cccc', 'meta.json'), '{ cassé');
    const result = prepare();
    assert.equal(result.ok, false);
    if (!result.ok) assert.match(result.reason, /^Envoi impossible : les suites du run d'origine ne peuvent pas être vérifiées \(.+\)$/);
  });

  it('suite automatique créée après prepareSend : refusée sous le verrou (instantané de la section critique)', () => {
    reset();
    // Horloge du jour des fixtures : sous le verrou, seuls les dossiers d'hier et d'aujourd'hui sont relus.
    const FIXTURE_NOW = new Date(2026, 11, 1, 12).getTime();
    const prepared = prepare();
    assert.ok(prepared.ok);
    const { link, knownRoots } = prepared.prepared;
    assert.equal(sendGuard(link, { runsDir: runs, knownRoots, snapshot: takeRunsSnapshot(runs), now: FIXTURE_NOW }), null);
    automaticChild('EN_COURS');
    assert.equal(sendGuard(link, { runsDir: runs, knownRoots, snapshot: takeRunsSnapshot(runs), now: FIXTURE_NOW }), ALREADY);
    // Échec fermé sous le verrou aussi.
    rmSync(path.join(runs, CHILD), { recursive: true, force: true });
    mkdirSync(path.join(runs, '20261201-101500-source-cccc'));
    writeFileSync(path.join(runs, '20261201-101500-source-cccc', 'meta.json'), '{ cassé');
    assert.match(sendGuard(link, { runsDir: runs, knownRoots, snapshot: takeRunsSnapshot(runs), now: FIXTURE_NOW }) ?? '', /^Envoi impossible : les suites du run d'origine ne peuvent pas être vérifiées/);
    reset();
  });
});

describe('sendGuard : fenêtre récente sous le verrou', () => {
  it('origine ancienne, suite automatique récente créée après prepareSend : refusée ; un vieux run corrompu ne bloque que hors verrou', () => {
    for (const name of readdirSync(runs)) rmSync(path.join(runs, name), { recursive: true, force: true });
    const OLD = '20250101-100000-source-oldd';
    writeMeta(OLD, { status: 'A_REPONDRE', questions, createdAt: '2025-01-01T10:00:00.000Z', endedAt: '2025-01-01T10:05:00.000Z' });
    const prepared = prepareSend({ originId: OLD, expect: FP, target }, { runsDir: runs });
    assert.ok(prepared.ok, prepared.ok ? '' : prepared.reason);
    const { link, knownRoots } = prepared.prepared;
    const now = new Date();
    const day = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
    const recent = `${day}-000000-source-auto`;
    writeMeta(recent, {
      status: 'EN_COURS', parentRunId: OLD, rootRunId: OLD, createdAt: now.toISOString(),
      auto: { geste: 'repondre', niveau: 'automatique', fingerprint: FP, ids: ['q1'], at: now.toISOString() },
    });
    assert.equal(sendGuard(link, { runsDir: runs, knownRoots, snapshot: takeRunsSnapshot(runs) }), ALREADY);
    // Un run ancien corrompu, entre l'origine et hier : hors de la fenêtre sous le verrou, lu (et refusé) par prepareSend.
    rmSync(path.join(runs, recent), { recursive: true, force: true });
    mkdirSync(path.join(runs, '20250601-100000-source-cass'));
    writeFileSync(path.join(runs, '20250601-100000-source-cass', 'meta.json'), '{ cassé');
    assert.equal(sendGuard(link, { runsDir: runs, knownRoots, snapshot: takeRunsSnapshot(runs) }), null);
    const again = prepareSend({ originId: OLD, expect: FP, target }, { runsDir: runs });
    assert.equal(again.ok, false);
    for (const name of readdirSync(runs)) rmSync(path.join(runs, name), { recursive: true, force: true });
    origin();
  });
});

describe('agenticos run --questions-from : refus E5 par le CLI', () => {
  it('code 2, « Envoi impossible : … » sur stderr, aucun run créé', () => {
    origin();
    automaticChild('OK');
    const registry = path.join(scratch, 'actions.yaml');
    writeFileSync(registry, [
      'actions:',
      '  - { id: source, label: Source, runner: claude, prompt: Source. }',
      '  - id: revision',
      '    label: Révision',
      '    runner: claude',
      '    prompt: "Révise la spec. {{questions}}"',
      '    params:',
      '      - { name: questions, type: questions, required: true }',
      '',
    ].join('\n'));
    const config = path.join(scratch, 'config.yaml');
    writeFileSync(config, '{}\n');
    const result = spawnSync(process.execPath, [cli, 'run', 'revision', `--questions-from=${ORIGIN}`, `--expect=${FP}`, '--registry', registry], {
      cwd: tmpdir(), encoding: 'utf8', timeout: 60_000,
      env: {
        ...process.env, AGENTICOS_CONFIG: config, AGENTICOS_RUNS_DIR: runs, AGENTICOS_LOCK_DIR: path.join(scratch, 'lock'),
        AGENTICOS_CLAUDE: fakeClaude, AGENTICOS_SUBJECTS_DIR: path.join(scratch, 'sujets'), CLAUDE_CONFIG_DIR: path.join(scratch, 'claude'),
      },
    });
    assert.equal(result.status, 2, result.stderr);
    assert.equal(result.stderr.trim(), ALREADY);
    assert.equal(result.stdout, '');
  });
});
