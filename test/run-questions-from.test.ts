// Envoi des questions d'un run à une autre action (#30, ADR-0031, lot B) : `agenticos run <cible> --questions-from <id>
// --expect <empreinte>`, lien `questionsFrom`, garde de l'envoi. De bout en bout par le faux claude (AGENTICOS_CLAUDE) :
// jamais de claude réel.

import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { parseQuestionsBlock, questionsFingerprint, readQuestions, storedQuestions } from '../src/runs/questions.ts';
import type { Question } from '../src/runs/questions.ts';
import { prepareSend, readSendViewsFromFiles, sendGuard } from '../src/runs/send-guard.ts';
import { linkDuplicateKey } from '../src/runs/queue.ts';
import { sendStateOf } from '../src/runs/sends.ts';
import { waitUntil } from './helpers/wait.ts';

const root = path.join(import.meta.dirname, '..');
const cli = path.join(root, 'src', 'cli.ts');
const fakeClaude = path.join(import.meta.dirname, 'fixtures', 'fake-claude.mjs');

let scratch: string;
let registryFile: string;
let runsDir: string;
let lockDir: string;
let config: string;
let claudeConfig: string;
let subjectsDir: string;
const launched = new Set<string>();

before(() => {
  scratch = mkdtempSync(path.join(tmpdir(), 'agenticos-qfrom-'));
  runsDir = path.join(scratch, 'runs');
  lockDir = path.join(scratch, 'lock');
  claudeConfig = path.join(scratch, 'claude');
  subjectsDir = path.join(scratch, 'sujets');
  config = path.join(scratch, 'config.yaml');
  for (const dir of [lockDir, runsDir, path.join(subjectsDir, 's1')]) mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(subjectsDir, 's1', 'sujet.yaml'), "titre: 'Sujet de test'\nparcours: produit\nstatut: actif\n");
  writeFileSync(config, '{}\n');
  registryFile = path.join(scratch, 'actions.yaml');
  writeFileSync(registryFile, [
    'actions:',
    '  - { id: source, label: Source, runner: claude, prompt: Source. }',
    '  - id: revision',
    '    label: Révision',
    '    runner: claude',
    '    prompt: "Révise la spec. {{questions}}"',
    '    params:',
    '      - { name: questions, type: questions, required: true }',
    '  - id: revision-bis',
    '    label: Révision bis',
    '    runner: claude',
    '    prompt: "Révise autrement. {{questions}}"',
    '    params:',
    '      - { name: questions, type: questions, required: true }',
    '',
  ].join('\n'));
});

