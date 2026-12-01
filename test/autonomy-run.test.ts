// Échelle d'autonomie de bout en bout (#44, ADR-0047) : `agenticos autonomie`, geste automatique lancé par le worker,
// `continue --auto` qui fait foi. Tests de garde : aucun outil accordé sans accord enregistré ; règles d'outil passées
// au faux claude = chaînes du registre ; action sans niveau = rien de plus dans son meta.json. Jamais de claude réel.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { proposalsFingerprint, readProposals } from '../src/runs/proposals.ts';
import { waitUntil } from './helpers/wait.ts';

const root = path.join(import.meta.dirname, '..');
const cli = path.join(root, 'src', 'cli.ts');
const fakeClaude = path.join(import.meta.dirname, 'fixtures', 'fake-claude.mjs');
const SID = '0f8e2c1a-1111-4222-8333-44445555cccc';
const CHILD_SID = '0f8e2c1a-1111-4222-8333-44445555ffff';
const GRANDCHILD_SID = '0f8e2c1a-1111-4222-8333-44445555eeee';
const T1 = 'mcp__claude_ai_Atlassian_MCP__editJiraIssue';
const T2 = 'mcp__claude_ai_Atlassian_MCP__addOrEditJiraIssueComment';
const T3 = 'mcp__claude_ai_Atlassian_MCP__createJiraIssue';

let scratch: string;
let registryFile: string;
let runsDir: string;
let stateDir: string;
let lockDir: string;
let claudeConfig: string;
let configFile: string;
let out: string;
const autonomyFile = () => path.join(stateDir, 'autonomie.json');

before(() => {
  scratch = mkdtempSync(path.join(tmpdir(), 'agenticos-autonomy-run-'));
  const regDir = path.join(scratch, 'reg');
  runsDir = path.join(scratch, 'runs');
  stateDir = path.join(scratch, 'state');
  lockDir = path.join(scratch, 'lock');
  claudeConfig = path.join(scratch, 'claude');
  out = path.join(scratch, 'out');
  for (const dir of [regDir, stateDir, lockDir, out, path.join(claudeConfig, 'projects', 'p')]) mkdirSync(dir, { recursive: true });
  for (const sid of [SID, CHILD_SID, GRANDCHILD_SID]) writeFileSync(path.join(claudeConfig, 'projects', 'p', `${sid}.jsonl`), '{}\n');
  registryFile = path.join(regDir, 'actions.yaml');
  const tools = `proposable_tools: [${T1}, ${T2}]`;
  writeFileSync(registryFile, ['actions:',
    ...['plain', 'rep-auto', 'rep-pause', 'val-noacc', 'val-acc', 'manual'].map((id) => `  - { id: ${id}, label: ${id}, runner: claude, prompt: Bonjour., ${tools} }`),
    ''].join('\n'));
  configFile = path.join(scratch, 'config.yaml');
  // Le worker lit le registre de la configuration : jamais un chemin relu d'un meta.json (ADR-0015).
  writeFileSync(configFile, `registry: ${registryFile}\noperatorName: Arnaud\n`);
});
after(() => rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));

function env(extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return {
    ...process.env,
    AGENTICOS_RUNS_DIR: runsDir, AGENTICOS_STATE_DIR: stateDir, AGENTICOS_LOCK_DIR: lockDir, AGENTICOS_CONFIG: configFile,
    AGENTICOS_CLAUDE: fakeClaude, CLAUDE_CONFIG_DIR: claudeConfig, FAKE_CLAUDE_SESSION_ID: SID,
    FAKE_CLAUDE_ARGS: path.join(out, 'args.json'), FAKE_CLAUDE_STDIN: path.join(out, 'stdin.txt'),
    ...extra,
  };
}

