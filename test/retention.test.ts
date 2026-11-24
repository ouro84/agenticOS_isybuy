// Rétention des runs (ADR-0028) : plan pur aux bornes, écriture sûre (verrou simulé), lecture transparente d'un
// transcript compressé, purge sans perte d'historique, essai à blanc sans écriture, suite d'un run compressé ; verrou
// de la file libre pendant une passe, une passe à la fois, liens et jonctions refusés, bombes de décompression,
// horloge déréglée, temporaires abandonnés, process tué en pleine compression.
// Horloge injectée ; aucune borne haute sur un temps écoulé (issue #32) ; process tués en finally. Jamais de claude réel.

import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { hostname, tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { pathToFileURL } from 'node:url';
import { gunzipSync as gunzipSyncLocal, gzipSync } from 'node:zlib';
import { parseConfig } from '../src/config.ts';
import { acquireQueueLock } from '../src/runs/lock.ts';
import type { QueueLock } from '../src/runs/lock.ts';
import {
  compressFile, confirmPreparedDir, DAY_MS, decompressFile, executeRetention, hasActiveSuite, nodeFsOps, planRetention, PREPARE_PURGE_DIR, PRUNE_BUSY, reportLines,
  restorePreparedDir, runAgeMs, scanRetention,
} from '../src/runs/retention.ts';
import type { FsOps, RetentionPolicy, RunInventory } from '../src/runs/retention.ts';
import { normalizeMeta } from '../src/runs/store.ts';
import type { RunMeta } from '../src/runs/store.ts';
import { loadCompressedTranscript, readRetention, TRANSCRIPT_TOO_BIG, transcriptCacheStats } from '../src/runs/transcript.ts';
import { createApp } from '../src/server/app.ts';
import { RunIndex } from '../src/server/index.ts';
import { MarksStore } from '../src/server/marks.ts';
import { SearchIndex } from '../src/server/search.ts';
import { readTranscriptLines } from '../src/server/tail.ts';
import { runMeta } from './fixtures/runs/setup.ts';
import { waitRunFinal, waitUntil } from './helpers/wait.ts';

const root = path.join(import.meta.dirname, '..');
const cli = path.join(root, 'src', 'cli.ts');
const fixtures = path.join(import.meta.dirname, 'fixtures');
const AUDIT = readFileSync(path.join(fixtures, 'transcripts', 'audit-60.jsonl'));
const POLICY: RetentionPolicy = { compressAfterDays: 7, deleteAfterDays: 90 };
const NOW = Date.parse('2026-11-24T03:00:00.000Z');
const HOST = hostname();

let scratch: string;
let runsDir: string;
let lockDir: string;
const savedEnv = { runs: process.env.AGENTICOS_RUNS_DIR, lock: process.env.AGENTICOS_LOCK_DIR };

before(() => {
  scratch = mkdtempSync(path.join(tmpdir(), 'agenticos-retention-'));
  runsDir = path.join(scratch, 'runs');
  lockDir = path.join(scratch, 'lock');
  mkdirSync(runsDir, { recursive: true });
  mkdirSync(lockDir, { recursive: true });
  process.env.AGENTICOS_RUNS_DIR = runsDir;
  process.env.AGENTICOS_LOCK_DIR = lockDir;
});

after(() => {
  if (savedEnv.runs === undefined) delete process.env.AGENTICOS_RUNS_DIR;
  else process.env.AGENTICOS_RUNS_DIR = savedEnv.runs;
  if (savedEnv.lock === undefined) delete process.env.AGENTICOS_LOCK_DIR;
  else process.env.AGENTICOS_LOCK_DIR = savedEnv.lock;
  try {
    rmSync(scratch, { recursive: true, force: true });
  } catch {
    // Windows (antivirus, OneDrive) peut tenir un fichier : un dossier temporaire resté n'est pas un échec.
  }
});

const daysAgo = (days: number) => new Date(NOW - days * DAY_MS).toISOString();

/** Meta normalisé d'un run fini (ou non) ; `host` local par défaut. */
function meta(id: string, patch: Record<string, unknown> = {}): RunMeta {
  return normalizeMeta(runMeta(id, { status: 'OK', host: HOST, createdAt: daysAgo(100), endedAt: daysAgo(100), ...patch }))!;
}

function inventory(id: string, patch: Partial<RunInventory> & { meta?: RunMeta | null } = {}): RunInventory {
  return {
    id, meta: meta(id), transcript: { plain: 1000, gz: null }, prepare: null, purgeLeftover: false, retention: null, ...patch,
  };
}

const kinds = (plan: ReturnType<typeof planRetention>, id: string) =>
  plan.actions.filter((action) => action.runId === id).map((action) => (action.kind === 'compress' ? `compress:${action.file}` : action.kind));

describe('plan pur : bornes et exclusions', () => {
  it('âge depuis endedAt, repli createdAt si endedAt absent ou illisible', () => {
    assert.equal(runAgeMs({ endedAt: daysAgo(3), createdAt: daysAgo(10) }, NOW), 3 * DAY_MS);
    assert.equal(runAgeMs({ endedAt: null, createdAt: daysAgo(10) }, NOW), 10 * DAY_MS);
    assert.equal(runAgeMs({ endedAt: 'pas une date', createdAt: daysAgo(10) }, NOW), 10 * DAY_MS);
    // La plus récente des trois dates : un endedAt forgé dans le passé ne vieillit pas un run créé hier.
    const age = runAgeMs({ endedAt: daysAgo(100), createdAt: daysAgo(100) }, NOW, '20261123-030000-recent-0001');
    assert.ok(age !== null && age < 2 * DAY_MS, String(age));
  });

  it('6 / 7 / 8 jours : rien, puis compression (borne incluse)', () => {
    const runs = [6, 7, 8].map((days) => inventory(`20260101-030000-r${days}-0001`, {
      meta: meta(`20260101-030000-r${days}-0001`, { endedAt: daysAgo(days) }),
      prepare: [{ rel: 'a.json', size: 10 }, { rel: 'deja.gz', size: 5 }],
    }));
    const plan = planRetention(runs, { now: NOW, policy: POLICY, host: HOST });
    assert.deepEqual(kinds(plan, runs[0].id), []);
    assert.deepEqual(kinds(plan, runs[1].id), ['compress:transcript.jsonl', 'compress:prepare/a.json']);
    assert.deepEqual(kinds(plan, runs[2].id), ['compress:transcript.jsonl', 'compress:prepare/a.json']);
    assert.deepEqual(plan.skipped, []);
  });

  it('89 / 90 / 91 jours : compression, puis suppression du transcript (original et .gz) et du dossier préparé', () => {
    const runs = [89, 90, 91].map((days) => inventory(`20260101-030000-r${days}-0002`, {
      meta: meta(`20260101-030000-r${days}-0002`, { endedAt: daysAgo(days) }),
      transcript: { plain: 1000, gz: 300 },
      prepare: [{ rel: 'a.json', size: 10 }],
    }));
    const plan = planRetention(runs, { now: NOW, policy: POLICY, host: HOST });
    assert.deepEqual(kinds(plan, runs[0].id), ['compress:transcript.jsonl', 'compress:prepare/a.json']);
    assert.deepEqual(kinds(plan, runs[1].id), ['delete-transcript', 'delete-prepare']);
    assert.deepEqual(kinds(plan, runs[2].id), ['delete-transcript', 'delete-prepare']);
    const purge = plan.actions.find((action) => action.runId === runs[2].id && action.kind === 'delete-transcript');
    assert.deepEqual(purge && 'files' in purge ? purge.files : null, ['transcript.jsonl', 'transcript.jsonl.gz']);
  });

  it('jamais un run EN_COURS ni un meta illisible ; ni une autre machine ; parent et racine d’une suite en cours épargnés', () => {
    const running = inventory('20260801-030000-encours-0003', { meta: meta('20260801-030000-encours-0003', { status: 'EN_COURS', endedAt: null }) });
    const unreadable = inventory('20260801-030000-illisible-0004', { meta: null });
    const foreign = inventory('20260801-030000-ailleurs-0005', { meta: meta('20260801-030000-ailleurs-0005', { host: 'AUTRE-PC' }) });
    const parent = inventory('20261101-030000-parent-0006', { meta: meta('20261101-030000-parent-0006', { endedAt: daysAgo(20) }), prepare: [{ rel: 'x.json', size: 3 }] });
    const rootRun = inventory('20261101-020000-racine-0007', { meta: meta('20261101-020000-racine-0007', { endedAt: daysAgo(20) }) });
    const suite = inventory('20261124-020000-suite-0008', {
      meta: meta('20261124-020000-suite-0008', { status: 'EN_COURS', endedAt: null, parentRunId: parent.id, rootRunId: rootRun.id }),
    });
    const plan = planRetention([running, unreadable, foreign, parent, rootRun, suite], { now: NOW, policy: POLICY, host: HOST });
    assert.deepEqual(plan.actions, []);
    assert.deepEqual(Object.fromEntries(plan.skipped.map((item) => [item.runId, item.reason])), {
      [running.id]: 'en-cours', [unreadable.id]: 'meta-illisible', [foreign.id]: 'autre-machine',
      [parent.id]: 'suite-en-cours', [rootRun.id]: 'suite-en-cours', [suite.id]: 'en-cours',
    });
  });

  it('endedAt absent sur un run fini : âge compté depuis createdAt', () => {
    const run = inventory('20261101-030000-sansfin-0009', { meta: meta('20261101-030000-sansfin-0009', { endedAt: null, createdAt: daysAgo(10) }) });
    assert.deepEqual(kinds(planRetention([run], { now: NOW, policy: POLICY, host: HOST }), run.id), ['compress:transcript.jsonl']);
  });

  it('rien à faire : déjà compressé, déjà purgé ; seuils de la configuration validés', () => {
    const done = inventory('20261101-030000-fait-0010', { meta: meta('20261101-030000-fait-0010', { endedAt: daysAgo(20) }), transcript: { plain: null, gz: 200 } });
    const purged = inventory('20260701-030000-purge-0011', { transcript: { plain: null, gz: null } });
    assert.deepEqual(planRetention([done, purged], { now: NOW, policy: POLICY, host: HOST }).actions, []);
    const parsed = parseConfig('retentionCompressAfterDays: 3\nretentionDeleteAfterDays: 0\n');
    assert.equal(parsed.values.retentionCompressAfterDays, 3);
    assert.equal(parsed.values.retentionDeleteAfterDays, 90, 'valeur hors bornes : défaut');
    assert.deepEqual(parsed.issues.map((issue) => issue.id), ['config:retentionDeleteAfterDays']);
  });

  it('horloge : endedAt ou createdAt dans le futur, run écarté avec la raison « horloge » ; id récent : rien', () => {
    const future = inventory('20260101-030000-futur-0012', { meta: meta('20260101-030000-futur-0012', { endedAt: new Date(NOW + DAY_MS).toISOString() }) });
    const created = inventory('20260101-030000-futur-0013', { meta: meta('20260101-030000-futur-0013', { createdAt: new Date(NOW + 2 * DAY_MS).toISOString() }) });
    const recentId = inventory('20261123-030000-recent-0014');
    const plan = planRetention([future, created, recentId], { now: NOW, policy: POLICY, host: HOST });
    assert.deepEqual(plan.actions, [], 'aucune action, ni suppression ni compression');
    assert.deepEqual(plan.skipped, [{ runId: future.id, reason: 'horloge' }, { runId: created.id, reason: 'horloge' }]);
    assert.match(reportLines(plan, { outcomes: [], deferred: [] }).join('\n'), /horloge \(date dans le futur\) : 2/);
  });

  it('plafond de suppressions : au-delà, PARTIEL et aucune suppression, la compression continue', () => {
    const old = [1, 2, 3].map((n) => inventory(`20260101-030000-vieux${n}-0015`, { prepare: [{ rel: 'a.json', size: 4 }] }));
    const young = inventory('20260101-030000-jeune-0016', { meta: meta('20260101-030000-jeune-0016', { endedAt: daysAgo(10) }) });
    const plan = planRetention([...old, young], { now: NOW, policy: POLICY, host: HOST, maxDeletes: 2 });
    assert.deepEqual(plan.heldDeletes, { runs: 3, cap: 2 });
    assert.deepEqual(plan.actions.map((action) => `${action.runId}:${action.kind}`), [`${young.id}:compress`]);
    const lines = reportLines(plan, { outcomes: [], deferred: [] });
    assert.match(lines[0], /^STATUT: PARTIEL — 3 run\(s\) à purger, au-delà du plafond de 2 par passe : aucune suppression/);
    assert.equal(planRetention(old, { now: NOW, policy: POLICY, host: HOST, maxDeletes: 3 }).heldDeletes, null, 'sous le plafond : purge');
  });

  it('la passe elle-même (AGENTICOS_RUN_ID) n’est ni examinée ni comptée parmi les écartés', () => {
    const self = inventory('20261124-030000-prune-runs-0017', { meta: meta('20261124-030000-prune-runs-0017', { status: 'EN_COURS', endedAt: null }) });
    const plan = planRetention([self, inventory('20260101-030000-autre-0018')], { now: NOW, policy: POLICY, host: HOST, selfRunId: self.id });
    assert.equal(plan.examined, 1);
    assert.deepEqual(plan.skipped, []);
  });

  it('.gz déjà présent : compressé seulement s’il est de la rétention (preparedGz) ; lien : run écarté ; temporaires vieux d’un jour', () => {
    const id = '20260101-030000-gz-0019';
    const run = inventory(id, {
      meta: meta(id, { endedAt: daysAgo(10) }),
      transcript: { plain: null, gz: 10 },
      prepare: [{ rel: 'a.json', size: 3 }, { rel: 'a.json.gz', size: 2 }, { rel: 'b.json', size: 3 }, { rel: 'b.json.gz', size: 2 }],
      retention: { schemaVersion: 1, compressedAt: daysAgo(3), purgedAt: null, preparedGz: ['b.json'] },
      temps: [
        { file: 'transcript.jsonl.gz.123.tmp', size: 5, mtimeMs: NOW - 2 * DAY_MS },
        { file: 'prepare/a.json.gz.456.tmp', size: 5, mtimeMs: NOW - 60_000 },
      ],
    });
    assert.deepEqual(kinds(planRetention([run], { now: NOW, policy: POLICY, host: HOST }), id), ['remove-temp', 'compress:prepare/b.json']);
    const linked = inventory('20260101-030000-lien-0020', { linked: true });
    assert.deepEqual(planRetention([linked], { now: NOW, policy: POLICY, host: HOST }).skipped, [{ runId: linked.id, reason: 'lien' }]);
  });
});

/** Crée un run fini dans runsDir, avec transcript, CR et fichiers préparés facultatifs. */
function makeRun(id: string, options: { endedDaysAgo: number; transcript?: Buffer; prepare?: Record<string, string>; runner?: string } = { endedDaysAgo: 10 }): string {
  const dir = path.join(runsDir, id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(runMeta(id, {
    status: 'OK', host: HOST, createdAt: new Date(NOW - options.endedDaysAgo * DAY_MS - 60_000).toISOString(),
    endedAt: new Date(NOW - options.endedDaysAgo * DAY_MS).toISOString(), pid: null,
  }), null, 2));
  writeFileSync(path.join(dir, 'report.md'), '---\nstatut: OK\n---\n\nCompte rendu de la routine.\n');
  writeFileSync(path.join(dir, 'transcript.jsonl'), options.transcript ?? AUDIT);
  for (const [rel, content] of Object.entries(options.prepare ?? {})) {
    const file = path.join(dir, 'prepare', ...rel.split('/'));
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, content);
  }
  return dir;
}

