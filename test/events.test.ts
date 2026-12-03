import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import type { IncomingHttpHeaders } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setImmediate as nextTurn, setTimeout as sleep } from 'node:timers/promises';
import { after, before, describe, it } from 'node:test';
import type { TestContext } from 'node:test';
import { fingerprintProbe, LiveRegistry } from '../src/registry/live.ts';
import { normalizeMeta, writeJsonAtomic } from '../src/runs/store.ts';
import { EventHub, MAX_STEPS_PER_MESSAGE, needsResync } from '../src/server/events.ts';
import type { EventSink, HubClock, HubIndex, StepsMessage } from '../src/server/events.ts';
import type { IndexedRun } from '../src/server/index.ts';
import { autonomyFileProbe } from '../src/server/autonomy.ts';
import { LivePersona, personaProbe } from '../src/server/persona.ts';
import { startServer } from '../src/server/serve.ts';
import type { ServerHandle } from '../src/server/serve.ts';
import { projectLine } from '../src/server/steps.ts';
import type { Step } from '../src/server/steps.ts';
import { readNewLines } from '../src/server/tail.ts';
import { copyRunsFixture, runMeta } from './fixtures/runs/setup.ts';
import type { RunsFixture } from './fixtures/runs/setup.ts';
import { waitUntil } from './helpers/wait.ts';

const cli = path.join(import.meta.dirname, '..', 'src', 'cli.ts');
const registry = path.join(import.meta.dirname, 'fixtures', 'registry', 'serve', 'actions.yaml');
const scriptsRegistry = path.join(import.meta.dirname, 'fixtures', 'scripts', 'actions.yaml');
const OK_RUN = '20261014-100000-essai-a1b2';
const M0_RUN = '20261013-161741-ancien-m0a0';

const roots: string[] = [];
let fixture: RunsFixture;

before(() => {
  const state = mkdtempSync(path.join(tmpdir(), 'agenticos-state-'));
  roots.push(state);
  process.env.AGENTICOS_STATE_DIR = state;
  fixture = copyRunsFixture();
  roots.push(fixture.root);
});

after(() => {
  for (const root of roots) {
    try {
      rmSync(root, { recursive: true, force: true });
    } catch {
      // EBUSY et consorts ignorés (Windows).
    }
  }
});

const line = (text: string, stream = 'stdout') => JSON.stringify({ t: new Date().toISOString(), stream, line: text }) + '\n';
const transcriptOf = (id: string) => path.join(fixture.runs, id, 'transcript.jsonl');

/** Run EN_COURS dont le worker « vit » (pid du test) : l'index ne le marque pas orphelin. */
function addRunningRun(id: string, transcript = ''): void {
  mkdirSync(path.join(fixture.runs, id));
  writeJsonAtomic(path.join(fixture.runs, id, 'meta.json'), runMeta(id));
  writeFileSync(transcriptOf(id), transcript);
}

function finishRun(id: string): void {
  writeJsonAtomic(path.join(fixture.runs, id, 'meta.json'), runMeta(id, { status: 'OK', endedAt: new Date().toISOString(), durationMs: 10 }));
}

/** Projection du fichier entier : la référence d'une fusion sans perte ni doublon. */
function projectFile(file: string): Step[] {
  const result = readNewLines(file, 0, 64 * 1024 * 1024);
  return result.lines.flatMap((entry) => projectLine(entry.text, entry.o, { cwd: null }).steps);
}

const keys = (steps: Step[]) => steps.map((step) => `${step.o}:${step.i}`);

// ---------------------------------------------------------------------------------------------------------------
// Unitaires du hub : faux index, fausse horloge, faux flux

type FakeEvents = { created: [string]; updated: [string]; removed: [string]; rescan: []; transcript: [string] };

class FakeIndex extends EventEmitter<FakeEvents> {
  readonly epoch = 1_700_000_000_000;
  readonly runs = new Map<string, IndexedRun>();

  get(id: string): IndexedRun | undefined {
    return this.runs.get(id);
  }

  add(id: string, patch: Record<string, unknown> = {}): IndexedRun {
    const entry: IndexedRun = {
      folder: id, meta: normalizeMeta(runMeta(id, patch))!, marks: { readAt: null }, hasTranscript: true,
      transcriptSize: null, metaStat: { mtimeMs: 0, size: 0 }, marksStat: null, reportCache: null,
    };
    this.runs.set(id, entry);
    return entry;
  }
}

class FakeClock implements HubClock {
  time = 0;
  private seq = 0;
  private readonly timers = new Map<number, { callback: () => void; ms: number; next: number }>();

  now(): number {
    return this.time;
  }

  setInterval(callback: () => void, ms: number): unknown {
    const handle = ++this.seq;
    this.timers.set(handle, { callback, ms, next: this.time + ms });
    return handle;
  }

  clearInterval(handle: unknown): void {
    this.timers.delete(handle as number);
  }

  get count(): number {
    return this.timers.size;
  }

  advance(ms: number): void {
    const end = this.time + ms;
    for (;;) {
      let due: { callback: () => void; ms: number; next: number } | undefined;
      for (const timer of this.timers.values()) if (timer.next <= end && (!due || timer.next < due.next)) due = timer;
      if (!due) break;
      this.time = due.next;
      due.next += due.ms;
      due.callback();
    }
    this.time = end;
  }
}

interface Frame { event?: string; data: string; id?: string; retry?: number }

class FakeSink implements EventSink {
  readonly frames: Frame[] = [];
  readonly raw: string[] = [];
  aborted = false;
  closed = false;
  private readonly stalled: boolean;

  constructor(stalled = false) {
    this.stalled = stalled;
  }

  writeSSE(message: Frame): Promise<void> {
    this.frames.push(message);
    return this.stalled ? new Promise(() => {}) : Promise.resolve();
  }

  write(text: string): Promise<unknown> {
    this.raw.push(text);
    return this.stalled ? new Promise(() => {}) : Promise.resolve();
  }

  abort(): void {
    this.aborted = true;
  }

  close(): Promise<void> {
    this.closed = true;
    return Promise.resolve();
  }

