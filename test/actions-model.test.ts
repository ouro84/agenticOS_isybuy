// Écran Actions : dernier résultat par action, pré-vol, recharge, compte à rebours, fenêtre de la carte des passages.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ActionsJourney, ActionSummary, PlannedView, RunSummary } from '../web/src/api.ts';
import {
  actionBlocks, activityByAction, countdown, EMPTY_ACTION_FILTERS, isLaunchable, lastPassageText, lastResultOf, MAP_DAYS, mapPosition, mapWindow,
  matchesActionFilters, MAX_SLOTS, parseActionFilters, passMapSummary, preflight, preflightReady, recentDefect, RECENT_DEFECT_MS, recharge,
  toActionSearch, actionFiltersFromUrl, mergeActionSearch, nextActionUrlSearch,
} from '../web/src/actionsModel.ts';
import type { ActionActivity, LastResult } from '../web/src/actionsModel.ts';

const NOW = Date.parse('2026-11-20T13:00:00.000Z');

const run = (patch: Partial<RunSummary>): RunSummary => ({
  id: 'r', legacy: false, actionId: 'a', label: 'A', provider: 'P', runner: 'claude', status: 'OK', cause: null,
  createdAt: '2026-11-20T10:00:00.000Z', startedAt: null, endedAt: null, durationMs: null, costUsd: null, sessionId: null,
  parentRunId: null, readAt: null, hasTranscript: false, outputsCount: 0, queued: false, ...patch,
} as RunSummary);

const planned = (patch: Partial<PlannedView> = {}): PlannedView => ({
  task: '\\AgentPO\\a', state: 'Ready', nextRunAt: '2026-11-24T11:45:00.000Z', lastTaskRunAt: '2026-11-17T11:45:00.000Z',
  lastRun: null, missed: null, ...patch,
});

const action = (patch: Partial<ActionSummary> = {}): ActionSummary => ({
  id: 'a', label: 'A', provider: 'P', runner: 'claude', url: null, schedule: null, stateOf: null, params: [], stateRun: null, ...patch,
});

describe('activité par action', () => {
  it('garde le run fini le plus récent hors suites, et le run en cours démarré plutôt que celui en file', () => {
    const map = activityByAction([
      run({ id: 'q', status: 'EN_COURS', queued: true }),
      run({ id: 'live', status: 'EN_COURS' }),
      run({ id: 'child', status: 'PANNE', parentRunId: 'p' }),
      run({ id: 'last', status: 'PARTIEL', endedAt: '2026-11-20T09:00:00.000Z' }),
      run({ id: 'old', status: 'OK' }),
    ]);
    assert.equal(map.get('a')?.running?.id, 'live');
    assert.deepEqual(map.get('a')?.last, { id: 'last', status: 'PARTIEL', at: '2026-11-20T09:00:00.000Z' });
  });

  it('prend le plus récent du Planificateur et de la liste', () => {
    const activity = { last: { id: 'x', status: 'OK' as const, at: '2026-11-19T10:00:00.000Z' }, running: null };
    const a = action({ planned: planned({ lastRun: { id: 'legacy:1', status: 'PANNE', at: '2026-11-18T10:00:00.000Z', legacy: true } }) });
    assert.equal(lastResultOf(a, activity)?.id, 'x');
    assert.equal(lastResultOf(a, { last: null, running: null })?.id, 'legacy:1');
  });
});

