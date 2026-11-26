// « À reprendre » et étape courante d'un sujet (ADR-0033, issue #40, lot A2) : calcul pur, sans disque.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { currentStepOf, MAX_RESUME_ITEMS, subjectResume } from '../src/subjects/resume.ts';
import type { ResumeFlags, ResumeInput, ResumeRun } from '../src/subjects/resume.ts';
import type { StepState, Timeline, TimelineNext, TimelineStep } from '../src/subjects/timeline.ts';

// --- aides -----------------------------------------------------------------------------------------------------

/** Date de la journée de test : `t(3)` = 10:03 ; au-delà de 59, les heures suivent. */
const t = (minutes: number) => new Date(Date.UTC(2026, 10, 26, 10, minutes)).toISOString();

const run = (id: string, status: ResumeRun['status'], created: number, over: Partial<ResumeRun> = {}): ResumeRun => ({
  id, actionId: 'product-spec', actionLabel: 'Spécification', status, createdAt: t(created),
  childrenCount: 0, questionsCount: 0, proposalsCount: 0, decided: false, ...over,
});

const stepOf = (id: string, actionId: string | null, over: Partial<TimelineStep> = {}): TimelineStep => ({
  id, label: `Étape ${id}`, after: [], kind: actionId === null ? 'jalon' : 'action',
  action: actionId === null ? null : { id: actionId, label: `Action ${actionId}`, questionsOnly: false },
  declaredAction: null, reason: null, state: 'a-faire', note: null, ruling: null, mark: null, doneAt: null, runs: 0,
  launch: null, replay: null, origin: null, ...over,
});
const NEXT: TimelineNext = { anchor: null, principal: null, secondary: [], returns: [], running: [], end: null };
const timelineOf = (steps: TimelineStep[], next: Partial<TimelineNext> = {}): Timeline => ({ steps, next: { ...NEXT, ...next }, warnings: [] });

const FRISE = timelineOf([stepOf('spec', 'product-spec'), stepOf('maquette', 'product-maquette')]);

const resume = (runs: ResumeRun[], over: Partial<Omit<ResumeInput, 'flags'>> & { flags?: Record<string, ResumeFlags> } = {}) => {
  const { flags, ...rest } = over;
  return subjectResume({ status: 'actif', runs, flags: new Map(Object.entries(flags ?? {})), timeline: FRISE, ...rest });
};

// --- subjectResume ---------------------------------------------------------------------------------------------

describe('subjectResume : questions', () => {
  it('liste un run A_REPONDRE non décidé, sans suite, avec ses questions', () => {
    const items = resume([run('r1', 'A_REPONDRE', 5, { questionsCount: 3 })]);
    assert.deepEqual(items, [{
      reason: 'questions', runId: 'r1', stepId: 'spec', stepLabel: 'Étape spec', actionLabel: 'Spécification', status: 'A_REPONDRE', count: 3,
    }]);
  });

  it('prend le nombre de questions ouvertes du drapeau plutôt que questionsCount', () => {
    const items = resume([run('r1', 'A_REPONDRE', 5, { questionsCount: 3 })], { flags: { r1: { openQuestions: 1 } } });
    assert.equal(items[0].count, 1);
  });

  it('exclut un run dont toutes les questions sont traitées (drapeau à 0)', () => {
    assert.deepEqual(resume([run('r1', 'A_REPONDRE', 5, { questionsCount: 3 })], { flags: { r1: { openQuestions: 0 } } }), []);
  });

  it('exclut un run sans question', () => {
    assert.deepEqual(resume([run('r1', 'A_REPONDRE', 5)]), []);
  });

  it('exclut un A_REPONDRE classé (décidé)', () => {
    assert.deepEqual(resume([run('r1', 'A_REPONDRE', 5, { questionsCount: 2, decided: true })]), []);
  });

  it('exclut un A_REPONDRE qui a une suite', () => {
    assert.deepEqual(resume([run('r1', 'A_REPONDRE', 5, { questionsCount: 2, childrenCount: 1 })]), []);
  });

  it('exclut une origine verrouillée par un envoi', () => {
    assert.deepEqual(resume([run('r1', 'A_REPONDRE', 5, { questionsCount: 2 })], { flags: { r1: { locked: true, openQuestions: 2 } } }), []);
  });
});

