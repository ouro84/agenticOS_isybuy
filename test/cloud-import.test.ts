// Runs rapatriés du cloud (#7, ADR-0056, R196 à R198) : `agenticos run <action> --depot | --passage`. De bout en bout par
// le CLI réel, dossiers de runs, d'état et de verrou temporaires, `AGENTICOS_CONFIG` temporaire, faux claude qui ne doit
// jamais être lancé (un import ne fait tourner aucun agent). Jamais les dossiers du poste.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { parseCloudRef, readDepot } from '../src/cloud/depot.ts';
import { cloudKey, readRunCloud } from '../src/cloud/run-cloud.ts';
import { linkDuplicateKey } from '../src/runs/queue.ts';
import { newRunId } from '../src/runs/store.ts';

const root = path.join(import.meta.dirname, '..');
const cli = path.join(root, 'src', 'cli.ts');
const fakeClaude = path.join(import.meta.dirname, 'fixtures', 'fake-claude.mjs');
const TOOLS = '[mcp__claude_ai_Notion__notion-search]';
const PACK = { construitLe: '2026-12-03T15:00:00.000Z', sha256: 'a'.repeat(64) };

let scratch: string;
let registryFile: string;
let seq = 0;

interface Ctx { runsDir: string; stateDir: string; lockDir: string; out: string; config: string; rid: string }

function newCtx(): Ctx {
  const dir = path.join(scratch, `t${++seq}`);
  const ctx: Ctx = {
    runsDir: path.join(dir, 'runs'), stateDir: path.join(dir, 'state'), lockDir: path.join(dir, 'lock'), out: path.join(dir, 'out'),
    config: path.join(dir, 'config.yaml'), rid: newRunId('cloud-rapatrier', new Date(Date.now() - 60_000)),
  };
  for (const d of [ctx.runsDir, ctx.stateDir, ctx.lockDir, ctx.out]) mkdirSync(d, { recursive: true });
  writeFileSync(ctx.config, '{}\n');
  return ctx;
}

function env(ctx: Ctx): NodeJS.ProcessEnv {
  const result: NodeJS.ProcessEnv = {
    ...process.env, AGENTICOS_CONFIG: ctx.config, AGENTICOS_RUNS_DIR: ctx.runsDir, AGENTICOS_STATE_DIR: ctx.stateDir,
    AGENTICOS_LOCK_DIR: ctx.lockDir, AGENTICOS_CLAUDE: fakeClaude, FAKE_CLAUDE_SCENARIO: 'ok',
    FAKE_CLAUDE_ARGS: path.join(ctx.out, 'args.json'), FAKE_CLAUDE_STDIN: path.join(ctx.out, 'stdin.txt'),
  };
  assert.equal(result.AGENTICOS_CLAUDE, fakeClaude, 'jamais de claude réel');
  return result;
}

function run(ctx: Ctx, args: string[]) {
  const result = spawnSync(process.execPath, [cli, 'run', ...args, '--registry', registryFile], { cwd: tmpdir(), encoding: 'utf8', env: env(ctx), timeout: 90_000 });
  return { code: result.status, stdout: result.stdout, stderr: result.stderr, id: /^Run (\S+)/m.exec(result.stdout)?.[1] };
}

/** Départ d'il y a une heure : un dépôt de plus de 30 jours n'est plus rapatrié. */
const RECENT = `${new Date(Date.now() - 3_600_000).toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`;
const docId = (action = 'collecte', stamp = RECENT) => `${action}--${stamp}`;
const depot = (overrides: Record<string, unknown> = {}) => ({
  schemaVersion: 1, action: 'collecte', debut: '2026-12-04T05:30:00Z', depose: '2026-12-04T05:31:12Z', paquet: PACK,
  cr: 'STATUT: OK — 3 sujets lus\nRESUME: Trois sujets à jour.\n\nCorps du compte rendu.', ...overrides,
});

/** Dépôt posé comme `ArtifactData list` le ferait : `<rapatriement>/depots/<id>.json`, objet de données seul. */
function putDepot(ctx: Ctx, id: string, data: unknown) {
  const dir = path.join(ctx.runsDir, ctx.rid, 'depots');
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, `${id}.json`), typeof data === 'string' ? data : JSON.stringify(data, null, 2));
}

