// Client de l'échelle d'autonomie (#44, ADR-0047) : forme de GET /api/autonomy, corps des réglages, nom court d'un outil.
import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { ApiError } from '../web/src/api.ts';
import { fetchAutonomy, grantTool, isAutonomyState, setLevel, setPause, toolShortName } from '../web/src/autonomyApi.ts';

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

const state = {
  readable: true,
  error: null,
  pause: { active: false, at: null },
  actions: {
    'product-spec': {
      niveau: 'automatique', depuis: '2026-12-02T08:05:00.000Z', effectif: true, suspendue: null,
      accords: [{ outil: 'mcp__srv__createJiraIssue', at: null, accorde: false, proposable: true }], streak: 5, gestes30: 2,
    },
  },
  gestesToday: 1,
  activeCount: 1,
};

describe('isAutonomyState', () => {
  it('accepte la forme servie', () => assert.equal(isAutonomyState(state), true));
  it('refuse un niveau inconnu', () => {
    const bad = structuredClone(state);
    (bad.actions['product-spec'] as { niveau: string }).niveau = 'toujours';
    assert.equal(isAutonomyState(bad), false);
  });
  it('refuse une suspension mal formée', () => {
    const bad = structuredClone(state) as unknown as { actions: Record<string, { suspendue: unknown }> };
    bad.actions['product-spec']!.suspendue = { at: 1 };
    assert.equal(isAutonomyState(bad), false);
  });
});

describe('fetchAutonomy', () => {
  it('JSON de mauvaise forme : ApiError 502', async () => {
    globalThis.fetch = (async () => new Response('{"readable":true}', { status: 200 })) as typeof fetch;
    await assert.rejects(fetchAutonomy(), (err: unknown) => err instanceof ApiError && err.status === 502);
  });
  it('statut d’erreur : ApiError du statut et son message', async () => {
    globalThis.fetch = (async () => new Response('{"error":"boum"}', { status: 503 })) as typeof fetch;
    await assert.rejects(fetchAutonomy(), (err: unknown) => err instanceof ApiError && err.status === 503 && err.message === 'boum');
  });
});

describe('réglages', () => {
  const calls: Array<{ url: string; init: RequestInit | undefined }> = [];
  const capture = (): void => {
    calls.length = 0;
    globalThis.fetch = (async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify(state), { status: 200 });
    }) as typeof fetch;
  };
  it('setLevel envoie { niveau } sur l’action, avec l’en-tête du dashboard', async () => {
    capture();
    await setLevel('product-spec', 'automatique');
    assert.equal(calls[0]!.url, '/api/autonomy/product-spec');
    assert.equal(calls[0]!.init?.method, 'POST');
    assert.deepEqual(JSON.parse(String(calls[0]!.init?.body)), { niveau: 'automatique' });
    assert.equal((calls[0]!.init?.headers as Record<string, string>)['X-AgenticOS'], '1');
  });
  it('grantTool envoie { accorder }', async () => {
    capture();
    await grantTool('product-spec', 'mcp__srv__createJiraIssue');
    assert.deepEqual(JSON.parse(String(calls[0]!.init?.body)), { accorder: 'mcp__srv__createJiraIssue' });
  });
  it('setPause envoie { active } sur /api/autonomy/pause', async () => {
    capture();
    await setPause(true);
    assert.equal(calls[0]!.url, '/api/autonomy/pause');
    assert.deepEqual(JSON.parse(String(calls[0]!.init?.body)), { active: true });
  });
});

describe('refus motivé du CLI', () => {
  it('409 cli-refused : la raison s’ajoute au message', async () => {
    globalThis.fetch = (async () => new Response(JSON.stringify({ error: 'réglage refusé', code: 'cli-refused', reason: 'outil absent' }), { status: 409 })) as typeof fetch;
    await assert.rejects(grantTool('spec', 'mcp__srv__x'), (err: unknown) => err instanceof ApiError && err.status === 409 && err.message === 'réglage refusé : outil absent');
  });
});

describe('toolShortName', () => {
  it('garde le nom de l’outil', () => assert.equal(toolShortName('mcp__3a0f__createJiraIssue'), 'createJiraIssue'));
  it('rend tel quel un nom sans serveur', () => assert.equal(toolShortName('Read'), 'Read'));
});

describe('autonomyRelevant : la pastille et le bandeau se relisent sur `autonomy` (#45)', () => {
  it('`autonomy` et les événements de liste : oui ; étapes et persona : non', async () => {
    const { autonomyRelevant } = await import('../web/src/autonomyApi.ts');
    for (const type of ['autonomy', 'hello', 'tick', 'run', 'removed', 'end', 'rescan']) assert.equal(autonomyRelevant({ type } as never), true, type);
    for (const type of ['steps', 'persona']) assert.equal(autonomyRelevant({ type } as never), false, type);
  });
});
