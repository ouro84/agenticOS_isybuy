// To-do Notion côté serveur (#37, lot B, ADR-0030) : cache relu et revalidé, démarrage et report de créneau, rafraîchir
// idempotent, « Suivre » (cache seul, parcours, déjà suivi, slug pris), routes, et le vrai CLI pour un titre en `-`.
// Index, registre, Planificateur, horloge et minuteur sont des doubles ; seul le dernier groupe lance le vrai CLI.

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { loadRegistry } from '../src/registry/load.ts';
import { createApp } from '../src/server/app.ts';
import type { IndexReader } from '../src/server/app.ts';
import { launchByCli } from '../src/server/launcher.ts';
import type { LaunchRequest, LaunchResult } from '../src/server/launcher.ts';
import { MarksStore } from '../src/server/marks.ts';
import { SearchIndex } from '../src/server/search.ts';
import type { ScheduleSnapshot } from '../src/server/schedule.ts';
import { LaunchGate } from '../src/server/launch-gate.ts';
import { findByNotion, notionLookup, SubjectIndex } from '../src/server/subjects.ts';
import { readTodoFile, TODO_FRESH_MS, TODO_SLOT_MS, TodoService } from '../src/server/todo.ts';
import type { TodoOptions, TodoView } from '../src/server/todo.ts';
import { extractTodo } from '../src/runs/todo.ts';
import type { TodoItem } from '../src/runs/todo.ts';

const NOW = Date.parse('2026-11-25T10:00:00.000Z');
const minutes = (n: number) => n * 60_000;
const at = (offsetMs: number) => new Date(NOW + offsetMs).toISOString();

const todoAction = { id: 'notion-todo', label: 'To-do Notion', runner: 'claude', provider: 'AgentPO', provides: 'todo', params: [] };
const otherAction = { id: 'autre', label: 'Autre', runner: 'claude', provider: 'AgentPO', params: [] };
const journey = (id: string, steps: string[] = []) => ({
  id, label: `Parcours ${id}`, provider: 'AgentPO', steps: steps.map((label) => ({ id: label.toLowerCase(), label })), source: { file: 'x.yaml', line: 1 },
});

const item = (title: string, url: string, extra: Partial<TodoItem> = {}): TodoItem => ({
  title, url, status: 'En cours', horizon: 'Now', jiraUrl: null, jiraKey: null, ...extra,
});
const fileOf = (items: TodoItem[], truncated = false) => ({ schemaVersion: 1, truncated, items });

const NOTION_A = 'https://www.notion.so/Facturation-0123456789abcdef0123456789abcdef';
const NOTION_B = 'https://www.notion.so/Paiement-fedcba9876543210fedcba9876543210';

interface FakeRun { folder: string; meta: { actionId: string; status: string; createdAt: string; startedAt: string | null; endedAt: string | null; parentRunId: string | null } }
const fakeRun = (folder: string, status: string, endOffset: number | null, actionId = 'notion-todo'): FakeRun => ({
  folder,
  meta: { actionId, status, createdAt: at(endOffset ?? 0), startedAt: at(endOffset ?? 0), endedAt: endOffset === null ? null : at(endOffset), parentRunId: null },
});

class Harness {
  runs: FakeRun[] = [];
  files = new Map<string, unknown>();
  actions: unknown[] = [todoAction, otherAction];
  journeys = [journey('produit')];
  subjects: { id: string; notion: string | null }[] = [];
  launches: LaunchRequest[] = [];
  launch: (request: LaunchRequest) => Promise<LaunchResult> = async (request) => {
    this.launches.push(request);
    return request.command === 'subject-new' ? { ok: true, id: 'sujet-cree' } : { ok: true, id: 'run-lance' };
  };
  now = NOW;
  timers: { cb: () => void; ms: number; cancelled: boolean }[] = [];
  snapshot: ScheduleSnapshot = { tasks: [], readAt: at(0), pending: false, error: null };
  scheduleRefreshes = 0;

  service(extra: Partial<TodoOptions> = {}): TodoService {
    return new TodoService({
      registry: () => ({ registry: { actions: this.actions, journeys: this.journeys } as never }),
      index: { list: () => this.runs as never, ingest: () => undefined as never },
      subjects: { current: () => ({ listing: { subjects: this.subjects, invalid: [], issues: [] } }) as never },
      launch: (request) => this.launch(request),
      registryFile: 'actions.yaml',
      schedule: {
        refresh: async () => { this.scheduleRefreshes++; },
        current: () => this.snapshot,
      },
      now: () => this.now,
      setTimer: (cb, ms) => {
        const timer = { cb, ms, cancelled: false };
        this.timers.push(timer);
        return () => { timer.cancelled = true; };
      },
      readTodo: (folder) => (this.files.has(folder) ? { sig: JSON.stringify(this.files.get(folder)), raw: this.files.get(folder) } : null),
      log: () => undefined,
      ...extra,
    });
  }
}

const task = (extra: Record<string, unknown>) => ({ folder: '\\AgentPO\\', name: 'autre', state: 'Ready', nextRunAt: null, lastRunAt: null, lastResult: 0, ...extra });
const asView = (value: TodoView) => {
  assert.ok(value.available);
  return value;
};

