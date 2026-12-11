// Runs cloud (#7, ADR-0056, R191) : clé `cloud` du manifeste, règles d'éligibilité, configuration.
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { cloudConnectorsOf, cloudProblem, cloudToolOf } from '../src/cloud/eligibility.ts';
import { cloudDrivePathOf, defaultConfig, parseConfig } from '../src/config.ts';
import { loadRegistry } from '../src/registry/load.ts';
import type { ClaudeAction } from '../src/registry/schema.ts';

const load = (lines: string[]) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'izy-os-cloud-reg-'));
  const file = path.join(dir, 'actions.yaml');
  writeFileSync(file, lines.join('\n') + '\n', 'utf8');
  return loadRegistry(file);
};
const TOOLS = 'allowedTools: [mcp__claude_ai_Notion__notion-search, mcp__claude_ai_Microsoft_365__outlook_email_search]';
const action = (...rest: string[]) => ['actions:', '  - id: collecte', '    label: Collecte', '    runner: claude', ...rest.map((line) => `    ${line}`)];
const OK = ['prompt: Bonjour', 'mcp: claudeai', 'cloud: true', TOOLS];

describe('cloud : manifeste', () => {
  it('une action éligible porte cloud: true', () => {
    const registry = load(action(...OK, 'contexte_sujets: actifs', 'fournit: pieces'));
    assert.deepEqual(registry.errors, []);
    assert.equal((registry.actions[0] as ClaudeAction).cloud, true);
  });

  it('false ou absent : aucune clé', () => {
    const registry = load(action('prompt: Bonjour', 'cloud: false'));
    assert.deepEqual(registry.errors, []);
    assert.equal(Object.hasOwn(registry.actions[0], 'cloud'), false);
  });

  it('non booléen : refusé', () => {
    const registry = load(action('prompt: Bonjour', 'cloud: oui'));
    assert.equal(registry.actions.length, 0);
    assert.ok(registry.errors.some((issue) => issue.field === 'cloud' && issue.message.includes('booléen')));
  });

  const refusals: Array<[string, string[], string]> = [
    ['sans mcp claudeai', ['prompt: Bonjour', 'cloud: true', TOOLS], 'mcp: claudeai'],
    ['outil local', ['prompt: Bonjour', 'mcp: claudeai', 'cloud: true', 'allowedTools: [Read]'], 'outil « Read »'],
    ['ArtifactData', ['prompt: Bonjour', 'mcp: claudeai', 'cloud: true', 'allowedTools: [ArtifactData]'], 'ArtifactData'],
    ['aucun outil', ['prompt: Bonjour', 'mcp: claudeai', 'cloud: true'], 'aucun outil'],
    ['outputs', [...OK, 'outputs: [rapport.md]'], 'outputs'],
    ['proposable_tools', [...OK, 'proposable_tools: [mcp__claude_ai_Notion__notion-create-pages]'], 'proposable_tools'],
    ['paramètre obligatoire', [...OK, 'params:', '  - { name: cle, type: string, required: true }'], 'paramètre obligatoire'],
    ['skill de plugin', ['skill: "x:y"', 'mcp: claudeai', 'cloud: true', TOOLS], 'plugin'],
    ['contexte_sujet', [...OK, 'contexte_sujet: true'], 'contexte_sujet'],
  ];
  for (const [name, lines, fragment] of refusals) {
    it(`inéligible (${name}) : action écartée avec sa raison`, () => {
      const registry = load(action(...lines));
      assert.equal(registry.actions.length, 0, JSON.stringify(registry.errors));
      const issue = registry.errors.find((entry) => entry.field === 'cloud');
      assert.ok(issue, JSON.stringify(registry.errors));
      assert.match(issue.message, /^inéligible au cloud : /);
      assert.ok(issue.message.includes(fragment), issue.message);
      assert.ok(issue.line > 0);
    });
  }

  it('une racine d’outputs (valeur de poste) rend aussi l’action inéligible', () => {
    const registry = load(action(...OK));
    const [eligible] = registry.actions;
    assert.equal(cloudProblem(eligible), null);
    const problem = cloudProblem({ ...eligible, outputRoots: [{ root: tmpdir(), glob: '*.pptx' }] });
    assert.ok(problem?.includes('outputs'), String(problem));
  });

  it('un paramètre facultatif ou avec défaut reste permis', () => {
    const registry = load(action(...OK, 'params:', '  - { name: n, type: string, default: "3" }', '  - { name: m, type: string }'));
    assert.deepEqual(registry.errors, []);
  });
});

