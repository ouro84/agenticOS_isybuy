// Avis de mise à jour dans le serveur (#225, D530 à D539) : lecture une fois par jour en arrière-plan, vue rendue par
// /api/mise-a-jour, vérification à la demande bornée. Dépendances simulées : ni git, ni minuterie réelle.

import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { describe, it } from 'node:test';
import { createApp } from '../src/server/app.ts';
import type { IndexReader } from '../src/server/app.ts';
import { MarksStore } from '../src/server/marks.ts';
import { SearchIndex } from '../src/server/search.ts';
import {
  MANUAL_CHECK_GAP_MS, SUMMARY_MAX, UpdateWatcher, entrySummary, updatePhrase, updateCheckDisabled,
} from '../src/server/updates.ts';
import type { UpdateWatchDeps } from '../src/server/updates.ts';
import type { Pending, RepoState } from '../src/station/update-git.ts';

const OLD = 'a'.repeat(40);
const NEW = 'b'.repeat(40);
const MID = 'c'.repeat(40);
const ROOT = 'C:\\Users\\po\\izy\\izy-os';
const LOG_OLD = '# Journal\n\n## 2026-12-01 (#40)\n\nAncienne.\n';
const LOG_NEW = '# Journal\n\n## 2026-12-10 (#50)\n\nMise à jour par la même procédure,\navec un journal.\n\nSecond paragraphe.\n\n### Ajouts\n\n- `verifier`.\n\n'
  + '### Migration\n\n1. `izy-os config ajouter port 4680`.\n\n## 2026-12-01 (#40)\n\nAncienne.\n';

function repo(over: Partial<RepoState> = {}): RepoState {
  return {
    racine: ROOT, clone: true, head: OLD, amont: 'origin/main', distant: NEW, enRetard: 2, enAvance: 0,
    modifications: [], nbModifications: 0, fetch: { ok: true, erreur: null }, journal: { installe: LOG_OLD, amont: LOG_NEW }, erreur: null, ...over,
  };
}

interface World {
  deps: UpdateWatchDeps;
  reads: { root: string; fetch: boolean }[];
  timers: { fn: () => void; ms: number; unref: boolean; cleared: boolean }[];
  clock: { now: number };
  states: Map<string, RepoState>;
  pending: { value: Pending | null };
  release: () => void;
}