describe('lecture du cache', () => {
  it('sans action fournit: todo : { available: false }, refresh 404, aucun run au démarrage', async () => {
    const h = new Harness();
    h.actions = [otherAction];
    const service = h.service();
    assert.deepEqual(service.view(), { available: false });
    assert.equal((await service.refresh()).status, 404);
    assert.equal((await service.follow(NOTION_A)).status, 404);
    await service.startupRefresh();
    assert.equal(h.launches.length, 0);
  });

  it('prend le todo.json du dernier run OK, avec le sujet déjà suivi par identifiant de page', () => {
    const h = new Harness();
    h.runs = [fakeRun('run-1', 'OK', -minutes(50)), fakeRun('run-2', 'OK', -minutes(5))];
    h.files.set('run-1', fileOf([item('Ancien', NOTION_B)]));
    h.files.set('run-2', fileOf([item('Facturation', NOTION_A, { jiraKey: 'IDT-12', jiraUrl: 'https://jira.example.com/browse/IDT-12' }), item('Paiement', NOTION_B)]));
    h.subjects = [{ id: 'facturation', notion: 'https://notion.so/autre-titre-0123456789ABCDEF0123456789abcdef?pvs=4' }];
    const view = asView(h.service().view());
    assert.equal(view.actionId, 'notion-todo');
    assert.equal(view.cacheRunId, 'run-2');
    assert.equal(view.readAt, at(-minutes(5)));
    assert.deepEqual(view.items.map((entry) => [entry.title, entry.subjectId]), [['Facturation', 'facturation'], ['Paiement', null]]);
    assert.equal(view.items[0]!.jiraKey, 'IDT-12');
    assert.deepEqual(view.journeys, [{ id: 'produit', label: 'Parcours produit', stepCount: 0, first: null, last: null }]);
    assert.equal(view.runningSince, null);
    assert.equal(view.lastFailure, null);
    assert.equal(view.runningRunId, null);
  });

  it('runningSince : début du run en cours ; résumé des parcours (nombre, première et dernière étape)', () => {
    const h = new Harness();
    h.journeys = [journey('produit', ['Cadrage', 'Spécification', 'Recette']), journey('vide')];
    h.runs = [fakeRun('run-1', 'OK', -minutes(50)), { ...fakeRun('run-2', 'EN_COURS', null), meta: { ...fakeRun('run-2', 'EN_COURS', null).meta, startedAt: at(-minutes(2)) } }];
    h.files.set('run-1', fileOf([item('Facturation', NOTION_A)]));
    const view = asView(h.service().view());
    assert.equal(view.runningRunId, 'run-2');
    assert.equal(view.runningSince, at(-minutes(2)));
    assert.deepEqual(view.journeys, [
      { id: 'produit', label: 'Parcours produit', stepCount: 3, first: 'Cadrage', last: 'Recette' },
      { id: 'vide', label: 'Parcours vide', stepCount: 0, first: null, last: null },
    ]);
  });

  it('un todo.json invalide ou absent écarte le run : repli sur le run précédent ; PARTIEL tronqué compte', () => {
    const h = new Harness();
    h.runs = [fakeRun('run-1', 'PARTIEL', -minutes(50)), fakeRun('run-2', 'OK', -minutes(20)), fakeRun('run-3', 'OK', -minutes(5))];
    h.files.set('run-1', fileOf([item('Ancien', NOTION_B)], true));
    h.files.set('run-2', { schemaVersion: 2, items: [] });
    // run-3 : pas de fichier du tout.
    const service = h.service();
    let view = asView(service.view());
    assert.equal(view.cacheRunId, 'run-1');
    assert.equal(view.truncated, true);
    // Le fichier du run le plus récent devient valide : il passe devant, sans redémarrage.
    h.files.set('run-3', fileOf([item('Frais', NOTION_A)]));
    view = asView(service.view());
    assert.equal(view.cacheRunId, 'run-3');
    assert.equal(view.truncated, false);
    // Aucun cache valide : liste vide, readAt null.
    h.files.clear();
    view = asView(service.view());
    assert.deepEqual([view.items.length, view.readAt, view.cacheRunId], [0, null, null]);
  });

  it('dernière lecture échouée : liste gardée, lastFailure avec le CR ; run en cours signalé ; suites ignorées', () => {
    const h = new Harness();
    h.runs = [fakeRun('run-1', 'OK', -minutes(40)), fakeRun('run-2', 'PANNE', -minutes(10)), fakeRun('run-3', 'EN_COURS', null)];
    h.runs.push({ ...fakeRun('run-suite', 'ECHEC', -minutes(1)), meta: { ...fakeRun('x', 'ECHEC', -minutes(1)).meta, parentRunId: 'run-2' } });
    h.runs.push(fakeRun('run-autre', 'ECHEC', -minutes(1), 'autre'));
    h.files.set('run-1', fileOf([item('Gardé', NOTION_A)]));
    const view = asView(h.service().view());
    assert.deepEqual(view.items.map((entry) => entry.title), ['Gardé']);
    assert.deepEqual(view.lastFailure, { runId: 'run-2', at: at(-minutes(10)), status: 'PANNE' });
    assert.equal(view.runningRunId, 'run-3');
  });

  it('un run OK sans bloc exploitable plus récent que le cache est aussi un échec visible', () => {
    const h = new Harness();
    h.runs = [fakeRun('run-1', 'OK', -minutes(40)), fakeRun('run-2', 'OK', -minutes(10))];
    h.files.set('run-1', fileOf([item('Gardé', NOTION_A)]));
    const view = asView(h.service().view());
    assert.equal(view.cacheRunId, 'run-1');
    assert.equal(view.lastFailure?.runId, 'run-2');
  });
});

describe('todo.json réel sur disque', () => {
  let runsDir: string;
  const saved = process.env.AGENTICOS_RUNS_DIR;
  before(() => {
    runsDir = mkdtempSync(path.join(tmpdir(), 'agenticos-todo-runs-'));
    process.env.AGENTICOS_RUNS_DIR = runsDir;
  });
  after(() => {
    if (saved === undefined) delete process.env.AGENTICOS_RUNS_DIR;
    else process.env.AGENTICOS_RUNS_DIR = saved;
    rmSync(runsDir, { recursive: true, force: true });
  });

  it('relit et revalide : JSON illisible, URL à identifiants, trop gros → run sauté ; fichier valide → cache', () => {
    const h = new Harness();
    h.runs = [fakeRun('run-ok', 'OK', -minutes(30)), fakeRun('run-json', 'OK', -minutes(20)), fakeRun('run-url', 'OK', -minutes(10)), fakeRun('run-gros', 'OK', -minutes(5))];
    const write = (folder: string, text: string) => {
      mkdirSync(path.join(runsDir, folder), { recursive: true });
      writeFileSync(path.join(runsDir, folder, 'todo.json'), text, 'utf8');
    };
    write('run-ok', JSON.stringify(fileOf([item('Valide', NOTION_A)])));
    write('run-json', '{ pas du json');
    write('run-url', JSON.stringify(fileOf([item('Piège', 'https://user:mdp@example.com/x')])));
    write('run-gros', ' '.repeat(2 * 1024 * 1024));
    const service = new TodoService({
      registry: () => ({ registry: { actions: [todoAction], journeys: [] } as never }),
      index: { list: () => h.runs as never },
      subjects: { current: () => ({ listing: { subjects: [], invalid: [], issues: [] } }) as never },
      launch: async () => ({ ok: true, id: 'x' }), registryFile: 'actions.yaml',
    });
    const view = asView(service.view());
    assert.equal(view.cacheRunId, 'run-ok');
    assert.deepEqual(view.items.map((entry) => entry.title), ['Valide']);
  });
});