  names(): string[] {
    return this.frames.map((frame) => frame.event ?? '');
  }

  payloads<T = Record<string, unknown>>(event: string): T[] {
    return this.frames.filter((frame) => frame.event === event).map((frame) => JSON.parse(frame.data) as T);
  }
}

function makeHub(options: { summarize?: (entry: IndexedRun) => never; read?: typeof readNewLines } = {}) {
  const index = new FakeIndex();
  const clock = new FakeClock();
  const hub = new EventHub({ index: index as unknown as HubIndex, clock, ...options });
  hub.start();
  return { index, clock, hub };
}

/** Dossier de runs propre au test unitaire (le hub lit runPath(entry.folder)). */
function unitRunsDir(t: TestContext): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'agenticos-hub-'));
  roots.push(dir);
  const previous = process.env.AGENTICOS_RUNS_DIR;
  process.env.AGENTICOS_RUNS_DIR = dir;
  t.after(() => {
    process.env.AGENTICOS_RUNS_DIR = previous;
  });
  return dir;
}

async function settle(): Promise<void> {
  for (let n = 0; n < 10; n += 1) await nextTurn();
}

describe('EventHub — hello et Last-Event-ID (AC-3)', () => {
  it('hello d’abord, avec retry 2000, id <epoch>-<seq> croissants ; resync selon Last-Event-ID', () => {
    const { index, hub } = makeHub();
    const sink = new FakeSink();
    hub.connect(sink, {});
    const hello = sink.frames[0];
    assert.equal(hello.event, 'hello');
    assert.equal(hello.retry, 2000);
    assert.match(hello.id!, new RegExp(`^${index.epoch}-\\d+$`));
    const payload = JSON.parse(hello.data);
    assert.deepEqual(Object.keys(payload).sort(), ['epoch', 'resync', 'serverTime', 'watching']);
    assert.equal(payload.epoch, index.epoch);
    assert.equal(payload.resync, true);
    assert.deepEqual(payload.watching, []);

    const resyncOf = (lastEventId: string) => {
      const other = new FakeSink();
      hub.connect(other, { lastEventId });
      return JSON.parse(other.frames[0].data).resync;
    };
    assert.equal(resyncOf(`${index.epoch}-5`), false, 'même époque');
    assert.equal(resyncOf('123-5'), true, 'autre époque');
    assert.equal(resyncOf('abc'), true, 'illisible');
    assert.equal(needsResync(undefined, index.epoch), true);

    index.emit('rescan');
    const ids = sink.frames.map((frame) => Number(frame.id!.split('-')[1]));
    assert.ok(ids[1] > ids[0], 'séquence croissante');
    hub.stop();
  });

  it('watch : ids résolus par l’index, 8 au plus ; run déjà fini → end juste après hello', () => {
    const { index, hub } = makeHub();
    const ids = Array.from({ length: 10 }, (_, n) => `20261015-1300${String(n).padStart(2, '0')}-a-000${n}`);
    for (const id of ids) index.add(id);
    const sink = new FakeSink();
    hub.connect(sink, { watch: [...ids, 'inconnu'] });
    assert.equal(JSON.parse(sink.frames[0].data).watching.length, 8);

    const done = '20261015-130100-fini-0001';
    index.add(done, { status: 'OK', endedAt: new Date().toISOString() });
    const other = new FakeSink();
    hub.connect(other, { watch: [done, 'inconnu'] });
    assert.deepEqual(other.names(), ['hello', 'end']);
    assert.deepEqual(JSON.parse(other.frames[0].data).watching, [done]);
    assert.deepEqual(other.payloads('end'), [{ id: done }]);
    hub.stop();
  });
});

describe('EventHub — clients lents (AC-3)', () => {
  it('un client qui ne lit pas ne retarde pas l’autre', () => {
    const { index, hub } = makeHub();
    const slow = new FakeSink(true);
    const fast = new FakeSink();
    hub.connect(slow);
    hub.connect(fast);
    const id = '20261015-140000-a-0001';
    index.add(id);
    for (let n = 0; n < 3; n += 1) index.emit('updated', id);
    // Écritures non attendues : les deux reçoivent tout dans le même tour de boucle.
    assert.deepEqual(fast.names(), ['hello', 'run', 'run', 'run']);
    assert.deepEqual(slow.names(), ['hello', 'run', 'run', 'run']);
    assert.equal(hub.stats().clients, 2);
    hub.stop();
  });

  it('ferme au-delà de 1 Mo en attente, sans toucher aux autres', async () => {
    const big = 'x'.repeat(200_000);
    const { index, clock, hub } = makeHub({ summarize: ((entry: IndexedRun) => ({ id: entry.folder, label: big })) as never });
    const slow = new FakeSink(true);
    const fast = new FakeSink();
    const slowClient = hub.connect(slow);
    hub.connect(fast);
    const id = '20261015-140100-a-0002';
    index.add(id);
    // Rafale de 1,2 Mo dans un seul tour : le client sain n'est pas jugé avant d'avoir pu lire.
    for (let n = 0; n < 6; n += 1) index.emit('updated', id);
    assert.equal(hub.stats().clients, 2);
    await settle();
    clock.advance(5_000);
    await slowClient.done;
    assert.equal(slow.aborted, true);
    assert.equal(slow.closed, true);
    assert.deepEqual(hub.stats(), { clients: 1, readers: 0, slowDisconnects: 1 });
    assert.equal(fast.payloads('run').length, 6);
    hub.stop();
  });

  it('ferme un client dont la plus vieille écriture attend depuis plus de 30 s', async () => {
    const { index, clock, hub } = makeHub();
    const slow = new FakeSink(true);
    const fast = new FakeSink();
    hub.connect(slow);
    hub.connect(fast);
    index.emit('rescan');
    await settle();
    clock.advance(14_000);
    await settle();
    clock.advance(11_000);
    assert.equal(hub.stats().clients, 2, 'encore ouvert à 25 s');
    await settle();
    clock.advance(10_000);
    assert.deepEqual(hub.stats(), { clients: 1, readers: 0, slowDisconnects: 1 });
    assert.equal(slow.aborted, true);
    hub.stop();
  });

  it(': ping toutes les 15 s', () => {
    const { clock, hub } = makeHub();
    const sink = new FakeSink();
    hub.connect(sink);
    clock.advance(14_999);
    assert.deepEqual(sink.raw, []);
    clock.advance(1);
    assert.deepEqual(sink.raw, [': ping\n\n']);
    clock.advance(15_000);
    assert.equal(sink.raw.length, 2);
    hub.stop();
  });
});

