// Lecture du message final (#192) : la politique « quel bloc pour quel verdict » testée en process, par table
// (provides × verdict × parent), puis les lectures de chaque bloc avec des lectures factices. Aucun process lancé.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PROVIDES_KINDS } from '../src/registry/schema.ts';
import type { ClaudeAction, TriggerRule } from '../src/registry/schema.ts';
import {
  blocksFor, planDepartures, readFinalMessage, relevesOutcome, resumeReading, retrievalVerdict,
} from '../src/runs/final-message.ts';
import type { FinalLookups, FinalStep } from '../src/runs/final-message.ts';
import { pieceId } from '../src/runs/pieces.ts';
import type { RunStatus } from '../src/runs/status.ts';
import type { SubjectRead } from '../src/subjects/store.ts';

const F = '```';
const STATUSES: RunStatus[] = ['OK', 'PARTIEL', 'PANNE', 'A_VALIDER', 'A_REPONDRE', 'INCONNU', 'ECHEC', 'TIMEOUT', 'ARRETE'];
const RULES: TriggerRule[] = [{ evenement: 'recette', action: 'cible' }];

function action(over: Partial<ClaudeAction> = {}): ClaudeAction {
  return { id: 'sonde', label: 'Sonde', runner: 'claude', params: [], ...over } as ClaudeAction;
}
const withQuestions = (over: Partial<ClaudeAction> = {}) =>
  action({ params: [{ name: 'questions', type: 'questions' }] as unknown as ClaudeAction['params'], ...over });

/** Lectures factices : chaque appel est compté ; une lecture non prévue lève. */
function lookups(over: Partial<FinalLookups> = {}) {
  const calls = { stopRequested: 0, readSubject: 0, declinedPieceIds: 0, sentQuestionIds: 0 };
  const fail = (name: string) => () => { throw new Error(`lecture non prévue : ${name}`); };
  const base: FinalLookups = {
    stopRequested: over.stopRequested ?? fail('stopRequested'),
    readSubject: over.readSubject ?? fail('readSubject'),
    declinedPieceIds: over.declinedPieceIds ?? fail('declinedPieceIds'),
    sentQuestionIds: over.sentQuestionIds ?? fail('sentQuestionIds'),
  };
  const counted: FinalLookups = {
    stopRequested: () => { calls.stopRequested++; return base.stopRequested(); },
    readSubject: (id) => { calls.readSubject++; return base.readSubject(id); },
    declinedPieceIds: () => { calls.declinedPieceIds++; return base.declinedPieceIds(); },
    sentQuestionIds: () => { calls.sentQuestionIds++; return base.sentQuestionIds(); },
  };
  return { lookups: counted, calls };
}

const meta = (over: { parentRunId?: string | null; subjectId?: string } = {}) => ({ actionId: 'sonde', parentRunId: null, ...over });
const lines = (steps: readonly FinalStep[]) => steps.map((step) => ('line' in step ? `${step.kind}:${step.line}` : 'skipped' in step ? `skip:${step.skipped}` : `cache:${step.file}`));

describe('blocksFor : la politique par table (provides × verdict × parent)', () => {
  // Attendus relevés dans le worker d'avant #192 (finishClaude et voisins), écrits ici à plat.
  const DECLARED = ['OK', 'PARTIEL', 'PANNE', 'A_VALIDER', 'A_REPONDRE'];
  const DONE = ['OK', 'PARTIEL'];
  for (const provides of [undefined, ...PROVIDES_KINDS]) {
    for (const status of STATUSES) {
      for (const hasParent of [false, true]) {
        it(`${provides ?? '(aucun)'} × ${status}${hasParent ? ' × suite' : ''}`, () => {
          const policy = blocksFor(withQuestions({ provides, declenche: RULES }), status, hasParent);
          assert.deepEqual(policy, {
            proposals: status === 'A_VALIDER',
            questions: true,
            todo: provides === 'todo',
            agenda: provides === 'agenda',
            attentes: provides === 'attentes',
            resume: DECLARED.includes(status),
            retrieval: provides === 'depots' && DONE.includes(status) && !hasParent,
            releves: provides === 'releves' && [...DONE, 'A_REPONDRE'].includes(status),
            treated: true,
            pieces: provides === 'pieces' && !['ECHEC', 'TIMEOUT', 'ARRETE'].includes(status),
            events: DONE.includes(status) && !hasParent,
          });
        });
      }
    }
  }

  it('sans `declenche` ni paramètre `questions` : ni événements ni traitées', () => {
    const policy = blocksFor(action(), 'OK', false);
    assert.equal(policy.events, false);
    assert.equal(policy.treated, false);
  });

  it('instantané relu sans `params` (meta ancien) : pas de traitées, aucune exception', () => {
    assert.equal(blocksFor(action({ params: undefined as unknown as ClaudeAction['params'] }), 'OK', false).treated, false);
  });
});

