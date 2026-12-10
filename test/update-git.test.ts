// État git d'un dépôt pour la mise à jour (#50, D505, D511) : commit installé, amont, retard, modifications locales, journal
// des versions des deux côtés ; avance rapide seulement.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { PENDING_FILE, changelogAt, clearPending, fastForward, fetchedAt, headCommit, readPending, readRepo, writePending } from '../src/station/update-git.ts';

const root = mkdtempSync(path.join(tmpdir(), 'izy-maj-git-'));
const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const origin = path.join(root, 'origin.git');
const mine = path.join(root, 'mine');
const other = path.join(root, 'other');

function commit(cwd: string, file: string, text: string, message: string) {
  writeFileSync(path.join(cwd, file), text);
  git(cwd, 'add', file);
  git(cwd, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', message);
}

before(() => {
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', origin]);
  execFileSync('git', ['clone', '-q', origin, other], { stdio: 'ignore' });
  commit(other, 'package.json', '{}', 'départ');
  git(other, 'push', '-q', 'origin', 'HEAD:main');
  execFileSync('git', ['clone', '-q', origin, mine], { stdio: 'ignore' });
});
after(() => rmSync(root, { recursive: true, force: true }));

describe('readRepo', () => {
  it('à jour : même commit que l’amont, sans journal', async () => {
    const state = await readRepo(mine, { fetch: true });
    assert.equal(state.clone, true);
    assert.equal(state.amont, 'origin/main');
    assert.equal(state.head, git(mine, 'rev-parse', 'HEAD'));
    assert.equal(state.distant, state.head);
    assert.equal(state.enRetard, 0);
    assert.equal(state.fetch.ok, true);
    assert.equal(state.journal.installe, null);
  });

  it('date du dernier fetch réussi : FETCH_HEAD, null avant tout fetch ou hors clone (#225, D535)', async () => {
    const fresh = path.join(root, 'neuf');
    execFileSync('git', ['clone', '-q', '--no-checkout', origin, fresh], { stdio: 'ignore' });
    rmSync(path.join(fresh, '.git', 'FETCH_HEAD'), { force: true });
    assert.equal(fetchedAt(fresh), null);
    await readRepo(fresh, { fetch: true });
    const at = fetchedAt(fresh);
    assert.ok(at !== null && Math.abs(Date.parse(at) - Date.now()) < 60_000, `date récente attendue : ${at}`);
    assert.equal(fetchedAt(path.join(root, 'absent')), null);
  });

  it('voit le retard et le journal publié après le fetch', async () => {
    commit(other, 'CHANGELOG.md', '# J\n\n## 2026-12-10 (#50)\n\nNouveau.\n', 'journal');
    git(other, 'push', '-q', 'origin', 'HEAD:main');
    const before = await readRepo(mine, { fetch: false });
    assert.equal(before.enRetard, 0, 'sans fetch, l’amont local n’a pas bougé');
    const state = await readRepo(mine, { fetch: true });
    assert.equal(state.enRetard, 1);
    assert.equal(state.enAvance, 0);
    assert.equal(state.journal.installe, null);
    assert.match(state.journal.amont ?? '', /## 2026-12-10 \(#50\)/);
  });

  it('compte les modifications locales, fichiers non suivis compris', async () => {
    writeFileSync(path.join(mine, 'package.json'), '{"x":1}');
    writeFileSync(path.join(mine, 'neuf.txt'), 'n');
    const state = await readRepo(mine, { fetch: false });
    assert.equal(state.modifications.length, 2);
    git(mine, 'checkout', '--', 'package.json');
    rmSync(path.join(mine, 'neuf.txt'));
  });

  it('avance rapide : rattrape l’amont', async () => {
    assert.deepEqual(await fastForward(mine), { ok: true });
    const state = await readRepo(mine, { fetch: false });
    assert.equal(state.enRetard, 0);
    assert.match(state.journal.installe ?? '', /#50/);
  });

  it('refuse une branche divergente sans rien changer', async () => {
    commit(other, 'b.txt', 'b', 'amont');
    git(other, 'push', '-q', 'origin', 'HEAD:main');
    commit(mine, 'a.txt', 'a', 'local');
    const head = git(mine, 'rev-parse', 'HEAD');
    const state = await readRepo(mine, { fetch: true });
    assert.equal(state.enAvance, 1);
    assert.equal(state.enRetard, 1);
    const result = await fastForward(mine);
    assert.equal(result.ok, false);
    assert.equal(git(mine, 'rev-parse', 'HEAD'), head);
  });

  it('dit une branche sans amont et un dossier qui n’est pas un clone', async () => {
    git(mine, 'checkout', '-q', '-b', 'seule');
    const state = await readRepo(mine, { fetch: false });
    assert.equal(state.amont, null);
    assert.equal(state.distant, null);
    const none = await readRepo(path.join(root, 'rien'), { fetch: false });
    assert.equal(none.clone, false);
  });

  it('rend l’échec du fetch sans lever', async () => {
    git(mine, 'checkout', '-q', 'main');
    git(mine, 'remote', 'set-url', 'origin', path.join(root, 'absent.git'));
    const state = await readRepo(mine, { fetch: true });
    assert.equal(state.fetch.ok, false);
    assert.ok(state.fetch.erreur);
    git(mine, 'remote', 'set-url', 'origin', origin);
  });
});

describe('commit installé lu sans git (serveur lancé par une tâche sans PATH interactif)', () => {
  const repoDir = path.join(root, 'lecture');
  before(() => {
    execFileSync('git', ['init', '-q', '-b', 'main', repoDir]);
    commit(repoDir, 'a.txt', 'a', 'premier');
  });

  async function withoutGit<T>(work: () => Promise<T>): Promise<T> {
    const saved = process.env.PATH;
    process.env.PATH = '';
    try {
      return await work();
    } finally {
      process.env.PATH = saved;
    }
  }

  it('branche en ref libre, puis en packed-refs', async () => {
    const expected = git(repoDir, 'rev-parse', 'HEAD');
    assert.equal(await withoutGit(() => headCommit(repoDir)), expected);
    git(repoDir, 'pack-refs', '--all');
    assert.equal(await withoutGit(() => headCommit(repoDir)), expected);
  });

  it('HEAD détachée et worktree (fichier .git, commondir)', async () => {
    commit(repoDir, 'b.txt', 'b', 'second');
    const worktree = path.join(root, 'lecture-wt');
    git(repoDir, 'worktree', 'add', '-q', '-b', 'branche-wt', worktree);
    commit(worktree, 'c.txt', 'c', 'dans le worktree');
    assert.equal(await withoutGit(() => headCommit(worktree)), git(worktree, 'rev-parse', 'HEAD'));
    git(repoDir, 'checkout', '-q', '--detach', 'HEAD~1');
    assert.equal(await withoutGit(() => headCommit(repoDir)), git(repoDir, 'rev-parse', 'HEAD'));
    git(repoDir, 'checkout', '-q', 'main');
  });

  it('dossier qui n’est pas un clone : null', async () => {
    assert.equal(await headCommit(path.join(root, 'rien')), null);
  });
});

describe('dépôt illisible, journal à un commit, mise à jour en cours', () => {
  const repoDir = path.join(root, 'abime');
  before(() => {
    execFileSync('git', ['init', '-q', '-b', 'main', repoDir]);
    commit(repoDir, 'CHANGELOG.md', '# J\n\n## 2026-12-01 (#1)\n\nUn.\n', 'journal');
  });

  it('journal lu à un commit donné ; lecture impossible (pas un sha, commit absent) : undefined, pas un journal vide', async () => {
    const first = git(repoDir, 'rev-parse', 'HEAD');
    commit(repoDir, 'CHANGELOG.md', '# J\n\n## 2026-12-02 (#2)\n\nDeux.\n\n## 2026-12-01 (#1)\n\nUn.\n', 'journal 2');
    assert.match((await changelogAt(repoDir, first)) ?? '', /## 2026-12-01/);
    assert.doesNotMatch((await changelogAt(repoDir, first)) ?? '', /2026-12-02/);
    assert.equal(await changelogAt(repoDir, 'HEAD'), undefined);
    assert.equal(await changelogAt(repoDir, '--output=x'), undefined);
    assert.equal(await changelogAt(repoDir, 'a'.repeat(40)), undefined);
  });

  it('commit sans CHANGELOG.md : null (tout le journal suivant est nouveau)', async () => {
    const bare = path.join(root, 'sans-journal');
    execFileSync('git', ['init', '-q', '-b', 'main', bare]);
    commit(bare, 'README.md', 'r\n', 'début');
    assert.equal(await changelogAt(bare, git(bare, 'rev-parse', 'HEAD')), null);
  });

  it('mise à jour en cours : écrite, relue, effacée ; un fichier abîmé se lit comme absent', async () => {
    const head = git(repoDir, 'rev-parse', 'HEAD');
    const previous = git(repoDir, 'rev-parse', 'HEAD~1');
    assert.equal(await readPending(repoDir), null);
    await writePending(repoDir, { avant: previous, apres: head });
    assert.deepEqual(await readPending(repoDir), { avant: previous, apres: head });
    writeFileSync(path.join(repoDir, '.git', PENDING_FILE), '{"avant":"pas un sha","apres":1}');
    assert.equal(await readPending(repoDir), null);
    await writePending(repoDir, { avant: previous, apres: head });
    await clearPending(repoDir);
    assert.equal(await readPending(repoDir), null);
    await clearPending(repoDir);
  });

  it('git status en échec : dépôt illisible, jamais « sans modification »', async () => {
    writeFileSync(path.join(repoDir, '.git', 'index'), 'pas un index');
    const state = await readRepo(repoDir, { fetch: false });
    assert.ok(state.erreur, 'erreur dite');
    assert.match(state.erreur ?? '', /status/);
  });
});