describe('pré-vol', () => {
  const params = [{ name: 'cle', type: 'string', required: true, pattern: '[A-Z]+-[0-9]+' }];
  const base = { params, values: { cle: '' }, running: null, activeCount: 0, planned: null, last: null, now: NOW };

  it('rouge tant que le paramètre obligatoire est vide, puis sur un format faux, vert ensuite', () => {
    const empty = preflight(base);
    assert.equal(empty.find((c) => c.key === 'required')?.state, 'ko');
    assert.equal(preflightReady(empty), false);
    const wrong = preflight({ ...base, values: { cle: 'idt 12' } });
    assert.equal(wrong.find((c) => c.key === 'required')?.state, 'ok');
    assert.equal(wrong.find((c) => c.key === 'format')?.state, 'ko');
    const good = preflight({ ...base, values: { cle: 'IDT-15968' } });
    assert.equal(preflightReady(good), true);
    assert.match(good.find((c) => c.key === 'required')?.text ?? '', /1 sur 1 rempli/);
  });

  it('signale un doublon : run de l’action en cours, passage planifié à moins de 2 h, run récent sans paramètre', () => {
    const running = preflight({ ...base, values: { cle: 'IDT-1' }, running: run({ id: 'live', status: 'EN_COURS' }) });
    assert.deepEqual(running.find((c) => c.key === 'duplicate')?.state, 'ko');
    assert.equal(running.find((c) => c.key === 'duplicate')?.runId, 'live');
    const soon = preflight({ ...base, params: [], values: {}, planned: planned({ nextRunAt: '2026-11-20T14:00:00.000Z' }) });
    assert.equal(soon.find((c) => c.key === 'duplicate')?.state, 'warn');
    const recent = preflight({ ...base, params: [], values: {}, last: { id: 'r', status: 'OK', at: '2026-11-20T12:30:00.000Z' } });
    assert.equal(recent.find((c) => c.key === 'duplicate')?.state, 'warn');
    // Avec paramètres, un run récent n'est pas un doublon (autre ticket, autre besoin).
    const withParams = preflight({ ...base, values: { cle: 'IDT-1' }, last: { id: 'r', status: 'OK', at: '2026-11-20T12:30:00.000Z' } });
    assert.equal(withParams.find((c) => c.key === 'duplicate')?.state, 'ok');
  });

  it('créneau : en file au-delà de la limite', () => {
    const full = preflight({ ...base, params: [], values: {}, activeCount: MAX_SLOTS });
    assert.equal(full.find((c) => c.key === 'slot')?.state, 'warn');
  });
});

describe('action planifiée', () => {
  it('recharge entre deux passages, nulle sans dates', () => {
    const share = recharge(planned(), NOW);
    assert.ok(share !== null && share > 0.4 && share < 0.5);
    assert.equal(recharge(planned({ lastTaskRunAt: null }), NOW), null);
  });

  it('compte à rebours court', () => {
    assert.equal(countdown('2026-11-20T13:12:00.000Z', NOW), '12 min');
    assert.equal(countdown('2026-11-20T18:05:00.000Z', NOW), '5 h 05');
    assert.equal(countdown('2026-11-24T11:45:00.000Z', NOW), '3 j 22 h');
    assert.equal(countdown('2026-11-20T12:00:00.000Z', NOW), 'maintenant');
  });

  it('fenêtre de 15 jours, aujourd’hui en cinquième colonne', () => {
    const frame = mapWindow(NOW);
    assert.equal(frame.days.length, MAP_DAYS);
    assert.equal(frame.days[frame.today]?.getDate(), new Date(NOW).getDate());
    const x = mapPosition(frame, NOW);
    assert.ok(x !== null && x > 26 && x < 34);
    assert.equal(mapPosition(frame, frame.end + 1), null);
  });
});

describe('isLaunchable (#30)', () => {
  it('une action qui reçoit des questions et un déclencheur cloud ne se lancent pas d’un formulaire', () => {
    assert.equal(isLaunchable({ runner: 'claude' }), true);
    assert.equal(isLaunchable({ runner: 'script', questionsOnly: false }), true);
    assert.equal(isLaunchable({ runner: 'claude', questionsOnly: true }), false);
    assert.equal(isLaunchable({ runner: 'cloud-trigger' }), false);
  });
  it('l’action du rôle proposition-notion se lance depuis la page d’un sujet seulement (#38)', () => {
    assert.equal(isLaunchable({ runner: 'claude', providesProposal: true }), false);
    assert.equal(isLaunchable({ runner: 'claude', providesProposal: false }), true);
  });
});

// ---------- #79 : blocs par étape de parcours, filtres, textes écrits ----------

