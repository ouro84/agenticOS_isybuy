import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import type { ScriptAction } from '../src/registry/schema.ts';
import { resolveParams } from '../src/runs/params.ts';
import {
  canStart, DEFAULT_MAX_RUNS, DEFAULT_QUEUE_MAX_WAIT_MS, DEFAULT_QUEUE_POLL_MS, DEFAULT_STOP_POLL_MS, duplicateKey,
  findDuplicate, isActive, isQueued, judgeUnreadable, LIVENESS_MARGIN_MS, looksQueued, maxRuns, queueMaxWaitMs, queueOrder,
  queuePollMs, queuePosition, readPositiveInt, runIdTime, scanRecentRuns, SCAN_BUSY_RETRIES, stopPollMs,
  UNREADABLE_TURNS_AS_OCCUPIED,
} from '../src/runs/queue.ts';
import type { QueueContext } from '../src/runs/queue.ts';
import { newRunId, normalizeMeta } from '../src/runs/store.ts';
import type { RunMeta } from '../src/runs/store.ts';

const T = Date.parse('2026-10-16T10:00:00.000Z');
const ALIVE = new Set([1, 2, 3, 4, 5, 6, 7, 8]);
const ctx: QueueContext = { now: T, isAlive: (pid) => ALIVE.has(pid), host: 'PC-ARNAUD', queueMaxWaitMs: 60_000 };
const iso = (ms: number) => new Date(ms).toISOString();

const action: ScriptAction = {
  id: 'essai', label: 'Essai', runner: 'script', provider: 'Test', cwd: tmpdir(),
  params: [
    { name: 'cle', type: 'string', required: true },
    { name: 'dossier', type: 'path', required: false },
    { name: 'mode', type: 'string', required: false, default: 'complet' },
    { name: 'note', type: 'text', required: false },
  ],
  timeoutMs: 60_000, allowedTools: [], outputs: [], command: 'x.ps1', args: [], source: { file: 'test', line: 1 },
};

/** Meta complet (normalizeMeta) d'un run local actif par défaut. */
function meta(id: string, patch: Record<string, unknown> = {}): RunMeta {
  const raw = {
    schemaVersion: 1, id, actionId: 'essai', provider: 'Test', runner: 'script', params: {}, action,
    invocation: { argv: [], cwd: tmpdir(), detached: true }, status: 'EN_COURS', cause: null,
    createdAt: iso(T - 30_000), startedAt: iso(T - 10_000), queuedAt: null, host: 'pc-arnaud',
    endedAt: null, durationMs: null, exitCode: null, pid: 1, childPid: null, costUsd: null, sessionId: null,
    parentRunId: null, permissionDenials: null, outputs: null,
    ...patch,
  };
  return normalizeMeta(raw)!;
}

const queued = (id: string, createdAgoMs: number, patch: Record<string, unknown> = {}) =>
  meta(id, { startedAt: null, createdAt: iso(T - createdAgoMs), ...patch });

describe('queue : runs actifs (AC-4)', () => {
  const bound = action.timeoutMs + LIVENESS_MARGIN_MS;
  const table: [string, RunMeta, boolean][] = [
    ['actif local (host sans casse)', meta('a'), true],
    ['worker mort', meta('a', { pid: 99 }), false],
    ['sans pid', meta('a', { pid: null }), false],
    ['en file (startedAt null)', meta('a', { startedAt: null }), false],
    ['autre machine', meta('a', { host: 'AUTRE-PC' }), false],
    ['sans host = local', meta('a', { host: undefined }), true],
    ['final', meta('a', { status: 'OK' }), false],
    ['à la borne timeoutMs + 2 min', meta('a', { startedAt: iso(T - bound) }), true],
    ['au-delà de timeoutMs + 2 min', meta('a', { startedAt: iso(T - bound - 1) }), false],
    ['timeoutMs nul : pas de borne', meta('a', { startedAt: iso(T - 86_400_000), action: { ...action, timeoutMs: 0 } }), true],
    ['sans instantané (timeoutMs 0) : pas de borne', meta('a', { startedAt: iso(T - 86_400_000), action: undefined }), true],
  ];
  for (const [label, input, expected] of table) {
    it(label, () => assert.equal(isActive(input, ctx), expected));
  }
});

