import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import {
  CONNECTORS_ACTION_ID, MAX_CONNECTOR_ERROR, MAX_CONNECTORS_BLOCK_BYTES, STALE_AFTER_MS, connectorHealthErrors,
} from '../src/server/connectors.ts';
import type { ConnectorRun } from '../src/server/connectors.ts';

const NOW = Date.parse('2026-11-24T08:00:00.000Z');
const RECENT = new Date(NOW - 3_600_000).toISOString();
const ok = { ok: true, error: null };

function run(report: string | null, over: Partial<ConnectorRun> = {}): ConnectorRun {
  return { id: '20261124-073000-sante-connecteurs-ab12', status: 'OK', finishedAt: RECENT, report, ...over };
}
const block = (value: unknown) => '```connecteurs\n' + (typeof value === 'string' ? value : JSON.stringify(value)) + '\n```';
const report = (value: unknown) => `STATUT: OK\n\nRésumé.\n\n${block(value)}\n`;

describe('connectorHealthErrors', () => {
  it("id d'action stable", () => assert.equal(CONNECTORS_ACTION_ID, 'sante-connecteurs'));

  it('aucun run : avertissement « jamais passée » avec fix', () => {
    const [issue, ...rest] = connectorHealthErrors(null, NOW);
    assert.equal(rest.length, 0);
    assert.equal(issue.level, 'warning');
    assert.match(issue.message, /jamais passée/);
    assert.match(issue.fix, /Install-RoutineTask/);
  });

  it('tout OK : aucune entrée', () => {
    assert.deepEqual(connectorHealthErrors(run(report({ notion: ok, jira: ok, outlook: ok })), NOW), []);
  });

  it('run de plus de 36 h : avertissement « ancienne », sans masquer un connecteur KO', () => {
    const old = new Date(NOW - STALE_AFTER_MS - 1000).toISOString();
    const issues = connectorHealthErrors(run(report({ notion: ok, jira: { ok: false, error: 'x' }, outlook: ok }), { finishedAt: old, status: 'PARTIEL' }), NOW);
    assert.deepEqual(issues.map((i) => [i.id, i.level]), [['connecteurs:ancienne', 'warning'], ['connecteur:jira', 'error']]);
    const fresh = new Date(NOW - STALE_AFTER_MS + 1000).toISOString();
    assert.deepEqual(connectorHealthErrors(run(report({ notion: ok, jira: ok, outlook: ok }), { finishedAt: fresh }), NOW), []);
  });

  it('un connecteur KO : erreur connecteur:<nom> avec le message et le fix', () => {
    const [issue, ...rest] = connectorHealthErrors(run(report({ notion: ok, jira: ok, outlook: { ok: false, error: 'auth expired' } }), { status: 'PARTIEL' }), NOW);
    assert.equal(rest.length, 0);
    assert.equal(issue.id, 'connecteur:outlook');
    assert.equal(issue.level, 'error');
    assert.equal(issue.at, RECENT);
    assert.match(issue.message, /Outlook.*auth expired/);
    assert.match(issue.fix, /Paramètres > Connecteurs/);
    assert.doesNotMatch(issue.fix, /claude auth login/);
  });

  it('les trois KO : le fix ajoute claude auth login', () => {
    const bad = { ok: false, error: null };
    const issues = connectorHealthErrors(run(report({ notion: bad, jira: bad, outlook: bad }), { status: 'PARTIEL' }), NOW);
    assert.equal(issues.length, 3);
    for (const issue of issues) assert.match(issue.fix, /claude auth login/);
  });

  it('statut PANNE : erreur « sonde en échec »', () => {
    const [issue] = connectorHealthErrors(run('STATUT: PANNE — aucun outil', { status: 'PANNE' }), NOW);
    assert.equal(issue.id, 'connecteurs:sonde');
    assert.equal(issue.level, 'error');
  });

  it('run sans CR ou sans bloc : erreur « sonde en échec »', () => {
    for (const r of [null, 'STATUT: OK\nrien']) {
      assert.deepEqual(connectorHealthErrors(run(r), NOW).map((i) => i.id), ['connecteurs:sonde']);
    }
  });

  it("blocs piégés : tous rendent « sonde en échec », jamais d'exception", () => {
    const huge = { notion: { ok: false, error: 'x'.repeat(MAX_CONNECTORS_BLOCK_BYTES) }, jira: ok, outlook: ok };
    const traps: string[] = [
      report(huge),
      report('{ pas du json'),
      report('[1,2,3]'),
      report({}),
      report(Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`c${i}`, ok]))),
      report({ 'Notion': ok }),
      report({ [`a${'a'.repeat(30)}`]: ok }),
      report({ 'a b': ok }),
      report({ notion: { ok: true, error: null, extra: 1 }, jira: ok, outlook: ok }),
      report({ notion: { ok: 'oui', error: null }, jira: ok, outlook: ok }),
      report({ notion: { ok: true, error: 5 }, jira: ok, outlook: ok }),
      report({ notion: { ok: true }, jira: ok, outlook: ok }),
      report({ notion: null, jira: ok, outlook: ok }),
      `${block({ notion: ok, jira: ok, outlook: ok })}\n${block({ notion: ok, jira: ok, outlook: ok })}`,
      '```connecteurs\n{"notion":{"ok":true,"error":null}',
      '   ```connecteurs\n{}\n```',
      '````md\n' + block({ notion: ok, jira: ok, outlook: ok }) + '\n````',
      report('{"__proto__":{"ok":true,"error":null},"notion":{"ok":true,"error":null},"jira":{"ok":true,"error":null}}'),
    ];
    for (const trap of traps) {
      assert.deepEqual(connectorHealthErrors(run(trap), NOW).map((i) => i.id), ['connecteurs:sonde'], trap.slice(0, 60));
    }
  });

  it("message d'erreur : tronqué, nettoyé des caractères de contrôle, sans chemin absolu", () => {
    const dirty = `C:\\Users\\demo\\secret\\x.json boom\u0007\u202e\nligne /home/demo/.claude/token ${'a'.repeat(500)}`;
    const [issue] = connectorHealthErrors(run(report({ notion: { ok: false, error: dirty }, jira: ok, outlook: ok }), { status: 'PARTIEL' }), NOW);
    assert.doesNotMatch(issue.message, /Users|home|demo|secret/i);
    assert.doesNotMatch(issue.message, /[\u0000-\u0008\u000A-\u001F\u202e]/);
    assert.match(issue.message, /<chemin>/);
    const detail = issue.message.replace(/^Connecteur Notion coupé : /, '');
    assert.ok(detail.length <= MAX_CONNECTOR_ERROR, String(detail.length));
  });
});