describe('subjectResume : propositions', () => {
  it('liste un A_VALIDER avec propositions, non décidé, sans suite', () => {
    const items = resume([run('r1', 'A_VALIDER', 5, { proposalsCount: 4 })]);
    assert.deepEqual(items, [{
      reason: 'propositions', runId: 'r1', stepId: 'spec', stepLabel: 'Étape spec', actionLabel: 'Spécification', status: 'A_VALIDER', count: 4,
    }]);
  });

  it('exclut un A_VALIDER refusé ou accepté (décidé)', () => {
    assert.deepEqual(resume([run('r1', 'A_VALIDER', 5, { proposalsCount: 4, decided: true })]), []);
  });

  it('exclut un A_VALIDER sans proposition', () => {
    assert.deepEqual(resume([run('r1', 'A_VALIDER', 5)]), []);
  });

  it('exclut un A_VALIDER qui a une suite', () => {
    assert.deepEqual(resume([run('r1', 'A_VALIDER', 5, { proposalsCount: 4, childrenCount: 1 })]), []);
  });
});

describe('subjectResume : révision', () => {
  it('liste le dernier run d\'une chaîne cible dont la racine attend Valider ou Classer', () => {
    const items = resume([run('cible', 'OK', 5, { actionId: 'product-maquette', actionLabel: 'Maquette' })], { flags: { cible: { targetPending: true } } });
    assert.deepEqual(items, [{
      reason: 'revision', runId: 'cible', stepId: 'maquette', stepLabel: 'Étape maquette', actionLabel: 'Maquette', status: 'OK', count: 1,
    }]);
  });

  it('ne liste pas un run dont le drapeau targetPending est absent ou faux', () => {
    assert.deepEqual(resume([run('r1', 'OK', 5)], { flags: { r1: { targetPending: false } } }), []);
  });

  it('donne une entrée par motif quand un même run en cumule deux', () => {
    const items = resume([run('r1', 'A_VALIDER', 5, { proposalsCount: 1 })], { flags: { r1: { targetPending: true } } });
    assert.deepEqual(items.map((item) => item.reason), ['propositions', 'revision']);
    assert.ok(items.every((item) => item.runId === 'r1'));
  });
});

describe('subjectResume : échec sans rejeu', () => {
  for (const [status, label] of [['ECHEC', 'ECHEC'], ['PANNE', 'PANNE'], ['TIMEOUT', 'TIMEOUT']] as const) {
    it(`liste un run ${label} resté le plus récent de son action, sans suite`, () => {
      const items = resume([run('r1', status, 5)]);
      assert.deepEqual(items, [{
        reason: 'echec', runId: 'r1', stepId: 'spec', stepLabel: 'Étape spec', actionLabel: 'Spécification', status, count: 1,
      }]);
    });
  }

  it('exclut ARRETE et INCONNU', () => {
    assert.deepEqual(resume([run('r1', 'ARRETE', 5)]), []);
    assert.deepEqual(resume([run('r1', 'INCONNU', 5)]), []);
  });

  it('efface l\'échec par un rejeu plus récent, même en cours', () => {
    assert.deepEqual(resume([run('rejeu', 'EN_COURS', 9), run('r1', 'ECHEC', 5)]), []);
  });

  it('efface l\'échec par un rejeu plus récent terminé en OK', () => {
    assert.deepEqual(resume([run('rejeu', 'OK', 9), run('r1', 'ECHEC', 5)]), []);
  });

  it('garde l\'échec quand un run plus ancien de la même action avait réussi', () => {
    const items = resume([run('r2', 'ECHEC', 9), run('r1', 'OK', 5)]);
    assert.deepEqual(items.map((item) => item.runId), ['r2']);
  });

  it('raisonne par action : l\'échec d\'une action reste quand une autre action réussit plus tard', () => {
    const items = resume([
      run('ok-maquette', 'OK', 9, { actionId: 'product-maquette', actionLabel: 'Maquette' }),
      run('ko-spec', 'ECHEC', 5),
    ]);
    assert.deepEqual(items.map((item) => item.runId), ['ko-spec']);
  });

  it('ne retient que le plus récent échec d\'une action qui en a deux de suite', () => {
    const items = resume([run('r2', 'PANNE', 9), run('r1', 'ECHEC', 5)]);
    assert.deepEqual(items.map((item) => item.runId), ['r2']);
  });

  it('exclut un échec qui a une suite', () => {
    assert.deepEqual(resume([run('r1', 'ECHEC', 5, { childrenCount: 1 })]), []);
  });

  it('à date égale, le premier de l\'ordre d\'entrée est le plus récent', () => {
    assert.deepEqual(resume([run('premier', 'OK', 5), run('second', 'ECHEC', 5)]), []);
    assert.deepEqual(resume([run('premier', 'ECHEC', 5), run('second', 'OK', 5)]).map((item) => item.runId), ['premier']);
  });

  it('exclut l\'échec quand l\'étape qui reçoit l\'action a pour ruling une marque (plus récente que le run)', () => {
    const marked = timelineOf([
      stepOf('spec', 'product-spec', { state: 'fait', ruling: { kind: 'marque', state: 'fait', at: t(20) } }),
      stepOf('maquette', 'product-maquette'),
    ]);
    assert.deepEqual(resume([run('r1', 'ECHEC', 5)], { timeline: marked }), []);
  });

  it('garde l\'échec quand le ruling de l\'étape est un run (marque plus ancienne ignorée par la frise)', () => {
    const ruled = timelineOf([
      stepOf('spec', 'product-spec', { state: 'a-reprendre', ruling: { kind: 'run', runId: 'r1', status: 'ECHEC', createdAt: t(5), endedAt: t(6), queued: false } }),
    ]);
    assert.equal(resume([run('r1', 'ECHEC', 5)], { timeline: ruled }).length, 1);
  });

  it('ne marque que l\'étape qui reçoit l\'action : la marque d\'une autre étape n\'exclut rien', () => {
    const other = timelineOf([
      stepOf('spec', 'product-spec'),
      stepOf('maquette', 'product-maquette', { ruling: { kind: 'marque', state: 'fait', at: t(20) } }),
    ]);
    assert.equal(resume([run('r1', 'ECHEC', 5)], { timeline: other }).length, 1);
  });

  it('applique la première étape portant l\'action (D63) pour l\'exclusion par marque', () => {
    const shared = timelineOf([
      stepOf('premiere', 'product-spec', { ruling: { kind: 'marque', state: 'fait', at: t(20) } }),
      stepOf('seconde', 'product-spec'),
    ]);
    assert.deepEqual(resume([run('r1', 'ECHEC', 5)], { timeline: shared }), []);
  });
});