describe('queue : runs en file (AC-4)', () => {
  const bound = 60_000 + LIVENESS_MARGIN_MS;
  const table: [string, RunMeta, boolean][] = [
    ['en file, worker vivant', queued('q', 5_000), true],
    ['worker mort', queued('q', 5_000, { pid: 99 }), false],
    ['sans pid (grâce de 60 s)', queued('q', 5_000, { pid: null }), false],
    ['autre machine', queued('q', 5_000, { host: 'autre-pc' }), false],
    ['sans host = local', queued('q', 5_000, { host: null }), true],
    ['démarré', meta('q'), false],
    ['final', queued('q', 5_000, { status: 'ARRETE' }), false],
    ['à la borne attente + 2 min', queued('q', bound), true],
    ['fantôme au-delà de attente + 2 min, pid vivant', queued('q', bound + 1), false],
  ];
  for (const [label, input, expected] of table) {
    it(label, () => assert.equal(isQueued(input, ctx), expected));
  }

  it('looksQueued sert à l’étiquette seule, sans vivacité', () => {
    assert.equal(looksQueued(queued('q', 5_000, { pid: 99 })), true);
    assert.equal(looksQueued(queued('q', 5_000, { pid: null })), false);
    assert.equal(looksQueued(meta('q')), false);
    assert.equal(looksQueued(queued('q', 5_000, { status: 'OK' })), false);
  });
});

describe('queue : ordre, places et position (AC-1)', () => {
  it('queueOrder : createdAt puis id, date illisible en dernier, entrée intacte', () => {
    const input = [
      { id: 'b', createdAt: iso(T) },
      { id: 'z', createdAt: 'illisible' },
      { id: 'c', createdAt: iso(T - 1_000) },
      { id: 'a', createdAt: iso(T) },
    ];
    assert.deepEqual(queueOrder(input).map((item) => item.id), ['c', 'a', 'b', 'z']);
    assert.deepEqual(input.map((item) => item.id), ['b', 'z', 'c', 'a']);
  });

  it('3 actifs sur 3 : le suivant attend en position 1', () => {
    const metas = [meta('a1'), meta('a2', { pid: 2 }), meta('a3', { pid: 3 })];
    const self = queued('self', 1_000, { pid: 4 });
    assert.equal(canStart(self, [...metas, self], { ...ctx, max: 3 }), false);
    assert.equal(queuePosition(self, [...metas, self], ctx), 1);
  });

  it('une place libre, deux en file : seule la tête démarre', () => {
    const metas = [meta('a1'), meta('a2', { pid: 2 }), queued('q1', 9_000, { pid: 3 }), queued('q2', 8_000, { pid: 4 })];
    assert.equal(canStart(metas[2], metas, { ...ctx, max: 3 }), true);
    assert.equal(canStart(metas[3], metas, { ...ctx, max: 3 }), false);
    assert.equal(queuePosition(metas[3], metas, ctx), 2);
  });

  it('plusieurs places libres : autant de runs en file démarrent au même tour', () => {
    const metas = [queued('q1', 9_000, { pid: 3 }), queued('q2', 8_000, { pid: 4 }), queued('q3', 7_000, { pid: 5 })];
    for (const self of metas) assert.equal(canStart(self, metas, { ...ctx, max: 3 }), true, self.id);
    const withActive = [meta('a1'), ...metas];
    assert.deepEqual(metas.map((self) => canStart(self, withActive, { ...ctx, max: 3 })), [true, true, false]);
  });

  it('tête de file morte ou fantôme ignorée : elle ne bloque personne', () => {
    const dead = queued('mort', 9_000, { pid: 99 });
    const ghost = queued('fantome', 60_000 + LIVENESS_MARGIN_MS + 1, { pid: 6 });
    const self = queued('self', 1_000, { pid: 4 });
    const metas = [meta('a1'), meta('a2', { pid: 2 }), dead, ghost, self];
    assert.equal(canStart(self, metas, { ...ctx, max: 3 }), true);
    assert.equal(queuePosition(self, metas, ctx), 1);
  });

  it('un actif au-delà de son délai, un run d’une autre machine ne prennent pas de place', () => {
    const late = meta('tard', { startedAt: iso(T - action.timeoutMs - LIVENESS_MARGIN_MS - 1) });
    const foreign = meta('ailleurs', { host: 'AUTRE-PC', pid: 2 });
    const self = queued('self', 1_000, { pid: 4 });
    assert.equal(canStart(self, [late, foreign, meta('a3', { pid: 3 }), self], { ...ctx, max: 2 }), true);
  });

  it('self toujours compté en file, même absent de la liste ; position null hors file', () => {
    const self = queued('self', 1_000, { pid: 4 });
    assert.equal(canStart(self, [meta('a1')], { ...ctx, max: 1 }), false);
    assert.equal(queuePosition(self, [], ctx), 1);
    assert.equal(queuePosition(meta('a1'), [meta('a1')], ctx), null);
  });
});

