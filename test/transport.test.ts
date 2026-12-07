/// <reference lib="dom" />
// Transport HTTP du front (#199, W2) : contrat d'erreur, garde `X-AgenticOS`, panne réseau contre abandon, garde de forme.
// `fetch` est injecté : aucun test ne remplace le global.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ApiError, createTransport, messageOnlyReader, readApiError, UNREACHABLE } from '../web/src/transport.ts';

interface Call {
  url: string;
  init: RequestInit;
}

function fake(respond: (call: Call) => Response | Promise<Response>): { fetch: typeof fetch; calls: Call[] } {
  const calls: Call[] = [];
  const f = (async (url: string | URL | Request, init?: RequestInit) => {
    const call = { url: String(url), init: init ?? {} };
    calls.push(call);
    return respond(call);
  }) as typeof fetch;
  return { fetch: f, calls };
}

const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status });
const headersOf = (call: Call): Record<string, string> => call.init.headers as Record<string, string>;

async function failing<T>(promise: Promise<T>): Promise<unknown> {
  try {
    await promise;
  } catch (err) {
    return err;
  }
  assert.fail('une erreur était attendue');
}

describe('transport : requête', () => {
  it('GET : Accept seul, ni méthode, ni garde, ni corps', async () => {
    const { fetch, calls } = fake(() => json({ ok: 1 }));
    const t = createTransport({ fetch });
    assert.deepEqual(await t.json('GET', '/api/x'), { ok: 1 });
    assert.equal(calls[0]!.init.method, undefined);
    assert.deepEqual(headersOf(calls[0]!), { Accept: 'application/json' });
    assert.equal(calls[0]!.init.body, undefined);
  });

  it('écriture avec corps : garde X-AgenticOS et Content-Type', async () => {
    const { fetch, calls } = fake(() => json({ id: 'r1' }));
    const t = createTransport({ fetch });
    await t.request('PUT', '/api/x', { body: { a: 1 } });
    assert.equal(calls[0]!.init.method, 'PUT');
    assert.deepEqual(headersOf(calls[0]!), { Accept: 'application/json', 'X-AgenticOS': '1', 'Content-Type': 'application/json' });
    assert.equal(calls[0]!.init.body, '{"a":1}');
  });

  it('écriture sans corps : garde, mais ni Content-Type ni corps', async () => {
    const { fetch, calls } = fake(() => json({}));
    const t = createTransport({ fetch });
    await t.request('DELETE', '/api/x');
    assert.equal(calls[0]!.init.method, 'DELETE');
    assert.deepEqual(headersOf(calls[0]!), { Accept: 'application/json', 'X-AgenticOS': '1' });
    assert.equal(calls[0]!.init.body, undefined);
  });

  it('accept: false retire Accept ; le signal est transmis', async () => {
    const { fetch, calls } = fake(() => new Response('texte'));
    const ctl = new AbortController();
    const t = createTransport({ fetch });
    await t.request('GET', '/api/t', { accept: false, signal: ctl.signal });
    assert.deepEqual(headersOf(calls[0]!), {});
    assert.equal(calls[0]!.init.signal, ctl.signal);
  });
});

describe('transport : pannes', () => {
  it('panne réseau : ApiError status 0 avec le message en clair', async () => {
    const t = createTransport({ fetch: (async () => { throw new TypeError('Failed to fetch'); }) as typeof fetch });
    const err = await failing(t.json('GET', '/api/x'));
    assert.ok(err instanceof ApiError);
    assert.equal(err.status, 0);
    assert.equal(err.message, UNREACHABLE);
    assert.equal(UNREACHABLE, 'Le serveur iZy OS ne répond pas. Vérifier que « agenticos serve » tourne.');
  });

  it('abandon : l\'erreur d\'origine remonte, pas une ApiError(0)', async () => {
    const ctl = new AbortController();
    const abort = new DOMException('Aborted', 'AbortError');
    const t = createTransport({ fetch: (async () => { ctl.abort(); throw abort; }) as typeof fetch });
    assert.equal(await failing(t.json('GET', '/api/x', { signal: ctl.signal })), abort);
  });

  it('rawNetworkFailure (écart E8) : la panne réseau remonte brute', async () => {
    const boom = new TypeError('Failed to fetch');
    const t = createTransport({ fetch: (async () => { throw boom; }) as typeof fetch });
    assert.equal(await failing(t.request('POST', '/api/x', { rawNetworkFailure: true })), boom);
  });

  it('passStatus : un statut non 2xx listé est rendu sans lever', async () => {
    const { fetch } = fake(() => new Response('', { status: 404 }));
    const t = createTransport({ fetch });
    const res = await t.request('GET', '/api/x', { passStatus: [404] });
    assert.equal(res.status, 404);
    assert.ok((await failing(t.request('GET', '/api/x'))) instanceof ApiError);
  });
});