after(() => {
  // Un claude simulé `bloque` tient son run : chaque run lancé reçoit un arrêt avant le nettoyage.
  for (const id of launched) cliRun(['stop', id]);
  rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

function cliRun(args: string[], extraEnv: NodeJS.ProcessEnv = {}) {
  const env: NodeJS.ProcessEnv = {
    ...process.env, AGENTICOS_CONFIG: config, AGENTICOS_RUNS_DIR: runsDir, AGENTICOS_LOCK_DIR: lockDir, AGENTICOS_CLAUDE: fakeClaude,
    AGENTICOS_SUBJECTS_DIR: subjectsDir, CLAUDE_CONFIG_DIR: claudeConfig, ...extraEnv,
  };
  assert.equal(env.AGENTICOS_CLAUDE, fakeClaude, 'jamais de claude réel');
  const result = spawnSync(process.execPath, [cli, ...args], { cwd: tmpdir(), encoding: 'utf8', env, timeout: 90_000 });
  const id = /^Run (\S+)/m.exec(result.stdout)?.[1];
  if (id) launched.add(id);
  return { code: result.status, stdout: result.stdout, stderr: result.stderr, id };
}

const metaOf = (id: string) => JSON.parse(readFileSync(path.join(runsDir, id, 'meta.json'), 'utf8')) as Record<string, any>;
const reportOf = (id: string) => readFileSync(path.join(runsDir, id, 'report.md'), 'utf8');
const runCount = () => readdirSync(runsDir).length;
const fingerprintOf = (id: string) => questionsFingerprint(readQuestions(metaOf(id).questions) ?? []);
const SYNTH = '0'.repeat(64);

/** Run d'origine : deux questions (q1, q2), fini en A_REPONDRE. */
function origin(extraEnv: NodeJS.ProcessEnv = {}): string {
  const result = cliRun(['run', 'source', '--registry', registryFile], { FAKE_CLAUDE_SCENARIO: 'a-repondre-deux', ...extraEnv });
  assert.ok(result.id, result.stdout + result.stderr);
  return result.id;
}

function send(originId: string, options: { target?: string; expect?: string; scenario?: string; extra?: string[]; env?: NodeJS.ProcessEnv } = {}) {
  const args = ['run', options.target ?? 'revision', `--questions-from=${originId}`, `--expect=${options.expect ?? fingerprintOf(originId)}`, '--registry', registryFile, ...(options.extra ?? [])];
  return cliRun(args, { FAKE_CLAUDE_SCENARIO: options.scenario ?? 'traitees-ok', ...options.env });
}

describe('run <cible> --questions-from : envoi nominal', () => {
  it('crée la cible : questionsFrom, texte des questions en paramètre, sujet hérité, rien en ligne de commande', () => {
    const originId = origin();
    const file = path.join(runsDir, originId, 'meta.json');
    writeFileSync(file, JSON.stringify({ ...metaOf(originId), subjectId: 's1' }, null, 2));
    const result = send(originId);
    assert.ok(result.id, result.stdout + result.stderr);
    const meta = metaOf(result.id);
    assert.deepEqual(meta.questionsFrom, { runId: originId, fingerprint: fingerprintOf(originId), ids: ['q1', 'q2'] });
    assert.equal(meta.actionId, 'revision');
    assert.equal(meta.subjectId, 's1', 'sujet du run d’origine hérité');
    for (const id of ['q1', 'q2']) assert.ok(meta.params.questions.includes(id), `${id} dans le texte envoyé`);
    assert.ok(meta.params.questions.includes('Quel périmètre traiter ?'));
    assert.ok(meta.action.prompt.includes('Quelle échéance retenir ?'), 'texte substitué dans la consigne');
    // ADR-0015 : seuls l'action, l'origine et l'empreinte passent en argument.
    assert.equal(meta.invocation.argv.join(' ').includes('périmètre'), false);
    assert.ok(meta.invocation.argv.some((arg: string) => arg === `--questions-from=${originId}`));
    // Le CR remplace le texte par une mention courte.
    assert.match(reportOf(result.id), /questions: 2 question\(s\) de /);
    assert.equal(reportOf(result.id).includes('Quel périmètre traiter ?'), false);
  });

  it('sujet du run d’origine disparu : run non rattaché avec un avertissement, jamais un refus', () => {
    const originId = origin();
    writeFileSync(path.join(runsDir, originId, 'meta.json'), JSON.stringify({ ...metaOf(originId), subjectId: 'disparu' }, null, 2));
    const result = send(originId);
    assert.ok(result.id, result.stdout + result.stderr);
    assert.match(result.stderr, /sujet disparu/);
    assert.equal('subjectId' in metaOf(result.id), false);
  });
});

describe('run --questions-from : refus (code 2, aucun run créé)', () => {
  const refused = (result: { code: number | null; stdout: string; stderr: string; id?: string }, before: number, pattern: RegExp) => {
    assert.equal(result.code, 2, result.stdout + result.stderr);
    assert.match(result.stderr, pattern);
    assert.equal(result.id, undefined);
    assert.equal(runCount(), before, 'aucun run créé');
  };

  it('--expect faux', () => {
    const originId = origin();
    const before = runCount();
    refused(send(originId, { expect: SYNTH }), before, /^Envoi impossible : les questions .* ont changé/m);
  });

  it('--expect absent ou mal formé', () => {
    const originId = origin();
    const before = runCount();
    refused(cliRun(['run', 'revision', `--questions-from=${originId}`, '--registry', registryFile]), before, /Envoi impossible : --expect/);
    refused(cliRun(['run', 'revision', `--questions-from=${originId}`, '--expect=XYZ', '--registry', registryFile]), before, /Envoi impossible : --expect attend/);
  });

  it('id d’origine mal formé ou run introuvable', () => {
    const before = runCount();
    refused(cliRun(['run', 'revision', '--questions-from=..\\x', `--expect=${SYNTH}`, '--registry', registryFile]), before, /Envoi impossible : id de run/);
    refused(cliRun(['run', 'revision', '--questions-from=20200101-000000-source-0000', `--expect=${SYNTH}`, '--registry', registryFile]), before, /Envoi impossible : run d'origine introuvable/);
  });

  it('origine sans question ouverte (aucune question dans son meta.json)', () => {
    const plain = cliRun(['run', 'source', '--registry', registryFile], { FAKE_CLAUDE_SCENARIO: 'ok' });
    assert.ok(plain.id);
    const before = runCount();
    refused(send(plain.id, { expect: SYNTH }), before, /Envoi impossible : le run d'origine n'a pas de questions/);
  });

  it('cible sans paramètre questions', () => {
    const originId = origin();
    const before = runCount();
    refused(send(originId, { target: 'source' }), before, /Envoi impossible : l'action source ne reçoit pas de questions/);
    refused(send(originId, { target: 'absente' }), before, /^Envoi impossible : Action inconnue ou invalide : absente/m);
  });

  it('contrôle 1 avant la recherche de la cible : forme de l’id et de --expect jugées d’abord', () => {
    const before = runCount();
    refused(cliRun(['run', 'absente', '--questions-from=..\\x', `--expect=${SYNTH}`, '--registry', registryFile]), before, /^Envoi impossible : id de run d'origine invalide/m);
    refused(cliRun(['run', 'absente', '--questions-from=20200101-000000-source-0000', '--expect=XYZ', '--registry', registryFile]), before, /^Envoi impossible : --expect attend/m);
  });

  it('origine classée sans réponse (marque refused d’un A_REPONDRE)', () => {
    const originId = origin();
    writeFileSync(path.join(runsDir, originId, 'marks.json'), JSON.stringify({ readAt: null, decision: { outcome: 'refused', at: new Date().toISOString() } }));
    const before = runCount();
    refused(send(originId), before, /Envoi impossible : .*classées sans réponse/);
  });

  it('réponses déjà parties par Continuer (reponses.json envoyé, suite non échouée)', () => {
    const originId = origin();
    const suite = '20261125-100000-source-aaaa';
    writeFileSync(path.join(runsDir, originId, 'reponses.json'), JSON.stringify({
      schemaVersion: 1, fingerprint: fingerprintOf(originId), updatedAt: new Date().toISOString(), sentAt: new Date().toISOString(),
      childRunId: suite, note: '', answers: {},
    }));
    const before = runCount();
    refused(send(originId), before, /Envoi impossible : les réponses de ce run sont déjà parties/);
  });

  it('exclusions : --replay-of, --sujet, paramètre, --expect seul', () => {
    const originId = origin();
    const before = runCount();
    const base = ['run', 'revision', `--questions-from=${originId}`, `--expect=${fingerprintOf(originId)}`, '--registry', registryFile];
    refused(cliRun([...base, '--replay-of', originId]), before, /--questions-from exclut --replay-of/);
    refused(cliRun([...base, '--sujet', 's1']), before, /--questions-from exclut --sujet/);
    refused(cliRun([...base, '--questions', 'texte']), before, /exclut tout paramètre/);
    refused(cliRun(['run', 'source', `--expect=${SYNTH}`, '--registry', registryFile]), before, /--expect ne s’emploie qu’avec/);
  });

  it('action à paramètre questions sans --questions-from : refus, Rejouer d’une cible compris', () => {
    const originId = origin();
    const target = send(originId);
    assert.ok(target.id);
    const before = runCount();
    refused(cliRun(['run', 'revision', '--registry', registryFile]), before, /ne se lance que par --questions-from/);
    refused(cliRun(['run', 'revision', '--questions', 'texte', '--registry', registryFile]), before, /ne se lance que par --questions-from/);
    refused(cliRun(['run', 'revision', '--replay-of', target.id, '--registry', registryFile]), before, /ne se lance que par --questions-from/);
  });
});

describe('garde de l’envoi, sous le verrou de la file', () => {
  it('cible précédente finie sans marque (à valider) : second envoi refusé (2), aucun run créé', () => {
    const originId = origin();
    const first = send(originId);
    assert.ok(first.id);
    const before = runCount();
    const second = send(originId, { target: 'revision-bis' });
    assert.equal(second.code, 2, second.stdout + second.stderr);
    assert.match(second.stderr, /Envoi impossible : .*déjà envoyées \(run .*à valider\)/);
    assert.equal(runCount(), before);
  });

  it('cible précédente classée (marks.json refused de sa racine) : envoi accepté, avec les mêmes questions', () => {
    const originId = origin();
    const first = send(originId);
    assert.ok(first.id);
    writeFileSync(path.join(runsDir, first.id, 'marks.json'), JSON.stringify({ readAt: null, decision: { outcome: 'refused', at: new Date().toISOString() } }));
    const second = send(originId, { target: 'revision-bis' });
    assert.ok(second.id, second.stdout + second.stderr);
    assert.deepEqual(metaOf(second.id).questionsFrom.ids, ['q1', 'q2']);
    assert.equal(metaOf(second.id).actionId, 'revision-bis');
  });

  it('marks.json de la racine illisible : compté sans marque, le verrou tient', () => {
    const originId = origin();
    const first = send(originId);
    assert.ok(first.id);
    writeFileSync(path.join(runsDir, first.id, 'marks.json'), '{ pas du json');
    const second = send(originId, { target: 'revision-bis' });
    assert.equal(second.code, 2, second.stdout + second.stderr);
    assert.match(second.stderr, /Envoi impossible/);
  });

  it('cible en cours : le second envoi sort en 4 sans créer de run (Doublon <id> sur stdout)', async () => {
    const originId = origin();
    const first = send(originId, { scenario: 'bloque', extra: ['--detach'] });
    assert.equal(first.code, 0, first.stdout + first.stderr);
    assert.ok(first.id);
    const before = runCount();
    const second = send(originId, { target: 'revision-bis' });
    assert.equal(second.code, 4, second.stdout + second.stderr);
    assert.equal(second.stdout.trim(), `Doublon ${first.id}`);
    assert.equal(runCount(), before);
    // La cible en cours est arrêtée ici : l'état suivant du dossier ne dépend plus d'elle.
    cliRun(['stop', first.id!]);
    await waitUntil(() => metaOf(first.id!).status !== 'EN_COURS', { what: 'cible arrêtée', stepMs: 200 });
  });

  it('deux envois simultanés (deux process) : un seul run, l’autre sort en 4', async () => {
    const originId = origin();
    const expect = fingerprintOf(originId);
    const before = runCount();
    const spawnSend = (target: string) => new Promise<{ code: number | null; stdout: string }>((resolve) => {
      {
        const proc = spawn(process.execPath, [cli, 'run', target, `--questions-from=${originId}`, `--expect=${expect}`, '--detach', '--registry', registryFile], {
          cwd: tmpdir(), stdio: ['ignore', 'pipe', 'pipe'],
          env: {
            ...process.env, AGENTICOS_CONFIG: config, AGENTICOS_RUNS_DIR: runsDir, AGENTICOS_LOCK_DIR: lockDir, AGENTICOS_CLAUDE: fakeClaude,
            AGENTICOS_SUBJECTS_DIR: subjectsDir, CLAUDE_CONFIG_DIR: claudeConfig, FAKE_CLAUDE_SCENARIO: 'bloque',
          },
        });
        let stdout = '';
        proc.stdout.on('data', (chunk) => (stdout += chunk));
        proc.on('close', (code) => resolve({ code, stdout }));
      }
    });
    const [a, b] = await Promise.all([spawnSend('revision'), spawnSend('revision-bis')]);
    const codes = [a.code, b.code].sort();
    assert.deepEqual(codes, [0, 4], `${JSON.stringify(a)} ${JSON.stringify(b)}`);
    assert.equal(runCount(), before + 1, 'un seul run créé');
    const ids = [a, b].map((entry) => /^Run (\S+)/m.exec(entry.stdout)?.[1]).filter((id): id is string => id !== undefined);
    assert.equal(ids.length, 1);
    launched.add(ids[0]);
    cliRun(['stop', ids[0]]);
    await waitUntil(() => metaOf(ids[0]).status !== 'EN_COURS', { what: 'cible arrêtée', stepMs: 200 });
  });
});

describe('readSendViewsFromFiles', () => {
  let dir: string;
  const ORIGIN = '20261120-100000-source-aaaa';
  const TARGET = '20261120-110000-revision-bbbb';
  const QUESTIONS = storedQuestions(parseQuestionsBlock('```questions\n[{"id":"q1","question":"Un ?","type":"libre"},{"id":"q2","question":"Deux ?","type":"libre"}]\n```\n').questions) as Question[];
  const FP = questionsFingerprint(QUESTIONS);
  const targetAction = { id: 'revision', label: 'Révision', runner: 'claude', provider: 'P', cwd: '.', timeoutMs: 1, allowedTools: [], outputs: [], params: [{ name: 'questions', type: 'questions', required: true }] };
  const plainAction = { ...targetAction, id: 'ordinaire', params: [] };

  const write = (id: string, fields: Record<string, unknown>) => {
    mkdirSync(path.join(dir, id), { recursive: true });
    writeFileSync(path.join(dir, id, 'meta.json'), JSON.stringify({
      schemaVersion: 1, id, actionId: 'revision', status: 'OK', createdAt: '2026-11-20T11:00:00.000Z', endedAt: '2026-11-20T11:05:00.000Z',
      action: targetAction, params: {}, ...fields,
    }));
  };

  before(() => {
    dir = path.join(scratch, 'unit-runs');
    mkdirSync(dir, { recursive: true });
    write(ORIGIN, { actionId: 'source', action: plainAction, createdAt: '2026-11-20T10:00:00.000Z', questions: QUESTIONS });
  });

  it('cible + suite de sa chaîne, marque de la racine lue', () => {
    const suite = '20261120-120000-revision-cccc';
    write(TARGET, { questionsFrom: { runId: ORIGIN, fingerprint: FP, ids: ['q1', 'q2'] }, treatedQuestions: [{ id: 'q1', summary: 'Fait.' }] });
    write(suite, { parentRunId: TARGET, rootRunId: TARGET, createdAt: '2026-11-20T12:00:00.000Z', endedAt: '2026-11-20T12:05:00.000Z' });
    writeFileSync(path.join(dir, TARGET, 'marks.json'), JSON.stringify({ readAt: null, decision: { outcome: 'accepted', at: '2026-11-20T13:00:00.000Z' } }));
    const views = readSendViewsFromFiles(dir, ORIGIN);
    assert.equal(views.length, 1);
    assert.equal(views[0].rootId, TARGET);
    assert.deepEqual(views[0].sentIds, ['q1', 'q2']);
    assert.equal(views[0].rootDecision, 'accepted');
    assert.equal(views[0].acceptedAt, '2026-11-20T13:00:00.000Z');
    assert.deepEqual(views[0].chain.map((run) => run.id).sort(), [TARGET, suite].sort());
    assert.deepEqual(views[0].chain.find((run) => run.id === TARGET)?.treated, [{ id: 'q1', summary: 'Fait.' }]);
    assert.equal(sendStateOf(views[0]), 'validated');
  });

  it('marks.json illisible : sans marque (état à valider)', () => {
    writeFileSync(path.join(dir, TARGET, 'marks.json'), '{ cassé');
    const views = readSendViewsFromFiles(dir, ORIGIN);
    assert.equal(views[0].rootDecision, null);
    assert.equal(sendStateOf(views[0]), 'to-validate');
  });

  it('M1 : marque à date non ISO (accepted ou refused) : sans marque, comme côté serveur', () => {
    for (const outcome of ['accepted', 'refused']) {
      writeFileSync(path.join(dir, TARGET, 'marks.json'), JSON.stringify({ readAt: null, decision: { outcome, at: 'hier' } }));
      const view = readSendViewsFromFiles(dir, ORIGIN)[0];
      assert.equal(view.rootDecision, null, outcome);
      assert.equal(view.acceptedAt, null);
    }
    writeFileSync(path.join(dir, TARGET, 'marks.json'), JSON.stringify({ readAt: null, decision: { outcome: 'accepted', at: '2026-11-20T13:00:00.000Z' } }));
    assert.equal(readSendViewsFromFiles(dir, ORIGIN)[0].rootDecision, 'accepted');
  });

  it('un run ordinaire dont le meta.json porte un questionsFrom ajouté à la main n’est pas une cible', () => {
    write('20261120-130000-ordinaire-dddd', {
      actionId: 'ordinaire', action: plainAction, createdAt: '2026-11-20T13:00:00.000Z', questionsFrom: { runId: ORIGIN, fingerprint: FP, ids: ['q1'] },
    });
    assert.deepEqual(readSendViewsFromFiles(dir, ORIGIN).map((view) => view.rootId), [TARGET]);
  });

  it('questionsFrom mal formé, run créé avant l’origine : ignorés, sans exception', () => {
    write('20261120-140000-revision-eeee', { createdAt: '2026-11-20T14:00:00.000Z', questionsFrom: { runId: ORIGIN, fingerprint: 'pas-une-empreinte', ids: ['q1'] } });
    write('20261120-090000-revision-ffff', { createdAt: '2026-11-20T09:00:00.000Z', questionsFrom: { runId: ORIGIN, fingerprint: FP, ids: ['q1'] } });
    assert.deepEqual(readSendViewsFromFiles(dir, ORIGIN).map((view) => view.rootId), [TARGET]);
  });

  it('cible dont l’id porte la veille de l’origine (autre fuseau) mais un createdAt postérieur : vue par la garde', () => {
    const early = '20261119-233000-revision-9999';
    write(early, { createdAt: '2026-11-20T10:30:00.000Z', questionsFrom: { runId: ORIGIN, fingerprint: FP, ids: ['q1'] } });
    assert.ok(readSendViewsFromFiles(dir, ORIGIN).some((view) => view.rootId === early));
    // Deux jours avant l'origine : dossier jamais lu, même avec un createdAt postérieur.
    const far = '20261118-233000-revision-8888';
    write(far, { createdAt: '2026-11-20T10:30:00.000Z', questionsFrom: { runId: ORIGIN, fingerprint: FP, ids: ['q1'] } });
    assert.equal(readSendViewsFromFiles(dir, ORIGIN).some((view) => view.rootId === far), false);
  });

  it('I1 : origine dont le meta est réécrit (empreinte changée) : l’ancienne cible n’est plus vue, l’envoi passe', () => {
    const changed = QUESTIONS.map((question, index) => (index === 0 ? { ...question, text: 'Un autre texte ?' } : question));
    write(ORIGIN, { actionId: 'source', action: plainAction, createdAt: '2026-11-20T10:00:00.000Z', questions: changed });
    try {
      assert.deepEqual(readSendViewsFromFiles(dir, ORIGIN), [], 'plus aucune cible vue (verrou et questions fermées levés)');
      const link = { runId: ORIGIN, fingerprint: questionsFingerprint(changed), ids: ['q1', 'q2'] };
      assert.equal(sendGuard(link, { runsDir: dir }), null, 'la garde ne voit plus l’ancien envoi');
    } finally {
      write(ORIGIN, { actionId: 'source', action: plainAction, createdAt: '2026-11-20T10:00:00.000Z', questions: QUESTIONS });
    }
  });

  it('M5 : sous le verrou, seuls les dossiers connus et récents sont relus (une racine inconnue ancienne est ignorée)', () => {
    const now = Date.parse('2026-11-26T12:00:00');
    // Racine ancienne mais connue : relue. Racine ancienne inconnue : ignorée. Racine récente inconnue (course) : relue.
    const recent = '20261126-100000-revision-7777';
    write(recent, { createdAt: '2026-11-26T10:00:00.000Z', questionsFrom: { runId: ORIGIN, fingerprint: FP, ids: ['q1'] } });
    try {
      const views = readSendViewsFromFiles(dir, ORIGIN, { knownRoots: [TARGET], now }).map((view) => view.rootId);
      assert.ok(views.includes(TARGET), 'racine connue relue');
      assert.ok(views.includes(recent), 'dossier récent relu');
      const without = readSendViewsFromFiles(dir, ORIGIN, { knownRoots: [], now }).map((view) => view.rootId);
      assert.deepEqual(without, [recent], 'racines anciennes inconnues non relues');
      assert.ok(readSendViewsFromFiles(dir, ORIGIN, { now }).some((view) => view.rootId === TARGET), 'sans option : tout depuis l’origine');
    } finally {
      rmSync(path.join(dir, recent), { recursive: true, force: true });
    }
  });

  it('clé d’anti-doublon : questions:<origine> pour une cible, inchangée pour un run ordinaire au champ posé à la main', () => {
    const meta = (action: unknown, extra: Record<string, unknown> = {}) => ({
      actionId: 'revision', params: { questions: 'texte' }, parentRunId: null, action: action as { params: never[] },
      questionsFrom: { runId: ORIGIN, fingerprint: FP, ids: ['q1'] }, ...extra,
    });
    assert.equal(linkDuplicateKey(meta(targetAction)), `questions:${ORIGIN}`);
    assert.notEqual(linkDuplicateKey(meta(plainAction)), `questions:${ORIGIN}`);
    assert.equal(linkDuplicateKey(meta(targetAction, { parentRunId: TARGET })), `continue:${TARGET}`);
  });

  it('dossier absent : aucun envoi', () => {
    assert.deepEqual(readSendViewsFromFiles(path.join(scratch, 'inexistant'), ORIGIN), []);
  });
});

describe('non-régression M5 : action sans paramètre questions', () => {
  it('meta.json sans questionsFrom ni treatedQuestions, report.md avec ses params', () => {
    const result = cliRun(['run', 'source', '--registry', registryFile], { FAKE_CLAUDE_SCENARIO: 'ok' });
    assert.ok(result.id);
    const meta = metaOf(result.id);
    for (const key of ['questionsFrom', 'treatedQuestions', 'treatedQuestionsError']) assert.equal(key in meta, false, key);
    assert.match(reportOf(result.id), /^params: \{\}$/m);
  });
});

describe('prepareSend : reponses.json illisible (M8) et délimiteur (M10)', () => {
  const ORIGIN = '20261120-100000-source-aaaa';
  let dir: string;
  const target = { id: 'revision', label: 'Révision', runner: 'claude', provider: 'P', cwd: '.', timeoutMs: 1, allowedTools: [], outputs: [], prompt: 'x', params: [{ name: 'questions', type: 'questions', required: true }] } as never;
  const questions = storedQuestions(parseQuestionsBlock('```questions\n[{"id":"q1","question":"Un ?","type":"libre"}]\n```\n').questions) as Question[];
  const prior = process.env.AGENTICOS_RUNS_DIR;

  before(() => {
    dir = path.join(scratch, 'prepare-runs');
    mkdirSync(path.join(dir, ORIGIN), { recursive: true });
    writeFileSync(path.join(dir, ORIGIN, 'meta.json'), JSON.stringify({
      schemaVersion: 1, id: ORIGIN, actionId: 'source', status: 'A_REPONDRE', createdAt: '2026-11-20T10:00:00.000Z', endedAt: '2026-11-20T10:05:00.000Z',
      action: { id: 'source', label: 'Source', runner: 'claude', provider: 'P', cwd: '.', timeoutMs: 1, allowedTools: [], outputs: [], params: [] }, params: {}, questions,
    }));
    process.env.AGENTICOS_RUNS_DIR = dir;
  });
  after(() => {
    if (prior === undefined) delete process.env.AGENTICOS_RUNS_DIR;
    else process.env.AGENTICOS_RUNS_DIR = prior;
  });

  const prepare = (fence?: () => string) => prepareSend(
    { originId: ORIGIN, expect: questionsFingerprint(questions), target }, { runsDir: dir, ...(fence && { fence }) },
  );

  it('sans reponses.json : préparation réussie, racines connues listées', () => {
    const result = prepare();
    assert.equal(result.ok, true, JSON.stringify(result));
    if (result.ok) assert.deepEqual(result.prepared.knownRoots, []);
  });

  it('M8 : reponses.json présent mais illisible : « Envoi impossible : reponses.json illisible »', () => {
    writeFileSync(path.join(dir, ORIGIN, 'reponses.json'), '{ cassé');
    const result = prepare();
    assert.deepEqual(result, { ok: false, reason: 'Envoi impossible : reponses.json illisible' });
    writeFileSync(path.join(dir, ORIGIN, 'reponses.json'), JSON.stringify({ forme: 'inconnue' }));
    assert.equal(prepare().ok, false, 'forme invalide : refusé aussi');
    rmSync(path.join(dir, ORIGIN, 'reponses.json'));
  });

  it('M10 : aucun délimiteur libre : refus « Envoi impossible : … », jamais une exception', () => {
    const result = prepare(() => 'x');
    assert.equal(result.ok, false);
    if (!result.ok) assert.match(result.reason, /^Envoi impossible : .*délimiteur/);
  });
});
