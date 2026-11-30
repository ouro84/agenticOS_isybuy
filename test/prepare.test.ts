// Étape de préparation d'une action claude (ADR-0019) : chargement du manifeste, arguments de claude, instantané,
// suite, puis CLI de bout en bout avec le faux claude et un faux script de préparation. Jamais de claude réel.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { hostname, tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { loadRegistry } from '../src/registry/load.ts';
import type { ClaudeAction, ClaudeSnapshot, PrepareStep } from '../src/registry/schema.ts';
import { claudeArgs } from '../src/runners/claude.ts';
import { prepareProblem } from '../src/runners/prepare.ts';
import { LaunchError } from '../src/runners/process.ts';
import { buildContinuation } from '../src/runs/continue.ts';
import { snapshotAction } from '../src/runs/params.ts';
import { isActive, runBudgetMs } from '../src/runs/queue.ts';
import { createRun, markOrphan, normalizeMeta, updateMeta } from '../src/runs/store.ts';
import { waitRunFinal } from './helpers/wait.ts';

const root = path.join(import.meta.dirname, '..');
const cli = path.join(root, 'src', 'cli.ts');
const fixtures = path.join(import.meta.dirname, 'fixtures');
const fakeClaude = path.join(fixtures, 'fake-claude.mjs');
const prepDir = path.join(fixtures, 'prepare');
const registryFile = path.join(prepDir, 'actions.yaml');
const script = path.join(prepDir, 'prepare.ps1');
const preambleFile = path.join(prepDir, 'preambule.md');
const SID = '0f8e2c1a-1111-4222-8333-44445555cccc';
const BASE_ARGS = ['-p', '--output-format', 'stream-json', '--verbose', '--settings', '{"disableAllHooks":true}'];

let scratch: string;
before(() => {
  scratch = mkdtempSync(path.join(tmpdir(), 'agenticos-prepare-'));
});
after(() => rmSync(scratch, { recursive: true, force: true }));

const step = (overrides: Partial<PrepareStep> = {}): PrepareStep => ({
  command: script, args: ['ok', '{{prepare_dir}}'], timeoutMs: 60_000, successCodes: [0], ...overrides,
});

const action = (overrides: Partial<ClaudeAction> = {}): ClaudeAction => ({
  id: 'routine', label: 'Routine', runner: 'claude', provider: 'P', cwd: prepDir, timeoutMs: 60_000, allowedTools: [], outputs: [],
  params: [], prompt: 'Consigne.', prepare: step(), source: { file: 'f', line: 1 }, ...overrides,
});

/** Charge un manifeste écrit dans le dossier de travail, à côté d'une copie du script. */
function loadYaml(name: string, yaml: string) {
  const dir = path.join(scratch, name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'prepare.ps1'), 'exit 0\n');
  writeFileSync(path.join(dir, 'preambule.md'), 'Préambule.\n');
  writeFileSync(path.join(dir, 'outil.cmd'), '@echo off\n');
  writeFileSync(path.join(dir, 'actions.yaml'), yaml);
  return { registry: loadRegistry(path.join(dir, 'actions.yaml')), dir };
}

const claudeYaml = (extra: string) => `actions:\n  - id: a\n    label: A\n    runner: claude\n    prompt: Bonjour.\n${extra}`;