describe('readFinalMessage : caches de rôle', () => {
  const todo = `${F}todo\n${JSON.stringify({ tronque: false, items: [{ titre: 'A', url: 'https://www.notion.so/A-0123456789abcdef0123456789abcdef' }] })}\n${F}`;

  it('to-do écrite quel que soit le verdict, même ECHEC', () => {
    for (const status of STATUSES) {
      const reading = readFinalMessage({ action: action({ provides: 'todo' }), meta: meta(), message: `STATUT: OK\n\n${todo}\n`, status }, lookups().lookups);
      const cache = reading.steps.find((step) => step.kind === 'cache');
      assert.ok(cache && 'content' in cache, status);
      assert.equal(cache.file, 'todo.json');
      assert.equal(cache.label, 'to-do');
    }
  });

  it('bloc absent : pas de fichier, la ligne du transcript dit pourquoi', () => {
    const reading = readFinalMessage({ action: action({ provides: 'todo' }), meta: meta(), message: 'STATUT: OK', status: 'OK' }, lookups().lookups);
    assert.deepEqual(lines(reading.steps), ['skip:to-do : aucun bloc todo dans le compte rendu, todo.json non écrit']);
    const agenda = readFinalMessage({ action: action({ provides: 'agenda' }), meta: meta(), message: 'STATUT: OK', status: 'PANNE' }, lookups().lookups);
    assert.deepEqual(lines(agenda.steps), ['skip:agenda : aucun bloc agenda dans le compte rendu, agenda.json non écrit']);
    const attentes = readFinalMessage({ action: action({ provides: 'attentes' }), meta: meta(), message: undefined, status: 'ECHEC' }, lookups().lookups);
    assert.deepEqual(lines(attentes.steps), ['skip:attentes : aucun bloc attentes dans le compte rendu, attentes.json non écrit']);
  });

  it('une autre action n\'écrit aucun cache et ne lit rien', () => {
    const { lookups: l, calls } = lookups();
    const reading = readFinalMessage({ action: action(), meta: meta(), message: `STATUT: OK\n\n${todo}\n`, status: 'OK' }, l);
    assert.deepEqual(reading.steps, []);
    assert.deepEqual(reading.treated, {});
    assert.deepEqual(reading.pieces, {});
    assert.equal(reading.releves, null);
    assert.equal(reading.events, null);
    assert.equal(reading.retrieval, false);
    assert.deepEqual(calls, { stopRequested: 0, readSubject: 0, declinedPieceIds: 0, sentQuestionIds: 0 });
  });
});

describe('readFinalMessage : propositions, questions, résumé', () => {
  it('propositions lues seulement pour A_VALIDER', () => {
    const message = 'STATUT: A_VALIDER — à valider\n\nTexte.';
    const ok = readFinalMessage({ action: action(), meta: meta(), message, status: 'OK' }, lookups().lookups);
    assert.deepEqual(ok.proposals, { proposals: null, proposalsError: null });
    const pending = readFinalMessage({ action: action(), meta: meta(), message, status: 'A_VALIDER' }, lookups().lookups);
    assert.notDeepEqual(pending.proposals, { proposals: null, proposalsError: null });
  });

  it('sans question : questions null, aucune erreur', () => {
    const reading = readFinalMessage({ action: action(), meta: meta(), message: 'STATUT: OK — fait', status: 'OK' }, lookups().lookups);
    assert.deepEqual(reading.questions, { questions: null, questionsError: null });
  });

  it('résumé lu sous la ligne STATUT pour un verdict déclaré, jamais pour un état technique', () => {
    const message = 'STATUT: OK — fait\nRESUME: Deux tickets relus.\n\nCorps.';
    assert.deepEqual(readFinalMessage({ action: action(), meta: meta(), message, status: 'OK' }, lookups().lookups).resume, { resume: 'Deux tickets relus.' });
    assert.deepEqual(readFinalMessage({ action: action(), meta: meta(), message, status: 'ECHEC' }, lookups().lookups).resume, {});
    assert.deepEqual(readFinalMessage({ action: action(), meta: meta(), message: undefined, status: 'OK' }, lookups().lookups).resume, {});
  });

  it('résumé écarté ou coupé : une ligne au transcript', () => {
    assert.deepEqual(resumeReading({ refused: 'motif' }), { fields: {}, steps: [{ kind: 'line', line: 'résumé écarté : motif' }] });
    assert.deepEqual(resumeReading({ resume: 'x', cut: true }), { fields: { resume: 'x' }, steps: [{ kind: 'line', line: 'résumé coupé à 160 caractères' }] });
    assert.deepEqual(resumeReading(null), { fields: {}, steps: [] });
  });
});

