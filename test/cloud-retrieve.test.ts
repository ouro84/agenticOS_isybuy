// Rapatriement des runs cloud (#7, ADR-0056, R196 à R198) : bloc `cloud`, passages sans dépôt, fin du worker
// (`processRetrieval`), composition de la consigne et règle d'écriture. Bout en bout par le CLI réel et le faux claude
// (AGENTICOS_CLAUDE), `AGENTICOS_CONFIG` temporaire. Jamais de claude réel, jamais les dossiers du poste.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { cloudFileContent, parseCloudBlock, passagesWithoutDepot, processRetrieval, readCloudFile } from '../src/cloud/retrieve.ts';
import type { CloudBlock } from '../src/cloud/retrieve.ts';
import { claudeArgs, composeClaudeInput, depotsEditRule } from '../src/runners/claude.ts';
import type { ClaudeSnapshot } from '../src/registry/schema.ts';
import { newRunId } from '../src/runs/store.ts';
import { waitRunFinal, waitUntil } from './helpers/wait.ts';

const root = path.join(import.meta.dirname, '..');
const cli = path.join(root, 'src', 'cli.ts');
const fakeClaude = path.join(import.meta.dirname, 'fixtures', 'fake-claude.mjs');
const PAGE = 'https://claude.ai/artifact/A9qVgMRhrkviYpDPRf4AXq';
const PACK = { construitLe: '2026-12-03T15:00:00.000Z', sha256: 'b'.repeat(64) };
const TOOLS = '[mcp__claude_ai_Notion__notion-search]';

let scratch: string;
let registryFile: string;

const depot = (action: string, debut: string) => ({ schemaVersion: 1, action, debut, depose: debut, paquet: PACK, cr: `STATUT: OK — fait\n\nCompte rendu de ${action}.` });
const block = (value: unknown) => `STATUT: OK — 1 dépôt\n\n\`\`\`cloud\n${JSON.stringify(value)}\n\`\`\`\n`;
const routine = (action: string, passages: unknown[] = []) => ({
  nom: `iZy OS · ${action}`, id: 'trig_01AbCdEf', horaire: 'CRON_TZ=Europe/Paris 30 7 * * 1-5', active: true, prochain: '2026-12-05T06:30:00Z', passages,
});

before(() => {
  scratch = mkdtempSync(path.join(tmpdir(), 'agenticos-cloud-retrieve-'));
  registryFile = path.join(scratch, 'actions.yaml');
  writeFileSync(registryFile, [
    'actions:',
    `  - { id: collecte, label: Collecte, runner: claude, mcp: claudeai, cloud: true, prompt: Bonjour., allowedTools: ${TOOLS} }`,
    `  - { id: autre, label: Autre, runner: claude, mcp: claudeai, prompt: Bonjour., allowedTools: ${TOOLS} }`,
    '  - { id: rapatrier, label: Rapatrier, runner: claude, model: haiku, mcp: claudeai, fournit: depots, prompt: Rapatrie., allowedTools: [ArtifactData, RemoteTrigger] }',
    '',
  ].join('\n'));
});

after(() => rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));

