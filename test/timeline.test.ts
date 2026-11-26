// Frise d'un sujet (ADR-0032, issue #39, lot A) : états des étapes, repère, étape suivante. Fonction pure.

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { loadRegistry } from '../src/registry/load.ts';
import type { Action, Journey } from '../src/registry/schema.ts';
import type { StepMark } from '../src/subjects/marks.ts';
import { subjectTimeline } from '../src/subjects/timeline.ts';
import type { Timeline, TimelineRun, TimelineSend } from '../src/subjects/timeline.ts';

// --- fixture du parcours AgentPO réel (recopié de .agenticos/actions.yaml, bloc `parcours`) ---------------------

const AGENTPO_ACTIONS = `actions:
  - { id: product-spec, label: Spécification, runner: script, command: ok.ps1, params: [{ name: besoin, required: true }] }
  - { id: product-maquette, label: Maquette, runner: script, command: ok.ps1, params: [{ name: cle, required: true }] }
  - { id: qa-testabilite, label: Testabilité, runner: script, command: ok.ps1, params: [{ name: campagne, required: true }] }
  - { id: refinement-council, label: Refinement, runner: script, command: ok.ps1, params: [{ name: cle, required: true }] }
  - id: revision-spec
    label: Révision de la spec
    runner: claude
    prompt: "Révise avec {{retours}}"
    params:
      - { name: retours, type: questions, required: true }
  - { id: product-recette, label: Recette, runner: script, command: ok.ps1, params: [{ name: cible, required: true }] }
  - { id: product-release, label: Release, runner: script, command: ok.ps1, params: [{ name: demande, required: true }] }
parcours:
  - id: produit
    label: Sujet produit, de la discovery au post-mortem
    etapes:
      - { id: discovery, label: Discovery }
      - id: spec
        label: Spécification
        action: product-spec
        apres: [discovery, refinement]
        params: { besoin: "Spécifier le sujet « {{sujet.titre}} » ({{sujet.jira}})" }
      - { id: maquette, label: Maquette, action: product-maquette, params: { cle: "{{sujet.jira}}" } }
      - { id: testabilite, label: Testabilité, action: qa-testabilite, params: { campagne: "{{sujet.jira}}" } }
      - { id: refinement, label: Refinement, action: refinement-council, params: { cle: "{{sujet.jira}}" } }
      - { id: revision-spec, label: Révision de la spec, action: revision-spec, apres: [testabilite, refinement] }
      - { id: ready, label: Ready, apres: [refinement, revision-spec] }
      - { id: recette, label: Recette, action: product-recette, params: { cible: "{{sujet.jira}}" } }
      - { id: release, label: Release, action: product-release, params: { demande: "Où en est {{sujet.jira}} ?" } }
      - { id: livre, label: Livré }
      - { id: post-mortem, label: Post-mortem }
`;

let root: string;
let agentpo: { journey: Journey; actions: Action[] };
before(() => {
  root = mkdtempSync(path.join(tmpdir(), 'agenticos-timeline-'));
  writeFileSync(path.join(root, 'ok.ps1'), 'exit 0', 'utf8');
  writeFileSync(path.join(root, 'actions.yaml'), AGENTPO_ACTIONS, 'utf8');
  const registry = loadRegistry(path.join(root, 'actions.yaml'));
  assert.deepEqual(registry.errors, []);
  agentpo = { journey: registry.journeys![0], actions: registry.actions };
});
after(() => rmSync(root, { recursive: true, force: true }));

// --- aides -----------------------------------------------------------------------------------------------------

/** Date de la journée de test : `t(3)` = 10:03. */
const t = (minutes: number) => new Date(Date.UTC(2026, 10, 26, 10, minutes)).toISOString();

const run = (id: string, actionId: string, status: TimelineRun['status'], created: number, over: Partial<TimelineRun> = {}): TimelineRun => ({
  id, actionId, status, createdAt: t(created), endedAt: status === 'EN_COURS' ? null : t(created + 1), queued: false, refused: false, questionsCount: 0, ...over,
});
const send = (rootId: string, actionId: string, state: TimelineSend['state'], created: number, over: Partial<TimelineSend> = {}): TimelineSend => ({
  rootId, latestRunId: rootId, originRunId: 'origine', actionId, createdAt: t(created), latestCreatedAt: t(created), latestEndedAt: t(created + 1), state, ...over,
});
const mark = (state: StepMark['state'], at: number): StepMark => ({ state, at: t(at) });

