import assert from 'node:assert/strict';
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { after, afterEach, before, describe, it } from 'node:test';
import { parseReport, RunIndex, TICK_MS, TRANSCRIPT_FIRST_MS, TRANSCRIPT_SPACING_MS } from '../src/server/index.ts';
import type { IndexClock } from '../src/server/index.ts';
import { buildInbox, runSummary } from '../src/server/view.ts';
import type { RunSummary } from '../src/server/view.ts';
import { writeJsonAtomic } from '../src/runs/store.ts';
import { copyRunsFixture, runMeta } from './fixtures/runs/setup.ts';
import type { RunsFixture } from './fixtures/runs/setup.ts';
import { waitUntil } from './helpers/wait.ts';

const OK_RUN = '20261014-100000-essai-a1b2';
const M0_RUN = '20261013-161741-ancien-m0a0';
const BOOT_RUN = '20200101-000000-avant-boot-0000';

/**
 * Fausse horloge de l'index (issue #32) : le temps n'avance que par `advance` (minuteurs et intervalles dus, dans
 * l'ordre) ou par `fireTimeouts` (minuteurs ponctuels seuls : debounce, throttle, réarmement ; jamais le tick).
 * Elle part de l'heure réelle : les runs créés par `runMeta` sont récents pour markOrphan.
 */
class FakeClock implements IndexClock {
  time = Date.now();
  private seq = 0;
  private readonly timers = new Map<number, { callback: () => void; every: number | null; next: number }>();

  now(): number {
    return this.time;
  }

  setTimeout(callback: () => void, ms: number): unknown {
    const handle = ++this.seq;
    this.timers.set(handle, { callback, every: null, next: this.time + ms });
    return handle;
  }

  clearTimeout(handle: unknown): void {
    this.timers.delete(handle as number);
  }

  setInterval(callback: () => void, ms: number): unknown {
    const handle = ++this.seq;
    this.timers.set(handle, { callback, every: ms, next: this.time + ms });
    return handle;
  }

  clearInterval(handle: unknown): void {
    this.timers.delete(handle as number);
  }

  /** Minuteurs et intervalles en cours. */
  get count(): number {
    return this.timers.size;
  }

  advance(ms: number): void {
    const end = this.time + ms;
    for (;;) {
      let due: [number, { callback: () => void; every: number | null; next: number }] | undefined;
      for (const entry of this.timers) if (entry[1].next <= end && (!due || entry[1].next < due[1].next)) due = entry;
      if (!due) break;
      const [handle, timer] = due;
      this.time = Math.max(this.time, timer.next);
      if (timer.every === null) this.timers.delete(handle);
      else timer.next += timer.every;
      timer.callback();
    }
    this.time = end;
  }

  /** Déclenche les minuteurs ponctuels en attente (et ceux qu'ils programment), sans faire tourner les intervalles. */
  fireTimeouts(): void {
    for (let guard = 0; guard < 1_000; guard += 1) {
      let due: [number, { callback: () => void; every: number | null; next: number }] | undefined;
      for (const entry of this.timers) if (entry[1].every === null && (!due || entry[1].next < due[1].next)) due = entry;
      if (!due) return;
      const [handle, timer] = due;
      this.timers.delete(handle);
      this.time = Math.max(this.time, timer.next);
      timer.callback();
    }
  }
}

let fixture: RunsFixture;
let index: RunIndex | null = null;
let clock: FakeClock;

/** Index sur la fausse horloge par défaut ; `clock: undefined` explicite garde l'horloge réelle. */
function startIndex(options: ConstructorParameters<typeof RunIndex>[0] = {}): RunIndex {
  clock = new FakeClock();
  index = new RunIndex({ clock, ...options });
  index.start();
  return index;
}

/**
 * Attend qu'un fait soit vrai quand l'événement vient du watcher (réel, asynchrone) : à chaque relecture, les
 * minuteurs ponctuels (debounce, throttle) sont déclenchés sur la fausse horloge ; le tick, lui, ne tourne pas.
 */
const untilWatched = (probe: () => boolean, what: string) => waitUntil(() => {
  clock.fireTimeouts();
  return probe();
}, { what });

const readDisk = (id: string) => JSON.parse(readFileSync(path.join(fixture.runs, id, 'meta.json'), 'utf8'));

