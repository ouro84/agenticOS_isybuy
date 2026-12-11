import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { before, describe, it } from 'node:test';
import type { ClaudeAction, ScriptAction } from '../src/registry/schema.ts';
import { formatNow, resolveParams, snapshotAction, substitute } from '../src/runs/params.ts';
import { hostname } from 'node:os';
import { EXIT_DUPLICATE, exitCodeFor, parseStatusLine } from '../src/runs/status.ts';
import {
  bootTime, createRun, finishRun, isAlive, markOrphan, newRunId, normalizeMeta, readMarks, readMeta, runPath, updateMeta,
  WRITE_ATTEMPTS, WRITE_RETRY_MS, writeJsonAtomic, writeMarks, writeTextAtomic,
} from '../src/runs/store.ts';
import { runWorker } from '../src/runs/worker.ts';
import { waitUntil } from './helpers/wait.ts';

const action: ScriptAction = {
  id: 'essai', label: 'Essai', runner: 'script', provider: 'Test', cwd: tmpdir(),
  params: [
    { name: 'dossier', type: 'path', required: true },
    { name: 'mode', type: 'string', required: false, default: 'complet' },
    { name: 'note', type: 'text', required: false },
  ],
  timeoutMs: 60_000, allowedTools: [], outputs: [], outputRoots: [], command: 'x.ps1', args: ['{{dossier}}', '-Mode', '{{mode}}', '{{note}}'],
  source: { file: 'test', line: 1 },
};
const invocation = { argv: ['run', 'essai'], cwd: tmpdir(), detached: false };

before(() => {
  process.env.IZY_OS_RUNS_DIR = mkdtempSync(path.join(tmpdir(), 'izy-os-runs-'));
  // Le worker prend le verrou de la file : jamais dans le vrai %LOCALAPPDATA% pendant les tests.
  process.env.IZY_OS_LOCK_DIR = mkdtempSync(path.join(tmpdir(), 'izy-os-runs-lock-'));
});

