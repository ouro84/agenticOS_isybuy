// Accord des fournisseurs côté serveur (#11, lot 5) : GET /api/actions rend `providers`, POST /api/providers lance
// `agenticos fournisseur` avec le dossier de l'instantané, santé `fournisseurs`, évènement SSE `providers`.

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, beforeEach, describe, it } from 'node:test';
import { createApp, staticRegistry } from '../src/server/app.ts';
import type { IndexReader, RegistryView } from '../src/server/app.ts';
import { cliArgs, PROVIDER_REFUSAL, translateCliExit } from '../src/server/launcher.ts';
import type { LaunchRequest, LaunchResult, Launcher } from '../src/server/launcher.ts';
import { providersFileProbe } from '../src/server/autonomy.ts';
import { MarksStore } from '../src/server/marks.ts';
import { SearchIndex } from '../src/server/search.ts';
import { FEDERATION_PREFIX } from '../src/federation/command.ts';
import type { ProviderStatus } from '../src/contract/providers.ts';

const HOST = { host: '127.0.0.1:1' };
const POST_HEADERS = { ...HOST, 'content-type': 'application/json', 'x-agenticos': '1' };

describe('contrat du lancement `fournisseur`', () => {
  it('PROVIDER_REFUSAL est le préfixe du CLI', () => assert.equal(PROVIDER_REFUSAL, FEDERATION_PREFIX));
  it('arguments : décision, registre, dossier', () => {
    assert.deepEqual(cliArgs({ command: 'provider', decision: 'accepter', dir: 'D', registryFile: 'r.yaml' }, 'cli.ts'),
      ['cli.ts', 'fournisseur', 'accepter', '--registry', 'r.yaml', '--dossier', 'D']);
  });
  it('code 2 préfixé → 409 cli-refused ; code 0 → ok', () => {
    const base = { signal: null, stdout: '', timedOut: false, spawnError: null };
    assert.deepEqual(translateCliExit({ ...base, code: 2, stderr: 'Fournisseur impossible : inconnu\n' }, 'provider'),
      { ok: false, status: 409, error: 'accord refusé', code: 'cli-refused', reason: 'inconnu' });
    assert.deepEqual(translateCliExit({ ...base, code: 0, stderr: '' }, 'provider'), { ok: true, id: 'fournisseur' });
  });
});

