/// <reference lib="dom" />
// Ces tests importent du code de web/src, écrit pour le navigateur : la directive donne au `tsc` racine les types DOM.
// État d'iZy (M4, lot G) : mine et anneau selon la table du plan M4 (section 1, priorités et règle D11), puis la file
// de la bulle (priorités, cadence d'ambiance, fusion en lot, palette ouverte, niveau des bulles).

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { InboxGroup, InboxItem, RunStatus, RunSummary } from '../web/src/api.ts';
import {
  activityOf, allowedAt, AMBIANCE_GAP_MS, bubbleDuration, deriveIzy, dismissLine, emptyQueue, finishEvent, HOLD_MAX_MS,
  IDLE_GAP_MS, nextDeadline, offerLine, OFFLINE_AFTER_MS, priorityOf, PRIORITY, recentFinishes, releaseLine, silenceQueue,
} from '../web/src/izy/state.ts';
import type { BubbleLine, BubbleQueue, IzyInput, PersonaEvent } from '../web/src/izy/state.ts';

const T0 = new Date(2026, 10, 17, 9, 0, 0).getTime();
const H = 3_600_000;
const iso = (ms: number): string => new Date(ms).toISOString();

function run(id: string, over: Partial<RunSummary> = {}): RunSummary {
  return {
    id, legacy: false, actionId: 'a', label: 'Agent', provider: 'AgentPO', runner: 'claude', status: 'EN_COURS', cause: null,
    createdAt: iso(T0 - 60_000), startedAt: iso(T0 - 60_000), endedAt: null, durationMs: null, costUsd: null, sessionId: null,
    parentRunId: null, readAt: null, hasTranscript: true, outputsCount: 0, queued: false, queuePosition: null, stopRequestedAt: null,
    ...over,
  };
}

const item = (id: string, status: RunStatus, group: InboxGroup, endedAt: number, over: Partial<InboxItem> = {}): InboxItem => ({
  ...run(id, { status, endedAt: iso(endedAt) }),
  group,
  ...over,
});

function input(over: Partial<IzyInput> = {}): IzyInput {
  return { now: T0, link: 'open', offlineSince: null, inbox: { total: 1, items: [item('ok1', 'OK', 'ok', T0 - H)] }, running: [], panneHeures: 24, ...over };
}

