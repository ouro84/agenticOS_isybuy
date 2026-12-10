// `izy-os config ajouter` (#49, D495) : ajoute une clé absente de config.yaml, ne change jamais une clé réglée, valide la
// valeur par les règles du chargement et garde les commentaires. Jamais la configuration réelle du poste : fichiers temporaires.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { addConfigValue, CONFIG_PREFIX, parseConfigKeyPath, runConfigAdd } from '../src/config-add.ts';
import { parseConfig } from '../src/config.ts';

const always = () => true;
const never = () => false;

describe('parseConfigKeyPath', () => {
  it('lit une clé de premier niveau', () => {
    assert.deepEqual(parseConfigKeyPath('operatorName'), { path: ['operatorName'] });
  });

  it('lit une valeur de poste en trois segments', () => {
    assert.deepEqual(parseConfigKeyPath('poste.AgentPO.specs'), { path: ['poste', 'AgentPO', 'specs'] });
  });

  it('refuse une clé inconnue, poste seul, ou un segment de trop', () => {
    for (const key of ['inconnue', 'poste', 'poste.AgentPO', 'operatorName.x', 'poste.AgentPO.specs.x', 'poste..specs', 'poste.Agent PO.specs', '']) {
      assert.ok('error' in parseConfigKeyPath(key), key);
    }
  });
});