describe('EventHub — lecteurs et étapes (AC-3)', () => {
  it('600 lignes d’un coup : plusieurs steps de 500 étapes au plus, rien de perdu, offsets contigus', async (t) => {
    const dir = unitRunsDir(t);
    const { index, hub } = makeHub();
    const id = '20261015-150000-a-0001';
    mkdirSync(path.join(dir, id));
    const file = path.join(dir, id, 'transcript.jsonl');
    writeFileSync(file, '');
    index.add(id);
    const sink = new FakeSink();
    hub.connect(sink, { watch: [id] });
    assert.equal(hub.stats().readers, 1);
    // 600 lignes d'environ 560 octets : plus de 256 Ko, donc deux fenêtres de lecture (more → setImmediate).
    appendFileSync(file, Array.from({ length: 600 }, (_, n) => line(`${String(n).padStart(4, '0')} ${'é'.repeat(250)}`)).join(''));
    index.emit('transcript', id);
    await settle();
    const messages = sink.payloads<StepsMessage>('steps');
    assert.ok(messages.length >= 2, `messages : ${messages.length}`);
    let expected = 0;
    for (const message of messages) {
      assert.ok(message.steps.length <= MAX_STEPS_PER_MESSAGE);
      assert.equal(message.from, expected, 'offsets contigus');
      assert.equal(message.reset, false);
      expected = message.to;
    }
    assert.equal(expected, statSync(file).size);
    assert.deepEqual(keys(messages.flatMap((message) => message.steps)), keys(projectFile(file)));
    hub.stop();
  });

  it('lecteur créé à la fin courante du fichier, jamais au milieu d’une ligne ; partagé entre clients', async (t) => {
    const dir = unitRunsDir(t);
    const { index, hub } = makeHub();
    const id = '20261015-150100-a-0002';
    mkdirSync(path.join(dir, id));
    const file = path.join(dir, id, 'transcript.jsonl');
    const head = line('un') + line('deux');
    const partial = line('trois');
    writeFileSync(file, head + partial.slice(0, 10));
    index.add(id);
    const first = new FakeSink();
    const second = new FakeSink();
    const a = hub.connect(first, { watch: [id] });
    const b = hub.connect(second, { watch: [id] });
    assert.equal(hub.stats().readers, 1);
    appendFileSync(file, partial.slice(10));
    index.emit('transcript', id);
    await settle();
    for (const sink of [first, second]) {
      const [message] = sink.payloads<StepsMessage>('steps');
      assert.equal(message.from, Buffer.byteLength(head));
      assert.deepEqual(message.steps.map((step) => step.text), ['trois']);
    }
    hub.disconnect(a);
    assert.equal(hub.stats().readers, 1);
    hub.disconnect(b);
    assert.deepEqual(hub.stats(), { clients: 0, readers: 0, slowDisconnects: 0 });
    hub.stop();
  });

  it('run passé final : dernier steps puis end, lecteur libéré', async (t) => {
    const dir = unitRunsDir(t);
    const { index, hub } = makeHub();
    const id = '20261015-150200-a-0003';
    mkdirSync(path.join(dir, id));
    const file = path.join(dir, id, 'transcript.jsonl');
    writeFileSync(file, '');
    const entry = index.add(id);
    const sink = new FakeSink();
    hub.connect(sink, { watch: [id] });
    appendFileSync(file, line('a') + line('b') + '{"t":"x","stream":"stdout","li');
    entry.meta = normalizeMeta(runMeta(id, { status: 'OK', endedAt: new Date().toISOString() }))!;
    index.emit('updated', id);
    assert.deepEqual(sink.names(), ['hello', 'run', 'steps', 'end']);
    assert.deepEqual(sink.payloads<StepsMessage>('steps')[0].steps.map((step) => step.text), ['a', 'b'], 'reste sans \\n ignoré');
    assert.equal(hub.stats().readers, 0);
    index.emit('transcript', id);
    await settle();
    assert.equal(sink.payloads('steps').length, 1);
    hub.stop();
  });

  it('erreur passagère : offset inchangé, erreur dans errors(), relue au balayage de 5 s', async (t) => {
    const dir = unitRunsDir(t);
    let fail = true;
    const read: typeof readNewLines = (file, offset, maxBytes) => (fail
      ? { lines: [], offset, reset: false, more: false, skipped: 0, error: 'EBUSY' }
      : readNewLines(file, offset, maxBytes));
    const { index, clock, hub } = makeHub({ read });
    const id = '20261015-150300-a-0004';
    mkdirSync(path.join(dir, id));
    const file = path.join(dir, id, 'transcript.jsonl');
    writeFileSync(file, '');
    index.add(id);
    const sink = new FakeSink();
    hub.connect(sink, { watch: [id] });
    appendFileSync(file, line('a'));
    index.emit('transcript', id);
    assert.deepEqual(sink.payloads('steps'), []);
    assert.ok(hub.errors().some((error) => error.id === `events:${id}` && error.message.includes('EBUSY')));
    fail = false;
    clock.advance(5_000);
    const [message] = sink.payloads<StepsMessage>('steps');
    assert.equal(message.from, 0);
    assert.deepEqual(message.steps.map((step) => step.text), ['a']);
    assert.deepEqual(hub.errors(), []);
    hub.stop();
  });

  it('removed : événement à tous, lecteur libéré ; transcript tronqué : steps avec reset', async (t) => {
    const dir = unitRunsDir(t);
    const { index, hub } = makeHub();
    const id = '20261015-150400-a-0005';
    mkdirSync(path.join(dir, id));
    const file = path.join(dir, id, 'transcript.jsonl');
    writeFileSync(file, '');
    index.add(id);
    const sink = new FakeSink();
    const bystander = new FakeSink();
    hub.connect(sink, { watch: [id] });
    hub.connect(bystander);
    appendFileSync(file, line('a') + line('b') + line('c'));
    index.emit('transcript', id);
    writeFileSync(file, line('z'));
    index.emit('transcript', id);
    const [first, second] = sink.payloads<StepsMessage>('steps');
    assert.equal(first.reset, false);
    assert.deepEqual({ from: second.from, reset: second.reset, texts: second.steps.map((step) => step.text) }, { from: 0, reset: true, texts: ['z'] });
    assert.deepEqual(bystander.payloads('steps'), [], 'non abonné : aucune étape');

    index.runs.delete(id);
    index.emit('removed', id);
    assert.deepEqual(sink.payloads('removed'), [{ id }]);
    assert.deepEqual(bystander.payloads('removed'), [{ id }]);
    assert.equal(hub.stats().readers, 0);
    hub.stop();
  });

  it('stop() ferme les clients, vide les lecteurs, coupe les minuteurs et retire les écouteurs', async (t) => {
    unitRunsDir(t);
    const { index, clock, hub } = makeHub();
    const id = '20261015-150500-a-0006';
    index.add(id);
    const sink = new FakeSink();
    const client = hub.connect(sink, { watch: [id] });
    assert.equal(clock.count, 2, 'balayage et ping');
    hub.stop();
    await client.done;
    assert.equal(sink.aborted, true);
    assert.deepEqual(hub.stats(), { clients: 0, readers: 0, slowDisconnects: 0 });
    assert.deepEqual(hub.activity(), { sweep: false, pings: 0, immediates: 0 });
    assert.equal(clock.count, 0);
    for (const event of ['created', 'updated', 'removed', 'rescan', 'transcript'] as const) assert.equal(index.listenerCount(event), 0, event);
    assert.equal(hub.hasRoom(), false);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Intégration : serveur réel, client HTTP qui lit le flux

interface SseFrame { event: string; data: unknown; id?: string; retry?: number; at: number }

interface SseStream {
  status: number;
  headers: IncomingHttpHeaders;
  body: string;
  frames: SseFrame[];
  comments: string[];
  ended: Promise<void>;
  close(): void;
  /** Attend le premier `event` reçu à partir de la trame `from` (plafond anti-blocage de waitUntil, pas une borne). */
  next(event: string, from?: number): Promise<SseFrame>;
}

function openStream(server: ServerHandle, query = '', headers: Record<string, string> = {}): Promise<SseStream> {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port: server.port, path: `/api/events${query}`, headers }, (res) => {
      const frames: SseFrame[] = [];
      const comments: string[] = [];
      let buffer = '';
      let body = '';
      let endResolve!: () => void;
      const ended = new Promise<void>((settle) => (endResolve = settle));
      res.setEncoding('utf8');
      res.on('data', (chunk: string) => {
        body += chunk;
        buffer += chunk;
        let cut: number;
        while ((cut = buffer.indexOf('\n\n')) !== -1) {
          const block = buffer.slice(0, cut);
          buffer = buffer.slice(cut + 2);
          const frame: Partial<SseFrame> & { lines: string[] } = { lines: [] };
          for (const raw of block.split('\n')) {
            if (raw.startsWith(':')) comments.push(raw);
            else if (raw.startsWith('event: ')) frame.event = raw.slice(7);
            else if (raw.startsWith('data: ')) frame.lines.push(raw.slice(6));
            else if (raw.startsWith('id: ')) frame.id = raw.slice(4);
            else if (raw.startsWith('retry: ')) frame.retry = Number(raw.slice(7));
          }
          if (frame.event) frames.push({ event: frame.event, data: JSON.parse(frame.lines.join('\n')), id: frame.id, retry: frame.retry, at: Date.now() });
        }
      });
      res.on('end', endResolve);
      res.on('close', endResolve);
      res.on('error', endResolve);
      const next = (event: string, from = 0) =>
        waitUntil(() => frames.slice(from).find((frame) => frame.event === event), { what: `événement ${event}` });
      resolve({
        status: res.statusCode ?? 0, headers: res.headers, frames, comments, ended,
        get body() { return body; },
        close: () => req.destroy(),
        next,
      });
    });
    req.on('error', reject);
    req.end();
  });
}

