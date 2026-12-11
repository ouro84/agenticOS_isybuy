/// <reference lib="dom" />
// Lot de la file « À décider » (#41, D185, D190) : récapitulatif relu, envoi en série, résultat ligne par ligne.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ApiError } from '../web/src/api.ts';
import type { PieceItem, Proposal, RunDetail, RunSummary } from '../web/src/api.ts';
import type { BatchApi, DecideItem, DecideKind } from '../web/src/decideApi.ts';
import { planBatch, runBatch } from '../web/src/decideBatch.ts';
import type { BatchStep } from '../web/src/decideBatch.ts';

function run(id: string): RunSummary {
  return {
    id, actionId: 'a', label: 'A', provider: 'p', runner: 'claude', status: 'OK', cause: null,
    createdAt: '2026-11-20T08:00:00.000Z', startedAt: null, endedAt: null, durationMs: null, costUsd: null,
    sessionId: null, parentRunId: null, readAt: null, hasTranscript: true, outputsCount: 0, queued: false, queuePosition: null,
    stopRequestedAt: null,
  };
}
function item(kind: DecideKind, id: string, over: Partial<DecideItem> = {}): DecideItem {
  return { kind, run: run(id), decideOn: id, waitingSince: '2026-11-20T09:00:00.000Z', subject: null, ...over };
}
const prop = (id: string, over: Partial<NonNullable<DecideItem['proposals']>> = {}) =>
  item('proposition', id, { proposals: { total: 2, grantable: 2, authorizable: true, tools: [], ...over } });

function proposal(n: number, tool: string, grantable = true): Proposal {
  return { n, tool, target: 't', preview: 'p', previewTruncated: false, issue: null, grantable, blockedReason: null, attempted: false };
}
function detail(id: string, items: Proposal[], fingerprint = `fp-${id}`): RunDetail {
  return { ...run(id), proposals: { items, error: null, fingerprint }, marks: { readAt: null }, meta: null, report: null, outputs: [], ancestorOutputs: [], permissionDenials: null };
}