describe('addConfigValue', () => {
  it('ajoute une clé dans un fichier vide, relue par parseConfig', () => {
    const result = addConfigValue('', ['operatorName'], 'Laurent', { exists: always });
    assert.equal(result.kind, 'written');
    assert.equal(parseConfig(result.kind === 'written' ? result.text : '').values.operatorName, 'Laurent');
  });

  it('garde les commentaires et les autres clés', () => {
    const before = '# Configuration du poste\nport: 4681 # mon port\n';
    const result = addConfigValue(before, ['operatorName'], 'Laurent', { exists: always });
    assert.equal(result.kind, 'written');
    const text = result.kind === 'written' ? result.text : '';
    assert.match(text, /# Configuration du poste/);
    assert.match(text, /# mon port/);
    const parsed = parseConfig(text);
    assert.equal(parsed.values.port, 4681);
    assert.equal(parsed.values.operatorName, 'Laurent');
  });

  it('ne change jamais une clé déjà réglée à une autre valeur', () => {
    const result = addConfigValue('operatorName: Arnaud\n', ['operatorName'], 'Laurent', { exists: always });
    assert.deepEqual(result, { kind: 'different', current: 'Arnaud' });
  });

  it('dit « même valeur » sans rien écrire', () => {
    assert.deepEqual(addConfigValue('operatorName: Laurent\n', ['operatorName'], 'Laurent', { exists: always }), { kind: 'same' });
  });

  it('traite une clé écrite sans valeur comme absente', () => {
    const result = addConfigValue('operatorName:\n', ['operatorName'], 'Laurent', { exists: always });
    assert.equal(result.kind, 'written');
    assert.equal(parseConfig(result.kind === 'written' ? result.text : '').values.operatorName, 'Laurent');
  });

  it('refuse une valeur que le chargement ignorerait', () => {
    assert.equal(addConfigValue('', ['operatorName'], 'Lau\nrent', { exists: always }).kind, 'refused');
    assert.equal(addConfigValue('', ['port'], 'abc', { exists: always }).kind, 'refused');
    assert.equal(addConfigValue('', ['port'], 80, { exists: always }).kind, 'refused');
  });

  it('accepte une valeur JSON typée (entier, table)', () => {
    const port = addConfigValue('', ['port'], 4681, { exists: always });
    assert.equal(parseConfig(port.kind === 'written' ? port.text : '').values.port, 4681);
    const connectors = { Notion: { uuid: '00000000-0000-4000-8000-000000000000', url: 'https://mcp.notion.com/mcp' } };
    const table = addConfigValue('', ['cloudConnectors'], connectors, { exists: always });
    assert.deepEqual(parseConfig(table.kind === 'written' ? table.text : '').values.cloudConnectors, connectors);
  });

  it('ajoute une valeur de poste à côté des valeurs déjà réglées', () => {
    const before = "poste: { AgentPO: { python: 'C:\\Outils\\Python312\\python.exe' } }\n";
    const result = addConfigValue(before, ['poste', 'AgentPO', 'specs'], 'C:\\Users\\Jean Dupont\\izy\\Specs', { exists: always });
    assert.equal(result.kind, 'written');
    const values = parseConfig(result.kind === 'written' ? result.text : '').values.poste;
    assert.equal(values.AgentPO?.python, 'C:\\Outils\\Python312\\python.exe');
    assert.equal(values.AgentPO?.specs, 'C:\\Users\\Jean Dupont\\izy\\Specs');
  });

  it('crée le bloc poste et le fournisseur s’ils manquent', () => {
    const result = addConfigValue('port: 4680\n', ['poste', 'AgentPO', 'specs'], 'C:\\izy\\Specs', { exists: always });
    assert.equal(result.kind, 'written');
    assert.equal(parseConfig(result.kind === 'written' ? result.text : '').values.poste.AgentPO?.specs, 'C:\\izy\\Specs');
  });

  it('remplit un bloc poste écrit sans valeur', () => {
    const result = addConfigValue('# c\nposte:\noperatorName: Laurent\n', ['poste', 'AgentPO', 'specs'], 'C:\\izy\\Specs', { exists: always });
    assert.equal(result.kind, 'written');
    const parsed = parseConfig(result.kind === 'written' ? result.text : '');
    assert.equal(parsed.values.poste.AgentPO?.specs, 'C:\\izy\\Specs');
    assert.equal(parsed.values.operatorName, 'Laurent');
  });

  it('refuse une valeur de poste introuvable ou relative', () => {
    assert.equal(addConfigValue('', ['poste', 'AgentPO', 'specs'], 'C:\\izy\\Specs', { exists: never }).kind, 'refused');
    assert.equal(addConfigValue('', ['poste', 'AgentPO', 'specs'], 'izy\\Specs', { exists: always }).kind, 'refused');
  });

  it('refuse un bloc poste qui n’est pas une table', () => {
    assert.equal(addConfigValue('poste: 3\n', ['poste', 'AgentPO', 'specs'], 'C:\\izy\\Specs', { exists: always }).kind, 'refused');
  });

  it('traite un document fait d’un `---` et de commentaires comme vide', () => {
    const result = addConfigValue('---\n# rien encore\n', ['operatorName'], 'Laurent', { exists: always });
    assert.equal(result.kind, 'written');
    assert.equal(parseConfig(result.kind === 'written' ? result.text : '').values.operatorName, 'Laurent');
  });

  it('refuse une valeur mal typée avant de la comparer à la valeur réglée', () => {
    assert.equal(addConfigValue('port: 4681\n', ['port'], '4681', { exists: always }).kind, 'refused');
  });

  it('compare la valeur réglée et la nouvelle après la même normalisation qu’au chargement', () => {
    assert.deepEqual(addConfigValue('operatorName: Laurent\n', ['operatorName'], ' Laurent ', { exists: always }), { kind: 'same' });
    assert.deepEqual(addConfigValue('runsDir: C:\\izy\\runs\n', ['runsDir'], 'C:\\izy\\runs\\', { exists: always }), { kind: 'same' });
    assert.deepEqual(addConfigValue("poste: { AgentPO: { specs: 'C:\\izy\\Specs' } }\n", ['poste', 'AgentPO', 'specs'], 'C:\\izy\\Specs\\', { exists: always }), { kind: 'same' });
  });

  it('refuse un fichier illisible ou dont la racine n’est pas une table', () => {
    assert.equal(addConfigValue('port: [\n', ['operatorName'], 'Laurent', { exists: always }).kind, 'refused');
    assert.equal(addConfigValue('- a\n- b\n', ['operatorName'], 'Laurent', { exists: always }).kind, 'refused');
    assert.equal(addConfigValue('port: 1\nport: 2\n', ['operatorName'], 'Laurent', { exists: always }).kind, 'refused');
  });
});

describe('runConfigAdd', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'izy-config-add-'));
  after(() => rmSync(dir, { recursive: true, force: true }));
  const quiet = { log: () => {}, error: () => {} };

  it('crée le fichier et son dossier s’ils manquent', async () => {
    const file = path.join(dir, 'neuf', '.izy-os', 'config.yaml');
    assert.equal(await runConfigAdd('operatorName', 'Laurent', { file, ...quiet }), 0);
    assert.equal(parseConfig(readFileSync(file, 'utf8')).values.operatorName, 'Laurent');
  });

  it('rend 3 et ne touche pas le fichier quand la clé a une autre valeur', async () => {
    const file = path.join(dir, 'autre.yaml');
    writeFileSync(file, 'operatorName: Arnaud\n');
    const lines: string[] = [];
    assert.equal(await runConfigAdd('operatorName', 'Laurent', { file, log: () => {}, error: (line) => lines.push(line) }), 3);
    assert.equal(readFileSync(file, 'utf8'), 'operatorName: Arnaud\n');
    assert.match(lines.join('\n'), /Arnaud/);
  });

  it('rend 0 sans réécrire quand la valeur est la même', async () => {
    const file = path.join(dir, 'meme.yaml');
    writeFileSync(file, '# garde\noperatorName: Laurent\n');
    assert.equal(await runConfigAdd('operatorName', 'Laurent', { file, ...quiet }), 0);
    assert.equal(readFileSync(file, 'utf8'), '# garde\noperatorName: Laurent\n');
  });

  it('refuse un fichier en UTF-16 sans l’écraser', async () => {
    const file = path.join(dir, 'utf16.yaml');
    const bytes = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('port: 4680\n', 'utf16le')]);
    writeFileSync(file, bytes);
    assert.equal(await runConfigAdd('operatorName', 'Laurent', { file, ...quiet }), 2);
    assert.deepEqual(readFileSync(file), bytes);
  });

  it('lit une valeur JSON avec --json, refuse un JSON invalide', async () => {
    const file = path.join(dir, 'json.yaml');
    assert.equal(await runConfigAdd('port', '4681', { file, json: true, ...quiet }), 0);
    assert.equal(parseConfig(readFileSync(file, 'utf8')).values.port, 4681);
    assert.equal(await runConfigAdd('retentionDeleteAfterDays', '{', { file, json: true, ...quiet }), 2);
  });

  it('vérifie l’existence d’une valeur de poste sur le disque', async () => {
    const file = path.join(dir, 'poste.yaml');
    assert.equal(await runConfigAdd('poste.AgentPO.specs', path.join(dir, 'absent'), { file, ...quiet }), 2);
    assert.equal(existsSync(file), false);
    assert.equal(await runConfigAdd('poste.AgentPO.specs', dir, { file, ...quiet }), 0);
    assert.equal(parseConfig(readFileSync(file, 'utf8')).values.poste.AgentPO?.specs, dir);
  });

  it('refuse sans fichier de configuration visé (tests sans IZY_OS_CONFIG)', async () => {
    assert.equal(await runConfigAdd('operatorName', 'Laurent', { file: null, ...quiet }), 2);
  });

  it('suggère --json quand un texte numérique est refusé', async () => {
    const file = path.join(dir, 'suggestion.yaml');
    const lines: string[] = [];
    assert.equal(await runConfigAdd('port', '4681', { file, log: () => {}, error: (line) => lines.push(line) }), 2);
    assert.match(lines.join('\n'), /--json/);
  });

  it('lit une valeur JSON dans un fichier UTF-8, BOM compris (--fichier)', async () => {
    const file = path.join(dir, 'fichier.yaml');
    const valueFile = path.join(dir, 'connecteurs.json');
    const connectors = { Notion: { uuid: '00000000-0000-4000-8000-000000000000', url: 'https://mcp.notion.com/mcp' } };
    writeFileSync(valueFile, `﻿${JSON.stringify(connectors)}`, 'utf8');
    assert.equal(await runConfigAdd('cloudConnectors', null, { file, valueFile, ...quiet }), 0);
    assert.deepEqual(parseConfig(readFileSync(file, 'utf8')).values.cloudConnectors, connectors);
    writeFileSync(valueFile, '{', 'utf8');
    assert.equal(await runConfigAdd('autoRunsPerDay', null, { file, valueFile, ...quiet }), 2);
    assert.equal(await runConfigAdd('autoRunsPerDay', null, { file, valueFile: path.join(dir, 'absent.json'), ...quiet }), 2);
  });

  it('rend 1 sans le préfixe des refus quand l’écriture échoue', async () => {
    const blocker = path.join(dir, 'bloque');
    writeFileSync(blocker, 'pas un dossier');
    const lines: string[] = [];
    assert.equal(await runConfigAdd('operatorName', 'Laurent', { file: path.join(blocker, 'config.yaml'), log: () => {}, error: (line) => lines.push(line) }), 1);
    assert.ok(!lines.join('\n').startsWith(CONFIG_PREFIX));
  });
});