describe('mine d’iZy', () => {
  it('neutre par défaut, concentre dès qu’un run démarré tourne', () => {
    assert.equal(deriveIzy(input()).expression, 'neutre');
    assert.equal(deriveIzy(input({ running: [run('r1')] })).expression, 'concentre');
  });

  it('un run en file seul ne rend pas iZy concentré, mais garde son arc en pointillés', () => {
    const view = deriveIzy(input({ running: [run('q1', { queued: true, queuePosition: 1 })] }));
    assert.equal(view.expression, 'neutre');
    assert.deepEqual(view.activity, { active: 0, queued: 1 });
  });

  it('content quand la boîte est vide et que rien ne tourne', () => {
    assert.equal(deriveIzy(input({ inbox: { total: 0, items: [] } })).expression, 'content');
    const queued = deriveIzy(input({ inbox: { total: 0, items: [] }, running: [run('q1', { queued: true, queuePosition: 1 })] }));
    assert.equal(queued.expression, 'content', 'un run en file seul ne met pas iZy au travail');
  });

  it('boîte vide et un run actif : concentre (si un run tourne, iZy est au travail)', () => {
    const view = deriveIzy(input({ inbox: { total: 0, items: [] }, running: [run('r1'), run('r2')] }));
    assert.equal(view.expression, 'concentre');
    assert.deepEqual(view.activity, { active: 2, queued: 0 }, 'l’anneau reste visible quelle que soit la mine');
  });

  it('à valider et panne récente passent avant un run actif', () => {
    const running = [run('r1')];
    const pending = deriveIzy(input({ inbox: { total: 1, items: [item('v1', 'A_VALIDER', 'a-valider', T0 - H)] }, running }));
    assert.equal(pending.expression, 'a_valider');
    const failed = deriveIzy(input({ inbox: { total: 1, items: [item('p1', 'PANNE', 'echecs', T0 - H)] }, running }));
    assert.equal(failed.expression, 'panne');
  });

  it('un item du groupe a-repondre rend l’état a_valider, marque bulle d’A_REPONDRE', () => {
    const view = deriveIzy(input({ inbox: { total: 1, items: [item('q1', 'A_REPONDRE', 'a-repondre', T0 - H)] } }));
    assert.equal(view.expression, 'a_valider');
    assert.equal(view.mark, 'A_REPONDRE');
  });

  it('questions et propositions ensemble : la marque des questions l’emporte', () => {
    const items = [item('v1', 'A_VALIDER', 'a-valider', T0 - 2 * H), item('q1', 'A_REPONDRE', 'a-repondre', T0 - H)];
    assert.equal(deriveIzy(input({ inbox: { total: 2, items } })).mark, 'A_REPONDRE');
  });

  it('a_valider avec sa marque losange', () => {
    const view = deriveIzy(input({ inbox: { total: 2, items: [item('v1', 'A_VALIDER', 'a-valider', T0 - 3 * H), item('o', 'OK', 'ok', T0)] } }));
    assert.equal(view.expression, 'a_valider');
    assert.equal(view.mark, 'A_VALIDER');
  });

  it('panne récente non lue l’emporte sur à valider ; triangle pour PANNE, croix pour ECHEC et TIMEOUT', () => {
    const items = [item('v1', 'A_VALIDER', 'a-valider', T0 - H), item('p1', 'PANNE', 'echecs', T0 - 2 * H)];
    const view = deriveIzy(input({ inbox: { total: 2, items } }));
    assert.equal(view.expression, 'panne');
    assert.equal(view.mark, 'PANNE');
    for (const status of ['ECHEC', 'TIMEOUT'] as const) {
      assert.equal(deriveIzy(input({ inbox: { total: 1, items: [item('e', status, 'echecs', T0 - H)] } })).mark, 'ECHEC');
    }
    const unknown = deriveIzy(input({ inbox: { total: 1, items: [item('i', 'INCONNU', 'echecs', T0 - H)] } }));
    assert.deepEqual([unknown.expression, unknown.mark], ['panne', 'INCONNU'], 'la boîte range INCONNU dans les échecs');
  });

  it('la marque suit la panne la plus récente', () => {
    const items = [item('p1', 'PANNE', 'echecs', T0 - 5 * H), item('e1', 'ECHEC', 'echecs', T0 - H)];
    assert.equal(deriveIzy(input({ inbox: { total: 2, items } })).mark, 'ECHEC');
  });

  it('D11 : une panne de plus de panne_heures, lue, ou héritée ne change pas la mine', () => {
    const old = item('p-old', 'PANNE', 'echecs', T0 - 25 * H);
    const read = item('p-read', 'PANNE', 'echecs', T0 - H, { readAt: iso(T0) });
    const legacy = item('p-leg', 'ECHEC', 'echecs', T0 - H, { legacy: true });
    assert.equal(deriveIzy(input({ inbox: { total: 3, items: [old, read, legacy] } })).expression, 'neutre');
    assert.equal(deriveIzy(input({ inbox: { total: 1, items: [old] }, panneHeures: 48 })).expression, 'panne', 'réglage respecté');
  });

  it('hors_ligne seulement après 5 s de coupure, et avant tout le reste', () => {
    const items = [item('p1', 'PANNE', 'echecs', T0 - H)];
    const early = input({ link: 'offline', offlineSince: T0 - OFFLINE_AFTER_MS + 1, inbox: { total: 1, items } });
    assert.equal(deriveIzy(early).expression, 'panne');
    const late = { ...early, offlineSince: T0 - OFFLINE_AFTER_MS };
    const view = deriveIzy(late);
    assert.equal(view.expression, 'hors_ligne');
    assert.equal(view.mark, undefined);
  });

  it('boîte non chargée : ni content ni panne', () => {
    assert.equal(deriveIzy(input({ inbox: null })).expression, 'neutre');
  });

  it('activité : runs finis ignorés', () => {
    assert.deepEqual(activityOf([run('a'), run('b', { queued: true }), run('c', { status: 'OK' })]), { active: 1, queued: 1 });
  });

  it('nextDeadline : fin des 5 s de coupure, sortie de la fenêtre de panne', () => {
    assert.equal(nextDeadline(input({ link: 'offline', offlineSince: T0 - 1000 })), T0 + 4000);
    const ended = T0 - 2 * H;
    assert.equal(nextDeadline(input({ inbox: { total: 1, items: [item('p', 'PANNE', 'echecs', ended)] } })), ended + 24 * H);
    assert.equal(nextDeadline(input()), null);
  });
});