function cliRun(args: string[], extra: NodeJS.ProcessEnv = {}) {
  const result = spawnSync(process.execPath, [cli, ...args], { cwd: tmpdir(), encoding: 'utf8', env: env(extra), timeout: 90_000 });
  return { code: result.status, stdout: result.stdout, stderr: result.stderr, id: /^Run (\S+)/m.exec(result.stdout)?.[1] };
}

const metaOf = (id: string) => JSON.parse(readFileSync(path.join(runsDir, id, 'meta.json'), 'utf8')) as Record<string, any>;
const transcriptOf = (id: string) => readFileSync(path.join(runsDir, id, 'transcript.jsonl'), 'utf8');
/** Le worker a fini sa fin de run (geste automatique puis toast, coupé en test) : la ligne du toast est la dernière. */
const workerDone = (id: string) => waitUntil(() => transcriptOf(id).includes('toast Windows'), { what: `fin du worker de ${id}`, ceilingMs: 60_000 });
const childrenOf = (parent: string): string[] => readdirSync(runsDir).filter((name) => {
  try {
    return metaOf(name).parentRunId === parent;
  } catch {
    return false;
  }
});

function setAutonomy(actions: Record<string, unknown>, pause: unknown = null) {
  writeFileSync(autonomyFile(), JSON.stringify({ schemaVersion: 1, pause, actions }), 'utf8');
}
const automatic = (accords: string[] = []) => ({ niveau: 'automatique', depuis: new Date(Date.now() - 60_000).toISOString(), accords: accords.map((outil) => ({ outil, at: new Date().toISOString() })) });

async function launch(action: string, scenario: string) {
  const result = cliRun(['run', action, '--registry', registryFile], { FAKE_CLAUDE_SCENARIO: scenario });
  assert.ok(result.id, result.stderr);
  await workerDone(result.id);
  return result.id;
}

describe('agenticos autonomie', () => {
  it('niveau, accord, pause écrits ; outil hors proposable_tools refusé ; fichier illisible jamais écrasé', () => {
    rmSync(autonomyFile(), { force: true });
    assert.equal(cliRun(['autonomie', 'plain', '--niveau', 'automatique', '--registry', registryFile]).code, 0);
    let file = JSON.parse(readFileSync(autonomyFile(), 'utf8'));
    assert.equal(file.actions.plain.niveau, 'automatique');
    assert.ok(file.actions.plain.depuis);
    assert.equal(cliRun(['autonomie', 'plain', '--accorder', T1, '--registry', registryFile]).code, 0);
    const refused = cliRun(['autonomie', 'plain', '--accorder', T3, '--registry', registryFile]);
    assert.equal(refused.code, 2);
    assert.match(refused.stderr, /Autonomie impossible : outil absent des proposable_tools/);
    assert.equal(cliRun(['autonomie', 'inconnue', '--niveau', 'demander', '--registry', registryFile]).code, 2);
    assert.equal(cliRun(['autonomie', '--pause', 'on', '--registry', registryFile]).code, 0);
    file = JSON.parse(readFileSync(autonomyFile(), 'utf8'));
    assert.deepEqual(file.actions.plain.accords.map((accord: { outil: string }) => accord.outil), [T1]);
    assert.equal(file.pause.active, true);
    assert.equal(cliRun(['autonomie', 'plain', '--niveau', 'apres-5', '--retirer', T1, '--registry', registryFile]).code, 2, 'une seule option');
    assert.equal(cliRun(['autonomie', 'plain', '--retirer', T1, '--registry', registryFile]).code, 0);
    assert.equal(cliRun(['autonomie', 'plain', '--niveau', 'apres-5', '--registry', registryFile]).code, 0);
    assert.equal(JSON.parse(readFileSync(autonomyFile(), 'utf8')).actions.plain, undefined, 'après 5 sans accord : entrée retirée');
    writeFileSync(autonomyFile(), '{ cassé', 'utf8');
    const broken = cliRun(['autonomie', 'plain', '--niveau', 'automatique', '--registry', registryFile]);
    assert.equal(broken.code, 2);
    assert.equal(readFileSync(autonomyFile(), 'utf8'), '{ cassé');
    rmSync(autonomyFile(), { force: true });
  });
});

