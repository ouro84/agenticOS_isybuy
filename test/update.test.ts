// `izy-os mise-a-jour` (#50, D505 à D511) : verifier (avis commun, lecture seule), appliquer (garde puis pull, dépendances,
// build, serveur arrêté), redemarrer (garde puis serveur relancé sur HEAD). Dépendances simulées : ni git, ni Planificateur.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { runRestart, runUpdateApply, runUpdateCheck } from '../src/station/update.ts';
import type { UpdateDeps } from '../src/station/update.ts';
import { rootFingerprint } from '../src/station/update-git.ts';
import type { Pending, RepoState } from '../src/station/update-git.ts';
import type { WindowResult } from '../src/station/update-window.ts';

const OLD = 'a'.repeat(40);
const ROOT = 'C:\\izy\\izy-os';
const FP = rootFingerprint(ROOT);
const OTHER_FP = 'f'.repeat(16);
const NEW = 'b'.repeat(40);
const LOG = '# J\n\n## 2026-12-10 (#50)\n\nMise à jour.\n\n### Migration\n\n1. `izy-os config ajouter port 4680`.\n';

function repo(over: Partial<RepoState> = {}): RepoState {
  return {
    racine: 'C:\\izy\\izy-os', clone: true, head: OLD, amont: 'origin/main', distant: NEW, enRetard: 1, enAvance: 0,
    modifications: [], nbModifications: 0, fetch: { ok: true, erreur: null }, journal: { installe: null, amont: LOG }, erreur: null, ...over,
  };
}
const FREE: WindowResult = { libre: true, runs: [], taches: [], prochaine: null, raisons: [] };
const BUSY: WindowResult = { libre: false, runs: ['r1'], taches: [], prochaine: null, raisons: ['1 run(s) en cours : r1'] };

interface World {
  deps: UpdateDeps;
  calls: string[];
  lines: string[];
  server: { up: boolean; commit: string | null; empreinte: string };
  head: string;
  pending: Pending | null;
  failPull: () => void;
}

function world(over: Partial<UpdateDeps> = {}, state: Partial<RepoState> = {}): World {
  const calls: string[] = [];
  const lines: string[] = [];
  const w = { server: { up: true, commit: OLD as string | null, empreinte: FP }, head: OLD, pending: null } as World;
  let clock = 0;
  let current = repo(state);
  let pullFails = false;
  w.deps = {
    root: 'C:\\izy\\izy-os',
    readRepo: async (root, options) => {
      calls.push(`lire ${root}${options.fetch ? ' +fetch' : ''}`);
      return root === 'C:\\izy\\izy-os' ? { ...current, head: w.head } : repo({ racine: root, enRetard: 0, distant: OLD, journal: { installe: LOG, amont: LOG } });
    },
    fastForward: async () => {
      calls.push('pull');
      if (pullFails) return { ok: false, erreur: 'error: unable to unlink old file' };
      w.head = NEW;
      current = { ...current, enRetard: 0, journal: { installe: LOG, amont: LOG } };
      return { ok: true };
    },
    providers: () => [{ nom: 'AgentPO', dossier: 'C:\\izy\\AgentPO' }],
    window: async () => FREE,
    modulesStale: () => calls.includes('pull'),
    dashboardState: () => (calls.includes('pull') ? 'perime' : 'ok'),
    installDependencies: async () => { calls.push('npm ci'); return 0; },
    build: async () => { calls.push('build'); return 0; },
    server: async () => (w.server.up ? { commit: w.server.commit, empreinte: w.server.empreinte } : null),
    stopServer: async () => { calls.push('arrêt'); w.server.up = false; },
    startServer: async () => { calls.push('démarrage'); w.server = { up: true, commit: w.head, empreinte: FP }; },
    pending: {
      read: async () => w.pending,
      write: async (pending) => { calls.push(`en cours ${pending.avant.slice(0, 1)}->${pending.apres.slice(0, 1)}`); w.pending = pending; },
      clear: async () => { calls.push('fin'); w.pending = null; },
    },
    changelogAt: async (_root, commit) => (commit === OLD ? '# J\n' : null),
    head: async () => w.head,
    now: () => clock,
    sleep: async (ms) => { clock += ms; },
    attendreMs: 0,
    json: false,
    log: (line) => lines.push(line),
    ...over,
  };
  w.calls = calls;
  w.lines = lines;
  w.failPull = () => { pullFails = true; };
  return w;
}