describe('démarrage', () => {
  it('cache périmé ou absent, rien en cours, aucune tâche proche : un run sans paramètre', async () => {
    const h = new Harness();
    await h.service().startupRefresh();
    assert.deepEqual(h.launches, [{ actionId: 'notion-todo', params: {}, registryFile: 'actions.yaml' }]);
    h.launches.length = 0;
    h.runs = [fakeRun('run-1', 'OK', -(TODO_FRESH_MS + minutes(1)))];
    h.files.set('run-1', fileOf([item('Vieux', NOTION_A)]));
    await h.service().startupRefresh();
    assert.equal(h.launches.length, 1);
    assert.equal(h.timers.length, 0);
  });

  it('cache frais ou run déjà en cours : aucun run', async () => {
    const h = new Harness();
    h.runs = [fakeRun('run-1', 'OK', -minutes(5))];
    h.files.set('run-1', fileOf([item('Frais', NOTION_A)]));
    await h.service().startupRefresh();
    assert.equal(h.launches.length, 0);
    h.runs = [fakeRun('run-2', 'EN_COURS', null)];
    await h.service().startupRefresh();
    assert.equal(h.launches.length, 0);
  });

  it('tâche sans action du même nom (\\AgenticOS\\serveur, toujours en cours) : ignorée, la lecture part tout de suite', async () => {
    const h = new Harness();
    h.snapshot = { ...h.snapshot, tasks: [task({ folder: '\\AgenticOS\\', name: 'serveur', state: 'Running' }) as never] };
    await h.service().startupRefresh();
    assert.equal(h.timers.length, 0);
    assert.equal(h.launches.length, 1);
  });

  it('tâche en cours : aucun run, un seul report en fin de créneau, puis un seul run', async () => {
    const h = new Harness();
    h.snapshot = { ...h.snapshot, tasks: [task({ state: 'Running' }) as never] };
    const service = h.service();
    await service.startupRefresh();
    assert.equal(h.launches.length, 0);
    assert.equal(h.scheduleRefreshes, 1);
    assert.deepEqual(h.timers.map((timer) => timer.ms), [TODO_SLOT_MS]);
    // Un second démarrage ne crée pas un second report.
    await service.startupRefresh();
    assert.equal(h.timers.length, 1);
    const refreshesBefore = h.scheduleRefreshes;
    // À l'échéance, même si le Planificateur montre encore une tâche : fraîcheur et run en cours seulement.
    h.now += TODO_SLOT_MS;
    h.timers[0]!.cb();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(h.launches.length, 1);
    assert.equal(h.scheduleRefreshes, refreshesBefore);
  });

  it('tâche dans 10 min : report jusqu’à la fin de son créneau ; à l’échéance un run mis à jour entre-temps annule le report', async () => {
    const h = new Harness();
    h.snapshot = { ...h.snapshot, tasks: [task({ nextRunAt: at(minutes(10)) }) as never] };
    await h.service().startupRefresh();
    assert.equal(h.launches.length, 0);
    assert.deepEqual(h.timers.map((timer) => timer.ms), [minutes(10) + TODO_SLOT_MS]);
    // Un autre chemin a rafraîchi le cache pendant l'attente.
    h.runs = [fakeRun('run-1', 'OK', 0)];
    h.files.set('run-1', fileOf([item('Frais', NOTION_A)]));
    h.timers[0]!.cb();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(h.launches.length, 0);
  });

  it('tâche dans 20 min, déjà passée ou désactivée : la lecture part tout de suite', async () => {
    for (const extra of [{ nextRunAt: at(minutes(20)) }, { nextRunAt: at(-minutes(5)) }, { nextRunAt: at(minutes(5)), state: 'Disabled' }]) {
      const h = new Harness();
      h.snapshot = { ...h.snapshot, tasks: [task(extra) as never] };
      await h.service().startupRefresh();
      assert.equal(h.launches.length, 1, JSON.stringify(extra));
      assert.equal(h.timers.length, 0);
    }
  });

  it('Planificateur illisible : la lecture part', async () => {
    const h = new Harness();
    h.snapshot = { tasks: [task({ state: 'Running' }) as never], readAt: null, pending: false, error: { message: 'Planificateur de tâches illisible : x', at: at(0) } };
    await h.service().startupRefresh();
    assert.equal(h.launches.length, 1);
    const h2 = new Harness();
    const failing = h2.service({ schedule: { refresh: async () => { throw new Error('boom'); }, current: () => h2.snapshot } });
    await failing.startupRefresh();
    assert.equal(h2.launches.length, 1);
  });

  it('stop() annule le report et empêche toute lecture ensuite', async () => {
    const h = new Harness();
    h.snapshot = { ...h.snapshot, tasks: [task({ state: 'Running' }) as never] };
    const service = h.service();
    await service.startupRefresh();
    service.stop();
    assert.equal(h.timers[0]!.cancelled, true);
    h.timers[0]!.cb();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(h.launches.length, 0);
  });
});

describe('rafraîchir', () => {
  it('lance le run (202), et rend le run en cours sans en créer un second (200)', async () => {
    const h = new Harness();
    const service = h.service();
    assert.deepEqual(await service.refresh(), { status: 202, body: { runId: 'run-lance' } });
    h.runs = [fakeRun('run-lance', 'EN_COURS', null)];
    assert.deepEqual(await service.refresh(), { status: 200, body: { runId: 'run-lance' } });
    assert.equal(h.launches.length, 1);
  });

  it('deux demandes simultanées : un seul lancement', async () => {
    const h = new Harness();
    let release: (value: LaunchResult) => void = () => undefined;
    h.launch = (request) => { h.launches.push(request); return new Promise((resolve) => { release = resolve; }); };
    const service = h.service();
    const first = service.refresh();
    const second = service.refresh();
    release({ ok: true, id: 'run-a' });
    assert.deepEqual(await first, { status: 202, body: { runId: 'run-a' } });
    assert.deepEqual(await second, { status: 200, body: { runId: 'run-a' } });
    assert.equal(h.launches.length, 1);
  });

  it('doublon vu par le CLI → 200 avec l’id existant ; autre refus traduit comme POST /api/runs', async () => {
    const h = new Harness();
    h.launch = async () => ({ ok: false, status: 409, error: 'un run identique est déjà en cours', runId: 'run-existant' });
    assert.deepEqual(await h.service().refresh(), { status: 200, body: { runId: 'run-existant' } });
    h.launch = async () => ({ ok: false, status: 503, error: 'file d’attente occupée ou CLI en échec, réessayer' });
    assert.deepEqual(await h.service().refresh(), { status: 503, body: { error: 'file d’attente occupée ou CLI en échec, réessayer' } });
  });
});