describe('planBatch', () => {
  it('authorize : relit chaque proposition, allow = tous les accordables, expect = empreinte lue', async () => {
    const calls: string[] = [];
    const fetchRun = async (id: string) => {
      calls.push(id);
      return detail(id, [proposal(1, 'mcp__notion__notion-update-page'), proposal(2, 'mcp__notion__notion-create-pages'), proposal(3, 'mcp__jira__editJiraIssue', false), proposal(4, 'mcp__jira__editJiraIssue')]);
    };
    const plan = await planBatch([prop('p1'), prop('p2')], 'authorize', fetchRun);
    assert.deepEqual(calls, ['p1', 'p2']);
    assert.deepEqual(plan.steps.map((s) => ({ id: s.item.run.id, g: s.gesture, allow: s.allow, expect: s.expect })), [
      { id: 'p1', g: 'authorize', allow: [1, 2, 4], expect: 'fp-p1' },
      { id: 'p2', g: 'authorize', allow: [1, 2, 4], expect: 'fp-p2' },
    ]);
  });
  it('groupe les outils par serveur MCP, noms complets, sans doublon', async () => {
    const fetchRun = async (id: string) => detail(id, [proposal(1, 'mcp__notion__notion-update-page'), proposal(2, 'mcp__notion__notion-create-pages'), proposal(3, 'mcp__jira__editJiraIssue'), proposal(4, 'bash')]);
    const plan = await planBatch([prop('p1'), prop('p2')], 'authorize', fetchRun);
    assert.deepEqual([...plan.tools.entries()].sort(), [
      ['autre', ['bash']],
      ['jira', ['mcp__jira__editJiraIssue']],
      ['notion', ['mcp__notion__notion-create-pages', 'mcp__notion__notion-update-page']],
    ]);
  });
  it('une proposition non autorisable, une révision non validable : hors du geste, listées dans outside', async () => {
    const fetchRun = async (id: string) => detail(id, [proposal(1, 'mcp__n__a')]);
    const bad = prop('p0', { authorizable: false });
    const rev = item('revision', 'v0', { validatable: false });
    const plan = await planBatch([bad, prop('p1'), rev, item('revision', 'v1', { validatable: true }), item('recette', 'r1'), item('question', 'q1')], 'authorize', fetchRun);
    assert.deepEqual(plan.steps.map((s) => s.item.run.id), ['p1', 'v1', 'r1']);
    assert.deepEqual(plan.outside.map((i) => i.run.id), ['p0', 'v0', 'q1']);
  });
  it('révision et recette : pas de relecture, un pas chacun', async () => {
    let n = 0;
    const plan = await planBatch([item('revision', 'v1', { validatable: true }), item('recette', 'r1')], 'authorize', async () => { n++; throw new Error('no'); });
    assert.equal(n, 0);
    assert.equal(plan.steps.length, 2);
    assert.equal(plan.steps[0]?.allow, undefined);
    assert.equal(plan.unopened, 0);
  });
  it('refuse : propositions seules, sans relecture ni outils', async () => {
    let n = 0;
    const plan = await planBatch([prop('p1', { authorizable: false }), item('question', 'q1'), item('recette', 'r1')], 'refuse', async () => { n++; throw new Error('no'); });
    assert.equal(n, 0);
    assert.deepEqual(plan.steps.map((s) => [s.item.run.id, s.gesture]), [['p1', 'refuse']]);
    assert.deepEqual(plan.outside.map((i) => i.run.id), ['q1', 'r1']);
    assert.equal(plan.tools.size, 0);
  });
  it('classify : une proposition reste hors du geste', async () => {
    const plan = await planBatch([prop('p1'), item('question', 'q1'), item('recette', 'r1'), item('revision', 'v1', { validatable: false })], 'classify', async () => { throw new Error('no'); });
    assert.deepEqual(plan.steps.map((s) => s.item.run.id), ['q1', 'r1', 'v1']);
    assert.deepEqual(plan.outside.map((i) => i.run.id), ['p1']);
  });
  it('unopened : propositions dont l\'aperçu n\'a pas été ouvert', async () => {
    const fetchRun = async (id: string) => detail(id, [proposal(1, 'mcp__n__a')]);
    const items = [prop('p1'), prop('p2'), prop('p3')];
    assert.equal((await planBatch(items, 'authorize', fetchRun)).unopened, 3);
    assert.equal((await planBatch(items, 'authorize', fetchRun, new Set(['p2']))).unopened, 2);
  });
  it('relecture en échec, ou plus rien d\'accordable : la proposition sort du lot (outside)', async () => {
    const fetchRun = async (id: string) => {
      if (id === 'p1') throw new Error('réseau');
      if (id === 'p2') return detail(id, [proposal(1, 'mcp__n__a', false)]);
      return detail(id, [proposal(1, 'mcp__n__a')]);
    };
    const plan = await planBatch([prop('p1'), prop('p2'), prop('p3')], 'authorize', fetchRun);
    assert.deepEqual(plan.steps.map((s) => s.item.run.id), ['p3']);
    assert.deepEqual(plan.outside, []);
    assert.deepEqual(plan.skipped, [{ id: 'p1', reason: 'unreadable' }, { id: 'p2', reason: 'nothing-grantable' }]);
    assert.equal(plan.unopened, 1);
  });
  it('relit le run affiché d\'une proposition (decideOn = run.id)', async () => {
    const seen: string[] = [];
    await planBatch([prop('p1')], 'authorize', async (id) => { seen.push(id); return detail(id, [proposal(1, 'mcp__n__a')]); });
    assert.deepEqual(seen, ['p1']);
  });
});

type Call = { fn: string; id: string; arg?: unknown; expect?: string };

/** Faux client : compte les appels en vol (le maximum doit rester 1), journalise, échoue selon `fail`. */
function fakeApi(fail: Record<string, unknown> = {}) {
  const calls: Call[] = [];
  let inFlight = 0;
  let maxInFlight = 0;
  const gate = async (c: Call, result: unknown) => {
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    calls.push(c);
    await new Promise((r) => setTimeout(r, 2));
    inFlight--;
    const f = fail[c.id];
    if (f) throw f;
    return result;
  };
  const api: BatchApi = {
    authorize: (id, allow, expect) => gate({ fn: 'authorize', id, arg: allow, expect }, { id: `suite-${id}` }) as Promise<{ id: string }>,
    decide: (id, outcome) => gate({ fn: 'decide', id, arg: outcome }, {}),
    recette: (id, outcome) => gate({ fn: 'recette', id, arg: outcome }, {}),
    brouillon: (id, outcome) => gate({ fn: 'brouillon', id, arg: outcome }, {}),
    pieces: (id, fingerprint, ecarter) => gate({ fn: 'pieces', id, arg: ecarter, expect: fingerprint }, {}),
  };
  return { api, calls, max: () => maxInFlight };
}