async function api(server: ServerHandle, target: string): Promise<{ status: number; body: any }> {
  const response = await fetch(`http://127.0.0.1:${server.port}${target}`);
  return { status: response.status, body: await response.json() };
}

const health = async (server: ServerHandle) => (await api(server, '/api/health')).body;

async function waitIndexed(server: ServerHandle, id: string): Promise<void> {
  await waitUntil(async () => (await fetch(`http://127.0.0.1:${server.port}/api/runs/${id}`)).status === 200, { what: `run ${id} indexé` });
}

async function waitIdle(server: ServerHandle): Promise<void> {
  await waitUntil(async () => {
    const { events } = await health(server);
    return events.clients === 0 && events.readers === 0;
  }, { what: 'clients et lecteurs revenus à 0' });
}

function launch(actionId: string, registryFile = scriptsRegistry): string {
  // Les runs plantés par addRunningRun ont le pid du test : ils occupent des places de la file (ADR-0011).
  const env = {
    ...process.env, AGENTICOS_RUNS_DIR: fixture.runs, AGENTICOS_MAX_RUNS: '100',
    AGENTICOS_LOCK_DIR: path.join(fixture.root, 'verrou'),
  };
  const result = spawnSync(process.execPath, [cli, 'run', actionId, '--detach', '--registry', registryFile], {
    cwd: tmpdir(), encoding: 'utf8', env,
  });
  assert.equal(result.status, 0, result.stderr);
  return /^Run (\S+)/m.exec(result.stdout)![1];
}