describe('mise-a-jour verifier', () => {
  it('avis commun : entrées et migrations d’iZy OS, fournisseurs, fenêtre ; code 1 quand une mise à jour est là', async () => {
    const w = world({ json: true });
    assert.equal(await runUpdateCheck(w.deps), 1);
    const result = JSON.parse(w.lines.join('\n'));
    assert.equal(result.format, 1);
    assert.equal(result.izyOs.etat, 'disponible');
    assert.equal(result.izyOs.commitInstalle, OLD);
    assert.equal(result.izyOs.commitServi, OLD);
    assert.deepEqual(result.izyOs.entrees.map((entry: { titre: string }) => entry.titre), ['2026-12-10 (#50)']);
    assert.deepEqual(result.izyOs.migrations, [{ titre: '2026-12-10 (#50)', texte: '1. `izy-os config ajouter port 4680`.' }]);
    assert.equal(result.fournisseurs[0].nom, 'AgentPO');
    assert.equal(result.fournisseurs[0].etat, 'a-jour');
    assert.equal(result.fenetre.libre, true);
    assert.equal(result.disponible, true);
    assert.deepEqual(w.calls, ['lire C:\\izy\\izy-os +fetch', 'lire C:\\izy\\AgentPO +fetch'], 'lecture seule : ni pull ni arrêt');
  });

  it('tout à jour : code 0 ; redémarrage en attente signalé', async () => {
    const w = world({ json: true }, { enRetard: 0, distant: OLD, journal: { installe: LOG, amont: LOG } });
    w.server.commit = NEW;
    assert.equal(await runUpdateCheck(w.deps), 0);
    const result = JSON.parse(w.lines.join('\n'));
    assert.equal(result.izyOs.etat, 'a-jour');
    assert.equal(result.redemarrageEnAttente, true);
  });

  it('lignes lisibles : titres, migrations annoncées, modifications locales', async () => {
    const w = world({}, { nbModifications: 1, modifications: [' M .claude/launch.json'] });
    assert.equal(await runUpdateCheck(w.deps), 1);
    const text = w.lines.join('\n');
    assert.match(text, /iZy OS : 1 commit\(s\) à tirer/);
    assert.match(text, /2026-12-10 \(#50\)/);
    assert.match(text, /Migration annoncée/);
    assert.match(text, /\.claude\/launch\.json/);
    assert.match(text, /AgentPO : à jour/);
  });

  it('fetch d’iZy OS impossible ou dossier qui n’est pas un clone : code 2', async () => {
    assert.equal(await runUpdateCheck(world({}, { fetch: { ok: false, erreur: 'réseau' } }).deps), 2);
    assert.equal(await runUpdateCheck(world({}, { clone: false }).deps), 2);
  });
});

describe('mise-a-jour appliquer', () => {
  it('fenêtre libre : arrêt du serveur, pull, dépendances, build ; le serveur reste arrêté', async () => {
    const w = world();
    assert.equal(await runUpdateApply(w.deps), 0);
    assert.deepEqual(w.calls.filter((call) => !call.startsWith('lire')), ['arrêt', 'pull', 'en cours a->b', 'npm ci', 'build']);
    assert.equal(w.server.up, false);
    assert.match(w.lines.join('\n'), /mise-a-jour redemarrer/);
  });

  it('refuse des modifications locales, une divergence, une branche sans amont : code 3, rien touché', async () => {
    for (const state of [{ nbModifications: 2, modifications: [' M a', '?? b'] }, { enAvance: 1 }, { amont: null }]) {
      const w = world({}, state);
      assert.equal(await runUpdateApply(w.deps), 3, JSON.stringify(state));
      assert.deepEqual(w.calls.filter((call) => !call.startsWith('lire')), []);
    }
  });

  it('fenêtre occupée : code 1 sans rien toucher ; --attendre relit jusqu’à la fenêtre libre', async () => {
    const busy = world({ window: async () => BUSY });
    assert.equal(await runUpdateApply(busy.deps), 1);
    assert.deepEqual(busy.calls.filter((call) => !call.startsWith('lire')), []);
    assert.match(busy.lines.join('\n'), /r1/);
    let reads = 0;
    const waits = world({ attendreMs: 60_000, window: async () => (++reads < 3 ? BUSY : FREE) });
    assert.equal(await runUpdateApply(waits.deps), 0);
    assert.equal(reads, 3);
  });

  it('rien à tirer et tout construit : code 0 sans arrêter le serveur', async () => {
    const w = world({}, { enRetard: 0, distant: OLD });
    assert.equal(await runUpdateApply(w.deps), 0);
    assert.deepEqual(w.calls.filter((call) => !call.startsWith('lire')), []);
    assert.equal(w.server.up, true);
  });

  it('reprise : déjà tiré mais dépendances anciennes, seules elles se refont', async () => {
    const w = world({ modulesStale: () => !w.calls.includes('npm ci') }, { enRetard: 0, distant: OLD });
    assert.equal(await runUpdateApply(w.deps), 0);
    assert.deepEqual(w.calls.filter((call) => !call.startsWith('lire')), ['arrêt', 'npm ci', 'build']);
  });

  it('une étape qui échoue : code 2, la suite n’est pas faite', async () => {
    const w = world({ installDependencies: async () => 1 });
    assert.equal(await runUpdateApply(w.deps), 2);
    assert.equal(w.calls.includes('build'), false);
    assert.match(w.lines.join('\n'), /npm ci/);
  });
});

describe('mise-a-jour redemarrer', () => {
  it('arrête puis démarre la tâche et attend que le serveur serve HEAD', async () => {
    const w = world();
    w.head = NEW;
    assert.equal(await runRestart(w.deps), 0);
    assert.deepEqual(w.calls, ['arrêt', 'démarrage', 'fin']);
    assert.deepEqual(w.server, { up: true, commit: NEW, empreinte: FP });
  });

  it('serveur qui ne répond pas : la tâche est quand même arrêtée puis démarrée, sans attendre la fenêtre', async () => {
    const w = world({ window: async () => BUSY });
    w.server.up = false;
    w.pending = { avant: OLD, apres: OLD };
    assert.equal(await runRestart(w.deps), 0);
    assert.deepEqual(w.calls, ['arrêt', 'démarrage', 'fin'], 'mise à jour en cours effacée une fois HEAD servi');
  });

  it('serveur d’un autre clone (worktree de dev) : code 2, rien touché', async () => {
    const w = world();
    w.server.empreinte = OTHER_FP;
    assert.equal(await runRestart(w.deps), 2);
    assert.deepEqual(w.calls, []);
    assert.match(w.lines.join('\n'), /autre clone/);
  });

  it('fenêtre occupée : code 1, serveur intact', async () => {
    const w = world({ window: async () => BUSY });
    assert.equal(await runRestart(w.deps), 1);
    assert.deepEqual(w.calls, []);
  });

  it('serveur qui ne revient pas sur HEAD dans le délai : code 2', async () => {
    const w = world({ startServer: async () => { w.calls.push('démarrage'); w.server = { up: true, commit: OLD, empreinte: FP }; } });
    w.head = NEW;
    assert.equal(await runRestart(w.deps), 2);
  });
});

describe('mise-a-jour : revue du lot', () => {
  it('verifier : divergent avec retard ou sans amont : code 3, jamais « Tout est à jour »', async () => {
    for (const state of [{ enAvance: 1, enRetard: 2 }, { amont: null, distant: null, enRetard: 0 }]) {
      const w = world({}, state);
      assert.equal(await runUpdateCheck(w.deps), 3, JSON.stringify(state));
      assert.doesNotMatch(w.lines.join('\n'), /Tout est à jour/);
    }
  });

  it('verifier : dépôt illisible : code 2', async () => {
    assert.equal(await runUpdateCheck(world({}, { erreur: 'git status : timeout' }).deps), 2);
  });

  it('verifier : mise à jour tirée pas encore servie : code 1, entrées et migrations depuis le commit d’avant', async () => {
    const w = world({ json: true }, { enRetard: 0, distant: NEW, journal: { installe: LOG, amont: LOG } });
    w.head = NEW;
    w.server.up = false;
    w.pending = { avant: OLD, apres: NEW };
    assert.equal(await runUpdateCheck(w.deps), 1);
    const result = JSON.parse(w.lines.join('\n'));
    assert.deepEqual(result.izyOs.miseAJourEnCours, { avant: OLD, apres: NEW });
    assert.deepEqual(result.izyOs.entrees.map((entry: { titre: string }) => entry.titre), ['2026-12-10 (#50)']);
    assert.equal(result.izyOs.migrations.length, 1);
  });

  it('verifier : journal d’avant illisible : aucune entrée, jamais tout le journal présenté comme nouveau (#225)', async () => {
    const w = world({ json: true, changelogAt: async () => undefined }, { enRetard: 0, distant: NEW, journal: { installe: LOG, amont: LOG } });
    w.head = NEW;
    w.server.up = false;
    w.pending = { avant: OLD, apres: NEW };
    assert.equal(await runUpdateCheck(w.deps), 1);
    const result = JSON.parse(w.lines.join('\n'));
    assert.deepEqual(result.izyOs.entrees, []);
    assert.deepEqual(result.izyOs.migrations, []);
  });

  it('verifier : serveur d’un autre clone : pas de redémarrage en attente', async () => {
    const w = world({ json: true }, { enRetard: 0, distant: OLD });
    w.server = { up: true, commit: NEW, empreinte: OTHER_FP };
    await runUpdateCheck(w.deps);
    assert.equal(JSON.parse(w.lines.join('\n')).redemarrageEnAttente, false);
  });

  it('appliquer : garde l’avant d’une mise à jour déjà en cours', async () => {
    const w = world();
    w.pending = { avant: 'c'.repeat(40), apres: OLD };
    assert.equal(await runUpdateApply(w.deps), 0);
    assert.ok(w.calls.includes('en cours c->b'));
  });

  it('appliquer : build après un pull, même si web/ n’a pas bougé ; et à la reprise d’une mise à jour en cours', async () => {
    const pulled = world({ modulesStale: () => false, dashboardState: () => 'ok' });
    assert.equal(await runUpdateApply(pulled.deps), 0);
    assert.ok(pulled.calls.includes('build'));
    const resumed = world({ modulesStale: () => false, dashboardState: () => 'ok' }, { enRetard: 0, distant: OLD });
    resumed.pending = { avant: 'c'.repeat(40), apres: OLD };
    assert.equal(await runUpdateApply(resumed.deps), 0);
    assert.deepEqual(resumed.calls.filter((call) => !call.startsWith('lire')), ['arrêt', 'build']);
  });

  it('appliquer : seul un fournisseur a une mise à jour : fenêtre gardée, serveur arrêté, code 0', async () => {
    const w = world({
      readRepo: async (root, options) => {
        w.calls.push(`lire ${root}${options.fetch ? ' +fetch' : ''}`);
        return root === ROOT ? repo({ enRetard: 0, distant: OLD }) : repo({ racine: root, enRetard: 3 });
      },
      modulesStale: () => false, dashboardState: () => 'ok',
    });
    assert.equal(await runUpdateApply(w.deps), 0);
    assert.deepEqual(w.calls.filter((call) => !call.startsWith('lire')), ['arrêt']);
    assert.match(w.lines.join('\n'), /AgentPO/);
    const busy = world({ window: async () => BUSY, readRepo: w.deps.readRepo, modulesStale: () => false, dashboardState: () => 'ok' });
    assert.equal(await runUpdateApply(busy.deps), 1);
  });

  it('appliquer : serveur muet (health en retard) : la tâche est quand même arrêtée avant le pull', async () => {
    const w = world();
    w.server.up = false;
    assert.equal(await runUpdateApply(w.deps), 0);
    assert.equal(w.calls.filter((call) => !call.startsWith('lire'))[0], 'arrêt');
  });

  it('appliquer : pull en échec : code 2, renvoie à git status, ne promet pas de reprise', async () => {
    const w = world();
    w.failPull();
    assert.equal(await runUpdateApply(w.deps), 2);
    const text = w.lines.join('\n');
    assert.match(text, /git -C .* status/);
    assert.doesNotMatch(text, /reprend là/);
    assert.equal(w.calls.includes('npm ci'), false);
    assert.equal(w.pending, null);
  });

  it('appliquer : dépôt illisible : code 2, rien touché', async () => {
    const w = world({}, { erreur: 'git status : timeout' });
    assert.equal(await runUpdateApply(w.deps), 2);
    assert.deepEqual(w.calls.filter((call) => !call.startsWith('lire')), []);
  });
});