describe('routes /api/providers', () => {
  let root: string;
  let registryFile: string;
  let providerDir: string;
  let calls: LaunchRequest[];
  let launcher: Launcher;
  let savedState: string | undefined;

  before(() => {
    root = mkdtempSync(path.join(tmpdir(), 'agenticos-federation-route-'));
    registryFile = path.join(root, 'actions.yaml');
    writeFileSync(registryFile, 'provider: Test\nactions: []\n', 'utf8');
    providerDir = path.join(root, 'Prov', 'Dir');
    savedState = process.env.AGENTICOS_STATE_DIR;
    process.env.AGENTICOS_STATE_DIR = root;
  });
  after(() => {
    if (savedState === undefined) delete process.env.AGENTICOS_STATE_DIR; else process.env.AGENTICOS_STATE_DIR = savedState;
    rmSync(root, { recursive: true, force: true });
  });
  beforeEach(() => {
    calls = [];
    launcher = async (request) => { calls.push(request); return { ok: true, id: 'fournisseur' } as LaunchResult; };
    rmSync(path.join(root, 'fournisseurs.json'), { force: true });
  });

  const provider = (over: Partial<ProviderStatus> = {}): ProviderStatus => ({
    name: 'p', dir: providerDir, manifest: path.join(providerDir, '.agenticos', 'actions.yaml'), source: 'decouvert', state: 'en-attente', actions: [], ...over,
  });
  const makeApp = (providers: ProviderStatus[] = [provider()], events?: unknown) => {
    const base = staticRegistry({ actions: [], journeys: [] })();
    const view: RegistryView = { ...base, registry: { ...base.registry, providers } };
    const index = { list: () => [], get: () => undefined, report: () => null, errors: () => [], epoch: 1, startedAt: 0 } as unknown as IndexReader;
    return createApp({
      index, marks: new MarksStore({ index: { get: () => undefined, setMarks: () => {} } }), search: new SearchIndex(), distDir: root, getPort: () => 1,
      registry: () => view, registryFile, launch: (request) => launcher(request),
      ...(events ? { events: () => events as import('../src/server/events.ts').EventHub } : {}),
    });
  };
  const post = async (app: ReturnType<typeof makeApp>, body: unknown) => {
    const res = await app.request('/api/providers', { method: 'POST', headers: POST_HEADERS, body: typeof body === 'string' ? body : JSON.stringify(body) });
    return { status: res.status, json: (await res.json()) as any };
  };

  it('GET /api/actions contient providers', async () => {
    const body = (await (await makeApp().request('/api/actions', { headers: HOST })).json()) as any;
    assert.equal(body.providers.length, 1);
    assert.equal(body.providers[0].state, 'en-attente');
    assert.equal(body.providers[0].dir, providerDir);
  });

  it('le launcher reçoit le dir de l’instantané, pas la chaîne du corps (casse, barres)', async () => {
    const variant = providerDir.toLowerCase().replace(/\\/g, '/');
    assert.notEqual(variant, providerDir);
    const res = await post(makeApp(), { dir: variant, decision: 'accepter' });
    assert.equal(res.status, 200, JSON.stringify(res.json));
    assert.deepEqual(calls, [{ command: 'provider', decision: 'accepter', dir: providerDir, registryFile }]);
    assert.ok(Array.isArray(res.json.providers));
  });

  it('dossier hors découverte (ou fournisseur explicite) : 404 sans lancement', async () => {
    assert.equal((await post(makeApp(), { dir: path.join(root, 'ailleurs'), decision: 'accepter' })).status, 404);
    assert.equal((await post(makeApp([provider({ source: 'explicite', state: 'charge' })]), { dir: providerDir, decision: 'refuser' })).status, 404);
    assert.equal(calls.length, 0);
  });

  it('corps mal formé : 400 sans lancement', async () => {
    assert.equal((await post(makeApp(), { dir: providerDir, decision: 'accepter', extra: 1 })).status, 400);
    assert.equal((await post(makeApp(), { dir: providerDir })).status, 400);
    assert.equal((await post(makeApp(), { dir: providerDir, decision: 'oui' })).status, 400);
    assert.equal((await post(makeApp(), { dir: '', decision: 'accepter' })).status, 400);
    assert.equal((await post(makeApp(), 'pas du json')).status, 400);
    assert.equal(calls.length, 0);
  });

  it('refus du CLI avec préfixe : 409 cli-refused', async () => {
    launcher = async () => ({ ok: false, status: 409, error: 'accord refusé', code: 'cli-refused', reason: 'nom changé' });
    const res = await post(makeApp(), { dir: providerDir, decision: 'accepter' });
    assert.equal(res.status, 409);
    assert.equal(res.json.code, 'cli-refused');
    assert.equal(res.json.reason, 'nom changé');
  });

  it('un accord réussi diffuse `providers` ; un refus ne diffuse rien', async () => {
    let notified = 0;
    const app = makeApp([provider()], { notifyProviders: () => { notified += 1; } });
    assert.equal((await post(app, { dir: providerDir, decision: 'refuser' })).status, 200);
    assert.equal(notified, 1);
    launcher = async () => ({ ok: false, status: 409, error: 'x' });
    assert.equal((await post(app, { dir: providerDir, decision: 'refuser' })).status, 409);
    assert.equal(notified, 1);
  });

  it('écriture sans en-tête du dashboard refusée', async () => {
    const res = await makeApp().request('/api/providers', { method: 'POST', headers: { ...HOST, 'content-type': 'application/json' }, body: JSON.stringify({ dir: providerDir, decision: 'accepter' }) });
    assert.notEqual(res.status, 200);
    assert.equal(calls.length, 0);
  });

  it('fournisseurs.json illisible : erreur `fournisseurs` dans /api/health', async () => {
    writeFileSync(path.join(root, 'fournisseurs.json'), '{ pas du json', 'utf8');
    const health = (await (await makeApp().request('/api/health', { headers: HOST })).json()) as any;
    assert.ok(health.errors.some((e: { id: string }) => e.id === 'fournisseurs'), JSON.stringify(health.errors));
  });

  it('sonde du fichier d’accords : vrai quand il change', () => {
    const probe = providersFileProbe();
    assert.equal(probe(), false);
    writeFileSync(path.join(root, 'fournisseurs.json'), '{"schemaVersion":1,"providers":[]}', 'utf8');
    assert.equal(probe(), true);
    assert.equal(probe(), false);
  });
});