describe('izy-os config, en process', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'izy-config-cli-'));
  after(() => rmSync(dir, { recursive: true, force: true }));
  const cli = path.join(import.meta.dirname, '..', 'src', 'cli.ts');
  const file = path.join(dir, 'config.yaml');
  const config = (...args: string[]) => spawnSync(process.execPath, [cli, 'config', ...args], {
    encoding: 'utf8', timeout: 60_000, env: { ...process.env, IZY_OS_CONFIG: file },
  });

  it('ajoute une clé, puis rend 3 pour une autre valeur', () => {
    const first = config('ajouter', 'operatorName', 'Laurent');
    assert.equal(first.status, 0, first.stderr);
    assert.equal(parseConfig(readFileSync(file, 'utf8')).values.operatorName, 'Laurent');
    const second = config('ajouter', 'operatorName', 'Camille');
    assert.equal(second.status, 3);
    assert.match(second.stderr, /Laurent/);
  });

  it('lit --json et refuse une sous-commande inconnue', () => {
    assert.equal(config('ajouter', 'port', '4681', '--json').status, 0);
    assert.equal(parseConfig(readFileSync(file, 'utf8')).values.port, 4681);
    assert.equal(config('changer', 'port', '4682').status, 2);
    assert.equal(config('ajouter', 'port').status, 2);
  });

  it('lit la valeur dans un fichier avec --fichier, jamais avec une valeur en plus', () => {
    const valueFile = path.join(dir, 'valeur.json');
    writeFileSync(valueFile, '3', 'utf8');
    assert.equal(config('ajouter', 'autoRunsPerDay', '--fichier', valueFile).status, 0);
    assert.equal(parseConfig(readFileSync(file, 'utf8')).values.autoRunsPerDay, 3);
    assert.equal(config('ajouter', 'retentionDeleteAfterDays', '30', '--fichier', valueFile).status, 2);
  });
});