describe('connectorHealthErrors — statut, noms, refus', () => {
  const bad = { ok: false, error: null };

  it('run PANNE avec un bloc lisible : le bloc est lu, les trois KO donnent le fix « tous coupés »', () => {
    const issues = connectorHealthErrors(run(report({ notion: bad, jira: bad, outlook: bad }), { status: 'PANNE' }), NOW);
    assert.deepEqual(issues.map((i) => i.id), ['connecteur:notion', 'connecteur:jira', 'connecteur:outlook']);
    for (const issue of issues) assert.match(issue.fix, /claude auth login/);
  });

  it('statut incohérent avec le bloc : connecteurs:sonde', () => {
    const cases: Array<[string, ConnectorRun]> = [
      ['OK mais un KO', run(report({ notion: ok, jira: bad, outlook: ok }), { status: 'OK' })],
      ['PARTIEL mais tout OK', run(report({ notion: ok, jira: ok, outlook: ok }), { status: 'PARTIEL' })],
      ['PANNE mais tout OK', run(report({ notion: ok, jira: ok, outlook: ok }), { status: 'PANNE' })],
    ];
    for (const [name, latest] of cases) {
      const ids = connectorHealthErrors(latest, NOW).map((i) => i.id);
      assert.ok(ids.includes('connecteurs:sonde'), name);
    }
    assert.deepEqual(connectorHealthErrors(run(report({ notion: ok, jira: bad, outlook: ok }), { status: 'PARTIEL' }), NOW).map((i) => i.id), ['connecteur:jira']);
  });

  it("refus de permission : connecteurs:sonde avec le nom de l'outil, validé", () => {
    const latest = run(report({ notion: ok, jira: ok, outlook: ok }), { permissionDenials: ['mcp__claude_ai_Notion__notion-search', 'Bash; rm -rf', 'mcp__x y'] });
    const [issue, ...rest] = connectorHealthErrors(latest, NOW);
    assert.equal(rest.length, 0);
    assert.equal(issue.id, 'connecteurs:sonde');
    assert.match(issue.message, /mcp__claude_ai_Notion__notion-search/);
    assert.doesNotMatch(issue.message, /rm -rf|x y/);
    const inconnu = connectorHealthErrors(run(report({ notion: ok, jira: ok, outlook: ok }), { permissionDenials: ['pas un outil'] }), NOW);
    assert.match(inconnu[0].message, /un outil/);
  });

  it('noms lus dans le bloc : libellé lisible pour les trois connus, nom brut sinon', () => {
    const issues = connectorHealthErrors(run(report({ notion: bad, slack: bad, 'ma-source': ok }), { status: 'PARTIEL' }), NOW);
    assert.deepEqual(issues.map((i) => i.id), ['connecteur:notion', 'connecteur:slack']);
    assert.match(issues[0].message, /^Connecteur Notion coupé/);
    assert.match(issues[1].message, /^Connecteur slack coupé/);
    // Deux connecteurs seulement dans le bloc : tous les deux KO = « tous coupés ».
    assert.match(connectorHealthErrors(run(report({ jira: bad, outlook: bad }), { status: 'PANNE' }), NOW)[0].fix, /claude auth login/);
  });
});