describe('cloud : outils et connecteurs', () => {
  it('cloudToolOf lit le connecteur et l’outil', () => {
    assert.deepEqual(cloudToolOf('mcp__claude_ai_Microsoft_365__read_resource'), { connector: 'Microsoft_365', tool: 'read_resource' });
    assert.deepEqual(cloudToolOf('mcp__claude_ai_Notion__notion-search'), { connector: 'Notion', tool: 'notion-search' });
    assert.equal(cloudToolOf('mcp__Notion__notion-search'), null);
    assert.equal(cloudToolOf('Bash(ls)'), null);
    assert.equal(cloudToolOf('mcp__claude_ai_Notion__*'), null);
  });

  it('cloudConnectorsOf regroupe par connecteur, dans l’ordre', () => {
    const registry = load(action(...OK.slice(0, 3), 'allowedTools: [mcp__claude_ai_Notion__notion-search, mcp__claude_ai_Microsoft_365__sharepoint_search, mcp__claude_ai_Notion__notion-fetch]'));
    assert.deepEqual(cloudConnectorsOf(registry.actions[0] as ClaudeAction), [
      { connector: 'Notion', tools: ['notion-search', 'notion-fetch'] },
      { connector: 'Microsoft_365', tools: ['sharepoint_search'] },
    ]);
  });

  it('cloudProblem refuse le rapatriement lui-même (fournit: depots)', () => {
    const registry = load(action(...OK, 'fournit: depots'));
    assert.equal(registry.actions.length, 0);
    assert.ok(registry.errors.some((entry) => entry.field === 'cloud' && /fournit: depots/.test(entry.message)), JSON.stringify(registry.errors));
  });

  it('cloudProblem refuse un runner script', () => {
    assert.match(cloudProblem({ runner: 'script' } as never) ?? '', /runner script/);
  });
});

describe('cloud : configuration', () => {
  it('valeurs invalides ignorées avec un avertissement', () => {
    const parsed = parseConfig([
      'cloudDropPage: https://evil.example/artifact/abc',
      'cloudDrivePath: ../hors',
      'cloudConnectors: { "Notion x": { uuid: abc, url: "http://x" } }',
      'cloudEnvironmentId: "--model"',
      'cloudModelIds: { sonnet: "--x" }',
    ].join('\n'));
    const defaults = defaultConfig();
    assert.equal(parsed.values.cloudDropPage, null);
    assert.equal(parsed.values.cloudDrivePath, null);
    assert.deepEqual(parsed.values.cloudConnectors, {});
    assert.equal(parsed.values.cloudEnvironmentId, null);
    assert.deepEqual(parsed.values.cloudModelIds, defaults.cloudModelIds);
    assert.equal(parsed.issues.length, 5);
  });

  it('cloudConnectors refuse une clé en trop et une adresse http', () => {
    assert.deepEqual(parseConfig('cloudConnectors: { Notion: { uuid: 6f8dc0cf-3253-423b-9405-393f793c0005, url: "https://mcp.notion.com/mcp", x: 1 } }').values.cloudConnectors, {});
    assert.deepEqual(parseConfig('cloudConnectors: { Notion: { uuid: 6f8dc0cf-3253-423b-9405-393f793c0005, url: "http://mcp.notion.com/mcp" } }').values.cloudConnectors, {});
  });

  it('cloudDrivePathOf : clé de configuration, sinon dossier d’état sous le OneDrive', () => {
    const values = { ...defaultConfig(), stateDir: 'C:\\Users\\A\\OneDrive - X\\Documents\\Projets\\Os\\state', cloudDrivePath: null };
    if (process.platform === 'win32') {
      assert.equal(cloudDrivePathOf(values, { OneDriveCommercial: 'C:\\Users\\A\\OneDrive - X' }), 'Documents/Projets/Os/state');
      assert.equal(cloudDrivePathOf(values, { OneDrive: 'C:\\Users\\A\\OneDrive' }), null);
      assert.equal(cloudDrivePathOf(values, {}), null);
    }
    assert.equal(cloudDrivePathOf({ ...values, cloudDrivePath: 'Documents/x/state' }, {}), 'Documents/x/state');
  });
});