describe('événements des fins de run', () => {
  it('table statut → réplique', () => {
    const table: Array<[RunStatus, PersonaEvent | null]> = [
      ['OK', 'run_ok'], ['PARTIEL', 'run_partiel'], ['PANNE', 'run_panne'], ['ECHEC', 'run_echec'], ['TIMEOUT', 'run_echec'],
      ['A_VALIDER', 'run_a_valider'], ['A_REPONDRE', 'run_a_repondre'], ['INCONNU', 'run_inconnu'], ['ARRETE', 'run_arrete'], ['EN_COURS', null],
    ];
    for (const [status, event] of table) assert.equal(finishEvent(status), event, status);
  });

  it('priorités : panne > à valider > fin > lien > ambiance ; un lot prend celle de sa fin la plus grave', () => {
    assert.equal(priorityOf('run_panne'), PRIORITY.failure);
    assert.equal(priorityOf('run_a_valider'), PRIORITY.decision);
    assert.equal(priorityOf('run_ok'), PRIORITY.finish);
    assert.equal(priorityOf('lien_coupe'), PRIORITY.link);
    assert.equal(priorityOf('inactivite'), PRIORITY.ambiance);
    assert.equal(priorityOf('lot_termine', ['OK', 'ECHEC']), PRIORITY.failure);
    assert.equal(priorityOf('lot_termine', ['OK', 'A_VALIDER']), PRIORITY.decision);
    assert.equal(priorityOf('lot_termine', ['A_REPONDRE']), PRIORITY.decision);
    assert.equal(priorityOf('run_a_valider', ['A_REPONDRE']), PRIORITY.decision);
    assert.equal(priorityOf('run_a_repondre'), PRIORITY.decision);
    assert.equal(allowedAt('importantes', 'run_a_repondre'), true);
  });

  it('niveau des bulles', () => {
    assert.equal(allowedAt('toutes', 'run_ok'), true);
    assert.equal(allowedAt('importantes', 'run_ok'), false);
    assert.equal(allowedAt('importantes', 'run_arrete'), false);
    assert.equal(allowedAt('importantes', 'run_partiel'), true);
    assert.equal(allowedAt('importantes', 'cr_oublie'), true);
    assert.equal(allowedAt('importantes', 'lien_coupe'), true);
    assert.equal(allowedAt('importantes', 'lien_retabli'), false);
    assert.equal(allowedAt('importantes', 'lot_termine', ['OK', 'OK']), false);
    assert.equal(allowedAt('importantes', 'lot_termine', ['OK', 'PANNE']), true);
    assert.equal(allowedAt('aucune', 'run_panne'), false);
  });

  it('durée : 4 s + 60 ms par caractère, entre 5 et 12 s', () => {
    assert.equal(bubbleDuration('court'), 5_000);
    assert.equal(bubbleDuration('x'.repeat(50)), 7_000);
    assert.equal(bubbleDuration('x'.repeat(280)), 12_000);
  });

  it('fins récentes : fenêtre de 10 s', () => {
    const list = [{ at: T0 - 11_000, status: 'OK' as const, runId: 'a' }, { at: T0 - 3_000, status: 'PANNE' as const, runId: 'b' }];
    assert.deepEqual(recentFinishes(list, T0).map((f) => f.runId), ['b']);
  });
});