/** Textes des étapes reçues dans des `steps` avant `end`, et nombre de ces messages. */
function stepsBeforeEnd(stream: SseStream): { count: number; lines: string[] } {
  const endIndex = stream.frames.findIndex((frame) => frame.event === 'end');
  const steps = stream.frames.slice(0, endIndex === -1 ? undefined : endIndex).filter((frame) => frame.event === 'steps');
  const lines = steps.flatMap((frame) => (frame.data as StepsMessage).steps.map((step) => step.text).filter((text): text is string => Boolean(text)));
  return { count: steps.length, lines };
}

/**
 * Script pas à pas (issue #32) : chaque ligne n'est écrite qu'après le marqueur `go-<n-1>` posé par le test, qui ne
 * le pose qu'une fois la ligne précédente reçue dans le flux. La diffusion au fil de l'eau se prouve ainsi sans
 * dépendre du rythme de la machine. Plafond d'attente propre au script : 60 s par marqueur, puis il continue.
 */
function stepScriptRegistry(): { registryFile: string; dir: string } {
  const dir = mkdtempSync(path.join(tmpdir(), 'agenticos-pas-a-pas-'));
  roots.push(dir);
  const script = [
    'foreach ($n in 1..5) {',
    '  $go = Join-Path $PSScriptRoot ("go-" + ($n - 1))',
    '  for ($i = 0; $i -lt 1200 -and -not (Test-Path $go); $i++) { Start-Sleep -Milliseconds 50 }',
    '  Write-Output ("étape " + $n + " — é")',
    '}',
    '',
  ].join('\r\n');
  // BOM : un .ps1 sans BOM est lu en ANSI par PowerShell 5.1.
  writeFileSync(path.join(dir, 'pas-a-pas.ps1'), '\ufeff' + script, 'utf8');
  writeFileSync(path.join(dir, 'actions.yaml'), 'actions:\n  - { id: pas-a-pas, label: Pas à pas, runner: script, command: pas-a-pas.ps1, timeout: 10m }\n');
  return { registryFile: path.join(dir, 'actions.yaml'), dir };
}

/**
 * Lance le script pas à pas et le suit dans le flux `?watch=<id>` : la ligne n doit être reçue (événement `steps`)
 * avant que le test écrive `go-n`, sans `end` avant la fin. Rend le nombre de `steps` avant `end` et leurs textes.
 * Le `finally` libère toujours le script (go-0 à go-4) avant de fermer le flux : une assertion qui échoue tôt ne laisse
 * ni worker ni PowerShell vivants jusqu'au plafond de 60 s par marqueur du script.
 */
async function driveStepScript(server: ServerHandle): Promise<{ count: number; lines: string[] }> {
  const { registryFile, dir } = stepScriptRegistry();
  const id = launch('pas-a-pas', registryFile);
  await waitIndexed(server, id);
  const stream = await openStream(server, `?watch=${id}`);
  try {
    assert.equal(stream.status, 200);
    assert.deepEqual(((await stream.next('hello')).data as { watching: string[] }).watching, [id]);
    writeFileSync(path.join(dir, 'go-0'), '');
    for (let n = 1; n <= 4; n += 1) {
      // La ligne n est reçue alors que le script attend encore go-n : PowerShell ne retient pas sa sortie.
      await waitUntil(() => stepsBeforeEnd(stream).lines.includes(`étape ${n} — é`), { what: `étape ${n} dans le flux` });
      assert.equal(stream.frames.some((frame) => frame.event === 'end'), false, `pas de end avant go-${n}`);
      writeFileSync(path.join(dir, `go-${n}`), '');
    }
    await stream.next('end');
    return stepsBeforeEnd(stream);
  } finally {
    for (let n = 0; n <= 4; n += 1) writeFileSync(path.join(dir, `go-${n}`), '');
    stream.close();
  }
}

