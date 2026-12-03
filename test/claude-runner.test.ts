import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { before, describe, it } from 'node:test';
import type { ClaudeAction } from '../src/registry/schema.ts';
import { claudeArgs, claudeCommand, claudeEnv, findClaude } from '../src/runners/claude.ts';
import { LaunchError } from '../src/runners/process.ts';
import type { RunMeta } from '../src/runs/store.ts';

const root = path.join(import.meta.dirname, '..');
const cli = path.join(root, 'src', 'cli.ts');
const fixtures = path.join(import.meta.dirname, 'fixtures');
const registry = path.join(fixtures, 'claude', 'actions.yaml');
let runsDir: string;
let scratch: string;
let lockDir: string;

function run(args: string[], extraEnv: NodeJS.ProcessEnv = {}, removeEnv: string[] = []) {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    AGENTICOS_RUNS_DIR: runsDir,
    // Verrou de la file dans un dossier temporaire, jamais dans le vrai %LOCALAPPDATA%.
    AGENTICOS_LOCK_DIR: lockDir,
    AGENTICOS_CLAUDE: path.join(fixtures, 'fake-claude.mjs'),
    FAKE_CLAUDE_STDIN: path.join(scratch, 'stdin.txt'),
    FAKE_CLAUDE_ARGS: path.join(scratch, 'args.json'),
    ...extraEnv,
  };
  for (const name of removeEnv) delete env[name];
  const result = spawnSync(process.execPath, [cli, 'run', ...args], { cwd: tmpdir(), encoding: 'utf8', env });
  const id = /^Run (\S+)/m.exec(result.stdout)?.[1];
  assert.ok(id, `aucun run créé : ${result.stdout}${result.stderr}`);
  const meta = JSON.parse(readFileSync(path.join(runsDir, id, 'meta.json'), 'utf8')) as RunMeta;
  const report = readFileSync(path.join(runsDir, id, 'report.md'), 'utf8');
  const transcript = readFileSync(path.join(runsDir, id, 'transcript.jsonl'), 'utf8');
  return { code: result.status, meta, report, transcript };
}

before(() => {
  runsDir = mkdtempSync(path.join(tmpdir(), 'agenticos-claude-runs-'));
  scratch = mkdtempSync(path.join(tmpdir(), 'agenticos-claude-scratch-'));
  lockDir = mkdtempSync(path.join(tmpdir(), 'agenticos-claude-lock-'));
});