describe('suivre', () => {
  const cached = (h: Harness, items = [item('Facturation électronique', NOTION_A, { jiraKey: 'IDT-12', jiraUrl: 'https://jira.example.com/browse/IDT-12' }), item('Paiement', NOTION_B)]) => {
    h.runs = [fakeRun('run-1', 'OK', -minutes(5))];
    h.files.set('run-1', fileOf(items));
  };

  it('URL absente du cache : 404, aucun process ; le corps ne peut pas imposer titre ni lien', async () => {
    const h = new Harness();
    cached(h);
    const reply = await h.service().follow('https://www.notion.so/Inconnu-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
    assert.equal(reply.status, 404);
    assert.equal(h.launches.length, 0);
  });

  it('un seul parcours choisi d’office ; valeurs du cache seulement ; sujet.new par le launcher', async () => {
    const h = new Harness();
    cached(h);
    const reply = await h.service().follow(NOTION_A);
    assert.deepEqual(reply, { status: 201, body: { subjectId: 'sujet-cree' } });
    assert.deepEqual(h.launches, [{
      command: 'subject-new', title: 'Facturation électronique', journeyId: 'produit', notion: NOTION_A, jiraKey: 'IDT-12', registryFile: 'actions.yaml',
    }]);
    // Une clé Jira absente du cache n'est jamais passée.
    h.launches.length = 0;
    await h.service().follow(NOTION_B);
    assert.equal((h.launches[0] as { jiraKey: string | null }).jiraKey, null);
  });

  it('plusieurs parcours : choix exigé et validé (400) ; aucun parcours : 409', async () => {
    const h = new Harness();
    cached(h);
    h.journeys = [journey('produit'), journey('support')];
    const service = h.service();
    assert.equal((await service.follow(NOTION_A)).status, 400);
    assert.equal((await service.follow(NOTION_A, 'inconnu')).status, 400);
    assert.equal(h.launches.length, 0);
    assert.equal((await service.follow(NOTION_A, 'support')).status, 201);
    assert.equal((h.launches[0] as { journeyId: string }).journeyId, 'support');
    h.journeys = [];
    assert.equal((await service.follow(NOTION_B)).status, 409);
  });

  it('déjà suivie (même page Notion, URL différente) : 200 avec le sujet existant, aucun process', async () => {
    const h = new Harness();
    cached(h);
    h.subjects = [{ id: 'facturation', notion: 'https://notion.so/ancien-nom-0123456789abcdef0123456789abcdef' }];
    assert.deepEqual(await h.service().follow(NOTION_A), { status: 200, body: { subjectId: 'facturation', existing: true } });
    assert.equal(h.launches.length, 0);
  });

  it('findByNotion : identifiant de page, sinon égalité exacte ; sujet sans lien ignoré', () => {
    const snapshot = { listing: { subjects: [{ id: 'a', notion: null }, { id: 'b', notion: 'https://example.com/p' }, { id: 'c', notion: NOTION_B }] } } as never;
    assert.equal(findByNotion(snapshot, 'https://example.com/p')?.id, 'b');
    assert.equal(findByNotion(snapshot, 'https://www.notion.so/x-fedcba9876543210FEDCBA9876543210')?.id, 'c');
    assert.equal(findByNotion(snapshot, 'https://example.com/q'), null);
  });

  it('slug déjà pris : relance --id=<slug>-2, -3 …, puis 409 au-delà de -9', async () => {
    const h = new Harness();
    cached(h);
    const taken = (request: LaunchRequest): LaunchResult => ({ ok: false, status: 409, error: `Sujet déjà existant : ${(request as { id?: string }).id ?? 'facturation-electronique'}`, code: 'taken' });
    h.launch = async (request) => {
      h.launches.push(request);
      const id = (request as { id?: string }).id;
      return id === 'facturation-electronique-3' ? { ok: true, id } : taken(request);
    };
    const reply = await h.service().follow(NOTION_A);
    assert.deepEqual(reply, { status: 201, body: { subjectId: 'facturation-electronique-3' } });
    assert.deepEqual(h.launches.map((request) => (request as { id?: string }).id), [undefined, 'facturation-electronique-2', 'facturation-electronique-3']);

    const h2 = new Harness();
    cached(h2);
    h2.launch = async (request) => { h2.launches.push(request); return taken(request); };
    const refused = await h2.service().follow(NOTION_A);
    assert.equal(refused.status, 409);
    assert.match(String(refused.body.error), /déjà existant/);
    assert.deepEqual(h2.launches.map((request) => (request as { id?: string }).id), [undefined, ...[2, 3, 4, 5, 6, 7, 8, 9].map((n) => `facturation-electronique-${n}`)]);
  });

  it('un autre refus du CLI (422) n’est pas retenté ; deux clics simultanés ne créent pas de doublon', async () => {
    const h = new Harness();
    cached(h);
    h.launch = async (request) => { h.launches.push(request); return { ok: false, status: 422, error: 'titre : texte non vide attendu' }; };
    assert.deepEqual(await h.service().follow(NOTION_A), { status: 422, body: { error: 'titre : texte non vide attendu' } });
    assert.equal(h.launches.length, 1);

    const h2 = new Harness();
    cached(h2);
    let release: (value: LaunchResult) => void = () => undefined;
    h2.launch = (request) => { h2.launches.push(request); return new Promise((resolve) => { release = resolve; }); };
    const service = h2.service();
    const first = service.follow(NOTION_A);
    const second = await service.follow(NOTION_A);
    assert.equal(second.status, 409);
    release({ ok: true, id: 'sujet-cree' });
    assert.equal((await first).status, 201);
    assert.equal(h2.launches.length, 1);
  });
});

describe('routes /api/todo', () => {
  const HOST = { host: '127.0.0.1:1' };
  const POST = { ...HOST, 'content-type': 'application/json', 'x-agenticos': '1' };

  function makeApp(h: Harness, withTodo = true) {
    const index = { list: () => h.runs, get: () => undefined, report: () => null, errors: () => [], epoch: 1, startedAt: 0 } as unknown as IndexReader;
    const marks = new MarksStore({ index: { ...index, setMarks: () => {} } as never });
    return createApp({
      index, marks, search: new SearchIndex(), distDir: tmpdir(), getPort: () => 1,
      registry: { actions: h.actions as never, journeys: h.journeys as never }, registryFile: 'actions.yaml',
      ...(withTodo && { todo: h.service() }),
    });
  }

  it('GET : { available: false } sans action ; sinon la vue ; POST sans service : 404', async () => {
    const h = new Harness();
    const none = makeApp(h, false);
    const res = await none.request('/api/todo', { headers: HOST });
    assert.deepEqual(await res.json(), { available: false });
    assert.equal((await none.request('/api/todo/refresh', { method: 'POST', headers: POST })).status, 404);

    h.runs = [fakeRun('run-1', 'OK', -minutes(5))];
    h.files.set('run-1', fileOf([item('Facturation', NOTION_A)]));
    const app = makeApp(h);
    const view = (await (await app.request('/api/todo', { headers: HOST })).json()) as any;
    assert.equal(view.available, true);
    assert.deepEqual(Object.keys(view).sort(), ['actionId', 'available', 'cacheRunId', 'items', 'journeys', 'lastFailure', 'readAt', 'runningRunId', 'runningSince', 'truncated']);
    assert.equal(view.items[0].subjectId, null);
  });

  it('POST /refresh : 202 puis 200 ; garde Host/Origin : 403 sans en-tête X-AgenticOS', async () => {
    const h = new Harness();
    const app = makeApp(h);
    const first = await app.request('/api/todo/refresh', { method: 'POST', headers: POST });
    assert.equal(first.status, 202);
    assert.deepEqual(await first.json(), { runId: 'run-lance' });
    h.runs = [fakeRun('run-lance', 'EN_COURS', null)];
    assert.equal((await app.request('/api/todo/refresh', { method: 'POST', headers: POST })).status, 200);
    assert.equal((await app.request('/api/todo/refresh', { method: 'POST', headers: HOST })).status, 403);
    assert.equal((await app.request('/api/todo/follow', { method: 'POST', headers: { ...HOST, 'content-type': 'application/json' }, body: '{}' })).status, 403);
  });

  it('POST /follow : corps validé (400, 415), 404 hors cache, 201 puis 200 déjà suivie', async () => {
    const h = new Harness();
    h.runs = [fakeRun('run-1', 'OK', -minutes(5))];
    h.files.set('run-1', fileOf([item('Facturation', NOTION_A)]));
    const app = makeApp(h);
    const follow = (body: unknown, headers: Record<string, string> = POST) => app.request('/api/todo/follow', { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) });
    assert.equal((await follow({ url: NOTION_A }, { ...HOST, 'x-agenticos': '1' })).status, 415);
    assert.equal((await follow('pas du json')).status, 400);
    assert.equal((await follow([NOTION_A])).status, 400);
    assert.equal((await follow({})).status, 400);
    assert.equal((await follow({ url: NOTION_A, titre: 'imposé' })).status, 400);
    assert.equal((await follow({ url: NOTION_A, journeyId: '../x' })).status, 400);
    assert.equal((await follow({ url: 'https://www.notion.so/Inconnu-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' })).status, 404);
    assert.equal(h.launches.length, 0);
    const created = await follow({ url: NOTION_A });
    assert.equal(created.status, 201);
    assert.deepEqual(await created.json(), { subjectId: 'sujet-cree' });
    h.subjects = [{ id: 'sujet-cree', notion: NOTION_A }];
    const again = await follow({ url: NOTION_A });
    assert.equal(again.status, 200);
    assert.deepEqual(await again.json(), { subjectId: 'sujet-cree', existing: true });
  });
});