describe('readFinalMessage : rapatriement', () => {
  it('demande d\'arrêt lue seulement quand le rapatriement s\'applique', () => {
    const stopped = lookups({ stopRequested: () => true });
    assert.equal(readFinalMessage({ action: action({ provides: 'depots' }), meta: meta(), message: 'x', status: 'OK' }, stopped.lookups).retrieval, false);
    assert.equal(stopped.calls.stopRequested, 1);
    const free = lookups({ stopRequested: () => false });
    assert.equal(readFinalMessage({ action: action({ provides: 'depots' }), meta: meta(), message: 'x', status: 'PARTIEL' }, free.lookups).retrieval, true);
    const child = lookups();
    assert.equal(readFinalMessage({ action: action({ provides: 'depots' }), meta: meta({ parentRunId: '20261201-000000-abcd' }), message: 'x', status: 'OK' }, child.lookups).retrieval, false);
    assert.equal(child.calls.stopRequested, 0);
  });

  it('un échec de rapatriement fait passer OK en PARTIEL, avec la liste', () => {
    assert.deepEqual(retrievalVerdict({ status: 'OK', cause: null }, []), { outcome: { status: 'OK', cause: null }, section: '' });
    const one = retrievalVerdict({ status: 'OK', cause: null }, ['a']);
    assert.deepEqual(one.outcome, { status: 'PARTIEL', cause: 'un rapatriement en échec' });
    assert.equal(one.section, '\n\n## Rapatriements en échec\n\n- a\n');
    assert.deepEqual(retrievalVerdict({ status: 'OK', cause: null }, ['a', 'b']).outcome, { status: 'PARTIEL', cause: '2 rapatriements en échec' });
    assert.deepEqual(retrievalVerdict({ status: 'PARTIEL', cause: 'c' }, ['a']).outcome, { status: 'PARTIEL', cause: 'c' });
  });
});