describe('claudeArgs', () => {
  const base: ClaudeAction = {
    id: 'a', label: 'A', runner: 'claude', provider: 'P', cwd: '.', params: [], timeoutMs: 1, outputs: [], allowedTools: [],
    prompt: 'x', source: { file: 'f', line: 1 },
  };
  it('ne passe que le format, le modèle et les outils déclarés', () => {
    assert.deepEqual(claudeArgs(base), ['-p', '--output-format', 'stream-json', '--verbose', '--settings', '{"disableAllHooks":true}', '--strict-mcp-config']);
    assert.deepEqual(
      claudeArgs({ ...base, allowedTools: ['Read', 'Grep'], model: 'opus' }),
      ['-p', '--output-format', 'stream-json', '--verbose', '--settings', '{"disableAllHooks":true}', '--model', 'opus', '--strict-mcp-config', '--allowedTools', 'Read', 'Grep'],
    );
  });

  it('hooks (ADR-0033) : coupés par défaut et pour `none`, gardés pour `keep` ; valeur relue invalide → LaunchError', () => {
    const noHooks = ['-p', '--output-format', 'stream-json', '--verbose', '--settings', '{"disableAllHooks":true}', '--strict-mcp-config'];
    assert.deepEqual(claudeArgs(base), noHooks);
    assert.deepEqual(claudeArgs({ ...base, hooks: 'none' }), noHooks);
    assert.deepEqual(claudeArgs({ ...base, hooks: 'keep' }), ['-p', '--output-format', 'stream-json', '--verbose', '--strict-mcp-config']);
    for (const hooks of ['tout', '--x', 42, null]) {
      assert.throws(() => claudeArgs({ ...base, hooks } as unknown as ClaudeAction), LaunchError, String(hooks));
    }
  });

  it('journal de débogage (#85) : --debug-file juste après --verbose ; chemin relatif ou en forme d’option refusé', () => {
    const file = path.join(tmpdir(), 'un-run', 'claude-debug.log');
    assert.deepEqual(claudeArgs(base, undefined, file), ['-p', '--output-format', 'stream-json', '--verbose', '--settings', '{"disableAllHooks":true}', '--debug-file', file, '--strict-mcp-config']);
    for (const bad of ['claude-debug.log', '-x', '--dangerously-skip-permissions', `${file}\n--x`]) {
      assert.throws(() => claudeArgs(base, undefined, bad), LaunchError, JSON.stringify(bad));
    }
  });

  it('environnement (ADR-0020) : sans claudeai, connecteurs coupés ; avec claudeai, jeton longue durée retiré', () => {
    const base = { PATH: 'p', CLAUDE_CODE_OAUTH_TOKEN: 'jeton', ENABLE_CLAUDEAI_MCP_SERVERS: 'true' };
    const closed = claudeEnv({ mcp: undefined, allowedTools: [] }, base);
    assert.equal(closed.ENABLE_CLAUDEAI_MCP_SERVERS, 'false');
    assert.equal(closed.CLAUDE_CODE_OAUTH_TOKEN, 'jeton', 'run sans connecteur : le jeton reste');
    const open = claudeEnv({ mcp: 'claudeai', allowedTools: [] }, base);
    assert.equal(open.CLAUDE_CODE_OAUTH_TOKEN, undefined, 'le jeton de setup-token ne porte pas les connecteurs');
    assert.equal(open.ENABLE_CLAUDEAI_MCP_SERVERS, 'true');
    assert.equal(open.PATH, 'p');
    assert.equal(base.CLAUDE_CODE_OAUTH_TOKEN, 'jeton', 'base intacte');
  });

  it('environnement : les outils Artifact déclarés sont allumés, coupés par défaut en claude -p', () => {
    const base = { PATH: 'p' };
    assert.equal(claudeEnv({ mcp: undefined, allowedTools: ['Read'] }, base).CLAUDE_CODE_ARTIFACT, undefined);
    assert.equal(claudeEnv({ mcp: 'claudeai', allowedTools: ['ArtifactData'] }, base).CLAUDE_CODE_ARTIFACT, '1');
    assert.equal(claudeEnv({ mcp: 'claudeai', allowedTools: ['Artifact', 'Read'] }, base).CLAUDE_CODE_ARTIFACT, '1');
    assert.equal(claudeEnv({ mcp: undefined, allowedTools: ['ArtifactComments'] }, base).CLAUDE_CODE_ARTIFACT, '1');
    assert.equal(claudeEnv({ mcp: undefined, allowedTools: ['Bash(ArtifactData *)'] }, base).CLAUDE_CODE_ARTIFACT, undefined, 'nom exact seulement');
    assert.equal(claudeEnv({ mcp: undefined, allowedTools: 'ArtifactData' as unknown as string[] }, base).CLAUDE_CODE_ARTIFACT, undefined, 'instantané invalide : rien');
  });

  it('agent (ADR-0021) : --agent après l’isolement, Agent et Task interdits sauf déclarés ; nom en forme d’option refusé', () => {
    assert.deepEqual(
      claudeArgs({ ...base, agent: 'product-agent-delivery', allowedTools: ['Read'] }),
      ['-p', '--output-format', 'stream-json', '--verbose', '--settings', '{"disableAllHooks":true}', '--strict-mcp-config', '--agent', 'product-agent-delivery',
        '--disallowedTools', 'Agent', 'Task', '--allowedTools', 'Read'],
    );
    assert.deepEqual(
      claudeArgs({ ...base, agent: 'product-agent-refinement', mcp: 'claudeai', allowedTools: ['Task'] }),
      ['-p', '--output-format', 'stream-json', '--verbose', '--settings', '{"disableAllHooks":true}', '--agent', 'product-agent-refinement', '--allowedTools', 'Task'],
    );
    for (const agent of ['--dangerously-skip-permissions', '-p', 'Majuscule', '', 'a b', 42]) {
      assert.throws(() => claudeArgs({ ...base, agent } as unknown as ClaudeAction), LaunchError, String(agent));
    }
  });

  it('sonde (ADR-0054, complément de D322) : exécution, écriture, Web et sous-agents interdits sauf déclarés', () => {
    const rule = [{ evenement: 'suivi-qa', action: 'cible', params: { date: '{{ref}}' } }];
    const forbidden = ['Bash', 'PowerShell', 'Edit', 'Write', 'NotebookEdit', 'WebFetch', 'WebSearch', 'Agent', 'Task'];
    assert.deepEqual(
      claudeArgs({ ...base, mcp: 'claudeai', declenche: rule, allowedTools: ['mcp__x__outlook_calendar_search'] } as ClaudeAction),
      ['-p', '--output-format', 'stream-json', '--verbose', '--settings', '{"disableAllHooks":true}', '--disallowedTools', ...forbidden,
        '--allowedTools', 'mcp__x__outlook_calendar_search'],
    );
    // Un outil déclaré par la sonde, nom exact ou règle `Outil(...)`, n'est pas interdit.
    const args = claudeArgs({ ...base, declenche: rule, allowedTools: ['Bash(git status)', 'Edit'] } as ClaudeAction);
    const list = args.slice(args.indexOf('--disallowedTools') + 1, args.indexOf('--allowedTools'));
    assert.deepEqual(list, forbidden.filter((tool) => tool !== 'Bash' && tool !== 'Edit'));
    // Avec une fiche d'agent : une seule option, Agent et Task une fois.
    const withAgent = claudeArgs({ ...base, agent: 'product-agent-delivery', declenche: rule, allowedTools: ['Read'] } as ClaudeAction);
    assert.equal(withAgent.filter((a) => a === '--disallowedTools').length, 1);
    assert.deepEqual(withAgent.slice(withAgent.indexOf('--disallowedTools') + 1, withAgent.indexOf('--allowedTools')),
      ['Agent', 'Task', 'Bash', 'PowerShell', 'Edit', 'Write', 'NotebookEdit', 'WebFetch', 'WebSearch']);
    // Lectures de l'écran « Aujourd'hui » (ADR-0055) : même bornage qu'une sonde, sans declenche.
    for (const provides of ['agenda', 'attentes'] as const) {
      const read = claudeArgs({ ...base, mcp: 'claudeai', provides, allowedTools: ['mcp__x__outlook_calendar_search'] } as ClaudeAction);
      assert.deepEqual(read.slice(read.indexOf('--disallowedTools') + 1, read.indexOf('--allowedTools')), forbidden, provides);
    }
    assert.equal(claudeArgs({ ...base, provides: 'todo', allowedTools: ['Read'] } as ClaudeAction).includes('--disallowedTools'), false, 'la to-do garde ses arguments');
    // Sans declenche (ou table vide) : arguments inchangés, aucune interdiction.
    assert.equal(claudeArgs({ ...base, allowedTools: ['Read'] }).includes('--disallowedTools'), false);
    assert.equal(claudeArgs({ ...base, declenche: [], allowedTools: ['Read'] } as ClaudeAction).includes('--disallowedTools'), false);
  });

  it('suite autorisée (ADR-0024) : --agent general-purpose remplace la fiche que la reprise garderait ; Agent et Task interdits sauf déclarés', () => {
    assert.deepEqual(
      claudeArgs({ ...base, chief: true, mcp: 'claudeai', allowedTools: ['Read', 'mcp__x__createJiraIssue'] }),
      ['-p', '--output-format', 'stream-json', '--verbose', '--settings', '{"disableAllHooks":true}', '--agent', 'general-purpose', '--disallowedTools', 'Agent', 'Task',
        '--allowedTools', 'Read', 'mcp__x__createJiraIssue'],
    );
    assert.deepEqual(
      claudeArgs({ ...base, chief: true, allowedTools: ['Agent'] }),
      ['-p', '--output-format', 'stream-json', '--verbose', '--settings', '{"disableAllHooks":true}', '--strict-mcp-config', '--agent', 'general-purpose', '--allowedTools', 'Agent'],
    );
    // Un `agent` trafiqué dans l'instantané d'une suite chef ne passe pas : elle n'a que l'agent neutre.
    assert.deepEqual(
      claudeArgs({ ...base, chief: true, agent: 'product-agent-refinement', allowedTools: ['Read'] }),
      ['-p', '--output-format', 'stream-json', '--verbose', '--settings', '{"disableAllHooks":true}', '--strict-mcp-config', '--agent', 'general-purpose',
        '--disallowedTools', 'Agent', 'Task', '--allowedTools', 'Read'],
    );
  });

  it('instantané trafiqué (allowedTools ou model en forme d’option, de type faux, à contrôle) → LaunchError, claude jamais lancé', () => {
    const forged: unknown[] = [
      { allowedTools: ['Bash', '--une-option'] },
      { allowedTools: ['-p'] },
      { allowedTools: [''] },
      { allowedTools: ['Read\nBash'] },
      { allowedTools: ['Read\u0007'] },
      { allowedTools: ['Read\u2028'] },
      { allowedTools: [42] },
      { allowedTools: 'Bash' },
      { allowedTools: null },
      { model: '--quelque-chose' },
      { model: '-x' },
      { model: 'opus\n--dangerously-skip-permissions' },
      { model: 'opus extra' },
      { model: 42 },
      { model: 'x'.repeat(201) },
    ];
    for (const patch of forged) {
      assert.throws(() => claudeArgs({ ...base, ...(patch as Partial<ClaudeAction>) }), LaunchError, JSON.stringify(patch));
    }
  });

  it('règles réelles des manifestes acceptées (espaces, guillemets, barres inverses, parenthèses, *, //c/…) ; modèles usuels acceptés', () => {
    const rules = [
      'Skill(specs-reader:specs-reader)', 'Task', 'Agent', 'Artifact',
      'Bash(node "C:\\Users\\Arnaud\\.claude\\plugins\\cache\\isybuy-produit\\specs-reader\\*)',
      'Bash(node "/c/Users/Arnaud/iSYBUY/TEAM - Equipe PRODUIT - Documents/Outils/Claude/Plugins/Specs-Reader/*)',
      'Edit(//c/Users/Arnaud/OneDrive - iSYBUY/Documents/Claude/Projets/AgentPO/specs/**)', 'Edit(/journal/mesures.md)',
      'Bash(graphify query *)', 'PowerShell(python "C:\\dev\\code-prod-graphify\\scripts\\refinement_cartographe.py" *)',
      'mcp__claude_ai_Atlassian_MCP__editJiraIssue',
    ];
    assert.deepEqual(claudeArgs({ ...base, allowedTools: rules }).slice(-rules.length - 1), ['--allowedTools', ...rules]);
    for (const model of ['opus', 'sonnet', 'claude-opus-5-5', 'claude-sonnet-4-5-20250929', 'opus[1m]', 'us.anthropic.claude:1', 'm_1']) {
      assert.deepEqual(claudeArgs({ ...base, model }).slice(6, 8), ['--model', model], model);
    }
  });
});

