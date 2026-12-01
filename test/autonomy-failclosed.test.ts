// Échec fermé de la lecture de `runs/` pour un geste automatique (#44, ADR-0047, revue de sécurité du 1er décembre 2026) :
// toute lecture incomplète (dossier, meta.json, marks.json d'un run de l'action, ancêtre de la lignée) rend `unreadable`,
// et `planAuto` ne fait alors aucun geste. Raison d'un refus du CLI et suite retrouvée après le délai d'attente.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { collectAutoContext, findAutoChild, followUpOf } from '../src/runs/auto.ts';

const NOW = Date.parse('2026-12-02T12:00:00.000Z');
let root: string;

const meta = (id: string, over: Record<string, unknown> = {}) => ({
  schemaVersion: 1, id, actionId: 'spec', provider: 'Test', runner: 'claude', status: 'A_REPONDRE', cause: null, params: {},
  createdAt: '2026-12-01T10:00:00.000Z', startedAt: null, endedAt: '2026-12-01T10:05:00.000Z', durationMs: 1, costUsd: null,
  sessionId: null, parentRunId: null, action: { id: 'spec' }, ...over,
});

function runDir(dir: string, id: string, m: unknown, marks?: string): void {
  mkdirSync(path.join(dir, id), { recursive: true });
  writeFileSync(path.join(dir, id, 'meta.json'), typeof m === 'string' ? m : JSON.stringify(m), 'utf8');
  if (marks !== undefined) writeFileSync(path.join(dir, id, 'marks.json'), marks, 'utf8');
}

const rejet = (at: string) => JSON.stringify({ qualite: { verdict: 'rejete', geste: 'refuser', at } });

before(() => {
  root = mkdtempSync(path.join(tmpdir(), 'agenticos-auto-closed-'));
});
after(() => rmSync(root, { recursive: true, force: true }));

describe('collectAutoContext, échec fermé', () => {
  it('tout lisible : décisions, lignée, rien d’illisible', () => {
    const dir = path.join(root, 'ok');
    runDir(dir, '20261201-100000-spec-aaaa', meta('20261201-100000-spec-aaaa'), rejet('2026-12-01T11:00:00.000Z'));
    runDir(dir, '20261201-110000-spec-bbbb', meta('20261201-110000-spec-bbbb'));
    const ctx = collectAutoContext({ id: '20261201-110000-spec-bbbb', actionId: 'spec' }, NOW, dir);
    assert.equal(ctx.unreadable, null);
    assert.equal(ctx.decisions.length, 1);
  });

  it('marks.json illisible d’un run de l’action : illisible, jamais une décision qui disparaît', () => {
    const dir = path.join(root, 'marks');
    runDir(dir, '20261201-100000-spec-aaaa', meta('20261201-100000-spec-aaaa'), '{ pas du json');
    runDir(dir, '20261201-110000-spec-bbbb', meta('20261201-110000-spec-bbbb'));
    const ctx = collectAutoContext({ id: '20261201-110000-spec-bbbb', actionId: 'spec' }, NOW, dir);
    assert.match(ctx.unreadable ?? '', /20261201-100000-spec-aaaa/);
  });

  it('meta.json illisible d’un dossier de run : illisible', () => {
    const dir = path.join(root, 'meta');
    runDir(dir, '20261201-100000-spec-aaaa', '{ cassé');
    runDir(dir, '20261201-110000-spec-bbbb', meta('20261201-110000-spec-bbbb'));
    const ctx = collectAutoContext({ id: '20261201-110000-spec-bbbb', actionId: 'spec' }, NOW, dir);
    assert.match(ctx.unreadable ?? '', /20261201-100000-spec-aaaa/);
  });

  it('ancêtre de la lignée absent : illisible, jamais une lignée sous-comptée', () => {
    const dir = path.join(root, 'lignee');
    runDir(dir, '20261201-110000-spec-bbbb', meta('20261201-110000-spec-bbbb', { parentRunId: '20261201-100000-spec-gone' }));
    const ctx = collectAutoContext({ id: '20261201-110000-spec-bbbb', actionId: 'spec' }, NOW, dir);
    assert.match(ctx.unreadable ?? '', /lignée/);
  });

  it('dossier des runs illisible (pas un dossier) : illisible ; absent : rien à lire, lisible', () => {
    const file = path.join(root, 'pas-un-dossier');
    writeFileSync(file, 'x', 'utf8');
    assert.notEqual(collectAutoContext({ id: '20261201-110000-spec-bbbb', actionId: 'spec' }, NOW, file).unreadable, null);
    assert.equal(collectAutoContext({ id: '20261201-110000-spec-bbbb', actionId: 'spec' }, NOW, path.join(root, 'absent')).unreadable, null);
  });

  it('dossier sans meta.json (run en création) : sauté, lisible', () => {
    const dir = path.join(root, 'creation');
    mkdirSync(path.join(dir, '20261201-100000-spec-aaaa'), { recursive: true });
    runDir(dir, '20261201-110000-spec-bbbb', meta('20261201-110000-spec-bbbb'));
    assert.equal(collectAutoContext({ id: '20261201-110000-spec-bbbb', actionId: 'spec' }, NOW, dir).unreadable, null);
  });
});