describe('geste automatique lancé par le worker', () => {
  it('action sans niveau : A_REPONDRE reste à décider, meta.json sans champ nouveau', async () => {
    setAutonomy({ 'rep-auto': automatic() });
    const id = await launch('plain', 'a-repondre');
    const meta = metaOf(id);
    assert.equal(meta.status, 'A_REPONDRE');
    assert.equal(Object.hasOwn(meta, 'autoFollowUp'), false);
    assert.equal(Object.hasOwn(meta, 'auto'), false);
    assert.deepEqual(childrenOf(id), []);
  });

  it('A_REPONDRE en automatique : réponses sur la recommandation, chaîne bornée à 2 gestes', async () => {
    setAutonomy({ 'rep-auto': automatic() });
    const id = await launch('rep-auto', 'a-repondre');
    const first = await waitUntil(() => metaOf(id).autoFollowUp, { what: 'autoFollowUp du parent' });
    assert.equal(first.outcome, 'lance', JSON.stringify(first));
    const child = first.childRunId as string;
    await workerDone(child);
    const childMeta = metaOf(child);
    assert.equal(childMeta.parentRunId, id);
    assert.equal(childMeta.auto.geste, 'repondre');
    assert.deepEqual(childMeta.auto.ids, ['q1']);
    assert.equal(childMeta.authorization, null, 'répondre n’accorde aucun outil');
    assert.equal(existsSync(path.join(runsDir, id, 'reponses.json')), false, 'reponses.json reste au serveur');
    // Le faux claude rejoue A_REPONDRE : la suite reçoit un second geste, puis la borne s'applique.
    const second = await waitUntil(() => metaOf(child).autoFollowUp, { what: 'autoFollowUp de la suite' });
    assert.equal(second.outcome, 'lance');
    const grandchild = second.childRunId as string;
    await workerDone(grandchild);
    const stdin = readFileSync(path.join(out, 'stdin.txt'), 'utf8');
    assert.match(stdin, /Réponses automatiques d’iZy OS, pour le compte d'Arnaud/);
    assert.match(stdin, /reprends ta recommandation \(b\)/);
    const third = await waitUntil(() => metaOf(grandchild).autoFollowUp, { what: 'autoFollowUp du petit-enfant' });
    assert.equal(third.outcome, 'refuse');
    assert.match(third.reason, /déjà 2 gestes automatiques/);
    assert.deepEqual(childrenOf(grandchild), []);
  });

  it('pause autonome : aucun geste, refus tracé', async () => {
    setAutonomy({ 'rep-pause': automatic() }, { active: true, at: new Date().toISOString() });
    const id = await launch('rep-pause', 'a-repondre');
    const follow = await waitUntil(() => metaOf(id).autoFollowUp);
    assert.equal(follow.outcome, 'refuse');
    assert.match(follow.reason, /pause/);
    assert.deepEqual(childrenOf(id), []);
  });

  it('garde : A_VALIDER en automatique sans accord enregistré → aucune autorisation', async () => {
    setAutonomy({ 'val-noacc': automatic([T1]) });
    const id = await launch('val-noacc', 'a-valider');
    const follow = await waitUntil(() => metaOf(id).autoFollowUp);
    assert.equal(follow.outcome, 'refuse');
    assert.match(follow.reason, new RegExp(`sans accord \\(${T2}\\)`));
    assert.deepEqual(childrenOf(id), []);
  });

  it('garde : A_VALIDER avec accords → suite autorisée, règles d’outil = chaînes du registre', async () => {
    setAutonomy({ 'val-acc': automatic([T2, T1]) });
    const id = await launch('val-acc', 'a-valider');
    const follow = await waitUntil(() => metaOf(id).autoFollowUp);
    assert.equal(follow.outcome, 'lance', JSON.stringify(follow));
    const child = follow.childRunId as string;
    await workerDone(child);
    const childMeta = metaOf(child);
    assert.deepEqual(childMeta.authorization.allowed, [1, 2]);
    assert.deepEqual(childMeta.authorization.tools, [T1, T2]);
    assert.equal(childMeta.auto.geste, 'autoriser');
    assert.equal(childMeta.action.chief, true);
    const args = JSON.parse(readFileSync(path.join(out, 'args.json'), 'utf8')) as string[];
    const allowed = args.slice(args.indexOf('--allowedTools') + 1).filter((value) => value.startsWith('mcp__'));
    assert.deepEqual(allowed.sort(), [T1, T2].sort());
    // Une suite autorisée ne propose pas : pas de second geste.
    const again = await waitUntil(() => metaOf(child).autoFollowUp);
    assert.equal(again.outcome, 'refuse');
  });
});

describe('continue --auto à la main : le CLI fait foi', () => {
  it('refuse sans accord, avec --allow, sur une empreinte fausse ; puis accorde quand le fichier le permet', async () => {
    rmSync(autonomyFile(), { force: true });
    const id = await launch('manual', 'a-valider');
    assert.equal(Object.hasOwn(metaOf(id), 'autoFollowUp'), false, 'aucun niveau : rien d’écrit');
    const expect = proposalsFingerprint(readProposals(metaOf(id).proposals)!);
    const attempt = (extra: string[] = []) => cliRun(['continue', '--auto', '--expect', expect, '--detach', '--registry', registryFile, ...extra, '--', id], { FAKE_CLAUDE_SCENARIO: 'ok' });
    let result = attempt();
    assert.equal(result.code, 2);
    assert.match(result.stderr, /Automatique impossible : action au niveau apres-5/);
    setAutonomy({ manual: automatic([T1]) });
    result = attempt();
    assert.equal(result.code, 2);
    assert.match(result.stderr, /écriture externe sans accord/);
    // Accord sur un outil hors registre : le fichier ne suffit pas.
    setAutonomy({ manual: automatic([T1, T2, T3]) });
    writeFileSync(registryFile, readFileSync(registryFile, 'utf8').replace(`id: manual, label: manual, runner: claude, prompt: Bonjour., proposable_tools: [${T1}, ${T2}]`, `id: manual, label: manual, runner: claude, prompt: Bonjour., proposable_tools: [${T1}]`));
    result = attempt();
    assert.equal(result.code, 2);
    assert.match(result.stderr, /retiré des proposable_tools du registre/);
    writeFileSync(registryFile, readFileSync(registryFile, 'utf8').replace(`id: manual, label: manual, runner: claude, prompt: Bonjour., proposable_tools: [${T1}]`, `id: manual, label: manual, runner: claude, prompt: Bonjour., proposable_tools: [${T1}, ${T2}]`));
    assert.equal(cliRun(['continue', '--auto', '--allow', '1', '--expect', expect, '--registry', registryFile, '--', id]).code, 2);
    const wrong = cliRun(['continue', '--auto', '--expect', 'a'.repeat(64), '--registry', registryFile, '--', id]);
    assert.equal(wrong.code, 2);
    assert.match(wrong.stderr, /ont changé/);
    result = attempt();
    assert.equal(result.code, 0, result.stderr);
    assert.ok(result.id);
    const suite = result.id;
    // Suite finie OK (scénario ok) : aucun toast ; on attend son statut final.
    await waitUntil(() => metaOf(suite).status === 'OK', { what: `fin de ${suite}`, ceilingMs: 60_000 });
    assert.deepEqual(metaOf(suite).authorization.tools, [T1, T2]);
    assert.equal(metaOf(suite).auto.geste, 'autoriser');
    // Deuxième essai : le run a une suite.
    const twice = attempt();
    assert.equal(twice.code, 2);
    assert.match(twice.stderr, /déjà une suite/);
  });
});