function putPassage(ctx: Ctx, session: string, data: unknown) {
  const dir = path.join(ctx.runsDir, ctx.rid, 'passages');
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, `${session}.json`), JSON.stringify(data));
}

const imported = (ctx: Ctx) => readdirSync(ctx.runsDir).filter((name) => name !== ctx.rid);
const metaOf = (ctx: Ctx, id: string) => JSON.parse(readFileSync(path.join(ctx.runsDir, id, 'meta.json'), 'utf8')) as Record<string, any>;
const reportOf = (ctx: Ctx, id: string) => readFileSync(path.join(ctx.runsDir, id, 'report.md'), 'utf8');

before(() => {
  scratch = mkdtempSync(path.join(tmpdir(), 'agenticos-cloud-import-'));
  registryFile = path.join(scratch, 'actions.yaml');
  writeFileSync(registryFile, [
    'actions:',
    `  - { id: collecte, label: Collecte, runner: claude, mcp: claudeai, cloud: true, model: haiku, prompt: Bonjour., allowedTools: ${TOOLS} }`,
    `  - { id: collecte-avec-defaut, label: Défaut, runner: claude, mcp: claudeai, cloud: true, prompt: "Bonjour {{zone}}.", allowedTools: ${TOOLS}, params: [{ name: zone, type: text, default: nord }] }`,
    '  - { id: ordinaire, label: Ordinaire, runner: claude, prompt: Bonjour. }',
    '',
  ].join('\n'));
});

after(() => rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));

describe('usage : formes refusées avant toute lecture', () => {
  const rid = newRunId('cloud-rapatrier');
  const cases: Array<[string, string[], RegExp]> = [
    ['sans deux-points', ['collecte', '--depot', docId()], /<idRapatriement>:<id>/],
    ['id de rapatriement invalide', ['collecte', '--depot', `../x:${docId()}`], /rapatriement invalide/],
    ['id de dépôt hors motif', ['collecte', '--depot', `${rid}:collecte-20261204`], /id de dépôt invalide/],
    ['dépôt d’une autre action', ['collecte', '--depot', `${rid}:${docId('autre')}`], /n'est pas de l'action collecte/],
    ['session hors motif', ['collecte', '--passage', `${rid}:a b`], /id de session invalide/],
    ['--depot et --passage', ['collecte', '--depot', `${rid}:${docId()}`, '--passage', `${rid}:session_abcdef`], /une seule fois/],
    ['avec --modele', ['collecte', '--depot', `${rid}:${docId()}`, '--modele', 'opus'], /exclut --modele/],
    ['avec un paramètre', ['collecte', '--depot', `${rid}:${docId()}`, '--zone', 'sud'], /exclut --zone/],
    ['avec --replay-of', ['collecte', '--depot', `${rid}:${docId()}`, '--replay-of', rid], /exclut --replay-of/],
    ['avec --declencheur', ['collecte', '--passage', `${rid}:session_abcdef`, '--declencheur', 's', '--evenement', 'k'], /exclut --declencheur/],
  ];
  for (const [name, args, message] of cases) {
    it(`${name} : code 2, aucun run`, () => {
      const ctx = newCtx();
      const result = run(ctx, args);
      assert.equal(result.code, 2, result.stderr);
      assert.match(result.stderr, message);
      assert.deepEqual(readdirSync(ctx.runsDir), []);
    });
  }
});