/** Plan restreint à quelques runs, à `now` injecté. */
const planFor = (ids: string[], now = NOW) =>
  planRetention(scanRetention(runsDir).filter((run) => ids.includes(run.id)), { now, policy: POLICY, host: HOST });

const noSleep: FsOps = { ...nodeFsOps, sleep: () => {} };

describe('écriture sûre : compression, vérification, verrou simulé', () => {
  it('compression puis décompression : octets identiques, original retiré, aucun temporaire', () => {
    const dir = mkdtempSync(path.join(scratch, 'fichier-'));
    const file = path.join(dir, 'transcript.jsonl');
    writeFileSync(file, AUDIT);
    const packed = compressFile(file, noSleep);
    assert.ok(packed.ok && packed.after < packed.before, JSON.stringify(packed));
    assert.deepEqual(readdirSync(dir), ['transcript.jsonl.gz']);
    const restored = decompressFile(`${file}.gz`, noSleep);
    assert.ok(restored.ok);
    assert.deepEqual(readdirSync(dir), ['transcript.jsonl']);
    assert.ok(readFileSync(file).equals(AUDIT));
  });

  it('renommage toujours verrouillé : échec borné, original intact, ni .gz ni temporaire', () => {
    const dir = mkdtempSync(path.join(scratch, 'verrou-'));
    const file = path.join(dir, 'transcript.jsonl');
    writeFileSync(file, AUDIT);
    let attempts = 0;
    const locked: FsOps = { ...noSleep, rename: () => { attempts += 1; throw Object.assign(new Error('verrouillé'), { code: 'EBUSY' }); } };
    const result = compressFile(file, locked);
    assert.equal(result.ok, false);
    assert.ok(attempts > 1, 'réessais bornés');
    assert.deepEqual(readdirSync(dir), ['transcript.jsonl']);
    assert.ok(readFileSync(file).equals(AUDIT));
  });

  it('original verrouillé après le renommage : les deux restent, le lecteur prend l’original complet', () => {
    const id = '20261110-030000-garde-a001';
    const dir = makeRun(id, { endedDaysAgo: 10 });
    const locked: FsOps = { ...noSleep, unlink: () => { throw Object.assign(new Error('verrouillé'), { code: 'EPERM' }); } };
    const result = compressFile(path.join(dir, 'transcript.jsonl'), locked);
    assert.deepEqual(result.ok ? null : result.kept, true);
    assert.deepEqual(readdirSync(dir).filter((name) => name.startsWith('transcript')).sort(), ['transcript.jsonl', 'transcript.jsonl.gz']);
    const read = readTranscriptLines(id, 0, 64 * 1024 * 1024);
    assert.equal(read.error, undefined);
    assert.equal(read.lines.map((line) => `${line.text}\n`).join(''), AUDIT.toString('utf8'));
    // Passe suivante : la copie existante (de la rétention) est vérifiée, jamais écrasée, et l'original enfin retiré.
    const report = compressFile(path.join(dir, 'transcript.jsonl'), noSleep, { owned: true });
    assert.ok(report.ok);
    assert.deepEqual(readdirSync(dir).filter((name) => name.startsWith('transcript')), ['transcript.jsonl.gz']);
  });

  it('exécution : un fichier préparé verrouillé n’empêche pas les autres, le CR dit l’échec, rien d’illisible', async () => {
    const id = '20261110-030000-partiel-a002';
    makeRun(id, { endedDaysAgo: 10, prepare: { 'a.json': '{"a":1}', 'b.json': '{"b":2}' } });
    const target = path.join(runsDir, id, 'prepare', 'b.json.gz');
    const ops: FsOps = {
      ...noSleep,
      rename: (from, to) => {
        if (to === target) throw Object.assign(new Error('verrouillé'), { code: 'EBUSY' });
        nodeFsOps.rename(from, to);
      },
    };
    const report = await executeRetention(planFor([id]), { ops, lockDir, hasActiveSuite: () => false, now: () => NOW });
    const failed = report.outcomes.filter((outcome) => !outcome.ok);
    assert.equal(failed.length, 1);
    assert.equal(failed[0].action.kind === 'compress' && failed[0].action.file, 'prepare/b.json');
    assert.deepEqual(readdirSync(path.join(runsDir, id, 'prepare')).sort(), ['a.json.gz', 'b.json']);
    assert.equal(readFileSync(path.join(runsDir, id, 'prepare', 'b.json'), 'utf8'), '{"b":2}');
  });
});

