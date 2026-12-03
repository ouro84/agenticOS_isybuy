import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import type { ClaudeAction, ScriptAction } from '../src/registry/schema.ts';
import { claudeArgs } from '../src/runners/claude.ts';
import {
  buildContinuation, checkContinuable, claudeConfigDir, differentialCost, referenceCost, sessionFileExists,
} from '../src/runs/continue.ts';
import { duplicateKey, findDuplicate, linkDuplicateKey } from '../src/runs/queue.ts';
import type { RunMeta } from '../src/runs/store.ts';
import { waitRunFinal } from './helpers/wait.ts';
import { stderrCause } from '../src/runs/worker.ts';

const SID = '0f8e2c1a-1111-4222-8333-444455556666';

let scratch: string;
let configDir: string;
let workDir: string;

before(() => {
  scratch = mkdtempSync(path.join(tmpdir(), 'agenticos-continue-'));
  configDir = path.join(scratch, 'claude-config');
  workDir = path.join(scratch, 'work');
  mkdirSync(path.join(configDir, 'projects', 'C--projet'), { recursive: true });
  mkdirSync(workDir);
  writeFileSync(path.join(configDir, 'projects', 'C--projet', `${SID}.jsonl`), '{}\n');
});

after(() => rmSync(scratch, { recursive: true, force: true }));

const claudeAction = (overrides: Partial<ClaudeAction> = {}): ClaudeAction => ({
  id: 'agent', label: 'Agent', runner: 'claude', provider: 'P', cwd: workDir, params: [], timeoutMs: 60_000,
  allowedTools: ['Read', 'Grep'], outputs: [], prompt: 'Consigne {{now}}', model: 'haiku', stateOf: 'brief-matinal',
  source: { file: 'f', line: 1 }, ...overrides,
});

const parentMeta = (overrides: Partial<RunMeta> = {}): RunMeta => ({
  schemaVersion: 1, id: '20261109-100000-agent-abcd', actionId: 'agent', provider: 'P', runner: 'claude', params: { a: '1' },
  action: claudeAction({ prompt: 'Consigne du parent' }), invocation: { argv: [], cwd: workDir, detached: true },
  status: 'OK', cause: null, createdAt: '2026-11-09T09:00:00.000Z', startedAt: '2026-11-09T09:00:01.000Z', queuedAt: null,
  host: 'PC-ARNAUD', endedAt: '2026-11-09T09:01:00.000Z', durationMs: 59_000, exitCode: 0, pid: 1, childPid: 2,
  costUsd: 0.1, sessionId: SID, parentRunId: null, permissionDenials: null, outputs: null,
  ...overrides,
});

const ctx = (overrides: Partial<Parameters<typeof checkContinuable>[1]> = {}) => ({
  actions: [claudeAction()], host: 'pc-arnaud', configDir, ...overrides,
});

describe('checkContinuable', () => {
  it('run fini, local, session présente → continuable', () => {
    assert.deepEqual(checkContinuable(parentMeta(), ctx()), { ok: true });
  });

  const refused: [string, Partial<RunMeta>, Partial<Parameters<typeof checkContinuable>[1]>, string][] = [
    ['parent EN_COURS', { status: 'EN_COURS' }, {}, 'not-final'],
    ['runner script', { runner: 'script' }, {}, 'not-claude'],
    ['sans sessionId', { sessionId: null }, {}, 'no-session'],
    ['sessionId hors motif', { sessionId: '--dangerously' }, {}, 'bad-session-id'],
    ['sessionId de fixture', { sessionId: 'sess-1234' }, {}, 'bad-session-id'],
    ['autre machine', { host: 'AUTRE-PC' }, {}, 'foreign-host'],
    ['cwd disparu', { action: claudeAction({ cwd: path.join(scratch, 'absent') }) }, {}, 'cwd-missing'],
    ['action retirée', {}, { actions: [] }, 'action-missing'],
    ['action devenue script', {}, {
      actions: [{ ...claudeAction(), runner: 'script', command: 'node', args: [] } as unknown as ScriptAction],
    }, 'action-missing'],
    ['fichier de session absent', { sessionId: '0f8e2c1a-1111-4222-8333-000000000000' }, {}, 'session-missing'],
  ];
  for (const [label, meta, context, code] of refused) {
    it(`${label} → ${code}`, () => {
      const result = checkContinuable(parentMeta(meta), ctx(context));
      assert.equal(result.ok, false);
      assert.equal(!result.ok && result.code, code);
      assert.ok(!result.ok && result.reason.length > 0);
    });
  }

  it('cwd du parent différent de celui du registre → cwd-changed (le cwd porte des permissions)', () => {
    const other = path.join(scratch, 'permissif');
    mkdirSync(other, { recursive: true });
    const result = checkContinuable(parentMeta({ action: claudeAction({ cwd: other }) }), ctx());
    assert.equal(!result.ok && result.code, 'cwd-changed');
    assert.deepEqual(checkContinuable(parentMeta({ action: claudeAction({ cwd: workDir.toUpperCase() }) }), ctx()).ok, process.platform === 'win32');
  });

  it('run sans host (antérieur à ADR-0011) → local', () => {
    assert.deepEqual(checkContinuable(parentMeta({ host: null }), ctx()), { ok: true });
  });
});