describe('subjectResume : cas limites', () => {
  it('rend une liste vide pour un sujet clos, quels que soient ses runs', () => {
    const runs = [run('r1', 'A_REPONDRE', 5, { questionsCount: 2 }), run('r2', 'ECHEC', 4, { actionId: 'product-maquette' })];
    assert.deepEqual(resume(runs, { status: 'clos' }), []);
  });

  it('rend une liste vide pour un sujet sans run', () => {
    assert.deepEqual(resume([]), []);
  });

  it('n\'y met ni run OK, ni PARTIEL, ni EN_COURS, ni étape principale prête à lancer', () => {
    const ready = timelineOf(FRISE.steps, { principal: { stepId: 'maquette', label: 'Maquette', state: 'a-faire', gesture: 'lancer' } });
    const runs = [run('a', 'OK', 5), run('b', 'PARTIEL', 6), run('c', 'EN_COURS', 7, { actionId: 'product-maquette' })];
    assert.deepEqual(resume(runs, { timeline: ready }), []);
  });

  it('sans frise (parcours inconnu) : motifs calculés, stepId et stepLabel nuls, aucune exclusion par marque', () => {
    const items = resume([
      run('q', 'A_REPONDRE', 9, { questionsCount: 2 }),
      run('p', 'A_VALIDER', 8, { proposalsCount: 1, actionId: 'autre', actionLabel: 'Autre' }),
      run('e', 'ECHEC', 7, { actionId: 'troisieme', actionLabel: 'Troisième' }),
    ], { timeline: null });
    assert.deepEqual(items.map((item) => [item.reason, item.stepId, item.stepLabel, item.actionLabel]), [
      ['questions', null, null, 'Spécification'],
      ['propositions', null, null, 'Autre'],
      ['echec', null, null, 'Troisième'],
    ]);
  });

  it('trie les entrées du plus récent au plus ancien, même quand les runs arrivent en désordre', () => {
    const items = resume([
      run('vieux', 'A_REPONDRE', 1, { questionsCount: 1 }),
      run('recent', 'A_REPONDRE', 30, { questionsCount: 1 }),
      run('milieu', 'A_REPONDRE', 10, { questionsCount: 1 }),
    ]);
    assert.deepEqual(items.map((item) => item.runId), ['recent', 'milieu', 'vieux']);
  });

  it('plafonne à 20 entrées, les plus récentes d\'abord', () => {
    assert.equal(MAX_RESUME_ITEMS, 20);
    const runs = Array.from({ length: 25 }, (_, i) => run(`r${i}`, 'A_REPONDRE', 100 - i, { questionsCount: 1 }));
    const items = resume(runs);
    assert.equal(items.length, 20);
    assert.equal(items[0].runId, 'r0');
    assert.equal(items[19].runId, 'r19');
  });

  it('lit tous les runs rattachés, sans le plafond de 200 runs', () => {
    const runs: ResumeRun[] = [];
    for (let i = 0; i < 250; i++) runs.push(run(`r${i}`, 'OK', 1000 - i));
    runs.push(run('tres-ancien', 'A_REPONDRE', 1, { questionsCount: 1 }));
    const items = resume(runs);
    assert.deepEqual(items.map((item) => item.runId), ['tres-ancien']);
  });

  it('une ancienne question encore ouverte sort après les récentes quand les 20 places sont prises', () => {
    const runs = Array.from({ length: 21 }, (_, i) => run(`r${i}`, 'A_REPONDRE', 100 - i, { questionsCount: 1 }));
    assert.ok(!resume(runs).some((item) => item.runId === 'r20'));
  });
});