describe('suite retrouvée après le délai d’attente', () => {
  it('une suite `auto` du run existe : retrouvée ; sinon null', () => {
    const dir = path.join(root, 'enfant');
    const auto = { geste: 'repondre', niveau: 'automatique', fingerprint: 'a'.repeat(64), ids: ['q1'], at: '2026-12-01T10:06:00.000Z' };
    runDir(dir, '20261201-100000-spec-aaaa', meta('20261201-100000-spec-aaaa'));
    assert.equal(findAutoChild('20261201-100000-spec-aaaa', 'spec', dir), null);
    runDir(dir, '20261201-100600-spec-cccc', meta('20261201-100600-spec-cccc', { parentRunId: '20261201-100000-spec-aaaa', auto }));
    assert.equal(findAutoChild('20261201-100000-spec-aaaa', 'spec', dir), '20261201-100600-spec-cccc');
  });
});

describe('raison d’un refus du CLI', () => {
  it('la ligne « Automatique impossible : » l’emporte sur un avertissement placé avant', () => {
    const follow = followUpOf({
      code: 2, stdout: '', timedOut: false,
      stderr: 'Avertissement : dossier autorisé non reconduit C:\\x\nAutomatique impossible : action suspendue\n',
    }, '2026-12-01T10:00:00.000Z');
    assert.deepEqual(follow, { at: '2026-12-01T10:00:00.000Z', outcome: 'refuse', reason: 'action suspendue' });
  });
  it('sans ligne préfixée : la dernière ligne, pas la première', () => {
    const follow = followUpOf({ code: 1, stdout: '', timedOut: false, stderr: 'avertissement\nverrou non obtenu\n' }, 'x');
    assert.equal(follow.reason, 'verrou non obtenu');
  });
});