describe('sessionFileExists', () => {
  it('trouve le fichier dans un dossier de projet et rend son chemin', () => {
    assert.equal(sessionFileExists(SID, configDir).path, path.join(configDir, 'projects', 'C--projet', `${SID}.jsonl`));
  });
  it('projects absent → absent, sans erreur', () => {
    assert.deepEqual(sessionFileExists(SID, path.join(scratch, 'vide')), { path: null });
  });
  it('identifiant hors motif → absent sans lecture', () => {
    assert.deepEqual(sessionFileExists('../../etc', configDir), { path: null });
  });
  it('un dossier au nom du fichier ne compte pas', () => {
    const sid = 'aaaaaaaa-0000-4000-8000-000000000001';
    mkdirSync(path.join(configDir, 'projects', 'C--projet', `${sid}.jsonl`));
    assert.deepEqual(sessionFileExists(sid, configDir), { path: null });
  });
  it('claudeConfigDir : CLAUDE_CONFIG_DIR résolu, sinon ~/.claude', () => {
    assert.equal(claudeConfigDir({ CLAUDE_CONFIG_DIR: configDir }), path.resolve(configDir));
    assert.ok(claudeConfigDir({}).endsWith(`${path.sep}.claude`));
  });
});

describe('buildContinuation', () => {
  it('reprend l’instantané du parent, remplace la consigne sans substitution, pose resume', () => {
    const suite = buildContinuation(parentMeta(), 'Suite {{now}} et {{x}}', claudeAction());
    assert.equal(suite.prompt, 'Suite {{now}} et {{x}}');
    assert.equal(suite.resume, SID);
    assert.equal(suite.cwd, workDir);
    assert.equal(suite.model, 'haiku');
    assert.equal(suite.timeoutMs, 60_000);
    assert.equal(suite.stateOf, 'brief-matinal');
    assert.deepEqual(suite.allowedTools, ['Read', 'Grep']);
  });
  it('#46 : une suite ne reprend jamais la table declenche du parent, même si le registre la déclare encore', () => {
    const table = [{ evenement: 'recette', action: 'cible', params: { ticket: '{{ref}}' } }];
    const suite = buildContinuation(parentMeta({ action: claudeAction({ declenche: table }) }), 'x', claudeAction({ declenche: table }));
    assert.equal(Object.hasOwn(suite, 'declenche'), false);
    assert.equal(suite.stateOf, 'brief-matinal', 'le reste de l’instantané est repris');
  });
  it('id, fournisseur et libellé pris au registre, jamais à l’instantané du parent', () => {
    const forged = parentMeta({ action: claudeAction({ id: 'x/../../../evil', provider: 'Faux', label: 'Faux' }) });
    const suite = buildContinuation(forged, 'x', claudeAction());
    assert.equal(suite.id, 'agent');
    assert.equal(suite.provider, 'P');
    assert.equal(suite.label, 'Agent');
  });

  it('outils (ADR-0022) : ceux du registre au départ de la suite ; retiré → absent ; ajouté → présent ; extraTools ajoutés', () => {
    const suite = buildContinuation(parentMeta(), 'x', claudeAction({ allowedTools: ['Grep', 'Write'] }));
    assert.deepEqual(suite.allowedTools, ['Grep', 'Write']);
    const extra = buildContinuation(parentMeta(), 'x', claudeAction({ allowedTools: ['Grep'] }), ['Bash(git *)', 'Grep']);
    assert.deepEqual(extra.allowedTools, ['Grep', 'Bash(git *)']);
  });
  it('outils : un outil ajouté à la main dans le meta.json du parent ne passe jamais', () => {
    const forged = parentMeta({ action: claudeAction({ allowedTools: ['Read', 'Grep', 'Bash(*)'] }) });
    assert.deepEqual(buildContinuation(forged, 'x', claudeAction()).allowedTools, ['Read', 'Grep']);
  });
  it('parent ARRETE ou TIMEOUT → note d’interruption en tête', () => {
    for (const status of ['ARRETE', 'TIMEOUT'] as const) {
      const suite = buildContinuation(parentMeta({ status }), 'Reprends.', claudeAction());
      assert.match(suite.prompt!, /^Note d’iZy OS : .+\n\nReprends\.$/s);
    }
    assert.equal(buildContinuation(parentMeta({ status: 'ECHEC' }), 'Reprends.', claudeAction()).prompt, 'Reprends.');
  });
  it('arguments dans l’ordre fixe, sans option de permission', () => {
    const args = claudeArgs(buildContinuation(parentMeta(), 'x', claudeAction()));
    assert.deepEqual(args, ['-p', '--output-format', 'stream-json', '--verbose', '--settings', '{"disableAllHooks":true}', '--model', 'haiku', '--strict-mcp-config', '--resume', SID, '--fork-session', '--allowedTools', 'Read', 'Grep']);
    assert.ok(!args.some((arg) => /permission|dangerously/.test(arg)));
  });
  it('claudeArgs refuse un resume hors motif', () => {
    assert.throws(() => claudeArgs({ ...claudeAction(), resume: '--dangerously-skip-permissions' }), /session invalide/);
  });
});

