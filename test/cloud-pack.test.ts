// Paquet cloud et corps de routine (#7, ADR-0056, R192 à R194).
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { buildPack, type GitSource, sha256 } from '../src/cloud/pack.ts';
import { buildRoutine, cronProblem, routineName } from '../src/cloud/routine.ts';
import { defaultConfig } from '../src/config.ts';
import { loadRegistry } from '../src/registry/load.ts';
import type { Action } from '../src/registry/schema.ts';

const TOOLS = 'allowedTools: [mcp__claude_ai_Notion__notion-search, mcp__claude_ai_Microsoft_365__outlook_email_search]';

/** Fournisseur temporaire : manifeste, consigne de travail, et une « branche principale » simulée (fichiers par chemin). */
function provider(main: Record<string, string>, extra: string[] = [], work: Record<string, string> = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'agenticos-cloud-pack-'));
  for (const [file, content] of Object.entries({ 'consignes/c.md': 'consigne de travail', ...work })) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), content);
  }
  writeFileSync(path.join(dir, 'actions.yaml'), [
    'actions:', '  - id: collecte', '    label: Collecte', '    runner: claude', '    mcp: claudeai', '    cloud: true', '    model: haiku', `    ${TOOLS}`,
    ...extra.map((line) => `    ${line}`),
  ].join('\n') + '\n');
  const registry = loadRegistry(path.join(dir, 'actions.yaml'));
  assert.deepEqual(registry.errors, []);
  const calls: string[] = [];
  const git: GitSource = {
    root: () => dir,
    fetch: () => { calls.push('fetch'); return null; },
    mainRef: () => 'origin/main',
    commit: () => 'abc1234def',
    show: (_root, ref, file) => {
      calls.push(`show ${ref}:${file}`);
      if (!(file in main)) throw new Error('absent');
      return Buffer.from(main[file]);
    },
    list: (_root, _ref, base) => Object.keys(main).filter((file) => file.startsWith(`${base}/`)),
  };
  return { dir, action: registry.actions[0] as Action, git, calls };
}

describe('paquet cloud', () => {
  it('consigne lue sur la branche principale, jamais dans la copie de travail', () => {
    const { action, git, calls } = provider({ 'consignes/c.md': 'consigne de main' }, ['prompt_file: consignes/c.md']);
    const pack = buildPack(action, { git, now: new Date('2026-12-04T15:00:00Z'), activeSubjects: () => null });
    assert.ok(pack.stdin.endsWith('consigne de main'), pack.stdin.slice(-60));
    assert.ok(!pack.stdin.includes('consigne de travail'));
    assert.ok(pack.stdin.includes('STATUT'), 'le préambule de l’OS est en tête');
    assert.deepEqual(pack.source, { ref: 'origin/main', commit: 'abc1234def' });
    assert.equal(pack.construitLe, '2026-12-04T15:00:00.000Z');
    assert.equal(pack.modele, 'haiku');
    assert.equal(pack.systemPrompt, null);
    assert.deepEqual(pack.fichiers, []);
    assert.deepEqual(pack.outils, [
      { local: 'mcp__claude_ai_Notion__notion-search', cloud: 'mcp__Notion__notion-search' },
      { local: 'mcp__claude_ai_Microsoft_365__outlook_email_search', cloud: 'mcp__Microsoft_365__outlook_email_search' },
    ]);
    assert.deepEqual(calls, ['fetch', 'show origin/main:consignes/c.md']);
  });

  it('bloc des sujets actifs ajouté en fin de consigne', () => {
    const { action, git } = provider({ 'consignes/c.md': 'consigne' }, ['prompt_file: consignes/c.md', 'contexte_sujets: actifs']);
    const pack = buildPack(action, { git, activeSubjects: () => 'SUJETS ACTIFS : x' });
    assert.ok(pack.stdin.endsWith('SUJETS ACTIFS : x'));
  });

  it('consigne absente de la branche principale : refus clair', () => {
    const { action, git } = provider({}, ['prompt_file: consignes/c.md']);
    assert.throws(() => buildPack(action, { git }), /absent de origin\/main/);
  });

  it('{{now}} dans la consigne : refus', () => {
    const { action, git } = provider({ 'consignes/c.md': 'Nous sommes le {{now}}.' }, ['prompt_file: consignes/c.md']);
    assert.throws(() => buildPack(action, { git }), /\{\{now\}\}/);
    const inline = provider({}, ['prompt: "Il est {{now}}"']);
    assert.throws(() => buildPack(inline.action, { git: inline.git }), /\{\{now\}\}/);
    const files = { '.claude/skills/compte/SKILL.md': 'Compte.' };
    const args = provider(files, ['skill: compte', 'skill_args: "depuis {{now}}"'], files);
    assert.throws(() => buildPack(args.action, { git: args.git }), /\{\{now\}\}/);
  });

  it('fichiers cachés du skill (.env, .git) hors du paquet', () => {
    const files = { '.claude/skills/compte/SKILL.md': 'Compte.', '.claude/skills/compte/.env': 'SECRET=1', '.claude/skills/compte/.cache/x.txt': 'x' };
    const { action, git } = provider(files, ['skill: compte'], files);
    assert.deepEqual(buildPack(action, { git }).fichiers.map((file) => file.chemin), ['skills/compte/SKILL.md']);
    git.root = () => null;
    assert.deepEqual(buildPack(action, { git }).fichiers.map((file) => file.chemin), ['skills/compte/SKILL.md'], 'hors git aussi');
  });

  it('skill nommé : fichiers du dossier .claude/skills/<nom>, sha256 par fichier', () => {
    const files = { '.claude/skills/compte/SKILL.md': '---\nname: compte\n---\nCompte.', '.claude/skills/compte/scripts/c.py': 'print(1)\n' };
    const { action, git } = provider(files, ['skill: compte'], files);
    const pack = buildPack(action, { git });
    assert.equal(pack.stdin, '/compte');
    assert.ok(pack.systemPrompt?.includes('STATUT'));
    assert.deepEqual(pack.fichiers.map((file) => file.chemin), ['skills/compte/SKILL.md', 'skills/compte/scripts/c.py']);
    assert.equal(pack.fichiers[1].sha256, sha256('print(1)\n'));
  });

  it('fichier non texte refusé', () => {
    const files = { '.claude/skills/compte/SKILL.md': 'x', '.claude/skills/compte/image.bin': '\xff\xfe' };
    const { action, git } = provider({}, ['skill: compte']);
    git.list = () => Object.keys(files);
    git.show = (_r, _ref, file) => (file.endsWith('.bin') ? Buffer.from([0xff, 0xfe, 0x00]) : Buffer.from('x'));
    assert.throws(() => buildPack(action, { git }), /UTF-8/);
  });

  it('hors git : copie de travail, avec un avertissement', () => {
    const { action, git } = provider({}, ['prompt_file: consignes/c.md']);
    git.root = () => null;
    const pack = buildPack(action, { git });
    assert.ok(pack.stdin.endsWith('consigne de travail'));
    assert.deepEqual(pack.source, { ref: null, commit: null, horsGit: true });
    assert.equal(pack.avertissements.length, 1);
  });

  it('action inéligible : refus', () => {
    const { action, git } = provider({}, ['prompt: x']);
    assert.throws(() => buildPack({ ...action, mcp: undefined } as Action, { git }), /inéligible/);
  });
});