const DAY = 86_400_000;
const NB = ' ';
const ago = (days: number): string => new Date(NOW - days * DAY).toISOString();
const ahead = (days: number): string => new Date(NOW + days * DAY).toISOString();

const view = (patch: Partial<ActionSummary> = {}): ActionSummary => ({ ...action(), ...patch });
const result = (status: LastResult['status'], days: number, id = 'r1'): LastResult => ({ id, status, at: ago(days) });
const idle = (last: LastResult | null = null): ActionActivity => ({ last, running: null });
const stepOf = (id: string, label: string, actionId: string | null) => ({ id, label, actionId });
const journeyOf = (id: string, label: string, steps: ActionsJourney['steps']): ActionsJourney => ({ id, label, provider: 'P', steps });
const activities = (entries: Record<string, LastResult | null>): Map<string, ActionActivity> =>
  new Map(Object.entries(entries).map(([id, last]) => [id, idle(last)]));
const keys = (blocks: ReturnType<typeof actionBlocks>): string[] => blocks.map((block) => block.key);
const ids = (block: { entries: { action: { id: string } }[] } | undefined): string[] => (block?.entries ?? []).map((entry) => entry.action.id);
type BlocksInput = Parameters<typeof actionBlocks>[0];
const input = (patch: Partial<BlocksInput> & Pick<BlocksInput, 'actions'>): BlocksInput => ({
  journeys: [], activity: new Map(), now: NOW, filtering: false, ...patch,
});

describe('défaut récent (#79)', () => {
  it('la fenêtre est de 14 jours', () => {
    assert.equal(RECENT_DEFECT_MS, 14 * DAY);
  });

  it('un dernier résultat en défaut de 13 jours est retenu, de 14 jours pile ou de 15 jours ignoré', () => {
    const a = view();
    assert.deepEqual(recentDefect(a, idle(result('PANNE', 13, 'r9')), NOW), { at: ago(13), reason: 'echec', runId: 'r9' });
    assert.equal(recentDefect(a, idle(result('PANNE', 15)), NOW), null);
    assert.equal(recentDefect(a, idle(result('PANNE', 14)), NOW), null);
  });

  it('PANNE, ECHEC, TIMEOUT, ARRETE et INCONNU sont des défauts ; OK, A_VALIDER, A_REPONDRE et PARTIEL non', () => {
    for (const status of ['PANNE', 'ECHEC', 'TIMEOUT', 'ARRETE', 'INCONNU'] as const) {
      assert.equal(recentDefect(view(), idle(result(status, 1)), NOW)?.reason, 'echec', status);
    }
    for (const status of ['OK', 'A_VALIDER', 'A_REPONDRE', 'PARTIEL'] as const) {
      assert.equal(recentDefect(view(), idle(result(status, 1)), NOW), null, status);
    }
  });

  it('sans résultat, pas de défaut', () => {
    assert.equal(recentDefect(view(), idle(), NOW), null);
  });

  it('un résultat plus récent qui n’est pas un défaut efface le défaut (liste ou Planificateur)', () => {
    const planifie = view({ planned: planned({ lastRun: { id: 'p', status: 'PANNE', at: ago(3), legacy: false } }) });
    assert.equal(recentDefect(planifie, idle(result('OK', 1)), NOW), null);
    // Inversement : un OK plus ancien ne masque pas la panne plus récente.
    assert.equal(recentDefect(planifie, idle(result('OK', 5)), NOW)?.runId, 'p');
  });

  it('un passage manqué de moins de 14 jours est un défaut sans run, de plus de 14 jours non', () => {
    const recent = view({ planned: planned({ missed: { at: ago(2), code: '267011' } }) });
    assert.deepEqual(recentDefect(recent, idle(), NOW), { at: ago(2), reason: 'passage-manque', runId: null });
    const old = view({ planned: planned({ missed: { at: ago(15), code: '267011' } }) });
    assert.equal(recentDefect(old, idle(), NOW), null);
  });

  it('un run fini après le passage manqué l’efface ; un OK plus ancien ne l’efface pas', () => {
    const a = view({ planned: planned({ missed: { at: ago(2), code: '1' } }) });
    assert.equal(recentDefect(a, idle(result('OK', 1)), NOW), null);
    assert.equal(recentDefect(a, idle(result('OK', 4)), NOW)?.reason, 'passage-manque');
  });

  it('entre un échec et un passage manqué, le plus récent l’emporte', () => {
    const a = view({ planned: planned({ missed: { at: ago(5), code: '1' } }) });
    assert.equal(recentDefect(a, idle(result('ECHEC', 2)), NOW)?.reason, 'echec');
    const b = view({ planned: planned({ missed: { at: ago(1), code: '1' } }) });
    assert.equal(recentDefect(b, idle(result('ECHEC', 3)), NOW)?.reason, 'passage-manque');
  });

  it('une date illisible ne donne pas de défaut', () => {
    assert.equal(recentDefect(view(), idle({ id: 'r', status: 'PANNE', at: 'pas une date' }), NOW), null);
  });
});

