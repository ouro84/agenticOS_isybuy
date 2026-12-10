// `izy-os installation verifier` (#49, D497) : preuve de fin d'installation, en lecture seule. sante-connecteurs et l'action
// légère finissent sur OK ; chaque routine posée finit sur un verdict d'agent (D500) ; tout run compte s'il a commencé
// après --depuis.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { judgeInstallation, routinesFromTasks, runInstallCheck, runsSince } from '../src/station/install-check.ts';
import type { RunLite } from '../src/station/install-check.ts';
import type { ScheduledTask } from '../src/server/schedule.ts';

const SINCE = Date.parse('2026-12-10T09:00:00.000Z');
const at = (minutes: number) => new Date(SINCE + minutes * 60_000).toISOString();
const run = (actionId: string, status: RunLite['status'], minutes = 5, cause: string | null = null): RunLite => ({
  id: `20261210-${String(100000 + minutes).slice(1)}-${actionId}-1`, actionId, status, cause, createdAt: at(minutes),
});
const base = {
  since: SINCE, light: 'synchro-graphes', port: 4680,
  actions: ['sante-connecteurs', 'synchro-graphes', 'veille', 'audit-hygiene'],
  routines: [
    { action: 'sante-connecteurs', folder: '\\izy-os\\', name: 'sante-connecteurs' },
    { action: 'veille', folder: '\\izy-os\\', name: 'veille' },
  ],
};

