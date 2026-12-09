// Client de l'accord des fournisseurs (#11, ADR-0062) : garde stricte de la liste servie, corps du POST /api/providers,
// et répartition des fournisseurs entre l'encart, la ligne discrète et la tête « Ne plus charger ».
import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { ApiError } from '../web/src/api.ts';
import { decideProvider, isProvidersList, providerGroups, providerSummary, providersRelevant, splitProviderPath, unloadTarget } from '../web/src/providersApi.ts';
import type { ProviderStatus } from '../web/src/providersApi.ts';

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

const DIR = 'C:\\dev\\AgentQA';
const provider = (extra: Partial<ProviderStatus> = {}): ProviderStatus => ({
  name: 'AgentQA',
  dir: DIR,
  manifest: `${DIR}\\.agenticos\\actions.yaml`,
  source: 'decouvert',
  state: 'en-attente',
  actions: [
    { id: 'qa-lot', label: 'Recette d’un lot', allowedTools: ['Read', 'mcp__claude_ai_Atlassian__getJiraIssue'], proposableTools: ['mcp__claude_ai_Atlassian__createJiraIssue'], addDirs: ['C:\\dev\\testci'] },
    { id: 'qa-nr', label: 'Non-régression', allowedTools: ['Read', 'Bash(npm test)'], proposableTools: [], addDirs: [] },
  ],
  ...extra,
});

describe('isProvidersList', () => {
  it('accepte la forme servie, champs facultatifs compris', () => {
    assert.equal(isProvidersList([provider(), provider({ state: 'ecarte', reason: 'nom pris', includesNotRead: true }), provider({ source: 'explicite', state: 'charge' })]), true);
    assert.equal(isProvidersList([]), true);
  });
  it('refuse un état inconnu', () => {
    assert.equal(isProvidersList([provider({ state: 'suspendu' as ProviderStatus['state'] })]), false);
  });
  it('refuse une action sans id', () => {
    const bad = structuredClone(provider()) as unknown as { actions: Array<Record<string, unknown>> };
    delete bad.actions[0]!.id;
    assert.equal(isProvidersList([bad]), false);
  });
  it('refuse une source inconnue, un outil non textuel, une raison non textuelle, un includesNotRead faux', () => {
    assert.equal(isProvidersList([provider({ source: 'cloud' as ProviderStatus['source'] })]), false);
    const tool = structuredClone(provider()) as unknown as { actions: Array<{ allowedTools: unknown[] }> };
    tool.actions[0]!.allowedTools.push(3);
    assert.equal(isProvidersList([tool]), false);
    assert.equal(isProvidersList([{ ...provider(), reason: 1 }]), false);
    assert.equal(isProvidersList([{ ...provider(), includesNotRead: false }]), false);
  });
  it('refuse ce qui n’est pas une liste', () => {
    assert.equal(isProvidersList(undefined), false);
    assert.equal(isProvidersList({ providers: [] }), false);
  });
});

describe('decideProvider', () => {
  const calls: Array<{ url: string; init: RequestInit | undefined }> = [];
  const answer = (status: number, body: unknown): void => {
    calls.length = 0;
    globalThis.fetch = (async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify(body), { status });
    }) as typeof fetch;
  };

  it('poste { dir, decision } sur /api/providers, avec l’en-tête du dashboard, et rend la liste relue', async () => {
    answer(200, { providers: [provider({ state: 'charge' })] });
    const list = await decideProvider(DIR, 'accepter');
    assert.equal(calls[0]!.url, '/api/providers');
    assert.equal(calls[0]!.init?.method, 'POST');
    assert.deepEqual(JSON.parse(String(calls[0]!.init?.body)), { dir: DIR, decision: 'accepter' });
    assert.equal((calls[0]!.init?.headers as Record<string, string>)['X-AgenticOS'], '1');
    assert.equal(list[0]!.state, 'charge');
  });
  it('refuser poste decision: refuser', async () => {
    answer(200, { providers: [] });
    await decideProvider(DIR, 'refuser');
    assert.deepEqual(JSON.parse(String(calls[0]!.init?.body)), { dir: DIR, decision: 'refuser' });
  });
  it('409 du CLI : ApiError qui porte la raison', async () => {
    answer(409, { error: 'refus', code: 'cli-refused', reason: 'Fournisseur impossible : AgentQA est écarté' });
    await assert.rejects(decideProvider(DIR, 'accepter'), (err: unknown) => err instanceof ApiError && err.status === 409 && /écarté/.test(err.message));
  });
  it('réponse de mauvaise forme : ApiError 502', async () => {
    answer(200, { providers: [{ name: 'x' }] });
    await assert.rejects(decideProvider(DIR, 'accepter'), (err: unknown) => err instanceof ApiError && err.status === 502);
  });
});