describe('queue : clé de doublon (AC-3)', () => {
  const key = (raw: Record<string, string>, cwd = 'C:\\base', platform: NodeJS.Platform = 'win32') => {
    const resolved = resolveParams(action, raw, cwd);
    assert.ok('values' in resolved);
    return duplicateKey(action, resolved.values, { platform });
  };

  it('défaut omis ≡ défaut donné ; facultatif vide ≡ absent', () => {
    assert.equal(key({ cle: 'a' }), key({ cle: 'a', mode: 'complet' }));
    assert.equal(key({ cle: 'a' }), key({ cle: 'a', note: '' }));
    assert.notEqual(key({ cle: 'a' }), key({ cle: 'a', mode: 'rapide' }));
  });

  it('chemin relatif résolu ≡ chemin absolu ; casse d’un path ignorée sous win32 seulement', () => {
    assert.equal(key({ cle: 'a', dossier: 'specs' }), key({ cle: 'a', dossier: 'C:\\base\\specs' }));
    assert.equal(key({ cle: 'a', dossier: 'C:\\Base\\Specs' }), key({ cle: 'a', dossier: 'c:\\base\\specs' }));
    assert.notEqual(key({ cle: 'a', dossier: 'C:\\Base\\Specs' }, 'C:\\base', 'linux'), key({ cle: 'a', dossier: 'c:\\base\\specs' }, 'C:\\base', 'linux'));
  });

  it('path : défaut relatif omis ≡ même chemin donné ; "" reste "" (jamais le dossier courant)', () => {
    const withDefault: ScriptAction = {
      ...action, params: [...action.params, { name: 'cible', type: 'path', required: false, default: 'sortie' }],
    };
    const keyOf = (raw: Record<string, string>, cwd = 'C:\\base') => {
      const resolved = resolveParams(withDefault, raw, cwd);
      assert.ok('values' in resolved);
      return duplicateKey(withDefault, resolved.values, { platform: 'win32', cwd });
    };
    // Le défaut reste relatif dans les valeurs du run ; la clé le résout depuis le dossier de l'appelant.
    const omitted = resolveParams(withDefault, { cle: 'a' }, 'C:\\base');
    assert.ok('values' in omitted);
    assert.equal(omitted.values.cible, 'sortie');
    assert.equal(keyOf({ cle: 'a' }), keyOf({ cle: 'a', cible: 'C:\\Base\\Sortie' }));
    assert.equal(keyOf({ cle: 'a' }), keyOf({ cle: 'a', cible: 'sortie' }));
    assert.notEqual(keyOf({ cle: 'a' }), keyOf({ cle: 'a' }, 'C:\\ailleurs'));
    // Facultatif donné vide : "" dans les valeurs et dans la clé, comme omis ; jamais résolu vers le dossier courant.
    const empty = resolveParams(action, { cle: 'a', dossier: '' }, 'C:\\base');
    assert.ok('values' in empty);
    assert.equal(empty.values.dossier, '');
    assert.equal(key({ cle: 'a', dossier: '' }), key({ cle: 'a' }));
    assert.notEqual(key({ cle: 'a', dossier: '' }), key({ cle: 'a', dossier: 'C:\\base' }));
    // findDuplicate recalcule la clé d'un run existant depuis son propre invocation.cwd.
    const existing = meta('20261016-090000-essai-0005', {
      params: { cle: 'a', mode: 'complet', cible: 'sortie' }, action: withDefault,
      invocation: { argv: [], cwd: 'C:\\base', detached: true },
    });
    assert.equal(findDuplicate([existing], keyOf({ cle: 'a', cible: 'C:\\BASE\\sortie' }), { host: 'pc-arnaud', platform: 'win32' })?.id, existing.id);
  });

  it('un text reste sensible à la casse ; l’ordre des paramètres ne compte pas', () => {
    assert.notEqual(key({ cle: 'a', note: 'Abc' }), key({ cle: 'a', note: 'abc' }));
    assert.equal(duplicateKey(action, { note: 'x', cle: 'a' }), duplicateKey(action, { cle: 'a', note: 'x' }));
    assert.notEqual(duplicateKey(action, { cle: 'a' }), duplicateKey({ ...action, id: 'autre' }, { cle: 'a' }));
  });

  it('findDuplicate : local non final, en file compris ; ni final ni autre machine', () => {
    const params = { cle: 'a', mode: 'complet' };
    const wanted = duplicateKey(action, params, { platform: 'win32' });
    const final = meta('20261016-090000-essai-0001', { params, status: 'OK', createdAt: iso(T - 50_000) });
    const foreign = meta('20261016-090000-essai-0002', { params, host: 'AUTRE-PC', createdAt: iso(T - 40_000) });
    const other = meta('20261016-090000-essai-0003', { params: { cle: 'b', mode: 'complet' } });
    const waiting = queued('20261016-090000-essai-0004', 20_000, { params });
    assert.equal(findDuplicate([final, foreign, other, waiting], wanted, { host: 'pc-arnaud', platform: 'win32' })?.id, waiting.id);
    assert.equal(findDuplicate([final, foreign, other], wanted, { host: 'pc-arnaud', platform: 'win32' }), null);
  });
});