describe('blocs d’actions (#79)', () => {
  it('ordre : À regarder, Planifiées, un bloc par parcours, À la demande', () => {
    const actions = [
      view({ id: 'cron', label: 'Cron', planned: planned() }),
      view({ id: 'step', label: 'Étape' }),
      view({ id: 'free', label: 'Libre' }),
      view({ id: 'broken', label: 'Cassée' }),
    ];
    const journeys = [journeyOf('j1', 'Parcours un', [stepOf('s1', 'Première', 'step')])];
    const blocks = actionBlocks(input({ actions, journeys, activity: activities({ broken: result('PANNE', 1) }) }));
    assert.deepEqual(keys(blocks), ['a-regarder', 'planifiees', 'parcours:j1', 'a-la-demande']);
    assert.deepEqual(blocks.map((b) => b.kind), ['a-regarder', 'planifiees', 'parcours', 'a-la-demande']);
    assert.equal(blocks[2]?.label, 'Parcours un');
    assert.deepEqual(ids(blocks[3]), ['free', 'broken'], 'À la demande : ni planifiée ni portée par une étape, ordre du registre');
  });

  it('« À regarder » absent sans défaut ; un défaut de plus de 14 jours est ignoré, de 13 jours retenu', () => {
    const actions = [view({ id: 'a', label: 'A' }), view({ id: 'b', label: 'B' })];
    assert.deepEqual(keys(actionBlocks(input({ actions }))), ['a-la-demande']);
    assert.deepEqual(keys(actionBlocks(input({ actions, activity: activities({ a: result('PANNE', 15) }) }))), ['a-la-demande']);
    const blocks = actionBlocks(input({ actions, activity: activities({ a: result('PANNE', 13) }) }));
    assert.deepEqual(keys(blocks), ['a-regarder', 'a-la-demande']);
    assert.equal(blocks[0]?.entries[0]?.defect?.reason, 'echec');
  });

  it('À regarder : défaut le plus récent d’abord, l’action reste aussi à sa place habituelle', () => {
    const actions = [view({ id: 'a', label: 'A' }), view({ id: 'b', label: 'B' }), view({ id: 'c', label: 'C' })];
    const activity = activities({ a: result('PANNE', 5), b: result('ECHEC', 1), c: result('OK', 1) });
    const blocks = actionBlocks(input({ actions, activity }));
    assert.deepEqual(ids(blocks[0]), ['b', 'a']);
    assert.deepEqual(ids(blocks[1]), ['a', 'b', 'c']);
    assert.equal(blocks[1]?.entries[0]?.defect, null, 'le défaut ne se porte que dans À regarder');
  });

  it('A_VALIDER, A_REPONDRE et PARTIEL ne sont pas des défauts ; un OK plus récent efface la panne', () => {
    const actions = [
      view({ id: 'a' }),
      view({ id: 'b' }),
      view({ id: 'c' }),
      view({ id: 'd', planned: planned({ lastRun: { id: 'p', status: 'PANNE', at: ago(3), legacy: false } }) }),
    ];
    const activity = activities({ a: result('A_VALIDER', 1), b: result('A_REPONDRE', 1), c: result('PARTIEL', 1), d: result('OK', 1) });
    assert.equal(keys(actionBlocks(input({ actions, activity }))).includes('a-regarder'), false);
  });

  it('passage manqué : l’action sort dans À regarder avec reason passage-manque', () => {
    const actions = [view({ id: 'cron', label: 'Cron', planned: planned({ missed: { at: ago(2), code: '1' } }) })];
    const blocks = actionBlocks(input({ actions }));
    assert.deepEqual(keys(blocks), ['a-regarder', 'planifiees']);
    assert.equal(blocks[0]?.entries[0]?.defect?.reason, 'passage-manque');
  });

  it('Planifiées : par prochain passage, sans date en dernier, puis par libellé', () => {
    const actions = [
      view({ id: 'late', label: 'Zeta', planned: planned({ nextRunAt: ahead(3) }) }),
      view({ id: 'none2', label: 'Beta', planned: planned({ nextRunAt: null }) }),
      view({ id: 'soon', label: 'Omega', planned: planned({ nextRunAt: ahead(1) }) }),
      view({ id: 'none1', label: 'Alpha', planned: planned({ nextRunAt: null }) }),
      view({ id: 'twin', label: 'Epsilon', planned: planned({ nextRunAt: ahead(1) }) }),
    ];
    const block = actionBlocks(input({ actions })).find((b) => b.kind === 'planifiees');
    assert.deepEqual(ids(block), ['twin', 'soon', 'late', 'none1', 'none2']);
  });

  it('une action planifiée et portée par une étape sort dans les deux blocs, sans puce pour Planifiées', () => {
    const actions = [view({ id: 'a', label: 'A', planned: planned() })];
    const journeys = [journeyOf('j1', 'Évolution', [stepOf('s1', 'Refinement', 'a')])];
    const blocks = actionBlocks(input({ actions, journeys }));
    assert.deepEqual(keys(blocks), ['planifiees', 'parcours:j1']);
    assert.deepEqual(blocks[0]?.entries[0]?.alsoIn, []);
    assert.equal(blocks[0]?.entries[0]?.step, null);
    assert.deepEqual(blocks[1]?.entries[0]?.step, { id: 's1', label: 'Refinement' });
  });

  it('une action portée par deux étapes sort sous chacune avec « aussi dans »', () => {
    const actions = [view({ id: 'a', label: 'A' })];
    const journeys = [
      journeyOf('j1', 'Évolution', [stepOf('s1', 'Refinement', 'a')]),
      journeyOf('j2', 'Bogue', [stepOf('s2', 'Cadrage', 'a')]),
    ];
    const blocks = actionBlocks(input({ actions, journeys }));
    assert.deepEqual(keys(blocks), ['parcours:j1', 'parcours:j2']);
    assert.deepEqual(blocks[0]?.entries[0]?.alsoIn, ['Cadrage, parcours Bogue']);
    assert.deepEqual(blocks[1]?.entries[0]?.alsoIn, ['Refinement, parcours Évolution']);
  });

  it('jalon, action non lançable et questionsOnly : hors des entrées, présents dans la route', () => {
    const actions = [
      view({ id: 'ok', label: 'OK' }),
      view({ id: 'q', label: 'Questions', questionsOnly: true }),
      view({ id: 'cloud', label: 'Cloud', runner: 'cloud-trigger' }),
    ];
    const journeys = [
      journeyOf('j1', 'Parcours', [
        stepOf('s1', 'Cadrer', null),
        stepOf('s2', 'Lancer', 'ok'),
        stepOf('s3', 'Répondre', 'q'),
        stepOf('s4', 'Déclencher', 'cloud'),
      ]),
    ];
    const block = actionBlocks(input({ actions, journeys })).find((b) => b.key === 'parcours:j1');
    assert.deepEqual(ids(block), ['ok']);
    assert.deepEqual(block?.route?.map((stop) => [stop.step.id, stop.kind, stop.entries.length]), [
      ['s1', 'jalon', 0],
      ['s2', 'action', 1],
      ['s3', 'hors-lancement', 0],
      ['s4', 'hors-lancement', 0],
    ]);
    assert.deepEqual(block?.route?.[1]?.entries[0]?.step, { id: 's2', label: 'Lancer' });
  });

  it('une étape dont l’action a quitté le registre devient un jalon dans la route', () => {
    const actions = [view({ id: 'ok' })];
    const journeys = [journeyOf('j1', 'Parcours', [stepOf('s1', 'Perdue', 'disparue'), stepOf('s2', 'Là', 'ok')])];
    const block = actionBlocks(input({ actions, journeys })).find((b) => b.key === 'parcours:j1');
    assert.deepEqual(block?.route?.map((stop) => stop.kind), ['jalon', 'action']);
  });

  it('un parcours sans entrée lançable n’a pas de bloc ; sans action, aucun bloc', () => {
    const actions = [view({ id: 'q', questionsOnly: true })];
    const journeys = [journeyOf('j1', 'Parcours', [stepOf('s1', 'Cadrer', null), stepOf('s2', 'Répondre', 'q')])];
    assert.deepEqual(actionBlocks(input({ actions, journeys })), []);
    assert.deepEqual(actionBlocks(input({ actions: [] })), []);
  });

  it('filtering : ni « À regarder », ni jalons : route vide ; les entrées restent', () => {
    const actions = [view({ id: 'a', label: 'A' }), view({ id: 'b', label: 'B' })];
    const journeys = [journeyOf('j1', 'Parcours', [stepOf('s0', 'Jalon', null), stepOf('s1', 'Première', 'a')])];
    const activity = activities({ a: result('PANNE', 1) });
    const blocks = actionBlocks(input({ actions, journeys, activity, filtering: true }));
    assert.deepEqual(keys(blocks), ['parcours:j1', 'a-la-demande']);
    assert.deepEqual(blocks[0]?.route, []);
    assert.deepEqual(ids(blocks[0]), ['a']);
    const unfiltered = actionBlocks(input({ actions, journeys, activity }));
    assert.deepEqual(keys(unfiltered), ['a-regarder', 'parcours:j1', 'a-la-demande']);
  });

  it('hors filtering, entries est la liste à plat des entrées de la route', () => {
    const actions = [view({ id: 'a' }), view({ id: 'b' }), view({ id: 'q', questionsOnly: true })];
    const journeys = [
      journeyOf('j1', 'Parcours', [stepOf('s1', 'Un', 'a'), stepOf('s2', 'Deux', null), stepOf('s3', 'Trois', 'b'), stepOf('s4', 'Quatre', 'q')]),
    ];
    const block = actionBlocks(input({ actions, journeys })).find((b) => b.key === 'parcours:j1');
    assert.deepEqual(block?.entries, block?.route?.flatMap((stop) => stop.entries));
    assert.deepEqual(ids(block), ['a', 'b']);
  });

  it('seuls les blocs parcours portent une route', () => {
    const blocks = actionBlocks(input({ actions: [view({ id: 'a', planned: planned() })], activity: activities({ a: result('PANNE', 1) }) }));
    for (const block of blocks) assert.equal(block.route, undefined, block.key);
  });
});

