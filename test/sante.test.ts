// Santé et reprise sur panne (#34) : runs orphelins dans le bandeau (D7) et signalés une fois pour le toast, dernier
// passage de la sonde des connecteurs branché sur /api/health (D12), et le cas multi-process d'un worker tué en cours de
// run vu par un vrai serveur.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, afterEach, before, describe, it } from 'node:test';
import { createApp } from '../src/server/app.ts';
import type { ConnectorRun, HealthEntry } from '../src/server/health.ts';
import { CONNECTOR_REPORT_MAX_BYTES, ORPHAN_FIX, ORPHAN_VISIBLE_MS } from '../src/server/health.ts';
import { RunIndex } from '../src/server/index.ts';
import { MarksStore } from '../src/server/marks.ts';
import { SearchIndex } from '../src/server/search.ts';
import { startServer } from '../src/server/serve.ts';
import type { ServerHandle } from '../src/server/serve.ts';
import { isOrphaned, ORPHAN_CAUSES, writeJsonAtomic } from '../src/runs/store.ts';
import { copyRunsFixture, runMeta } from './fixtures/runs/setup.ts';
import type { RunsFixture } from './fixtures/runs/setup.ts';
import { readRunMeta, waitUntil } from './helpers/wait.ts';
import {
  bannerErrors, classifyHealthFailure, coveredByHealthBanner, failuresBeforeBanner, fixIsCommand, HEALTH_FAILURES_BEFORE_BANNER, HEALTH_RECHECK_MS, HEALTH_UNREADABLE_ID, healthMessage, healthSource, isUnreachable, screenErrorMessage, SERVER_TASK_FIX, SERVER_UNREACHABLE_ID,
} from '../web/src/health.ts';

const BOOT_RUN = '20200101-000000-avant-boot-0000';
const OK_RUN = '20261014-100000-essai-a1b2';
const registry = path.join(import.meta.dirname, 'fixtures', 'registry', 'serve', 'actions.yaml');
const WRITE = { 'X-AgenticOS': '1' };

const roots: string[] = [];
let fixture: RunsFixture;
let index: RunIndex | null = null;

before(() => {
  for (const [name, prefix] of [['AGENTICOS_STATE_DIR', 'agenticos-sante-state-'], ['AGENTICOS_LOCK_DIR', 'agenticos-sante-lock-']] as const) {
    const dir = mkdtempSync(path.join(tmpdir(), prefix));
    roots.push(dir);
    process.env[name] = dir;
  }
});

afterEach(() => {
  index?.stop();
  index = null;
});

after(() => {
  for (const root of roots) {
    try {
      rmSync(root, { recursive: true, force: true });
    } catch {
      // EBUSY et consorts ignorés.
    }
  }
});

function fresh(): RunsFixture {
  fixture = copyRunsFixture();
  roots.push(fixture.root);
  return fixture;
}

function addRun(id: string, patch: Record<string, unknown> = {}): void {
  mkdirSync(path.join(fixture.runs, id), { recursive: true });
  writeJsonAtomic(path.join(fixture.runs, id, 'meta.json'), runMeta(id, patch));
}

/** pid d'un process déjà sorti : markOrphan le juge mort. */
function deadPid(): number {
  const pid = spawnSync(process.execPath, ['-e', '']).pid;
  assert.ok(pid);
  return pid;
}

/** Registre de test qui déclare l'action de la sonde des connecteurs (sans elle, la sonde n'est pas branchée). */
function probeRegistry(): string {
  const file = path.join(fixture.root, 'actions-avec-sonde.yaml');
  writeFileSync(file, [
    'actions:',
    '  - { id: essai, label: Essai du serveur, runner: claude, prompt: "Bonjour" }',
    '  - { id: sante-connecteurs, label: Santé des connecteurs, runner: claude, prompt: "Sonde" }',
    '',
  ].join(String.fromCharCode(10)));
  return file;
}

function startIndex(onOrphan?: (id: string) => void): RunIndex {
  index = new RunIndex({ watch: false, onOrphan });
  index.start();
  return index;
}