describe('manifeste : prepare, mcp, setting_sources', () => {
  it('registre de test : champs lus, chemins résolus, défauts appliqués, aucune erreur', () => {
    const registry = loadRegistry(registryFile);
    assert.deepEqual(registry.errors, []);
    const ok = registry.actions.find((candidate) => candidate.id === 'prep-ok') as ClaudeAction;
    assert.deepEqual(ok.prepare, {
      command: script, args: ['ok', '{{prepare_dir}}'], preambleFile, expect: '_manifeste.json',
      successCodes: [0, 2], timeoutMs: 60_000,
    });
    assert.equal(ok.mcp, 'none');
    assert.deepEqual(ok.settingSources, ['project', 'local']);
    const vide = registry.actions.find((candidate) => candidate.id === 'prep-vide') as ClaudeAction;
    assert.deepEqual(vide.prepare, { command: script, args: ['vide', '{{prepare_dir}}'], successCodes: [0], timeoutMs: 600_000 });
    assert.equal(vide.mcp, undefined);
    // Script et préambule surveillés (ADR-0013), préambule compté comme consigne déclarée.
    const watched = registry.files!.map((file) => file.path.toLowerCase());
    assert.ok(watched.includes(script.toLowerCase()) && watched.includes(preambleFile.toLowerCase()));
    assert.ok(registry.promptRefs!.some((ref) => ref.path === preambleFile && ref.valid));
  });

  it('prepare refusé : skill, commande absente ou mal typée, jeton inconnu, délai, codes, fichier attendu', () => {
    const cases: [string, string, RegExp][] = [
      ['skill', '    prompt: null\n', /./],
      ['sans-commande', '    prepare: { args: [x] }\n', /prepare\.command.*champ requis absent/],
      ['introuvable', '    prepare: { command: absent.ps1 }\n', /prepare\.command.*fichier introuvable/],
      ['extension', '    prepare: { command: outil.cmd }\n', /extension « \.cmd » non gérée/],
      ['jeton', '    prepare: { command: prepare.ps1, args: ["{{ticket}}"] }\n', /seul jeton permis : \{\{prepare_dir\}\}/],
      ['jeton-melange', '    prepare: { command: prepare.ps1, args: ["{{prepare_dir}}/{{now}}"] }\n', /seul jeton permis/],
      ['controle', '    prepare: { command: prepare.ps1, args: ["a\\nb"] }\n', /saut de ligne refusé/],
      ['delai', '    prepare: { command: prepare.ps1, timeout: 2h }\n', /1h au plus/],
      ['delai-illisible', '    prepare: { command: prepare.ps1, timeout: vite }\n', /durée illisible/],
      ['codes', '    prepare: { command: prepare.ps1, success_codes: [0, 300] }\n', /entier de 0 à 255/],
      ['codes-vides', '    prepare: { command: prepare.ps1, success_codes: [] }\n', /liste de 1 à 20/],
      ['expect', '    prepare: { command: prepare.ps1, expect: ../x.json }\n', /chemin relatif au dossier préparé/],
      ['expect-absolu', '    prepare: { command: prepare.ps1, expect: "C:/x.json" }\n', /chemin relatif/],
      ['preambule', '    prepare: { command: prepare.ps1, preamble_file: absent.md }\n', /prepare\.preamble_file.*fichier introuvable/],
      ['pas-objet', '    prepare: prepare.ps1\n', /doit être un objet/],
      ['mcp', '    mcp: all\n', /mcp.*valeur « all » inconnue/],
      ['sources', '    setting_sources: [project, plugins]\n', /source inconnue « plugins »/],
      ['sources-double', '    setting_sources: [local, local]\n', /source en double/],
    ];
    for (const [name, extra, expected] of cases) {
      const yaml = name === 'skill'
        ? 'actions:\n  - id: a\n    label: A\n    runner: claude\n    skill: product-spec\n    prepare: { command: prepare.ps1 }\n'
        : claudeYaml(extra);
      const { registry } = loadYaml(name, yaml);
      assert.equal(registry.actions.length, 0, name);
      const messages = registry.errors.map((error) => `${error.field}: ${error.message}`).join('\n');
      assert.match(messages, name === 'skill' ? /prepare: interdit avec skill/ : expected, `${name} → ${messages}`);
    }
  });

  it('prepare permis avec skill_file ; inconnu hors runner claude (avertissement, ignoré) ; clé inconnue du bloc signalée', () => {
    const withFile = loadYaml('skill-file', 'actions:\n  - id: a\n    label: A\n    runner: claude\n    skill_file: preambule.md\n    prepare: { command: prepare.ps1, inconnu: 1 }\n');
    assert.deepEqual(withFile.registry.errors, []);
    assert.equal((withFile.registry.actions[0] as ClaudeAction).prepare?.command, path.join(withFile.dir, 'prepare.ps1'));
    assert.ok(withFile.registry.warnings.some((warning) => warning.field === 'prepare.inconnu'));
    const script = loadYaml('script', 'actions:\n  - id: a\n    label: A\n    runner: script\n    command: prepare.ps1\n    prepare: { command: prepare.ps1 }\n');
    assert.deepEqual(script.registry.errors, []);
    assert.ok(script.registry.warnings.some((warning) => warning.field === 'prepare'));
    assert.equal('prepare' in script.registry.actions[0], false);
  });
});