// Configuration d'essai : jamais celle du poste (piège « test hors node --test »). Absente : défauts neutres.
const configDir = mkdtempSync(path.join(tmpdir(), 'izy-os-schedule-folder-'));
after(() => rmSync(configDir, { recursive: true, force: true }));
const essaiConfig = path.join(configDir, 'config.yaml');
writeFileSync(essaiConfig, "scheduleFolder: '\\Essai iZy\\'\ntaskFolders: ['\\Essai iZy\\']\n");
const scriptsDir = path.join(import.meta.dirname, '..', 'scripts');
const powershell = (script: string, config: string, ...args: string[]) => spawnSync(
  'powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(scriptsDir, script), ...args],
  { encoding: 'utf8', timeout: 60_000, env: { ...process.env, IZY_OS_CONFIG: config } },
);

describe('Install-RoutineTask.ps1', () => {
  const call = (...args: string[]) => powershell('Install-RoutineTask.ps1', path.join(configDir, 'absente.yaml'), ...args);

  it('-WhatIf décrit la tâche sans rien enregistrer ; sans configuration : \\izy-os\\', () => {
    const r = call('-TaskName', 'sante-connecteurs', '-Action', 'sante-connecteurs', '-At', '07:30', '-WhatIf');
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /\\izy-os\\sante-connecteurs/);
    assert.match(r.stdout, /07:30/);
    assert.match(r.stdout, /run sante-connecteurs/);
  });

  it('dossier du Planificateur lu dans scheduleFolder de la configuration (#224)', () => {
    const r = powershell('Install-RoutineTask.ps1', essaiConfig, '-TaskName', 'sante-connecteurs', '-Action', 'sante-connecteurs', '-At', '07:30', '-WhatIf');
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /\\Essai iZy\\sante-connecteurs/);
    // Seule la ligne de la tâche compte : le dossier du clone peut contenir \izy-os\ (checkout D:\a\izy-os\izy-os en CI).
    assert.doesNotMatch(r.stdout, /^Tache\s*:\s*\\izy-os\\/m);
  });

  it('refuse un nom, une action ou une heure invalides', () => {
    const cases: Array<[string, string]> = [['-TaskName', 'a\\b'], ['-TaskName', '.x'], ['-Action', 'x y'], ['-Action', '.x'], ['-Action', '_x'], ['-Action', 'x\n'], ['-At', '25:00'], ['-At', '7:30'], ['-At', '07:30\n']];
    for (const [flag, value] of cases) {
      const args = ['-TaskName', 'ok', '-Action', 'ok', '-At', '07:30', '-WhatIf'];
      args[args.indexOf(flag) + 1] = value;
      const r = call(...args);
      assert.equal(r.status, 1, `${flag} ${JSON.stringify(value)} : ${r.stdout}${r.stderr}`);
    }
  });
});

describe('Install-StartupTask.ps1', () => {
  it('dossier du Planificateur lu dans scheduleFolder (#224) : -Uninstall d’une tâche absente ne touche rien', () => {
    const r = powershell('Install-StartupTask.ps1', essaiConfig, '-Uninstall', '-TaskName', 'absente-224');
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /\\Essai iZy\\absente-224 n'existe pas/);
  });
});