describe('queue : constantes de l’environnement (AC-1)', () => {
  it('readPositiveInt : tout ce qui n’est pas un entier ≥ 1 donne le défaut', () => {
    for (const bad of [undefined, '', '   ', '0', '-1', 'abc', '1.5', '1e3', '9007199254740993']) {
      assert.equal(readPositiveInt('X', 7, { X: bad }), 7, String(bad));
    }
    assert.equal(readPositiveInt('X', 7, { X: '3' }), 3);
    assert.equal(readPositiveInt('X', 7, { X: ' 12 ' }), 12);
  });

  it('défauts : 3 runs, 1 s, 500 ms, 2 h ; valeurs lues à chaque appel', () => {
    assert.equal(maxRuns({}), DEFAULT_MAX_RUNS);
    assert.equal(DEFAULT_MAX_RUNS, 3);
    assert.equal(queuePollMs({ AGENTICOS_QUEUE_POLL_MS: '0' }), DEFAULT_QUEUE_POLL_MS);
    assert.equal(stopPollMs({ AGENTICOS_STOP_POLL_MS: 'vite' }), DEFAULT_STOP_POLL_MS);
    assert.equal(queueMaxWaitMs({ AGENTICOS_QUEUE_MAX_WAIT_MS: '-5' }), DEFAULT_QUEUE_MAX_WAIT_MS);
    assert.equal(DEFAULT_QUEUE_MAX_WAIT_MS, 7_200_000);
    assert.equal(maxRuns({ AGENTICOS_MAX_RUNS: '1' }), 1);
    const saved = process.env.AGENTICOS_MAX_RUNS;
    try {
      process.env.AGENTICOS_MAX_RUNS = '5';
      assert.equal(maxRuns(), 5);
      process.env.AGENTICOS_MAX_RUNS = '0';
      assert.equal(maxRuns(), 3);
    } finally {
      if (saved === undefined) delete process.env.AGENTICOS_MAX_RUNS;
      else process.env.AGENTICOS_MAX_RUNS = saved;
    }
  });
});