describe('filtres de l’écran Actions (#79)', () => {
  const sample = view({ id: 'refine-ticket', label: 'Refinement d’un ticket', provider: 'AgentPO', description: 'Affine un ticket Jira jusqu’au Ready' });

  it('aller-retour de l’URL, valeurs inconnues ignorées', () => {
    const filters = { q: 'refine ticket', provider: 'AgentPO', planned: true };
    assert.deepEqual(parseActionFilters(toActionSearch(filters)), filters);
    assert.deepEqual(parseActionFilters(''), EMPTY_ACTION_FILTERS);
    assert.deepEqual(parseActionFilters('?planned=0&x=1'), EMPTY_ACTION_FILTERS);
    assert.equal(toActionSearch(EMPTY_ACTION_FILTERS), '');
    assert.equal(toActionSearch({ q: 'a', provider: 'P', planned: true }), 'q=a&provider=P&planned=1');
  });

  it('un q trop long est coupé à 200 caractères', () => {
    assert.equal(parseActionFilters(`q=${'x'.repeat(500)}`).q.length, 200);
  });

  it('cherche chaque mot dans le libellé, l’id, le fournisseur et la description, sans accents ni casse', () => {
    const match = (q: string): boolean => matchesActionFilters(sample, { ...EMPTY_ACTION_FILTERS, q });
    assert.equal(match(''), true);
    assert.equal(match('REFINEMENT ticket'), true, 'libellé');
    assert.equal(match('refine-ticket'), true, 'id');
    assert.equal(match('agentpo'), true, 'fournisseur');
    assert.equal(match('jira ready'), true, 'description');
    assert.equal(match('affine'), true);
    assert.equal(match('jira introuvable'), false, 'chaque mot doit être trouvé');
    assert.equal(matchesActionFilters(view({ id: 'x', label: 'Équipe' }), { ...EMPTY_ACTION_FILTERS, q: 'equipe' }), true, 'sans accents');
  });

  it('cherche aussi le libellé d’affichage du fournisseur (iZy OS pour AgenticOS)', () => {
    const os = view({ id: 'sys', label: 'Système', provider: 'AgenticOS' });
    assert.equal(matchesActionFilters(os, { ...EMPTY_ACTION_FILTERS, q: 'izy' }), true);
    assert.equal(matchesActionFilters(os, { ...EMPTY_ACTION_FILTERS, q: 'agenticos' }), true);
  });

  it('une action sans description se cherche comme avant (null n’est pas un mot)', () => {
    assert.equal(matchesActionFilters(view({ id: 'a', label: 'Alpha' }), { ...EMPTY_ACTION_FILTERS, q: 'alpha' }), true);
    assert.equal(matchesActionFilters(view({ id: 'a', label: 'Alpha', description: null }), { ...EMPTY_ACTION_FILTERS, q: 'null' }), false);
  });

  it('le fournisseur se compare exactement ; « Planifiées » demande une tâche', () => {
    assert.equal(matchesActionFilters(sample, { ...EMPTY_ACTION_FILTERS, provider: 'AgentPO' }), true);
    assert.equal(matchesActionFilters(sample, { ...EMPTY_ACTION_FILTERS, provider: 'Agent' }), false);
    assert.equal(matchesActionFilters(sample, { ...EMPTY_ACTION_FILTERS, planned: true }), false);
    assert.equal(matchesActionFilters(view({ planned: planned() }), { ...EMPTY_ACTION_FILTERS, planned: true }), true);
  });
});