describe('vrai CLI : un titre en `-` reste une valeur', () => {
  const registryFile = path.join(import.meta.dirname, 'fixtures', 'registry', 'parcours', 'actions.yaml');
  const saved = { config: process.env.AGENTICOS_CONFIG, subjects: process.env.AGENTICOS_SUBJECTS_DIR };
  let scratch: string;
  let subjectsDir: string;

  before(() => {
    scratch = mkdtempSync(path.join(tmpdir(), 'agenticos-todo-cli-'));
    subjectsDir = path.join(scratch, 'sujets');
    writeFileSync(path.join(scratch, 'config.yaml'), '');
    process.env.AGENTICOS_CONFIG = path.join(scratch, 'config.yaml');
    process.env.AGENTICOS_SUBJECTS_DIR = subjectsDir;
  });
  after(() => {
    for (const [name, value] of [['AGENTICOS_CONFIG', saved.config], ['AGENTICOS_SUBJECTS_DIR', saved.subjects]] as const) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    rmSync(scratch, { recursive: true, force: true });
  });

  it('crée le sujet titré « -x --registry=y » tel quel ; un second item de même titre prend le suffixe -2', async () => {
    const h = new Harness();
    const title = '-x --registry=y';
    h.runs = [fakeRun('run-1', 'OK', -minutes(5))];
    const other = 'https://www.notion.so/Autre-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    h.files.set('run-1', fileOf([item(title, NOTION_A, { jiraKey: 'IDT-7', jiraUrl: 'https://jira.example.com/browse/IDT-7' }), item(title, other)]));
    const subjects = new SubjectIndex({ dir: subjectsDir });
    const service = h.service({
      launch: (request) => launchByCli(request), registryFile, subjects,
      index: { list: () => h.runs as never },
    });
    const first = await service.follow(NOTION_A);
    assert.equal(first.status, 201, JSON.stringify(first.body));
    assert.equal(first.body.subjectId, 'x-registry-y');
    const text = readFileSync(path.join(subjectsDir, 'x-registry-y', 'sujet.yaml'), 'utf8');
    assert.match(text, /^titre: -x --registry=y$/m);
    assert.match(text, /^parcours: produit$/m);
    assert.match(text, new RegExp(`^notion: ${NOTION_A}$`, 'm'));
    assert.match(text, /IDT-7/);
    assert.equal(existsSync(path.join(subjectsDir, 'y')), false);

    const second = await service.follow(other);
    assert.equal(second.status, 201, JSON.stringify(second.body));
    assert.equal(second.body.subjectId, 'x-registry-y-2');
    // L'item est maintenant suivi : le prochain « Suivre » mène au sujet existant.
    assert.deepEqual(await service.follow(NOTION_A), { status: 200, body: { subjectId: 'x-registry-y', existing: true } });
    assert.equal(asView(service.view()).items[0]!.subjectId, 'x-registry-y');
    assert.ok(loadRegistry(registryFile).journeys?.some((candidate) => candidate.id === 'produit'));
  });
});

