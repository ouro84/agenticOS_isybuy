// Ordre des écritures de la mesure de qualité (#42, D220) : l'écriture est différée après la réponse ; au moment d'écrire, la
// marque n'est posée (ou retirée) que si la base est toujours celle de la réponse. Deux requêtes concurrentes (double clic,
// deux onglets) ne rétablissent donc jamais une marque défaite. Déterministe : la tâche différée est injectée (`defer`).

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Hono } from 'hono';
import { qualityMiddlewares } from '../src/quality/record.ts';
import type { QualityRecorderDeps } from '../src/quality/record.ts';

const ID = '20261127-000001-agent-0001';
const AT = '2026-11-27T09:00:00.000Z';

function harness(reply: { method: 'POST' | 'DELETE'; path: 'decision' | 'recette'; json: unknown }, marks: () => Record<string, unknown> | null) {
  const recorded: unknown[] = [];
  const cleared: unknown[] = [];
  const logs: string[] = [];
  const tasks: Array<() => void> = [];
  const deps: QualityRecorderDeps = {
    marks: {
      recordQuality: (id, mark) => { recorded.push([id, mark]); return { ok: true, quality: mark }; },
      clearQuality: (id, undone) => { cleared.push([id, undone]); return { ok: true, quality: null }; },
    },
    runOf: (id) => ({ folder: id, status: 'A_VALIDER' }),
    proposalsOf: () => null,
    questionsOf: () => null,
    isTargetRoot: () => false,
    marksOf: marks,
    now: () => Date.parse(AT),
    log: (message) => logs.push(message),
    defer: (task) => tasks.push(task),
  };
  const middlewares = qualityMiddlewares(deps);
  const app = new Hono();
  const name = reply.path === 'decision' ? (reply.method === 'POST' ? 'decision' : 'decisionUndo') : (reply.method === 'POST' ? 'recette' : 'recetteUndo');
  app.use(`/api/runs/:id/${reply.path}`, middlewares[name]);
  app.on(reply.method, `/api/runs/:id/${reply.path}`, (c) => c.json(reply.json));
  const call = () => app.request(`http://localhost/api/runs/${ID}/${reply.path}`, {
    method: reply.method, headers: { 'content-type': 'application/json' }, ...(reply.method === 'POST' ? { body: JSON.stringify({ outcome: 'refused' }) } : {}),
  });
  return { recorded, cleared, logs, tasks, call };
}

describe('écriture différée de la mesure : la base doit être celle de la réponse', () => {
  it('refus : la marque est posée si la décision est toujours celle de la réponse', async () => {
    const h = harness({ method: 'POST', path: 'decision', json: { id: ID, decision: { outcome: 'refused', at: AT } } }, () => ({ decision: { outcome: 'refused', at: AT } }));
    assert.equal((await h.call()).status, 200);
    assert.equal(h.recorded.length, 0, 'rien n’est écrit avant la tâche différée');
    h.tasks.forEach((task) => task());
    assert.equal(h.recorded.length, 1);
  });

  it('refus puis annulation avant l’écriture : rien n’est écrit (la marque du refus ne réapparaît pas)', async () => {
    let marks: Record<string, unknown> | null = { decision: { outcome: 'refused', at: AT } };
    const h = harness({ method: 'POST', path: 'decision', json: { id: ID, decision: { outcome: 'refused', at: AT } } }, () => marks);
    await h.call();
    marks = { decision: null }; // l'annulation est passée entre-temps
    h.tasks.forEach((task) => task());
    assert.equal(h.recorded.length, 0);
    assert.equal(h.logs.length, 1);
  });

  it('refus puis nouveau refus (autre date) avant l’écriture : le plus ancien n’écrit rien', async () => {
    let marks: Record<string, unknown> | null = { decision: { outcome: 'refused', at: AT } };
    const h = harness({ method: 'POST', path: 'decision', json: { id: ID, decision: { outcome: 'refused', at: AT } } }, () => marks);
    await h.call();
    marks = { decision: { outcome: 'refused', at: '2026-11-27T09:00:05.000Z' } };
    h.tasks.forEach((task) => task());
    assert.equal(h.recorded.length, 0);
  });

  it('annulation : retire la marque si la décision est toujours absente, pas si un refus est revenu', async () => {
    let marks: Record<string, unknown> | null = { decision: null };
    const h = harness({ method: 'DELETE', path: 'decision', json: { id: ID, decision: null } }, () => marks);
    await h.call();
    h.tasks.forEach((task) => task());
    assert.equal(h.cleared.length, 1);
    const again = harness({ method: 'DELETE', path: 'decision', json: { id: ID, decision: null } }, () => marks);
    await again.call();
    marks = { decision: { outcome: 'refused', at: AT } };
    again.tasks.forEach((task) => task());
    assert.equal(again.cleared.length, 0);
  });

  it('recette faite puis annulée avant l’écriture : rien ; annulation puis nouvelle recette : rien', async () => {
    let marks: Record<string, unknown> | null = { recette: { doneAt: AT } };
    const done = harness({ method: 'POST', path: 'recette', json: { id: ID, recette: { doneAt: AT } } }, () => marks);
    await done.call();
    done.tasks.forEach((task) => task());
    assert.equal(done.recorded.length, 1);
    const undone = harness({ method: 'POST', path: 'recette', json: { id: ID, recette: { doneAt: AT } } }, () => marks);
    await undone.call();
    marks = {};
    undone.tasks.forEach((task) => task());
    assert.equal(undone.recorded.length, 0);
    const undo = harness({ method: 'DELETE', path: 'recette', json: { id: ID, recette: null } }, () => marks);
    await undo.call();
    marks = { recette: { doneAt: AT } };
    undo.tasks.forEach((task) => task());
    assert.equal(undo.cleared.length, 0);
  });

  it('Classer après Recette faite : le retrait n’a lieu que si classedAt est toujours posé', async () => {
    let marks: Record<string, unknown> | null = { recette: { classedAt: AT } };
    const h = harness({ method: 'POST', path: 'recette', json: { id: ID, recette: { classedAt: AT } } }, () => marks);
    await h.call();
    h.tasks.forEach((task) => task());
    assert.equal(h.cleared.length, 1);
    const stale = harness({ method: 'POST', path: 'recette', json: { id: ID, recette: { classedAt: AT } } }, () => marks);
    await stale.call();
    marks = { recette: { doneAt: '2026-11-27T09:01:00.000Z' } };
    stale.tasks.forEach((task) => task());
    assert.equal(stale.cleared.length, 0);
  });
});