describe('collectAutoContext : ce qui dit le run déjà traité', () => {
  const ID = '20261201-110000-spec-bbbb';
  const base = (name: string) => {
    const dir = path.join(root, `settled-${name}`);
    runDir(dir, ID, meta(ID));
    return dir;
  };
  it('refusé ou classé (`decision`), décidé (`qualite`)', () => {
    let dir = base('decision');
    writeFileSync(path.join(dir, ID, 'marks.json'), JSON.stringify({ decision: { outcome: 'refused', at: '2026-12-01T11:00:00.000Z' } }), 'utf8');
    assert.match(collectAutoContext({ id: ID, actionId: 'spec' }, NOW, dir).settled ?? '', /refusé ou classé/);
    dir = base('qualite');
    writeFileSync(path.join(dir, ID, 'marks.json'), rejet('2026-12-01T11:00:00.000Z'), 'utf8');
    assert.match(collectAutoContext({ id: ID, actionId: 'spec' }, NOW, dir).settled ?? '', /déjà décidé/);
  });
  it('reponses.json illisible, suite existante, questions envoyées à une autre action', () => {
    let dir = base('reponses');
    writeFileSync(path.join(dir, ID, 'reponses.json'), '{ cassé', 'utf8');
    assert.match(collectAutoContext({ id: ID, actionId: 'spec' }, NOW, dir).settled ?? '', /reponses\.json illisible/);
    dir = base('suite');
    runDir(dir, '20261201-120000-spec-cccc', meta('20261201-120000-spec-cccc', { parentRunId: ID }));
    assert.match(collectAutoContext({ id: ID, actionId: 'spec' }, NOW, dir).settled ?? '', /déjà une suite/);
    dir = base('envoi');
    runDir(dir, '20261201-120000-revision-dddd', meta('20261201-120000-revision-dddd', {
      actionId: 'revision', questionsFrom: { runId: ID, fingerprint: 'b'.repeat(64), ids: ['q1'] },
    }));
    assert.match(collectAutoContext({ id: ID, actionId: 'spec' }, NOW, dir).settled ?? '', /questions du run sont envoyées/);
  });
  it('deux rejets lus sur disque après le passage en automatique : planAuto ne fait aucun geste (suspendue)', async () => {
    const { planAuto } = await import('../src/runs/auto.ts');
    const { normalizeMeta } = await import('../src/runs/store.ts');
    const dir = path.join(root, 'suspension');
    runDir(dir, '20261201-100000-spec-aaaa', meta('20261201-100000-spec-aaaa', { status: 'A_VALIDER' }), rejet('2026-12-01T11:00:00.000Z'));
    runDir(dir, '20261201-100500-spec-eeee', meta('20261201-100500-spec-eeee', { status: 'A_VALIDER' }), rejet('2026-12-01T11:30:00.000Z'));
    runDir(dir, ID, meta(ID));
    const ctx = collectAutoContext({ id: ID, actionId: 'spec' }, NOW, dir);
    assert.equal(ctx.decisions.length, 2);
    const read = { state: 'ok' as const, warnings: [], file: { schemaVersion: 1 as const, pause: null, actions: { spec: { niveau: 'automatique' as const, depuis: '2026-12-01T10:30:00.000Z', accords: [] } } } };
    const plan = planAuto(normalizeMeta(meta(ID))!, { id: 'spec', runner: 'claude', proposableTools: [] } as never, read, ctx);
    assert.ok('skip' in plan);
    assert.match(plan.skip, /suspendue/);
  });
});

describe('prepareAuto : la garde sous le verrou relit tout', () => {
  it('pause posée entre la préparation et le verrou : refus « Automatique impossible : pause »', async () => {
    const { prepareAuto } = await import('../src/runs/auto.ts');
    const { normalizeMeta } = await import('../src/runs/store.ts');
    const { questionsFingerprint } = await import('../src/runs/questions.ts');
    const { loadRegistry } = await import('../src/registry/load.ts');
    const regDir = path.join(root, 'reg-prepare');
    mkdirSync(regDir, { recursive: true });
    writeFileSync(path.join(regDir, 'actions.yaml'), 'actions:\n  - { id: spec, label: Spec, runner: claude, prompt: Bonjour. }\n', 'utf8');
    const action = loadRegistry(path.join(regDir, 'actions.yaml')).actions[0] as never;
    const question = {
      n: 1, id: 'q1', text: 'Périmètre ?', type: 'unique', options: [{ id: 'A', label: 'A' }, { id: 'B', label: 'B' }],
      recommended: ['A'], reason: null, missingSource: null, source: null, theme: null, blocking: true, origin: 'block', issue: null,
    };
    const parent = normalizeMeta(meta('20261201-110000-spec-bbbb', {
      sessionId: '0f8e2c1a-1111-4222-8333-44445555cccc', questions: [question], action: { ...(action as object) },
    }))!;
    let paused = false;
    const read = () => ({
      state: 'ok' as const, warnings: [],
      file: {
        schemaVersion: 1 as const, pause: paused ? { active: true, at: '2026-12-01T12:00:00.000Z' } : null,
        actions: { spec: { niveau: 'automatique' as const, depuis: '2026-12-01T09:00:00.000Z', accords: [] } },
      },
    });
    const ctx = { decisions: [], lineageAuto: 0, settled: null, unreadable: null };
    const expect = questionsFingerprint([question] as never);
    const prepared = prepareAuto(parent, action, expect, { parentId: parent.id, read, readParent: () => parent, context: () => ctx });
    assert.ok(prepared.ok, JSON.stringify(prepared));
    assert.equal(prepared.guard(), null);
    paused = true;
    assert.match(prepared.guard() ?? '', /^Automatique impossible : pause autonome/);
    assert.deepEqual(prepared.link.auto?.ids, ['q1']);
  });
});