describe('statuts', () => {
  it('lit la ligne STATUT avec ou sans cause, quel que soit le tiret', () => {
    assert.deepEqual(parseStatusLine(['STATUT: OK']), { status: 'OK', cause: null });
    // Une ligne démesurée (long blanc dans la cause) se lit en temps borné (revue #9).
    const started = performance.now();
    assert.equal(parseStatusLine([`STATUT: PARTIEL — a${' '.repeat(80_000)}x`])?.status, 'PARTIEL');
    assert.ok(performance.now() - started < 250, `${Math.round(performance.now() - started)} ms`);
    assert.deepEqual(parseStatusLine(['', 'STATUT: PARTIEL — une source manque']), { status: 'PARTIEL', cause: 'une source manque' });
    assert.deepEqual(parseStatusLine(['**STATUT : PANNE – Jira injoignable**']), { status: 'PANNE', cause: 'Jira injoignable' });
    assert.deepEqual(parseStatusLine(['STATUT: A_VALIDER - 2 propositions']), { status: 'A_VALIDER', cause: '2 propositions' });
  });

  it('lit A_REPONDRE et sa cause', () => {
    assert.deepEqual(parseStatusLine(['STATUT: A_REPONDRE — 3 question(s) bloquante(s)'], 1),
      { status: 'A_REPONDRE', cause: '3 question(s) bloquante(s)' });
  });

  it('A_REPONDRE sort en code 3', () => assert.equal(exitCodeFor('A_REPONDRE'), 3));

  it('ne cherche que dans les 5 premières lignes non vides', () => {
    assert.equal(parseStatusLine(['a', 'b', 'c', 'd', 'e', 'STATUT: OK']), null);
    assert.equal(parseStatusLine(['STATUT: PEUT-ETRE']), null);
    assert.equal(parseStatusLine([]), null);
  });

  it('donne le code de sortie de ADR-0009', () => {
    assert.equal(exitCodeFor('OK'), 0);
    for (const status of ['ECHEC', 'TIMEOUT', 'ARRETE'] as const) assert.equal(exitCodeFor(status), 1);
    for (const status of ['PARTIEL', 'PANNE', 'A_VALIDER', 'INCONNU'] as const) assert.equal(exitCodeFor(status), 3);
    // Le doublon (ADR-0011) ne vient jamais d'un statut de run.
    assert.equal(EXIT_DUPLICATE, 4);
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

  it('refuse un requis vide ou fait d’espaces ; un facultatif vide reste une valeur', () => {
    for (const blank of ['', '   ', '\t\r\n']) {
      const result = resolveParams(action, { dossier: blank }, tmpdir());
      assert.ok('error' in result && result.error.includes('requis vide') && result.error.includes('--dossier'), JSON.stringify(blank));
    }
    assert.deepEqual(resolveParams(action, { dossier: 'x', mode: '' }, 'C:\\base'), { values: { dossier: path.resolve('C:\\base', 'x'), mode: '' } });
  });

  it('ne lit jamais le prototype pour un nom déclaré absent', () => {
    const proto: ScriptAction = { ...action, params: [{ name: 'toString', type: 'string', required: true }] };
    const result = resolveParams(proto, {}, tmpdir());
    assert.ok('error' in result && result.error.includes('--toString'));
  });

  it('substitue les args sans toucher aux caractères spéciaux', () => {
    const piege = "it’s ; $(calc) `n 'x'";
    const snapshot = snapshotAction(action, { dossier: piege, mode: 'rapide' });
    assert.deepEqual(snapshot.runner === 'script' && snapshot.args, [piege, '-Mode', 'rapide', '']);
    assert.equal(substitute('{{ a }}-{{b}}', { a: '1' }), '1-');
  });

  it('{{now}} : instant du lancement figé dans la consigne et les arguments, horloge injectable', () => {
    const now = new Date(2026, 9, 15, 7, 15, 0); // jeudi 15 octobre 2026, 7h15 locales
    const offset = -now.getTimezoneOffset();
    const hh = String(Math.floor(Math.abs(offset) / 60)).padStart(2, '0');
    const mm = String(Math.abs(offset) % 60).padStart(2, '0');
    const expected = `2026-10-15T07:15:00${offset < 0 ? '-' : '+'}${hh}:${mm} (jeudi)`;
    assert.equal(formatNow(now), expected);
    assert.match(formatNow(new Date(2026, 9, 18, 23, 59, 59)), /^2026-10-18T23:59:59[+-]\d\d:\d\d \(dimanche\)$/);

    const withNow: ScriptAction = { ...action, args: ['{{now}}', '{{mode}}'] };
    const snapshot = snapshotAction(withNow, { dossier: 'd', mode: 'rapide' }, now);
    assert.deepEqual(snapshot.runner === 'script' && snapshot.args, [expected, 'rapide']);

    const dir = mkdtempSync(path.join(tmpdir(), 'izy-os-now-'));
    const promptFile = path.join(dir, 'consigne.md');
    writeFileSync(promptFile, 'Nous sommes le {{now}}.\n', 'utf8');
    const claudeAction: ClaudeAction = { ...action, runner: 'claude', promptFile, params: [] };
    const claude = snapshotAction(claudeAction, {}, now);
    assert.equal(claude.runner === 'claude' && claude.prompt, `Nous sommes le ${expected}.\n`);
  });

  it("{{now}} par défaut : l'instant courant, sans paramètre fourni", () => {
    const before = Date.now();
    const snapshot = snapshotAction({ ...action, args: ['{{now}}'] }, { dossier: 'd' });
    const after = Date.now();
    const arg = snapshot.runner === 'script' ? snapshot.args[0] : '';
    assert.match(arg, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d[+-]\d\d:\d\d \([a-zé]+\)$/);
    // Encadré par l'avant et l'après de l'appel (à la seconde, la précision du format), sans tolérance de durée (issue #32).
    const at = new Date(arg.slice(0, 25)).getTime();
    assert.ok(at >= Math.floor(before / 1000) * 1000 && at <= after, arg);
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
    const dir = mkdtempSync(path.join(tmpdir(), 'izy-os-atomic-'));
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

  it("n'écrit pas outputRoots dans l'instantané quand il est vide, et le garde sinon (#250)", () => {
    const vide = createRun(action, {}, invocation);
    assert.equal('outputRoots' in (JSON.parse(readFileSync(runPath(vide.id, 'meta.json'), 'utf8')).action as object), false);
    const avec = createRun({ ...action, outputRoots: [{ root: tmpdir(), glob: '*.pptx' }] }, {}, invocation);
    assert.deepEqual(JSON.parse(readFileSync(runPath(avec.id, 'meta.json'), 'utf8')).action.outputRoots, [{ root: tmpdir(), glob: '*.pptx' }]);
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

describe('ADR-0010 : un seul écrivain, orphelins au boot', () => {
  it('exporte la politique de tentatives : 20 × 250 ms', () => {
    assert.equal(WRITE_ATTEMPTS, 20);
    assert.equal(WRITE_RETRY_MS, 250);
  });

  it('écrit report.md de façon atomique et meta.json avec schemaVersion 1', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'izy-os-text-'));
    writeTextAtomic(path.join(dir, 'report.md'), 'a');
    writeTextAtomic(path.join(dir, 'report.md'), 'b');
    assert.equal(readFileSync(path.join(dir, 'report.md'), 'utf8'), 'b');
    assert.deepEqual(readdirSync(dir), ['report.md']);

    const meta = createRun(action, {}, invocation);
    assert.equal(readMeta(meta.id).schemaVersion, 1);
    finishRun(meta.id, { status: 'OK', cause: null }, 'Corps');
    assert.deepEqual(readdirSync(runPath(meta.id)).sort(), ['meta.json', 'report.md', 'transcript.jsonl']);
  });

  it('marque ECHEC un run commencé avant le boot, pid vivant ou absent', () => {
    const alive = createRun(action, {}, invocation);
    updateMeta(alive.id, { pid: process.pid, startedAt: new Date(Date.now() - 60_000).toISOString() });
    const result = markOrphan(alive.id, Date.now(), Date.now());
    assert.equal(result.status, 'ECHEC');
    assert.equal(result.cause, 'worker disparu avant le redémarrage');

    const never = createRun(action, {}, invocation);
    const boot = Date.parse(never.createdAt) + 60_000;
    const late = markOrphan(never.id, Date.parse(never.createdAt) + 1_000, boot);
    assert.equal(late.status, 'ECHEC');
    assert.equal(late.cause, 'worker disparu avant le redémarrage');
  });

  it('ne déduit jamais le boot d’un now injecté', () => {
    // Délai d'action de deux jours : la règle du délai (ADR-0011) ne s'applique pas à un jour près.
    const meta = createRun({ ...action, timeoutMs: 2 * 86_400_000 }, {}, invocation);
    updateMeta(meta.id, { pid: process.pid, startedAt: new Date().toISOString() });
    assert.ok(bootTime() <= Date.now());
    // Un jour plus tard sans boot injecté : le boot réel reste antérieur au run, le pid vivant fait foi.
    assert.equal(markOrphan(meta.id, Date.now() + 86_400_000).status, 'EN_COURS');
  });

  it('marque orphelin un meta.json du schéma M0 sans perdre ses champs', () => {
    const id = '20261013-161741-m0-0000';
    mkdirSync(runPath(id), { recursive: true });
    const m0 = {
      id, actionId: 'm0', provider: 'Test', runner: 'script', params: {}, action, invocation,
      status: 'EN_COURS', cause: null, createdAt: new Date().toISOString(), startedAt: new Date().toISOString(),
      endedAt: null, durationMs: null, exitCode: null, pid: 999_999, childPid: null, costUsd: null,
      sessionId: null, parentRunId: null, champInconnu: 'gardé',
    };
    writeFileSync(runPath(id, 'meta.json'), JSON.stringify(m0));
    const result = markOrphan(id);
    assert.equal(result.status, 'ECHEC');
    assert.equal(result.cause, 'worker disparu sans statut final');
    const disk = JSON.parse(readFileSync(runPath(id, 'meta.json'), 'utf8'));
    assert.equal(disk.champInconnu, 'gardé');
    assert.equal(disk.permissionDenials, null);
    assert.equal(disk.outputs, null);
    assert.ok(existsSync(runPath(id, 'report.md')));
  });

  it('le worker qui trouve son run déjà final sort sans écrire', async () => {
    const meta = createRun(action, {}, invocation);
    finishRun(meta.id, { status: 'ECHEC', cause: 'worker jamais démarré' }, 'Run en échec.');
    const before = statSync(runPath(meta.id, 'meta.json')).mtimeMs;
    const content = readFileSync(runPath(meta.id, 'meta.json'), 'utf8');
    await runWorker(meta.id);
    assert.equal(statSync(runPath(meta.id, 'meta.json')).mtimeMs, before);
    assert.equal(readFileSync(runPath(meta.id, 'meta.json'), 'utf8'), content);
    assert.equal(readMeta(meta.id).pid, null);
  });

  it('normalise un meta.json incomplet, refuse un meta sans champ obligatoire', () => {
    const base = { id: 'x', actionId: 'a', status: 'OK', createdAt: '2026-10-13T14:17:41.969Z' };
    const normalized = normalizeMeta(base)!;
    assert.equal(normalized.schemaVersion, 0);
    assert.equal(normalized.permissionDenials, null);
    assert.equal(normalized.outputs, null);
    assert.equal(normalized.pid, null);
    assert.equal(normalized.startedAt, null);
    assert.deepEqual(normalized.params, {});
    for (const field of ['id', 'actionId', 'status', 'createdAt'] as const) {
      const { [field]: _removed, ...rest } = base;
      assert.equal(normalizeMeta(rest), null, field);
    }
    assert.equal(normalizeMeta({ ...base, status: 'BIEN' }), null);
    assert.equal(normalizeMeta({ ...base, createdAt: 'hier' }), null);
    assert.equal(normalizeMeta('texte'), null);
    assert.equal(normalizeMeta(null), null);
  });

  it('lit et écrit les marques à part, sans jamais lever', () => {
    const meta = createRun(action, {}, invocation);
    assert.deepEqual(readMarks(meta.id), { readAt: null });
    writeFileSync(runPath(meta.id, 'marks.json'), '{ cassé');
    assert.deepEqual(readMarks(meta.id), { readAt: null });
    writeMarks(meta.id, { readAt: '2026-10-15T08:00:00.000Z' });
    assert.deepEqual(readMarks(meta.id), { readAt: '2026-10-15T08:00:00.000Z' });
    assert.deepEqual(readMarks('inexistant'), { readAt: null });
  });
});

describe('ADR-0011 : host, file, règles du délai, premier final gagne', () => {
  const fakeClaude = path.join(import.meta.dirname, 'fixtures', 'fake-claude.mjs');

  /** Variables d'environnement posées le temps d'un test, runs/ neuf pour un décompte isolé. */
  async function withEnv<T>(vars: Record<string, string>, fn: () => Promise<T> | T): Promise<T> {
    const all = { IZY_OS_RUNS_DIR: mkdtempSync(path.join(tmpdir(), 'izy-os-runs-0011-')), ...vars };
    const saved = Object.fromEntries(Object.keys(all).map((name) => [name, process.env[name]]));
    Object.assign(process.env, all);
    try {
      return await fn();
    } finally {
      for (const [name, value] of Object.entries(saved)) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
    }
  }

  const claudeAction = (cwd: string, key: string): ClaudeAction => ({
    id: 'attend', label: 'Attend', runner: 'claude', provider: 'Test', cwd, params: [], timeoutMs: 60_000,
    allowedTools: [], outputs: [], outputRoots: [], prompt: `GO=${key}`, source: { file: 'test', line: 1 },
  });

  /** Run actif tenu par ce process : il occupe une place. */
  const blocker = () => {
    const meta = createRun(action, {}, invocation);
    updateMeta(meta.id, { pid: process.pid, startedAt: new Date().toISOString() });
    return meta.id;
  };

  const rawMeta = (id: string) => readFileSync(runPath(id, 'meta.json'), 'utf8');

  it('createRun écrit host et queuedAt null ; normalizeMeta les garde', () => {
    const meta = createRun(action, {}, invocation);
    assert.equal(readMeta(meta.id).host, hostname());
    assert.equal(readMeta(meta.id).queuedAt, null);
    const normalized = normalizeMeta({ ...readMeta(meta.id), host: 'AUTRE-PC', queuedAt: '2026-10-16T08:00:00.000Z' })!;
    assert.equal(normalized.host, 'AUTRE-PC');
    assert.equal(normalized.queuedAt, '2026-10-16T08:00:00.000Z');
    const legacy = normalizeMeta({ id: 'x', actionId: 'a', status: 'OK', createdAt: '2026-10-13T14:17:41.969Z' })!;
    assert.equal(legacy.host, null);
    assert.equal(legacy.queuedAt, null);
  });

  it('finishRun : durée depuis startedAt, nulle pour un run jamais démarré', () => {
    const started = createRun(action, {}, invocation);
    // Créé il y a une minute, démarré (place obtenue) il y a 5 s : l'attente n'entre pas dans la durée.
    updateMeta(started.id, {
      createdAt: new Date(Date.now() - 60_000).toISOString(), startedAt: new Date(Date.now() - 5_000).toISOString(),
    });
    const final = finishRun(started.id, { status: 'OK', cause: null }, 'Corps');
    assert.equal(final.durationMs, Date.parse(final.endedAt!) - Date.parse(final.startedAt!));
    assert.ok(final.durationMs! >= 5_000 && final.durationMs! < 30_000, String(final.durationMs));

    const never = createRun(action, {}, invocation);
    const stopped = finishRun(never.id, { status: 'ARRETE', cause: 'en file' }, 'Corps');
    assert.equal(stopped.durationMs, null);
    assert.match(readFileSync(runPath(never.id, 'report.md'), 'utf8'), /^duree: null$/m);
  });

  it('markOrphan : un run d’une autre machine n’est jamais jugé ; sans host, il est local', () => {
    const foreign = createRun(action, {}, invocation);
    updateMeta(foreign.id, { host: 'AUTRE-PC', pid: 999_999, startedAt: new Date(Date.now() - 86_400_000).toISOString() });
    assert.equal(markOrphan(foreign.id).status, 'EN_COURS');
    assert.equal(markOrphan(foreign.id, Date.now(), Date.now()).status, 'EN_COURS', 'pas même la règle du boot');
    // Comparaison sans casse : le même nom en majuscules est local.
    const sameHost = createRun(action, {}, invocation);
    updateMeta(sameHost.id, { host: hostname().toUpperCase(), pid: 999_999 });
    assert.equal(markOrphan(sameHost.id).cause, 'worker disparu sans statut final');

    const legacy = createRun(action, {}, invocation);
    const { host: _host, ...withoutHost } = { ...readMeta(legacy.id), pid: 999_999 };
    writeFileSync(runPath(legacy.id, 'meta.json'), JSON.stringify(withoutHost));
    const judged = markOrphan(legacy.id);
    assert.equal(judged.status, 'ECHEC');
    assert.equal(judged.cause, 'worker disparu sans statut final');
  });

  it('markOrphan : démarré depuis plus que timeoutMs + 2 min → ECHEC même pid vivant ; timeoutMs nul → pas de règle', () => {
    const late = createRun(action, {}, invocation);
    const startedAt = Date.now() - action.timeoutMs - 120_000;
    updateMeta(late.id, { pid: process.pid, startedAt: new Date(startedAt).toISOString() });
    assert.equal(markOrphan(late.id, startedAt + action.timeoutMs + 120_000, 0).status, 'EN_COURS', 'à la borne');
    const judged = markOrphan(late.id, startedAt + action.timeoutMs + 120_001, 0);
    assert.equal(judged.status, 'ECHEC');
    assert.equal(judged.cause, 'worker sans nouvelles au-delà du délai');
    assert.equal(judged.durationMs, Date.parse(judged.endedAt!) - startedAt);

    const unbounded = createRun({ ...action, timeoutMs: 0 }, {}, invocation);
    updateMeta(unbounded.id, { pid: process.pid, startedAt: new Date(Date.now() - 86_400_000).toISOString() });
    assert.equal(markOrphan(unbounded.id, Date.now(), 0).status, 'EN_COURS');
  });

  it('markOrphan : en file au-delà de attente maximale + 2 min → ECHEC même pid vivant (pid réutilisé)', () => {
    const waiting = createRun(action, {}, invocation);
    updateMeta(waiting.id, { pid: process.pid, queuedAt: new Date().toISOString() });
    const created = Date.parse(waiting.createdAt);
    assert.equal(markOrphan(waiting.id, created + 1_000 + 120_000, 0, { queueMaxWaitMs: 1_000 }).status, 'EN_COURS');
    const judged = markOrphan(waiting.id, created + 1_000 + 120_001, 0, { queueMaxWaitMs: 1_000 });
    assert.equal(judged.status, 'ECHEC');
    assert.equal(judged.cause, 'worker sans nouvelles en file au-delà du délai');
    assert.equal(judged.durationMs, null);
  });

  it('markOrphan : ordre des règles — boot avant délai, délai avant pid', () => {
    const beforeBoot = createRun(action, {}, invocation);
    updateMeta(beforeBoot.id, { pid: process.pid, startedAt: new Date(Date.now() - 86_400_000).toISOString() });
    assert.equal(markOrphan(beforeBoot.id, Date.now(), Date.now()).cause, 'worker disparu avant le redémarrage');

    const lateAndDead = createRun(action, {}, invocation);
    updateMeta(lateAndDead.id, { pid: 999_999, startedAt: new Date(Date.now() - 86_400_000).toISOString() });
    assert.equal(markOrphan(lateAndDead.id, Date.now(), 0).cause, 'worker sans nouvelles au-delà du délai');
  });

  it('worker : place libre → startedAt sans queuedAt, durée depuis startedAt', async () => {
    const go = mkdtempSync(path.join(tmpdir(), 'izy-os-go-'));
    writeFileSync(path.join(go, 'go-libre'), '');
    await withEnv({ IZY_OS_CLAUDE: fakeClaude, FAKE_CLAUDE_SCENARIO: 'attend-go', FAKE_CLAUDE_GO: go, IZY_OS_MAX_RUNS: '1' }, async () => {
      const meta = createRun(claudeAction(go, 'libre'), {}, invocation);
      await runWorker(meta.id);
      const final = readMeta(meta.id);
      assert.equal(final.status, 'OK');
      assert.equal(final.queuedAt, null);
      assert.ok(final.startedAt);
      assert.equal(final.durationMs, Date.parse(final.endedAt!) - Date.parse(final.startedAt));
    });
  });

  it('worker : attente expirée → TIMEOUT écrit par son worker, sans runner, durée nulle', async () => {
    await withEnv({ IZY_OS_MAX_RUNS: '1', IZY_OS_QUEUE_POLL_MS: '50', IZY_OS_QUEUE_MAX_WAIT_MS: '300' }, async () => {
      const busy = blocker();
      const meta = createRun(action, {}, invocation);
      await runWorker(meta.id);
      const final = readMeta(meta.id);
      assert.equal(final.status, 'TIMEOUT');
      assert.match(final.cause!, /^attente en file au-delà de /);
      assert.equal(final.startedAt, null);
      assert.ok(final.queuedAt);
      assert.equal(final.childPid, null);
      assert.equal(final.durationMs, null);
      assert.equal(final.pid, process.pid);
      // Borne basse seulement (issue #32) : l'expiration ne part pas avant l'attente maximale, comptée depuis createdAt.
      assert.ok(Date.parse(final.endedAt!) - Date.parse(final.createdAt) >= 300, `${final.createdAt} → ${final.endedAt}`);
      finishRun(busy, { status: 'OK', cause: null }, 'Fin du bloqueur.');
    });
  });

  it('worker : run clos par un tiers pendant l’attente → sortie sans rien écrire', async () => {
    await withEnv({ IZY_OS_MAX_RUNS: '1', IZY_OS_QUEUE_POLL_MS: '50' }, async () => {
      const busy = blocker();
      const meta = createRun(action, {}, invocation);
      const worker = runWorker(meta.id);
      await waitUntil(() => readMeta(meta.id).queuedAt != null, { what: 'queuedAt' });
      finishRun(meta.id, { status: 'ECHEC', cause: 'clos par un tiers' }, 'Clos.');
      const metaBefore = rawMeta(meta.id);
      const reportBefore = readFileSync(runPath(meta.id, 'report.md'), 'utf8');
      await worker;
      assert.equal(rawMeta(meta.id), metaBefore);
      assert.equal(readFileSync(runPath(meta.id, 'report.md'), 'utf8'), reportBefore);
      assert.equal(readMeta(meta.id).startedAt, null);
      finishRun(busy, { status: 'OK', cause: null }, 'Fin du bloqueur.');
    });
  });

  it('worker : run clos par un tiers pendant l’exécution → issue non écrite, notée au transcript', async () => {
    const go = mkdtempSync(path.join(tmpdir(), 'izy-os-go-'));
    await withEnv({ IZY_OS_CLAUDE: fakeClaude, FAKE_CLAUDE_SCENARIO: 'attend-go', FAKE_CLAUDE_GO: go }, async () => {
      const meta = createRun(claudeAction(go, 'clos'), {}, invocation);
      const worker = runWorker(meta.id);
      await waitUntil(() => existsSync(path.join(go, 'pid-clos')) && readMeta(meta.id).childPid !== null, { what: 'runner lancé' });
      finishRun(meta.id, { status: 'ECHEC', cause: 'clos par un tiers' }, 'Clos.');
      const metaBefore = rawMeta(meta.id);
      const reportBefore = readFileSync(runPath(meta.id, 'report.md'), 'utf8');
      writeFileSync(path.join(go, 'go-clos'), '');
      await worker;
      assert.equal(rawMeta(meta.id), metaBefore, 'meta.json inchangé (sessionId compris)');
      assert.equal(readFileSync(runPath(meta.id, 'report.md'), 'utf8'), reportBefore);
      assert.match(readFileSync(runPath(meta.id, 'transcript.jsonl'), 'utf8'), /run déjà clos \(ECHEC — clos par un tiers\) : issue du worker non écrite/);
      const childPid = Number(readFileSync(path.join(go, 'pid-clos'), 'utf8'));
      await waitUntil(() => !isAlive(childPid), { what: 'faux claude terminé' });
    });
  });
});