describe('providerGroups', () => {
  it('en attente, refusés et écartés découverts ; acceptés découverts chargés à part ; l’explicite nulle part', () => {
    const groups = providerGroups([
      provider(),
      provider({ name: 'Refuse', dir: 'C:\\dev\\Refuse', state: 'refuse' }),
      provider({ name: 'AgentPO', dir: 'C:\\dev\\AgentPO', state: 'ecarte', reason: 'nom pris' }),
      provider({ name: 'Charge', dir: 'C:\\dev\\Charge', state: 'charge' }),
      provider({ name: 'Expl', source: 'explicite', state: 'charge' }),
      provider({ name: 'Cassé', dir: 'C:\\dev\\Casse', state: 'invalide', reason: 'YAML invalide' }),
    ]);
    assert.deepEqual(groups.pending.map((p) => p.name), ['AgentQA']);
    assert.deepEqual(groups.refused.map((p) => p.name), ['Refuse']);
    assert.deepEqual(groups.ruledOut.map((p) => p.name), ['AgentPO']);
    assert.deepEqual(groups.accepted.map((p) => p.name), ['Charge']);
  });
  it('liste illisible : rien', () => {
    assert.deepEqual(providerGroups(undefined), { pending: [], refused: [], ruledOut: [], accepted: [] });
    assert.deepEqual(providerGroups([{ name: 1 }]), { pending: [], refused: [], ruledOut: [], accepted: [] });
  });
});

describe('providerSummary', () => {
  it('compte les outils distincts, les outils sur demande et les dossiers en plus', () => {
    assert.deepEqual(providerSummary(provider()), { tools: 3, ask: 1, dirs: 1 });
  });
});

describe('splitProviderPath', () => {
  it('dossier parent, nom du fournisseur en relief, reste du manifeste', () => {
    assert.deepEqual(splitProviderPath(DIR, `${DIR}\\.agenticos\\actions.yaml`), { head: 'C:\\dev\\', leaf: 'AgentQA', tail: '\\.agenticos\\actions.yaml' });
  });
  it('manifeste hors du dossier : tout en un', () => {
    assert.deepEqual(splitProviderPath(DIR, 'D:\\autre\\actions.yaml'), { head: '', leaf: '', tail: 'D:\\autre\\actions.yaml' });
  });
});

describe('providersRelevant', () => {
  it('relit sur providers et rescan, pas sur steps', () => {
    assert.equal(providersRelevant({ type: 'providers' }), true);
    assert.equal(providersRelevant({ type: 'rescan' }), true);
    assert.equal(providersRelevant({ type: 'steps', msg: { id: 'x', steps: [] } as never }), false);
  });
  it('relit sur chaque événement de liste', () => {
    for (const type of ['hello', 'tick', 'run', 'removed', 'end', 'rescan'] as const) {
      assert.equal(providersRelevant({ type } as never), true, type);
    }
    assert.equal(providersRelevant({ type: 'persona' }), false);
  });
});

describe('unloadTarget', () => {
  const accepted = provider({ state: 'charge' });
  const actions = [{ id: 'qa-lot', provider: 'AgentQA' }, { id: 'po-a', provider: 'AgentPO' }];
  it('filtre sur le nom d’un découvert accepté : ce fournisseur', () => {
    assert.equal(unloadTarget([accepted], actions, 'AgentQA'), accepted);
  });
  it('filtre sur le libellé de ses actions, nom différent : retrouvé par les ids déclarés', () => {
    const renamed = provider({ state: 'charge', name: 'qa-interne' });
    assert.equal(unloadTarget([renamed], [{ id: 'qa-lot', provider: 'AgentQA' }], 'AgentQA'), renamed);
  });
  it('absent : aucun filtre, filtre sur un autre fournisseur, explicite, en attente ou liste invalide', () => {
    assert.equal(unloadTarget([accepted], actions, ''), null);
    assert.equal(unloadTarget([accepted], actions, 'AgentPO'), null);
    assert.equal(unloadTarget([provider({ source: 'explicite', state: 'charge' })], actions, 'AgentQA'), null);
    assert.equal(unloadTarget([provider()], actions, 'AgentQA'), null);
    assert.equal(unloadTarget(undefined, actions, 'AgentQA'), null);
    assert.equal(unloadTarget('pas une liste', actions, 'AgentQA'), null);
  });
});
