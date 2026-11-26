// Garde du serveur (#98) : sur /api/*, une requête annoncée `Sec-Fetch-Site: cross-site` (ou `same-site`) est refusée en 403 ;
// seuls `same-origin`, `none` (saisie directe) et l'absence d'en-tête (scripts, tests) passent. Hors /api, rien ne change.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Hono } from 'hono';
import { createGuard } from '../src/server/guard.ts';

const app = new Hono();
app.use('*', createGuard(() => 1));
app.all('/api/x', (c) => c.json({ ok: true }));
app.get('/page', (c) => c.text('page'));

const base = { host: '127.0.0.1:1' };
const call = (method: string, site: string | undefined, path = '/api/x') =>
  app.request(path, {
    method,
    headers: { ...base, ...(method === 'POST' && { 'x-agenticos': '1' }), ...(site !== undefined && { 'sec-fetch-site': site }) },
  });

describe('garde : Sec-Fetch-Site sur /api/*', () => {
  for (const method of ['GET', 'POST']) {
    it(`${method} cross-site : 403`, async () => {
      const res = await call(method, 'cross-site');
      assert.equal(res.status, 403);
    });
    it(`${method} same-site : 403 (seul same-origin passe)`, async () => {
      assert.equal((await call(method, 'same-site')).status, 403);
    });
    it(`${method} valeur inconnue : 403`, async () => {
      assert.equal((await call(method, 'banane')).status, 403);
    });
    for (const site of ['same-origin', 'none', undefined]) {
      it(`${method} ${site ?? 'sans en-tête'} : accepté`, async () => {
        assert.equal((await call(method, site)).status, 200);
      });
    }
  }

  it('HEAD cross-site : 403', async () => {
    assert.equal((await call('HEAD', 'cross-site')).status, 403);
  });

  it('hors /api, une navigation cross-site (lien depuis un autre site) n’est pas touchée', async () => {
    assert.equal((await call('GET', 'cross-site', '/page')).status, 200);
  });

  it('l’en-tête est insensible à la casse de sa valeur', async () => {
    assert.equal((await call('GET', 'Cross-Site')).status, 403);
    assert.equal((await call('GET', 'Same-Origin')).status, 200);
  });
});