describe('brouillon (#46)', () => {
  it('classer : un pas par brouillon, sans relecture ; « autoriser » ne le touche pas', async () => {
    let n = 0;
    const fetchRun = async (): Promise<RunDetail> => { n++; throw new Error('no'); };
    const plan = await planBatch([item('brouillon', 'b1'), item('question', 'q1'), prop('p1')], 'classify', fetchRun);
    assert.deepEqual(plan.steps.map((s) => s.item.run.id), ['b1', 'q1']);
    assert.equal(n, 0);
    assert.deepEqual((await planBatch([item('brouillon', 'b1'), item('recette', 'r1')], 'authorize', fetchRun)).steps.map((s) => s.item.run.id), ['r1']);
    assert.deepEqual((await planBatch([item('brouillon', 'b1')], 'refuse', fetchRun)).steps, []);
  });
  it('classer envoie « classe » par la route brouillon et rend une ligne « classified »', async () => {
    const f = fakeApi();
    const lines = await runBatch([{ item: item('brouillon', 'b1'), gesture: 'classify' }], f.api);
    assert.deepEqual(f.calls, [{ fn: 'brouillon', id: 'b1', arg: 'classe' }]);
    assert.deepEqual(lines, [{ runId: 'b1', outcome: 'classified' }]);
  });
  it('un geste qui ne vaut pas pour un brouillon devient une erreur de ligne, sans appel', async () => {
    const f = fakeApi();
    const lines = await runBatch([{ item: item('brouillon', 'b1'), gesture: 'authorize' }], f.api);
    assert.equal(lines[0]?.outcome, 'error');
    assert.deepEqual(f.calls, []);
  });
});