describe('buildContinuation : modèle de la suite (#81, ADR-0042)', () => {
  const noModel = (overrides: Partial<ClaudeAction> = {}) => {
    const { model: _model, ...rest } = claudeAction(overrides);
    return rest as ClaudeAction;
  };
  const build = (parent: Partial<RunMeta>, action: ClaudeAction, io: { chief?: boolean } = {}) =>
    buildContinuation(parentMeta(parent), 'x', action, [], { ...io, defaultModel: 'sonnet' });

  it('le choix du parent passe avant le model: du registre', () => {
    assert.equal(build({ modelChoice: 'opus' }, claudeAction({ model: 'haiku' })).model, 'opus');
  });

  it('sans choix : model: du registre', () => {
    assert.equal(build({}, claudeAction({ model: 'haiku' })).model, 'haiku');
  });

  it('sans choix, sous fiche d’agent : aucun modèle, la session garde celui de la fiche', () => {
    assert.equal(build({ model: 'claude-opus-5-5' }, noModel({ agent: 'product-agent-refinement' })).model, undefined);
  });

  it('suite autorisée d’une action sous fiche (part sans la fiche) : modèle relevé sur le parent', () => {
    assert.equal(build({ model: 'claude-opus-5-5' }, noModel({ agent: 'product-agent-refinement' }), { chief: true }).model, 'claude-opus-5-5');
  });

  it('modèle relevé hors forme : defaultModel', () => {
    assert.equal(build({ model: '-x' }, noModel({ agent: 'product-agent-refinement' }), { chief: true }).model, 'sonnet');
  });

  it('action sans model: ni fiche : defaultModel, jamais le modèle relevé sur le parent (ADR-0015 : le modèle vient du registre)', () => {
    assert.equal(build({ model: 'claude-opus-5-5[1m]' }, noModel()).model, 'sonnet');
    assert.equal(build({}, noModel()).model, 'sonnet');
    assert.equal(buildContinuation(parentMeta(), 'x', noModel(), [], { defaultModel: 'inherit' }).model, undefined);
  });

  it('choix du parent trafiqué : ignoré', () => {
    assert.equal(build({ modelChoice: 'gpt' as never }, claudeAction({ model: 'haiku' })).model, 'haiku');
  });
});