describe('bloc cloud', () => {
  it('routines au préfixe seulement, valeurs revalidées', () => {
    const parsed = parseCloudBlock(block({
      depots: 2, routinesLues: true,
      routines: [
        routine('collecte', [{ session: 'cse_01AbCdEf', statut: 'completed', debut: '2026-12-04T06:30:02Z', fin: '2026-12-04T06:31:40Z', lien: 'https://evil.example/x' }]),
        { ...routine('x'), nom: 'Autre tâche' },
        { ...routine('../x') },
      ],
    })) as CloudBlock;
    assert.equal(parsed.depots, 2);
    assert.deepEqual(parsed.routines.map((item) => item.action), ['collecte']);
    assert.equal(parsed.routines[0].passages[0].lien, null, 'lien hors claude.ai écarté');
  });

  it('routinesLues faux : aucune routine', () => {
    const parsed = parseCloudBlock(block({ depots: 0, routinesLues: false, routines: [routine('collecte')] })) as CloudBlock;
    assert.deepEqual(parsed.routines, []);
  });

  it('bloc absent : raison', () => {
    assert.equal(typeof parseCloudBlock('STATUT: OK'), 'string');
  });

  it('cloud.json : le dernier passage fini de chaque routine', () => {
    const parsed = parseCloudBlock(block({ depots: 0, routinesLues: true, routines: [routine('collecte', [
      { session: 'cse_encours01', statut: 'running', debut: '2026-12-04T06:30:00Z', fin: null, lien: null },
      { session: 'cse_fini00001', statut: 'completed', debut: '2026-12-03T06:30:00Z', fin: '2026-12-03T06:31:00Z', lien: null },
    ])] })) as CloudBlock;
    const file = cloudFileContent(parsed, new Date('2026-12-04T07:00:00Z'));
    assert.equal(file.routines[0].dernier?.session, 'cse_fini00001');
  });
});

describe('passages sans dépôt', () => {
  const now = Date.parse('2026-12-04T08:00:00Z');
  const passage = (session: string, debut: string, fin: string | null) => ({ session, statut: 'completed', debut, fin, lien: null });
  const parsed: CloudBlock = {
    depots: 1, routinesLues: true,
    routines: [{ action: 'collecte', nom: 'iZy OS · collecte', id: null, horaire: null, active: true, prochain: null, passages: [
      passage('cse_avecdepot', '2026-12-04T06:30:00.000Z', '2026-12-04T06:32:00.000Z'),
      passage('cse_sansdepot', '2026-12-03T06:30:00.000Z', '2026-12-03T06:32:00.000Z'),
      passage('cse_tropvieux', '2026-11-30T06:30:00.000Z', '2026-11-30T06:32:00.000Z'),
      passage('cse_encours00', '2026-12-04T07:59:00.000Z', null),
    ] }],
  };
  it('seuls les passages finis des 72 h sans dépôt dans leur fenêtre', () => {
    const missing = passagesWithoutDepot(parsed, [{ action: 'collecte', debut: '2026-12-04T06:30:05Z' }], now);
    assert.deepEqual(missing.map((item) => item.passage.session), ['cse_sansdepot']);
  });
  it('un dépôt d’une autre action ne couvre pas le passage', () => {
    const missing = passagesWithoutDepot(parsed, [{ action: 'autre', debut: '2026-12-04T06:30:05Z' }], now);
    assert.deepEqual(missing.map((item) => item.passage.session), ['cse_avecdepot', 'cse_sansdepot']);
  });
});