/** App sur l'index réel du dossier des runs (sans surveillance), requêtes en mémoire. */
function appOn(index: RunIndex) {
  const marks = new MarksStore({ index });
  const app = createApp({ index, marks, search: new SearchIndex(), distDir: scratch, getPort: () => 1 });
  const get = async (target: string) => {
    const response = await app.request(target, { headers: { host: '127.0.0.1:1' } });
    return { status: response.status, text: await response.text() };
  };
  return { get, json: async (target: string) => JSON.parse((await get(target)).text) };
}

/** Toutes les étapes d'un run, page après page. */
async function allSteps(json: (target: string) => Promise<any>, id: string) {
  const steps: unknown[] = [];
  let from = 0;
  for (let page = 0; page < 100; page++) {
    const body = await json(`/api/runs/${id}/steps?from=${from}`);
    assert.equal(body.error, undefined, body.error);
    steps.push(...body.steps);
    from = body.to;
    if (!body.more) break;
  }
  return steps;
}

describe('lecteurs : transcript compressé lu comme l’original, purge sans perte d’historique', () => {
  it('après compression : étapes, transcript brut et détail identiques ; index à jour', async () => {
    const id = '20261110-030000-lecture-b001';
    makeRun(id, { endedDaysAgo: 10, prepare: { '_manifeste.json': '{"ok":true}' } });
    const index = new RunIndex({ watch: false });
    index.start();
    try {
      const { get, json } = appOn(index);
      const stepsBefore = await allSteps(json, id);
      const rawBefore = (await get(`/api/runs/${id}/transcript`)).text;
      assert.ok(stepsBefore.length > 0);

      const report = await executeRetention(planFor([id]), { lockDir, hasActiveSuite: () => false, now: () => NOW });
      assert.ok(report.outcomes.every((outcome) => outcome.ok), JSON.stringify(report.outcomes));
      assert.deepEqual(readdirSync(path.join(runsDir, id)).filter((name) => name.startsWith('transcript')), ['transcript.jsonl.gz']);
      assert.deepEqual(readdirSync(path.join(runsDir, id, 'prepare')), ['_manifeste.json.gz']);
      assert.deepEqual(readRetention(id)?.preparedGz, ['_manifeste.json']);
      index.ingest(id);

      assert.deepEqual(await allSteps(json, id), stepsBefore);
      const raw = await get(`/api/runs/${id}/transcript`);
      assert.equal(raw.status, 200);
      assert.equal(raw.text, rawBefore);
      assert.equal(raw.text, AUDIT.toString('utf8'));
      const detail = await json(`/api/runs/${id}`);
      assert.equal(detail.hasTranscript, true);
      assert.equal(detail.transcriptPurgedAt, null);
      assert.match(detail.report.body, /Compte rendu de la routine/);
    } finally {
      index.stop();
    }
  });

  it('après 90 jours : run toujours listé, CR lisible, journal « purgé » sans erreur ; meta, CR et marques gardés', async () => {
    const id = '20260801-030000-purge-b002';
    const dir = makeRun(id, { endedDaysAgo: 95, prepare: { 'a.json': '{}' } });
    writeFileSync(path.join(dir, 'marks.json'), JSON.stringify({ readAt: daysAgo(94) }));
    const report = await executeRetention(planFor([id]), { lockDir, hasActiveSuite: () => false, now: () => NOW });
    assert.ok(report.outcomes.every((outcome) => outcome.ok), JSON.stringify(report.outcomes));
    assert.deepEqual(readdirSync(dir).sort(), ['marks.json', 'meta.json', 'report.md', 'retention.json']);
    assert.ok(!existsSync(path.join(dir, PREPARE_PURGE_DIR)));
    const index = new RunIndex({ watch: false });
    index.start();
    try {
      const { get, json } = appOn(index);
      assert.ok(index.list().some((run) => run.folder === id), 'historique toujours indexé');
      const detail = await json(`/api/runs/${id}`);
      assert.equal(detail.status, 'OK');
      assert.equal(detail.hasTranscript, false);
      assert.equal(detail.transcriptPurgedAt, new Date(NOW).toISOString());
      assert.match(detail.report.body, /Compte rendu de la routine/);
      assert.equal(detail.marks.readAt, daysAgo(94));
      const steps = await json(`/api/runs/${id}/steps`);
      assert.deepEqual({ steps: steps.steps, more: steps.more, error: steps.error }, { steps: [], more: false, error: undefined });
      assert.equal((await get(`/api/runs/${id}/transcript`)).status, 404);
    } finally {
      index.stop();
    }
  });

  it('une suite démarrée entre le plan et l’action : fichiers préparés du parent laissés tels quels', async () => {
    const id = '20261110-030000-occupe-b003';
    makeRun(id, { endedDaysAgo: 10, prepare: { 'a.json': '{}' } });
    const report = await executeRetention(planFor([id]), { lockDir, hasActiveSuite: (runId) => runId === id, now: () => NOW });
    assert.deepEqual(report.deferred, [{ runId: id, reason: 'suite-en-cours' }]);
    assert.deepEqual(readdirSync(path.join(runsDir, id, 'prepare')), ['a.json']);
  });
});