describe('queue : balayage de runs/ (AC-2)', () => {
  it('runIdTime lit l’heure locale de l’id', () => {
    assert.equal(runIdTime('20261016-093005-essai-ab12'), new Date(2026, 9, 16, 9, 30, 5).getTime());
    assert.equal(runIdTime('pas-un-id'), null);
  });

  it('ne lit que les runs de moins de 48 h ; ENOENT ignoré, corrompu compté, busy retenté puis compté', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'agenticos-scan-'));
    const now = Date.now();
    const recent = (suffix: string) => newRunId(`scan-${suffix}`, new Date(now - 60_000));
    const ids = { ok: recent('ok'), busy: recent('busy'), flaky: recent('flaky'), corrupt: recent('corrupt'), empty: recent('vide') };
    const old = newRunId('scan-vieux', new Date(now - 49 * 3_600_000));
    for (const id of [...Object.values(ids), old]) mkdirSync(path.join(dir, id));
    mkdirSync(path.join(dir, 'pas-un-run'));
    writeFileSync(path.join(dir, '20261016-000000-fichier-0000'), 'un fichier, pas un dossier');
    const good = (id: string) => JSON.stringify({ id, actionId: 'scan', status: 'EN_COURS', createdAt: new Date(now).toISOString() });
    for (const id of [ids.ok, ids.busy, ids.flaky, old]) writeFileSync(path.join(dir, id, 'meta.json'), good(id));
    writeFileSync(path.join(dir, ids.corrupt, 'meta.json'), '{ cassé');

    const calls = new Map<string, number>();
    const busy = (code: string) => Object.assign(new Error(code), { code });
    const read = (file: string) => {
      const id = path.basename(path.dirname(file));
      const count = (calls.get(id) ?? 0) + 1;
      calls.set(id, count);
      if (id === ids.busy) throw busy('EBUSY');
      if (id === ids.flaky && count === 1) throw busy('EPERM');
      if (id === ids.empty) throw busy('ENOENT');
      return `\ufeff${readFileSync(file, 'utf8')}`;
    };
    const result = scanRecentRuns(now, { dir, read });
    assert.deepEqual(result.metas.map((item) => item.id).sort(), [ids.ok, ids.flaky].sort());
    assert.deepEqual(result.unreadable, { corrupt: 1, busy: 1 });
    assert.deepEqual(result.busyRuns, [{ id: ids.busy, code: 'EBUSY' }]);
    assert.equal(calls.get(ids.busy), SCAN_BUSY_RETRIES + 1);
    assert.equal(calls.get(ids.flaky), 2);
    assert.equal(calls.has(old), false, 'un run de plus de 48 h n’est jamais lu');
  });

  it('dossier runs/ absent : aucun run, aucune erreur', () => {
    assert.deepEqual(scanRecentRuns(Date.now(), { dir: path.join(tmpdir(), 'agenticos-absent-' + Date.now()) }), {
      metas: [], unreadable: { corrupt: 0, busy: 0 }, busyRuns: [],
    });
  });

  it('dossier à la place de meta.json : compté illisible (busy), jamais absent', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'agenticos-scan-dir-'));
    const id = newRunId('scan-dossier', new Date(Date.now() - 60_000));
    mkdirSync(path.join(dir, id, 'meta.json'), { recursive: true });
    const result = scanRecentRuns(Date.now(), { dir });
    assert.equal(result.unreadable.busy, 1);
    assert.equal(result.busyRuns[0].id, id);
  });

  it('judgeUnreadable : 10 tours consécutifs illisibles → place occupée ; un tour lisible remet la série à zéro', () => {
    assert.equal(UNREADABLE_TURNS_AS_OCCUPIED, 10);
    const streaks = new Map<string, number>();
    for (let turn = 1; turn < 10; turn++) {
      assert.deepEqual(judgeUnreadable(streaks, ['x', 'y']), { pending: ['x', 'y'], occupied: [] }, `tour ${turn}`);
    }
    // y redevient lisible au 10e tour : sa série repart de zéro ; x passe en place occupée.
    assert.deepEqual(judgeUnreadable(streaks, ['x']), { pending: [], occupied: ['x'] });
    assert.equal(streaks.has('y'), false);
    assert.deepEqual(judgeUnreadable(streaks, ['x', 'y']), { pending: ['y'], occupied: ['x'] });
    assert.deepEqual(judgeUnreadable(streaks, []), { pending: [], occupied: [] });
    assert.equal(streaks.size, 0);
  });
});