describe('differentialCost', () => {
  it('rapporté cumulé → différence ; parent inconnu → rapporté ; inférieur → rapporté avec note', () => {
    assert.deepEqual(differentialCost(0.3, 0.1), { costUsd: 0.2, note: null });
    assert.deepEqual(differentialCost(0.3, null), { costUsd: 0.3, note: null });
    const lower = differentialCost(0.05, 0.1);
    assert.equal(lower.costUsd, 0.05);
    assert.match(lower.note!, /règle différentielle non appliquée/);
    assert.deepEqual(differentialCost(null, 0.1), { costUsd: null, note: null });
  });
  it('invariant de chaîne : la somme des coûts vaut le rapporté de la dernière suite', () => {
    const root = { costUsd: 0.11, reportedCostUsd: 0.11 };
    const child = { reportedCostUsd: 0.27, costUsd: differentialCost(0.27, referenceCost(root)).costUsd };
    const grandchild = { reportedCostUsd: 0.4, costUsd: differentialCost(0.4, referenceCost(child)).costUsd };
    assert.equal(Math.round((root.costUsd + child.costUsd! + grandchild.costUsd!) * 1e6) / 1e6, 0.4);
  });
  it('référence du parent : rapporté, sinon costUsd', () => {
    assert.equal(referenceCost({ costUsd: 0.2, reportedCostUsd: 0.5 }), 0.5);
    assert.equal(referenceCost({ costUsd: 0.2 }), 0.2);
    assert.equal(referenceCost({ costUsd: null }), null);
  });
});

describe('stderrCause', () => {
  it('motif connu d’abord, sinon dernière ligne utile masquée et bornée, sinon cause générique', () => {
    assert.equal(stderrCause(1, ['avant', `No conversation found with session ID: ${SID}`, 'après']), 'session introuvable');
    assert.equal(stderrCause(1, ['première', 'API Error: 529\u0007 overloaded', '   ']), 'claude sorti en code 1 : API Error: 529  overloaded');
    assert.equal(stderrCause(2, ['curl -H "Authorization: Bearer abc.def"']), 'claude sorti en code 2 : curl -H "Authorization: ••••"');
    const long = stderrCause(1, ['x'.repeat(500)]);
    assert.equal(long, `claude sorti en code 1 : ${'x'.repeat(199)}…`);
    assert.equal(stderrCause(null, []), 'claude sorti en code inconnu sans résultat');
  });
});

describe('linkDuplicateKey', () => {
  const simple = (id: string, overrides: Partial<RunMeta> = {}) =>
    parentMeta({ id, status: 'EN_COURS', sessionId: null, ...overrides });
  it('deux suites du même parent → doublon ; suite et run simple → distincts ; parents différents → distincts', () => {
    const suiteA = simple('20261109-100100-agent-0001', { parentRunId: 'A' });
    const runSimple = simple('20261109-100100-agent-0002');
    const host = { host: 'PC-ARNAUD' };
    assert.equal(linkDuplicateKey(suiteA), 'continue:A');
    assert.equal(findDuplicate([suiteA], linkDuplicateKey(suiteA), host)?.id, suiteA.id);
    assert.equal(findDuplicate([suiteA], linkDuplicateKey(runSimple), host), null);
    assert.equal(findDuplicate([runSimple], linkDuplicateKey(suiteA), host), null);
    assert.equal(findDuplicate([suiteA], linkDuplicateKey({ ...suiteA, parentRunId: 'B' }), host), null);
  });
  it('une relance garde la clé d’un run simple', () => {
    const replay = simple('20261109-100100-agent-0003', { replayOf: 'A' });
    assert.equal(linkDuplicateKey(replay), duplicateKey({ id: 'agent', params: replay.action.params }, replay.params, { cwd: workDir }));
  });
});

// --- CLI : agenticos continue et run --replay-of, avec le faux claude --------------------------------------------

const root = path.join(import.meta.dirname, '..');
const cli = path.join(root, 'src', 'cli.ts');
const fixtures = path.join(import.meta.dirname, 'fixtures');
const fakeClaude = path.join(fixtures, 'fake-claude.mjs');
const registry = path.join(fixtures, 'claude', 'actions.yaml');
const PARENT_SID = '0f8e2c1a-1111-4222-8333-44445555aaaa';