const agentpoTimeline = (input: { runs?: TimelineRun[]; sends?: TimelineSend[]; marks?: Record<string, StepMark>; subject?: Partial<{ title: string; jira: string[]; status: 'actif' | 'clos' }> } = {}): Timeline =>
  subjectTimeline({
    journey: agentpo.journey, actions: agentpo.actions,
    subject: { title: 'Facturation', jira: ['IDT-1'], status: 'actif', ...input.subject },
    runs: input.runs ?? [], sends: input.sends ?? [], marks: input.marks ?? {},
  });
const step = (timeline: Timeline, id: string) => timeline.steps.find((candidate) => candidate.id === id)!;

// Parcours simple : une étape à action, puis un jalon.
const fakeAction = (id: string, params: Action['params'] = [], runner: 'script' | 'cloud-trigger' = 'script'): Action => ({
  id, label: `Action ${id}`, provider: 'P', cwd: '.', params, timeoutMs: 1000, allowedTools: [], outputs: [], runner, command: 'x', args: [], source: { file: 'f', line: 1 },
} as unknown as Action);
const simpleJourney = (): Journey => ({
  id: 'p', label: 'P', provider: 'P', source: { file: 'f', line: 1 },
  steps: [
    { id: 'travail', label: 'Travail', action: 'travail', after: [], params: {}, source: { file: 'f', line: 2 } },
    { id: 'jalon', label: 'Jalon', after: ['travail'], params: {}, source: { file: 'f', line: 3 } },
  ],
});
const simple = (runs: TimelineRun[], marks: Record<string, StepMark> = {}, status: 'actif' | 'clos' = 'actif'): Timeline =>
  subjectTimeline({ journey: simpleJourney(), actions: [fakeAction('travail')], subject: { title: 'T', jira: [], status }, runs, sends: [], marks });

// --- table D62 -------------------------------------------------------------------------------------------------

describe('état d\'une étape à action depuis le run qui fait foi (D62)', () => {
  const table: [string, (Partial<TimelineRun> & { status: TimelineRun['status'] }) | null, string, string | null][] = [
    ['aucun run', null, 'a-faire', null],
    ['EN_COURS', { status: 'EN_COURS' }, 'en-cours', null],
    ['EN_COURS en file', { status: 'EN_COURS', queued: true }, 'en-cours', null],
    ['OK', { status: 'OK' }, 'fait', null],
    ['PARTIEL', { status: 'PARTIEL' }, 'fait', 'partiel'],
    ['A_VALIDER sans refus', { status: 'A_VALIDER' }, 'fait', 'propositions-a-decider'],
    ['A_VALIDER refusé', { status: 'A_VALIDER', refused: true }, 'a-reprendre', 'propositions-refusees'],
    ['A_REPONDRE', { status: 'A_REPONDRE' }, 'a-reprendre', 'questions-a-repondre'],
    ['ECHEC', { status: 'ECHEC' }, 'a-reprendre', 'echec'],
    ['TIMEOUT', { status: 'TIMEOUT' }, 'a-reprendre', 'echec'],
    ['ARRETE', { status: 'ARRETE' }, 'a-reprendre', 'echec'],
    ['PANNE', { status: 'PANNE' }, 'a-reprendre', 'echec'],
    ['INCONNU', { status: 'INCONNU' }, 'a-reprendre', 'echec'],
  ];
  for (const [label, over, state, note] of table) {
    it(label, () => {
      const timeline = simple(over === null ? [] : [run('r1', 'travail', over.status, 0, over)]);
      const found = step(timeline, 'travail');
      assert.equal(found.state, state);
      assert.equal(found.note, note);
      assert.equal(found.ruling === null, over === null);
    });
  }

  it('le run le plus récent par createdAt fait foi ; à date égale, le premier de la liste', () => {
    const newest = simple([run('vieux', 'travail', 'OK', 0), run('neuf', 'travail', 'ECHEC', 5)]);
    assert.equal(step(newest, 'travail').state, 'a-reprendre');
    assert.deepEqual(step(newest, 'travail').ruling, { kind: 'run', runId: 'neuf', status: 'ECHEC', createdAt: t(5), endedAt: t(6), queued: false });
    const tie = simple([run('premier', 'travail', 'OK', 3), run('second', 'travail', 'ECHEC', 3)]);
    assert.equal((step(tie, 'travail').ruling as { runId: string }).runId, 'premier');
    assert.equal(step(tie, 'travail').runs, 2);
  });

  it('une suite OK après un A_VALIDER est plus récente : étape faite sans rappel', () => {
    const timeline = simple([run('a', 'travail', 'A_VALIDER', 0), run('b', 'travail', 'OK', 4)]);
    assert.equal(step(timeline, 'travail').state, 'fait');
    assert.equal(step(timeline, 'travail').note, null);
  });

  it('jalon : a-faire sans marque, sinon l\'état de sa marque', () => {
    assert.equal(step(simple([]), 'jalon').state, 'a-faire');
    assert.equal(step(simple([], { jalon: mark('fait', 1) }), 'jalon').state, 'fait');
    assert.equal(step(simple([], { jalon: mark('sans-objet', 1) }), 'jalon').state, 'sans-objet');
  });
});