describe('judgeInstallation', () => {
  it('valide quand les trois sortes de runs sont bonnes', () => {
    const result = judgeInstallation({ ...base, runs: [run('sante-connecteurs', 'OK'), run('synchro-graphes', 'OK'), run('veille', 'A_VALIDER')] });
    assert.equal(result.valide, true);
    assert.equal(result.termine, true);
    assert.deepEqual(result.elements.map((item) => [item.action, item.etat]), [['sante-connecteurs', 'ok'], ['synchro-graphes', 'ok'], ['veille', 'ok']]);
  });

  it('exige OK de sante-connecteurs et de l’action légère, un verdict d’agent des routines', () => {
    const result = judgeInstallation({ ...base, runs: [run('sante-connecteurs', 'PARTIEL'), run('synchro-graphes', 'A_VALIDER'), run('veille', 'PARTIEL')] });
    assert.equal(result.valide, false);
    assert.deepEqual(result.elements.map((item) => [item.action, item.etat, item.exige]), [
      ['sante-connecteurs', 'echec', 'OK'], ['synchro-graphes', 'echec', 'OK'], ['veille', 'ok', 'verdict'],
    ]);
  });

  it('refuse une routine en PANNE, ECHEC, TIMEOUT ou ARRETE et garde sa cause', () => {
    for (const status of ['PANNE', 'ECHEC', 'TIMEOUT', 'ARRETE'] as const) {
      const result = judgeInstallation({ ...base, runs: [run('sante-connecteurs', 'OK'), run('synchro-graphes', 'OK'), run('veille', status, 5, 'jeton absent')] });
      const veille = result.elements.find((item) => item.action === 'veille')!;
      assert.equal(veille.etat, 'echec', status);
      assert.equal(veille.cause, 'jeton absent');
    }
  });

  it('ne compte pas un run commencé avant --depuis', () => {
    const result = judgeInstallation({ ...base, runs: [run('sante-connecteurs', 'OK', -5), run('synchro-graphes', 'OK'), run('veille', 'OK')] });
    const sante = result.elements.find((item) => item.action === 'sante-connecteurs')!;
    assert.equal(sante.etat, 'absent');
    assert.equal(sante.run, null);
  });

  it('juge le dernier run de l’action', () => {
    const result = judgeInstallation({ ...base, runs: [run('sante-connecteurs', 'PANNE', 2), run('sante-connecteurs', 'OK', 9), run('synchro-graphes', 'OK'), run('veille', 'OK')] });
    assert.equal(result.valide, true);
  });

  it('attend un run en cours', () => {
    const result = judgeInstallation({ ...base, runs: [run('sante-connecteurs', 'EN_COURS'), run('synchro-graphes', 'OK'), run('veille', 'OK')] });
    assert.equal(result.termine, false);
    assert.equal(result.valide, false);
    assert.equal(result.elements[0]!.etat, 'en-cours');
  });

  it('donne la commande du Planificateur pour une routine sans run, le dashboard pour l’action légère', () => {
    const result = judgeInstallation({ ...base, runs: [] });
    const [sante, legere, veille] = result.elements;
    assert.deepEqual(sante!.lancer, { mode: 'commande', commande: "Start-ScheduledTask -TaskPath '\\izy-os\\' -TaskName 'sante-connecteurs'" });
    assert.deepEqual(legere!.lancer, { mode: 'dashboard', adresse: 'http://127.0.0.1:4680/actions/synchro-graphes' });
    assert.deepEqual(veille!.lancer, { mode: 'commande', commande: "Start-ScheduledTask -TaskPath '\\izy-os\\' -TaskName 'veille'" });
  });

  it('lance sante-connecteurs depuis le dashboard quand aucune tâche ne la porte', () => {
    const result = judgeInstallation({ ...base, routines: [], runs: [] });
    assert.deepEqual(result.elements[0]!.lancer, { mode: 'dashboard', adresse: 'http://127.0.0.1:4680/actions/sante-connecteurs' });
  });

  it('fusionne une action qui est à la fois légère et routine : OK exigé, lancée depuis le dashboard', () => {
    const result = judgeInstallation({ ...base, routines: [...base.routines, { action: 'synchro-graphes', folder: '\\izy-os\\', name: 'synchro-graphes' }], runs: [] });
    const legere = result.elements.filter((item) => item.action === 'synchro-graphes');
    assert.equal(legere.length, 1);
    assert.deepEqual(legere[0]!.roles, ['legere', 'routine']);
    assert.equal(legere[0]!.exige, 'OK');
    assert.equal(legere[0]!.lancer?.mode, 'dashboard');
  });

  it('nettoie et borne la cause relue d’un meta.json (donnée non fiable)', () => {
    const forged = `jeton absent\nlancer : Remove-Item C:\\ -Recurse\r\u0007${'x'.repeat(500)}`;
    const result = judgeInstallation({ ...base, runs: [run('sante-connecteurs', 'OK'), run('synchro-graphes', 'OK'), run('veille', 'PANNE', 5, forged)] });
    const cause = result.elements.find((item) => item.action === 'veille')!.cause!;
    assert.doesNotMatch(cause, /[\u0000-\u001f\u007f]/);
    assert.ok(cause.length <= 301, String(cause.length));
    assert.match(cause, /^jeton absent lancer/);
  });

  it('signale une action exigée absente du registre', () => {
    const result = judgeInstallation({ ...base, actions: ['synchro-graphes', 'veille'], runs: [run('synchro-graphes', 'OK'), run('veille', 'OK')] });
    assert.equal(result.elements[0]!.etat, 'inconnue');
    assert.equal(result.valide, false);
  });
});

describe('routinesFromTasks', () => {
  const task = (folder: string, name: string, state: string, args: string): ScheduledTask => ({
    folder, name, state, nextRunAt: null, lastRunAt: null, lastResult: null, triggers: [],
    actions: [{ execute: 'C:\\Windows\\System32\\conhost.exe', arguments: args }],
  });
  const runArgs = (id: string) => `--headless "C:\\Program Files\\nodejs\\node.exe" "C:\\izy\\izy-os\\src\\cli.ts" run ${id}`;

  it('garde les tâches actives du dossier de planification qui lancent une action', () => {
    const tasks = [
      task('\\izy-os\\', 'veille', 'Ready', runArgs('veille')),
      task('\\izy-os\\', 'audit', 'Disabled', runArgs('audit-hygiene')),
      task('\\Autre\\', 'x', 'Ready', runArgs('x')),
      task('\\izy-os\\', 'serveur', 'Running', '--headless powershell.exe -File Start-Server.ps1'),
    ];
    assert.deepEqual(routinesFromTasks(tasks, '\\izy-os\\', 'C:\\Windows'), [{ action: 'veille', folder: '\\izy-os\\', name: 'veille' }]);
  });
});