describe('claudeArgs : isolement', () => {
  const snapshot = (overrides: Partial<ClaudeSnapshot> = {}): ClaudeSnapshot => ({ ...action({ prepare: undefined }), prompt: 'x', ...overrides });

  it('ordre fixe : modèle, --strict-mcp-config, --setting-sources, reprise, dossiers, outils', () => {
    assert.deepEqual(
      claudeArgs(snapshot({ model: 'opus', mcp: 'none', settingSources: ['project', 'local'], resume: SID, addDirs: [prepDir], allowedTools: ['Read'] })),
      [...BASE_ARGS, '--model', 'opus', '--strict-mcp-config', '--setting-sources', 'project,local', '--resume', SID, '--fork-session',
        '--add-dir', prepDir, '--allowedTools', 'Read'],
    );
    assert.deepEqual(claudeArgs(snapshot()), [...BASE_ARGS, '--strict-mcp-config'], 'sans les champs : seul l’isolement par défaut (ADR-0020)');
    assert.deepEqual(claudeArgs(snapshot({ mcp: 'claudeai' })), BASE_ARGS, 'mcp: claudeai : aucun flag d’isolement');
    assert.deepEqual(claudeArgs(snapshot({ settingSources: ['user'] })), [...BASE_ARGS, '--strict-mcp-config', '--setting-sources', 'user']);
  });

  it('valeurs relues d’un meta.json trafiqué → LaunchError, jamais un flag de plus', () => {
    const forged: Partial<ClaudeSnapshot>[] = [
      { mcp: 'all' as never }, { mcp: '--dangerously-skip-permissions' as never }, { mcp: 1 as never },
      { settingSources: [] }, { settingSources: ['project', 'project'] }, { settingSources: ['plugins' as never] },
      { settingSources: ['project,user' as never] }, { settingSources: 'project' as never }, { settingSources: ['--x' as never] },
    ];
    for (const overrides of forged) {
      assert.throws(() => claudeArgs(snapshot(overrides)), LaunchError, JSON.stringify(overrides));
    }
  });
});

describe('prepareProblem : étape relue de l’instantané', () => {
  it('étape du chargeur acceptée ; commande, arguments, délai, codes ou fichier attendu trafiqués refusés', () => {
    assert.equal(prepareProblem(step()), null);
    assert.equal(prepareProblem(step({ expect: 'sous/dossier/_manifeste.json', successCodes: [0, 2] })), null);
    const forged: unknown[] = [
      null, 'x', [], step({ command: 'prepare.ps1' }), step({ command: '-x.ps1' }), step({ command: 'C:\\outil.cmd' }),
      step({ command: '\\\\?\\C:\\x.ps1' }), step({ command: '\\\\serveur\\partage\\x.ps1' }),
      step({ args: ['{{ticket}}'] }), step({ args: ['a\nb'] }), step({ args: [42 as never] }), step({ args: 'x' as never }),
      step({ timeoutMs: 0 }), step({ timeoutMs: 2 * 3_600_000 }), step({ timeoutMs: '60000' as never }),
      step({ successCodes: [] }), step({ successCodes: [256] }), step({ successCodes: [1.5] }),
      step({ expect: '../x' }), step({ expect: 'C:\\x' }), step({ expect: '/x' }), step({ expect: '' }),
    ];
    for (const candidate of forged) assert.notEqual(prepareProblem(candidate), null, JSON.stringify(candidate));
  });
});

describe('snapshotAction : préambule de préparation', () => {
  it('préambule du fournisseur en tête (BOM retiré, jamais substitué), consigne ensuite ; étape gardée dans l’instantané', () => {
    const file = path.join(scratch, 'preambule-bom.md');
    writeFileSync(file, '\uFEFFLis {{rien}}.\r\n');
    const snapshot = snapshotAction(action({ prompt: 'Consigne {{now}}.', prepare: step({ preambleFile: file }) }), {}) as ClaudeSnapshot;
    assert.match(snapshot.prompt!, /^Lis \{\{rien\}\}\.\n\nConsigne \d{4}-/);
    assert.deepEqual(snapshot.prepare, step({ preambleFile: file }));
    assert.equal((snapshotAction(action(), {}) as ClaudeSnapshot).prompt, 'Consigne.', 'sans préambule : consigne seule');
  });

  it('préambule illisible → exception (aucun run) ; prepare avec skill → exception', () => {
    assert.throws(() => snapshotAction(action({ prepare: step({ preambleFile: path.join(scratch, 'absent.md') }) }), {}), /préambule de préparation illisible/);
    assert.throws(() => snapshotAction(action({ prompt: undefined, skill: 'product-spec' }), {}), /interdit avec skill/);
  });
});