/** Instantané d'une arborescence : chemin, taille, date de modification. */
function tree(dir: string): string[] {
  const out: string[] = [];
  const walk = (current: string) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      const stats = statSync(full);
      out.push(`${path.relative(dir, full)}|${entry.isDirectory() ? 'd' : stats.size}|${stats.mtimeMs}`);
      if (entry.isDirectory()) walk(full);
    }
  };
  walk(dir);
  return out.sort();
}

describe('agenticos prune (CLI)', () => {
  it('--dry-run : plan et octets en jeu imprimés, aucune écriture (arborescence identique)', () => {
    const dryRuns = path.join(scratch, 'dry-runs');
    const write = (id: string, days: number, status = 'OK') => {
      const dir = path.join(dryRuns, id);
      mkdirSync(path.join(dir, 'prepare'), { recursive: true });
      writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(runMeta(id, { status, host: HOST, createdAt: new Date(Date.now() - days * DAY_MS).toISOString(), endedAt: status === 'EN_COURS' ? null : new Date(Date.now() - days * DAY_MS).toISOString() })));
      writeFileSync(path.join(dir, 'report.md'), 'CR\n');
      writeFileSync(path.join(dir, 'transcript.jsonl'), AUDIT);
      writeFileSync(path.join(dir, 'prepare', 'x.json'), '{"x":1}');
    };
    write('20261101-030000-vieux-c001', 10);
    write('20260701-030000-tresvieux-c002', 120);
    write('20261124-030000-encours-c003', 10, 'EN_COURS');
    mkdirSync(path.join(dryRuns, '20261101-030000-casse-c004'));
    writeFileSync(path.join(dryRuns, '20261101-030000-casse-c004', 'meta.json'), '{ pas du json');
    const config = path.join(scratch, 'config-dry.yaml');
    writeFileSync(config, 'retentionCompressAfterDays: 3\n');
    const before = tree(dryRuns);
    const result = spawnSync(process.execPath, [cli, 'prune', '--dry-run'], {
      cwd: tmpdir(), encoding: 'utf8', timeout: 60_000,
      env: { ...process.env, AGENTICOS_RUNS_DIR: dryRuns, AGENTICOS_LOCK_DIR: lockDir, AGENTICOS_CONFIG: config },
    });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(tree(dryRuns), before, 'aucune écriture');
    const lines = result.stdout.split(/\r?\n/);
    assert.match(lines[0], /^STATUT: OK/);
    assert.match(result.stdout, /compression après 3 j, suppression après 90 j/);
    assert.match(result.stdout, /Runs examinés : 4/);
    assert.match(result.stdout, /Runs écartés : 2 \(meta\.json illisible : 1, en cours : 1\)/);
    assert.match(result.stdout, /À compresser : 1 run\(s\), 2 fichier\(s\)/);
    assert.match(result.stdout, /À supprimer : 1 run\(s\)/);
    assert.match(result.stdout, /20261101-030000-vieux-c001 : compresser prepare\/x\.json/);
  });

  it('action prune-runs du registre racine (forme planifiée) : un run OK dont le CR dit les octets gagnés', () => {
    const pruneRuns = path.join(scratch, 'prune-runs');
    const old = '20261101-030000-ancien-c005';
    const dir = path.join(pruneRuns, old);
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(runMeta(old, { status: 'OK', host: HOST, createdAt: new Date(Date.now() - 10 * DAY_MS).toISOString(), endedAt: new Date(Date.now() - 10 * DAY_MS).toISOString() })));
    writeFileSync(path.join(dir, 'report.md'), 'CR\n');
    writeFileSync(path.join(dir, 'transcript.jsonl'), AUDIT);
    const config = path.join(scratch, 'config-prune.yaml');
    writeFileSync(config, '# défauts\n');
    const result = spawnSync(process.execPath, [cli, 'run', 'prune-runs'], {
      cwd: tmpdir(), encoding: 'utf8', timeout: 120_000,
      env: { ...process.env, AGENTICOS_RUNS_DIR: pruneRuns, AGENTICOS_LOCK_DIR: lockDir, AGENTICOS_CONFIG: config },
    });
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
    const id = /^Run (\S+)/m.exec(result.stdout)?.[1];
    assert.ok(id?.includes('-prune-runs-'), result.stdout);
    const report = readFileSync(path.join(pruneRuns, id!, 'report.md'), 'utf8');
    assert.match(report, /Octets gagnés : \d/);
    assert.match(report, /Compressés : 1 run\(s\), 1 fichier\(s\)/);
    assert.match(report, /Runs écartés : aucun/, 'la passe elle-même n’est pas comptée');
    assert.deepEqual(readdirSync(dir).filter((name) => name.startsWith('transcript')), ['transcript.jsonl.gz']);
  });

  it('argument en trop : erreur d’usage (code 2)', () => {
    const result = spawnSync(process.execPath, [cli, 'prune', 'tout'], { encoding: 'utf8', env: { ...process.env, AGENTICOS_RUNS_DIR: path.join(scratch, 'vide') } });
    assert.equal(result.status, 2);
  });
});