// --- marque contre run (D65, point de revue 2) ------------------------------------------------------------------

describe('marque contre run', () => {
  it('marque et run à la même createdAt : le run l\'emporte', () => {
    const timeline = simple([run('r', 'travail', 'ECHEC', 5)], { travail: mark('fait', 5) });
    assert.equal(step(timeline, 'travail').state, 'a-reprendre');
    assert.deepEqual(step(timeline, 'travail').mark, mark('fait', 5));
  });

  it('run créé après la marque : le run l\'emporte, la marque reste visible', () => {
    const timeline = simple([run('r', 'travail', 'ECHEC', 6)], { travail: mark('fait', 5) });
    assert.equal(step(timeline, 'travail').state, 'a-reprendre');
    assert.equal(step(timeline, 'travail').ruling?.kind, 'run');
    assert.deepEqual(step(timeline, 'travail').mark, mark('fait', 5));
  });

  it('marque plus récente qu\'un run ECHEC : fait, ce qui fait foi est la marque, sans rappel', () => {
    const timeline = simple([run('r', 'travail', 'ECHEC', 3)], { travail: mark('fait', 5) });
    const found = step(timeline, 'travail');
    assert.equal(found.state, 'fait');
    assert.equal(found.note, null);
    assert.deepEqual(found.ruling, { kind: 'marque', state: 'fait', at: t(5) });
    assert.equal(found.doneAt, t(5));
  });

  it('sans-objet l\'emporte sur un run plus ancien', () => {
    const timeline = simple([run('r', 'travail', 'OK', 1)], { travail: mark('sans-objet', 5) });
    assert.equal(step(timeline, 'travail').state, 'sans-objet');
    assert.equal(step(timeline, 'travail').doneAt, null);
  });

  it('marque d\'étape inconnue du parcours : ignorée avec un avertissement, avertissements de lecture repris', () => {
    const timeline = subjectTimeline({
      journey: simpleJourney(), actions: [fakeAction('travail')], subject: { title: 'T', jira: [], status: 'actif' },
      runs: [], sends: [], marks: { fantome: mark('fait', 1) }, marksWarnings: ['marque "x" ignorée (date ISO attendue)'],
    });
    assert.equal(timeline.warnings.length, 2);
    assert.match(timeline.warnings[0], /date ISO/);
    assert.match(timeline.warnings[1], /fantome/);
    assert.equal(timeline.steps.length, 2);
  });
});

// --- étape de révision (D68) ---------------------------------------------------------------------------------------