describe('agenticos run (runner claude)', () => {
  it('AC-1 : run complet avec statut, coût, session et transcript', () => {
    const { code, meta, report, transcript } = run(['agent', '--registry', registry, '--ticket', 'IDT-42']);
    assert.equal(code, 0);
    assert.equal(meta.status, 'OK');
    assert.equal(meta.cause, 'tout est produit');
    assert.equal(meta.sessionId, 'sess-1234');
    assert.equal(meta.costUsd, 0.4321);
    assert.equal(meta.exitCode, 0);
    assert.ok(meta.childPid);
    assert.ok(typeof meta.bootMs === 'number' && meta.bootMs >= 0 && meta.bootMs < 60_000, `bootMs (ADR-0033) : ${meta.bootMs}`);
    const events = transcript.trim().split('\n').map((line) => JSON.parse(line));
    assert.deepEqual(events.map((event) => event.event?.type), ['system', 'assistant', 'result']);
    assert.ok(events.every((event) => event.stream === 'claude' && !Number.isNaN(Date.parse(event.t))));
    assert.match(report, /^cout: 0\.4321$/m);
    assert.match(report, /^session_id: sess-1234$/m);
    assert.match(report, /---\n\nSTATUT: OK — tout est produit\n\n## Rapport\nÉté accentué\.\n$/);
  });

  it('AC-2 : préambule, ligne des outils proposables, puis consigne substituée sur stdin, rien dans la ligne de commande', () => {
    const { meta } = run(['agent', '--registry', registry, '--ticket', 'IDT-42']);
    const stdin = readFileSync(path.join(scratch, 'stdin.txt'), 'utf8');
    const preamble = readFileSync(path.join(root, 'prompts', '_statut.md'), 'utf8').trimEnd();
    const consigne = 'Analyse le ticket IDT-42.\nÉcris un rapport détaillé, sans mise en forme superflue.\n';
    assert.equal(stdin, `${preamble}\n\nOutils proposables : aucun\n\n${consigne}`);
    const args = JSON.parse(readFileSync(path.join(scratch, 'args.json'), 'utf8')) as string[];
    assert.ok(args.every((arg) => !arg.includes('IDT-42') && !arg.includes('Analyse')));
    assert.ok(meta.action.runner === 'claude');
    assert.equal(meta.action.runner === 'claude' && meta.action.prompt, consigne);
    assert.equal(meta.action.runner === 'claude' && meta.action.promptFile, path.join(fixtures, 'claude', 'consigne.md'));
  });

  it('AC-3 : arguments exacts, aucun contournement des permissions', () => {
    run(['agent', '--registry', registry, '--ticket', 'X']);
    const args = JSON.parse(readFileSync(path.join(scratch, 'args.json'), 'utf8')) as string[];
    assert.deepEqual(args, ['-p', '--output-format', 'stream-json', '--verbose', '--settings', '{"disableAllHooks":true}', '--model', 'test-model', '--strict-mcp-config', '--allowedTools', 'Read', 'Grep']);
    for (const forbidden of ['bypassPermissions', '--dangerously-skip-permissions', '--permission-mode']) {
      assert.ok(!args.includes(forbidden));
    }
  });

  it('journal de débogage (#85) : claudeDebugLog vrai → --debug-file vers claude-debug.log du dossier du run', () => {
    const config = path.join(scratch, 'config-debug.yaml');
    writeFileSync(config, 'claudeDebugLog: true\n');
    const { meta } = run(['agent', '--registry', registry, '--ticket', 'X'], { AGENTICOS_CONFIG: config });
    const args = JSON.parse(readFileSync(path.join(scratch, 'args.json'), 'utf8')) as string[];
    const debugFile = path.join(runsDir, meta.id, 'claude-debug.log');
    assert.deepEqual(args.slice(0, 8), ['-p', '--output-format', 'stream-json', '--verbose', '--settings', '{"disableAllHooks":true}', '--debug-file', debugFile]);
    assert.match(readFileSync(debugFile, 'utf8'), /\[DEBUG\] faux claude/);
  });

  it('modèle (#81) : action sans model: → defaultModel (sonnet) ; aucun modelChoice écrit', () => {
    const { meta } = run(['simple', '--registry', registry]);
    const args = JSON.parse(readFileSync(path.join(scratch, 'args.json'), 'utf8')) as string[];
    assert.deepEqual(args.slice(args.indexOf('--model'), args.indexOf('--model') + 2), ['--model', 'sonnet']);
    assert.equal(meta.action.runner === 'claude' && meta.action.model, 'sonnet');
    assert.ok(!Object.hasOwn(meta, 'modelChoice'));
  });

  it('modèle (#81) : --modele opus passe avant le manifeste et s’écrit dans modelChoice', () => {
    const { meta } = run(['agent', '--registry', registry, '--ticket', 'X', '--modele', 'opus']);
    const args = JSON.parse(readFileSync(path.join(scratch, 'args.json'), 'utf8')) as string[];
    assert.deepEqual(args.slice(args.indexOf('--model'), args.indexOf('--model') + 2), ['--model', 'opus']);
    assert.equal(meta.modelChoice, 'opus');
    assert.deepEqual(meta.params, { ticket: 'X' });
  });

  it('modèle (#81) : defaultModel inherit → aucun --model pour une action sans model:', () => {
    const config = path.join(scratch, 'config-inherit.yaml');
    writeFileSync(config, 'defaultModel: inherit\n');
    run(['simple', '--registry', registry], { AGENTICOS_CONFIG: config });
    const args = JSON.parse(readFileSync(path.join(scratch, 'args.json'), 'utf8')) as string[];
    assert.ok(!args.includes('--model'));
  });

  it('modèle (#81) : modèle de system/init et coût par modèle de result.modelUsage dans meta.json et le CR', () => {
    const { meta, report } = run(['simple', '--registry', registry], { FAKE_CLAUDE_SCENARIO: 'modeles' });
    assert.equal(meta.status, 'OK');
    assert.equal(meta.model, 'claude-sonnet-5-5');
    assert.deepEqual(meta.costByModel, { 'claude-sonnet-5-5': 0.4234567, 'claude-haiku-5-5': 0.0265433 });
    assert.match(report, /^modele: claude-sonnet-5-5$/m);
    const plain = run(['simple', '--registry', registry]);
    assert.equal(plain.meta.model, 'claude-test');
    assert.equal(plain.meta.costByModel ?? null, null);
  });

  it('modèle (#81) : --modele hors liste, en double ou avec --questions-from → code 2, aucun run', () => {
    const env = { ...process.env, AGENTICOS_RUNS_DIR: runsDir, AGENTICOS_LOCK_DIR: lockDir, AGENTICOS_CLAUDE: path.join(fixtures, 'fake-claude.mjs') };
    const cases: [string[], RegExp][] = [
      [['simple', '--registry', registry, '--modele', 'gpt'], /--modele : haiku, sonnet ou opus/],
      [['simple', '--registry', registry, '--modele=claude-opus-5-5'], /--modele : haiku, sonnet ou opus/],
      [['simple', '--registry', registry, '--modele', 'opus', '--modele', 'haiku'], /--modele donné deux fois/],
      [['simple', '--registry', registry, '--modele', 'opus', '--questions-from', '20261130-100000-a-1234', '--expect', 'a'.repeat(64)], /--questions-from exclut --modele/],
    ];
    for (const [args, message] of cases) {
      const result = spawnSync(process.execPath, [cli, 'run', ...args], { cwd: tmpdir(), encoding: 'utf8', env });
      assert.equal(result.status, 2, `${args.join(' ')} : ${result.stderr}`);
      assert.match(result.stderr, message);
      assert.doesNotMatch(result.stdout, /^Run /m);
    }
  });

  it('AC-4 : sans ligne STATUT en tête → INCONNU, code 3', () => {
    const { code, meta } = run(['simple', '--registry', registry], { FAKE_CLAUDE_SCENARIO: 'sans-statut' });
    assert.equal(code, 3);
    assert.equal(meta.status, 'INCONNU');
  });

  it('AC-4 : is_error → ECHEC avec le subtype', () => {
    const { code, meta } = run(['simple', '--registry', registry], { FAKE_CLAUDE_SCENARIO: 'erreur' });
    assert.equal(code, 1);
    assert.equal(meta.status, 'ECHEC');
    assert.equal(meta.cause, 'error_max_turns');
  });

  it('AC-4 : sortie sans result → ECHEC avec code et stderr', () => {
    const { code, meta, report } = run(['simple', '--registry', registry], { FAKE_CLAUDE_SCENARIO: 'sans-resultat' });
    assert.equal(code, 1);
    assert.equal(meta.status, 'ECHEC');
    assert.equal(meta.cause, 'claude sorti en code 1 : API Error: 529 overloaded');
    assert.match(report, /API Error: 529 overloaded/);
    assert.equal(meta.sessionId, 'sess-1234', 'session lue sur l’événement init');
  });

  it('AC-4 : claude introuvable → ECHEC sans lancement', () => {
    const missing = path.join(scratch, 'absent', 'claude.exe');
    const { code, meta } = run(['simple', '--registry', registry], { AGENTICOS_CLAUDE: missing });
    assert.equal(code, 1);
    assert.equal(meta.cause, `claude introuvable : ${missing}`);
    assert.equal(meta.childPid, null);
  });

  it('AC-4 : claude bloqué → TIMEOUT', () => {
    const { code, meta, report } = run(['lent', '--registry', registry], { FAKE_CLAUDE_SCENARIO: 'bloque' });
    assert.equal(code, 1);
    assert.equal(meta.status, 'TIMEOUT');
    assert.match(report, /a dépassé 2s/);
  });

  it('AC-7 : EPIPE, préambule absent, APPDATA absent → ECHEC avec la vraie cause', () => {
    const big = path.join(scratch, 'grosse.yaml');
    writeFileSync(path.join(scratch, 'grosse.md'), 'x'.repeat(2 * 1024 * 1024));
    writeFileSync(big, 'actions:\n  - { id: grosse, label: Grosse, runner: claude, prompt_file: grosse.md }\n');
    const epipe = run(['grosse', '--registry', big], { FAKE_CLAUDE_SCENARIO: 'ferme-tot' });
    assert.equal(epipe.meta.status, 'ECHEC');
    assert.equal(epipe.meta.cause, 'claude sorti en code 1 : fermé avant lecture');
    assert.match(epipe.transcript, /écriture de la consigne interrompue/);

    const noPreamble = run(['simple', '--registry', registry], { AGENTICOS_PREAMBLE: path.join(scratch, 'absent.md') });
    assert.equal(noPreamble.meta.cause, `préambule introuvable : ${path.join(scratch, 'absent.md')}`);

    // Aucune voie de recherche : sans USERPROFILE ni PATH, jamais le vrai claude de la machine.
    const noAppData = run(['simple', '--registry', registry], {}, ['APPDATA', 'AGENTICOS_CLAUDE', 'USERPROFILE', 'PATH', 'Path']);
    assert.equal(noAppData.meta.cause, 'claude introuvable, cherché dans : dossier npm global, installateur natif (.local\\bin), PATH');
    for (const result of [epipe, noPreamble, noAppData]) assert.doesNotMatch(result.meta.cause ?? '', /worker disparu/);
  });

  it('AC-8 : refus de permission tracés dans meta.json et le CR', () => {
    const { code, meta, report } = run(['simple', '--registry', registry], { FAKE_CLAUDE_SCENARIO: 'refus' });
    assert.equal(code, 0, 'le verdict de l’agent reste OK');
    assert.equal(meta.permissionDenials?.length, 2);
    assert.match(report, /## Permissions refusées\n\n- `mcp__claude_ai_Atlassian_MCP__editJiraIssue` : `\{"issueIdOrKey":"IDT-1"/);
    assert.match(report, /- `Write` : `\{"file_path":"journal\/mesures\.md"\}`/);
  });
});

describe('recherche de claude (findClaude, claudeCommand)', () => {
  const appdata = path.join('C:', 'Users', 'u', 'AppData', 'Roaming');
  const npmExe = path.join(appdata, 'npm', 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe');
  const nativeExe = path.join('C:', 'Users', 'u', '.local', 'bin', 'claude.exe');
  const pathDir = path.join('C:', 'Outils', 'bin');
  const pathExe = path.join(pathDir, 'claude.exe');
  const baseEnv = { APPDATA: appdata, USERPROFILE: path.join('C:', 'Users', 'u'), PATH: [path.join('C:', 'Autre'), pathDir].join(path.delimiter) };
  const fsOf = (...files: string[]) => (file: string) => files.includes(file);
  const nothingFound = 'claude introuvable, cherché dans : dossier npm global, installateur natif (.local\\bin), PATH';

  it('chaque voie : npm, natif, PATH', () => {
    assert.deepEqual(findClaude(baseEnv, fsOf(npmExe)), { path: npmExe, via: 'npm', tried: ['npm'] });
    assert.deepEqual(findClaude(baseEnv, fsOf(nativeExe)), { path: nativeExe, via: 'natif', tried: ['npm', 'natif'] });
    assert.deepEqual(findClaude(baseEnv, fsOf(pathExe)), { path: pathExe, via: 'path', tried: ['npm', 'natif', 'path'] });
  });

  it('ordre de priorité : env > npm > natif > PATH', () => {
    const all = fsOf('/fake/claude.mjs', npmExe, nativeExe, pathExe);
    assert.equal(findClaude({ ...baseEnv, AGENTICOS_CLAUDE: '/fake/claude.mjs' }, all).via, 'env');
    assert.equal(findClaude(baseEnv, all).via, 'npm');
    assert.equal(findClaude(baseEnv, fsOf(nativeExe, pathExe)).via, 'natif');
  });

  it('AGENTICOS_CLAUDE défini mais introuvable : erreur, aucune autre voie', () => {
    const env = { ...baseEnv, AGENTICOS_CLAUDE: '/fake/absent.exe' };
    assert.deepEqual(findClaude(env, fsOf(npmExe, nativeExe, pathExe)), { path: null, via: null, tried: ['env'] });
    assert.throws(() => claudeCommand(env, fsOf(npmExe)), (error: unknown) => error instanceof LaunchError && error.message === 'claude introuvable : /fake/absent.exe');
  });

  it('claude.cmd et claude.ps1 seuls dans PATH : ignorés', () => {
    const exists = fsOf(path.join(pathDir, 'claude.cmd'), path.join(pathDir, 'claude.ps1'));
    assert.equal(findClaude(baseEnv, exists).path, null);
  });

  it('WindowsApps, entrées vides ou relatives de PATH : ignorés', () => {
    const apps = path.join('C:', 'Users', 'u', 'AppData', 'Local', 'Microsoft', 'WindowsApps');
    const env = { ...baseEnv, PATH: [apps, '', 'relatif', '.', pathDir].join(path.delimiter) };
    const seen: string[] = [];
    const result = findClaude(env, (file) => { seen.push(file); return file === pathExe; });
    assert.equal(result.path, pathExe);
    assert.ok(!seen.some((file) => file.includes('WindowsApps') || file.startsWith('relatif') || file === 'claude.exe'), 'dossiers ignorés jamais sondés');
    assert.equal(findClaude({ ...baseEnv, PATH: apps }, fsOf(path.join(apps, 'claude.exe'))).path, null);
  });

  it('rien trouvé : LaunchError qui liste les voies, sans la valeur de PATH', () => {
    assert.throws(() => claudeCommand(baseEnv, fsOf()), (error: unknown) => error instanceof LaunchError
      && error.message === nothingFound && !error.message.includes('Outils'));
  });

  it('claudeCommand : .mjs lancé par node, binaire lancé tel quel', () => {
    assert.deepEqual(claudeCommand({ AGENTICOS_CLAUDE: '/fake/claude.mjs' }, fsOf('/fake/claude.mjs')), { command: process.execPath, prefix: ['/fake/claude.mjs'] });
    assert.deepEqual(claudeCommand(baseEnv, fsOf(nativeExe)), { command: nativeExe, prefix: [] });
  });
});
