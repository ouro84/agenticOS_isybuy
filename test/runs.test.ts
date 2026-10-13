import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { before, describe, it } from 'node:test';
import type { ScriptAction } from '../src/registry/schema.ts';
import { resolveParams, snapshotAction, substitute } from '../src/runs/params.ts';
import { exitCodeFor, parseStatusLine } from '../src/runs/status.ts';
import {
  createRun, finishRun, markOrphan, newRunId, readMeta, runPath, updateMeta, writeJsonAtomic,
} from '../src/runs/store.ts';

const action: ScriptAction = {
  id: 'essai', label: 'Essai', runner: 'script', provider: 'Test', cwd: tmpdir(),
  params: [
    { name: 'dossier', type: 'path', required: true },
    { name: 'mode', type: 'string', required: false, default: 'complet' },
    { name: 'note', type: 'text', required: false },
  ],
  timeoutMs: 60_000, allowedTools: [], outputs: [], command: 'x.ps1', args: ['{{dossier}}', '-Mode', '{{mode}}', '{{note}}'],
  source: { file: 'test', line: 1 },
};
const invocation = { argv: ['run', 'essai'], cwd: tmpdir(), detached: false };

before(() => {
  process.env.AGENTICOS_RUNS_DIR = mkdtempSync(path.join(tmpdir(), 'agenticos-runs-'));
});

describe('statuts', () => {
  it('lit la ligne STATUT avec ou sans cause, quel que soit le tiret', () => {
    assert.deepEqual(parseStatusLine(['STATUT: OK']), { status: 'OK', cause: null });
    assert.deepEqual(parseStatusLine(['', 'STATUT: PARTIEL — une source manque']), { status: 'PARTIEL', cause: 'une source manque' });
    assert.deepEqual(parseStatusLine(['**STATUT : PANNE – Jira injoignable**']), { status: 'PANNE', cause: 'Jira injoignable' });
    assert.deepEqual(parseStatusLine(['STATUT: A_VALIDER - 2 propositions']), { status: 'A_VALIDER', cause: '2 propositions' });
  });

  it('ne cherche que dans les 5 premières lignes non vides', () => {
    assert.equal(parseStatusLine(['a', 'b', 'c', 'd', 'e', 'STATUT: OK']), null);
    assert.equal(parseStatusLine(['STATUT: PEUT-ETRE']), null);
    assert.equal(parseStatusLine([]), null);
  });

  it('donne le code de sortie de ADR-0009', () => {
    assert.equal(exitCodeFor('OK'), 0);
    for (const status of ['ECHEC', 'TIMEOUT', 'ARRETE'] as const) assert.equal(exitCodeFor(status), 1);
    for (const status of ['PARTIEL', 'PANNE', 'A_VALIDER', 'INCONNU'] as const) assert.equal(exitCodeFor(status), 3);
  });
});

describe('paramètres', () => {
  it('applique défauts et chemins absolus', () => {
    const result = resolveParams(action, { dossier: 'specs' }, 'C:\\base');
    assert.deepEqual(result, { values: { dossier: path.resolve('C:\\base', 'specs'), mode: 'complet' } });
  });

  it('refuse un paramètre inconnu ou un requis manquant', () => {
    const unknown = resolveParams(action, { dossier: 'x', couleur: 'bleu' }, tmpdir());
    assert.ok('error' in unknown && unknown.error.includes('--couleur'));
    const missing = resolveParams(action, {}, tmpdir());
    assert.ok('error' in missing && missing.error.includes('--dossier'));
  });

  it('substitue les args sans toucher aux caractères spéciaux', () => {
    const piege = "it’s ; $(calc) `n 'x'";
    const snapshot = snapshotAction(action, { dossier: piege, mode: 'rapide' });
    assert.deepEqual(snapshot.runner === 'script' && snapshot.args, [piege, '-Mode', 'rapide', '']);
    assert.equal(substitute('{{ a }}-{{b}}', { a: '1' }), '1-');
  });
});

describe('stockage', () => {
  it('produit des ids triables et distincts', () => {
    const id = newRunId('essai', new Date(2026, 9, 13, 9, 5, 7));
    assert.match(id, /^20261013-090507-essai-[0-9a-f]{4}$/);
    const ids = new Set(Array.from({ length: 50 }, () => newRunId('essai')));
    assert.ok(ids.size > 45);
  });

  it('écrit meta.json de façon atomique, sans fichier temporaire résiduel', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'agenticos-atomic-'));
    const file = path.join(dir, 'meta.json');
    writeJsonAtomic(file, { a: 1 });
    writeJsonAtomic(file, { a: 2 });
    assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { a: 2 });
    assert.deepEqual(readdirSync(dir), ['meta.json']);
  });

  it('crée un run EN_COURS avec instantané et invocation', () => {
    const meta = createRun(action, { dossier: 'C:\\x' }, invocation);
    assert.equal(meta.status, 'EN_COURS');
    assert.deepEqual(readMeta(meta.id).invocation, invocation);
    assert.equal(readMeta(meta.id).action.id, 'essai');
    assert.equal(readFileSync(runPath(meta.id, 'transcript.jsonl'), 'utf8'), '');
  });

  it('écrit report.md avant le statut final', () => {
    const meta = createRun(action, {}, invocation);
    updateMeta(meta.id, { startedAt: new Date().toISOString() });
    const final = finishRun(meta.id, { status: 'PARTIEL', cause: 'une source manque', exitCode: 0 }, 'Corps du rapport');
    assert.equal(final.status, 'PARTIEL');
    const report = readFileSync(runPath(meta.id, 'report.md'), 'utf8');
    assert.match(report, /^---\naction: essai\n/);
    assert.match(report, /statut: PARTIEL/);
    assert.match(report, /cause: une source manque/);
    assert.match(report, /\n---\n\nCorps du rapport\n$/);
  });

  it('marque ECHEC un run dont le worker est mort', () => {
    const meta = createRun(action, {}, invocation);
    updateMeta(meta.id, { pid: 999_999 });
    const result = markOrphan(meta.id);
    assert.equal(result.status, 'ECHEC');
    assert.equal(result.cause, 'worker disparu sans statut final');
    assert.ok(existsSync(runPath(meta.id, 'report.md')));
  });

  it('laisse vivre un run dont le worker tourne', () => {
    const meta = createRun(action, {}, invocation);
    updateMeta(meta.id, { pid: process.pid });
    assert.equal(markOrphan(meta.id).status, 'EN_COURS');
  });

  it('marque ECHEC un run sans pid après le délai de démarrage, pas avant', () => {
    const meta = createRun(action, {}, invocation);
    assert.equal(markOrphan(meta.id).status, 'EN_COURS');
    const later = Date.parse(meta.createdAt) + 61_000;
    const result = markOrphan(meta.id, later);
    assert.equal(result.status, 'ECHEC');
    assert.equal(result.cause, 'worker jamais démarré');
  });
});