describe('orphelins — signal de l’index (toast)', () => {
  it('run clos par ce démarrage (avant le boot) : signalé une fois, jamais un run déjà final', () => {
    fresh();
    const seen: string[] = [];
    const idx = startIndex((id) => seen.push(id));
    assert.deepEqual(seen, [BOOT_RUN]);
    assert.equal(idx.get(BOOT_RUN)!.meta.cause, ORPHAN_CAUSES.boot);
    idx.rescan();
    assert.deepEqual(seen, [BOOT_RUN], 'pas de second signal au balayage suivant');
  });

  it('worker mort pendant que l’index tourne : ECHEC et un signal', () => {
    fresh();
    const id = '20261124-090000-mort-0001';
    addRun(id);
    const seen: string[] = [];
    const idx = startIndex((orphan) => seen.push(orphan));
    assert.equal(idx.get(id)!.meta.status, 'EN_COURS');
    addRun(id, { pid: deadPid() });
    idx.rescan();
    assert.equal(idx.get(id)!.meta.status, 'ECHEC');
    assert.equal(idx.get(id)!.meta.cause, ORPHAN_CAUSES.gone);
    assert.deepEqual(seen.filter((orphan) => orphan === id), [id]);
  });

  it('worker qui a écrit son propre statut final, ou run découvert déjà orphelin : aucun signal', () => {
    fresh();
    const worker = '20261124-090100-fini-0002';
    const found = '20261124-090200-trouve-0003';
    addRun(worker);
    addRun(found, { status: 'ECHEC', cause: ORPHAN_CAUSES.gone, endedAt: new Date().toISOString() });
    const seen: string[] = [];
    const idx = startIndex((orphan) => seen.push(orphan));
    addRun(worker, { status: 'ECHEC', cause: 'claude sorti en erreur (code 1)', endedAt: new Date().toISOString() });
    idx.rescan();
    assert.equal(idx.get(worker)!.meta.status, 'ECHEC');
    assert.deepEqual(seen, [BOOT_RUN]);
  });
});

describe('orphelins — entrée du bandeau', () => {
  const host = { host: '127.0.0.1:1' };

  function makeApp(now: () => number) {
    const idx = startIndex();
    const marks = new MarksStore({ index: idx });
    marks.start();
    const app = createApp({ index: idx, marks, search: new SearchIndex(), distDir: fixture.site, getPort: () => 1, now });
    const health = async () => ((await (await app.request('/api/health', { headers: host })).json()) as { errors: HealthEntry[] }).errors;
    const mark = (id: string, method: 'POST' | 'DELETE') => app.request(`/api/runs/${id}/read`, { method, headers: { ...host, ...WRITE } });
    return { idx, health, mark };
  }

  it('cause, libellé, lien et fix ; retirée à la lecture, revenue au non-lu, partie après 24 h', async () => {
    fresh();
    let clock = Date.now();
    const { idx, health, mark } = makeApp(() => clock);
    const endedAt = idx.get(BOOT_RUN)!.meta.endedAt!;
    const entry = (await health()).find((error) => error.id === `orphelin:${BOOT_RUN}`);
    assert.deepEqual(entry, {
      id: `orphelin:${BOOT_RUN}`,
      message: `« Run d'avant le boot » s’est arrêté sans compte rendu : ${ORPHAN_CAUSES.boot}. Le run est clos en ECHEC.`,
      fix: ORPHAN_FIX,
      at: endedAt,
      runId: BOOT_RUN,
    });
    assert.equal((await health()).some((error) => error.id === `orphelin:${OK_RUN}`), false, 'un run OK n’est pas orphelin');

    assert.equal((await mark(BOOT_RUN, 'POST')).status, 200);
    assert.equal((await health()).some((error) => error.id.startsWith('orphelin:')), false, 'lu : retiré');
    assert.equal((await mark(BOOT_RUN, 'DELETE')).status, 200);
    assert.equal((await health()).some((error) => error.id === `orphelin:${BOOT_RUN}`), true, 'remis non lu : revenu');

    clock = Date.parse(endedAt) + ORPHAN_VISIBLE_MS - 1;
    assert.equal((await health()).some((error) => error.id === `orphelin:${BOOT_RUN}`), true, 'encore là juste avant 24 h');
    clock += 1;
    assert.equal((await health()).some((error) => error.id.startsWith('orphelin:')), false, '24 h : retiré');
  });

  it('ni un ECHEC écrit par le worker, ni l’orphelin d’une autre machine', async () => {
    fresh();
    const now = new Date().toISOString();
    addRun('20261124-091000-worker-0004', { status: 'ECHEC', cause: 'claude sorti en erreur (code 1)', endedAt: now });
    addRun('20261124-091100-ailleurs-0005', { status: 'ECHEC', cause: ORPHAN_CAUSES.gone, endedAt: now, host: 'AUTRE-POSTE' });
    addRun('20261124-091200-ici-0006', { status: 'ECHEC', cause: ORPHAN_CAUSES.neverStarted, endedAt: now });
    const { health } = makeApp(Date.now);
    const ids = (await health()).filter((error) => error.id.startsWith('orphelin:')).map((error) => error.id).sort();
    assert.deepEqual(ids, [`orphelin:${BOOT_RUN}`, 'orphelin:20261124-091200-ici-0006'], 'découvert déjà orphelin : dans le bandeau quand même');
  });
});