describe('buildContinuation : préparation non rejouée', () => {
  const runs = path.join(scratch, 'runs-suite');
  const pathOf = (id: string, file?: string) => (file ? path.join(runs, id, file) : path.join(runs, id));
  const PARENT = '20261117-100000-routine-aaaa';
  const ROOT = '20261117-090000-routine-bbbb';
  const parent = (overrides: Record<string, unknown> = {}) => ({
    id: PARENT, rootRunId: null as string | null, status: 'OK' as const, sessionId: SID, params: {},
    action: { ...action({ mcp: 'none', settingSources: ['project'] }), prompt: 'P.\n\nDossier préparé : x' } as ClaudeSnapshot,
    ...overrides,
  });

  it('prepare retiré ; mcp et setting_sources pris au registre ; dossier préparé du parent gardé lisible', () => {
    mkdirSync(pathOf(PARENT, 'prepare'), { recursive: true });
    const registry = action({ mcp: 'none', settingSources: ['project', 'local'] });
    const suite = buildContinuation(parent(), 'Suite.', registry, [], { runPath: pathOf, parentId: PARENT });
    assert.equal('prepare' in suite, false);
    assert.equal(suite.mcp, 'none');
    assert.deepEqual(suite.settingSources, ['project', 'local']);
    assert.deepEqual(suite.addDirs, [pathOf(PARENT, 'prepare')]);
    assert.equal(suite.prompt, 'Suite.');
    // Registre sans isolement : la suite n'en a pas, même si le parent en avait.
    const bare = buildContinuation(parent(), 'Suite.', action({ prepare: undefined }), [], { runPath: pathOf, parentId: PARENT });
    assert.equal(bare.mcp, undefined);
    assert.equal(bare.settingSources, undefined);
    assert.equal('addDirs' in bare, false, 'action sans préparation au registre : aucun dossier préparé');
  });

  it('parent : identifiant passé au CLI seul ; l’id du meta.json ne compte pas, sans parentId rien n’est hérité', () => {
    // meta.json dont l'id désigne PARENT, mais la suite porte sur un autre run sans dossier préparé.
    const other = '20261117-130000-routine-eeee';
    const forged = buildContinuation(parent(), 'x', action(), [], { runPath: pathOf, parentId: other, readLink: () => null });
    assert.equal('addDirs' in forged, false);
    assert.equal('addDirs' in buildContinuation(parent(), 'x', action(), [], { runPath: pathOf }), false);
  });

  it('suite d’une suite : racine retenue si la chaîne y mène et reste dans la même action, sinon rien', () => {
    mkdirSync(pathOf(ROOT, 'prepare'), { recursive: true });
    const MID = '20261117-110000-routine-cccc';
    const SUITE = '20261117-113000-routine-ffff';
    const chain: Record<string, { actionId: string; parentRunId: string | null }> = {
      [SUITE]: { actionId: 'routine', parentRunId: MID },
      [MID]: { actionId: 'routine', parentRunId: ROOT },
      [ROOT]: { actionId: 'routine', parentRunId: null },
    };
    const readLink = (table: typeof chain) => (id: string) => table[id] ?? null;
    const io = (table = chain, parentId = SUITE) => ({ runPath: pathOf, parentId, readLink: readLink(table) });
    assert.deepEqual(buildContinuation(parent({ rootRunId: ROOT }), 'x', action(), [], io()).addDirs, [pathOf(ROOT, 'prepare')]);
    // rootRunId modifié vers le run d'une autre action, ou vers un run hors de la chaîne : rien.
    const OTHER = '20261117-080000-autre-1234';
    mkdirSync(pathOf(OTHER, 'prepare'), { recursive: true });
    const foreign = { ...chain, [OTHER]: { actionId: 'autre', parentRunId: null } };
    assert.equal('addDirs' in buildContinuation(parent({ rootRunId: OTHER }), 'x', action(), [], io(foreign)), false, 'hors chaîne');
    const hijacked = { ...foreign, [MID]: { actionId: 'routine', parentRunId: OTHER } };
    assert.equal('addDirs' in buildContinuation(parent({ rootRunId: OTHER }), 'x', action(), [], io(hijacked)), false, 'autre action');
    // Maillon d'une autre action, maillon illisible, racine qui a elle-même un parent : rien.
    const mixed = { ...chain, [MID]: { actionId: 'autre', parentRunId: ROOT } };
    assert.equal('addDirs' in buildContinuation(parent({ rootRunId: ROOT }), 'x', action(), [], io(mixed)), false);
    const { [MID]: _gone, ...broken } = chain;
    assert.equal('addDirs' in buildContinuation(parent({ rootRunId: ROOT }), 'x', action(), [], io(broken)), false);
    const notRoot = { ...chain, [ROOT]: { actionId: 'routine', parentRunId: OTHER } };
    assert.equal('addDirs' in buildContinuation(parent({ rootRunId: ROOT }), 'x', action(), [], io(notRoot)), false);
    // Identifiants de forme invalide : rien.
    for (const forged of [{ parentId: '..', rootRunId: '../..' }, { parentId: 'a/b', rootRunId: null }]) {
      const suite = buildContinuation(parent({ rootRunId: forged.rootRunId }), 'x', action(), [], io(chain, forged.parentId));
      assert.equal('addDirs' in suite, false, JSON.stringify(forged));
    }
  });
});

