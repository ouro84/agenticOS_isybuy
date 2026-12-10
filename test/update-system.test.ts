// Pièces réelles de `izy-os mise-a-jour` (#50) : dépendances à réinstaller (même règle que le diagnostic), runs relus pour
// la fenêtre, erreurs d'usage du CLI.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { modulesStale, windowRuns } from '../src/station/update-system.ts';

const scratch = mkdtempSync(path.join(tmpdir(), 'izy-maj-sys-'));
after(() => rmSync(scratch, { recursive: true, force: true }));

describe('modulesStale', () => {
  it('absent, puis plus ancien que package-lock.json, puis à jour', () => {
    const root = path.join(scratch, 'racine');
    mkdirSync(path.join(root, 'node_modules'), { recursive: true });
    writeFileSync(path.join(root, 'package-lock.json'), '{}');
    assert.equal(modulesStale(root), true);
    const hidden = path.join(root, 'node_modules', '.package-lock.json');
    writeFileSync(hidden, '{}');
    utimesSync(hidden, new Date('2026-01-01'), new Date('2026-01-01'));
    assert.equal(modulesStale(root), true);
    utimesSync(hidden, new Date(), new Date(Date.now() + 60_000));
    assert.equal(modulesStale(root), false);
  });
});

describe('windowRuns', () => {
  it('rend les runs récents avec ce que la fenêtre juge', () => {
    const dir = path.join(scratch, 'runs');
    const now = Date.parse('2026-12-10T10:00:00.000Z');
    const write = (id: string, createdAt: string, extra: Record<string, unknown> = {}) => {
      mkdirSync(path.join(dir, id), { recursive: true });
      writeFileSync(path.join(dir, id, 'meta.json'), JSON.stringify({ schemaVersion: 1, id, actionId: 'veille', status: 'EN_COURS', cause: null, params: {}, createdAt, ...extra }));
    };
    write('20261210-095500-veille-1', '2026-12-10T09:55:00.000Z', { pid: 42, startedAt: '2026-12-10T09:55:01.000Z', host: 'POSTE' });
    write('20261101-095500-veille-1', '2026-11-01T09:55:00.000Z');
    const runs = windowRuns(dir, now);
    assert.deepEqual(runs.map((run) => [run.id, run.status, run.pid, run.host]), [['20261210-095500-veille-1', 'EN_COURS', 42, 'POSTE']]);
  });
});

describe('izy-os mise-a-jour : usage', () => {
  const cli = path.join(import.meta.dirname, '..', 'src', 'cli.ts');
  const call = (...args: string[]) => spawnSync(process.execPath, [cli, 'mise-a-jour', ...args], { encoding: 'utf8', timeout: 30_000 });

  it('sous-commande absente ou inconnue, --attendre hors bornes : code 2', () => {
    assert.equal(call().status, 2);
    assert.match(call('tout').stderr, /mise-a-jour verifier\|appliquer\|redemarrer/);
    assert.equal(call('appliquer', '--attendre', '500').status, 2);
    assert.equal(call('verifier', 'en-trop').status, 2);
  });
});
