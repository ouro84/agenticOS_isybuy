// Tests de garde de #45 (ADR-0050) : `agenticos run <action> --declencheur <source> --evenement <clé>`. De bout en bout par
// le CLI réel et le faux claude (AGENTICOS_CLAUDE), dossiers de runs, d'état et de verrou temporaires, `AGENTICOS_CONFIG`
// temporaire pour le plafond. Jamais de claude réel, jamais les dossiers du poste.

import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { newRunId } from '../src/runs/store.ts';
import { waitRunFinal } from './helpers/wait.ts';

const root = path.join(import.meta.dirname, '..');
const cli = path.join(root, 'src', 'cli.ts');
const fakeClaude = path.join(import.meta.dirname, 'fixtures', 'fake-claude.mjs');
const fingerprintFile = (name: string) => readFileSync(path.join(import.meta.dirname, 'fixtures', 'm5', name), 'utf8').replace(/\r\n/g, '\n');
const same = (text: string) => text.replace(/\r\n/g, '\n');
const ACTIONS = ['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8'];

let scratch: string;
let registryFile: string;
let seq = 0;
const launched: Array<{ runsDir: string; id: string }> = [];

interface Ctx { runsDir: string; stateDir: string; lockDir: string; out: string; config: string }

/** Un poste neuf par test : dossiers de runs, d'état et de verrou propres, plafond de la configuration. */
function newCtx(cap?: number): Ctx {
  const dir = path.join(scratch, `t${++seq}`);
  const ctx: Ctx = {
    runsDir: path.join(dir, 'runs'), stateDir: path.join(dir, 'state'), lockDir: path.join(dir, 'lock'), out: path.join(dir, 'out'),
    config: path.join(dir, 'config.yaml'),
  };
  for (const d of [ctx.runsDir, ctx.stateDir, ctx.lockDir, ctx.out]) mkdirSync(d, { recursive: true });
  writeFileSync(ctx.config, cap === undefined ? '{}\n' : `autoRunsPerDay: ${cap}\n`);
  return ctx;
}

function env(ctx: Ctx, scenario = 'ok'): NodeJS.ProcessEnv {
  const out = (name: string) => path.join(ctx.out, name);
  const result: NodeJS.ProcessEnv = {
    ...process.env, AGENTICOS_CONFIG: ctx.config, AGENTICOS_RUNS_DIR: ctx.runsDir, AGENTICOS_STATE_DIR: ctx.stateDir,
    AGENTICOS_LOCK_DIR: ctx.lockDir, AGENTICOS_CLAUDE: fakeClaude, FAKE_CLAUDE_SCENARIO: scenario,
    FAKE_CLAUDE_ARGS: out('args.json'), FAKE_CLAUDE_STDIN: out('stdin.txt'), FAKE_CLAUDE_SYSPROMPT: out('sysprompt.md'),
  };
  assert.equal(result.AGENTICOS_CLAUDE, fakeClaude, 'jamais de claude réel');
  return result;
}

function run(ctx: Ctx, args: string[], scenario = 'ok') {
  const result = spawnSync(process.execPath, [cli, 'run', ...args, '--registry', registryFile], { cwd: tmpdir(), encoding: 'utf8', env: env(ctx, scenario), timeout: 90_000 });
  const id = /^Run (\S+)/m.exec(result.stdout)?.[1];
  if (id) launched.push({ runsDir: ctx.runsDir, id });
  return { code: result.status, stdout: result.stdout, stderr: result.stderr, id };
}

const trigger = (action: string, key: string, source = 'sonde-jira') => [action, '--declencheur', source, '--evenement', key];
const runDirs = (ctx: Ctx) => readdirSync(ctx.runsDir);
const metaOf = (ctx: Ctx, id: string) => JSON.parse(readFileSync(path.join(ctx.runsDir, id, 'meta.json'), 'utf8')) as Record<string, any>;
const recorded = (ctx: Ctx, name: string) => readFileSync(path.join(ctx.out, name), 'utf8');
const pause = (ctx: Ctx, active: boolean) => writeFileSync(path.join(ctx.stateDir, 'autonomie.json'), JSON.stringify({ schemaVersion: 1, pause: { active, at: '2026-12-02T08:00:00.000Z' }, actions: {} }));