describe('/api/events — serveur réel (AC-3)', () => {
  let handle: ServerHandle;

  before(async () => {
    handle = await startServer({ port: 0, distDir: fixture.site, registryFile: registry });
  });

  after(async () => {
    await handle.close();
  });

  it('run script pas à pas : chaque ligne arrive dans le flux avant la suivante, puis end, lecteur libéré', async () => {
    const { count, lines } = await driveStepScript(handle);
    assert.deepEqual(lines, [1, 2, 3, 4, 5].map((n) => `étape ${n} — é`));
    assert.ok(count >= 4, `steps avant end : ${count}`);
    await waitIdle(handle);
  });

  it('en-têtes : text/event-stream, no-store ; health expose events', async () => {
    const stream = await openStream(handle);
    try {
      assert.equal(stream.headers['content-type'], 'text/event-stream');
      assert.equal(stream.headers['cache-control'], 'no-store');
      const hello = await stream.next('hello');
      assert.equal(hello.retry, 2000);
      const { events } = await health(handle);
      assert.deepEqual(Object.keys(events).sort(), ['clients', 'readers', 'slowDisconnects']);
      assert.equal(events.clients, 1);
    } finally {
      stream.close();
    }
    await waitIdle(handle);
  });

  it('50 connexions avec watch ouvertes puis fermées : clients et lecteurs reviennent à 0', async () => {
    const id = '20261015-160000-cinquante-0001';
    addRunningRun(id, line('avant'));
    await waitIndexed(handle, id);
    for (let batch = 0; batch < 5; batch += 1) {
      const streams = await Promise.all(Array.from({ length: 10 }, () => openStream(handle, `?watch=${id}`)));
      await Promise.all(streams.map((stream) => stream.next('hello')));
      const { events } = await health(handle);
      assert.deepEqual({ clients: events.clients, readers: events.readers }, { clients: 10, readers: 1 });
      for (const stream of streams) stream.close();
      await waitIdle(handle);
    }
  });

  it('watch par traversée ou hérité : watching vide, aucun lecteur', async () => {
    const stream = await openStream(handle, '?watch=..%2F..%2Fpackage.json,legacy:x,..%5Cmeta.json');
    try {
      const hello = await stream.next('hello');
      assert.deepEqual((hello.data as { watching: string[] }).watching, []);
      assert.equal((await health(handle)).events.readers, 0);
    } finally {
      stream.close();
    }
    await waitIdle(handle);
  });

  it('Origin étranger → 403 ; même origine acceptée', async () => {
    const evil = await openStream(handle, '', { Origin: 'http://evil.example' });
    assert.equal(evil.status, 403);
    evil.close();
    const same = await openStream(handle, '', { Origin: `http://127.0.0.1:${handle.port}` });
    assert.equal(same.status, 200);
    same.close();
    await waitIdle(handle);
  });

  it('17e client → 503 JSON', async () => {
    const streams = await Promise.all(Array.from({ length: 16 }, () => openStream(handle)));
    try {
      await Promise.all(streams.map((stream) => stream.next('hello')));
      const extra = await openStream(handle);
      assert.equal(extra.status, 503);
      await extra.ended;
      assert.ok(typeof JSON.parse(extra.body).error === 'string');
    } finally {
      for (const stream of streams) stream.close();
    }
    await waitIdle(handle);
  });

  it('run supprimé pendant le suivi → removed, lecteur libéré', async () => {
    const id = '20261015-160100-supprime-0002';
    addRunningRun(id);
    await waitIndexed(handle, id);
    const stream = await openStream(handle, `?watch=${id}`);
    try {
      await stream.next('hello');
      assert.equal((await health(handle)).events.readers, 1);
      rmSync(path.join(fixture.runs, id), { recursive: true, force: true });
      const removed = await stream.next('removed');
      assert.deepEqual(removed.data, { id });
      assert.equal((await health(handle)).events.readers, 0);
    } finally {
      stream.close();
    }
    await waitIdle(handle);
  });

  it('transcript tronqué pendant le suivi → steps avec reset', async () => {
    const id = '20261015-160200-tronque-0003';
    addRunningRun(id);
    await waitIndexed(handle, id);
    const stream = await openStream(handle, `?watch=${id}`);
    try {
      await stream.next('hello');
      appendFileSync(transcriptOf(id), line('un') + line('deux') + line('trois'));
      await stream.next('steps');
      const mark = stream.frames.length;
      writeFileSync(transcriptOf(id), line('z'));
      await waitUntil(() => stream.frames.slice(mark).some((frame) => frame.event === 'steps' && (frame.data as StepsMessage).reset), { what: 'steps reset' });
      const reset = stream.frames.slice(mark).find((frame) => frame.event === 'steps' && (frame.data as StepsMessage).reset)!.data as StepsMessage;
      assert.equal(reset.from, 0);
      assert.deepEqual(reset.steps.map((step) => step.text), ['z']);
    } finally {
      stream.close();
    }
    await waitIdle(handle);
  });

  it('watch d’un run fini → end juste après hello, aucun lecteur', async () => {
    const stream = await openStream(handle, `?watch=${OK_RUN}`);
    try {
      await stream.next('end');
      assert.deepEqual(stream.frames.slice(0, 2).map((frame) => frame.event), ['hello', 'end']);
      assert.deepEqual(stream.frames[1].data, { id: OK_RUN });
      assert.equal((await health(handle)).events.readers, 0);
    } finally {
      stream.close();
    }
    await waitIdle(handle);
  });

  it('fusion flux + steps?from=0 lancée au milieu du run : ni perte ni doublon', async () => {
    const id = '20261015-160300-fusion-0004';
    addRunningRun(id, Array.from({ length: 30 }, (_, n) => line(`avant ${n}`)).join(''));
    await waitIndexed(handle, id);
    const stream = await openStream(handle, `?watch=${id}`);
    try {
      await stream.next('hello');
      let rest: { from: number; to: number; steps: Step[]; more: boolean } | null = null;
      for (let n = 0; n < 60; n += 1) {
        appendFileSync(transcriptOf(id), line(`pendant ${n}`, n % 7 === 0 ? 'stderr' : 'stdout'));
        if (n === 20) rest = (await api(handle, `/api/runs/${id}/steps?from=0`)).body;
        // Espacement des écritures pour varier l'entrelacement flux / reprise ; aucune assertion n'en dépend.
        await sleep(20);
      }
      finishRun(id);
      await stream.next('end');

      // Client de l'AC-4 : état initial de la reprise, puis les steps du flux dans l'ordre reçu.
      let list = [...rest!.steps];
      let lastTo = rest!.to;
      for (const frame of stream.frames) {
        if (frame.event !== 'steps') continue;
        const message = frame.data as StepsMessage;
        if (message.reset) {
          list = [];
          lastTo = 0;
        }
        while (message.from > lastTo) {
          const gap = (await api(handle, `/api/runs/${id}/steps?from=${lastTo}`)).body;
          list.push(...gap.steps.filter((step: Step) => step.o >= lastTo));
          lastTo = gap.to;
          if (!gap.more) break;
        }
        list.push(...message.steps.filter((step) => step.o >= lastTo));
        lastTo = Math.max(lastTo, message.to);
      }
      assert.deepEqual(keys(list), keys(projectFile(transcriptOf(id))));
      assert.equal(list.length, 90);
    } finally {
      stream.close();
    }
    await waitIdle(handle);
  });
});