describe('suite d’un run dont prepare/ est compressé (CLI, faux claude)', () => {
  const prepDir = path.join(fixtures, 'prepare');
  const registryFile = path.join(prepDir, 'actions.yaml');
  const fakeClaude = path.join(fixtures, 'fake-claude.mjs');
  const SID = '0f8e2c1a-1111-4222-8333-44445555dddd';
  let config: string;
  let out: string;

  before(() => {
    config = path.join(scratch, 'claude-config');
    out = path.join(scratch, 'out');
    for (const dir of [out, path.join(config, 'projects', 'C--fixtures-prepare')]) mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(config, 'projects', 'C--fixtures-prepare', `${SID}.jsonl`), '{}\n');
  });

  function cliRun(args: string[], extra: NodeJS.ProcessEnv = {}, input?: string) {
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      AGENTICOS_RUNS_DIR: runsDir, AGENTICOS_LOCK_DIR: lockDir, AGENTICOS_CLAUDE: fakeClaude, CLAUDE_CONFIG_DIR: config,
      FAKE_CLAUDE_ARGS: path.join(out, 'args.json'), FAKE_CLAUDE_STDIN: path.join(out, 'stdin.txt'),
      ...extra,
    };
    const result = spawnSync(process.execPath, [cli, ...args, '--registry', registryFile], {
      cwd: tmpdir(), encoding: 'utf8', env, ...(input !== undefined && { input }), timeout: 90_000,
    });
    return { code: result.status, stdout: result.stdout, stderr: result.stderr, id: /^Run (\S+)/m.exec(result.stdout)?.[1] };
  }

  it('décompression à la demande sous le verrou, contenu identique, --add-dir inchangé ; la passe suivante recompresse', async () => {
    const first = cliRun(['run', 'prep-ok'], { FAKE_CLAUDE_SESSION_ID: SID });
    assert.equal(first.code, 0, first.stderr);
    const parentDir = path.join(runsDir, first.id!, 'prepare');
    const original = Object.fromEntries(readdirSync(parentDir).map((name) => [name, readFileSync(path.join(parentDir, name))]));
    assert.ok(Object.keys(original).length > 0);

    // Le parent a 8 jours pour la rétention (horloge injectée) : son dossier préparé passe en .gz.
    const later = Date.now() + 8 * DAY_MS;
    const report = await executeRetention(planFor([first.id!], later), { lockDir, now: () => later });
    assert.ok(report.outcomes.length > 0 && report.outcomes.every((outcome) => outcome.ok), JSON.stringify(report));
    assert.ok(readdirSync(parentDir).every((name) => name.endsWith('.gz')));

    const next = cliRun(['continue', first.id!], {}, 'Précise le point 2.');
    assert.equal(next.code, 0, next.stderr);
    const suite = await waitRunFinal(runsDir, next.id!);
    assert.equal(suite.status, 'OK');
    const args = JSON.parse(readFileSync(path.join(out, 'args.json'), 'utf8')) as string[];
    assert.deepEqual(args.slice(args.indexOf('--add-dir')), ['--add-dir', parentDir], 'mêmes droits : le seul dossier du parent');
    assert.deepEqual(readdirSync(parentDir).sort(), Object.keys(original).sort());
    for (const [name, content] of Object.entries(original)) assert.ok(readFileSync(path.join(parentDir, name)).equals(content), name);

    // Suite finie : la passe suivante recompresse le parent ; tant qu'elle tournait, il était épargné.
    const again = planFor([first.id!], later);
    assert.ok(again.actions.some((action) => action.kind === 'compress' && action.file.startsWith('prepare/')));
  });

  it('entrée perdue dans retention.json : suite refusée (code 2), aucun run créé, rien de détruit', async () => {
    const first = cliRun(['run', 'prep-ok'], { FAKE_CLAUDE_SESSION_ID: SID });
    assert.equal(first.code, 0, first.stderr);
    const later = Date.now() + 8 * DAY_MS;
    const report = await executeRetention(planFor([first.id!], later), { lockDir, now: () => later });
    assert.ok(report.outcomes.length > 0 && report.outcomes.every((outcome) => outcome.ok), JSON.stringify(report));
    const file = path.join(runsDir, first.id!, 'retention.json');
    const record = JSON.parse(readFileSync(file, 'utf8'));
    const lost: string = record.preparedGz[0];
    record.preparedGz = record.preparedGz.slice(1);
    writeFileSync(file, JSON.stringify(record));
    const runsBefore = readdirSync(runsDir).sort();
    const next = cliRun(['continue', first.id!], {}, 'Précise le point 2.');
    assert.equal(next.code, 2, `${next.stdout}\n${next.stderr}`);
    const escaped = lost.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    assert.match(next.stderr, new RegExp(`Continuer impossible : dossier préparé de ${first.id} non restauré \\(${escaped}\\.gz : copie compressée absente de retention\\.json`));
    assert.deepEqual(readdirSync(runsDir).sort(), runsBefore, 'aucun run créé');
    assert.ok(existsSync(path.join(runsDir, first.id!, 'prepare', `${lost}.gz`)), 'rien de détruit');
  });

  it('restauration impossible (copie illisible) : raison du refus, rien de détruit', () => {
    const id = '20261110-030000-refus-d001';
    makeRun(id, { endedDaysAgo: 10, prepare: { 'a.json': '{}' } });
    writeFileSync(path.join(runsDir, id, 'retention.json'), JSON.stringify({ schemaVersion: 1, compressedAt: null, purgedAt: null, preparedGz: ['a.json'] }));
    rmSync(path.join(runsDir, id, 'prepare', 'a.json'));
    writeFileSync(path.join(runsDir, id, 'prepare', 'a.json.gz'), 'pas du gzip');
    assert.match(restorePreparedDir(id) ?? '', /non restauré \(a\.json : lecture/);
    assert.ok(existsSync(path.join(runsDir, id, 'prepare', 'a.json.gz')), 'rien de détruit');
  });
});