describe('transport : corps d\'erreur', () => {
  it('lit error, runId, status, reason, code et kind', async () => {
    const { fetch } = fake(() => json({ error: 'doublon', runId: 'r9', status: 'EN_COURS', reason: 'déjà là', code: 'dup', kind: 'en-cours' }, 409));
    const err = await failing(createTransport({ fetch }).json('POST', '/api/x'));
    assert.ok(err instanceof ApiError);
    assert.deepEqual(
      [err.status, err.message, err.runId, err.runStatus, err.reason, err.code, err.kind],
      [409, 'doublon', 'r9', 'EN_COURS', 'déjà là', 'dup', 'en-cours'],
    );
  });

  it('corps non JSON ou champs non chaînes : « Erreur <code> » et champs nuls', async () => {
    const t1 = createTransport({ fetch: fake(() => new Response('<html>', { status: 500 })).fetch });
    const e1 = await failing(t1.json('GET', '/a'));
    assert.ok(e1 instanceof ApiError);
    assert.equal(e1.message, 'Erreur 500');
    assert.equal(e1.runId, null);
    const t2 = createTransport({ fetch: fake(() => json({ error: 3, runId: 4 }, 400)).fetch });
    const e2 = await failing(t2.json('GET', '/a'));
    assert.ok(e2 instanceof ApiError);
    assert.equal(e2.message, 'Erreur 400');
    assert.equal(e2.runId, null);
  });

  it('readApiError garde un message `error` vide tel quel', async () => {
    const err = await readApiError(json({ error: '' }, 400));
    assert.equal(err.message, '');
  });

  it('messageOnlyReader : error non vide, avec ou sans « : reason », sans autre champ', async () => {
    const withReason = await messageOnlyReader(true)(json({ error: 'refusé', reason: 'outil absent', code: 'c', runId: 'r' }, 409));
    assert.equal(withReason.message, 'refusé : outil absent');
    assert.equal(withReason.code, null);
    assert.equal(withReason.runId, null);
    assert.equal((await messageOnlyReader(false)(json({ error: 'refusé', reason: 'x' }, 409))).message, 'refusé');
    assert.equal((await messageOnlyReader(false)(json({ error: '' }, 503))).message, 'Erreur 503');
    assert.equal((await messageOnlyReader(true)(new Response('nope', { status: 502 }))).message, 'Erreur 502');
  });

  it('lecteur personnalisé : celui du transport sert à toute erreur', async () => {
    const t = createTransport({ fetch: fake(() => json({ error: 'a', reason: 'b' }, 409)).fetch, readError: messageOnlyReader(true) });
    const err = await failing(t.json('GET', '/a'));
    assert.ok(err instanceof ApiError);
    assert.equal(err.message, 'a : b');
  });
});

describe('transport : corps de réponse', () => {
  it('json : un corps non JSON lève l\'erreur brute de res.json()', async () => {
    const t = createTransport({ fetch: fake(() => new Response('pas du json')).fetch });
    assert.ok((await failing(t.json('GET', '/a'))) instanceof SyntaxError);
  });

  it('jsonOrNull : null quand le corps est illisible', async () => {
    const t = createTransport({ fetch: fake(() => new Response('pas du json')).fetch });
    assert.equal(await t.jsonOrNull('GET', '/a'), null);
  });

  const isNamed = (v: unknown): v is { name: string } => typeof v === 'object' && v !== null && typeof (v as { name?: unknown }).name === 'string';
  const guard = { check: isNamed, unexpected: 'forme inattendue', unreadable: 'illisible' };

  it('guarded : corps conforme rendu', async () => {
    const t = createTransport({ fetch: fake(() => json({ name: 'x' })).fetch });
    assert.deepEqual(await t.guarded('GET', '/a', guard), { name: 'x' });
  });

  it('guarded : mauvaise forme et corps illisible donnent ApiError(502)', async () => {
    const bad = createTransport({ fetch: fake(() => json({ nom: 'x' })).fetch });
    const e1 = await failing(bad.guarded('GET', '/a', guard));
    assert.ok(e1 instanceof ApiError);
    assert.deepEqual([e1.status, e1.message], [502, 'forme inattendue']);
    const unreadable = createTransport({ fetch: fake(() => new Response('<html>')).fetch });
    const e2 = await failing(unreadable.guarded('GET', '/a', guard));
    assert.ok(e2 instanceof ApiError);
    assert.deepEqual([e2.status, e2.message], [502, 'illisible']);
  });

  it('guarded sans `unreadable` : l\'erreur brute de res.json() remonte', async () => {
    const t = createTransport({ fetch: fake(() => new Response('<html>')).fetch });
    assert.ok((await failing(t.guarded('GET', '/a', { check: isNamed, unexpected: 'x' }))) instanceof SyntaxError);
  });

  it('guarded : corps illisible après abandon donne un AbortError', async () => {
    const ctl = new AbortController();
    const t = createTransport({ fetch: fake(() => { ctl.abort(); return new Response('<html>'); }).fetch });
    const err = await failing(t.guarded('GET', '/a', guard, { signal: ctl.signal }));
    assert.ok(err instanceof DOMException);
    assert.equal(err.name, 'AbortError');
  });
});