describe('subjects/resume.ts reste pur', () => {
  it('n\'importe ni node:fs ni le serveur', () => {
    const source = readFileSync(new URL('../src/subjects/resume.ts', import.meta.url), 'utf8');
    assert.ok(!/from\s+['"]node:fs/.test(source));
    assert.ok(!/from\s+['"]\.\.\/server\//.test(source));
  });
});

// --- currentStepOf ---------------------------------------------------------------------------------------------

describe('currentStepOf', () => {
  const steps = [stepOf('a', 'x', { state: 'fait' }), stepOf('b', 'y', { state: 'en-cours' }), stepOf('c', 'z', { state: 'en-cours' }), stepOf('d', null, { state: 'a-faire' })];

  it('1. sans frise : null', () => {
    assert.equal(currentStepOf(null), null);
  });

  it('2. prend l\'étape principale proposée (via principal)', () => {
    const timeline = timelineOf(steps, { principal: { stepId: 'd', label: 'Libellé du jalon', state: 'a-faire', gesture: 'marquer' }, running: ['b'] });
    assert.deepEqual(currentStepOf(timeline), { stepId: 'd', label: 'Libellé du jalon', state: 'a-faire', via: 'principal' });
  });

  it('3. sans principal, la première étape en cours dans l\'ordre de la frise (via en-cours)', () => {
    const timeline = timelineOf(steps, { running: ['c', 'b'] });
    assert.deepEqual(currentStepOf(timeline), { stepId: 'b', label: 'Étape b', state: 'en-cours', via: 'en-cours' });
  });

  it('4. sinon le repère (via repere), y compris pour un sujet complet ou clos', () => {
    const done = timelineOf([stepOf('a', 'x', { state: 'fait' }), stepOf('b', 'y', { state: 'fait' })], {
      anchor: { stepId: 'b', at: t(5) }, end: 'complete',
    });
    assert.deepEqual(currentStepOf(done), { stepId: 'b', label: 'Étape b', state: 'fait', via: 'repere' });
    const closed = timelineOf(done.steps, { anchor: { stepId: 'a', at: t(5) }, end: 'closed' });
    assert.deepEqual(currentStepOf(closed), { stepId: 'a', label: 'Étape a', state: 'fait', via: 'repere' });
  });

  it('5. ni principal, ni étape en cours, ni repère : null', () => {
    assert.equal(currentStepOf(timelineOf(steps, { end: 'end-of-path' })), null);
  });

  it('ignore un repère qui ne désigne aucune étape de la frise', () => {
    assert.equal(currentStepOf(timelineOf(steps, { anchor: { stepId: 'inconnue', at: t(5) } })), null);
  });

  it('ignore un identifiant en cours absent de la frise', () => {
    assert.equal(currentStepOf(timelineOf(steps, { running: ['inconnue'] })), null);
  });

  it('rend l\'état tel que porté par la frise pour chaque étape proposée', () => {
    const states: StepState[] = ['a-faire', 'a-reprendre', 'en-cours'];
    for (const state of states) {
      const timeline = timelineOf(steps, { principal: { stepId: 'a', label: 'L', state, gesture: 'lancer' } });
      assert.equal(currentStepOf(timeline)!.state, state);
    }
  });
});