/** Identifiant de run à l'heure locale d'une date réelle (fenêtre de 48 h de l'anti-doublon). */
function localId(date: Date, tag: string): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}-${tag}`;
}

const retentionUrl = pathToFileURL(path.join(root, 'src', 'runs', 'retention.ts')).href;
const lockUrl = pathToFileURL(path.join(root, 'src', 'runs', 'lock.ts')).href;

/** État du verrou de la file vu d'un autre process, au moment de l'appel : « libre » ou « pris ». */
function lockStateFromOutside(): string {
  const script = path.join(scratch, 'sonde-verrou.mjs');
  if (!existsSync(script)) {
    writeFileSync(script, [
      `import { acquireQueueLock } from ${JSON.stringify(lockUrl)};`,
      'try {',
      '  const lock = await acquireQueueLock({ waitMs: 0, lockDir: process.argv[2] });',
      '  lock.release();',
      "  console.log('libre');",
      '} catch (error) {',
      "  console.log(error && error.name === 'LockTimeoutError' ? 'pris' : `erreur ${error}`);",
      '}',
    ].join('\n'));
  }
  const result = spawnSync(process.execPath, [script, lockDir], { encoding: 'utf8', timeout: 60_000 });
  return result.stdout.trim() || `erreur ${result.stderr}`;
}

describe('verrous : la file reste disponible pendant une passe, une passe à la fois', () => {
  it('lecture, gzip et temporaire hors du verrou de la file ; renommage sous le verrou', async () => {
    const id = '20261110-030000-verrou-e001';
    makeRun(id, { endedDaysAgo: 10, prepare: { 'a.json': '{"a":1}' } });
    const seen: Record<string, string> = {};
    const ops: FsOps = {
      ...noSleep,
      writeFile: (file, data) => {
        nodeFsOps.writeFile(file, data);
        if (file.endsWith('.tmp') && file.includes(`${path.sep}prepare${path.sep}`)) seen.prepareTemp ??= lockStateFromOutside();
        else if (file.endsWith('.tmp')) seen.transcriptTemp ??= lockStateFromOutside();
      },
      rename: (from, to) => {
        if (to.endsWith(`${path.sep}a.json.gz`)) seen.prepareRename ??= lockStateFromOutside();
        nodeFsOps.rename(from, to);
      },
    };
    const report = await executeRetention(planFor([id]), { ops, lockDir, hasActiveSuite: () => false, now: () => NOW, pause: async () => {} });
    assert.ok(report.outcomes.every((outcome) => outcome.ok), JSON.stringify(report.outcomes));
    assert.deepEqual(seen, { transcriptTemp: 'libre', prepareTemp: 'libre', prepareRename: 'pris' });
  });

  it('un preneur du verrou qui attend l’obtient pendant une passe de plusieurs fichiers, avant la fin', async () => {
    const id = '20261110-030000-concurrent-e002';
    makeRun(id, { endedDaysAgo: 10, prepare: { 'a.json': '1', 'b.json': '2', 'c.json': '3', 'd.json': '4' } });
    let renamed = 0;
    let acquiredAfter: number | null = null;
    let competitor: Promise<void> | null = null;
    const ops: FsOps = {
      ...noSleep,
      rename: (from, to) => {
        nodeFsOps.rename(from, to);
        if (!to.includes(`${path.sep}prepare${path.sep}`)) return;
        renamed += 1;
        // Le preneur se présente pendant que la passe tient le verrou (premier fichier préparé).
        competitor ??= acquireQueueLock({ lockDir, waitMs: 30_000 }).then((lock) => {
          acquiredAfter = renamed;
          lock.release();
        });
      },
    };
    // La pause hors du verrou attend que le preneur soit passé : elle ne finit que si le verrou est libre entre deux fichiers.
    const report = await executeRetention(planFor([id]), {
      ops, lockDir, hasActiveSuite: () => false, now: () => NOW, pause: async () => { if (competitor) await competitor; },
    });
    assert.ok(report.outcomes.every((outcome) => outcome.ok), JSON.stringify(report.outcomes));
    assert.equal(renamed, 4);
    assert.equal(acquiredAfter, 1, 'obtenu après le premier fichier, avant les trois autres');
  });

  it('une passe déjà en cours (verrou prune tenu) : seconde passe refusée, rien touché, PARTIEL', async () => {
    const id = '20261110-030000-double-e003';
    makeRun(id, { endedDaysAgo: 10, prepare: { 'a.json': '{}' } });
    const before = tree(path.join(runsDir, id));
    let held: QueueLock | null = null;
    try {
      held = await acquireQueueLock({ lockDir, name: 'prune', waitMs: 5_000 });
      const plan = planFor([id]);
      const report = await executeRetention(plan, { lockDir, hasActiveSuite: () => false, now: () => NOW });
      assert.equal(report.refused, PRUNE_BUSY);
      assert.deepEqual(report.outcomes, []);
      assert.deepEqual(tree(path.join(runsDir, id)), before);
      assert.match(reportLines(plan, report)[0], /^STATUT: PARTIEL — une autre passe de rétention tourne déjà/);
    } finally {
      held?.release();
    }
    const report = await executeRetention(planFor([id]), { lockDir, hasActiveSuite: () => false, now: () => NOW });
    assert.equal(report.refused, null, 'verrou rendu : la passe suivante passe');
  });

  it('un meta récent corrompu compte comme une suite active (prudence) ; un meta final, non', () => {
    const other = path.join(scratch, 'runs-corrompus');
    const id = localId(new Date(), 'casse-e004');
    mkdirSync(path.join(other, id), { recursive: true });
    writeFileSync(path.join(other, id, 'meta.json'), '{ pas du json');
    const saved = process.env.AGENTICOS_RUNS_DIR;
    process.env.AGENTICOS_RUNS_DIR = other;
    try {
      assert.equal(hasActiveSuite('20261110-030000-parent-e004'), true);
      writeFileSync(path.join(other, id, 'meta.json'), JSON.stringify(runMeta(id, { status: 'OK', host: HOST, pid: null })));
      assert.equal(hasActiveSuite('20261110-030000-parent-e004'), false);
    } finally {
      process.env.AGENTICOS_RUNS_DIR = saved;
    }
  });
});

describe('restauration : entrées perdues ou forgées, sans retention.json, bombe de décompression', () => {
  it('compressedAt posé et .gz hors liste sans original : refus, rien de détruit', async () => {
    const id = '20261110-030000-horsliste-e005';
    makeRun(id, { endedDaysAgo: 10, prepare: { 'a.json': 'A', 'b.json': 'B' } });
    await executeRetention(planFor([id]), { lockDir, hasActiveSuite: () => false, now: () => NOW });
    const record = readRetention(id)!;
    assert.deepEqual(record.preparedGz, ['a.json', 'b.json']);
    writeFileSync(path.join(runsDir, id, 'retention.json'), JSON.stringify({ ...record, preparedGz: ['a.json'] }));
    assert.match(restorePreparedDir(id) ?? '', /non restauré \(b\.json\.gz : copie compressée absente de retention\.json et original introuvable\)/);
    assert.ok(existsSync(path.join(runsDir, id, 'prepare', 'b.json.gz')), 'rien de détruit');
  });

  it('sans retention.json : rien n’est décompressé (un .gz du fournisseur reste tel quel), suite permise', () => {
    const id = '20261110-030000-sansfichier-e006';
    makeRun(id, { endedDaysAgo: 10, prepare: { 'x.json': '{}' } });
    writeFileSync(path.join(runsDir, id, 'prepare', 'fournisseur.json.gz'), gzipSync('{"f":1}'));
    const before = tree(path.join(runsDir, id));
    assert.equal(restorePreparedDir(id), null);
    assert.deepEqual(tree(path.join(runsDir, id)), before);
  });

  it('retention.json forgé : chemin avec .. ou passant par une jonction ignoré avec avertissement, rien hors du run', () => {
    const id = '20261110-030000-forge-e010';
    const dir = makeRun(id, { endedDaysAgo: 10, prepare: { 'a.json': 'A' } });
    const outside = mkdtempSync(path.join(scratch, 'dehors-forge-'));
    writeFileSync(path.join(outside, 'b.json.gz'), gzipSync('B'));
    symlinkSync(outside, path.join(dir, 'prepare', 'sub'), 'junction');
    writeFileSync(path.join(dir, 'prepare', 'a.json.gz'), gzipSync('A2'));
    rmSync(path.join(dir, 'prepare', 'a.json'));
    writeFileSync(path.join(dir, 'retention.json'), JSON.stringify({ schemaVersion: 1, compressedAt: null, purgedAt: null, preparedGz: ['sub/b.json', '../../meta.json', 'a.json'] }));
    const warnings: string[] = [];
    assert.equal(restorePreparedDir(id, nodeFsOps, (line) => warnings.push(line)), null);
    assert.equal(warnings.length, 2, warnings.join('\n'));
    assert.ok(warnings.some((line) => /« \.\.\/\.\.\/meta\.json » ignorée/.test(line)), warnings.join('\n'));
    assert.ok(warnings.some((line) => /« sub\/b\.json » ignorée \(lien symbolique ou jonction refusé\)/.test(line)), warnings.join('\n'));
    assert.deepEqual(readdirSync(outside), ['b.json.gz'], 'rien décompressé hors du run');
    assert.equal(readFileSync(path.join(dir, 'prepare', 'a.json'), 'utf8'), 'A2', 'l’entrée sûre est restaurée');
  });

  it('bombe de décompression : au-delà de 64 Mo, suite refusée, aucun fichier ni temporaire écrit', () => {
    const id = '20261110-030000-bombe-e011';
    const dir = makeRun(id, { endedDaysAgo: 10 });
    mkdirSync(path.join(dir, 'prepare'));
    writeFileSync(path.join(dir, 'prepare', 'big.json.gz'), gzipSync(Buffer.alloc(65 * 1024 * 1024)));
    writeFileSync(path.join(dir, 'retention.json'), JSON.stringify({ schemaVersion: 1, compressedAt: daysAgo(1), purgedAt: null, preparedGz: ['big.json'] }));
    assert.match(restorePreparedDir(id) ?? '', /non restauré \(big\.json : fichier décompressé au-delà de 64 Mo\)/);
    assert.deepEqual(readdirSync(path.join(dir, 'prepare')), ['big.json.gz']);
  });
});

describe('lecteurs : plafonds de décompression et cache borné en octets', () => {
  it('transcript compressé au-delà de 32 Mo : « journal trop gros pour être affiché », sans lecture', async () => {
    const id = '20261110-030000-gros-e012';
    const dir = makeRun(id, { endedDaysAgo: 10 });
    rmSync(path.join(dir, 'transcript.jsonl'));
    writeFileSync(path.join(dir, 'transcript.jsonl.gz'), gzipSync(Buffer.alloc(33 * 1024 * 1024, '{}\n')));
    assert.equal(readTranscriptLines(id, 0).error, TRANSCRIPT_TOO_BIG);
    const index = new RunIndex({ watch: false });
    index.start();
    try {
      const { json } = appOn(index);
      const steps = await json(`/api/runs/${id}/steps`);
      assert.match(steps.error, /journal trop gros pour être affiché/);
    } finally {
      index.stop();
    }
  });

  it('cache des transcripts décompressés borné en octets cumulés', () => {
    const dir = mkdtempSync(path.join(scratch, 'cache-'));
    const files = ['a', 'b', 'c'].map((name) => {
      const file = path.join(dir, `${name}.jsonl.gz`);
      writeFileSync(file, gzipSync(AUDIT));
      return file;
    });
    const limit = AUDIT.length * 2;
    for (const file of files) assert.ok(loadCompressedTranscript(file, { cacheMaxBytes: limit }).equals(AUDIT));
    const stats = transcriptCacheStats();
    assert.ok(stats.bytes <= limit, JSON.stringify(stats));
    assert.equal(stats.entries, 2);
  });
});

describe('liens, reprises et temporaires', () => {
  it('prepare/ en jonction : run écarté (« lien ») ; jonction dans prepare/ : ni suivie ni compressée, purge sans toucher la cible', async () => {
    const outside = mkdtempSync(path.join(scratch, 'dehors-'));
    writeFileSync(path.join(outside, 'secret.json'), 'S');
    const young = '20261110-030000-jonction-e007';
    const old = '20260801-030000-jonction-e008';
    const inner = '20261110-030000-sousjonction-e009';
    symlinkSync(outside, path.join(makeRun(young, { endedDaysAgo: 10 }), 'prepare'), 'junction');
    symlinkSync(outside, path.join(makeRun(old, { endedDaysAgo: 95 }), 'prepare'), 'junction');
    symlinkSync(outside, path.join(makeRun(inner, { endedDaysAgo: 10, prepare: { 'a.json': 'A' } }), 'prepare', 'sub'), 'junction');
    const plan = planFor([young, old, inner]);
    assert.deepEqual(plan.skipped, [{ runId: old, reason: 'lien' }, { runId: young, reason: 'lien' }]);
    assert.deepEqual(kinds(plan, inner), ['compress:transcript.jsonl', 'compress:prepare/a.json']);
    const report = await executeRetention(plan, { lockDir, hasActiveSuite: () => false, now: () => NOW });
    assert.ok(report.outcomes.every((outcome) => outcome.ok), JSON.stringify(report.outcomes));
    const purge = await executeRetention(planFor([inner], NOW + 90 * DAY_MS), { lockDir, hasActiveSuite: () => false, now: () => NOW + 90 * DAY_MS });
    assert.ok(purge.outcomes.some((outcome) => outcome.action.kind === 'delete-prepare' && outcome.ok), JSON.stringify(purge.outcomes));
    assert.ok(!existsSync(path.join(runsDir, inner, 'prepare')));
    assert.deepEqual(readdirSync(outside), ['secret.json'], 'cible de la jonction intacte');
    assert.equal(readFileSync(path.join(outside, 'secret.json'), 'utf8'), 'S');
  });

  it('suppression de prepare/ interrompue : preparedGz gardé, .prepare.purge repris et vidé à la passe suivante', async () => {
    const id = '20260801-030000-purgeverrou-e013';
    const dir = makeRun(id, { endedDaysAgo: 95 });
    mkdirSync(path.join(dir, 'prepare'));
    writeFileSync(path.join(dir, 'prepare', 'a.json.gz'), gzipSync('A'));
    writeFileSync(path.join(dir, 'retention.json'), JSON.stringify({ schemaVersion: 1, compressedAt: daysAgo(80), purgedAt: null, preparedGz: ['a.json'] }));
    const locked: FsOps = { ...noSleep, removeDir: () => { throw Object.assign(new Error('verrouillé'), { code: 'EBUSY' }); } };
    const first = await executeRetention(planFor([id]), { ops: locked, lockDir, hasActiveSuite: () => false, now: () => NOW });
    assert.ok(first.outcomes.some((outcome) => outcome.action.kind === 'delete-prepare' && !outcome.ok), JSON.stringify(first.outcomes));
    assert.deepEqual(readRetention(id)?.preparedGz, ['a.json'], 'liste gardée tant que la suppression n’est pas faite');
    assert.ok(existsSync(path.join(dir, PREPARE_PURGE_DIR)) && !existsSync(path.join(dir, 'prepare')));
    const plan = planFor([id]);
    assert.deepEqual(kinds(plan, id), ['delete-prepare'], 'le reste est repris');
    const second = await executeRetention(plan, { lockDir, hasActiveSuite: () => false, now: () => NOW });
    assert.ok(second.outcomes.every((outcome) => outcome.ok), JSON.stringify(second.outcomes));
    assert.ok(!existsSync(path.join(dir, PREPARE_PURGE_DIR)));
    assert.deepEqual(readRetention(id)?.preparedGz, []);
  });

  it('temporaires abandonnés : retirés après un jour (motif strict), les récents et les autres .tmp restent', async () => {
    const id = '20261110-030000-temp-e014';
    const dir = makeRun(id, { endedDaysAgo: 10, prepare: { 'a.json': 'A' } });
    const stale = [path.join(dir, 'transcript.jsonl.gz.999.tmp'), path.join(dir, 'prepare', 'a.json.gz.998.tmp')];
    const fresh = path.join(dir, 'prepare', 'b.json.997.gunzip.tmp');
    const foreign = path.join(dir, 'prepare', 'autre.tmp');
    for (const file of [...stale, fresh, foreign]) writeFileSync(file, 'x');
    const old = (NOW - 2 * DAY_MS) / 1000;
    for (const file of [...stale, foreign]) utimesSync(file, old, old);
    const recent = (NOW - 60_000) / 1000;
    utimesSync(fresh, recent, recent);
    const report = await executeRetention(planFor([id]), { lockDir, hasActiveSuite: () => false, now: () => NOW });
    assert.ok(report.outcomes.every((outcome) => outcome.ok), JSON.stringify(report.outcomes));
    assert.equal(report.outcomes.filter((outcome) => outcome.action.kind === 'remove-temp').length, 2);
    for (const file of stale) assert.ok(!existsSync(file), file);
    assert.ok(existsSync(fresh) && existsSync(foreign));
  });

  it('process tué en pleine compression : état lisible (original complet, temporaire seul), reprise à la passe suivante', async () => {
    const id = '20261110-030000-tue-e015';
    const dir = makeRun(id, { endedDaysAgo: 10 });
    const marker = path.join(scratch, 'tue-marqueur');
    const script = path.join(scratch, 'tue.mjs');
    writeFileSync(script, [
      "import { writeFileSync } from 'node:fs';",
      `import { compressFile, nodeFsOps } from ${JSON.stringify(retentionUrl)};`,
      'const [file, marker] = process.argv.slice(2);',
      'compressFile(file, { ...nodeFsOps, rename: () => {',
      '  writeFileSync(marker, String(process.pid));',
      '  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 120_000);',
      "  throw new Error('jamais atteint');",
      '} });',
    ].join('\n'));
    let child: ChildProcess | null = null;
    try {
      child = spawn(process.execPath, [script, path.join(dir, 'transcript.jsonl'), marker], { stdio: 'ignore', windowsHide: true });
      const exited = new Promise((resolve) => child!.once('exit', resolve));
      await waitUntil(() => existsSync(marker), { what: 'compression arrêtée juste avant le renommage' });
      child.kill();
      await exited;
    } finally {
      if (child && child.exitCode === null && child.signalCode === null) child.kill();
    }
    const temps = readdirSync(dir).filter((name) => name.endsWith('.tmp'));
    assert.equal(temps.length, 1, temps.join(','));
    assert.match(temps[0], /^transcript\.jsonl\.gz\.\d+\.tmp$/);
    assert.ok(readFileSync(path.join(dir, 'transcript.jsonl')).equals(AUDIT), 'original intact');
    const read = readTranscriptLines(id, 0, 64 * 1024 * 1024);
    assert.equal(read.lines.map((line) => `${line.text}\n`).join(''), AUDIT.toString('utf8'));
    // Le lendemain : le temporaire est retiré et la compression refaite.
    const old = (NOW - 2 * DAY_MS) / 1000;
    utimesSync(path.join(dir, temps[0]), old, old);
    const report = await executeRetention(planFor([id]), { lockDir, hasActiveSuite: () => false, now: () => NOW });
    assert.ok(report.outcomes.every((outcome) => outcome.ok), JSON.stringify(report.outcomes));
    assert.deepEqual(readdirSync(dir).filter((name) => name.startsWith('transcript')), ['transcript.jsonl.gz']);
  });
});

describe('écriture sûre : jamais d’écrasement d’un .gz existant', () => {
  it('cible .gz déjà là : refus hors retention.json, fin propre si identique, refus si différente', () => {
    const dir = mkdtempSync(path.join(scratch, 'existant-'));
    const file = path.join(dir, 'a.json');
    writeFileSync(file, 'A');
    writeFileSync(`${file}.gz`, gzipSync('fournisseur'));
    const foreign = compressFile(file, noSleep);
    assert.match(foreign.ok ? '' : foreign.reason, /déjà présente, hors de retention\.json/);
    assert.equal(gunzipText(`${file}.gz`), 'fournisseur', 'jamais écrasé');
    const different = compressFile(file, noSleep, { owned: true });
    assert.match(different.ok ? '' : different.reason, /différente de l’original/);
    assert.ok(existsSync(file) && gunzipText(`${file}.gz`) === 'fournisseur');
    writeFileSync(`${file}.gz`, gzipSync('A'));
    assert.ok(compressFile(file, noSleep, { owned: true }).ok);
    assert.deepEqual(readdirSync(dir), ['a.json.gz']);
  });

  it('exécution : un fichier préparé dont le .gz existe sans être listé n’est pas planifié', () => {
    const id = '20261110-030000-existant-e016';
    const dir = makeRun(id, { endedDaysAgo: 10, prepare: { 'a.json': 'A', 'b.json': 'B' } });
    writeFileSync(path.join(dir, 'prepare', 'a.json.gz'), gzipSync('autre'));
    assert.deepEqual(kinds(planFor([id]), id), ['compress:transcript.jsonl', 'compress:prepare/b.json']);
  });
});

function gunzipText(file: string): string {
  return decompressText(readFileSync(file));
}

function decompressText(buffer: Buffer): string {
  return gunzipSyncLocal(buffer).toString('utf8');
}

describe('restauration pour une suite : hors du verrou, puis constat borné sous le verrou', () => {
  it('un preneur du verrou de la file l’obtient pendant une restauration de plusieurs fichiers', async () => {
    const id = '20261110-030000-restaure-f001';
    const dir = makeRun(id, { endedDaysAgo: 10, prepare: { 'a.json': 'A', 'b.json': 'B', 'c.json': 'C', 'd.json': 'D' } });
    await executeRetention(planFor([id]), { lockDir, hasActiveSuite: () => false, now: () => NOW, pause: async () => {} });
    assert.deepEqual(readdirSync(path.join(dir, 'prepare')).sort(), ['a.json.gz', 'b.json.gz', 'c.json.gz', 'd.json.gz']);
    const marker = path.join(mkdtempSync(path.join(scratch, 'preneur-')), 'obtenu');
    const script = path.join(scratch, 'preneur.mjs');
    writeFileSync(script, [
      "import { writeFileSync } from 'node:fs';",
      `import { acquireQueueLock } from ${JSON.stringify(lockUrl)};`,
      'const lock = await acquireQueueLock({ waitMs: 30_000, lockDir: process.argv[2] });',
      'writeFileSync(process.argv[3], "ok");',
      'lock.release();',
    ].join('\n'));
    let child: ChildProcess | null = null;
    let renamed = 0;
    let obtainedAt: number | null = null;
    try {
      const ops: FsOps = {
        ...noSleep,
        rename: (from, to) => {
          renamed += 1;
          if (renamed === 1) child = spawn(process.execPath, [script, lockDir, marker], { stdio: 'ignore', windowsHide: true });
          else if (obtainedAt === null) {
            // Restauration en cours (fichiers restants) : on attend que le preneur, d'un autre process, ait eu le verrou.
            for (let waited = 0; !existsSync(marker) && waited < 30_000; waited += 50) nodeFsOps.sleep(50);
            if (existsSync(marker)) obtainedAt = renamed;
          }
          nodeFsOps.rename(from, to);
        },
      };
      assert.equal(restorePreparedDir(id, ops), null);
    } finally {
      const running = child as ChildProcess | null;
      if (running && running.exitCode === null && running.signalCode === null) running.kill();
    }
    assert.equal(renamed, 4);
    assert.equal(obtainedAt, 2, 'verrou obtenu par l’autre process pendant la restauration, trois fichiers restants');
    // Hors du verrou, les copies restent ; le constat sous le verrou les retire et ne trouve rien à décompresser.
    assert.equal(readdirSync(path.join(dir, 'prepare')).length, 8);
    assert.equal(confirmPreparedDir(id), null);
    assert.deepEqual(readdirSync(path.join(dir, 'prepare')).sort(), ['a.json', 'b.json', 'c.json', 'd.json']);
    assert.equal(readFileSync(path.join(dir, 'prepare', 'c.json'), 'utf8'), 'C');
  });

  it('sous le verrou : copie recompressée entre-temps décompressée dans le budget ; fichiers occupés au-delà : refus propre', () => {
    const id = '20261110-030000-budget-f002';
    const dir = makeRun(id, { endedDaysAgo: 10 });
    mkdirSync(path.join(dir, 'prepare'));
    writeFileSync(path.join(dir, 'prepare', 'a.json.gz'), gzipSync('A'));
    writeFileSync(path.join(dir, 'retention.json'), JSON.stringify({ schemaVersion: 1, compressedAt: daysAgo(1), purgedAt: null, preparedGz: ['a.json'] }));
    let clock = 0;
    const busy: FsOps = {
      ...nodeFsOps,
      sleep: (ms) => { clock += ms; },
      rename: () => { throw Object.assign(new Error('occupé'), { code: 'EBUSY' }); },
    };
    // Huit essais à 250 ms dépasseraient 1 s : le sommeil qui franchirait le budget arrête tout.
    const refused = confirmPreparedDir(id, { ops: busy, budgetMs: 1_000, now: () => clock });
    assert.match(refused ?? '', /non restauré \(vérification sous le verrou au-delà de 1 s, fichiers occupés\) : réessayer/);
    assert.ok(clock <= 1_000, `budget tenu (horloge simulée : ${clock} ms)`);
    assert.deepEqual(readdirSync(path.join(dir, 'prepare')).filter((name) => !name.endsWith('.tmp')), ['a.json.gz'], 'rien de détruit');
    assert.equal(confirmPreparedDir(id), null);
    assert.deepEqual(readdirSync(path.join(dir, 'prepare')), ['a.json']);
  });
});