describe('runBatch', () => {
  it('un appel par run, en série : jamais deux en vol', async () => {
    const f = fakeApi();
    const steps: BatchStep[] = [
      { item: prop('p1'), gesture: 'authorize', allow: [1, 2], expect: 'e1' },
      { item: prop('p2'), gesture: 'refuse' },
      { item: item('recette', 'r1'), gesture: 'authorize' },
      { item: item('question', 'q1'), gesture: 'classify' },
    ];
    const lines = await runBatch(steps, f.api);
    assert.equal(f.max(), 1);
    assert.equal(f.calls.length, 4);
    assert.deepEqual(lines.map((l) => l.runId), ['p1', 'p2', 'r1', 'q1']);
  });
  it('correspondance geste → appel et issue', async () => {
    const f = fakeApi();
    const steps: BatchStep[] = [
      { item: prop('p1'), gesture: 'authorize', allow: [1, 3], expect: 'e1' },
      { item: prop('p2'), gesture: 'refuse' },
      { item: item('revision', 'v1', { decideOn: 'racine', validatable: true }), gesture: 'authorize' },
      { item: item('revision', 'v2', { decideOn: 'racine2' }), gesture: 'classify' },
      { item: item('question', 'q1'), gesture: 'classify' },
      { item: item('recette', 'r1'), gesture: 'authorize' },
      { item: item('recette', 'r2'), gesture: 'classify' },
    ];
    const lines = await runBatch(steps, f.api);
    assert.deepEqual(f.calls, [
      { fn: 'authorize', id: 'p1', arg: [1, 3], expect: 'e1' },
      { fn: 'decide', id: 'p2', arg: 'refused' },
      { fn: 'decide', id: 'racine', arg: 'accepted' },
      { fn: 'decide', id: 'racine2', arg: 'refused' },
      { fn: 'decide', id: 'q1', arg: 'refused' },
      { fn: 'recette', id: 'r1', arg: 'done' },
      { fn: 'recette', id: 'r2', arg: 'classed' },
    ]);
    assert.deepEqual(lines.map((l) => l.outcome), ['started', 'refused', 'validated', 'classified', 'classified', 'done', 'classified']);
    assert.equal(lines[0]?.childRunId, 'suite-p1');
    assert.equal(lines[1]?.childRunId, undefined);
  });
  it('une révision part sur decideOn (la racine), pas sur le run affiché', async () => {
    const f = fakeApi();
    const lines = await runBatch([{ item: item('revision', 'suite', { decideOn: 'racine' }), gesture: 'authorize' }], f.api);
    assert.equal(f.calls[0]?.id, 'racine');
    assert.equal(lines[0]?.runId, 'suite');
  });
  it('une proposition part sur decideOn', async () => {
    const f = fakeApi();
    await runBatch([{ item: prop('p1', {}), gesture: 'refuse' }], f.api);
    assert.equal(f.calls[0]?.id, 'p1');
  });
  it('409 proposals-changed : ligne error avec la raison, les suivantes partent', async () => {
    const f = fakeApi({ p1: new ApiError(409, 'Conflit', null, null, 'Les propositions ont changé depuis l\'affichage.', 'proposals-changed') });
    const lines = await runBatch([
      { item: prop('p1'), gesture: 'authorize', allow: [1], expect: 'old' },
      { item: prop('p2'), gesture: 'authorize', allow: [1], expect: 'e2' },
    ], f.api);
    assert.equal(f.calls.length, 2);
    assert.equal(lines[0]?.outcome, 'error');
    assert.equal(lines[0]?.message, 'Les propositions ont changé depuis l\'affichage.');
    assert.equal(lines[1]?.outcome, 'started');
  });
  it('429 : le lot stoppe, la ligne en cause et les suivantes passent à not-launched', async () => {
    const f = fakeApi({ p2: new ApiError(429, 'Trop de lancements en cours (4). Réessayer dans un instant.') });
    const lines = await runBatch([
      { item: item('recette', 'r0'), gesture: 'authorize' },
      { item: prop('p2'), gesture: 'authorize', allow: [1], expect: 'e' },
      { item: item('recette', 'r1'), gesture: 'authorize' },
      { item: item('question', 'q1'), gesture: 'classify' },
    ], f.api);
    assert.equal(f.calls.length, 2);
    assert.deepEqual(lines.map((l) => l.outcome), ['done', 'not-launched', 'not-launched', 'not-launched']);
    assert.equal(lines[1]?.message, 'Trop de lancements en cours (4). Réessayer dans un instant.');
    assert.deepEqual(lines.map((l) => l.runId), ['r0', 'p2', 'r1', 'q1']);
  });
  it('abandon : les lignes non lancées passent à not-launched', async () => {
    const f = fakeApi();
    const ctl = new AbortController();
    const api: BatchApi = { ...f.api, recette: async (id, o) => { const r = await f.api.recette(id, o); ctl.abort(); return r; } };
    const lines = await runBatch([
      { item: item('recette', 'r0'), gesture: 'authorize' },
      { item: item('recette', 'r1'), gesture: 'authorize' },
      { item: item('question', 'q1'), gesture: 'classify' },
    ], api, ctl.signal);
    assert.equal(f.calls.length, 1);
    assert.deepEqual(lines.map((l) => l.outcome), ['done', 'not-launched', 'not-launched']);
  });
  it('signal déjà abandonné : rien ne part', async () => {
    const f = fakeApi();
    const lines = await runBatch([{ item: item('recette', 'r0'), gesture: 'authorize' }], f.api, AbortSignal.abort());
    assert.equal(f.calls.length, 0);
    assert.deepEqual(lines.map((l) => l.outcome), ['not-launched']);
  });
  it('une erreur quelconque (non ApiError) devient une ligne error', async () => {
    const f = fakeApi({ q1: new Error('boum') });
    const lines = await runBatch([{ item: item('question', 'q1'), gesture: 'classify' }], f.api);
    assert.deepEqual(lines, [{ runId: 'q1', outcome: 'error', message: 'boum' }]);
  });
  it('autorisation sans allow ou sans empreinte : error sans appel', async () => {
    const f = fakeApi();
    const lines = await runBatch([
      { item: prop('p1'), gesture: 'authorize', expect: 'e' },
      { item: prop('p2'), gesture: 'authorize', allow: [1] },
      { item: prop('p3'), gesture: 'authorize', allow: [], expect: 'e' },
    ], f.api);
    assert.equal(f.calls.length, 0);
    assert.deepEqual(lines.map((l) => l.outcome), ['error', 'error', 'error']);
  });
  it('geste qui ne s\'applique pas au type (classer une proposition) : error sans appel', async () => {
    const f = fakeApi();
    const lines = await runBatch([
      { item: prop('p1'), gesture: 'classify' },
      { item: item('question', 'q1'), gesture: 'authorize' },
    ], f.api);
    assert.equal(f.calls.length, 0);
    assert.deepEqual(lines.map((l) => l.outcome), ['error', 'error']);
  });
  it('lot vide : aucune ligne', async () => {
    assert.deepEqual(await runBatch([], fakeApi().api), []);
  });
});

