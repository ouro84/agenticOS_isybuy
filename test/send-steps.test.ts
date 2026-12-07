// Contrôles avant envoi écrits une fois (#197) : chaque étape sur une source de l'origine factice, ordre de chaque adapter,
// paresse des lectures, écart E5 aligné (suite automatique : refus au serveur et au CLI), RETRYABLE unique.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { AnswersFile } from '../src/runs/answers.ts';
import { questionsFingerprint } from '../src/runs/questions.ts';
import type { Question } from '../src/runs/questions.ts';
import {
  CLI_SEND_ORDER_AFTER_TARGET, CLI_SEND_ORDER_BEFORE_TARGET, firstSendRefusal, once, SERVER_SEND_ORDER,
} from '../src/runs/send-steps.ts';
import type { OriginSource, SendStep } from '../src/runs/send-steps.ts';
import type { SendView } from '../src/runs/sends.ts';
import { RETRYABLE } from '../src/runs/status.ts';
import type { RunStatus } from '../src/runs/status.ts';

const question = (n: number, issue: string | null = null): Question => ({
  n, id: `q${n}`, text: `Question ${n}`, type: 'libre', options: [], recommended: [], reason: null, missingSource: null, source: null,
  theme: null, blocking: false, origin: 'agent', issue,
} as unknown as Question);
const QUESTIONS = [question(1), question(2)];
const FP = questionsFingerprint(QUESTIONS);

const draft = (overrides: Partial<AnswersFile> = {}): AnswersFile => ({
  schemaVersion: 1, fingerprint: FP, updatedAt: '2026-12-01T10:00:00.000Z', sentAt: null, childRunId: null, note: '', answers: {}, ...overrides,
} as AnswersFile);

const runningSend: SendView = {
  rootId: '20261201-110000-cible-abcd', sentIds: ['q1'], createdAt: '2026-12-01T11:00:00.000Z', rootDecision: null, acceptedAt: null,
  chain: [{ id: '20261201-110000-cible-abcd', status: 'EN_COURS', createdAt: '2026-12-01T11:00:00.000Z', finishedAt: null, treated: null }],
};

/** Source factice : passe toutes les étapes par défaut ; `reads` note chaque lecture. */
function source(overrides: Partial<OriginSource> = {}, reads: string[] = []): OriginSource {
  const note = <T>(name: string, value: T) => () => {
    reads.push(name);
    return value;
  };
  return {
    status: 'A_REPONDRE', questions: note('questions', QUESTIONS), sends: note('sends', [] as SendView[]), refused: note('refused', false),
    draft: note('draft', { file: null, unreadable: false }), childStatus: () => null, automaticAnswer: note('automatic', null),
    ...overrides,
  };
}

const stepOf = (order: readonly SendStep[], src: OriginSource, expect = FP) => firstSendRefusal(order, src, expect)?.step ?? null;