describe('connecteurs — dernier passage de la sonde dans /api/health', () => {
  it('passe au module le dernier run final de l’action, son report.md borné ; null sans run', async () => {
    fresh();
    const older = '20261123-073000-sante-connecteurs-0a01';
    const latest = '20261124-073000-sante-connecteurs-0a02';
    const running = '20261124-080000-sante-connecteurs-0a03';
    addRun(older, { status: 'OK', endedAt: '2026-11-23T07:31:00.000Z', createdAt: '2026-11-23T07:30:00.000Z' });
    writeFileSync(path.join(fixture.runs, older, 'report.md'), 'ancien');
    addRun(latest, { status: 'PARTIEL', endedAt: '2026-11-24T07:31:00.000Z', createdAt: '2026-11-24T07:30:00.000Z' });
    writeFileSync(path.join(fixture.runs, latest, 'report.md'), `---\nstatut: PARTIEL\n---\n${'x'.repeat(CONNECTOR_REPORT_MAX_BYTES * 2)}`);
    addRun(running, { createdAt: '2026-11-24T08:00:00.000Z' });

    const calls: (ConnectorRun | null)[] = [];
    const idx = startIndex();
    const marks = new MarksStore({ index: idx });
    const make = (actionId: string) => createApp({
      index: idx, marks, search: new SearchIndex(), distDir: fixture.site, getPort: () => 1, now: () => 42,
      connectors: {
        actionId,
        healthErrors: (run, now) => {
          calls.push(run);
          assert.equal(now, 42);
          return run ? [{ id: 'connecteur:jira', message: 'Connecteur Jira coupé.', fix: 'reconnecter', at: run.finishedAt ?? '', level: 'error' }] : [];
        },
      },
    });
    const health = async (app: ReturnType<typeof make>) => ((await (await app.request('/api/health', { headers: { host: '127.0.0.1:1' } })).json()) as { errors: HealthEntry[] }).errors;

    const errors = await health(make('sante-connecteurs'));
    assert.ok(errors.some((error) => error.id === 'connecteur:jira'));
    const [run] = calls;
    assert.equal(run!.id, latest);
    assert.equal(run!.status, 'PARTIEL');
    assert.equal(run!.finishedAt, '2026-11-24T07:31:00.000Z');
    assert.ok(run!.report!.startsWith('---\nstatut: PARTIEL'));
    assert.equal(Buffer.byteLength(run!.report!, 'utf8') <= CONNECTOR_REPORT_MAX_BYTES, true, 'lecture bornée');

    await health(make('aucune-action'));
    assert.equal(calls.at(-1), null);
  });

  it('une analyse qui lève devient une entrée « connecteurs », /api/health répond quand même', async () => {
    fresh();
    const idx = startIndex();
    const app = createApp({
      index: idx, marks: new MarksStore({ index: idx }), search: new SearchIndex(), distDir: fixture.site, getPort: () => 1,
      connectors: { actionId: 'sante-connecteurs', healthErrors: () => { throw new Error('boum'); } },
    });
    const reply = await app.request('/api/health', { headers: { host: '127.0.0.1:1' } });
    assert.equal(reply.status, 200);
    const { errors } = (await reply.json()) as { errors: HealthEntry[] };
    assert.match(errors.find((error) => error.id === 'connecteurs')!.message, /boum/);
  });
});