describe('étape de révision (paramètre questions)', () => {
  it('envoi to-validate : fait, rappel revision-a-valider, ce qui fait foi porte origine, cible et dernier run', () => {
    const timeline = agentpoTimeline({ sends: [send('cible', 'revision-spec', 'to-validate', 10, { originRunId: 'o', latestRunId: 'suite', latestCreatedAt: t(12), latestEndedAt: t(14) })] });
    const found = step(timeline, 'revision-spec');
    assert.equal(found.state, 'fait');
    assert.equal(found.note, 'revision-a-valider');
    assert.deepEqual(found.ruling, { kind: 'envoi', originRunId: 'o', targetRunId: 'cible', latestRunId: 'suite', sendState: 'to-validate' });
    assert.equal(found.doneAt, t(14));
    assert.deepEqual(found.origin, { runId: 'o' });
    assert.equal(found.launch, null);
  });

  it('envoi validated : fait sans rappel ; reopened : a-reprendre, rappel revision-rouverte ; running : en-cours', () => {
    const states = (state: TimelineSend['state']) => step(agentpoTimeline({ sends: [send('c', 'revision-spec', state, 10)] }), 'revision-spec');
    assert.deepEqual([states('validated').state, states('validated').note], ['fait', null]);
    assert.deepEqual([states('reopened').state, states('reopened').note], ['a-reprendre', 'revision-rouverte']);
    assert.equal(states('running').state, 'en-cours');
  });

  it('le dernier envoi par createdAt fait foi', () => {
    const timeline = agentpoTimeline({ sends: [send('vieux', 'revision-spec', 'validated', 1), send('neuf', 'revision-spec', 'reopened', 8)] });
    assert.equal(step(timeline, 'revision-spec').state, 'a-reprendre');
  });

  it('un run de l\'action de révision ne donne pas l\'état : seul l\'envoi compte', () => {
    const timeline = agentpoTimeline({ runs: [run('r', 'revision-spec', 'OK', 3)] });
    assert.equal(step(timeline, 'revision-spec').state, 'a-faire');
  });

  it('sans envoi ni run à questions dans son apres : pas de lien d\'origine, traversée, jamais proposée', () => {
    const timeline = agentpoTimeline({
      runs: [run('t', 'qa-testabilite', 'OK', 3, { questionsCount: 0 })],
      marks: { discovery: mark('fait', 0), spec: mark('fait', 1), maquette: mark('fait', 2) },
    });
    assert.equal(step(timeline, 'revision-spec').origin, null);
    assert.equal(timeline.next.anchor?.stepId, 'testabilite');
    const proposed = [timeline.next.principal, ...timeline.next.secondary].map((item) => item?.stepId);
    assert.ok(!proposed.includes('revision-spec'));
    assert.equal(timeline.next.principal?.stepId, 'refinement');
  });

  it('run à questions dans son apres : étape proposée (envoyer), lien d\'origine vers ce run', () => {
    const timeline = agentpoTimeline({
      runs: [run('t', 'qa-testabilite', 'OK', 3, { questionsCount: 3 })],
      marks: { discovery: mark('fait', 0), spec: mark('fait', 1), maquette: mark('fait', 2) },
    });
    assert.deepEqual(step(timeline, 'revision-spec').origin, { runId: 't' });
    assert.equal(timeline.next.principal?.stepId, 'refinement');
    assert.deepEqual(timeline.next.secondary.map((item) => [item.stepId, item.gesture]), [['revision-spec', 'envoyer']]);
  });
});

// --- repère et étape suivante sur le parcours AgentPO (D66) ----------------------------------------------------