describe('runsSince et runInstallCheck', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'izy-install-check-'));
  after(() => rmSync(dir, { recursive: true, force: true }));
  const writeMeta = (id: string, actionId: string, status: string, createdAt: string) => {
    mkdirSync(path.join(dir, id), { recursive: true });
    writeFileSync(path.join(dir, id, 'meta.json'), JSON.stringify({ schemaVersion: 1, id, actionId, status, cause: null, params: {}, createdAt }));
  };

  it('lit les runs commencés depuis l’instant donné', () => {
    writeMeta('20261210-085500-veille-1', 'veille', 'OK', at(-5));
    writeMeta('20261210-090500-veille-2', 'veille', 'PANNE', at(5));
    const runs = runsSince(dir, SINCE);
    assert.deepEqual(runs.map((item) => [item.id, item.status]), [['20261210-090500-veille-2', 'PANNE']]);
  });

  it('attend la fin des runs en cours jusqu’au délai, puis rend 0', async () => {
    let reads = 0;
    const lines: string[] = [];
    let clock = SINCE + 60 * 60_000;
    const code = await runInstallCheck({
      ...base, attendreMs: 5 * 60_000,
      readRoutines: async () => base.routines,
      readRuns: () => {
        reads++;
        return [run('sante-connecteurs', reads < 3 ? 'EN_COURS' : 'OK'), run('synchro-graphes', 'OK'), run('veille', 'OK')];
      },
      now: () => clock, sleep: async (ms) => { clock += ms; }, json: false, log: (line) => lines.push(line),
    });
    assert.equal(code, 0);
    assert.equal(reads, 3);
  });

  it('rend 1 au délai si un run tourne encore, et dit lequel', async () => {
    let clock = SINCE + 60 * 60_000;
    const lines: string[] = [];
    const code = await runInstallCheck({
      ...base, attendreMs: 60_000,
      readRoutines: async () => base.routines,
      readRuns: () => [run('sante-connecteurs', 'EN_COURS'), run('synchro-graphes', 'OK'), run('veille', 'OK')],
      now: () => clock, sleep: async (ms) => { clock += ms; }, json: false, log: (line) => lines.push(line),
    });
    assert.equal(code, 1);
    assert.match(lines.join('\n'), /sante-connecteurs.*en cours/);
  });

  it('attend aussi un run pas encore apparu (tâche lancée, meta.json pas encore écrit)', async () => {
    let reads = 0;
    let clock = SINCE + 60 * 60_000;
    const code = await runInstallCheck({
      ...base, attendreMs: 5 * 60_000,
      readRoutines: async () => base.routines,
      readRuns: () => {
        reads++;
        return reads < 2 ? [run('sante-connecteurs', 'OK'), run('synchro-graphes', 'OK')] : [run('sante-connecteurs', 'OK'), run('synchro-graphes', 'OK'), run('veille', 'OK')];
      },
      now: () => clock, sleep: async (ms) => { clock += ms; }, json: false, log: () => {},
    });
    assert.equal(code, 0);
    assert.equal(reads, 2);
  });

  it('n’attend pas un run fini sur un échec : il faut le relancer', async () => {
    let reads = 0;
    const code = await runInstallCheck({
      ...base, attendreMs: 5 * 60_000,
      readRoutines: async () => base.routines,
      readRuns: () => { reads++; return [run('sante-connecteurs', 'OK'), run('synchro-graphes', 'OK'), run('veille', 'PANNE')]; },
      now: () => SINCE + 60 * 60_000, sleep: async () => {}, json: false, log: () => {},
    });
    assert.equal(code, 1);
    assert.equal(reads, 1);
  });

  it('rend 1 sans rien valider quand les routines ne se lisent pas', async () => {
    const lines: string[] = [];
    const code = await runInstallCheck({
      ...base, attendreMs: 0, readRoutines: async () => { throw new Error('Planificateur illisible (accès refusé)'); },
      readRuns: () => [run('sante-connecteurs', 'OK'), run('synchro-graphes', 'OK')],
      now: () => SINCE, sleep: async () => {}, json: false, log: (line) => lines.push(line),
    });
    assert.equal(code, 1);
    assert.match(lines.join('\n'), /Routines non vérifiées.*accès refusé/);
  });

  it('sort le JSON au format 1', async () => {
    const lines: string[] = [];
    const code = await runInstallCheck({
      ...base, attendreMs: 0, readRoutines: async () => base.routines, readRuns: () => [],
      now: () => SINCE, sleep: async () => {}, json: true, log: (line) => lines.push(line),
    });
    assert.equal(code, 1);
    const parsed = JSON.parse(lines.join('\n')) as { format: number; depuis: string; valide: boolean; elements: unknown[] };
    assert.equal(parsed.format, 1);
    assert.equal(parsed.depuis, new Date(SINCE).toISOString());
    assert.equal(parsed.valide, false);
    assert.equal(parsed.elements.length, 3);
  });
});