describe('readFinalMessage : pièces', () => {
  const pc = (over: Record<string, unknown> = {}) => ({ sujet: 'sujet-a', titre: 'Spec', url: 'https://example.com/doc', source: 'Confluence', ...over });
  const block = (items: unknown[]) => `STATUT: OK\n\n${F}pieces\n${JSON.stringify(items)}\n${F}\n`;
  const subject = (id: string, status: string, urls: string[] = []): SubjectRead =>
    ({ ok: true, subject: { id, status, documents: urls.map((url) => ({ title: null, url })) } }) as unknown as SubjectRead;
  const subjects: Record<string, SubjectRead | null> = {
    'sujet-a': subject('sujet-a', 'actif'),
    'sujet-b': subject('sujet-b', 'clos'),
    'sujet-c': subject('sujet-c', 'actif', ['https://example.com/deja']),
    'sujet-d': { ok: false, id: 'sujet-d', error: 'illisible' },
  };

  it('écarte hors portée, déjà jointe, déjà écartée ; garde le reste ; lit les refus une fois', () => {
    const declined = pieceId('sujet-a', 'https://example.com/refusee');
    const { lookups: l, calls } = lookups({ readSubject: (id) => subjects[id] ?? null, declinedPieceIds: () => new Set([declined]) });
    const message = block([
      pc(), pc({ sujet: 'sujet-x' }), pc({ sujet: 'sujet-b' }), pc({ sujet: 'sujet-c', url: 'https://example.com/deja' }),
      pc({ sujet: 'sujet-d' }), pc({ url: 'https://example.com/refusee' }), pc({ url: 'https://example.com/autre' }),
    ]);
    const reading = readFinalMessage({ action: action({ provides: 'pieces' }), meta: meta(), message, status: 'PANNE' }, l);
    assert.ok('pieces' in reading.pieces);
    assert.deepEqual(reading.pieces.pieces?.map((piece) => piece.url), ['https://example.com/doc', 'https://example.com/autre']);
    assert.equal(reading.pieces.piecesError, null);
    assert.equal(calls.declinedPieceIds, 1);
    assert.deepEqual(lines(reading.lateSteps), [
      'note:pieces : pièce « Spec » écartée : sujet sujet-x introuvable.',
      'note:pieces : pièce « Spec » écartée : sujet sujet-b non actif.',
      'note:pieces : pièce « Spec » écartée : URL déjà jointe au sujet sujet-c.',
      'note:pieces : pièce « Spec » écartée : sujet sujet-d illisible.',
      'note:pieces : pièce « Spec » écartée : lien déjà écarté lors d\'un passage précédent.',
    ]);
    assert.deepEqual(reading.steps, []);
  });

  it('sujet du run : seul ce sujet, même clos', () => {
    const { lookups: l } = lookups({ readSubject: (id) => subjects[id] ?? null, declinedPieceIds: () => new Set() });
    const reading = readFinalMessage({ action: action({ provides: 'pieces' }), meta: meta({ subjectId: 'sujet-b' }), message: block([pc(), pc({ sujet: 'sujet-b' })]), status: 'OK' }, l);
    assert.ok('pieces' in reading.pieces);
    assert.deepEqual(reading.pieces.pieces?.map((piece) => piece.subject), ['sujet-b']);
    assert.deepEqual(lines(reading.lateSteps), ['note:pieces : pièce « Spec » écartée : sujet sujet-a différent du sujet du run.']);
  });

  it('sans bloc : liste vide ; ECHEC, TIMEOUT, ARRETE : rien, aucune lecture', () => {
    const empty = readFinalMessage({ action: action({ provides: 'pieces' }), meta: meta(), message: 'STATUT: OK', status: 'OK' }, lookups().lookups);
    assert.deepEqual(empty.pieces, { pieces: [], piecesError: null });
    for (const status of ['ECHEC', 'TIMEOUT', 'ARRETE'] as const) {
      const { lookups: l, calls } = lookups();
      assert.deepEqual(readFinalMessage({ action: action({ provides: 'pieces' }), meta: meta(), message: block([pc()]), status }, l).pieces, {});
      assert.equal(calls.readSubject, 0);
    }
  });

  it('une lecture qui lève : bloc non lu, une note, jamais d\'exception', () => {
    const { lookups: l } = lookups({ readSubject: () => { throw new Error('disque'); } });
    const reading = readFinalMessage({ action: action({ provides: 'pieces' }), meta: meta(), message: block([pc()]), status: 'OK' }, l);
    assert.deepEqual(reading.pieces, { pieces: [], piecesError: 'bloc pieces non lu' });
    assert.deepEqual(lines(reading.lateSteps), ['note:pieces : bloc non lu (disque)']);
  });
});

describe('readFinalMessage : traitées', () => {
  const block = `STATUT: OK\n\n${F}traitees\n${JSON.stringify([{ id: 'q1', resume: 'a' }, { id: 'q9', resume: 'b' }])}\n${F}\n`;

  it('filtrées aux ids envoyés, tout verdict ; un id ignoré laisse une note', () => {
    const { lookups: l, calls } = lookups({ sentQuestionIds: () => ['q1'] });
    const reading = readFinalMessage({ action: withQuestions(), meta: meta(), message: block, status: 'ECHEC' }, l);
    assert.ok('treatedQuestions' in reading.treated);
    assert.deepEqual(reading.treated.treatedQuestions?.map((item) => item.id), ['q1']);
    assert.equal(calls.sentQuestionIds, 1);
    assert.deepEqual(lines(reading.lateSteps), ['note:traitées : id q9 absent des questions envoyées, ignoré']);
  });

  it('sans bloc : null, sans lire les ids envoyés', () => {
    const { lookups: l, calls } = lookups();
    const reading = readFinalMessage({ action: withQuestions(), meta: meta(), message: 'STATUT: OK', status: 'OK' }, l);
    assert.deepEqual(reading.treated, { treatedQuestions: null, treatedQuestionsError: null });
    assert.equal(calls.sentQuestionIds, 0);
  });
});