describe('parcours AgentPO réel', () => {
  it('11 étapes, jalons et étapes à action reconnus', () => {
    const timeline = agentpoTimeline();
    assert.equal(timeline.steps.length, 11);
    assert.deepEqual(timeline.steps.filter((s) => s.kind === 'jalon').map((s) => s.id), ['discovery', 'ready', 'livre', 'post-mortem']);
    assert.deepEqual(step(timeline, 'revision-spec').action, { id: 'revision-spec', label: 'Révision de la spec', questionsOnly: true });
    assert.deepEqual(step(timeline, 'spec').action, { id: 'product-spec', label: 'Spécification', questionsOnly: false });
    assert.deepEqual(step(timeline, 'spec').after, ['discovery', 'refinement']);
  });

  it('sans run : repère absent, principale discovery (jalon), geste marquer', () => {
    const { next } = agentpoTimeline();
    assert.equal(next.anchor, null);
    assert.deepEqual(next.principal, { stepId: 'discovery', label: 'Discovery', state: 'a-faire', gesture: 'marquer' });
    assert.deepEqual(next.secondary, []);
    assert.equal(next.end, null);
  });

  it('discovery marquée : la spec est principale, lancement direct prérempli', () => {
    const timeline = agentpoTimeline({ marks: { discovery: mark('fait', 0) } });
    assert.equal(timeline.next.anchor?.stepId, 'discovery');
    assert.equal(timeline.next.principal?.stepId, 'spec');
    assert.equal(timeline.next.principal?.gesture, 'lancer');
    assert.deepEqual(step(timeline, 'spec').launch, { mode: 'direct', params: { besoin: 'Spécifier le sujet « Facturation » (IDT-1)' } });
  });

  it('testabilité faite (repère) et refinement en ECHEC : principale refinement, geste reprendre', () => {
    const timeline = agentpoTimeline({
      marks: { discovery: mark('fait', 0) },
      runs: [run('s', 'product-spec', 'OK', 1), run('m', 'product-maquette', 'OK', 3), run('t', 'qa-testabilite', 'OK', 5), run('r', 'refinement-council', 'ECHEC', 8)],
    });
    assert.equal(timeline.next.anchor?.stepId, 'testabilite');
    assert.equal(timeline.next.principal?.stepId, 'refinement');
    assert.equal(timeline.next.principal?.gesture, 'reprendre');
    assert.deepEqual(step(timeline, 'refinement').replay, { runId: 'r' });
  });

  it('le repère est l\'étape faite la plus récente (fin du run) ; à date égale, la plus loin dans la liste', () => {
    const later = agentpoTimeline({ runs: [run('a', 'product-spec', 'OK', 1), run('b', 'product-maquette', 'OK', 3)] });
    assert.deepEqual(later.next.anchor, { stepId: 'maquette', at: t(4) });
    const equal = agentpoTimeline({ marks: { spec: mark('fait', 4), maquette: mark('fait', 4) } });
    assert.equal(equal.next.anchor?.stepId, 'maquette');
  });

  it('point de revue 1 : spec refaite après le retour du refinement, repère spec, principale maquette, parcours terminé', () => {
    const timeline = agentpoTimeline({
      marks: { discovery: mark('fait', 0), refinement: mark('fait', 4) },
      runs: [run('s', 'product-spec', 'OK', 5)],
    });
    assert.equal(timeline.next.anchor?.stepId, 'spec');
    assert.equal(timeline.next.principal?.stepId, 'maquette');
    assert.equal(timeline.next.end, null);
  });

  it('point de revue 1 : étapes faites traversées, la suivante non faite est principale', () => {
    const timeline = agentpoTimeline({
      marks: { discovery: mark('fait', 0), maquette: mark('fait', 1), refinement: mark('fait', 4) },
      runs: [run('s', 'product-spec', 'OK', 5)],
    });
    assert.equal(timeline.next.anchor?.stepId, 'spec');
    assert.equal(timeline.next.principal?.stepId, 'testabilite');
  });

  it('retours : refinement en repère, la spec (qui le cite) est un retour avec son état', () => {
    const timeline = agentpoTimeline({ runs: [run('s', 'product-spec', 'OK', 1), run('r', 'refinement-council', 'OK', 5)], marks: { discovery: mark('fait', 0) } });
    assert.equal(timeline.next.anchor?.stepId, 'refinement');
    assert.deepEqual(timeline.next.returns, [{ stepId: 'spec', label: 'Spécification', state: 'fait', gesture: 'lancer' }]);
  });

  it('sans-objet traversé, jamais repère ni retour', () => {
    const timeline = agentpoTimeline({ marks: { discovery: mark('fait', 0), spec: mark('sans-objet', 1) } });
    assert.equal(timeline.next.anchor?.stepId, 'discovery');
    assert.equal(timeline.next.principal?.stepId, 'maquette');
  });

  it('étape en cours : listée dans running, repère inchangé, principale en attente', () => {
    const timeline = agentpoTimeline({
      marks: { discovery: mark('fait', 0) },
      runs: [run('s', 'product-spec', 'OK', 1), run('m', 'product-maquette', 'OK', 3), run('t', 'qa-testabilite', 'OK', 5), run('r', 'refinement-council', 'EN_COURS', 8)],
    });
    assert.deepEqual(timeline.next.running, ['refinement']);
    assert.equal(timeline.next.anchor?.stepId, 'testabilite');
    assert.deepEqual([timeline.next.principal?.stepId, timeline.next.principal?.gesture], ['refinement', 'attendre']);
  });

  it('point de revue 5 : paramètre requis sans valeur (sujet sans clé Jira) : geste formulaire, missing nommé', () => {
    const timeline = agentpoTimeline({ subject: { jira: [] }, marks: { discovery: mark('fait', 0), spec: mark('fait', 1) } });
    assert.equal(timeline.next.principal?.stepId, 'maquette');
    assert.equal(timeline.next.principal?.gesture, 'formulaire');
    assert.deepEqual(step(timeline, 'maquette').launch, { mode: 'form', params: {}, missing: ['cle'] });
  });

  it('tout fait (révision sans objet) : end complete, ni principale ni secondaires', () => {
    const ids = agentpo.journey.steps.map((s) => s.id);
    const marks = Object.fromEntries(ids.map((id, i) => [id, mark(id === 'revision-spec' ? 'sans-objet' : 'fait', i)]));
    const timeline = agentpoTimeline({ marks });
    assert.equal(timeline.next.end, 'complete');
    assert.equal(timeline.next.principal, null);
    assert.deepEqual(timeline.next.secondary, []);
    assert.equal(timeline.next.anchor?.stepId, 'post-mortem');
  });

  it('repère sur la dernière étape, d\'autres étapes à faire hors chemin : end-of-path', () => {
    const timeline = agentpoTimeline({ marks: { 'post-mortem': mark('fait', 1) } });
    assert.equal(timeline.next.end, 'end-of-path');
    assert.equal(timeline.next.principal, null);
  });

  it('point de revue 4 : sujet clos, frise en lecture seule', () => {
    const timeline = agentpoTimeline({
      subject: { status: 'clos' },
      marks: { discovery: mark('fait', 0) },
      runs: [run('s', 'product-spec', 'ECHEC', 1), run('m', 'product-maquette', 'OK', 3)],
    });
    assert.equal(timeline.next.end, 'closed');
    assert.equal(timeline.next.principal, null);
    assert.deepEqual(timeline.next.secondary, []);
    assert.deepEqual(timeline.next.returns, []);
    assert.equal(timeline.next.anchor?.stepId, 'maquette');
    for (const found of timeline.steps) assert.deepEqual([found.launch, found.replay], [null, null], found.id);
    assert.equal(step(timeline, 'spec').state, 'a-reprendre');
  });
});

