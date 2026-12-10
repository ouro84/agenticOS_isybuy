// Commit servi (#50, D507) : le serveur lit HEAD à son démarrage et le rend dans /api/health ; le diagnostic le compare
// au clone, et l'avis de mise à jour (#225) le compare à la branche distante.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { createApp } from '../src/server/app.ts';
import type { IndexReader } from '../src/server/app.ts';
import { MarksStore } from '../src/server/marks.ts';
import { SearchIndex } from '../src/server/search.ts';
import { headCommit, rootFingerprint } from '../src/station/update-git.ts';

const scratch = mkdtempSync(path.join(tmpdir(), 'izy-os-commit-'));
after(() => rmSync(scratch, { recursive: true, force: true }));

const empty: IndexReader = { epoch: 0, startedAt: '', list: () => [], get: () => undefined, report: () => null, errors: () => [] };
async function health(commit?: string | null, empreinte?: string) {
  const app = createApp({
    index: empty, marks: new MarksStore({ index: { ...empty, setMarks: () => {} } }), search: new SearchIndex(),
    distDir: '.', getPort: () => 1, registry: { actions: [] } as never, claude: { find: () => ({ path: 'x', via: 'npm', tried: [] }) },
    ...(commit !== undefined && { commit }),
    ...(empreinte !== undefined && { empreinte }),
  });
  return (await app.request('/api/health', { headers: { host: '127.0.0.1:1' } })).json() as Promise<{ commit: string | null; empreinte: string | null }>;
}

describe('commit servi', () => {
  it('/api/health rend le commit lu au démarrage, null sans lui', async () => {
    assert.equal((await health('a'.repeat(40))).commit, 'a'.repeat(40));
    assert.equal((await health()).commit, null);
  });

  it('/api/health rend l’empreinte de la racine servie (jamais son chemin), null sans elle', async () => {
    assert.equal((await health(null, '0123456789abcdef')).empreinte, '0123456789abcdef');
    assert.equal((await health()).empreinte, null);
  });

  it('empreinte de racine : 16 hex, sans le chemin, à la casse et au séparateur final près', () => {
    const fp = rootFingerprint('C:\\izy\\izy-os');
    assert.match(fp, /^[0-9a-f]{16}$/);
    assert.equal(rootFingerprint('c:\\IZY\\izy-os\\'), fp);
    assert.notEqual(rootFingerprint('C:\\dev\\izy-os'), fp);
  });

  it('headCommit lit HEAD d’un clone, null hors d’un clone', async () => {
    const repo = path.join(scratch, 'repo');
    execFileSync('git', ['init', '-q', repo]);
    writeFileSync(path.join(repo, 'a.txt'), 'a');
    execFileSync('git', ['-C', repo, 'add', 'a.txt']);
    execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'a']);
    const head = execFileSync('git', ['-C', repo, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    assert.equal(await headCommit(repo), head);
    assert.equal(await headCommit(path.join(scratch, 'rien')), null);
  });
});