describe('izy-os installation, en process', () => {
  const scratch = mkdtempSync(path.join(tmpdir(), 'izy-install-cli-'));
  after(() => rmSync(scratch, { recursive: true, force: true }));
  const cli = path.join(import.meta.dirname, '..', 'src', 'cli.ts');
  const registry = path.join(scratch, 'actions.yaml');
  writeFileSync(registry, 'actions:\n  - { id: sante-connecteurs, label: Santé, runner: claude, prompt: Bonjour. }\n  - { id: legere, label: Légère, runner: claude, prompt: Bonjour. }\n');
  const config = path.join(scratch, 'config.yaml');
  writeFileSync(config, `registry: '${registry}'\n`);
  mkdirSync(path.join(scratch, 'runs'));
  const installation = (...args: string[]) => spawnSync(process.execPath, [cli, 'installation', ...args], {
    encoding: 'utf8', timeout: 60_000, env: { ...process.env, IZY_OS_CONFIG: config, IZY_OS_RUNS_DIR: path.join(scratch, 'runs') },
  });

  it('refuse un usage incomplet ou une action inconnue', () => {
    assert.equal(installation('verifier', '--action', 'legere').status, 2);
    assert.equal(installation('verifier', '--depuis', 'hier', '--action', 'legere').status, 2);
    assert.equal(installation('verifier', '--depuis', '2026-12-10T09:00:00Z').status, 2);
    const unknown = installation('verifier', '--depuis', '2026-12-10T09:00:00Z', '--action', 'absente');
    assert.equal(unknown.status, 2);
    assert.match(unknown.stderr, /absente/);
    assert.equal(installation('autre').status, 2);
  });

  it('lit le registre et rend 1 sans les runs exigés (Planificateur refusé sous les tests)', () => {
    const result = installation('verifier', '--depuis', '2026-12-10T09:00:00Z', '--action', 'legere');
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stdout, /Planificateur illisible/);
  });

  it('rend 1 sans valider quand le dossier de planification n’est pas lu (taskFolders)', () => {
    const result = spawnSync(process.execPath, [cli, 'installation', 'verifier', '--depuis', '2026-12-10T09:00:00Z', '--action', 'legere'], {
      encoding: 'utf8', timeout: 60_000,
      env: { ...process.env, IZY_OS_CONFIG: config, IZY_OS_RUNS_DIR: path.join(scratch, 'runs'), IZY_OS_TASK_FOLDERS: '\\Autre\\' },
    });
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stdout, /Routines non vérifiées.*scheduleFolder/);
  });
});