let nextId = 1;
function line(event: PersonaEvent, at = T0, over: Partial<BubbleLine> = {}): BubbleLine {
  return { id: nextId++, event, text: event, priority: priorityOf(event), at, runId: null, toInbox: false, finish: event.startsWith('run_') || event === 'lot_termine', ...over };
}

describe('file de la bulle', () => {
  it('une affichée, une en attente ; la fermeture fait passer l’attente', () => {
    let q: BubbleQueue = emptyQueue();
    q = offerLine(q, line('run_ok'), T0);
    q = offerLine(q, line('run_lance'), T0 + 1);
    assert.equal(q.shown?.event, 'run_ok');
    assert.equal(q.pending?.event, 'run_lance');
    q = dismissLine(q, T0 + 2);
    assert.equal(q.shown?.event, 'run_lance');
    assert.equal(q.pending, null);
  });

  it('une réplique plus prioritaire remplace celle en attente, pas l’inverse', () => {
    let q = offerLine(emptyQueue(), line('run_lance'), T0);
    q = offerLine(q, line('lien_coupe'), T0);
    q = offerLine(q, line('run_panne'), T0);
    assert.equal(q.pending?.event, 'run_panne');
    q = offerLine(q, line('run_ok'), T0);
    assert.equal(q.pending?.event, 'run_panne');
  });

  it('ambiance : jamais à moins de 2 min d’une autre réplique, ni par-dessus une bulle', () => {
    let q = offerLine(emptyQueue(), line('run_ok'), T0);
    assert.equal(offerLine(q, line('debut_journee'), T0 + 1).pending, null);
    q = dismissLine(q, T0 + 5_000);
    assert.equal(offerLine(q, line('cr_oublie'), T0 + AMBIANCE_GAP_MS - 1).shown, null);
    assert.equal(offerLine(q, line('cr_oublie'), T0 + AMBIANCE_GAP_MS).shown?.event, 'cr_oublie');
  });

  it('inactivite au plus toutes les 3 h', () => {
    let q = offerLine(emptyQueue(), line('inactivite'), T0);
    q = dismissLine(q, T0 + 5_000);
    assert.equal(offerLine(q, line('inactivite'), T0 + 2 * H).shown, null);
    assert.equal(offerLine(q, line('inactivite'), T0 + IDLE_GAP_MS).shown?.event, 'inactivite');
  });

  it('un lot remplace la fin affichée en place (nouvel id : compte à rebours relancé)', () => {
    let q = offerLine(emptyQueue(), line('run_ok'), T0);
    const lot = line('lot_termine', T0 + 3_000, { toInbox: true });
    q = offerLine(q, lot, T0 + 3_000);
    assert.equal(q.shown?.id, lot.id);
    assert.equal(q.pending, null);
  });

  it('un lot remplace la fin en attente quand la bulle montre autre chose', () => {
    let q = offerLine(emptyQueue(), line('lien_coupe'), T0);
    q = offerLine(q, line('run_ok'), T0);
    q = offerLine(q, line('lot_termine', T0 + 1), T0 + 1);
    assert.equal(q.shown?.event, 'lien_coupe');
    assert.equal(q.pending?.event, 'lot_termine');
  });

  it('palette ouverte : la réplique attend, puis passe si elle a moins de 30 s', () => {
    let q = offerLine(emptyQueue(), line('run_ok'), T0, true);
    assert.equal(q.shown, null);
    assert.equal(releaseLine(q, T0 + HOLD_MAX_MS).shown?.event, 'run_ok');
    assert.deepEqual(releaseLine(q, T0 + HOLD_MAX_MS + 1), { ...q, pending: null });
    q = offerLine(emptyQueue(), line('run_ok'), T0);
    q = offerLine(q, line('run_lance'), T0);
    assert.equal(dismissLine(q, T0, true).shown, null, 'fermée pendant la palette : l’attente reste en attente');
  });

  it('silence : tout se tait', () => {
    const q = offerLine(offerLine(emptyQueue(), line('run_ok'), T0), line('run_panne'), T0);
    assert.deepEqual(silenceQueue(q), { ...q, shown: null, pending: null });
  });
});