// --- lancement, reprise, étapes sans action lançable ---------------------------------------------------------

describe('lancement et reprise', () => {
  it('replay : dernier run fini, action présente, sans paramètre questions ; run en cours : aucun', () => {
    assert.deepEqual(step(simple([run('r', 'travail', 'OK', 1)]), 'travail').replay, { runId: 'r' });
    assert.equal(step(simple([run('r', 'travail', 'EN_COURS', 1)]), 'travail').replay, null);
    assert.equal(step(simple([]), 'travail').replay, null);
    assert.equal(step(agentpoTimeline({ sends: [send('c', 'revision-spec', 'reopened', 1)] }), 'revision-spec').replay, null);
  });

  it('replay : le dernier run de l\'étape, même quand une marque plus récente l\'emporte', () => {
    assert.deepEqual(step(simple([run('r', 'travail', 'ECHEC', 1)], { travail: mark('fait', 5) }), 'travail').replay, { runId: 'r' });
  });

  it('paramètre requis avec défaut : lancement direct ; sans défaut ni valeur : formulaire', () => {
    const journey = simpleJourney();
    const timeline = (params: Action['params']) => subjectTimeline({ journey, actions: [fakeAction('travail', params)], subject: { title: 'T', jira: [], status: 'actif' }, runs: [], sends: [], marks: {} });
    const withDefault = timeline([{ name: 'a', type: 'string', required: true, default: 'x' }]);
    assert.deepEqual(step(withDefault, 'travail').launch, { mode: 'direct', params: {} });
    const missing = timeline([{ name: 'a', type: 'string', required: true }, { name: 'b', type: 'string', required: false }]);
    assert.deepEqual(step(missing, 'travail').launch, { mode: 'form', params: {}, missing: ['a'] });
  });

  it('action introuvable ou cloud-trigger : étape jalon avec la raison', () => {
    const journey = simpleJourney();
    journey.steps[0] = { ...journey.steps[0], action: undefined, declaredAction: 'travail' };
    const absent = subjectTimeline({ journey, actions: [], subject: { title: 'T', jira: [], status: 'actif' }, runs: [], sends: [], marks: {} });
    assert.deepEqual([step(absent, 'travail').kind, step(absent, 'travail').reason, step(absent, 'travail').declaredAction, step(absent, 'travail').action], ['jalon', 'absente', 'travail', null]);
    const cloud = subjectTimeline({ journey, actions: [fakeAction('travail', [], 'cloud-trigger')], subject: { title: 'T', jira: [], status: 'actif' }, runs: [], sends: [], marks: {} });
    assert.equal(step(cloud, 'travail').reason, 'non-lancable');
    assert.equal(cloud.next.principal?.gesture, 'marquer');
  });

  it('une action portée par deux étapes : les runs vont à la première', () => {
    const journey = simpleJourney();
    journey.steps[1] = { ...journey.steps[1], action: 'travail' };
    const timeline = subjectTimeline({ journey, actions: [fakeAction('travail')], subject: { title: 'T', jira: [], status: 'actif' }, runs: [run('r', 'travail', 'OK', 1)], sends: [], marks: {} });
    assert.equal(step(timeline, 'travail').runs, 1);
    assert.equal(step(timeline, 'jalon').runs, 0);
    assert.equal(step(timeline, 'jalon').state, 'a-faire');
  });
});

