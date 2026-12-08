// Santé des tâches planifiées qui lancent une action absente du registre (#11) : fonction pure, jamais le vrai Planificateur.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { unknownActionTasks } from '../src/server/schedule.ts';
import type { ScheduledTask } from '../src/server/schedule.ts';
import type { ProviderStatus } from '../src/contract/providers.ts';

const context = { scheduleFolder: '\\AgenticOS\\', systemRoot: 'C:\\WINDOWS' };
const task = (name: string, id: string | null, folder = '\\AgenticOS\\'): ScheduledTask => ({
  folder, name, state: 'Ready', nextRunAt: null, lastRunAt: null, lastResult: null, triggers: [],
  actions: [{
    execute: 'C:\\WINDOWS\\System32\\conhost.exe',
    arguments: id === null ? '--headless notepad' : `--headless "C:\\Program Files\\nodejs\\node.exe" "C:\\Poste\\AgenticOS\\src\\cli.ts" run ${id}`,
  }],
});
const actions = [{ id: 'brief' }];
const provider = (state: ProviderStatus['state'], ids: string[]): ProviderStatus => ({
  name: 'agentpo', dir: 'C:\\x', manifest: 'C:\\x\\m.yaml', source: 'decouvert', state,
  actions: ids.map((id) => ({ id, label: id, allowedTools: [], proposableTools: [], addDirs: [] })),
});

describe('unknownActionTasks', () => {
  it('avertit pour une tâche qui vise une action absente', () => {
    const out = unknownActionTasks([task('brief-etat', 'brief-etat')], actions, [], context);
    assert.equal(out.length, 1);
    assert.equal(out[0]!.id, 'planificateur:action-inconnue:brief-etat');
    assert.equal(out[0]!.level, 'warning');
    assert.match(out[0]!.message, /\\AgenticOS\\brief-etat.*« brief-etat »/);
  });
  it('ignore une action présente (sans casse), une cible illisible et un autre dossier', () => {
    const tasks = [task('a', 'BRIEF'), task('b', null), task('c', 'brief-etat', '\\Autre\\')];
    assert.deepEqual(unknownActionTasks(tasks, actions, [], context), []);
  });
  it('nomme le fournisseur en attente ou refusé', () => {
    const wait = unknownActionTasks([task('t', 'brief-etat')], actions, [provider('en-attente', ['brief-etat'])], context);
    assert.match(wait[0]!.message, /Fournisseur agentpo à accepter\./);
    const refused = unknownActionTasks([task('t', 'brief-etat')], actions, [provider('refuse', ['brief-etat'])], context);
    assert.match(refused[0]!.message, /Fournisseur agentpo refusé\./);
    const other = unknownActionTasks([task('t', 'brief-etat')], actions, [provider('charge', ['brief-etat'])], context);
    assert.doesNotMatch(other[0]!.message, /Fournisseur/);
  });
});
