// Santé des tâches planifiées qui lancent une action absente du registre (#11) : fonction pure, jamais le vrai Planificateur.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createApp } from '../src/server/app.ts';
import type { IndexReader } from '../src/server/app.ts';
import { MarksStore } from '../src/server/marks.ts';
import { SearchIndex } from '../src/server/search.ts';
import { unknownActionTasks } from '../src/server/schedule.ts';
import type { ScheduledTask } from '../src/server/schedule.ts';
import type { ProviderStatus } from '../src/contract/providers.ts';

const context = { systemRoot: 'C:\\WINDOWS' };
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
    assert.equal(out[0]!.id, 'planificateur:action-inconnue:\\AgenticOS\\brief-etat');
    assert.equal(out[0]!.level, 'warning');
    assert.match(out[0]!.message, /\\AgenticOS\\brief-etat.*« brief-etat »/);
  });
  it('ignore une action présente (sans casse) et une tâche sans la forme écrite, quel que soit son dossier', () => {
    const tasks = [task('a', 'BRIEF'), task('b', null), task('c', null, '\\Autre\\'), task('d', 'brief', '\\AgentPO\\')];
    assert.deepEqual(unknownActionTasks(tasks, actions, [], context), []);
  });
  it('avertit aussi pour une tâche d’un autre dossier lu qui vise une action absente', () => {
    const out = unknownActionTasks([task('brief-etat', 'brief-etat', '\\AgentPO\\')], actions, [], context);
    assert.equal(out.length, 1);
    assert.match(out[0]!.message, /\\AgentPO\\brief-etat.*« brief-etat »/);
  });
  it('deux tâches du même nom dans deux dossiers : deux avertissements d’id distincts', () => {
    const out = unknownActionTasks([task('t', 'brief-etat'), task('t', 'brief-etat', '\\AgentPO\\')], actions, [], context);
    assert.equal(out.length, 2);
    assert.notEqual(out[0]!.id, out[1]!.id);
  });
  it('nomme le fournisseur en attente ou refusé', () => {
    const wait = unknownActionTasks([task('t', 'brief-etat')], actions, [provider('en-attente', ['brief-etat'])], context);
    assert.match(wait[0]!.message, /Fournisseur agentpo à accepter\./);
    const refused = unknownActionTasks([task('t', 'brief-etat')], actions, [provider('refuse', ['brief-etat'])], context);
    assert.match(refused[0]!.message, /Fournisseur agentpo refusé\./);
    const other = unknownActionTasks([task('t', 'brief-etat')], actions, [provider('charge', ['brief-etat'])], context);
    assert.doesNotMatch(other[0]!.message, /Fournisseur/);
  });
  it('compare l’id du fournisseur sans casse', () => {
    const out = unknownActionTasks([task('t', 'brief-etat')], actions, [provider('en-attente', ['Brief-Etat'])], context);
    assert.match(out[0]!.message, /à accepter\./);
  });
  it('un fournisseur écarté ne donne pas de suffixe', () => {
    const out = unknownActionTasks([task('t', 'brief-etat')], actions, [provider('ecarte', ['brief-etat'])], context);
    assert.equal(out.length, 1);
    assert.doesNotMatch(out[0]!.message, /Fournisseur/);
  });
});

describe('GET /api/health : tâches vers une action absente', () => {
  const empty: IndexReader = { epoch: 0, startedAt: '', list: () => [], get: () => undefined, report: () => null, errors: () => [] };
  const systemRoot = process.env.SystemRoot ?? process.env.windir ?? 'C:\\Windows';
  const health = async (tasks: ScheduledTask[]) => {
    const schedule = {
      current: () => ({ tasks, readAt: null, pending: false, error: null }),
      healthErrors: () => [],
    };
    const app = createApp({
      index: empty, marks: new MarksStore({ index: { ...empty, setMarks: () => {} } }), search: new SearchIndex(),
      distDir: '.', getPort: () => 1, scheduleFolder: '\\AgenticOS\\', schedule,
      registry: { actions: [{ id: 'brief', label: 'Brief', provider: 'P', runner: 'script', params: [] }] } as never,
      claude: { find: () => ({ path: 'x', via: 'npm', tried: [] }) },
    });
    return (await app.request('/api/health', { headers: { host: '127.0.0.1:1' } })).json() as Promise<{ errors: { id: string; level?: string }[] }>;
  };
  it('avertit quand une tâche du dossier lance une action absente', async () => {
    const t = task('brief-etat', 'brief-etat');
    t.actions[0]!.execute = systemRoot + '\\System32\\conhost.exe';
    const body = await health([t]);
    const entry = body.errors.find((error) => error.id === 'planificateur:action-inconnue:\\AgenticOS\\brief-etat');
    assert.ok(entry);
    assert.equal(entry.level, 'warning');
  });
});