describe('agenticos continue (CLI)', () => {
  let runsDir: string;
  let lockDir: string;
  let config: string;
  let cliScratch: string;

  before(() => {
    cliScratch = mkdtempSync(path.join(tmpdir(), 'agenticos-continue-cli-'));
    runsDir = path.join(cliScratch, 'runs');
    lockDir = path.join(cliScratch, 'lock');
    config = path.join(cliScratch, 'config');
    mkdirSync(lockDir);
    mkdirSync(path.join(config, 'projects', 'C--fixtures-claude'), { recursive: true });
  });
  after(() => rmSync(cliScratch, { recursive: true, force: true }));

  /** Session claude « existante » dans le CLAUDE_CONFIG_DIR temporaire. */
  const addSession = (sid: string) => writeFileSync(path.join(config, 'projects', 'C--fixtures-claude', `${sid}.jsonl`), '{}\n');

  function env(extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
    const result = {
      ...process.env,
      AGENTICOS_RUNS_DIR: runsDir,
      AGENTICOS_LOCK_DIR: lockDir,
      AGENTICOS_CLAUDE: fakeClaude,
      CLAUDE_CONFIG_DIR: config,
      FAKE_CLAUDE_ARGS: path.join(cliScratch, 'args.json'),
      FAKE_CLAUDE_STDIN: path.join(cliScratch, 'stdin.txt'),
      FAKE_CLAUDE_CWD: path.join(cliScratch, 'cwd.txt'),
      FAKE_CLAUDE_CONFIG: path.join(cliScratch, 'config.txt'),
      ...extra,
    };
    // Herméticité : jamais de claude réel.
    assert.equal(result.AGENTICOS_CLAUDE, fakeClaude);
    return result;
  }

  function cliRun(args: string[], extra: NodeJS.ProcessEnv = {}, input?: string | Buffer) {
    const result = spawnSync(process.execPath, [cli, ...args], {
      cwd: tmpdir(), encoding: 'utf8', env: env(extra), ...(input !== undefined && { input }), timeout: 60_000,
    });
    return { code: result.status, stdout: result.stdout, stderr: result.stderr, id: /^Run (\S+)/m.exec(result.stdout)?.[1] };
  }

  const readMetaOf = (id: string) => JSON.parse(readFileSync(path.join(runsDir, id, 'meta.json'), 'utf8')) as RunMeta;
  const runCount = () => (existsSync(runsDir) ? readdirSync(runsDir).length : 0);

  /** Statut final relu dans meta.json (issue #32 : attente d'un fait, plafond anti-blocage seulement). */
  const waitFinal = (id: string): Promise<RunMeta> => waitRunFinal<RunMeta>(runsDir, id);

  /** Parent claude (faux claude), fini OK, session PARENT_SID, coût rapporté 0,1. */
  function launchParent(ticket: string): RunMeta {
    addSession(PARENT_SID);
    const result = cliRun(['run', 'agent', '--registry', registry, '--ticket', ticket], { FAKE_CLAUDE_SESSION_ID: PARENT_SID, FAKE_CLAUDE_COST: '0.1' });
    assert.equal(result.code, 0, result.stderr);
    return readMetaOf(result.id!);
  }

  /** Copie d'un meta.json existant sous un nouvel id, modifiée : préconditions sans lancer de run. */
  function fabricate(base: RunMeta, overrides: Partial<RunMeta>, suffix: string): string {
    const id = `${base.id.slice(0, 15)}-fab-${suffix}`;
    mkdirSync(path.join(runsDir, id));
    writeFileSync(path.join(runsDir, id, 'meta.json'), JSON.stringify({ ...base, id, ...overrides }));
    return id;
  }

  const promptFile = (content: string | Buffer, name = 'consigne.txt') => {
    const file = path.join(cliScratch, name);
    writeFileSync(file, content);
    return file;
  };

  it('modèle (#81) : parent lancé avec --modele opus → la suite part en opus et recopie modelChoice', async () => {
    addSession(PARENT_SID);
    const launched = cliRun(['run', 'agent', '--registry', registry, '--ticket', 'IDT-M', '--modele', 'opus'], { FAKE_CLAUDE_SESSION_ID: PARENT_SID });
    assert.equal(launched.code, 0, launched.stderr);
    const parent = readMetaOf(launched.id!);
    assert.equal(parent.modelChoice, 'opus');
    const result = cliRun(['continue', parent.id, '--prompt-file', promptFile('Suite.', 'modele.txt'), '--registry', registry]);
    assert.equal(result.code, 0, result.stderr);
    const suite = await waitFinal(result.id!);
    assert.equal(suite.modelChoice, 'opus');
    const args = JSON.parse(readFileSync(path.join(cliScratch, 'args.json'), 'utf8')) as string[];
    assert.deepEqual(args.slice(args.indexOf('--model'), args.indexOf('--model') + 2), ['--model', 'opus']);
  });

  it('#45 : une suite d’un run de déclencheur ne recopie pas `declencheur` (ni compté ni bloqué par les garde-fous)', async () => {
    addSession(PARENT_SID);
    const launched = cliRun(['run', 'agent', '--registry', registry, '--ticket', 'IDT-D', '--declencheur', 'sonde-jira', '--evenement', 'jira:IDT-D:recette'], { FAKE_CLAUDE_SESSION_ID: PARENT_SID });
    assert.equal(launched.code, 0, launched.stderr);
    const parent = readMetaOf(launched.id!);
    assert.equal((parent as unknown as { declencheur?: { cle: string } }).declencheur?.cle, 'jira:IDT-D:recette');
    const result = cliRun(['continue', parent.id, '--prompt-file', promptFile('Suite.', 'declencheur.txt'), '--registry', registry]);
    assert.equal(result.code, 0, result.stderr);
    const suite = await waitFinal(result.id!);
    assert.equal('declencheur' in suite, false);
    assert.equal(suite.parentRunId, parent.id);
  });

  it('AC-1 : suite par --prompt-file : liens, arguments exacts, stdin, cwd, config, coût différentiel', async () => {
    const parent = launchParent('IDT-1');
    assert.equal(parent.status, 'OK');
    assert.equal(parent.sessionId, PARENT_SID);
    assert.equal(parent.costUsd, 0.1);
    assert.equal(parent.reportedCostUsd, 0.1);
    const prompt = 'Suite accentuée : été\r\nDeuxième ligne {{now}} {{x}}';
    const result = cliRun(['continue', parent.id, '--prompt-file', promptFile(prompt), '--registry', registry], { FAKE_CLAUDE_COST: '0.3' });
    assert.equal(result.code, 0, result.stderr);
    const suite = await waitFinal(result.id!);
    assert.equal(suite.status, 'OK');
    assert.equal(suite.parentRunId, parent.id);
    assert.equal(suite.rootRunId, parent.id);
    assert.equal(suite.resumeSessionId, PARENT_SID);
    assert.equal((suite.action as { resume?: string }).resume, PARENT_SID);
    assert.notEqual(suite.sessionId, PARENT_SID, 'fork : nouvel identifiant');
    assert.equal(suite.reportedCostUsd, 0.3);
    assert.equal(suite.costUsd, 0.2);
    assert.deepEqual(suite.params, parent.params);
    const args = JSON.parse(readFileSync(path.join(cliScratch, 'args.json'), 'utf8')) as string[];
    assert.deepEqual(args, ['-p', '--output-format', 'stream-json', '--verbose', '--settings', '{"disableAllHooks":true}', '--model', 'test-model', '--strict-mcp-config', '--resume', PARENT_SID, '--fork-session', '--allowedTools', 'Read', 'Grep']);
    assert.ok(!args.some((arg) => /permission|dangerously/i.test(arg)));
    const preamble = readFileSync(path.join(root, 'prompts', '_statut.md'), 'utf8').trimEnd();
    assert.equal(readFileSync(path.join(cliScratch, 'stdin.txt'), 'utf8'), `${preamble}\n\nOutils proposables : aucun\n\n${prompt}`);
    assert.equal(readFileSync(path.join(cliScratch, 'cwd.txt'), 'utf8').toLowerCase(), parent.action.cwd.toLowerCase());
    assert.equal(readFileSync(path.join(cliScratch, 'config.txt'), 'utf8'), config);

    // Suite de la suite : racine conservée, coût différentiel par rapport à la suite, somme = dernier rapporté.
    addSession(suite.sessionId!);
    const next = cliRun(['continue', suite.id, '--registry', registry], { FAKE_CLAUDE_COST: '0.45' }, 'Encore.');
    assert.equal(next.code, 0, next.stderr);
    const third = await waitFinal(next.id!);
    assert.equal(third.rootRunId, parent.id);
    assert.equal(third.parentRunId, suite.id);
    assert.equal(third.costUsd, 0.15);
    assert.equal(Math.round((parent.costUsd! + suite.costUsd! + third.costUsd!) * 1e6) / 1e6, 0.45);
  });

  it('AC-1 : consigne par stdin ; doublon d’une suite en cours → code 4 ; run simple et autre parent non bloqués', async () => {
    const parent = launchParent('IDT-2');
    const goDir = mkdtempSync(path.join(cliScratch, 'go-'));
    const waiting = { FAKE_CLAUDE_SCENARIO: 'attend-go', FAKE_CLAUDE_GO: goDir };
    const first = cliRun(['continue', parent.id, '--detach', '--registry', registry], waiting, 'Reprends. GO=suite1');
    assert.equal(first.code, 0, first.stderr);
    const second = cliRun(['continue', parent.id, '--detach', '--registry', registry], waiting, 'Encore. GO=suite2');
    assert.equal(second.code, 4);
    assert.match(second.stdout, new RegExp(`^Doublon ${first.id}$`, 'm'));
    assert.match(second.stderr, /une suite de/);
    // Run simple de la même action et des mêmes paramètres que le parent : pas un doublon de la suite.
    const simple = cliRun(['run', 'agent', '--detach', '--registry', registry, '--ticket', 'IDT-2'], { FAKE_CLAUDE_SESSION_ID: PARENT_SID });
    assert.equal(simple.code, 0, simple.stderr);
    // Suite d'un autre parent : distincte.
    const other = launchParent('IDT-3');
    const third = cliRun(['continue', other.id, '--detach', '--registry', registry], {}, 'Autre.');
    assert.equal(third.code, 0, third.stderr);
    writeFileSync(path.join(goDir, 'go-suite1'), '');
    assert.equal((await waitFinal(first.id!)).status, 'OK');
    await waitFinal(simple.id!);
    await waitFinal(third.id!);
  });

  it('AC-1 : parent ARRETE ou TIMEOUT → note d’interruption en tête ; parent orphelin → ECHEC puis continué', async () => {
    const parent = launchParent('IDT-4');
    for (const status of ['ARRETE', 'TIMEOUT'] as const) {
      const id = fabricate(parent, { status }, status.toLowerCase());
      const result = cliRun(['continue', id, '--registry', registry], {}, 'Reprends.');
      assert.equal(result.code, 0, result.stderr);
      assert.match(readFileSync(path.join(cliScratch, 'stdin.txt'), 'utf8'), /\n\nNote d’iZy OS : .+\n\nReprends\.$/s);
    }
    const now = new Date().toISOString();
    const orphan = fabricate(parent, { status: 'EN_COURS', pid: 999_999, startedAt: now, createdAt: now, endedAt: null, cause: null }, 'orphelin');
    const result = cliRun(['continue', orphan, '--registry', registry], {}, 'Reprends.');
    assert.equal(result.code, 0, result.stderr);
    assert.equal(readMetaOf(orphan).status, 'ECHEC');
    assert.equal(readMetaOf(result.id!).parentRunId, orphan);
  });

  it('AC-2 : préconditions → code 2, message précis, aucun run créé', () => {
    const parent = launchParent('IDT-5');
    const otherRegistry = path.join(cliScratch, 'sans-agent.yaml');
    writeFileSync(otherRegistry, 'actions:\n  - { id: simple, label: S, runner: claude, prompt: P }\n');
    const now = new Date().toISOString();
    const cases: [string, string[], string | Buffer | undefined, RegExp][] = [
      ['EN_COURS', [fabricate(parent, { status: 'EN_COURS', pid: process.pid, startedAt: now, createdAt: now }, 'encours')], 'x', /run en cours/],
      ['script', [fabricate(parent, { runner: 'script' }, 'script')], 'x', /seul un run claude/],
      ['sans session', [fabricate(parent, { sessionId: null }, 'nosess')], 'x', /aucune session/],
      ['session hors motif', [fabricate(parent, { sessionId: '--x' }, 'badsess')], 'x', /identifiant de session invalide/],
      ['autre machine', [fabricate(parent, { host: 'AUTRE-PC' }, 'host')], 'x', /autre machine/],
      ['cwd disparu', [fabricate(parent, { action: { ...parent.action, cwd: path.join(cliScratch, 'absent') } }, 'cwd')], 'x', /dossier de travail introuvable/],
      ['session absente', [fabricate(parent, { sessionId: '0f8e2c1a-1111-4222-8333-000000000bad' }, 'nofile')], 'x', /session claude introuvable/],
      ['action retirée', [parent.id, '--registry', otherRegistry], 'x', /action retirée/],
      ['consigne vide', [parent.id], '', /consigne vide/],
      ['consigne d’espaces', [parent.id], '  \r\n\t', /consigne vide/],
      ['consigne > 64 Ko', [parent.id], 'x'.repeat(64 * 1024 + 1), /trop longue/],
      ['UTF-8 invalide', [parent.id], Buffer.from([0x41, 0xff, 0x42]), /UTF-8 invalide/],
      ['NUL', [parent.id], 'a\u0000b', /NUL/],
      ['prompt-file dossier', [parent.id, '--prompt-file', cliScratch], undefined, /pas un fichier ordinaire/],
      ['prompt-file > 64 Ko', [parent.id, '--prompt-file', promptFile('y'.repeat(64 * 1024 + 1), 'gros.txt')], undefined, /trop longue/],
      ['id inconnu', ['20261109-000000-agent-0000'], 'x', /run introuvable/],
      ['id invalide', ['../x'], 'x', /id de run invalide/],
      ['ancien id legacy:', ['legacy:2026-11-01T07:00|audit|OK'], 'x', /id de run invalide/],
    ];
    for (const [label, args, input, message] of cases) {
      const before = runCount();
      const withRegistry = args.includes('--registry') ? args : [...args, '--registry', registry];
      const result = cliRun(['continue', ...withRegistry], {}, input);
      assert.equal(result.code, 2, `${label} : ${result.stdout}${result.stderr}`);
      assert.match(result.stderr, message, label);
      assert.equal(runCount(), before, `${label} : aucun run créé`);
    }
    // Flag inconnu (dont --allowedTools : aucun moyen d'ajouter un outil avant M3).
    const before = runCount();
    assert.equal(cliRun(['continue', parent.id, '--allowedTools', 'Bash', '--registry', registry], {}, 'x').code, 2);
    assert.equal(runCount(), before);
  });

  it('AC-2 : entrée standard qui ne se ferme pas → « consigne non reçue »', async () => {
    const parent = launchParent('IDT-6');
    const before = runCount();
    const child = spawn(process.execPath, [cli, 'continue', parent.id, '--registry', registry], {
      env: env({ AGENTICOS_STDIN_TIMEOUT_MS: '500' }), stdio: ['pipe', 'pipe', 'pipe'],
    });
    child.stdin.write('début sans fin');
    let stderr = '';
    child.stderr.on('data', (chunk) => (stderr += chunk));
    const code = await new Promise<number | null>((resolve) => child.on('exit', resolve));
    child.stdin.destroy();
    assert.equal(code, 2);
    assert.match(stderr, /consigne non reçue/);
    assert.equal(runCount(), before);
  });

  it('AC-5 : reprise impossible → ECHEC « session introuvable »', async () => {
    const parent = launchParent('IDT-7');
    // Forme réelle : result en erreur dont `errors` porte le motif ; variante sans result : motif lu sur stderr.
    for (const scenario of ['session-introuvable', 'session-introuvable-sans-result']) {
      const result = cliRun(['continue', parent.id, '--registry', registry], { FAKE_CLAUDE_SCENARIO: scenario }, 'x');
      const suite = await waitFinal(result.id!);
      assert.equal(suite.status, 'ECHEC', scenario);
      assert.equal(suite.cause, 'session introuvable', scenario);
    }
  });

  it('AC-3 (CLI) : --replay-of noté sur la relance ; valeur invalide et --continue-of refusés', () => {
    const parent = launchParent('IDT-8');
    const replay = cliRun(['run', 'agent', '--registry', registry, '--ticket', 'IDT-8', `--replay-of=${parent.id}`], { FAKE_CLAUDE_SESSION_ID: PARENT_SID });
    assert.equal(replay.code, 0, replay.stderr);
    const meta = readMetaOf(replay.id!);
    assert.equal(meta.replayOf, parent.id);
    assert.equal(meta.parentRunId, null);
    assert.deepEqual(meta.params, parent.params);
    const before = runCount();
    assert.equal(cliRun(['run', 'simple', '--registry', registry, '--replay-of', '../x']).code, 2);
    assert.equal(cliRun(['run', 'simple', '--registry', registry, '--replay-of', 'legacy:2026-11-01T07:00|audit|OK']).code, 2, 'ancien id legacy: invalide');
    assert.equal(cliRun(['run', 'simple', '--registry', registry, '--continue-of', parent.id]).code, 2);
    assert.equal(runCount(), before);
  });
});