// --- compléments de revue ------------------------------------------------------------------------------------

describe('compléments', () => {
  it('declaredAction : nul si action résolue ou vrai jalon, id déclaré si action absente', () => {
    const ok = simple([]);
    assert.deepEqual([step(ok, 'travail').declaredAction, step(ok, 'travail').reason], [null, null]);
    assert.deepEqual([step(ok, 'jalon').declaredAction, step(ok, 'jalon').reason], [null, null]);
    const journey = simpleJourney();
    const absent = subjectTimeline({ journey, actions: [], subject: { title: 'T', jira: [], status: 'actif' }, runs: [], sends: [], marks: {} });
    assert.deepEqual([step(absent, 'travail').kind, step(absent, 'travail').declaredAction, step(absent, 'travail').reason], ['jalon', 'travail', 'absente']);
  });

  it('returns exclut une étape sans-objet', () => {
    const timeline = agentpoTimeline({ marks: { discovery: mark('fait', 0), spec: mark('sans-objet', 1) }, runs: [run('r', 'refinement-council', 'OK', 5)] });
    assert.equal(timeline.next.anchor?.stepId, 'refinement');
    assert.deepEqual(timeline.next.returns, []);
  });

  it('marque contre révision : comparée à la createdAt du dernier run de la chaîne', () => {
    const sends = [send('c', 'revision-spec', 'to-validate', 10, { latestCreatedAt: t(12), latestEndedAt: t(14) })];
    const newer = step(agentpoTimeline({ sends, marks: { 'revision-spec': mark('sans-objet', 13) } }), 'revision-spec');
    assert.equal(newer.state, 'sans-objet');
    assert.equal(newer.ruling?.kind, 'marque');
    const equal = step(agentpoTimeline({ sends, marks: { 'revision-spec': mark('sans-objet', 12) } }), 'revision-spec');
    assert.equal(equal.state, 'fait');
    assert.equal(equal.ruling?.kind, 'envoi');
    assert.deepEqual(equal.mark, mark('sans-objet', 12));
  });

  it('étape qui se cite elle-même dans after : retour, parcours en avant fini', () => {
    const journey = simpleJourney();
    journey.steps[1] = { ...journey.steps[1], after: ['travail', 'jalon'] };
    const timeline = subjectTimeline({ journey, actions: [fakeAction('travail')], subject: { title: 'T', jira: [], status: 'actif' }, runs: [run('r', 'travail', 'OK', 1)], sends: [], marks: { jalon: mark('fait', 5) } });
    assert.equal(timeline.next.anchor?.stepId, 'jalon');
    assert.deepEqual(timeline.next.returns.map((item) => item.stepId), ['jalon']);
    assert.equal(timeline.next.principal, null);
    assert.equal(timeline.next.end, 'complete');
  });

  it('étape dont l id est un nom du prototype (constructor) : aucune marque ni préremplissage hérités', () => {
    const journey: Journey = {
      id: 'p', label: 'P', provider: 'P', source: { file: 'f', line: 1 },
      steps: [{ id: 'constructor', label: 'C', action: 'travail', after: [], params: {}, source: { file: 'f', line: 2 } }],
    };
    const action = fakeAction('travail', [{ name: 'constructor', type: 'string', required: true }]);
    const timeline = subjectTimeline({ journey, actions: [action], subject: { title: 'T', jira: [], status: 'actif' }, runs: [], sends: [], marks: {} });
    const found = step(timeline, 'constructor');
    assert.equal(found.mark, null);
    assert.equal(found.state, 'a-faire');
    assert.deepEqual(found.launch, { mode: 'form', params: {}, missing: ['constructor'] });
  });
});