// --- Corrections de la revue indépendante (#37) -------------------------------------------------------------------

const tick = () => new Promise((resolve) => setImmediate(resolve));
const cachedOf = (h: Harness, items: TodoItem[]) => {
  h.runs = [fakeRun('run-1', 'OK', -minutes(5))];
  h.files.set('run-1', fileOf(items));
};

describe('démarrage : échec récent, concurrence, arrêt, créneau', () => {
  it('dernière tentative échouée depuis moins de 30 min : pas de lecture au démarrage (avec ou sans cache) ; plus ancienne : lecture', async () => {
    const h = new Harness();
    h.runs = [fakeRun('run-1', 'OK', -minutes(120)), fakeRun('run-2', 'PANNE', -minutes(10))];
    h.files.set('run-1', fileOf([item('Vieux', NOTION_A)]));
    await h.service().startupRefresh();
    assert.equal(h.launches.length, 0);
    // Sans aucun cache : même règle.
    h.runs = [fakeRun('run-2', 'TIMEOUT', -minutes(29))];
    await h.service().startupRefresh();
    assert.equal(h.launches.length, 0);
    // Échec vieux de 40 min : la lecture repart.
    h.runs = [fakeRun('run-1', 'OK', -minutes(120)), fakeRun('run-2', 'PANNE', -minutes(40))];
    await h.service().startupRefresh();
    assert.equal(h.launches.length, 1);
    // « Rafraîchir » reste permis après un échec récent.
    h.runs = [fakeRun('run-2', 'PANNE', -minutes(1))];
    assert.equal((await h.service().refresh()).status, 202);
  });

  it('startupRefresh et refresh en même temps : un seul run', async () => {
    const h = new Harness();
    let release: (value: LaunchResult) => void = () => undefined;
    h.launch = (request) => { h.launches.push(request); return new Promise((resolve) => { release = resolve; }); };
    const service = h.service();
    const startup = service.startupRefresh();
    const manual = service.refresh();
    await tick();
    release({ ok: true, id: 'run-a' });
    assert.equal((await manual).status, 202);
    await startup;
    assert.equal(h.launches.length, 1);
  });

  it('stop() pendant la lecture du Planificateur : aucun report armé, aucun run ensuite', async () => {
    const h = new Harness();
    h.snapshot = { ...h.snapshot, tasks: [task({ state: 'Running' }) as never] };
    let resolveRefresh: () => void = () => undefined;
    const service = h.service({ schedule: { refresh: () => new Promise<void>((resolve) => { resolveRefresh = resolve; }), current: () => h.snapshot } });
    const startup = service.startupRefresh();
    await tick();
    service.stop();
    resolveRefresh();
    await startup;
    assert.equal(h.launches.length, 0);
    assert.equal(h.timers.length, 0);
  });

  it('tâche en file (Queued) : comptée comme en cours ; départ passé de 30 s : en cours, de 90 s : la lecture part', async () => {
    const h = new Harness();
    h.snapshot = { ...h.snapshot, tasks: [task({ state: 'Queued' }) as never] };
    await h.service().startupRefresh();
    assert.equal(h.launches.length, 0);
    assert.deepEqual(h.timers.map((timer) => timer.ms), [TODO_SLOT_MS]);

    const h2 = new Harness();
    h2.snapshot = { ...h2.snapshot, tasks: [task({ nextRunAt: at(-30_000) }) as never] };
    await h2.service().startupRefresh();
    assert.equal(h2.launches.length, 0);
    assert.deepEqual(h2.timers.map((timer) => timer.ms), [TODO_SLOT_MS]);

    const h3 = new Harness();
    h3.snapshot = { ...h3.snapshot, tasks: [task({ nextRunAt: at(-90_000) }) as never] };
    await h3.service().startupRefresh();
    assert.equal(h3.launches.length, 1);
  });

  it('exception de la lecture reportée : journalisée, jamais levée', async () => {
    const h = new Harness();
    h.snapshot = { ...h.snapshot, tasks: [task({ state: 'Running' }) as never] };
    const logs: string[] = [];
    let broken = false;
    const service = h.service({
      registry: () => {
        if (broken) throw new Error('registre cassé');
        return { registry: { actions: h.actions, journeys: h.journeys } as never };
      },
      log: (line) => logs.push(line),
    });
    await service.startupRefresh();
    assert.equal(h.timers.length, 1);
    broken = true;
    h.timers[0]!.cb();
    await tick();
    assert.equal(logs.length, 1);
    assert.match(logs[0]!, /lecture reportée impossible : registre cassé/);
  });
});