describe('délai des lecteurs : préparation comprise', () => {
  const step10 = { timeoutMs: 10 * 60_000, prepare: { timeoutMs: 8 * 60_000 } };

  it('runBudgetMs : timeout plus préparation, préparation relue bornée à 1 h, timeout illisible → null', () => {
    assert.equal(runBudgetMs({ timeoutMs: 600_000 }), 600_000);
    assert.equal(runBudgetMs(step10), 18 * 60_000);
    assert.equal(runBudgetMs({ timeoutMs: 600_000, prepare: { timeoutMs: 1e12 } }), 600_000 + 3_600_000);
    assert.equal(runBudgetMs({ timeoutMs: 600_000, prepare: { timeoutMs: 'x' } }), 600_000 + 3_600_000);
    assert.equal(runBudgetMs({ timeoutMs: 0, prepare: { timeoutMs: 60_000 } }), null);
    assert.equal(runBudgetMs(null), null);
  });

  it('isActive : préparation de 8 min + délai de 10 min, encore actif à t+12 min, plus à t+21 min', () => {
    const started = Date.parse('2026-11-17T10:00:00Z');
    const meta = { id: 'r', status: 'EN_COURS' as const, createdAt: '2026-11-17T10:00:00Z', startedAt: '2026-11-17T10:00:00Z', pid: 1, action: step10 };
    const ctx = (minutes: number) => ({ now: started + minutes * 60_000, isAlive: () => true, host: 'h' });
    assert.equal(isActive(meta, ctx(12)), true);
    assert.equal(isActive(meta, ctx(19)), true);
    assert.equal(isActive(meta, ctx(21)), false);
    assert.equal(isActive({ ...meta, action: { timeoutMs: step10.timeoutMs } }, ctx(13)), false, 'sans préparation : règle inchangée');
  });

  it('markOrphan : pas d’ECHEC « sans nouvelles » pendant claude après une préparation lente', () => {
    const previous = process.env.AGENTICOS_RUNS_DIR;
    process.env.AGENTICOS_RUNS_DIR = path.join(scratch, 'runs-orphelins');
    try {
      const snapshot = { ...action({ timeoutMs: step10.timeoutMs, prepare: step({ timeoutMs: step10.prepare.timeoutMs }) }), prompt: 'x' };
      const created = createRun(snapshot, {}, { argv: [], cwd: scratch, detached: true });
      const startedAt = new Date().toISOString();
      updateMeta(created.id, { startedAt, pid: process.pid });
      const at = (minutes: number) => Date.parse(startedAt) + minutes * 60_000;
      assert.equal(markOrphan(created.id, at(12), 0, { host: hostname() }).status, 'EN_COURS');
      const late = markOrphan(created.id, at(21), 0, { host: hostname() });
      assert.equal(late.status, 'ECHEC');
      assert.equal(late.cause, 'worker sans nouvelles au-delà du délai');
    } finally {
      if (previous === undefined) delete process.env.AGENTICOS_RUNS_DIR;
      else process.env.AGENTICOS_RUNS_DIR = previous;
    }
  });
});