describe('refus : action ou dépôt', () => {
  it('action sans cloud: true : code 2', () => {
    const ctx = newCtx();
    putDepot(ctx, docId('ordinaire'), depot({ action: 'ordinaire' }));
    const result = run(ctx, ['ordinaire', '--depot', `${ctx.rid}:${docId('ordinaire')}`]);
    assert.equal(result.code, 2);
    assert.match(result.stderr, /n'est pas une action cloud: true/);
    assert.deepEqual(imported(ctx), []);
  });

  const bad: Array<[string, unknown, RegExp]> = [
    ['JSON invalide', '{pas du json', /illisible/],
    ['action différente', depot({ action: 'autre' }), /action "autre"/],
    ['cr vide', depot({ cr: '  ' }), /cr absent ou vide/],
    ['cr au-delà de 256 Ko', depot({ cr: `STATUT: OK\n${'x'.repeat(256 * 1024)}` }), /256 Ko/],
    ['paquet absent', depot({ paquet: undefined }), /paquet/],
    ['sha256 hors forme', depot({ paquet: { ...PACK, sha256: 'xyz' } }), /paquet/],
    ['debut hors forme', depot({ debut: 'hier' }), /debut/],
    ['schemaVersion inconnu', depot({ schemaVersion: 2 }), /schemaVersion/],
  ];
  for (const [name, data, message] of bad) {
    it(`${name} : code 2, aucun run`, () => {
      const ctx = newCtx();
      putDepot(ctx, docId(), data);
      const result = run(ctx, ['collecte', '--depot', `${ctx.rid}:${docId()}`]);
      assert.equal(result.code, 2, result.stderr);
      assert.match(result.stderr, /^Rapatriement refusé : /m);
      assert.match(result.stderr, message);
      assert.deepEqual(imported(ctx), []);
    });
  }

  it('dépôt de plus de 30 jours : code 2, sans lecture', () => {
    const ctx = newCtx();
    const old = docId('collecte', '20261001T053000Z');
    putDepot(ctx, old, depot({ debut: '2026-10-01T05:30:00Z' }));
    const result = run(ctx, ['collecte', '--depot', `${ctx.rid}:${old}`]);
    assert.equal(result.code, 2);
    assert.match(result.stderr, /plus de 30 jours/);
  });

  it('dépôt sans paquet : rapatrié, consigne non relue', () => {
    const ctx = newCtx();
    putDepot(ctx, docId(), depot({ paquet: null, cr: 'STATUT: PANNE — paquet introuvable sur OneDrive' }));
    const result = run(ctx, ['collecte', '--depot', `${ctx.rid}:${docId()}`]);
    assert.equal(result.code, 3, result.stderr);
    assert.equal(metaOf(ctx, result.id!).cloud.paquet, null);
  });

  it('dépôt introuvable : code 2', () => {
    const ctx = newCtx();
    const result = run(ctx, ['collecte', '--depot', `${ctx.rid}:${docId()}`]);
    assert.equal(result.code, 2);
    assert.match(result.stderr, /introuvable dans le run/);
  });
});

describe('import d’un dépôt', () => {
  it('run ordinaire sans agent : verdict, résumé, rapport, cloud, copie du dépôt', () => {
    const ctx = newCtx();
    putDepot(ctx, docId(), depot());
    const result = run(ctx, ['collecte', '--depot', `${ctx.rid}:${docId()}`]);
    assert.equal(result.code, 0, `${result.stdout}\n${result.stderr}`);
    const meta = metaOf(ctx, result.id!);
    assert.equal(meta.status, 'OK');
    assert.equal(meta.cause, '3 sujets lus');
    assert.equal(meta.resume, 'Trois sujets à jour.');
    assert.deepEqual(meta.cloud, { depot: docId(), debut: '2026-12-04T05:30:00Z', depose: '2026-12-04T05:31:12Z', paquet: PACK, rapatrieDe: ctx.rid });
    assert.equal(meta.costUsd, null);
    assert.equal(meta.sessionId, null);
    assert.equal(meta.action.model, 'haiku');
    assert.match(reportOf(ctx, result.id!), /Corps du compte rendu\./);
    assert.deepEqual(JSON.parse(readFileSync(path.join(ctx.runsDir, result.id!, 'depot.json'), 'utf8')), depot());
    assert.equal(existsSync(path.join(ctx.out, 'args.json')), false, 'aucun claude lancé');
  });

  it('blocs lus comme pour un run local : questions', () => {
    const ctx = newCtx();
    const cr = 'STATUT: A_REPONDRE — une question\n\n```questions\n[{"id":"q1","question":"Garder ?","type":"libre"}]\n```\n';
    putDepot(ctx, docId(), depot({ cr }));
    const result = run(ctx, ['collecte', '--depot', `${ctx.rid}:${docId()}`]);
    assert.equal(result.code, 3);
    const meta = metaOf(ctx, result.id!);
    assert.equal(meta.status, 'A_REPONDRE');
    assert.equal(meta.questions.length, 1);
    assert.equal(meta.questions[0].id, 'q1');
  });

  it('ligne STATUT absente : INCONNU', () => {
    const ctx = newCtx();
    putDepot(ctx, docId(), depot({ cr: 'Pas de statut ici.' }));
    const result = run(ctx, ['collecte', '--depot', `${ctx.rid}:${docId()}`]);
    assert.equal(metaOf(ctx, result.id!).status, 'INCONNU');
  });

  it('paramètres : leurs défauts, comme le paquet', () => {
    const ctx = newCtx();
    const id = docId('collecte-avec-defaut');
    putDepot(ctx, id, depot({ action: 'collecte-avec-defaut' }));
    const result = run(ctx, ['collecte-avec-defaut', '--depot', `${ctx.rid}:${id}`]);
    assert.equal(result.code, 0, result.stderr);
    assert.deepEqual(metaOf(ctx, result.id!).params, { zone: 'nord' });
  });

  it('un dépôt ne donne qu’un run : code 4 « Doublon », même après la fin du premier', () => {
    const ctx = newCtx();
    putDepot(ctx, docId(), depot());
    const first = run(ctx, ['collecte', '--depot', `${ctx.rid}:${docId()}`]);
    assert.equal(first.code, 0, first.stderr);
    const second = run(ctx, ['collecte', '--depot', `${ctx.rid}:${docId()}`]);
    assert.equal(second.code, 4, second.stderr);
    assert.match(second.stdout, new RegExp(`^Doublon ${first.id}$`, 'm'));
    assert.match(second.stderr, /déjà rapatrié/);
    assert.equal(imported(ctx).length, 1);
    // Un autre dépôt de la même action passe.
    putDepot(ctx, docId('collecte', '20261205T053000Z'), depot());
    assert.equal(run(ctx, ['collecte', '--depot', `${ctx.rid}:${docId('collecte', '20261205T053000Z')}`]).code, 0);
  });

  it('meta.json illisible dans runs/ : code 5, rien ne part', () => {
    const ctx = newCtx();
    putDepot(ctx, docId(), depot());
    const other = newRunId('collecte', new Date(Date.now() - 3_600_000));
    mkdirSync(path.join(ctx.runsDir, other));
    writeFileSync(path.join(ctx.runsDir, other, 'meta.json'), '{tronqué');
    const result = run(ctx, ['collecte', '--depot', `${ctx.rid}:${docId()}`]);
    assert.equal(result.code, 5, result.stderr);
    assert.match(result.stderr, /remis à plus tard/);
  });

  it('un run sans --depot ni --passage n’a aucune clé cloud', () => {
    const ctx = newCtx();
    const result = run(ctx, ['ordinaire']);
    assert.equal(result.code, 0, result.stderr);
    assert.equal(Object.hasOwn(metaOf(ctx, result.id!), 'cloud'), false);
  });
});

describe('passage sans dépôt', () => {
  it('PANNE « dépôt absent », message final du passage dans le rapport', () => {
    const ctx = newCtx();
    putPassage(ctx, 'session_01Abcdef', { schemaVersion: 1, action: 'collecte', session: 'session_01Abcdef', creeLe: '2026-12-04T05:30:00Z', message: 'Paquet introuvable sur OneDrive.' });
    const result = run(ctx, ['collecte', '--passage', `${ctx.rid}:session_01Abcdef`]);
    assert.equal(result.code, 3, result.stderr);
    const meta = metaOf(ctx, result.id!);
    assert.equal(meta.status, 'PANNE');
    assert.equal(meta.cause, 'dépôt absent');
    assert.deepEqual(meta.cloud, { passage: 'session_01Abcdef', debut: '2026-12-04T05:30:00Z', depose: null, paquet: null, rapatrieDe: ctx.rid });
    assert.match(reportOf(ctx, result.id!), /Paquet introuvable sur OneDrive\./);
    assert.equal(run(ctx, ['collecte', '--passage', `${ctx.rid}:session_01Abcdef`]).code, 4);
  });

  it('dépôt écarté : PANNE « dépôt écarté » avec le motif, une seule fois', () => {
    const ctx = newCtx();
    const doc = docId('collecte', '20261204T063000Z');
    putPassage(ctx, doc, { schemaVersion: 1, action: 'collecte', session: doc, creeLe: '2026-12-04T06:30:00.000Z', message: 'x', motif: 'dépôt : cr absent ou vide' });
    const result = run(ctx, ['collecte', '--passage', `${ctx.rid}:${doc}`]);
    assert.equal(result.code, 3, result.stderr);
    const meta = metaOf(ctx, result.id!);
    assert.equal(meta.cause, 'dépôt écarté');
    assert.match(reportOf(ctx, result.id!), /cr absent ou vide/);
    assert.equal(run(ctx, ['collecte', '--passage', `${ctx.rid}:${doc}`]).code, 4);
  });

  it('passage d’une autre session : code 2', () => {
    const ctx = newCtx();
    putPassage(ctx, 'session_01Abcdef', { schemaVersion: 1, action: 'collecte', session: 'session_autre1', creeLe: '2026-12-04T05:30:00Z', message: '' });
    const result = run(ctx, ['collecte', '--passage', `${ctx.rid}:session_01Abcdef`]);
    assert.equal(result.code, 2);
    assert.match(result.stderr, /autre session/);
  });
});

describe('cloud preparer', () => {
  it('action sans cloud: true : code 2, aucun fichier', () => {
    const ctx = newCtx();
    const result = spawnSync(process.execPath, [cli, 'cloud', 'preparer', 'ordinaire', '--horaire', '30 7 * * 1-5', '--registry', registryFile], {
      cwd: tmpdir(), encoding: 'utf8', env: env(ctx), timeout: 60_000,
    });
    assert.equal(result.status, 2, result.stderr);
    assert.match(result.stderr, /n'est pas une action cloud: true/);
  });
});

describe('formes relues', () => {
  it('parseCloudRef : id de rapatriement avant le dernier deux-points', () => {
    assert.deepEqual(parseCloudRef(`20261204-073000-cloud-rapatrier-ab12:${docId()}`, 'depot'), { runId: '20261204-073000-cloud-rapatrier-ab12', ref: docId() });
    assert.equal(typeof parseCloudRef(':x', 'passage'), 'string');
  });

  it('readRunCloud : forme stricte, un seul de depot et passage', () => {
    const ok = { depot: docId(), debut: '2026-12-04T05:30:00Z', depose: '2026-12-04T05:31:12Z', paquet: PACK, rapatrieDe: 'r1' };
    assert.deepEqual(readRunCloud(ok), ok);
    assert.equal(readRunCloud({ ...ok, passage: 'session_01Abcdef' }), null);
    assert.equal(readRunCloud({ ...ok, depot: '../x' }), null);
    assert.equal(readRunCloud({ ...ok, rapatrieDe: '../r1' }), null);
    assert.deepEqual(readRunCloud({ ...ok, paquet: null }), { ...ok, paquet: null }, 'paquet introuvable au passage');
    assert.equal(readRunCloud({ ...ok, depose: null }), null, 'un dépôt a sa date de dépôt');
    assert.deepEqual(readRunCloud({ passage: 'session_01Abcdef', debut: null, depose: null, paquet: null, rapatrieDe: 'r1' }), { passage: 'session_01Abcdef', debut: null, depose: null, paquet: null, rapatrieDe: 'r1' });
    assert.equal(readRunCloud('x'), null);
  });

  it('clé de doublon : celle du dépôt, jamais les paramètres', () => {
    const base = { actionId: 'collecte', params: {}, parentRunId: null };
    const cloud = { depot: docId(), debut: null, depose: null, paquet: null, rapatrieDe: 'r1' };
    assert.equal(linkDuplicateKey({ ...base, cloud }), `cloud:${cloudKey(cloud)}`);
    assert.notEqual(linkDuplicateKey(base), linkDuplicateKey({ ...base, cloud }));
  });

  it('readDepot ignore les clés en plus mais n’en garde aucune', () => {
    const read = readDepot({ ...depot(), entrees: [], statut: 'OK' }, 'collecte');
    assert.notEqual(typeof read, 'string');
    assert.deepEqual(Object.keys(read as object).sort(), ['action', 'cr', 'debut', 'depose', 'paquet', 'schemaVersion']);
  });
});