describe('readFinalMessage : relevés', () => {
  const block = `STATUT: OK\n\n${F}releves\n${JSON.stringify([{ sujet: 'sujet-a' }])}\n${F}\n`;

  it('OK, PARTIEL et A_REPONDRE ; portée : le sujet du run valide, sinon null', () => {
    for (const status of ['OK', 'PARTIEL', 'A_REPONDRE'] as const) {
      const reading = readFinalMessage({ action: action({ provides: 'releves' }), meta: meta({ subjectId: 'sujet-a' }), message: block, status }, lookups().lookups);
      assert.equal(reading.releves?.entries.length, 1);
      assert.equal(reading.releves?.scope, 'sujet-a');
    }
    assert.equal(readFinalMessage({ action: action({ provides: 'releves' }), meta: meta({ subjectId: '../x' }), message: block, status: 'OK' }, lookups().lookups).releves?.scope, null);
    assert.equal(readFinalMessage({ action: action({ provides: 'releves' }), meta: meta(), message: block, status: 'PANNE' }, lookups().lookups).releves, null);
  });

  it('relevesOutcome : sans entrée, rangées, rangement en échec', () => {
    assert.deepEqual(relevesOutcome({ entries: [], warnings: ['w'], scope: null }, null), {
      fields: { releves: { enregistres: 0, ecartes: 0, avertissements: ['w'], bilans: 0, suivis: [] } },
      steps: [{ kind: 'note', line: 'releves : w' }],
    });
    const recorded = { recorded: 2, discarded: 1, bilans: 1, warnings: ['r'], suivis: [] };
    assert.deepEqual(relevesOutcome({ entries: [{}], warnings: ['w'], scope: null }, recorded).fields.releves?.avertissements, ['w', 'r']);
    assert.deepEqual(relevesOutcome({ entries: [{}], warnings: ['w'], scope: null }, new Error('verrou')), {
      fields: { releves: { enregistres: 0, ecartes: 0, avertissements: ['Rangement des relevés impossible.'], bilans: 0, suivis: [] } },
      steps: [{ kind: 'note', line: 'releves : rangement impossible (verrou)' }],
    });
  });
});

describe('readFinalMessage et planDepartures : sonde d\'événements', () => {
  const block = `STATUT: OK\n\n${F}evenements\n${JSON.stringify([{ type: 'recette', ref: 'IDT-1' }])}\n${F}\n`;

  it('table illisible : une ligne, aucun événement lu', () => {
    const reading = readFinalMessage({ action: action({ declenche: [{ evenement: 'BAD', action: 'x' }] }), meta: meta(), message: block, status: 'OK' }, lookups().lookups);
    assert.deepEqual(reading.events, { steps: [{ kind: 'line', line: 'evenements : table declenche de l’instantané illisible, aucun événement lancé' }], rules: null, events: [] });
    assert.deepEqual(planDepartures(reading.events!, 'sonde', () => { throw new Error('non lu'); }), { steps: [], pending: null });
  });

  it('suite, verdict autre que OK ou PARTIEL : rien', () => {
    assert.equal(readFinalMessage({ action: action({ declenche: RULES }), meta: meta({ parentRunId: '20261201-000000-abcd' }), message: block, status: 'OK' }, lookups().lookups).events, null);
    assert.equal(readFinalMessage({ action: action({ declenche: RULES }), meta: meta(), message: block, status: 'A_VALIDER' }, lookups().lookups).events, null);
  });

  it('table identique au registre : départs ; différente ou retirée : refusés, avec une ligne', () => {
    const reading = readFinalMessage({ action: action({ declenche: RULES }), meta: meta(), message: block, status: 'PARTIEL' }, lookups().lookups);
    assert.deepEqual(reading.events?.events, [{ type: 'recette', ref: 'IDT-1', cible: null }]);
    assert.deepEqual(planDepartures(reading.events!, 'sonde', () => [...RULES]), { steps: [], pending: { sourceId: 'sonde', rules: RULES, events: reading.events!.events } });
    const refused = planDepartures(reading.events!, 'sonde', () => null);
    assert.deepEqual(refused.pending?.rules, { refused: 'table de la sonde différente du registre' });
    assert.deepEqual(refused.steps, [{ kind: 'line', line: 'evenements : table de la sonde différente du registre, aucun événement lancé' }]);
  });

  it('bloc sans événement : registre non relu', () => {
    const reading = readFinalMessage({ action: action({ declenche: RULES }), meta: meta(), message: 'STATUT: OK', status: 'OK' }, lookups().lookups);
    assert.deepEqual(planDepartures(reading.events!, 'sonde', () => { throw new Error('non lu'); }), { steps: [], pending: null });
  });
});