describe('processRetrieval', () => {
  function setup() {
    const runsDir = mkdtempSync(path.join(scratch, 'runs-'));
    const id = newRunId('rapatrier');
    mkdirSync(path.join(runsDir, id, 'depots'), { recursive: true });
    return { runsDir, id, put: (name: string, data: unknown) => writeFileSync(path.join(runsDir, id, 'depots', name), JSON.stringify(data)) };
  }

  it('un lancement par dépôt d’une action cloud, un par passage sans dépôt, cloud.json', () => {
    const { runsDir, id, put } = setup();
    const previous = process.env.AGENTICOS_RUNS_DIR;
    process.env.AGENTICOS_RUNS_DIR = runsDir;
    try {
      put('collecte--20261204T063000Z.json', depot('collecte', '2026-12-04T06:30:05Z'));
      put('autre--20261204T063000Z.json', depot('autre', '2026-12-04T06:30:05Z'));
      put('collecte--20261204T070000Z.json', { ...depot('collecte', '2026-12-04T07:00:00Z'), cr: '' });
      put('nimporte.json', {});
      const calls: string[][] = [];
      const notes: string[] = [];
      const text = block({ depots: 3, routinesLues: true, routines: [routine('collecte', [
        { session: 'cse_avecdepot', statut: 'completed', debut: '2026-12-04T06:30:00Z', fin: '2026-12-04T06:31:00Z', lien: 'https://claude.ai/code/cse_avecdepot' },
        { session: 'cse_sansdepot', statut: 'completed', debut: '2026-12-03T06:30:00Z', fin: '2026-12-03T06:31:00Z', lien: 'https://claude.ai/code/cse_sansdepot' },
      ])] });
      processRetrieval(id, text, (line) => notes.push(line), {
        registryFile, now: new Date('2026-12-04T08:00:00Z'),
        launcher: (args) => { calls.push(args); return { code: 0, stdout: `Run run-${calls.length}\n`, stderr: '' }; },
      });
      assert.deepEqual(calls, [
        ['collecte', '--depot', `${id}:collecte--20261204T063000Z`],
        ['collecte', '--passage', `${id}:cse_sansdepot`],
      ]);
      const passage = JSON.parse(readFileSync(path.join(runsDir, id, 'passages', 'cse_sansdepot.json'), 'utf8'));
      assert.equal(passage.action, 'collecte');
      assert.match(passage.message, /https:\/\/claude\.ai\/code\/cse_sansdepot/);
      assert.ok(notes.some((line) => /autre n'est pas une action cloud: true/.test(line)), notes.join('\n'));
      assert.ok(notes.some((line) => /cr absent ou vide/.test(line)), notes.join('\n'));
      assert.ok(notes.some((line) => /nimporte\.json/.test(line)), notes.join('\n'));
      const cloud = readCloudFile(id);
      assert.equal(cloud?.routines[0].action, 'collecte');
      assert.equal(cloud?.routines[0].dernier?.session, 'cse_avecdepot');
    } finally {
      if (previous === undefined) delete process.env.AGENTICOS_RUNS_DIR;
      else process.env.AGENTICOS_RUNS_DIR = previous;
    }
  });

  it('bloc absent : dépôts lancés, aucun passage, pas de cloud.json', () => {
    const { runsDir, id, put } = setup();
    const previous = process.env.AGENTICOS_RUNS_DIR;
    process.env.AGENTICOS_RUNS_DIR = runsDir;
    try {
      put('collecte--20261204T063000Z.json', depot('collecte', '2026-12-04T06:30:05Z'));
      const calls: string[][] = [];
      processRetrieval(id, 'STATUT: OK', () => {}, { registryFile, launcher: (args) => { calls.push(args); return { code: 4, stdout: '', stderr: '' }; } });
      assert.equal(calls.length, 1);
      assert.equal(existsSync(path.join(runsDir, id, 'cloud.json')), false);
    } finally {
      if (previous === undefined) delete process.env.AGENTICOS_RUNS_DIR;
      else process.env.AGENTICOS_RUNS_DIR = previous;
    }
  });
});

describe('consigne et droits du rapatriement', () => {
  const snapshot = (): ClaudeSnapshot => ({
    id: 'rapatrier', label: 'R', provider: 'AgenticOS', runner: 'claude', cwd: tmpdir(), timeoutMs: 60_000, params: [],
    prompt: 'Rapatrie.', allowedTools: ['ArtifactData', 'RemoteTrigger'], mcp: 'claudeai', provides: 'depots',
    source: { file: 'x', line: 1 },
  } as unknown as ClaudeSnapshot);

  it('ligne finale, fragment du bloc cloud, --add-dir et écriture bornée à depots/', () => {
    const outDir = 'C:\\runs\\20261204-074500-rapatrier-ab12';
    const composed = composeClaudeInput(snapshot(), { env: process.env, depots: { outDir, page: PAGE } });
    assert.ok(composed.stdin.endsWith(`Page de dépôt : ${PAGE}\nDossier out_dir : ${outDir}`), composed.stdin.slice(-200));
    assert.match(composed.stdin, /```cloud/);
    assert.deepEqual(composed.action.addDirs, [`${outDir}\\depots`]);
    assert.equal(depotsEditRule(outDir), 'Edit(//c/runs/20261204-074500-rapatrier-ab12/depots/**)');
    const args = claudeArgs(composed.action);
    const disallowed = args.slice(args.indexOf('--disallowedTools') + 1, args.indexOf('--add-dir'));
    assert.ok(disallowed.includes('Write') && disallowed.includes('Bash') && !disallowed.includes('Edit'), disallowed.join(' '));
    assert.ok(args.includes('Edit(//c/runs/20261204-074500-rapatrier-ab12/depots/**)'));
  });

  it('sans rapatriement, la consigne d’une autre action ne change pas', () => {
    const plain = { ...snapshot(), provides: undefined } as unknown as ClaudeSnapshot;
    assert.ok(!composeClaudeInput(plain, { env: process.env }).stdin.includes('Page de dépôt'));
  });
});

describe('de bout en bout : rapatriement puis import', () => {
  function ctx(page: string | null) {
    const dir = mkdtempSync(path.join(scratch, 'e2e-'));
    const c = { runsDir: path.join(dir, 'runs'), stateDir: path.join(dir, 'state'), lockDir: path.join(dir, 'lock'), depots: path.join(dir, 'source'), config: path.join(dir, 'config.yaml') };
    for (const d of [c.runsDir, c.stateDir, c.lockDir, c.depots]) mkdirSync(d, { recursive: true });
    writeFileSync(c.config, [`registry: '${registryFile}'`, ...(page !== null ? [`cloudDropPage: ${page}`] : [])].join('\n') + '\n');
    return c;
  }
  const env = (c: ReturnType<typeof ctx>, result: string): NodeJS.ProcessEnv => {
    const value = {
      ...process.env, AGENTICOS_CONFIG: c.config, AGENTICOS_RUNS_DIR: c.runsDir, AGENTICOS_STATE_DIR: c.stateDir, AGENTICOS_LOCK_DIR: c.lockDir,
      AGENTICOS_CLAUDE: fakeClaude, FAKE_CLAUDE_SCENARIO: 'ok', FAKE_CLAUDE_RESULT: result, FAKE_CLAUDE_DEPOTS: c.depots,
    };
    assert.equal(value.AGENTICOS_CLAUDE, fakeClaude, 'jamais de claude réel');
    return value;
  };

  it('le dépôt enregistré devient un run rapatrié, le rapatriement reste silencieux', async () => {
    const c = ctx(PAGE);
    writeFileSync(path.join(c.depots, 'collecte--20261204T063000Z.json'), JSON.stringify(depot('collecte', '2026-12-04T06:30:05Z')));
    const result = spawnSync(process.execPath, [cli, 'run', 'rapatrier', '--registry', registryFile], {
      cwd: tmpdir(), encoding: 'utf8', timeout: 90_000, env: env(c, block({ depots: 1, routinesLues: true, routines: [routine('collecte')] })),
    });
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
    const rid = /^Run (\S+)/m.exec(result.stdout)![1];
    assert.ok(existsSync(path.join(c.runsDir, rid, 'depots', 'collecte--20261204T063000Z.json')));
    assert.ok(existsSync(path.join(c.runsDir, rid, 'cloud.json')));
    // Le statut final du rapatriement est écrit avant le traitement des dépôts : on attend le run importé.
    const imported = await waitUntil(() => readdirSync(c.runsDir).find((name) => name !== rid && name.includes('collecte')), { what: 'run importé' });
    const meta = await waitRunFinal(c.runsDir, imported);
    assert.ok(readFileSync(path.join(c.runsDir, rid, 'transcript.jsonl'), 'utf8').includes(`run ${imported}`));
    assert.equal(meta.status, 'OK');
    assert.equal((meta as unknown as { cloud: { rapatrieDe: string } }).cloud.rapatrieDe, rid);
  });

  it('sans cloudDropPage : ECHEC, rien lancé', () => {
    const c = ctx(null);
    const result = spawnSync(process.execPath, [cli, 'run', 'rapatrier', '--registry', registryFile], { cwd: tmpdir(), encoding: 'utf8', timeout: 90_000, env: env(c, 'STATUT: OK') });
    assert.equal(result.status, 1);
    assert.match(result.stdout, /cloudDropPage absente/);
  });
});