describe('collecte de pièces classée = tout écarter (#77)', () => {
  const piece = (id: string, state: PieceItem['state'] = 'a-trancher'): PieceItem => ({
    id, subject: { id: 's1', title: 'Sujet' }, title: 'T', url: 'https://x.example/' + id, source: 'SharePoint', reason: null, state,
  });
  const withPieces = (id: string, items: PieceItem[], fingerprint = 'fp-' + id): RunDetail => ({
    ...run(id), pieces: { fingerprint, items, pending: { pieces: items.length, subjects: 1 }, error: null },
    marks: { readAt: null }, meta: null, report: null, outputs: [], ancestorOutputs: [], permissionDenials: null,
  });
  const collecte = (id: string) => item('pieces', id, { pieces: { total: 2, subjects: 1 } });

  it('planBatch relit le run : empreinte et seules les pièces à trancher', async () => {
    const plan = await planBatch([collecte('c1')], 'classify', async (id) => withPieces(id, [piece('a'), piece('b', 'ajoutee'), piece('c')]));
    assert.deepEqual(plan.steps.map((s) => s.pieces), [{ fingerprint: 'fp-c1', ids: ['a', 'c'] }]);
    assert.deepEqual(plan.outside, []);
  });
  it('relecture en échec ou plus rien à trancher : la collecte sort du lot', async () => {
    const fetchRun = async (id: string) => {
      if (id === 'c1') throw new Error('réseau');
      return withPieces(id, [piece('a', 'ecartee')]);
    };
    const plan = await planBatch([collecte('c1'), collecte('c2')], 'classify', fetchRun);
    assert.deepEqual(plan.steps, []);
    assert.deepEqual(plan.skipped, [{ id: 'c1', reason: 'unreadable' }, { id: 'c2', reason: 'nothing-to-decide' }]);
  });
  it('ni autoriser ni refuser ne touchent une collecte', async () => {
    for (const gesture of ['authorize', 'refuse'] as const) {
      const plan = await planBatch([collecte('c1')], gesture, async () => { throw new Error('no'); });
      assert.deepEqual(plan.steps, []);
      assert.deepEqual(plan.outside.map((i) => i.run.id), ['c1']);
    }
  });
  it('runBatch : un appel par collecte, joindre vide (écarter tout), issue « discarded » non annulable', async () => {
    const f = fakeApi();
    const lines = await runBatch([{ item: collecte('c1'), gesture: 'classify', pieces: { fingerprint: 'fp', ids: ['a', 'c'] } }], f.api);
    assert.deepEqual(f.calls, [{ fn: 'pieces', id: 'c1', arg: ['a', 'c'], expect: 'fp' }]);
    assert.deepEqual(lines.map((l) => l.outcome), ['discarded']);
  });
  it('409 pieces-changed : ligne error avec la raison du serveur', async () => {
    const f = fakeApi({ c1: new ApiError(409, 'les pièces ont changé', null, null, null, 'pieces-changed') });
    const lines = await runBatch([{ item: collecte('c1'), gesture: 'classify', pieces: { fingerprint: 'old', ids: ['a'] } }], f.api);
    assert.equal(lines[0]?.outcome, 'error');
    assert.equal(lines[0]?.message, 'les pièces ont changé');
  });
  it('un pas sans empreinte ni ids ne part pas', async () => {
    const f = fakeApi();
    const lines = await runBatch([{ item: collecte('c1'), gesture: 'classify' }], f.api);
    assert.equal(f.calls.length, 0);
    assert.equal(lines[0]?.outcome, 'error');
  });
});