describe('URL de l’écran Actions : fusion avec les autres clés (#79, revue finale)', () => {
  const none = EMPTY_ACTION_FILTERS;

  it('?sujet= et ?from= survivent au montage (aucun filtre posé : rien à écrire)', () => {
    assert.equal(nextActionUrlSearch('?sujet=x', none), null);
    assert.equal(nextActionUrlSearch('?from=y', none), null);
    assert.equal(nextActionUrlSearch('?sujet=x&from=y', none), null);
    assert.equal(mergeActionSearch('?sujet=x&from=y', none), 'sujet=x&from=y');
  });

  it('un changement de filtre garde les autres clés', () => {
    assert.equal(nextActionUrlSearch('?sujet=x', { ...none, q: 'audit' }), '?sujet=x&q=audit');
    assert.equal(nextActionUrlSearch('?from=y', { q: 'a', provider: 'AgentPO', planned: true }), '?from=y&q=a&provider=AgentPO&planned=1');
    assert.equal(nextActionUrlSearch('?q=a&sujet=x', { ...none, q: 'ab' }), '?sujet=x&q=ab');
  });

  it('filtre vidé : ses clés partent, les autres restent', () => {
    assert.equal(nextActionUrlSearch('?q=a&sujet=x', none), '?sujet=x');
    assert.equal(nextActionUrlSearch('?q=a&provider=P&planned=1&from=y', none), '?from=y');
    assert.equal(nextActionUrlSearch('?q=a', none), '');
    assert.equal(nextActionUrlSearch('?planned=1', none), '');
  });

  it('rien d’écrit quand la chaîne obtenue est celle de l’URL (même sous un autre encodage)', () => {
    assert.equal(nextActionUrlSearch('?q=a&sujet=x', { ...none, q: 'a' }), null);
    assert.equal(nextActionUrlSearch('?sujet=x&q=a%20b', { ...none, q: 'a b' }), null);
    assert.equal(nextActionUrlSearch('', none), null);
  });

  it('une clé répétée ou une clé d’action vide ne sont pas perdues, les clés de filtre sont dédoublonnées', () => {
    assert.equal(mergeActionSearch('?q=a&q=b&sujet=x', { ...none, q: 'c' }), 'sujet=x&q=c');
    assert.equal(mergeActionSearch('?sujet=', none), 'sujet=');
  });

  it('URL → filtres : un lien interne vers /actions sans paramètre vide le filtre', () => {
    const filtered = { ...none, q: 'audit' };
    assert.deepEqual(actionFiltersFromUrl('', filtered), none);
    assert.deepEqual(actionFiltersFromUrl('?q=revue&planned=1', none), { q: 'revue', provider: '', planned: true });
    assert.deepEqual(actionFiltersFromUrl('?sujet=x', filtered), none, 'seules les clés de filtre comptent');
  });

  it('URL → filtres : rien à relire quand l’URL dit déjà ce que l’écran montre (espaces du champ comprises)', () => {
    assert.equal(actionFiltersFromUrl('?q=audit&sujet=x', { ...none, q: 'audit' }), null);
    assert.equal(actionFiltersFromUrl('?q=audit', { ...none, q: 'audit  ' }), null, 'le champ garde ses espaces, l’URL non');
    assert.equal(actionFiltersFromUrl('', none), null);
  });
});