describe('reprise — worker tué en cours de run, vu par le serveur (multi-process)', () => {
  let server: ServerHandle | null = null;
  after(async () => {
    await server?.close();
  });

  it('process tué : run ECHEC, entrée du bandeau, un signal pour le toast ; sonde des connecteurs branchée', async () => {
    fresh();
    const worker = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', windowsHide: true });
    const pid = worker.pid!;
    const id = '20261124-100000-tue-0007';
    try {
      addRun(id, { pid });
      const notified: string[] = [];
      server = await startServer({ port: 0, distDir: fixture.site, registryFile: probeRegistry(), taskFolders: [], login: null, notifyOrphan: (orphan) => notified.push(orphan) });
      const health = async () => {
        const reply = await fetch(`http://127.0.0.1:${server!.port}/api/health`);
        return ((await reply.json()) as { errors: HealthEntry[] }).errors;
      };
      assert.equal(server.index.get(id)!.meta.status, 'EN_COURS', 'worker vivant au démarrage');
      assert.equal((await health()).some((error) => error.id === `orphelin:${id}`), false);
      assert.ok((await health()).some((error) => error.id === 'connecteurs:jamais'), 'connectorHealthErrors branché, sans run de la sonde');

      worker.kill();
      const entry = await waitUntil(async () => (await health()).find((error) => error.id === `orphelin:${id}`), { what: `orphelin:${id} dans /api/health` });
      assert.equal(entry.runId, id);
      assert.match(entry.message, new RegExp(ORPHAN_CAUSES.gone));
      const meta = readRunMeta<{ status: string; cause: string }>(fixture.runs, id);
      assert.deepEqual([meta.status, meta.cause], ['ECHEC', ORPHAN_CAUSES.gone]);
      assert.deepEqual(notified.filter((orphan) => orphan === id), [id]);
      assert.match(readFileSync(path.join(fixture.runs, id, 'report.md'), 'utf8'), /worker disparu/);
    } finally {
      worker.kill();
      await server?.close();
      server = null;
    }
  });
});

describe('serveur — branchements par défaut', () => {
  const healthOf = async (handle: ServerHandle) => ((await (await fetch(`http://127.0.0.1:${handle.port}/api/health`)).json()) as { errors: HealthEntry[] }).errors;

  it('registre sans l’action sante-connecteurs : la sonde des connecteurs n’est pas branchée', async () => {
    fresh();
    const handle = await startServer({ port: 0, distDir: fixture.site, registryFile: registry, taskFolders: [], login: null });
    try {
      assert.equal((await healthOf(handle)).some((error) => error.id.startsWith('connecteur')), false);
    } finally {
      await handle.close();
    }
  });

  it('toast des orphelins coupé sous test par défaut : aucune ligne « toast » dans le transcript du run clos', async () => {
    fresh();
    const handle = await startServer({ port: 0, distDir: fixture.site, registryFile: registry, taskFolders: [], login: null });
    try {
      assert.equal(handle.index.get(BOOT_RUN)!.meta.cause, ORPHAN_CAUSES.boot);
      for (const name of readdirSync(path.join(fixture.runs, BOOT_RUN))) {
        if (name === 'report.md' || name === 'meta.json') continue;
        assert.doesNotMatch(readFileSync(path.join(fixture.runs, BOOT_RUN, name), 'utf8'), /toast/i, name);
      }
    } finally {
      await handle.close();
    }
  });
});