describe('/api/runs/:id/steps (AC-4)', () => {
  let handle: ServerHandle;

  before(async () => {
    handle = await startServer({ port: 0, distDir: fixture.site, registryFile: registry });
  });

  after(async () => {
    await handle.close();
  });

  it('from invalide → 400 ; id hérité ou inconnu → 404', async () => {
    for (const from of ['abc', '-1', '1.5', '', '1e3']) {
      assert.equal((await api(handle, `/api/runs/${OK_RUN}/steps?from=${from}`)).status, 400, `from=${from}`);
    }
    assert.equal((await api(handle, `/api/runs/${encodeURIComponent('legacy:2026-10-13T14:31:13|hygiene|OK')}/steps`)).status, 404);
    assert.equal((await api(handle, '/api/runs/20991231-000000-inconnu-0000/steps')).status, 404);
  });

  it('run fini : from absent vaut 0, final ; au-delà ou au milieu d’une ligne → depuis 0 avec reset ; sans transcript → vide', async () => {
    const all = await api(handle, `/api/runs/${OK_RUN}/steps`);
    assert.equal(all.status, 200);
    assert.deepEqual(Object.keys(all.body).sort(), ['final', 'from', 'more', 'reset', 'steps', 'to']);
    assert.equal(all.body.final, true);
    assert.equal(all.body.from, 0);
    assert.equal(all.body.to, statSync(transcriptOf(OK_RUN)).size);
    assert.deepEqual(all.body.steps.map((step: Step) => step.text), ['Bonjour']);
    for (const from of [999_999, 1]) {
      const { body } = await api(handle, `/api/runs/${OK_RUN}/steps?from=${from}`);
      assert.deepEqual({ from: body.from, reset: body.reset, count: body.steps.length }, { from: 0, reset: true, count: 1 }, `from=${from}`);
    }
    const end = await api(handle, `/api/runs/${OK_RUN}/steps?from=${all.body.to}`);
    assert.deepEqual({ ...end.body, steps: end.body.steps.length }, { from: all.body.to, to: all.body.to, steps: 0, final: true, more: false, reset: false });
    assert.deepEqual((await api(handle, `/api/runs/${M0_RUN}/steps?from=12`)).body, { from: 0, to: 0, steps: [], final: true, more: false, reset: false });
  });

  it('arriéré de 3 Mo : au plus 2 Mo par réponse, more, et la suite par from=to sans perte', async () => {
    const id = '20261015-170000-arriere-0001';
    const big = Array.from({ length: 6_000 }, (_, n) => line(`${n} ${'x'.repeat(480)}`)).join('');
    addRunningRun(id, big);
    await waitIndexed(handle, id);
    const first = (await api(handle, `/api/runs/${id}/steps?from=0`)).body;
    assert.equal(first.more, true);
    assert.equal(first.final, false);
    assert.ok(first.to <= 2 * 1024 * 1024 + 1024, `to=${first.to}`);
    // Plafond de 2 000 étapes par réponse : la suite se lit page par page, par from=to, sans perte ni doublon.
    assert.ok(first.steps.length <= 2_000, `steps=${first.steps.length}`);
    const all = [...first.steps];
    let page = first;
    for (let guard = 0; page.more && guard < 10; guard += 1) {
      const next = (await api(handle, `/api/runs/${id}/steps?from=${page.to}`)).body;
      assert.equal(next.from, page.to);
      assert.ok(next.steps.length <= 2_000, `steps=${next.steps.length}`);
      all.push(...next.steps);
      page = next;
    }
    assert.equal(page.more, false);
    assert.deepEqual(keys(all), keys(projectFile(transcriptOf(id))));
  });
});

describe('/api/events — repli sans watcher, arrêt', () => {
  // Sans watcher, seul le tick relit le transcript : le script pas à pas prouve que la ligne n est livrée pendant le
  // run (avant go-n), donc que le repli par le tick diffuse bien au fil de l'eau.
  it('watch: false : le tick livre chaque ligne du run pendant son exécution, puis end', async (t) => {
    const server = await startServer({ port: 0, distDir: fixture.site, registryFile: registry, watch: false });
    t.after(() => server.close());
    const { count, lines } = await driveStepScript(server);
    t.diagnostic(`sans watcher : ${count} steps avant end`);
    assert.deepEqual(lines, [1, 2, 3, 4, 5].map((n) => `étape ${n} — é`));
    assert.ok(count >= 4, `steps avant end : ${count}`);
  });

  it('handle.close() ferme les flux et ne laisse aucun minuteur', async () => {
    const server = await startServer({ port: 0, distDir: fixture.site, registryFile: registry });
    const id = '20261015-180000-arret-0001';
    addRunningRun(id);
    await waitIndexed(server, id);
    const stream = await openStream(server, `?watch=${id}`);
    await stream.next('hello');
    assert.equal(server.events.stats().readers, 1);
    await server.close();
    await stream.ended;
    assert.deepEqual(server.events.stats(), { clients: 0, readers: 0, slowDisconnects: 0 });
    assert.deepEqual(server.events.activity(), { sweep: false, pings: 0, immediates: 0 });
    assert.deepEqual(server.index.activity(), { watcher: false, timers: 0 });
  });
});

describe('EventHub — registre relu à la demande (03-04, AC-1)', () => {
  it('rescan au balayage quand l’empreinte change ; premier balayage muet ; requête intermédiaire sans effet ; au plus un rescan', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'agenticos-hub-registry-'));
    roots.push(dir);
    const file = path.join(dir, 'actions.yaml');
    const old = new Date('2026-01-01T00:00:00Z');
    const write = (content: string, at: number) => {
      writeFileSync(file, content);
      utimesSync(file, new Date(old.getTime() + at), new Date(old.getTime() + at));
    };
    write('actions:\n  - { id: a, label: A, runner: claude, prompt: P }\n', 0);
    const live = new LiveRegistry(file);
    const index = new FakeIndex();
    const clock = new FakeClock();
    const hub = new EventHub({ index: index as unknown as HubIndex, clock, registryChanged: fingerprintProbe(live) });
    hub.start();
    const sink = new FakeSink();
    hub.connect(sink);
    const rescans = () => sink.names().filter((name) => name === 'rescan').length;

    clock.advance(5_000);
    assert.equal(rescans(), 0, 'rien n’a changé');

    // Seul le registre change, et une requête le recharge avant le balayage : le hub voit quand même le changement.
    write('actions:\n  - { id: a, label: A2, runner: claude, prompt: P }\n', 1_000);
    assert.equal(live.current().registry.actions[0]!.label, 'A2');
    clock.advance(5_000);
    assert.equal(rescans(), 1, 'registre seul, requête intermédiaire : un rescan');

    // Nouveau changement du registre : un rescan de plus, un seul.
    write('actions:\n  - { id: a, label: A3, runner: claude, prompt: P }\n', 2_000);
    clock.advance(5_000);
    assert.equal(rescans(), 2, 'registre modifié : un seul rescan de plus');

    write('actions:\n  - { id: a, label: A3, runner: claude, prompt: P }\n', 3_000);
    clock.advance(5_000);
    assert.equal(rescans(), 2, 'même contenu : aucune diffusion');
    hub.stop();
  });

  it('sonde du registre qui lève : erreur events:registry dans health, puis effacée', () => {
    let fail = true;
    const index = new FakeIndex();
    const clock = new FakeClock();
    const hub = new EventHub({
      index: index as unknown as HubIndex, clock, registryChanged: () => {
        if (fail) throw new Error('registre en panne');
        return false;
      },
    });
    hub.start();
    assert.ok(hub.errors().some((error) => error.id === 'events:registry'));
    fail = false;
    clock.advance(5_000);
    assert.ok(!hub.errors().some((error) => error.id === 'events:registry'));
    hub.stop();
  });
});