describe('cache : stat d’abord, purge des runs disparus', () => {
  const sigOf = (value: unknown) => JSON.stringify(value);

  it('le fichier n’est relu que si la signature change ; l’entrée d’un run disparu est purgée', () => {
    const h = new Harness();
    cachedOf(h, [item('Facturation', NOTION_A)]);
    const calls: [string, string | undefined][] = [];
    let reads = 0;
    const service = h.service({
      readTodo: (folder, known) => {
        calls.push([folder, known]);
        if (!h.files.has(folder)) return null;
        const raw = h.files.get(folder);
        const sig = sigOf(raw);
        if (sig === known) return { sig };
        reads++;
        return { sig, raw };
      },
    });
    assert.equal(asView(service.view()).items.length, 1);
    assert.equal(asView(service.view()).items.length, 1);
    assert.equal(reads, 1, 'seconde vue : signature identique, pas de relecture');
    assert.equal(calls[1]![1], sigOf(h.files.get('run-1')), 'la signature connue est transmise à la lecture');
    h.files.set('run-1', fileOf([item('Facturation', NOTION_A), item('Paiement', NOTION_B)]));
    assert.equal(asView(service.view()).items.length, 2);
    assert.equal(reads, 2);
    const memo = (service as unknown as { memo: Map<string, unknown> }).memo;
    assert.equal(memo.size, 1);
    h.runs = [];
    service.view();
    assert.equal(memo.size, 0, 'run disparu de l’index : entrée purgée');
    // Un fichier devenu absent sort aussi de la mémoire.
    cachedOf(h, [item('Facturation', NOTION_A)]);
    service.view();
    assert.equal(memo.size, 1);
    h.files.clear();
    service.view();
    assert.equal(memo.size, 0);
  });

  describe('readTodoFile réel', () => {
    let runsDir: string;
    const saved = process.env.AGENTICOS_RUNS_DIR;
    before(() => {
      runsDir = mkdtempSync(path.join(tmpdir(), 'agenticos-todo-stat-'));
      process.env.AGENTICOS_RUNS_DIR = runsDir;
    });
    after(() => {
      if (saved === undefined) delete process.env.AGENTICOS_RUNS_DIR;
      else process.env.AGENTICOS_RUNS_DIR = saved;
      rmSync(runsDir, { recursive: true, force: true });
    });

    it('stat d’abord : signature connue → pas de lecture (raw omis) ; fichier changé → relu ; absent → null', () => {
      mkdirSync(path.join(runsDir, 'run-s'), { recursive: true });
      const file = path.join(runsDir, 'run-s', 'todo.json');
      writeFileSync(file, JSON.stringify(fileOf([item('A', NOTION_A)])), 'utf8');
      const first = readTodoFile('run-s');
      assert.ok(first && first.raw !== undefined);
      const again = readTodoFile('run-s', first.sig);
      assert.deepEqual(again, { sig: first.sig });
      writeFileSync(file, JSON.stringify(fileOf([item('A', NOTION_A), item('B', NOTION_B)])), 'utf8');
      const changed = readTodoFile('run-s', first.sig);
      assert.ok(changed && changed.sig !== first.sig && changed.raw !== undefined);
      assert.equal(readTodoFile('run-absent'), null);
    });
  });
});

describe('plafond de lancements partagé', () => {
  it('follow et refresh passent par la même porte que POST /api/runs : 429 quand elle est pleine, libérée ensuite', async () => {
    const h = new Harness();
    cachedOf(h, [item('Facturation', NOTION_A), item('Paiement', NOTION_B)]);
    const gate = new LaunchGate(1);
    let release: (value: LaunchResult) => void = () => undefined;
    h.launch = (request) => { h.launches.push(request); return new Promise((resolve) => { release = resolve; }); };
    const service = h.service({ gate });
    const first = service.follow(NOTION_A);
    assert.equal(gate.inFlight, 1);
    const second = await service.follow(NOTION_B);
    assert.equal(second.status, 429);
    assert.equal((await service.refresh()).status, 429);
    assert.equal(h.launches.length, 1, 'aucun CLI lancé au-delà du plafond');
    release({ ok: true, id: 'sujet-cree' });
    assert.equal((await first).status, 201);
    assert.equal(gate.inFlight, 0);
    h.launch = async (request) => { h.launches.push(request); return { ok: true, id: 'run-lance' }; };
    assert.equal((await service.refresh()).status, 202);
  });

  it('une lecture en vol de la to-do compte pour POST /api/runs de l’application (même porte)', async () => {
    const h = new Harness();
    const gate = new LaunchGate(1);
    let release: (value: LaunchResult) => void = () => undefined;
    const launch = (request: LaunchRequest) => { h.launches.push(request); return new Promise<LaunchResult>((resolve) => { release = resolve; }); };
    const index = { list: () => h.runs, get: () => undefined, report: () => null, errors: () => [], epoch: 1, startedAt: 0 } as unknown as IndexReader;
    const marks = new MarksStore({ index: { ...index, setMarks: () => {} } as never });
    const service = h.service({ gate, launch });
    const app = createApp({
      index, marks, search: new SearchIndex(), distDir: tmpdir(), getPort: () => 1,
      registry: { actions: h.actions as never, journeys: h.journeys as never }, registryFile: 'actions.yaml', launch, gate, todo: service,
    });
    const headers = { host: '127.0.0.1:1', 'content-type': 'application/json', 'x-agenticos': '1' };
    const pending = service.refresh();
    const res = await app.request('/api/runs', { method: 'POST', headers, body: JSON.stringify({ actionId: 'autre', params: {} }) });
    assert.equal(res.status, 429);
    release({ ok: true, id: 'run-a' });
    assert.equal((await pending).status, 202);
  });

  it('échec du CLI qui porte un run : ce run est ingéré tout de suite, comme pour POST /api/runs', async () => {
    const h = new Harness();
    const ingested: string[] = [];
    h.launch = async () => ({ ok: false, status: 422, error: 'run passé en ECHEC', runId: 'run-echec' });
    const service = h.service({ index: { list: () => h.runs as never, ingest: (id: string) => { ingested.push(id); return undefined as never; } } });
    const reply = await service.refresh();
    assert.equal(reply.status, 422);
    assert.equal(reply.body.runId, 'run-echec');
    assert.deepEqual(ingested, ['run-echec']);
  });
});