describe('orphelins — worker qui n’a pas pu démarrer', () => {
  it('cause du lanceur (avec le message de spawn) reconnue ; une cause voisine ou un autre statut non', () => {
    const cause = `${ORPHAN_CAUSES.spawnFailed} : spawn EAGAIN`;
    assert.equal(isOrphaned({ status: 'ECHEC', cause }), true);
    assert.equal(isOrphaned({ status: 'ECHEC', cause: 'claude sorti en erreur (code 1)' }), false);
    assert.equal(isOrphaned({ status: 'TIMEOUT', cause }), false);
  });

  it('run planifié dont le worker ne démarre pas : entrée du bandeau avec la cause', async () => {
    fresh();
    const id = '20261124-110000-spawn-0008';
    addRun(id, { status: 'ECHEC', cause: `${ORPHAN_CAUSES.spawnFailed} : spawn EAGAIN`, endedAt: new Date().toISOString() });
    const idx = startIndex();
    const marks = new MarksStore({ index: idx });
    marks.start();
    const app = createApp({ index: idx, marks, search: new SearchIndex(), distDir: fixture.site, getPort: () => 1 });
    const errors = ((await (await app.request('/api/health', { headers: { host: '127.0.0.1:1' } })).json()) as { errors: HealthEntry[] }).errors;
    assert.match(errors.find((error) => error.id === `orphelin:${id}`)!.message, /n'a pas pu démarrer : spawn EAGAIN/);
  });
});

describe('bandeau (web) — sources, réparations, serveur injoignable', () => {
  it('libellés de source : login, connecteurs, run orphelin, serveur', () => {
    assert.deepEqual(
      ['login', 'claude-lent', 'connecteur:jira', 'connecteurs:jamais', 'connecteurs', `orphelin:${BOOT_RUN}`, SERVER_UNREACHABLE_ID, 'claude'].map(healthSource),
      ['Claude Code · login', 'Claude Code · démarrage', 'Connecteurs', 'Connecteurs', 'Connecteurs', 'Run orphelin', 'Serveur', 'Claude Code'],
    );
  });

  it('commande à copier seulement hors run orphelin et hors connecteurs', () => {
    assert.equal(fixIsCommand({ id: 'login', message: 'm', at: '', fix: 'claude auth login' }), true);
    assert.equal(fixIsCommand({ id: `orphelin:${BOOT_RUN}`, message: 'm', at: '', fix: ORPHAN_FIX, runId: BOOT_RUN }), false);
    assert.equal(fixIsCommand({ id: 'connecteur:notion', message: 'm', at: '', fix: 'Reconnecter le connecteur' }), false);
    assert.equal(fixIsCommand({ id: 'journal', message: 'm', at: '' }), false);
  });

  it('classement des échecs : injoignable, santé illisible (500…), ignoré (abandon, 4xx)', () => {
    assert.equal(classifyHealthFailure(Object.assign(new Error('x'), { status: 0 })), 'down', 'fetch rejeté (ApiError 0, api.ts)');
    assert.equal(classifyHealthFailure(new TypeError('Failed to fetch')), 'ignore', 'un TypeError nu est une erreur de code');
    assert.equal(classifyHealthFailure(Object.assign(new Error('x'), { status: 502 })), 'down');
    assert.equal(classifyHealthFailure(Object.assign(new Error('x'), { status: 500 })), 'unreadable');
    assert.equal(classifyHealthFailure(Object.assign(new Error('x'), { status: 501 })), 'unreadable');
    assert.equal(classifyHealthFailure(Object.assign(new Error('x'), { status: 403 })), 'ignore');
    assert.equal(classifyHealthFailure(new DOMException('abandon', 'AbortError')), 'ignore');
    assert.equal(classifyHealthFailure('texte'), 'ignore');
  });

  it('santé illisible : le bandeau ne dit pas « serveur tombé » et reste un avertissement', () => {
    const read = [{ id: 'journal', message: 'm', at: '' }];
    const [entry, ...rest] = bannerErrors(read, null, '2026-11-24T10:00:00.000Z');
    assert.equal(rest.length, 0);
    assert.equal(entry.id, HEALTH_UNREADABLE_ID);
    assert.equal(entry.level, 'warning');
    assert.doesNotMatch(entry.message, /ne répond plus|injoignable|tombé/);
    assert.equal(healthSource(entry.id), 'Santé du serveur');
    assert.equal(bannerErrors(read, '2026-11-24T10:00:00.000Z', '2026-11-24T10:00:01.000Z')[0].id, SERVER_UNREACHABLE_ID, 'injoignable prime');
  });

  it('injoignable : erreur réseau ou 502-504, jamais un abandon ni un 4xx ; le bandeau ne montre alors que lui', () => {
    assert.equal(isUnreachable(Object.assign(new Error('x'), { status: 0 })), true, 'fetch rejeté');
    assert.equal(isUnreachable(new TypeError('Cannot read properties of undefined')), false, 'erreur de code d’un chargeur');
    assert.equal(isUnreachable(Object.assign(new Error('x'), { status: 503 })), true);
    assert.equal(isUnreachable(Object.assign(new Error('x'), { status: 502 })), true);
    assert.equal(isUnreachable(Object.assign(new Error('x'), { status: 504 })), true);
    assert.equal(isUnreachable(Object.assign(new Error('x'), { status: 500 })), false, 'un 500 : le serveur répond');
    assert.equal(isUnreachable(Object.assign(new Error('x'), { status: 403 })), false);
    assert.equal(isUnreachable(new DOMException('abandon', 'AbortError')), false);
    assert.equal(isUnreachable('texte'), false);

    const read = [{ id: 'journal', message: 'm', at: '' }];
    assert.deepEqual(bannerErrors(read, null), read);
    const [down] = bannerErrors(read, '2026-11-24T10:00:00.000Z');
    assert.equal(bannerErrors(read, '2026-11-24T10:00:00.000Z').length, 1);
    assert.equal(down.id, SERVER_UNREACHABLE_ID);
    assert.equal(down.fix, SERVER_TASK_FIX);
    assert.equal(SERVER_TASK_FIX, String.raw`Start-ScheduledTask -TaskPath '\AgenticOS\' -TaskName serveur`);
    assert.equal(down.at, '2026-11-24T10:00:00.000Z');
    assert.equal(fixIsCommand(down), true);
    assert.doesNotMatch(healthMessage(down), /Pour réparer/);
  });

  it('un seul message par panne : l’écran ne se tait que si le bandeau est en état injoignable ET l’erreur est réseau (#63)', () => {
    const net = Object.assign(new Error('x'), { status: 0 });
    assert.equal(coveredByHealthBanner(net, true), true);
    assert.equal(coveredByHealthBanner(net, false), false, 'bandeau pas (encore) affiché : l’écran dit son erreur');
    assert.equal(coveredByHealthBanner(Object.assign(new Error('x'), { status: 503 }), true), true);
    assert.equal(coveredByHealthBanner(Object.assign(new Error('x'), { status: 500 }), true), false, 'un 500 de la route reste dit par l’écran');
    assert.equal(coveredByHealthBanner(new TypeError('data.total'), true), false, 'bogue de chargeur : jamais pris pour une panne');
    assert.equal(coveredByHealthBanner(new DOMException('abandon', 'AbortError'), true), false);
  });

  it('phrase d’un encart d’écran : point final, nouvelle tentative sauf refus permanent (#63)', () => {
    assert.equal(screenErrorMessage(new Error('Erreur 500')), 'Erreur 500. Nouvelle tentative toutes les 10 s.');
    assert.equal(screenErrorMessage(new Error('Trop long.')), 'Trop long. Nouvelle tentative toutes les 10 s.');
    assert.equal(screenErrorMessage(Object.assign(new Error('Run introuvable'), { status: 404 })), 'Run introuvable.');
    assert.equal(screenErrorMessage(Object.assign(new Error('Filtre refusé'), { status: 400 })), 'Filtre refusé.');
  });

  it('serveur tombé : 2 échecs d’affilée comme la santé illisible, le second 1,5 s après le premier (#63)', () => {
    assert.equal(failuresBeforeBanner('down'), 2);
    assert.equal(failuresBeforeBanner('unreadable'), HEALTH_FAILURES_BEFORE_BANNER);
    assert.equal(HEALTH_FAILURES_BEFORE_BANNER, 2);
    assert.ok(HEALTH_RECHECK_MS > 0 && HEALTH_RECHECK_MS < 10_000, 'relecture rapide, sous le repli de 10 s');
  });

  it('serveur injoignable : le message dit que l’écran peut être périmé, avec l’heure du dernier contact si elle existe', () => {
    const since = '2026-11-24T10:00:00.000Z';
    const [withLast] = bannerErrors([], since, null, '2026-11-24T09:58:30.000Z');
    assert.match(withLast.message, /écran affiché peut être périmé/);
    assert.match(withLast.message, /dernier contact avec le serveur à \d{2}:\d{2}:\d{2}/);
    const [noLast] = bannerErrors([], since);
    assert.match(noLast.message, /écran affiché peut être périmé/);
    assert.doesNotMatch(noLast.message, /dernier contact/);
    assert.doesNotMatch(healthMessage(withLast), /Pour réparer/);
  });
});