describe('EventHub — persona d’iZy relue à chaud (M4, lot P)', () => {
  it('`persona` au balayage quand une réplique change, sans rescan ; fichier cassé : rien, version précédente servie', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'agenticos-hub-persona-'));
    roots.push(dir);
    const file = path.join(dir, 'persona.yaml');
    const old = new Date('2026-01-01T00:00:00Z');
    const write = (content: string, at: number) => {
      writeFileSync(file, content);
      utimesSync(file, new Date(old.getTime() + at), new Date(old.getTime() + at));
    };
    const bank = (text: string) => Array.from({ length: 5 }, (_, n) => `      - "${text} ${n}"`).join('\n');
    const persona = (text: string) => `version: 1\nevenements:\n  inbox_zero:\n    jarvis:\n${bank(text)}\n`;
    write(persona('Boîte vide.'), 0);
    const live = new LivePersona(file);
    const index = new FakeIndex();
    const clock = new FakeClock();
    const hub = new EventHub({ index: index as unknown as HubIndex, clock, personaChanged: personaProbe(live) });
    hub.start();
    const sink = new FakeSink();
    hub.connect(sink);
    const count = (name: string) => sink.names().filter((event) => event === name).length;

    clock.advance(5_000);
    assert.equal(count('persona'), 0, 'rien n’a changé');

    write(persona('Tout est lu.'), 1_000);
    clock.advance(5_000);
    assert.equal(count('persona'), 1, 'une réplique modifiée : un événement persona en 5 s au plus');
    assert.equal(count('rescan'), 0, 'les listes ne sont pas rechargées');
    assert.deepEqual(sink.payloads('persona'), [{}]);

    write('version: 1\nevenements: [\n', 2_000);
    clock.advance(5_000);
    assert.equal(count('persona'), 1, 'fichier cassé : la version servie ne change pas, rien n’est diffusé');
    assert.equal(live.payload().evenements.inbox_zero?.jarvis[0], 'Tout est lu. 0');
    assert.ok(live.healthErrors().some((error) => /YAML invalide/.test(error.message)));
    hub.stop();
  });

  it('sonde de la persona qui lève : erreur events:persona, puis effacée', () => {
    let fail = true;
    const clock = new FakeClock();
    const hub = new EventHub({
      index: new FakeIndex() as unknown as HubIndex, clock, personaChanged: () => {
        if (fail) throw new Error('persona en panne');
        return false;
      },
    });
    hub.start();
    assert.ok(hub.errors().some((error) => error.id === 'events:persona'));
    fail = false;
    clock.advance(5_000);
    assert.ok(!hub.errors().some((error) => error.id === 'events:persona'));
    hub.stop();
  });
});

describe('EventHub — autonomie.json relu à chaud (#45)', () => {
  it('`autonomy` au balayage quand le fichier change (CLI compris), sans rescan ; rien sans changement', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'agenticos-hub-autonomy-'));
    roots.push(dir);
    const file = path.join(dir, 'autonomie.json');
    const old = new Date('2026-01-01T00:00:00Z');
    const write = (content: string, at: number) => {
      writeFileSync(file, content);
      utimesSync(file, new Date(old.getTime() + at), new Date(old.getTime() + at));
    };
    const clock = new FakeClock();
    const hub = new EventHub({ index: new FakeIndex() as unknown as HubIndex, clock, autonomyChanged: autonomyFileProbe(() => file) });
    hub.start();
    const sink = new FakeSink();
    hub.connect(sink);
    const count = (name: string) => sink.names().filter((event) => event === name).length;

    clock.advance(5_000);
    assert.equal(count('autonomy'), 0, 'fichier absent, rien n’a changé');
    write('{"schemaVersion":1,"pause":null,"actions":{}}', 0);
    clock.advance(5_000);
    assert.equal(count('autonomy'), 1, 'fichier apparu');
    clock.advance(5_000);
    assert.equal(count('autonomy'), 1, 'inchangé : rien');
    write('{"schemaVersion":1,"pause":{"active":true,"at":"2026-12-02T08:00:00.000Z"},"actions":{}}', 1_000);
    clock.advance(5_000);
    assert.equal(count('autonomy'), 2, 'mtime et taille changés (pause posée en CLI)');
    assert.equal(count('rescan'), 0);
    hub.stop();
  });

  it('notifyAutonomy diffuse aussitôt ; une sonde qui lève : erreur events:autonomy, puis effacée', () => {
    let fail = true;
    const clock = new FakeClock();
    const hub = new EventHub({
      index: new FakeIndex() as unknown as HubIndex, clock, autonomyChanged: () => {
        if (fail) throw new Error('stat en panne');
        return false;
      },
    });
    hub.start();
    assert.ok(hub.errors().some((error) => error.id === 'events:autonomy'));
    fail = false;
    clock.advance(5_000);
    assert.ok(!hub.errors().some((error) => error.id === 'events:autonomy'));
    const sink = new FakeSink();
    hub.connect(sink);
    hub.notifyAutonomy();
    assert.equal(sink.names().filter((event) => event === 'autonomy').length, 1);
    hub.stop();
    hub.notifyAutonomy();
    assert.equal(sink.names().filter((event) => event === 'autonomy').length, 1, 'arrêté : plus rien');
  });
});