function world(over: Partial<UpdateWatchDeps> = {}, gate = false): World {
  const reads: World['reads'] = [];
  const timers: World['timers'] = [];
  const clock = { now: Date.parse('2026-12-10T08:00:00Z') };
  const states = new Map<string, RepoState>([[ROOT, repo()]]);
  const pending = { value: null as Pending | null };
  let open: () => void = () => undefined;
  let blocker: Promise<void> | null = gate ? new Promise<void>((resolve) => { open = resolve; }) : null;
  const deps: UpdateWatchDeps = {
    root: ROOT,
    commitServi: OLD,
    providers: () => [],
    readRepo: async (root, options) => {
      reads.push({ root, fetch: options.fetch });
      if (blocker) await blocker;
      return states.get(root) ?? repo({ racine: root, clone: false });
    },
    readPending: async () => pending.value,
    changelogAt: async (_root, commit) => (commit === OLD ? LOG_OLD : commit === MID ? LOG_OLD : null),
    fetchedAt: () => '2026-12-10T07:59:00.000Z',
    now: () => clock.now,
    intervalMs: 24 * 3600_000,
    delayMs: 30_000,
    phrase: 'Lis %USERPROFILE%\\izy\\izy-os\\INSTALL.md en entier, puis suis-le pas à pas.',
    setTimer: (fn, ms) => {
      const timer = { fn, ms, unref: true, cleared: false };
      timers.push(timer);
      return { cancel: () => { timer.cleared = true; } };
    },
    ...over,
  };
  return { deps, reads, timers, clock, states, pending, release: () => { blocker = null; open(); } };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

describe('entrySummary', () => {
  it('rend le premier paragraphe, lignes jointes', () => {
    assert.equal(entrySummary({ titre: 't', rubriques: [], texte: 'Une phrase\nsur deux lignes.\n\nAutre.', migration: null }), 'Une phrase sur deux lignes.');
  });
  it('ignore ce qui suit le premier ### et rend vide sans paragraphe d\'en-tête', () => {
    assert.equal(entrySummary({ titre: 't', rubriques: ['Ajouts'], texte: '### Ajouts\n\n- un.', migration: null }), '');
  });
  it('borne la phrase', () => {
    const long = 'x'.repeat(SUMMARY_MAX + 50);
    const summary = entrySummary({ titre: 't', rubriques: [], texte: long, migration: null });
    assert.equal(summary.length, SUMMARY_MAX);
    assert.ok(summary.endsWith('…'));
  });
});

describe('updatePhrase', () => {
  it('écrit %USERPROFILE% quand la racine est sous le profil', () => {
    assert.equal(updatePhrase('C:\\Users\\po\\izy\\izy-os', { USERPROFILE: 'C:\\Users\\PO' }), 'Lis %USERPROFILE%\\izy\\izy-os\\INSTALL.md en entier, puis suis-le pas à pas.');
  });
  it('garde le chemin réel ailleurs', () => {
    assert.equal(updatePhrase('D:\\outils\\izy-os', { USERPROFILE: 'C:\\Users\\po' }), 'Lis D:\\outils\\izy-os\\INSTALL.md en entier, puis suis-le pas à pas.');
  });
  it('ne prend pas un préfixe qui n\'est pas un dossier', () => {
    assert.equal(updatePhrase('C:\\Users\\pol\\izy-os', { USERPROFILE: 'C:\\Users\\po' }), 'Lis C:\\Users\\pol\\izy-os\\INSTALL.md en entier, puis suis-le pas à pas.');
  });
});

describe('updateCheckDisabled', () => {
  it('coupé par la configuration, l\'environnement et les tests', () => {
    assert.match(updateCheckDisabled(0, {})!, /updateCheckHours/);
    assert.match(updateCheckDisabled(24, { IZY_OS_NO_UPDATE_CHECK: '1' })!, /IZY_OS_NO_UPDATE_CHECK/);
    assert.match(updateCheckDisabled(24, { NODE_TEST_CONTEXT: 'child' })!, /NODE_TEST_CONTEXT/);
    assert.equal(updateCheckDisabled(24, {}), null);
  });
});

describe('UpdateWatcher', () => {
  it('ne lit rien avant le délai de démarrage, puis lit avec fetch et reprogramme dans 24 h (D530)', async () => {
    const w = world();
    const watcher = new UpdateWatcher(w.deps);
    assert.equal(watcher.view().etat, 'inconnu');
    watcher.start();
    assert.equal(w.reads.length, 0);
    assert.equal(w.timers[0]!.ms, 30_000);
    w.timers[0]!.fn();
    await flush();
    await flush();
    assert.deepEqual(w.reads, [{ root: ROOT, fetch: true }]);
    assert.equal(w.timers.length, 2);
    assert.equal(w.timers[1]!.ms, 24 * 3600_000);
    watcher.stop();
    assert.ok(w.timers[1]!.cleared);
  });

  it('intervalle 0 : avis coupé, aucune minuterie, vérification refusée', async () => {
    const w = world({ intervalMs: 0 });
    const watcher = new UpdateWatcher(w.deps);
    watcher.start();
    assert.equal(w.timers.length, 0);
    assert.equal(watcher.view().etat, 'coupe');
    assert.equal(watcher.requestCheck().status, 409);
  });

  it('mise à jour disponible : entrées nouvelles, résumé, migrations, phrase (D531)', async () => {
    const w = world();
    const watcher = new UpdateWatcher(w.deps);
    await watcher.check();
    const view = watcher.view();
    assert.equal(view.etat, 'disponible');
    assert.equal(view.migration, true);
    assert.equal(view.phrase, w.deps.phrase);
    assert.equal(view.verifieLe, '2026-12-10T07:59:00.000Z');
    assert.equal(view.essaiLe, '2026-12-10T08:00:00.000Z');
    const [depot] = view.depots;
    assert.equal(depot!.nom, 'iZy OS');
    assert.equal(depot!.etat, 'disponible');
    assert.equal(depot!.enRetard, 2);
    assert.equal(depot!.commitInstalle, OLD);
    assert.equal(depot!.commitDistant, NEW);
    assert.deepEqual(depot!.entrees, [{ titre: '2026-12-10 (#50)', resume: 'Mise à jour par la même procédure, avec un journal.' }]);
    assert.deepEqual(depot!.migrations, [{ titre: '2026-12-10 (#50)', texte: '1. `izy-os config ajouter port 4680`.' }]);
  });

  it('à jour : rien à montrer', async () => {
    const w = world();
    w.states.set(ROOT, repo({ enRetard: 0, distant: OLD, journal: { installe: LOG_NEW, amont: LOG_NEW } }));
    const watcher = new UpdateWatcher(w.deps);
    await watcher.check();
    assert.equal(watcher.view().etat, 'a-jour');
    assert.equal(watcher.view().migration, false);
    assert.deepEqual(watcher.view().depots[0]!.entrees, []);
  });

  it('hors ligne : aucun changement d\'état, raison gardée, avis calculé sur le dernier fetch réussi (D535)', async () => {
    const w = world();
    w.states.set(ROOT, repo({ fetch: { ok: false, erreur: 'Could not resolve host: github.com' } }));
    const watcher = new UpdateWatcher(w.deps);
    await watcher.check();
    const view = watcher.view();
    assert.equal(view.etat, 'disponible');
    assert.equal(view.depots[0]!.fetchErreur, 'Could not resolve host: github.com');
    assert.equal(view.verifieLe, '2026-12-10T07:59:00.000Z');
  });

  it('modifications locales : avis allumé, nombre rendu (D537)', async () => {
    const w = world();
    w.states.set(ROOT, repo({ nbModifications: 3, modifications: [' M a', ' M b', '?? c'] }));
    const watcher = new UpdateWatcher(w.deps);
    await watcher.check();
    assert.equal(watcher.view().etat, 'disponible');
    assert.equal(watcher.view().depots[0]!.nbModifications, 3);
  });

  it('branche en avance, sans amont, pas un clone, illisible : rien d\'allumé, détail rendu (D537)', async () => {
    for (const [over, etat] of [
      [{ enAvance: 1 }, 'en-avance'],
      [{ amont: null, distant: null, enRetard: 0, fetch: { ok: false, erreur: 'branche sans amont : rien à comparer' } }, 'sans-amont'],
      [{ clone: false, head: null }, 'pas-un-clone'],
      [{ erreur: 'git rev-list : code 128' }, 'illisible'],
    ] as const) {
      const w = world();
      w.states.set(ROOT, repo(over as Partial<RepoState>));
      const watcher = new UpdateWatcher(w.deps);
      await watcher.check();
      assert.equal(watcher.view().etat, 'a-jour', etat);
      assert.equal(watcher.view().migration, false, etat);
      assert.equal(watcher.view().depots[0]!.etat, etat);
      assert.deepEqual(watcher.view().depots[0]!.entrees, [], etat);
    }
  });

  it('mise à jour tirée pas servie : redémarrage en attente, entrées depuis le commit servi (D537)', async () => {
    const w = world({ commitServi: OLD });
    w.states.set(ROOT, repo({ head: NEW, distant: NEW, enRetard: 0, journal: { installe: LOG_NEW, amont: LOG_NEW } }));
    const watcher = new UpdateWatcher(w.deps);
    await watcher.check();
    const view = watcher.view();
    assert.equal(view.etat, 'redemarrage');
    assert.equal(view.migration, true);
    assert.equal(view.depots[0]!.etat, 'redemarrage');
    assert.equal(view.depots[0]!.attente, 'redemarrer');
    assert.deepEqual(view.depots[0]!.entrees.map((entry) => entry.titre), ['2026-12-10 (#50)']);
  });

  it('journal d’avant illisible : redémarrage en attente sans entrée, jamais tout le journal présenté comme nouveau', async () => {
    const w = world({ commitServi: OLD, changelogAt: async () => undefined });
    w.states.set(ROOT, repo({ head: NEW, distant: NEW, enRetard: 0, journal: { installe: LOG_NEW, amont: LOG_NEW } }));
    const watcher = new UpdateWatcher(w.deps);
    await watcher.check();
    assert.equal(watcher.view().etat, 'redemarrage');
    assert.equal(watcher.view().migration, false);
    assert.deepEqual(watcher.view().depots[0]!.entrees, []);
  });

  it('mise à jour en cours notée : entrées depuis son « avant », même serveur relancé', async () => {
    const w = world({ commitServi: NEW });
    w.pending.value = { avant: MID, apres: NEW };
    w.states.set(ROOT, repo({ head: NEW, distant: NEW, enRetard: 0, journal: { installe: LOG_NEW, amont: LOG_NEW } }));
    const watcher = new UpdateWatcher(w.deps);
    await watcher.check();
    assert.equal(watcher.view().etat, 'redemarrage');
    // Le serveur sert déjà HEAD : la mise à jour reste à finir, pas à redémarrer.
    assert.equal(watcher.view().depots[0]!.attente, 'finir');
    assert.deepEqual(watcher.view().depots[0]!.entrees.map((entry) => entry.titre), ['2026-12-10 (#50)']);
  });

  it('commit servi inconnu (hors clone) : pas de redémarrage en attente', async () => {
    const w = world({ commitServi: null });
    w.states.set(ROOT, repo({ enRetard: 0, distant: OLD }));
    const watcher = new UpdateWatcher(w.deps);
    await watcher.check();
    assert.equal(watcher.view().etat, 'a-jour');
  });

  it('fournisseurs chargés lus aussi, un seul avis (D532)', async () => {
    const agentpo = 'C:\\Users\\po\\izy\\agentpo';
    const w = world({ providers: () => [{ nom: 'AgentPO', dossier: agentpo }] });
    w.states.set(ROOT, repo({ enRetard: 0, distant: OLD, journal: { installe: LOG_NEW, amont: LOG_NEW } }));
    w.states.set(agentpo, repo({ racine: agentpo, journal: { installe: LOG_OLD, amont: '## 2026-12-10\n\nÉquipes.\n' } }));
    const watcher = new UpdateWatcher(w.deps);
    await watcher.check();
    assert.deepEqual(w.reads.map((read) => read.root), [ROOT, agentpo]);
    const view = watcher.view();
    assert.equal(view.etat, 'disponible');
    assert.equal(view.migration, false);
    assert.deepEqual(view.depots.map((depot) => [depot.nom, depot.etat]), [['iZy OS', 'a-jour'], ['AgentPO', 'disponible']]);
    assert.deepEqual(view.depots[1]!.entrees, [{ titre: '2026-12-10', resume: 'Équipes.' }]);
  });

  it('une seule lecture en vol ; vérification à la demande bornée à une par minute (D536)', async () => {
    const w = world({}, true);
    const watcher = new UpdateWatcher(w.deps);
    const first = watcher.requestCheck();
    assert.equal(first.status, 202);
    assert.equal(first.view.enCours, true);
    assert.equal(watcher.requestCheck().status, 202);
    await flush();
    assert.equal(w.reads.length, 1);
    w.release();
    await watcher.check();
    assert.equal(watcher.view().enCours, false);
    w.clock.now += MANUAL_CHECK_GAP_MS - 1;
    assert.equal(watcher.requestCheck().status, 429);
    w.clock.now += 1;
    assert.equal(watcher.requestCheck().status, 202);
  });

  it('une lecture qui lève ne casse pas la surveillance', async () => {
    const w = world({ readRepo: async () => { throw new Error('boum'); } });
    const watcher = new UpdateWatcher(w.deps);
    watcher.start();
    w.timers[0]!.fn();
    await flush();
    await flush();
    assert.equal(watcher.view().enCours, false);
    assert.equal(w.timers.length, 2);
    watcher.stop();
  });
});

describe('routes /api/mise-a-jour', () => {
  const HOST = { host: '127.0.0.1:1' };
  const POST = { ...HOST, 'x-izy-os': '1' };

  function makeApp(updates?: UpdateWatcher) {
    const index = { list: () => [], get: () => undefined, report: () => null, errors: () => [], epoch: 1, startedAt: 0 } as unknown as IndexReader;
    const marks = new MarksStore({ index: { ...index, setMarks: () => {} } as never });
    return createApp({
      index, marks, search: new SearchIndex(), distDir: tmpdir(), getPort: () => 1,
      registry: { actions: [], journeys: [] }, registryFile: 'actions.yaml',
      ...(updates && { updates }),
    });
  }

  it('GET sans surveillance : avis coupé ; POST : 409', async () => {
    const app = makeApp();
    const view = (await (await app.request('/api/mise-a-jour', { headers: HOST })).json()) as { etat: string; depots: unknown[] };
    assert.equal(view.etat, 'coupe');
    assert.deepEqual(view.depots, []);
    assert.equal((await app.request('/api/mise-a-jour/verifier', { method: 'POST', headers: POST })).status, 409);
  });

  it('GET rend la dernière lecture sans rien lancer ; POST lance, puis 429 dans la minute ; 403 sans X-Izy-Os', async () => {
    const w = world();
    const watcher = new UpdateWatcher(w.deps);
    const app = makeApp(watcher);
    const before = (await (await app.request('/api/mise-a-jour', { headers: HOST })).json()) as { etat: string };
    assert.equal(before.etat, 'inconnu');
    assert.equal(w.reads.length, 0);
    assert.equal((await app.request('/api/mise-a-jour/verifier', { method: 'POST', headers: HOST })).status, 403);
    const started = await app.request('/api/mise-a-jour/verifier', { method: 'POST', headers: POST });
    assert.equal(started.status, 202);
    assert.equal(((await started.json()) as { enCours: boolean }).enCours, true);
    await watcher.check();
    const after = (await (await app.request('/api/mise-a-jour', { headers: HOST })).json()) as { etat: string; phrase: string };
    assert.equal(after.etat, 'disponible');
    assert.equal(after.phrase, w.deps.phrase);
    assert.equal((await app.request('/api/mise-a-jour/verifier', { method: 'POST', headers: POST })).status, 429);
  });
});