function addRun(id: string, patch: Record<string, unknown> = {}): void {
  mkdirSync(path.join(fixture.runs, id));
  writeJsonAtomic(path.join(fixture.runs, id, 'meta.json'), runMeta(id, patch));
}

const roots: string[] = [];
const fresh = (): RunsFixture => {
  const copy = copyRunsFixture();
  roots.push(copy.root);
  return copy;
};

before(() => {
  fixture = fresh();
});

afterEach(() => {
  index?.stop();
  index = null;
  // Chaque test repart d'une copie neuve (markOrphan écrit dans la fixture).
  fixture = fresh();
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

describe('RunIndex — reconstruction au démarrage (AC-2)', () => {
  it('indexe les runs valides, normalise le schéma M0, ignore le reste et signale les fautifs', () => {
    const idx = startIndex({ watch: false });
    assert.deepEqual(idx.list().map((run) => run.folder), [OK_RUN, M0_RUN, BOOT_RUN]);

    const m0 = idx.get(M0_RUN)!;
    assert.equal(m0.meta.schemaVersion, 0);
    assert.equal(m0.meta.permissionDenials, null);
    assert.equal(m0.meta.outputs, null);
    assert.equal(m0.hasTranscript, false);
    assert.deepEqual(m0.marks, { readAt: null });

    const ok = idx.get(OK_RUN)!;
    assert.equal(ok.meta.status, 'OK');
    assert.equal(ok.hasTranscript, true);
    assert.equal(ok.meta.outputs?.length, 3);

    const errors = idx.errors();
    assert.ok(errors.some((error) => error.id === '20261011-080000-casse-0000'), JSON.stringify(errors));
    const copy = errors.find((error) => error.id === '20261010-070000-copie-0000');
    assert.ok(copy && copy.message.includes('différent de son dossier'), JSON.stringify(errors));
    assert.ok(!errors.some((error) => error.id.startsWith('20261012-090000-sans-meta')), 'dossier sans meta.json ignoré sans erreur');
    assert.equal(idx.get('20261012-090000-sans-meta-0000'), undefined);
  });

  it('passe ECHEC un run EN_COURS commencé avant le boot, dans son meta.json', () => {
    const idx = startIndex({ watch: false });
    const run = idx.get(BOOT_RUN)!;
    assert.equal(run.meta.status, 'ECHEC');
    assert.equal(run.meta.cause, 'worker disparu avant le redémarrage');
    assert.equal(readDisk(BOOT_RUN).status, 'ECHEC');
    assert.ok(existsSync(path.join(fixture.runs, BOOT_RUN, 'report.md')));
  });

  it('applique la règle du boot injecté même avec un pid vivant', () => {
    const id = '20261015-080000-vivant-0001';
    addRun(id, { createdAt: new Date(Date.now() - 60_000).toISOString(), startedAt: new Date(Date.now() - 60_000).toISOString() });
    const idx = startIndex({ watch: false, boot: Date.now() });
    assert.equal(idx.get(id)!.meta.status, 'ECHEC');
    assert.equal(idx.get(id)!.meta.cause, 'worker disparu avant le redémarrage');
  });

  it('laisse EN_COURS un run récent dont le worker vit', () => {
    const id = '20261015-080000-actif-0002';
    addRun(id);
    const idx = startIndex({ watch: false });
    assert.equal(idx.get(id)!.meta.status, 'EN_COURS');
    assert.equal(idx.report(id), null, 'pas de CR tant que le run tourne');
  });

  it('crée runs/ s’il manque', () => {
    process.env.AGENTICOS_RUNS_DIR = path.join(fixture.root, 'neuf', 'runs');
    const idx = startIndex({ watch: false });
    assert.ok(existsSync(process.env.AGENTICOS_RUNS_DIR));
    assert.equal(idx.list().length, 0);
  });
});

describe('RunIndex — CR', () => {
  it('sépare frontmatter et corps, et rend le texte entier sans frontmatter', () => {
    const idx = startIndex({ watch: false });
    const report = idx.report(OK_RUN)!;
    assert.equal(report.frontmatter.statut, 'OK');
    assert.equal(report.frontmatter.cout, 0.42);
    assert.match(report.body, /^# Compte rendu d'essai/);
    assert.ok(!report.body.includes('statut:'));
    assert.deepEqual(idx.report(M0_RUN), { frontmatter: {}, body: 'Rapport sans frontmatter du schéma M0.\n' });
    assert.equal(idx.report('inconnu'), null);
  });

  it('relit report.md quand il change', async () => {
    const idx = startIndex({ watch: false });
    assert.match(idx.report(OK_RUN)!.body, /Compte rendu/);
    const file = path.join(fixture.runs, OK_RUN, 'report.md');
    const before = statSync(file).mtime;
    writeFileSync(file, '---\nstatut: OK\n---\n\nNouveau corps plus long\n');
    // mtime posé explicitement : le changement ne dépend pas de la résolution de l'horloge du disque.
    utimesSync(file, before, new Date(before.getTime() + 5_000));
    assert.equal(idx.report(OK_RUN)!.body, 'Nouveau corps plus long\n');
  });

  it('parseReport : BOM, CRLF, frontmatter illisible', () => {
    assert.deepEqual(parseReport('﻿---\r\na: 1\r\n---\r\n\r\nCorps\r\n'), { frontmatter: { a: 1 }, body: 'Corps\r\n' });
    assert.deepEqual(parseReport('---\na: [\n---\nCorps\n'), { frontmatter: {}, body: '---\na: [\n---\nCorps\n' });
    assert.deepEqual(parseReport('Pas de frontmatter'), { frontmatter: {}, body: 'Pas de frontmatter' });
  });
});

describe('RunIndex — suivi sans redémarrage (AC-3)', () => {
  it('voit un run créé puis terminé par le watcher, sans tick', async () => {
    const idx = startIndex({ watch: true });
    const events: string[] = [];
    idx.on('created', (id) => events.push(`created:${id}`));
    idx.on('updated', (id) => events.push(`updated:${id}`));
    const id = '20261015-090001-suivi-0003';
    addRun(id);
    await untilWatched(() => idx.get(id)?.meta.status === 'EN_COURS', 'run EN_COURS indexé par le watcher');
    writeJsonAtomic(path.join(fixture.runs, id, 'meta.json'), runMeta(id, { status: 'OK', endedAt: new Date().toISOString(), durationMs: 10 }));
    await untilWatched(() => idx.get(id)?.meta.status === 'OK', 'statut final indexé par le watcher');
    assert.ok(events.includes(`created:${id}`), events.join());
    assert.ok(events.includes(`updated:${id}`), events.join());
  });

  it('voit un run créé puis terminé au tick de 2 s (watcher désactivé)', () => {
    const idx = startIndex({ watch: false });
    const events: string[] = [];
    idx.on('created', (id) => events.push(`created:${id}`));
    idx.on('updated', (id) => events.push(`updated:${id}`));
    const id = '20261015-090002-suivi-0003';
    addRun(id);
    clock.advance(TICK_MS - 1);
    assert.equal(idx.get(id), undefined, 'rien avant le tick');
    clock.advance(1);
    assert.equal(idx.get(id)?.meta.status, 'EN_COURS');
    writeJsonAtomic(path.join(fixture.runs, id, 'meta.json'), runMeta(id, { status: 'OK', endedAt: new Date().toISOString(), durationMs: 10 }));
    clock.advance(TICK_MS);
    assert.equal(idx.get(id)?.meta.status, 'OK');
    assert.deepEqual(events, [`created:${id}`, `updated:${id}`]);
  });

  it('garde la dernière valeur sur une lecture ratée, puis se met à jour', async () => {
    const idx = startIndex({ watch: true });
    const file = path.join(fixture.runs, OK_RUN, 'meta.json');
    const original = readFileSync(file, 'utf8');
    writeFileSync(file, original.slice(0, 40));
    await untilWatched(() => idx.errors().some((error) => error.id === OK_RUN), 'erreur de lecture signalée');
    assert.equal(idx.get(OK_RUN)!.meta.status, 'OK', 'l’entrée connue reste');
    writeFileSync(file, original.replace('"cause": null', '"cause": "relu"'));
    await untilWatched(() => idx.get(OK_RUN)!.meta.cause === 'relu', 'relecture après restauration');
    assert.ok(!idx.errors().some((error) => error.id === OK_RUN), 'erreur effacée au succès');
  });

  it('retire un dossier disparu, mais rien quand readdir échoue', () => {
    const idx = startIndex({ watch: false });
    const removed: string[] = [];
    idx.on('removed', (id) => removed.push(id));
    rmSync(path.join(fixture.runs, M0_RUN), { recursive: true });
    clock.advance(TICK_MS);
    assert.equal(idx.get(M0_RUN), undefined, 'retrait au tick');
    assert.deepEqual(removed, [M0_RUN]);

    const count = idx.list().length;
    process.env.AGENTICOS_RUNS_DIR = path.join(fixture.root, 'absent');
    clock.advance(TICK_MS);
    assert.ok(idx.errors().some((error) => error.id === 'runs'), 'erreur de readdir');
    assert.equal(idx.list().length, count, 'aucun retrait sur readdir en échec');
  });

  it('une exception dans un callback de timer va dans errors sans tuer le process', () => {
    const idx = startIndex({ watch: false });
    // permissionDenials [null] fait lever le rendu du CR pendant markOrphan (run d'avant le boot).
    const id = '20261015-100000-piege-0004';
    addRun(id, { createdAt: '2020-01-01T00:00:00.000Z', startedAt: '2020-01-01T00:00:00.000Z', permissionDenials: [null] });
    clock.advance(TICK_MS);
    assert.ok(idx.errors().some((error) => error.id === id), JSON.stringify(idx.errors()));
    assert.equal(idx.get(id)?.meta.status, 'EN_COURS');
    assert.equal(idx.get(OK_RUN)?.meta.status, 'OK', 'l’index continue');
  });

  it('stop() ne laisse ni timer ni watcher, et rien ne se réarme', async () => {
    const idx = startIndex({ watch: true });
    const running = idx.activity();
    assert.equal(running.watcher, true);
    assert.ok(running.timers >= 2);
    idx.stop();
    const id = '20261015-110000-apres-stop-0005';
    addRun(id);
    // L'événement `close` du watcher part au tour de boucle suivant : il ne doit rien réarmer.
    for (let n = 0; n < 5; n += 1) await nextTurn();
    assert.equal(clock.count, 0, 'aucun minuteur sur l’horloge');
    clock.advance(10 * TICK_MS);
    assert.deepEqual(idx.activity(), { watcher: false, timers: 0 });
    assert.equal(idx.get(id), undefined);
  });
});

describe('RunIndex — epoch', () => {
  it('fixe epoch à la construction', () => {
    const before = Date.now();
    const idx = startIndex({ watch: false, clock: undefined });
    assert.ok(idx.epoch >= before && idx.epoch <= Date.now());
    assert.equal(idx.startedAt, new Date(idx.epoch).toISOString());
  });

  it('lit epoch sur l’horloge injectée', () => {
    const idx = startIndex({ watch: false });
    const at = clock.now();
    clock.advance(TICK_MS);
    assert.equal(idx.epoch, at);
    assert.equal(idx.startedAt, new Date(at).toISOString());
  });
});

describe('RunIndex — marks.json (02-02)', () => {
  it('voit une modification extérieure de marks.json au rescan, watcher absent, champs inconnus compris', () => {
    const idx = startIndex({ watch: false });
    const events: string[] = [];
    idx.on('updated', (id) => events.push(id));
    writeFileSync(path.join(fixture.runs, OK_RUN, 'marks.json'), JSON.stringify({ readAt: '2026-10-15T08:00:00.000Z', notifiedAt: 'x' }));
    idx.rescan();
    assert.deepEqual(idx.get(OK_RUN)!.marks, { readAt: '2026-10-15T08:00:00.000Z', notifiedAt: 'x' });
    assert.deepEqual(events, [OK_RUN]);
    rmSync(path.join(fixture.runs, OK_RUN, 'marks.json'));
    idx.rescan();
    assert.deepEqual(idx.get(OK_RUN)!.marks, { readAt: null });
  });

  it('setMarks met la mémoire à jour sans attendre le watcher et émet updated', () => {
    const idx = startIndex({ watch: false });
    const events: string[] = [];
    idx.on('updated', (id) => events.push(id));
    writeJsonAtomic(path.join(fixture.runs, OK_RUN, 'marks.json'), { readAt: '2026-10-15T09:00:00.000Z' });
    idx.setMarks(OK_RUN, { readAt: '2026-10-15T09:00:00.000Z' });
    assert.equal(idx.get(OK_RUN)!.marks.readAt, '2026-10-15T09:00:00.000Z');
    assert.deepEqual(events, [OK_RUN]);
    idx.rescan();
    assert.deepEqual(events, [OK_RUN], 'stat mémorisé : rien à relire');
    idx.setMarks('inconnu', { readAt: null });
    assert.deepEqual(events, [OK_RUN]);
  });
});

describe('RunIndex — transcript des runs EN_COURS (02-03)', () => {
  const appendLine = (id: string, text: string) =>
    appendFileSync(path.join(fixture.runs, id, 'transcript.jsonl'), JSON.stringify({ t: new Date().toISOString(), stream: 'stdout', line: text }) + '\n');

  it('20 changements espacés de 50 ms : throttle exact (50 ms puis 250 ms), aucun updated', () => {
    const id = '20261015-120000-direct-0006';
    addRun(id);
    writeFileSync(path.join(fixture.runs, id, 'transcript.jsonl'), '');
    // Sans watcher : chaque changement est signalé à la main, comme le ferait le watcher, sur la fausse horloge.
    const idx = startIndex({ watch: false });
    assert.equal(idx.get(id)?.hasTranscript, true, 'run indexé');
    const signals: number[] = [];
    const updated: string[] = [];
    const start = clock.now();
    idx.on('transcript', (signalled) => {
      if (signalled === id) signals.push(clock.now() - start);
    });
    idx.on('updated', (changed) => updated.push(changed));
    const watcher = idx as unknown as { signalTranscript(id: string): void };
    for (let n = 0; n < 20; n += 1) {
      appendLine(id, `ligne ${n}`);
      watcher.signalTranscript(id);
      clock.advance(50);
    }
    const during = clock.now() - start;
    clock.advance(TRANSCRIPT_SPACING_MS + 150);
    // Premier signal après TRANSCRIPT_FIRST_MS, puis un par TRANSCRIPT_SPACING_MS tant que l'écriture continue,
    // et un dernier pour le changement arrivé après le précédent signal.
    const first = TRANSCRIPT_FIRST_MS;
    assert.deepEqual(signals, [first, first + 250, first + 500, first + 750, first + 1_000], `signaux : ${signals.join(', ')}`);
    assert.equal(TRANSCRIPT_SPACING_MS, 250);
    assert.ok(signals.filter((at) => at <= during).length >= 3, 'au moins 3 signaux pendant l’écriture');
    assert.deepEqual(updated, [], 'une croissance du transcript n’émet jamais updated');
    assert.equal(idx.get(id)!.transcriptSize, statSync(path.join(fixture.runs, id, 'transcript.jsonl')).size, 'taille mémorisée');
  });

  it('le watcher signale une croissance du transcript, sans updated', async () => {
    const id = '20261015-120050-watch-0009';
    addRun(id);
    writeFileSync(path.join(fixture.runs, id, 'transcript.jsonl'), '');
    const idx = startIndex({ watch: true });
    assert.equal(idx.get(id)?.hasTranscript, true, 'run indexé');
    const signals: string[] = [];
    const updated: string[] = [];
    idx.on('transcript', (signalled) => signals.push(signalled));
    idx.on('updated', (changed) => updated.push(changed));
    appendLine(id, 'a');
    await untilWatched(() => signals.includes(id), 'signal transcript par le watcher');
    assert.deepEqual(updated, []);
    assert.equal(idx.get(id)!.transcriptSize, statSync(path.join(fixture.runs, id, 'transcript.jsonl')).size, 'taille mémorisée');
  });

  it('sans watcher, le tick de 2 s signale une croissance', () => {
    const id = '20261015-120100-repli-0007';
    addRun(id);
    writeFileSync(path.join(fixture.runs, id, 'transcript.jsonl'), '');
    const idx = startIndex({ watch: false });
    // Premier tick : la taille initiale est mémorisée (signal après TRANSCRIPT_FIRST_MS).
    clock.advance(TICK_MS + TRANSCRIPT_FIRST_MS);
    assert.equal(idx.get(id)?.transcriptSize, 0, 'taille initiale mémorisée');
    const signals: number[] = [];
    const updated: string[] = [];
    idx.on('updated', (changed) => updated.push(changed));
    const start = clock.now();
    idx.on('transcript', () => signals.push(clock.now() - start));
    appendLine(id, 'a');
    clock.advance(TICK_MS - TRANSCRIPT_FIRST_MS - 1);
    assert.deepEqual(signals, [], 'rien avant le tick');
    clock.advance(1 + TRANSCRIPT_FIRST_MS);
    assert.deepEqual(signals, [TICK_MS], 'signal au tick suivant');
    assert.deepEqual(updated, []);
  });

  it('aucun signal pour un run fini, et stop() coupe un signal en attente', async () => {
    const idx = startIndex({ watch: true });
    const signals: string[] = [];
    idx.on('transcript', (id) => signals.push(id));
    appendLine(OK_RUN, 'a');
    // Témoin : un run EN_COURS écrit après le run fini ; son signal prouve que le watcher a traité les deux.
    const witness = '20261015-120150-temoin-0010';
    addRun(witness);
    writeFileSync(path.join(fixture.runs, witness, 'transcript.jsonl'), '');
    await untilWatched(() => idx.get(witness) !== undefined, 'témoin indexé');
    appendLine(witness, 'a');
    await untilWatched(() => signals.includes(witness), 'signal du témoin');
    clock.advance(2 * TICK_MS);
    assert.deepEqual(signals, [witness], 'run OK : transcript ignoré, par le watcher comme par le tick');

    const id = '20261015-120200-arret-0008';
    addRun(id);
    writeFileSync(path.join(fixture.runs, id, 'transcript.jsonl'), '');
    await untilWatched(() => idx.get(id) !== undefined, 'run indexé');
    appendLine(id, 'a');
    // Le signal est programmé (minuteur du throttle en attente) mais pas encore émis.
    const throttles = (idx as unknown as { throttles: Map<string, { timer: unknown }> }).throttles;
    await waitUntil(() => (throttles.get(id)?.timer ?? null) !== null, { what: 'signal transcript programmé' });
    idx.stop();
    assert.equal(clock.count, 0, 'stop() retire tous les minuteurs');
    clock.advance(10 * TICK_MS);
    assert.deepEqual(idx.activity(), { watcher: false, timers: 0 });
    assert.deepEqual(signals, [witness]);
  });
});

describe('RunIndex — état « décidé » dérivé (ADR-0015)', () => {
  const PARENT = '20261117-100000-agent-0001';
  const CHILD = '20261117-100001-agent-0002';
  const AUTH = { allowed: [1], refused: [2], tools: ['mcp__s__t'], at: '2026-11-17T10:05:00.000Z' };
  const proposals = [{ n: 1, tool: 'mcp__s__t', target: 'IDT-1', preview: 'x', previewTruncated: false, issue: null }];
  const parentPatch = { runner: 'claude', status: 'A_VALIDER', cause: 'à valider', endedAt: '2026-11-17T10:01:00.000Z', proposals, proposalsError: null, createdAt: '2026-11-17T10:00:00.000Z' };
  const childPatch = { runner: 'claude', status: 'OK', parentRunId: PARENT, rootRunId: PARENT, authorization: AUTH, createdAt: '2026-11-17T10:02:00.000Z' };

  it('aucun refus ni suite autorisée : null', () => {
    addRun(PARENT, parentPatch);
    const idx = startIndex({ watch: false });
    assert.equal(idx.get(PARENT)!.decision, null);
  });

  it('suite autorisée : décision « authorized » lue sur la suite, `updated` émis pour le parent à son arrivée', () => {
    addRun(PARENT, parentPatch);
    const idx = startIndex({ watch: false });
    const updated: string[] = [];
    idx.on('updated', (id) => updated.push(id));
    addRun(CHILD, childPatch);
    idx.ingest(CHILD);
    assert.deepEqual(idx.get(PARENT)!.decision, { outcome: 'authorized', at: AUTH.at, runId: CHILD, allowed: [1], refused: [2], tools: ['mcp__s__t'] });
    assert.ok(updated.includes(PARENT));
    assert.equal(idx.get(CHILD)!.decision, null, 'la suite elle-même n’est pas décidée');
  });

  it('suite arrivée avant son parent (ordre de balayage) : décision calculée à l’arrivée du parent', () => {
    addRun(CHILD, childPatch);
    const idx = startIndex({ watch: false });
    addRun(PARENT, parentPatch);
    idx.ingest(PARENT);
    assert.equal(idx.get(PARENT)!.decision?.outcome, 'authorized');
  });

  it('suite sans `authorization` (Continuer ordinaire) : le parent n’est pas décidé', () => {
    addRun(PARENT, parentPatch);
    addRun(CHILD, { ...childPatch, authorization: null });
    assert.equal(startIndex({ watch: false }).get(PARENT)!.decision, null);
  });

  it('refus lu dans marks.json, puis marque restaurée ou effacée hors du serveur : suivi par le rescan', () => {
    addRun(PARENT, parentPatch);
    const idx = startIndex({ watch: false });
    const marksFile = path.join(fixture.runs, PARENT, 'marks.json');
    const updated: string[] = [];
    idx.on('updated', (id) => updated.push(id));
    writeFileSync(marksFile, JSON.stringify({ readAt: null, decision: { outcome: 'refused', at: '2026-11-17T11:00:00.000Z' } }));
    idx.rescan();
    assert.deepEqual(idx.get(PARENT)!.decision, { outcome: 'refused', at: '2026-11-17T11:00:00.000Z' });
    assert.ok(updated.includes(PARENT));
    rmSync(marksFile);
    idx.rescan();
    assert.equal(idx.get(PARENT)!.decision, null);
  });

  it('l’autorisation l’emporte sur un refus ; la plus récente des suites autorisées fait foi ; une suite retirée rend la main', () => {
    addRun(PARENT, parentPatch);
    writeFileSync(path.join(fixture.runs, PARENT, 'marks.json'), JSON.stringify({ readAt: null, decision: { outcome: 'refused', at: '2026-11-17T11:00:00.000Z' } }));
    const later = '20261117-100003-agent-0003';
    addRun(CHILD, childPatch);
    addRun(later, { ...childPatch, createdAt: '2026-11-17T10:30:00.000Z', authorization: { ...AUTH, at: '2026-11-17T10:31:00.000Z' } });
    const idx = startIndex({ watch: false });
    assert.equal((idx.get(PARENT)!.decision as { runId: string }).runId, later);
    rmSync(path.join(fixture.runs, later), { recursive: true });
    rmSync(path.join(fixture.runs, CHILD), { recursive: true });
    idx.rescan();
    assert.deepEqual(idx.get(PARENT)!.decision, { outcome: 'refused', at: '2026-11-17T11:00:00.000Z' });
  });
});

describe('boîte CR : A_REPONDRE', () => {
  const summary = (patch: Partial<RunSummary>): RunSummary => ({
    id: 'p', legacy: false, actionId: 'audit', label: 'Audit', provider: 'AgentPO', runner: 'claude', status: 'OK',
    cause: null, createdAt: '2026-11-23T09:00:00Z', startedAt: '2026-11-23T09:00:00Z', endedAt: null, durationMs: null,
    costUsd: null, sessionId: null, parentRunId: null, readAt: null, hasTranscript: false, outputsCount: 0, ...patch,
  });

  it('un A_REPONDRE lu et sans suite reste en tête de la boîte', () => {
    const inbox = buildInbox([summary({ status: 'PANNE' }), summary({ id: 'r', status: 'A_REPONDRE', readAt: '2026-11-23T10:00:00Z', questionsCount: 2 })]);
    assert.equal(inbox.items[0].id, 'r');
    assert.equal(inbox.items[0].group, 'a-repondre');
  });

  it('un A_REPONDRE qui a une suite sort de la boîte', () => {
    assert.equal(buildInbox([summary({ status: 'A_REPONDRE', childrenCount: 1, questionsCount: 2 })]).total, 0);
  });

  const READ = '2026-11-23T10:00:00Z';

  it('un A_REPONDRE lu sans question exploitable suit la règle ordinaire : il sort', () => {
    assert.equal(buildInbox([summary({ status: 'A_REPONDRE', readAt: READ, questionsCount: 0 })]).total, 0);
    assert.equal(buildInbox([summary({ status: 'A_REPONDRE', readAt: READ })]).total, 0, 'questionsCount absent vaut 0');
    assert.equal(buildInbox([summary({ status: 'A_REPONDRE', readAt: null, questionsCount: 0 })]).total, 1, 'non lu, il reste');
  });

  it('un A_REPONDRE lu avec questions et sans décision reste ; classé sans réponse, il sort ; classement annulé, il revient', () => {
    const open = summary({ status: 'A_REPONDRE', readAt: READ, questionsCount: 3, decision: null });
    assert.equal(buildInbox([open]).total, 1);
    const classed = { ...open, decision: { outcome: 'refused' as const, at: '2026-11-23T11:00:00Z' } };
    assert.equal(buildInbox([classed]).total, 0);
    assert.equal(buildInbox([{ ...classed, readAt: null }]).total, 1, 'classé mais non lu : règle ordinaire');
    assert.equal(buildInbox([{ ...classed, decision: null }]).total, 1);
  });
});

describe('boîte CR : lecture de la to-do Notion (ADR-0030)', () => {
  const entry = (status: string, provides: string | undefined) => {
    const base = runMeta('20261125-100000-notion-todo-ab12', { status, runner: 'claude' });
    const action = { ...(base.action as object), runner: 'claude', ...(provides !== undefined && { provides }) };
    return { folder: String(base.id), meta: { ...base, status, action }, marks: { readAt: null }, hasTranscript: false, transcriptSize: null, metaStat: { mtimeMs: 0, size: 0 }, marksStat: null, reportCache: null };
  };
  const summaryOf = (status: string, provides: string | undefined) => runSummary(entry(status, provides) as never);

  it('runSummary marque quietTodo pour OK et PARTIEL d’une action fournit: todo seulement, sans clé pour les autres runs', () => {
    assert.equal(summaryOf('OK', 'todo').quietTodo, true);
    assert.equal(summaryOf('PARTIEL', 'todo').quietTodo, true);
    for (const status of ['PANNE', 'ECHEC', 'TIMEOUT', 'ARRETE', 'A_VALIDER', 'A_REPONDRE', 'INCONNU', 'EN_COURS']) {
      assert.equal(summaryOf(status, 'todo').quietTodo, undefined, status);
    }
    assert.equal('quietTodo' in summaryOf('OK', undefined), false, 'une action sans fournit ne change pas');
    assert.equal('quietTodo' in summaryOf('PARTIEL', 'autre'), false);
  });

  it('OK et PARTIEL de la to-do n’entrent pas dans la boîte ; PANNE, ECHEC et TIMEOUT y restent', () => {
    const inbox = buildInbox(['OK', 'PARTIEL', 'PANNE', 'ECHEC', 'TIMEOUT'].map((status) => summaryOf(status, 'todo')));
    assert.deepEqual(inbox.items.map((item) => item.status).sort(), ['ECHEC', 'PANNE', 'TIMEOUT']);
    assert.equal(inbox.total, 3);
    // Les mêmes statuts sans fournit entrent tous dans la boîte (non-régression).
    assert.equal(buildInbox(['OK', 'PARTIEL', 'PANNE', 'ECHEC', 'TIMEOUT'].map((status) => summaryOf(status, undefined))).total, 5);
  });
});

describe('boîte CR : A_VALIDER', () => {
  const summary = (patch: Partial<RunSummary>): RunSummary => ({
    id: 'v', legacy: false, actionId: 'rituel', label: 'Rituel', provider: 'AgentPO', runner: 'claude', status: 'A_VALIDER',
    cause: null, createdAt: '2026-11-24T21:41:00Z', startedAt: '2026-11-24T21:41:00Z', endedAt: null, durationMs: null,
    costUsd: null, sessionId: null, parentRunId: null, readAt: '2026-11-24T21:45:00Z', hasTranscript: false, outputsCount: 0,
    proposalsCount: 1, questionsCount: 4, decision: null, ...patch,
  });

  it('un A_VALIDER lu avec propositions, sans décision ni suite, reste dans la boîte', () => {
    const inbox = buildInbox([summary({})]);
    assert.equal(inbox.total, 1);
    assert.equal(inbox.items[0].group, 'a-valider');
  });

  it('un A_VALIDER dont les questions ont reçu réponse (suite sans autorisation) sort de la boîte, lu ou non', () => {
    // Cas réel du 24 novembre 2026 : rituel-sync-po-61aa, réponses envoyées, suite 8626, propositions jamais décidées.
    assert.equal(buildInbox([summary({ childrenCount: 1 })]).total, 0);
    assert.equal(buildInbox([summary({ childrenCount: 1, readAt: null })]).total, 0);
  });

  it('un A_VALIDER refusé et lu sort de la boîte', () => {
    assert.equal(buildInbox([summary({ decision: { outcome: 'refused', at: '2026-11-24T22:00:00Z' } })]).total, 0);
  });
});