describe('suivre : slug de repli, verrou par page, tables de recherche', () => {
  it('titre sans slug possible (emoji, cyrillique, CJK) : --id=notion-<8 hex de la page>, puis -2 si pris', async () => {
    const h = new Harness();
    cachedOf(h, [item('🎉🎉', NOTION_A), item('Привет', NOTION_B), item('日本語', 'https://example.com/sans-page')]);
    const service = h.service();
    assert.equal((await service.follow(NOTION_A)).status, 201);
    assert.equal((h.launches[0] as { id?: string }).id, 'notion-01234567');
    assert.equal((await service.follow(NOTION_B)).status, 201);
    assert.equal((h.launches[1] as { id?: string }).id, 'notion-fedcba98');

    // Id de repli déjà pris : suffixes -2 puis le suivant.
    const h2 = new Harness();
    cachedOf(h2, [item('🎉🎉', NOTION_A)]);
    h2.launch = async (request) => {
      h2.launches.push(request);
      const id = (request as { id?: string }).id;
      return id === 'notion-01234567-2' ? { ok: true, id } : { ok: false, status: 409, error: 'Sujet déjà existant', code: 'taken' };
    };
    assert.deepEqual(await h2.service().follow(NOTION_A), { status: 201, body: { subjectId: 'notion-01234567-2' } });
    assert.deepEqual(h2.launches.map((request) => (request as { id?: string }).id), ['notion-01234567', 'notion-01234567-2']);

    // Ni slug ni identifiant de page : le CLI décide (un seul essai, sans --id).
    const h3 = new Harness();
    cachedOf(h3, [item('日本語', 'https://example.com/sans-page')]);
    h3.launch = async (request) => { h3.launches.push(request); return { ok: false, status: 422, error: 'titre sans slug' }; };
    assert.equal((await h3.service().follow('https://example.com/sans-page')).status, 422);
    assert.equal(h3.launches.length, 1);
    assert.equal('id' in (h3.launches[0] as object), false);
  });

  it('deux URL d’une même page Notion : le second « Suivre » est refusé (409) pendant la création du premier', async () => {
    const h = new Harness();
    const peek = `${NOTION_A}?pvs=4`;
    cachedOf(h, [item('Facturation', NOTION_A), item('Facturation', peek)]);
    let release: (value: LaunchResult) => void = () => undefined;
    h.launch = (request) => { h.launches.push(request); return new Promise((resolve) => { release = resolve; }); };
    const service = h.service();
    const first = service.follow(NOTION_A);
    assert.equal((await service.follow(peek)).status, 409);
    release({ ok: true, id: 'sujet-cree' });
    assert.equal((await first).status, 201);
    assert.equal(h.launches.length, 1);
  });

  it('notionLookup : une table pour toutes les URL ; paramètre p ; premier sujet de la liste gagnant', () => {
    const peekSubject = 'https://www.notion.so/ws/Base-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa?v=1&p=0123456789abcdef0123456789abcdef';
    const snapshot = {
      listing: { subjects: [{ id: 'a', notion: null }, { id: 'b', notion: peekSubject }, { id: 'c', notion: NOTION_A }, { id: 'd', notion: 'https://example.com/p' }] },
    } as never;
    const lookup = notionLookup(snapshot);
    assert.equal(lookup(NOTION_A)?.id, 'b', 'même page : le premier sujet de la liste');
    assert.equal(lookup('https://www.notion.so/x?p=01234567-89ab-cdef-0123-456789abcdef')?.id, 'b');
    assert.equal(lookup('https://example.com/p')?.id, 'd');
    assert.equal(lookup('https://example.com/q'), null);
    assert.equal(findByNotion(snapshot, NOTION_A)?.id, 'b');
    // Même résultat que la recherche par appel sur 300 sujets et 300 items.
    const many = { listing: { subjects: Array.from({ length: 300 }, (_, i) => ({ id: `s${i}`, notion: `https://www.notion.so/T-${i.toString(16).padStart(32, '0')}` })) } } as never;
    const many_lookup = notionLookup(many);
    for (let i = 0; i < 300; i += 37) assert.equal(many_lookup(`https://www.notion.so/Autre-${i.toString(16).padStart(32, '0')}?pvs=4`)?.id, `s${i}`);
  });
});

describe('vrai CLI : titres nettoyés et slug de repli', () => {
  const registryFile = path.join(import.meta.dirname, 'fixtures', 'registry', 'parcours', 'actions.yaml');
  const saved = { config: process.env.AGENTICOS_CONFIG, subjects: process.env.AGENTICOS_SUBJECTS_DIR };
  let scratch: string;
  let subjectsDir: string;

  before(() => {
    scratch = mkdtempSync(path.join(tmpdir(), 'agenticos-todo-cli2-'));
    subjectsDir = path.join(scratch, 'sujets');
    writeFileSync(path.join(scratch, 'config.yaml'), '');
    process.env.AGENTICOS_CONFIG = path.join(scratch, 'config.yaml');
    process.env.AGENTICOS_SUBJECTS_DIR = subjectsDir;
  });
  after(() => {
    for (const [name, value] of [['AGENTICOS_CONFIG', saved.config], ['AGENTICOS_SUBJECTS_DIR', saved.subjects]] as const) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    rmSync(scratch, { recursive: true, force: true });
  });

  it('bout en bout : titre avec U+00AD et caractère tag, lu du compte rendu, suivi par le vrai CLI sans 422 ; titre emoji → notion-<8 hex>', async () => {
    const dirtyUrl = 'https://www.notion.so/Sale-1111111111111111111111111111111b';
    const emojiUrl = 'https://www.notion.so/Emoji-2222222222222222222222222222222c';
    const report = [
      'STATUT: OK — lu', '', '```todo',
      JSON.stringify({ tronque: false, items: [
        { titre: 'Fact­ure \u{E0041}client', url: dirtyUrl, statut: 'En cours', horizon: 'Now', jira: null },
        { titre: '🎉🎉', url: emojiUrl, statut: 'En cours', horizon: 'Next', jira: null },
      ] }),
      '```', '',
    ].join('\n');
    const parsed = extractTodo(report);
    assert.equal(parsed.error, null);
    const h = new Harness();
    cachedOf(h, parsed.list!.items);
    const subjects = new SubjectIndex({ dir: subjectsDir });
    const service = h.service({ launch: (request) => launchByCli(request), registryFile, subjects, index: { list: () => h.runs as never } });
    const dirty = await service.follow(dirtyUrl);
    assert.equal(dirty.status, 201, JSON.stringify(dirty.body));
    assert.equal(dirty.body.subjectId, 'facture-client');
    assert.match(readFileSync(path.join(subjectsDir, 'facture-client', 'sujet.yaml'), 'utf8'), /^titre: Facture client$/m);
    const emoji = await service.follow(emojiUrl);
    assert.equal(emoji.status, 201, JSON.stringify(emoji.body));
    assert.equal(emoji.body.subjectId, 'notion-22222222');
  });
});