before(() => {
  scratch = mkdtempSync(path.join(tmpdir(), 'agenticos-declencheur-'));
  registryFile = path.join(scratch, 'actions.yaml');
  writeFileSync(registryFile, [
    'actions:',
    ...ACTIONS.map((id) => `  - { id: ${id}, label: ${id}, runner: claude, prompt: Bonjour. }`),
    '  - { id: avec-param, label: Avec param, runner: claude, prompt: "Bonjour {{besoin}}.", params: [{ name: besoin, type: text, required: true }] }',
    '  - { id: ordinaire, label: Ordinaire, runner: claude, prompt: Bonjour. }',
    '  - { id: skill-ordinaire, label: Skill ordinaire, runner: claude, skill: product-spec }',
    '',
  ].join('\n'));
});

after(async () => {
  // Chaque run lancé finit (faux claude) : on attend leur fin avant de supprimer les dossiers.
  for (const { runsDir, id } of launched) {
    try {
      await waitRunFinal(runsDir, id, { ceilingMs: 20_000 });
    } catch {
      // run déjà nettoyé ou jamais écrit
    }
  }
  rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

describe('usage : options couplées et validées avant tout', () => {
  const cases: Array<[string, string[], RegExp]> = [
    ['--declencheur sans --evenement', ['a1', '--declencheur', 'sonde-jira'], /--declencheur.*--evenement|--evenement.*--declencheur/],
    ['--evenement sans --declencheur', ['a1', '--evenement', 'jira:IDT-1'], /--declencheur.*--evenement|--evenement.*--declencheur/],
    ['source invalide', ['a1', '--declencheur', 'Sonde Jira', '--evenement', 'k1'], /--declencheur/],
    ['clé invalide', ['a1', '--declencheur', 'sonde', '--evenement', 'a b'], /--evenement/],
    ['clé avec saut de ligne final', ['a1', '--declencheur', 'sonde', '--evenement', 'k1\n'], /--evenement/],
    ['--replay-of', ['a1', '--declencheur', 'sonde', '--evenement', 'k1', '--replay-of', '20261202-100000-a1-aaaa'], /--replay-of/],
    ['--questions-from', ['a1', '--declencheur', 'sonde', '--evenement', 'k1', '--questions-from', '20261202-100000-a1-aaaa', '--expect', 'a'.repeat(64)], /--questions-from/],
    ['--declencheur donné deux fois', ['a1', '--declencheur', 'sonde', '--declencheur', 'autre', '--evenement', 'k1'], /deux fois/],
    ['--evenement donné deux fois', ['a1', '--declencheur', 'sonde', '--evenement', 'k1', '--evenement', 'k2'], /deux fois/],
  ];
  for (const [name, args, message] of cases) {
    it(`${name} : code 2, aucun run`, () => {
      const ctx = newCtx();
      const result = run(ctx, args);
      assert.equal(result.code, 2, result.stderr);
      assert.match(result.stderr, message);
      assert.deepEqual(runDirs(ctx), []);
    });
  }

  it('--sujet, --modele et --piece restent permis : la validation ne les refuse pas', () => {
    const ctx = newCtx();
    const result = run(ctx, [...trigger('a1', 'k1'), '--modele', 'haiku', '--detach']);
    assert.equal(result.code, 0, result.stderr);
    assert.equal(metaOf(ctx, result.id!).modelChoice, 'haiku');
  });
});

describe('le départ : trace et isolation', () => {
  it('écrit declencheur { source, cle, at, rang } dans meta.json, une fois', () => {
    const ctx = newCtx();
    const before = Date.now();
    const result = run(ctx, [...trigger('a1', 'jira:IDT-123:recette'), '--detach']);
    assert.equal(result.code, 0, result.stderr);
    const meta = metaOf(ctx, result.id!);
    assert.deepEqual(Object.keys(meta.declencheur).sort(), ['at', 'cle', 'rang', 'source']);
    assert.equal(meta.declencheur.source, 'sonde-jira');
    assert.equal(meta.declencheur.cle, 'jira:IDT-123:recette');
    assert.equal(meta.declencheur.rang, 1);
    assert.ok(Date.parse(meta.declencheur.at) >= before - 1000);
  });

  it('le rang compte les départs du jour : 1, 2, 3', async () => {
    const ctx = newCtx(5);
    const ranks: number[] = [];
    for (const [action, key] of [['a1', 'k1'], ['a2', 'k2'], ['a3', 'k3']]) {
      const result = run(ctx, [...trigger(action!, key!), '--detach']);
      assert.equal(result.code, 0, result.stderr);
      ranks.push(metaOf(ctx, result.id!).declencheur.rang);
    }
    assert.deepEqual(ranks, [1, 2, 3]);
  });

  it('ni la source ni la clé dans les arguments de claude, la consigne ni system-prompt.md : consigne et prompt système identiques aux empreintes m5', async () => {
    const ctx = newCtx();
    const key = 'jira:IDT-9999:recette-secrete';
    const plain = run(ctx, trigger('ordinaire', key, 'sonde-secrete'));
    assert.equal(plain.code, 0, plain.stderr + plain.stdout);
    const args = recorded(ctx, 'args.json');
    const stdin = recorded(ctx, 'stdin.txt');
    for (const text of [args, stdin]) {
      assert.ok(!text.includes('sonde-secrete'), 'source absente');
      assert.ok(!text.includes('IDT-9999'), 'clé absente');
    }
    assert.equal(same(stdin), fingerprintFile('ordinaire.stdin.txt'));
    const skill = run(ctx, trigger('skill-ordinaire', 'jira:IDT-9998:autre', 'sonde-secrete'));
    assert.equal(skill.code, 0, skill.stderr + skill.stdout);
    assert.equal(same(recorded(ctx, 'stdin.txt')), fingerprintFile('skill-ordinaire.stdin.txt'));
    const prompt = readFileSync(path.join(ctx.runsDir, skill.id!, 'system-prompt.md'), 'utf8');
    assert.equal(same(prompt), fingerprintFile('skill-ordinaire.system-prompt.md'));
    assert.ok(!recorded(ctx, 'args.json').includes('sonde-secrete'));
    assert.ok(!recorded(ctx, 'args.json').includes('IDT-9998'));
  });

  it('sans --declencheur : meta.json sans clé declencheur, consigne et prompt système identiques aux empreintes m5', () => {
    const ctx = newCtx();
    const ordinary = run(ctx, ['ordinaire']);
    assert.equal(ordinary.code, 0, ordinary.stderr);
    assert.equal('declencheur' in metaOf(ctx, ordinary.id!), false);
    assert.equal(same(recorded(ctx, 'stdin.txt')), fingerprintFile('ordinaire.stdin.txt'));
    const skill = run(ctx, ['skill-ordinaire']);
    assert.equal(skill.code, 0, skill.stderr);
    assert.equal('declencheur' in metaOf(ctx, skill.id!), false);
    assert.equal(same(recorded(ctx, 'stdin.txt')), fingerprintFile('skill-ordinaire.stdin.txt'));
    assert.equal(same(readFileSync(path.join(ctx.runsDir, skill.id!, 'system-prompt.md'), 'utf8')), fingerprintFile('skill-ordinaire.system-prompt.md'));
  });

  it('sans --declencheur, autonomie.json n’est pas lu : illisible, le run part', () => {
    const ctx = newCtx();
    writeFileSync(path.join(ctx.stateDir, 'autonomie.json'), '{ pas du json');
    const result = run(ctx, ['a1', '--detach']);
    assert.equal(result.code, 0, result.stderr);
    assert.equal('declencheur' in metaOf(ctx, result.id!), false);
  });
});

describe('une clé déjà traitée ne relance rien', () => {
  it('même action, même clé : code 4, « Départ automatique refusé », aucun run de plus', () => {
    const ctx = newCtx();
    const first = run(ctx, trigger('a1', 'jira:IDT-1:recette'));
    assert.equal(first.code, 0, first.stderr);
    const again = run(ctx, trigger('a1', 'jira:IDT-1:recette'));
    assert.equal(again.code, 4);
    assert.match(again.stderr, /^Départ automatique refusé : /m);
    assert.match(again.stderr, new RegExp(first.id!));
    assert.equal(again.stdout.trim(), `Doublon ${first.id}`, 'même forme que l’anti-doublon ADR-0011 : le run qui a consommé la clé');
    assert.equal(again.id, undefined);
    assert.equal(runDirs(ctx).length, 1);
  });

  it('même quand le premier run a fini en ECHEC : la clé reste consommée (code 4)', () => {
    const ctx = newCtx();
    const first = run(ctx, trigger('a1', 'jira:IDT-2:recette'), 'ferme-tot');
    assert.equal(metaOf(ctx, first.id!).status, 'ECHEC');
    const again = run(ctx, trigger('a1', 'jira:IDT-2:recette'));
    assert.equal(again.code, 4, again.stderr);
    assert.equal(runDirs(ctx).length, 1);
  });

  it('même clé, autre action : part', () => {
    const ctx = newCtx();
    assert.equal(run(ctx, trigger('a1', 'jira:IDT-3:recette')).code, 0);
    const other = run(ctx, trigger('a2', 'jira:IDT-3:recette'));
    assert.equal(other.code, 0, other.stderr);
    assert.equal(runDirs(ctx).length, 2);
  });

  it('même action, autre clé : part', () => {
    const ctx = newCtx();
    assert.equal(run(ctx, trigger('a1', 'k1')).code, 0);
    assert.equal(run(ctx, trigger('a1', 'k2')).code, 0);
  });

  it('un run manuel de la même action ne consomme aucune clé', () => {
    const ctx = newCtx();
    assert.equal(run(ctx, ['a1']).code, 0);
    assert.equal(run(ctx, trigger('a1', 'k1')).code, 0);
  });

  it('une clé de plus de 90 jours est libre', () => {
    const ctx = newCtx();
    // Run ancien : id daté de 120 jours, hors de la fenêtre de lecture.
    const oldId = newRunId('a1', new Date(Date.now() - 120 * 86_400_000));
    mkdirSync(path.join(ctx.runsDir, oldId));
    writeFileSync(path.join(ctx.runsDir, oldId, 'meta.json'), JSON.stringify({
      schemaVersion: 1, id: oldId, actionId: 'a1', status: 'OK', createdAt: new Date(Date.now() - 120 * 86_400_000).toISOString(),
      declencheur: { source: 'sonde-jira', cle: 'k-ancienne', at: new Date(Date.now() - 120 * 86_400_000).toISOString(), rang: 1 },
    }));
    assert.equal(run(ctx, trigger('a1', 'k-ancienne')).code, 0);
  });
});

describe('fenêtre de 90 jours : id lu, createdAt hors fenêtre', () => {
  it('id daté à 89 jours (lu) mais createdAt à 91 jours : la clé est libre ; createdAt à 89 jours : doublon', () => {
    const ctx = newCtx();
    const day = 86_400_000;
    const plant = (key: string, idAge: number, createdAge: number) => {
      const id = newRunId('a1', new Date(Date.now() - idAge * day));
      mkdirSync(path.join(ctx.runsDir, id));
      writeFileSync(path.join(ctx.runsDir, id, 'meta.json'), JSON.stringify({
        schemaVersion: 1, id, actionId: 'a1', status: 'OK', createdAt: new Date(Date.now() - createdAge * day).toISOString(),
        declencheur: { source: 'sonde-jira', cle: key, at: new Date(Date.now() - createdAge * day).toISOString(), rang: 1 },
      }));
    };
    plant('k-vieille', 89, 91);
    plant('k-recente', 89, 89);
    assert.equal(run(ctx, trigger('a1', 'k-vieille')).code, 0, 'createdAt hors de la fenêtre de la clé : libre');
    assert.equal(run(ctx, trigger('a1', 'k-recente')).code, 4, 'createdAt dans la fenêtre : déjà traitée');
  });
});

describe('la pause arrête tout départ automatique', () => {
  it('pause active : code 5, aucun run, clé non consommée', () => {
    const ctx = newCtx();
    pause(ctx, true);
    const result = run(ctx, trigger('a1', 'k1'));
    assert.equal(result.code, 5);
    assert.match(result.stderr, /^Départ automatique refusé : .*pause/m);
    assert.deepEqual(runDirs(ctx), []);
    pause(ctx, false);
    assert.equal(run(ctx, trigger('a1', 'k1')).code, 0, 'la clé du refus n’est pas consommée');
  });

  it('autonomie.json illisible : code 5, aucun run', () => {
    const ctx = newCtx();
    writeFileSync(path.join(ctx.stateDir, 'autonomie.json'), '{ pas du json');
    const result = run(ctx, trigger('a1', 'k1'));
    assert.equal(result.code, 5);
    assert.match(result.stderr, /^Départ automatique refusé : .*autonomie\.json/m);
    assert.deepEqual(runDirs(ctx), []);
  });

  it('autonomie.json mal formé (pause non booléenne) : code 5', () => {
    const ctx = newCtx();
    writeFileSync(path.join(ctx.stateDir, 'autonomie.json'), JSON.stringify({ schemaVersion: 1, pause: { active: 'oui', at: 'x' }, actions: {} }));
    assert.equal(run(ctx, trigger('a1', 'k1')).code, 5);
  });

  it('fichier absent : part', () => assert.equal(run(newCtx(), trigger('a1', 'k1')).code, 0));
});

describe('le plafond du jour', () => {
  it('au plafond : code 5, aucun run, clé non consommée ; la clé déjà vue reste un code 4', () => {
    const ctx = newCtx(2);
    assert.equal(run(ctx, trigger('a1', 'k1')).code, 0);
    assert.equal(run(ctx, trigger('a2', 'k2')).code, 0);
    const refused = run(ctx, trigger('a3', 'k3'));
    assert.equal(refused.code, 5);
    assert.match(refused.stderr, /^Départ automatique refusé : .*plafond/m);
    assert.equal(runDirs(ctx).length, 2);
    assert.equal(run(ctx, trigger('a1', 'k1')).code, 4);
  });

  it('plafond 0 : tout départ de déclencheur est refusé', () => {
    const ctx = newCtx(0);
    assert.equal(run(ctx, trigger('a1', 'k1')).code, 5);
    assert.deepEqual(runDirs(ctx), []);
  });

  it('lecture incomplète de runs/ : code 5, aucun run', () => {
    const ctx = newCtx();
    const id = newRunId('a1');
    mkdirSync(path.join(ctx.runsDir, id));
    writeFileSync(path.join(ctx.runsDir, id, 'meta.json'), '{ cassé');
    const result = run(ctx, trigger('a2', 'k1'));
    assert.equal(result.code, 5);
    assert.match(result.stderr, /^Départ automatique refusé : .*meta\.json/m);
    assert.equal(runDirs(ctx).length, 1);
  });

  it('dossier runs/ illisible (c’est un fichier) : code 5, rien ne part', () => {
    const ctx = newCtx();
    rmSync(ctx.runsDir, { recursive: true, force: true });
    writeFileSync(ctx.runsDir, 'pas un dossier');
    const result = run(ctx, trigger('a1', 'k1'));
    assert.equal(result.code, 5, result.stderr);
    assert.match(result.stderr, /^Départ automatique refusé : .*runs\/ illisible/m);
    assert.equal(result.id, undefined);
  });

  it('un run manuel n’est jamais compté ni bloqué : plafond atteint et pause active, il part et n’entre pas dans le compte', () => {
    const ctx = newCtx(1);
    assert.equal(run(ctx, trigger('a1', 'k1')).code, 0);
    assert.equal(run(ctx, trigger('a2', 'k2')).code, 5, 'plafond atteint');
    pause(ctx, true);
    const manual = run(ctx, ['a3']);
    assert.equal(manual.code, 0, manual.stderr);
    assert.equal('declencheur' in metaOf(ctx, manual.id!), false);
    // Rejouer est un clic d'Arnaud : jamais bloqué, jamais compté non plus.
    const replay = run(ctx, ['a3', '--replay-of', manual.id!]);
    assert.equal(replay.code, 0, replay.stderr);
    assert.equal('declencheur' in metaOf(ctx, replay.id!), false);
    // Le compte du jour reste à 1 : lever la pause ne libère pas le plafond, et les runs manuels ne l'ont pas rempli.
    pause(ctx, false);
    assert.equal(run(ctx, trigger('a4', 'k4')).code, 5);
  });

  it('Rejouer un run de déclencheur : le nouveau run ne recopie pas `declencheur`, n’est ni compté ni bloqué', () => {
    const ctx = newCtx(1);
    const first = run(ctx, trigger('a1', 'k1'));
    assert.equal(first.code, 0, first.stderr);
    pause(ctx, true);
    const replay = run(ctx, ['a1', '--replay-of', first.id!]);
    assert.equal(replay.code, 0, replay.stderr);
    assert.equal('declencheur' in metaOf(ctx, replay.id!), false);
    pause(ctx, false);
    assert.equal(run(ctx, trigger('a2', 'k2')).code, 5, 'le plafond de 1 reste rempli par le seul run de déclencheur, le Rejouer ne l’a pas entamé');
  });

  it('un run manuel avant le plafond ne l’entame pas', () => {
    const ctx = newCtx(1);
    assert.equal(run(ctx, ['a1']).code, 0);
    assert.equal(run(ctx, ['a2']).code, 0);
    const triggered = run(ctx, trigger('a3', 'k1'));
    assert.equal(triggered.code, 0, triggered.stderr);
    assert.equal(metaOf(ctx, triggered.id!).declencheur.rang, 1);
  });

  it('un run à champ declencheur mal formé compte dans le plafond et ne correspond à aucune clé', () => {
    const ctx = newCtx(1);
    const id = newRunId('a1');
    mkdirSync(path.join(ctx.runsDir, id));
    writeFileSync(path.join(ctx.runsDir, id, 'meta.json'), JSON.stringify({
      schemaVersion: 1, id, actionId: 'a1', status: 'OK', createdAt: new Date().toISOString(), declencheur: { source: 'x' },
    }));
    assert.equal(run(ctx, trigger('a2', 'k1')).code, 5);
  });
});

describe('toast « Plafond atteint » : le worker du run de rang = plafond', () => {
  it('seul le run dont le rang égale le plafond évalue le toast (coupé en test : trace « ignoré »)', () => {
    const ctx = newCtx(2);
    const first = run(ctx, trigger('a1', 'k1'));
    const second = run(ctx, trigger('a2', 'k2'));
    const manual = run(ctx, ['a3']);
    const transcript = (id: string) => readFileSync(path.join(ctx.runsDir, id, 'transcript.jsonl'), 'utf8');
    assert.ok(!/Plafond atteint/.test(transcript(first.id!)), 'rang 1 sur 2 : rien');
    assert.match(transcript(second.id!), /toast Plafond atteint ignoré : AGENTICOS_CLAUDE défini/);
    assert.ok(!/Plafond atteint/.test(transcript(manual.id!)), 'un run manuel ne dit rien');
  });
});

describe('départs concurrents : jamais plus que le plafond', () => {
  it('7 processus en même temps contre un plafond de 3 : exactement 3 runs créés', async () => {
    const ctx = newCtx(3);
    const outcomes = await Promise.all(ACTIONS.slice(0, 7).map((action, index) => new Promise<{ code: number | null; id?: string }>((resolve) => {
      const child = spawn(process.execPath, [cli, 'run', ...trigger(action, `k${index}`), '--detach', '--registry', registryFile], {
        cwd: tmpdir(), env: env(ctx), stdio: ['ignore', 'pipe', 'pipe'],
      });
      let stdout = '';
      child.stdout.on('data', (chunk) => (stdout += chunk));
      child.once('close', (code) => resolve({ code, id: /^Run (\S+)/m.exec(stdout)?.[1] }));
    })));
    for (const outcome of outcomes) if (outcome.id) launched.push({ runsDir: ctx.runsDir, id: outcome.id });
    const codes = outcomes.map((outcome) => outcome.code).sort();
    assert.deepEqual(codes, [0, 0, 0, 5, 5, 5, 5]);
    const dirs = runDirs(ctx);
    assert.equal(dirs.length, 3);
    const ranks = dirs.map((id) => metaOf(ctx, id).declencheur.rang).sort();
    assert.deepEqual(ranks, [1, 2, 3], 'chaque départ a un rang distinct sous le verrou');
  });

  it('la même clé lancée par trois processus en même temps, avec des paramètres différents : un seul run (garde de clé, pas l’anti-doublon)', async () => {
    const ctx = newCtx(10);
    const outcomes = await Promise.all(['alpha', 'beta', 'gamma'].map((besoin) => new Promise<{ code: number | null; id?: string; stdout: string; stderr: string }>((resolve) => {
      const child = spawn(process.execPath, [cli, 'run', ...trigger('avec-param', 'k-commune'), '--besoin', besoin, '--detach', '--registry', registryFile], {
        cwd: tmpdir(), env: env(ctx), stdio: ['ignore', 'pipe', 'pipe'],
      });
      let stdout = '';
      let stderr = '';
      child.stdout.on('data', (chunk) => (stdout += chunk));
      child.stderr.on('data', (chunk) => (stderr += chunk));
      child.once('close', (code) => resolve({ code, id: /^Run (\S+)/m.exec(stdout)?.[1], stdout, stderr }));
    })));
    for (const outcome of outcomes) if (outcome.id) launched.push({ runsDir: ctx.runsDir, id: outcome.id });
    assert.deepEqual(outcomes.map((outcome) => outcome.code).sort(), [0, 4, 4]);
    assert.equal(runDirs(ctx).length, 1);
    for (const refused of outcomes.filter((outcome) => outcome.code === 4)) {
      assert.match(refused.stderr, /Départ automatique refusé : /, 'refus de clé, pas anti-doublon ADR-0011');
    }
  });
});