describe('étapes', () => {
  it('toutes passent : aucun refus, dans les trois ordres', () => {
    assert.equal(stepOf(SERVER_SEND_ORDER, source()), null);
    assert.equal(stepOf(CLI_SEND_ORDER_BEFORE_TARGET, source()), null);
    assert.equal(stepOf(CLI_SEND_ORDER_AFTER_TARGET, source()), null);
  });

  const cases: [string, Partial<OriginSource>, SendStep, string?][] = [
    ['run en cours', { status: 'EN_COURS' }, 'not-final'],
    ['questions illisibles', { questions: () => null }, 'no-questions'],
    ['aucune question exploitable', { questions: () => [question(1, 'texte vide')] }, 'no-exploitable'],
    ['empreinte changée', {}, 'questions-changed', 'b'.repeat(64)],
    ['dernier envoi en cours', { sends: () => [runningSend] }, 'locked'],
    ['classé sans réponse', { refused: () => true }, 'refused'],
    ['reponses.json illisible', { draft: () => ({ file: null, unreadable: true }) }, 'answers-unreadable'],
    ['réponses parties, suite introuvable', { draft: () => ({ file: draft({ sentAt: '2026-12-01T10:05:00.000Z', childRunId: 'x' }), unreadable: false }) }, 'already-answered'],
    ['suite automatique', { automaticAnswer: () => '20261201-120000-agent-auto' }, 'auto-answered'],
  ];
  for (const [label, overrides, step, expect] of cases) {
    it(`${label} → ${step}`, () => {
      const refusal = firstSendRefusal([step], source(overrides), expect ?? FP);
      assert.equal(refusal?.step, step);
    });
  }

  it('locked et auto-answered désignent leur run ; locked donne l’état du dernier envoi', () => {
    assert.deepEqual(firstSendRefusal(['locked'], source({ sends: () => [runningSend] }), FP), { step: 'locked', runId: runningSend.rootId, lockState: 'running' });
    assert.deepEqual(firstSendRefusal(['auto-answered'], source({ automaticAnswer: () => 'suite-auto' }), FP), { step: 'auto-answered', runId: 'suite-auto' });
  });

  it('classement ignoré hors A_REPONDRE', () => {
    assert.equal(stepOf(['refused'], source({ status: 'A_VALIDER', refused: () => true })), null);
  });

  it('réponses parties : la suite finie en état technique (RETRYABLE) les laisse repartir, une autre non', () => {
    const sent = (status: RunStatus | null) => source({
      draft: () => ({ file: draft({ sentAt: '2026-12-01T10:05:00.000Z', childRunId: 'suite' }), unreadable: false }), childStatus: () => status,
    });
    assert.deepEqual([...RETRYABLE], ['ECHEC', 'TIMEOUT', 'ARRETE']);
    for (const status of RETRYABLE) assert.equal(stepOf(['already-answered'], sent(status)), null);
    for (const status of ['OK', 'EN_COURS', 'A_VALIDER', null] as const) assert.equal(stepOf(['already-answered'], sent(status)), 'already-answered');
    assert.equal(stepOf(['already-answered'], source({ draft: () => ({ file: draft(), unreadable: false }) })), null);
  });

  it('aucune question ouverte : refus no-open', () => {
    const closed = source({ questions: () => [question(1, 'hors sujet')] });
    assert.equal(stepOf(['no-open'], closed), 'no-open');
  });
});

describe('ordres des adapters', () => {
  it('serveur : classement, réponses parties, suite automatique, puis reponses.json illisible, puis questions ouvertes', () => {
    assert.deepEqual(SERVER_SEND_ORDER, [
      'not-final', 'no-questions', 'no-exploitable', 'questions-changed', 'locked', 'refused', 'already-answered', 'auto-answered',
      'answers-unreadable', 'no-open',
    ]);
    const both = source({ refused: () => true, draft: () => ({ file: null, unreadable: true }) });
    assert.equal(stepOf(SERVER_SEND_ORDER, both), 'refused');
  });

  it('CLI : questions ouvertes avant le classement, reponses.json illisible avant les réponses parties ; verrou sous le verrou de la file', () => {
    assert.deepEqual(CLI_SEND_ORDER_BEFORE_TARGET, ['not-final', 'no-questions']);
    assert.deepEqual(CLI_SEND_ORDER_AFTER_TARGET, [
      'questions-changed', 'no-exploitable', 'no-open', 'refused', 'answers-unreadable', 'already-answered', 'auto-answered',
    ]);
    const both = source({ refused: () => true, draft: () => ({ file: null, unreadable: true }) });
    assert.equal(stepOf(CLI_SEND_ORDER_AFTER_TARGET, both), 'refused');
    const unreadableAndSent = source({ draft: () => ({ file: null, unreadable: true }) });
    assert.equal(stepOf(CLI_SEND_ORDER_AFTER_TARGET, unreadableAndSent), 'answers-unreadable');
  });

  it('écart E5 aligné (7 décembre 2026) : une suite automatique bloque le serveur et le CLI', () => {
    const automatic = source({ automaticAnswer: () => 'suite-auto' });
    assert.equal(stepOf(SERVER_SEND_ORDER, automatic), 'auto-answered');
    assert.equal(stepOf([...CLI_SEND_ORDER_BEFORE_TARGET, ...CLI_SEND_ORDER_AFTER_TARGET], automatic), 'auto-answered');
  });

  it('paresse : un refus tôt ne lit ni les envois, ni le brouillon, ni les suites', () => {
    const reads: string[] = [];
    assert.equal(stepOf(SERVER_SEND_ORDER, source({ status: 'EN_COURS' }, reads)), 'not-final');
    assert.deepEqual(reads, []);
    const later: string[] = [];
    assert.equal(stepOf(SERVER_SEND_ORDER, source({}, later), 'c'.repeat(64)), 'questions-changed');
    assert.deepEqual([...new Set(later)], ['questions']);
  });

  it('once : une seule lecture', () => {
    let count = 0;
    const read = once(() => ++count);
    assert.equal(read(), 1);
    assert.equal(read(), 1);
  });
});