describe('normalizeMeta : champ prepare', () => {
  it('forme valide gardée, forme trafiquée → null, absent → absent', () => {
    const base = { id: 'r', actionId: 'a', status: 'PANNE', createdAt: '2026-11-17T10:00:00.000Z' };
    const record = { status: 'PANNE', cause: 'c', startedAt: 's', endedAt: 'e', durationMs: 5, exitCode: 1, timedOut: false, dir: 'C:\\r\\prepare' };
    assert.deepEqual(normalizeMeta({ ...base, prepare: record })!.prepare, record);
    assert.equal(normalizeMeta({ ...base, prepare: { status: 'GO', dir: 'x' } })!.prepare, null);
    assert.equal('prepare' in normalizeMeta(base)!, false);
  });
});

// --- CLI de bout en bout, avec le faux claude et le faux script de préparation --------------------------------------

describe('agenticos run / continue avec préparation (CLI, faux claude)', () => {
  let runsDir: string;
  let lockDir: string;
  let config: string;
  let out: string;
  const statut = readFileSync(path.join(root, 'prompts', '_statut.md'), 'utf8').trimEnd();
  const preamble = readFileSync(preambleFile, 'utf8').trim();
  const AUCUN = 'Outils proposables : aucun';

  before(() => {
    runsDir = path.join(scratch, 'runs');
    lockDir = path.join(scratch, 'lock');
    config = path.join(scratch, 'config');
    out = path.join(scratch, 'out');
    for (const dir of [lockDir, out, path.join(config, 'projects', 'C--fixtures-prepare')]) mkdirSync(dir, { recursive: true });
  });

  const recorded = (name: string) => path.join(out, name);
  function cliRun(args: string[], extra: NodeJS.ProcessEnv = {}, input?: string) {
    for (const name of ['args.json', 'stdin.txt']) rmSync(recorded(name), { force: true });
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      AGENTICOS_RUNS_DIR: runsDir, AGENTICOS_LOCK_DIR: lockDir, AGENTICOS_CLAUDE: fakeClaude, CLAUDE_CONFIG_DIR: config,
      FAKE_CLAUDE_ARGS: recorded('args.json'), FAKE_CLAUDE_STDIN: recorded('stdin.txt'),
      ...extra,
    };
    assert.equal(env.AGENTICOS_CLAUDE, fakeClaude);
    const result = spawnSync(process.execPath, [cli, ...args, '--registry', registryFile], {
      cwd: tmpdir(), encoding: 'utf8', env, ...(input !== undefined && { input }), timeout: 90_000,
    });
    return { code: result.status, stdout: result.stdout, stderr: result.stderr, id: /^Run (\S+)/m.exec(result.stdout)?.[1] };
  }
  const readMetaOf = (id: string) => normalizeMeta(JSON.parse(readFileSync(path.join(runsDir, id, 'meta.json'), 'utf8')))!;
  const claudeLaunched = () => existsSync(recorded('args.json'));
  const args = () => JSON.parse(readFileSync(recorded('args.json'), 'utf8')) as string[];
  const stdin = () => readFileSync(recorded('stdin.txt'), 'utf8');
  const transcript = (id: string) => readFileSync(path.join(runsDir, id, 'transcript.jsonl'), 'utf8');

  /** Statut final relu dans meta.json (issue #32 : attente d'un fait, plafond anti-blocage seulement). */
  const waitFinal = async (id: string) => {
    await waitRunFinal(runsDir, id);
    return readMetaOf(id);
  };

  it('succès : préambule, consigne, ligne finale ; --add-dir du dossier préparé, isolement ; meta.prepare écrit', () => {
    const result = cliRun(['run', 'prep-ok'], { FAKE_CLAUDE_SESSION_ID: SID });
    assert.equal(result.code, 0, result.stderr);
    const meta = readMetaOf(result.id!);
    assert.equal(meta.status, 'OK');
    const dir = path.join(runsDir, result.id!, 'prepare');
    assert.ok(existsSync(path.join(dir, '_manifeste.json')), 'le script a écrit dans le dossier créé par l’OS');
    assert.deepEqual(args(), [...BASE_ARGS, '--model', 'sonnet', '--strict-mcp-config', '--setting-sources', 'project,local', '--add-dir', dir]);
    assert.ok(!args().some((arg) => /permission|dangerously/i.test(arg)));
    assert.equal(stdin(), `${statut}\n\n${AUCUN}\n\n${preamble}\n\nConsigne de la routine.\n\nDossier préparé : ${dir}`);
    assert.equal(meta.prepare?.status, 'OK');
    assert.equal(meta.prepare?.exitCode, 0);
    assert.equal(meta.prepare?.dir, dir);
    assert.ok((meta.prepare?.durationMs ?? -1) >= 0);
    // Sortie du script tracée ; l'instantané ne porte ni la ligne finale ni le dossier préparé.
    assert.match(transcript(result.id!), /extrait dans .*prepare \(env .*prepare\)/);
    const snapshot = meta.action as ClaudeSnapshot;
    assert.equal(snapshot.prompt, `${preamble}\n\nConsigne de la routine.`);
    assert.equal(snapshot.addDirs, undefined);
  });

  it('code de sortie déclaré comme succès (2) : claude lancé', () => {
    const result = cliRun(['run', 'prep-partiel']);
    assert.equal(result.code, 0, result.stderr);
    const meta = readMetaOf(result.id!);
    assert.equal(meta.status, 'OK');
    assert.equal(meta.prepare?.exitCode, 2);
    assert.ok(claudeLaunched());
    assert.deepEqual(args(), [...BASE_ARGS, '--model', 'sonnet', '--strict-mcp-config', '--add-dir', path.join(runsDir, result.id!, 'prepare')]);
  });

  it('échec : PANNE avec la cause en une ligne, claude non lancé, coût nul, sortie dans le CR', () => {
    const result = cliRun(['run', 'prep-echec']);
    assert.equal(result.code, 3, result.stderr);
    const meta = readMetaOf(result.id!);
    assert.equal(meta.status, 'PANNE');
    assert.equal(meta.cause, 'préparation : code de sortie 1 : jeton refuse par Jira');
    assert.equal(meta.costUsd, 0);
    assert.equal(meta.prepare?.status, 'PANNE');
    assert.equal(meta.prepare?.exitCode, 1);
    assert.equal(claudeLaunched(), false, 'claude jamais lancé');
    const report = readFileSync(path.join(runsDir, result.id!, 'report.md'), 'utf8');
    assert.match(report, /La préparation a échoué/);
    assert.match(report, /Claude n’a pas été lancé : coût nul\./);
    assert.match(report, /lecture du jeton/);
    assert.match(report, /jeton refuse par Jira/);
  });

  it('fichier attendu absent, dossier vide : PANNE, claude non lancé', () => {
    const missing = cliRun(['run', 'prep-sans-manifeste']);
    assert.equal(missing.code, 3, missing.stderr);
    assert.equal(readMetaOf(missing.id!).cause, 'préparation : fichier attendu absent : _manifeste.json');
    assert.equal(claudeLaunched(), false);
    const empty = cliRun(['run', 'prep-vide']);
    assert.equal(empty.code, 3, empty.stderr);
    assert.equal(readMetaOf(empty.id!).cause, 'préparation : dossier préparé vide');
    assert.equal(claudeLaunched(), false);
  });

  it('secrets de la sortie du script masqués dans le CR, le transcript et la cause', () => {
    const result = cliRun(['run', 'prep-fuite']);
    assert.equal(result.code, 3, result.stderr);
    const report = readFileSync(path.join(runsDir, result.id!, 'report.md'), 'utf8');
    const trace = transcript(result.id!);
    for (const text of [report, trace]) {
      assert.doesNotMatch(text, /jeton-de-sortie-123|cle-erreur-456/);
      assert.match(text, /Authorization: ••••/);
      assert.match(text, /api_key=••••/);
    }
    assert.equal(readMetaOf(result.id!).cause, 'préparation : code de sortie 1 : api_key=••••');
  });

  it('suite dont l’instantané porte un prepare (meta.json modifié) : ECHEC, ni script ni claude', () => {
    const previous = process.env.AGENTICOS_RUNS_DIR;
    process.env.AGENTICOS_RUNS_DIR = runsDir;
    let id: string;
    try {
      const registry = loadRegistry(registryFile);
      const declared = registry.actions.find((candidate) => candidate.id === 'prep-ok') as ClaudeAction;
      const snapshot = { ...snapshotAction(declared, {}), resume: SID } as ClaudeSnapshot;
      id = createRun(snapshot, {}, { argv: [], cwd: tmpdir(), detached: true }, { parentRunId: '20261117-100000-prep-ok-aaaa' }).id;
    } finally {
      if (previous === undefined) delete process.env.AGENTICOS_RUNS_DIR;
      else process.env.AGENTICOS_RUNS_DIR = previous;
    }
    for (const name of ['args.json', 'stdin.txt']) rmSync(recorded(name), { force: true });
    const worker = spawnSync(process.execPath, [cli, '__worker', id], {
      cwd: tmpdir(), encoding: 'utf8', timeout: 60_000,
      env: {
        ...process.env, AGENTICOS_RUNS_DIR: runsDir, AGENTICOS_LOCK_DIR: lockDir, AGENTICOS_CLAUDE: fakeClaude,
        FAKE_CLAUDE_ARGS: recorded('args.json'), FAKE_CLAUDE_STDIN: recorded('stdin.txt'),
      },
    });
    assert.equal(worker.status, 0, worker.stderr);
    const meta = readMetaOf(id);
    assert.equal(meta.status, 'ECHEC');
    assert.equal(meta.cause, 'préparation refusée : une suite ne rejoue jamais l’étape de préparation');
    assert.equal(existsSync(path.join(runsDir, id, 'prepare')), false, 'script non lancé');
    assert.equal(claudeLaunched(), false);
  });

  it('délai dépassé : PANNE, script arrêté, claude non lancé', () => {
    // Le script dort FIXTURE_MAX_WAIT_MS (60 s ici), bien au-delà du délai de 2 s : timedOut et la cause prouvent qu'il a
    // été arrêté au délai, sans borne sur le temps écoulé (issue #32). Fini de lui-même, il aurait laissé partir claude.
    const result = cliRun(['run', 'prep-lent'], { FIXTURE_MAX_WAIT_MS: '60000' });
    assert.equal(result.code, 3, result.stderr);
    const meta = readMetaOf(result.id!);
    assert.equal(meta.status, 'PANNE');
    assert.equal(meta.cause, 'préparation : délai de 2 s dépassé');
    assert.equal(meta.prepare?.timedOut, true);
    assert.equal(claudeLaunched(), false);
  });

  it('skill_file : préambule, skill, ligne finale, puis rappel du statut en dernier', () => {
    const result = cliRun(['run', 'prep-fichier']);
    assert.equal(result.code, 0, result.stderr);
    const dir = path.join(runsDir, result.id!, 'prepare');
    const text = stdin();
    assert.ok(text.includes(`${preamble}\n\nApplique le skill ci-dessous.`), text.slice(0, 400));
    assert.match(text, new RegExp(`Dossier préparé : ${dir.replace(/[\\.]/g, '\\$&')}\n\n---\n\nRappel : ta sortie finale`));
    assert.deepEqual(args(), [...BASE_ARGS, '--model', 'sonnet', '--strict-mcp-config', '--add-dir', dir]);
  });

  it('suite : préparation non rejouée, dossier du parent lisible, isolement du registre', async () => {
    writeFileSync(path.join(config, 'projects', 'C--fixtures-prepare', `${SID}.jsonl`), '{}\n');
    const first = cliRun(['run', 'prep-ok'], { FAKE_CLAUDE_SESSION_ID: SID });
    assert.equal(first.code, 0, first.stderr);
    const parentDir = path.join(runsDir, first.id!, 'prepare');
    const next = cliRun(['continue', first.id!], {}, 'Précise le point 2.');
    assert.equal(next.code, 0, next.stderr);
    const suite = await waitFinal(next.id!);
    assert.equal(suite.status, 'OK');
    assert.deepEqual(args(), [
      ...BASE_ARGS, '--model', 'claude-test', '--strict-mcp-config', '--setting-sources', 'project,local', '--resume', SID, '--fork-session', '--add-dir', parentDir,
    ]);
    assert.equal(stdin(), `${statut}\n\n${AUCUN}\n\nPrécise le point 2.`);
    assert.equal(suite.prepare, undefined, 'aucune préparation dans la suite');
    assert.equal(existsSync(path.join(runsDir, suite.id, 'prepare')), false);
    assert.doesNotMatch(transcript(suite.id), /préparation :/);
  });
});