describe('routine préparée', () => {
  const values = {
    ...defaultConfig(),
    cloudDropPage: 'https://claude.ai/artifact/A9qVgMRhrkviYpDPRf4AXq',
    cloudDrivePath: 'Documents/Os/state',
    cloudEnvironmentId: 'env_01VkBJpx9hfovJBskTd8qZeF',
    cloudConnectors: {
      Notion: { uuid: '6f8dc0cf-3253-423b-9405-393f793c0005', url: 'https://mcp.notion.com/mcp' },
      Microsoft_365: { uuid: 'e767e8a4-6205-4f44-9a8d-398ea90cbc8d', url: 'https://microsoft365.mcp.claude.com/mcp' },
    },
  };
  const template = 'A={{action}} P={{paquet}} D={{page}}\n{{outils}}';

  it('corps complet : nom, horaire de Paris, modèle, connecteurs bornés, prompt', () => {
    const { action } = provider({}, ['prompt: x']);
    const body = buildRoutine(action, '30 7 * * 1-5', values, {}, template);
    assert.equal(body.name, routineName('collecte'));
    assert.equal(body.name, 'iZy OS · collecte');
    assert.equal(body.cron_expression, 'CRON_TZ=Europe/Paris 30 7 * * 1-5');
    assert.equal(body.job_config.ccr.session_context.model, 'claude-haiku-5-5');
    assert.equal(body.job_config.ccr.environment_id, 'env_01VkBJpx9hfovJBskTd8qZeF');
    assert.deepEqual(body.mcp_connections.map((entry) => [entry.name, entry.permitted_tools]), [
      ['Notion', ['notion-search']],
      ['Microsoft_365', ['outlook_email_search', 'read_resource']],
    ]);
    const content = body.job_config.ccr.events[0].data.message.content;
    assert.ok(content.startsWith('A=collecte P=Documents/Os/state/cloud/collecte.json D=https://claude.ai/artifact/A9qVgMRhrkviYpDPRf4AXq'));
    assert.ok(content.includes('mcp__claude_ai_Notion__notion-search → mcp__Notion__notion-search'));
  });

  it('Microsoft 365 ajouté pour le téléchargement quand l’action ne l’utilise pas', () => {
    const { action } = provider({}, ['prompt: x']);
    const notionOnly = { ...action, allowedTools: ['mcp__claude_ai_Notion__notion-fetch'] } as Action;
    const body = buildRoutine(notionOnly, '0 6 * * *', values, {}, template);
    assert.deepEqual(body.mcp_connections.map((entry) => [entry.name, entry.permitted_tools]), [['Microsoft_365', ['read_resource']], ['Notion', ['notion-fetch']]]);
  });

  it('refus : horaire, page absente, connecteur inconnu, environnement absent', () => {
    const { action } = provider({}, ['prompt: x']);
    assert.throws(() => buildRoutine(action, '30 7 * *', values, {}, template), /cinq champs/);
    assert.throws(() => buildRoutine(action, '30 7 * * $(rm)', values, {}, template), /refusé/);
    assert.throws(() => buildRoutine(action, '30 7 * * 1', { ...values, cloudDropPage: null }, {}, template), /cloudDropPage/);
    assert.throws(() => buildRoutine(action, '30 7 * * 1', { ...values, cloudConnectors: {} }, {}, template), /cloudConnectors/);
    assert.throws(() => buildRoutine(action, '30 7 * * 1', { ...values, cloudEnvironmentId: null }, {}, template), /cloudEnvironmentId/);
    assert.equal(cronProblem('*/15 8-17 * * 1-5'), null);
  });
});
