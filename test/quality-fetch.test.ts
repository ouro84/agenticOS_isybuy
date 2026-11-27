// Client de GET /api/quality (#42) : un 200 dont le corps n'est pas du JSON donne ApiError(502), jamais une SyntaxError brute.
import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { ApiError } from '../web/src/api.ts';
import { fetchQuality } from '../web/src/qualityApi.ts';

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});
const reply = (body: string, status = 200): void => {
  globalThis.fetch = (async () => new Response(body, { status })) as typeof fetch;
};

describe('fetchQuality, corps illisible', () => {
  it('200 avec un corps qui n’est pas du JSON : ApiError 502', async () => {
    reply('<html>pas du json</html>');
    await assert.rejects(fetchQuality(30), (err: unknown) => err instanceof ApiError && err.status === 502);
  });
  it('200 avec un corps vide : ApiError 502', async () => {
    reply('');
    await assert.rejects(fetchQuality(7), (err: unknown) => err instanceof ApiError && err.status === 502);
  });
  it('200 avec un JSON de mauvaise forme : ApiError 502', async () => {
    reply('{"days":30}');
    await assert.rejects(fetchQuality(30), (err: unknown) => err instanceof ApiError && err.status === 502);
  });
  it('statut d’erreur : ApiError du statut', async () => {
    reply('{"error":"boum"}', 500);
    await assert.rejects(fetchQuality(30), (err: unknown) => err instanceof ApiError && err.status === 500 && err.message === 'boum');
  });
});