describe('textes écrits de l’écran Actions (#79)', () => {
  it('lastPassageText : statut et ancienneté, ou « Jamais lancée »', () => {
    assert.equal(lastPassageText(null, NOW), 'Jamais lancée');
    assert.equal(lastPassageText(result('ECHEC', 3), NOW), `Échec · il y a${NB}3${NB}j`);
    assert.equal(lastPassageText(result('OK', 0.1), NOW), `OK · il y a${NB}2${NB}h`);
    assert.equal(lastPassageText(result('PARTIEL', 0), NOW), 'Partiel · à l’instant');
  });

  it('passMapSummary : nombre de planifiées et prochain passage', () => {
    const actions = [
      view({ id: 'a', planned: planned({ nextRunAt: ahead(3) }) }),
      view({ id: 'b', planned: planned({ nextRunAt: new Date(NOW + 12 * 60_000).toISOString() }) }),
      view({ id: 'c' }),
    ];
    assert.equal(passMapSummary(actions, NOW), `Carte des passages · 2${NB}planifiées, prochain passage dans 12${NB}min`);
    const single = [view({ planned: planned({ nextRunAt: ahead(3) }) })];
    assert.equal(passMapSummary(single, NOW), `Carte des passages · 1${NB}planifiée, prochain passage dans 3${NB}j${NB}0${NB}h`);
  });

  it('passMapSummary : aucune planifiée ; tâche désactivée, date passée ou absente : aucun passage prévu', () => {
    assert.equal(passMapSummary([view()], NOW), 'Carte des passages · aucune planifiée');
    const none = `Carte des passages · 1${NB}planifiée, aucun passage prévu`;
    assert.equal(passMapSummary([view({ planned: planned({ state: 'Disabled', nextRunAt: ahead(1) }) })], NOW), none);
    assert.equal(passMapSummary([view({ planned: planned({ nextRunAt: ago(1) }) })], NOW), none);
    assert.equal(passMapSummary([view({ planned: planned({ nextRunAt: null }) })], NOW), none);
  });
});
