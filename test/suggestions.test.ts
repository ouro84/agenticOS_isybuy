// Suggestions du manifeste (#222, ADR-0064) : lecture de `suggestion:`, liste du poste face au Planificateur et à
// `autonomie.json`, instantané d'un run sans suggestion, commande `agenticos suggestions` lancée comme process.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { emptyAutonomy } from '../src/autonomy/file.ts';
import type { AutonomyRead } from '../src/autonomy/file.ts';
import { loadRegistry } from '../src/registry/load.ts';
import type { Action } from '../src/registry/schema.ts';
import { snapshotAction } from '../src/runs/params.ts';
import { buildTaskCommand } from '../src/schedule/command.ts';
import type { RawTrigger } from '../src/schedule/models.ts';
import type { PlanningContext, ScheduledTask } from '../src/server/schedule.ts';
import { buildSuggestions, formatSuggestions, scheduleSetArgs } from '../src/suggestions/list.ts';
import type { SuggestionsInput } from '../src/suggestions/list.ts';

const JIRA = 'mcp__claude_ai_Atlassian__createJiraIssue';
const NOTION = 'mcp__claude_ai_Notion__notion-create-pages';

const load = (lines: string[]) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'agenticos-suggestions-registry-'));
  const file = path.join(dir, 'actions.yaml');
  writeFileSync(file, lines.join('\n') + '\n', 'utf8');
  return { registry: loadRegistry(file), file };
};
const claude = (id: string, ...rest: string[]) => [
  `  - id: ${id}`, `    label: ${id}`, '    runner: claude', '    prompt: Bonjour', `    proposable_tools: [${JIRA}, ${NOTION}]`, ...rest.map((line) => `    ${line}`),
];
const script = (id: string, ...rest: string[]) => [`  - id: ${id}`, `    label: ${id}`, '    runner: script', '    command: run.ps1', ...rest.map((line) => `    ${line}`)];
const loadScript = (lines: string[]) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'agenticos-suggestions-script-'));
  writeFileSync(path.join(dir, 'run.ps1'), 'exit 0\n', 'utf8');
  const file = path.join(dir, 'actions.yaml');
  writeFileSync(file, lines.join('\n') + '\n', 'utf8');
  return loadRegistry(file);
};
const byId = (actions: readonly Action[], id: string): Action => {
  const found = actions.find((action) => action.id === id);
  assert.ok(found, `${id} absente`);
  return found;
};

describe('suggestion : manifeste', () => {
  it('cadence et autonomie valides, sous leur forme canonique', () => {
    const { registry } = load(['actions:', ...claude('a',
      'params: [{ name: equipe, type: string, default: OT, pattern: "OT|RAS" }]',
      'suggestion:',
      '  cadence: { modele: hebdomadaire, jours: [ven, lun, mar, mer, jeu], heure: "07:45", params: { equipe: RAS } }',
      `  autonomie: { niveau: automatique, accords: [${JIRA}] }`,
    )]);
    assert.deepEqual(registry.errors, []);
    assert.deepEqual(registry.warnings, []);
    assert.deepEqual(byId(registry.actions, 'a').suggestion, {
      cadence: { frequency: { type: 'jours-ouvres', heure: '07:45' }, params: { equipe: 'RAS' } },
      autonomie: { niveau: 'automatique', accords: [JIRA] },
    });
  });

  it('défauts du CLI : une semaine sur une, tous les jours ; valeur égale au défaut non écrite ; si: cloud', () => {
    const { registry } = load(['actions:',
      ...claude('h', 'suggestion: { cadence: { modele: hebdomadaire, jours: [jeu], heure: "14:30" } }'),
      ...claude('n', 'suggestion: { cadence: { modele: toutes-les-n-heures, heures: 3, debut: "08:00", fin: "17:00", si: cloud } }'),
      ...claude('d', 'params: [{ name: equipe, type: string, default: OT, pattern: "OT|RAS" }]', 'suggestion: { cadence: { modele: quotidien, heure: "06:00", params: { equipe: OT } } }'),
    ]);
    assert.deepEqual(registry.warnings, []);
    assert.deepEqual(byId(registry.actions, 'h').suggestion?.cadence?.frequency, { type: 'hebdomadaire', jours: ['jeu'], heure: '14:30', semaines: 1 });
    assert.deepEqual(byId(registry.actions, 'n').suggestion?.cadence, {
      frequency: { type: 'toutes-les-n-heures', heures: 3, debut: '08:00', fin: '17:00', jours: 'tous' }, params: {}, si: 'cloud',
    });
    assert.deepEqual(byId(registry.actions, 'd').suggestion?.cadence?.params, {});
  });

  it('sous-clé fautive : ignorée seule, avertissement qui nomme le champ, action chargée', () => {
    const cases: Array<[string[], string, RegExp]> = [
      [['suggestion: { cadence: { modele: mensuel, heure: "07:30" } }'], 'suggestion.cadence', /modele attendu/],
      [['suggestion: { cadence: { modele: quotidien, heure: "25:00" } }'], 'suggestion.cadence', /heure attendue/],
      [['suggestion: { cadence: { modele: quotidien, heure: "07:30", minute: 3 } }'], 'suggestion.cadence', /clé inconnue « minute »/],
      [['suggestion: { cadence: { modele: quotidien, heure: "07:30", si: notion } }'], 'suggestion.cadence', /si : cloud attendu/],
      [['suggestion: { cadence: { modele: quotidien, heure: "07:30", params: { libre: x } } }'], 'suggestion.cadence', /pas modifiable/],
      [['params: [{ name: texte, type: text, required: true }]', 'suggestion: { cadence: { modele: quotidien, heure: "07:30" } }'], 'suggestion.cadence', /non planifiable.*obligatoire/],
      [['suggestion: { autonomie: { accords: [mcp__autre__outil] } }'], 'suggestion.autonomie', /hors des proposable_tools/],
      [[`suggestion: { autonomie: { accords: [${JIRA}, ${JIRA}] } }`], 'suggestion.autonomie', /deux fois/],
      [['suggestion: { autonomie: { niveau: toujours } }'], 'suggestion.autonomie', /niveau attendu/],
      [['suggestion: { autonomie: {} }'], 'suggestion.autonomie', /niveau ou accords/],
      [['suggestion: { autonomie: { accords: [] } }'], 'suggestion.autonomie', /liste non vide/],
      [['suggestion: oui'], 'suggestion', /map attendue/],
      [['suggestion: {}'], 'suggestion', /map vide/],
      [['suggestion: { planning: x }'], 'suggestion', /clé inconnue « planning »/],
    ];
    for (const [lines, field, message] of cases) {
      const { registry } = load(['actions:', ...claude('a', ...lines)]);
      assert.deepEqual(registry.errors, [], lines.join(' '));
      assert.equal(registry.actions.length, 1, lines.join(' '));
      assert.equal(Object.hasOwn(registry.actions[0]!, 'suggestion'), false, lines.join(' '));
      assert.equal(registry.warnings.length, 1, lines.join(' '));
      assert.equal(registry.warnings[0]!.field, field, lines.join(' '));
      assert.match(registry.warnings[0]!.message, message, lines.join(' '));
    }
  });

  it('une sous-clé fautive n’emporte pas l’autre', () => {
    const { registry } = load(['actions:', ...claude('a', 'suggestion:', '  cadence: { modele: quotidien, heure: 7 }', `  autonomie: { accords: [${NOTION}] }`)]);
    assert.deepEqual(byId(registry.actions, 'a').suggestion, { autonomie: { accords: [NOTION] } });
    assert.deepEqual(registry.warnings.map((issue) => issue.field), ['suggestion.cadence']);
    assert.match(registry.warnings[0]!.message, /entre guillemets/);
  });

  it('autonomie sur une action script : refusée ; cadence sur une action script : acceptée', () => {
    const registry = loadScript(['actions:', ...script('s', 'suggestion:', '  cadence: { modele: quotidien, heure: "03:00" }', '  autonomie: { niveau: automatique }')]);
    assert.deepEqual(byId(registry.actions, 's').suggestion, { cadence: { frequency: { type: 'quotidien', heure: '03:00' }, params: {} } });
    assert.match(registry.warnings[0]!.message, /seulement sur une action claude/);
  });

  it('une action refusée ne dit rien de sa suggestion', () => {
    const { registry } = load(['actions:', '  - { id: a, label: a, runner: claude, suggestion: { cadence: { modele: mensuel } } }']);
    assert.equal(registry.actions.length, 0);
    assert.deepEqual(registry.warnings, []);
  });

  it('sans suggestion : aucune clé, et l’instantané d’un run ne la porte jamais', () => {
    const { registry } = load(['actions:', ...claude('sans'), ...claude('avec', 'suggestion: { cadence: { modele: quotidien, heure: "07:30" } }')]);
    assert.equal(Object.hasOwn(byId(registry.actions, 'sans'), 'suggestion'), false);
    const plain = snapshotAction(byId(registry.actions, 'sans'), {}, new Date('2026-12-09T08:00:00Z'));
    const suggested = snapshotAction(byId(registry.actions, 'avec'), {}, new Date('2026-12-09T08:00:00Z'));
    assert.equal(Object.hasOwn(suggested, 'suggestion'), false);
    assert.deepEqual({ ...suggested, id: 'x', label: 'x', source: null }, { ...plain, id: 'x', label: 'x', source: null });
  });

  it('le registre racine suggère la plomberie, sans avertissement', () => {
    const registry = loadRegistry(path.join(import.meta.dirname, '..', 'actions.yaml'));
    assert.ok(!registry.warnings.some((issue) => (issue.field ?? '').startsWith('suggestion')), JSON.stringify(registry.warnings));
    const cadences = Object.fromEntries(registry.actions.filter((action) => action.suggestion?.cadence).map((action) => [action.id, action.suggestion!.cadence]));
    assert.deepEqual(cadences, {
      'sante-connecteurs': { frequency: { type: 'quotidien', heure: '07:30' }, params: {} },
      'prune-runs': { frequency: { type: 'quotidien', heure: '03:00' }, params: {} },
      'cloud-paquet': { frequency: { type: 'quotidien', heure: '16:00' }, params: {}, si: 'cloud' },
      'cloud-rapatrier': { frequency: { type: 'jours-ouvres', heure: '07:45' }, params: {}, si: 'cloud' },
    });
  });
});

// --- Liste du poste ---------------------------------------------------------------------------------------------------

const commandContext = { systemRoot: 'C:\\WINDOWS', nodePath: 'C:\\Program Files\\nodejs\\node.exe', root: 'C:\\Poste\\AgenticOS' };
const planning: PlanningContext = { scheduleFolder: '\\AgenticOS\\', unavailable: null, ...commandContext };

const daily = (time: string): RawTrigger => ({
  type: 'Daily', startBoundary: `2026-11-24T${time}:00`, endBoundary: null, enabled: true, randomDelay: null,
  repetitionInterval: null, repetitionDuration: null, daysInterval: 1, weeksInterval: null, daysOfWeek: null,
});
const logon: RawTrigger = { ...daily('00:00'), type: 'Logon', startBoundary: null, daysInterval: null };
const task = (folder: string, name: string, runs: string, triggers: RawTrigger[] = [daily('07:30')], state = 'Ready', params: Array<[string, string]> = []): ScheduledTask => {
  const built = buildTaskCommand(commandContext, runs, params);
  assert.ok(built.ok);
  return {
    folder, name, state, nextRunAt: null, lastRunAt: null, lastResult: 0, triggers,
    actions: [{ execute: built.command.execute, arguments: built.command.arguments }],
  };
};

const ACTIONS = load(['actions:',
  ...claude('sante', 'suggestion: { cadence: { modele: quotidien, heure: "07:30" } }'),
  ...claude('rituel', 'params: [{ name: equipe, type: string, default: OT, pattern: "OT|RAS" }]', 'suggestion: { cadence: { modele: quotidien, heure: "07:30", params: { equipe: RAS } } }'),
  ...claude('cloudy', 'suggestion: { cadence: { modele: jours-ouvres, heure: "07:45", si: cloud } }'),
  ...claude('auto', `suggestion: { autonomie: { niveau: automatique, accords: [${JIRA}, ${NOTION}] } }`),
  ...claude('rien'),
]).registry.actions;

const okAutonomy = (actions: Record<string, unknown> = {}): AutonomyRead => ({ state: 'ok', file: { ...emptyAutonomy(), actions: actions as never }, warnings: [] });
const input = (over: Partial<SuggestionsInput> = {}): SuggestionsInput => ({
  actions: ACTIONS, tasks: [], taskError: null, autonomy: okAutonomy(), context: planning, ...over,
});
const cadenceOf = (report: ReturnType<typeof buildSuggestions>, id: string) => report.actions.find((entry) => entry.action === id)?.cadence;

describe('suggestions : liste du poste', () => {
  it('seules les actions qui suggèrent figurent, dans l’ordre du registre', () => {
    const report = buildSuggestions(input());
    assert.deepEqual(report.actions.map((entry) => entry.action), ['sante', 'rituel', 'cloudy', 'auto']);
    assert.equal(report.schemaVersion, 1);
    assert.deepEqual(report.planificateur, { lisible: true, erreur: null, dossier: '\\AgenticOS\\' });
  });

  it('absente : cochée, commande schedule set complète', () => {
    const report = buildSuggestions(input());
    assert.deepEqual(cadenceOf(report, 'sante'), {
      cadence: { type: 'quotidien', heure: '07:30' }, libelle: 'Quotidien à 07:30', params: {}, si: null,
      etat: 'absente', cochee: true, commande: ['schedule', 'set', 'sante', '--modele', 'quotidien', '--heure', '07:30'], tache: null, raison: null,
    });
    assert.deepEqual(cadenceOf(report, 'rituel')?.commande, ['schedule', 'set', 'rituel', '--modele', 'quotidien', '--heure', '07:30', '--param', 'equipe=RAS']);
  });

  it('posée telle quelle : pas de case ; autre heure, autres paramètres ou désactivée : décochée', () => {
    const same = buildSuggestions(input({ tasks: [task('\\AgenticOS\\', 'sante', 'sante'), task('\\AgenticOS\\', 'rituel', 'rituel', [daily('07:30')], 'Ready', [['equipe', 'RAS']])] }));
    assert.equal(cadenceOf(same, 'sante')?.etat, 'posee');
    assert.equal(cadenceOf(same, 'sante')?.commande, null);
    assert.deepEqual(cadenceOf(same, 'sante')?.tache, { chemin: '\\AgenticOS\\sante', reglage: 'Quotidien à 07:30', active: true });
    assert.equal(cadenceOf(same, 'rituel')?.etat, 'posee');
    const other = buildSuggestions(input({ tasks: [task('\\AgenticOS\\', 'sante', 'sante', [daily('09:00')]), task('\\AgenticOS\\', 'rituel', 'rituel')] }));
    for (const id of ['sante', 'rituel']) {
      assert.equal(cadenceOf(other, id)?.etat, 'differente', id);
      assert.equal(cadenceOf(other, id)?.cochee, false, id);
      assert.equal(cadenceOf(other, id)?.commande?.[1], 'set', id);
    }
    const disabled = buildSuggestions(input({ tasks: [task('\\AgenticOS\\', 'sante', 'sante', [daily('07:30')], 'Disabled')] }));
    assert.equal(cadenceOf(disabled, 'sante')?.etat, 'differente');
    assert.equal(cadenceOf(disabled, 'sante')?.raison, 'tâche désactivée');
  });

  it('héritée reprenable : reprendre ; hors modèles, autre nom, doublon : lecture seule sans case', () => {
    const inherited = buildSuggestions(input({ tasks: [task('\\AgentPO\\', 'sante', 'sante')] }));
    assert.equal(cadenceOf(inherited, 'sante')?.etat, 'heritee');
    assert.deepEqual(cadenceOf(inherited, 'sante')?.commande, ['schedule', 'reprendre', 'sante']);
    assert.equal(cadenceOf(inherited, 'sante')?.cochee, false);
    const readOnly = buildSuggestions(input({ tasks: [
      task('\\AgenticOS\\', 'sante', 'sante', [daily('07:30'), logon]),
      task('\\AgenticOS\\', 'nuit', 'rituel'),
    ] }));
    for (const id of ['sante', 'rituel']) {
      assert.equal(cadenceOf(readOnly, id)?.etat, 'lecture-seule', id);
      assert.equal(cadenceOf(readOnly, id)?.commande, null, id);
    }
    assert.match(cadenceOf(readOnly, 'rituel')?.raison ?? '', /\\AgenticOS\\nuit/);
    const twice = buildSuggestions(input({ tasks: [task('\\AgenticOS\\', 'sante', 'sante'), task('\\AgentPO\\', 'sante', 'sante')] }));
    assert.equal(cadenceOf(twice, 'sante')?.etat, 'lecture-seule');
    assert.match(cadenceOf(twice, 'sante')?.raison ?? '', /\\AgentPO\\sante/);
  });

  it('si: cloud sans action cloud : sans objet ; avec une action cloud : proposée', () => {
    assert.equal(cadenceOf(buildSuggestions(input()), 'cloudy')?.etat, 'sans-objet');
    const withCloud = [...ACTIONS, { ...ACTIONS[0]!, id: 'nuage', suggestion: undefined, cloud: true } as Action];
    assert.equal(cadenceOf(buildSuggestions(input({ actions: withCloud })), 'cloudy')?.etat, 'absente');
  });

  it('Planificateur illisible ou dossier indisponible : inconnu, sans case', () => {
    const unread = buildSuggestions(input({ tasks: null, taskError: 'Planificateur illisible (refus)' }));
    assert.equal(cadenceOf(unread, 'sante')?.etat, 'inconnu');
    assert.equal(cadenceOf(unread, 'sante')?.commande, null);
    assert.deepEqual(unread.planificateur, { lisible: false, erreur: 'Planificateur illisible (refus)', dossier: '\\AgenticOS\\' });
    const off = buildSuggestions(input({ context: { ...planning, unavailable: 'scheduleFolder hors taskFolders' } }));
    assert.equal(cadenceOf(off, 'sante')?.etat, 'inconnu');
    assert.equal(off.planificateur.erreur, 'scheduleFolder hors taskFolders');
  });

  it('autonomie : cases décochées, niveau à poser au défaut, accord déjà donné, autre choix respecté', () => {
    const fresh = buildSuggestions(input()).actions.find((entry) => entry.action === 'auto')!;
    assert.deepEqual(fresh.autonomie.map((item) => [item.case, item.etat, item.cochee, item.commande]), [
      ['niveau', 'a-poser', false, ['autonomie', 'auto', '--niveau', 'automatique']],
      ['accord', 'a-poser', false, ['autonomie', 'auto', '--accorder', JIRA]],
      ['accord', 'a-poser', false, ['autonomie', 'auto', '--accorder', NOTION]],
    ]);
    assert.match(fresh.autonomie[1]!.effet, /ne joue que si l’action est au niveau automatique/);
    const chosen = buildSuggestions(input({ autonomy: okAutonomy({ auto: { niveau: 'demander', accords: [{ outil: JIRA, at: '2026-12-01T00:00:00Z' }] } }) }))
      .actions.find((entry) => entry.action === 'auto')!;
    assert.deepEqual(chosen.autonomie.map((item) => [item.etat, item.commande === null]), [['different', true], ['deja', true], ['a-poser', false]]);
    assert.equal(chosen.autonomie[0]!.actuel, 'demander');
    const already = buildSuggestions(input({ autonomy: okAutonomy({ auto: { niveau: 'automatique', depuis: '2026-12-01T00:00:00Z', accords: [] } }) }))
      .actions.find((entry) => entry.action === 'auto')!;
    assert.equal(already.autonomie[0]!.etat, 'deja');
    const broken = buildSuggestions(input({ autonomy: { state: 'invalid', error: 'autonomie.json illisible (EPERM)' } }));
    assert.deepEqual(broken.autonomie, { lisible: false, erreur: 'autonomie.json illisible (EPERM)' });
    assert.ok(broken.actions.find((entry) => entry.action === 'auto')!.autonomie.every((item) => item.etat === 'inconnu' && item.commande === null));
  });

  it('--registry repris dans chaque commande ; texte lisible', () => {
    const report = buildSuggestions(input({ registryFile: 'C:\\Mes tests\\actions.yaml' }));
    assert.deepEqual(cadenceOf(report, 'sante')?.commande?.slice(-2), ['--registry', 'C:\\Mes tests\\actions.yaml']);
    const lines = formatSuggestions(report);
    assert.ok(lines.includes('  [x] Cadence : Quotidien à 07:30 — à poser'), lines.join('\n'));
    assert.ok(lines.some((line) => line.includes('--registry "C:\\Mes tests\\actions.yaml"')), lines.join('\n'));
    assert.ok(lines.some((line) => line.startsWith('  [ ] Accord ')), lines.join('\n'));
  });

  it('commande set : chaque modèle donne les options du CLI', () => {
    assert.deepEqual(scheduleSetArgs('x', { frequency: { type: 'hebdomadaire', jours: ['lun', 'jeu'], heure: '12:45', semaines: 2 }, params: {} }),
      ['schedule', 'set', 'x', '--modele', 'hebdomadaire', '--heure', '12:45', '--jours', 'lun,jeu', '--semaines', '2']);
    assert.deepEqual(scheduleSetArgs('x', { frequency: { type: 'toutes-les-n-heures', heures: 3, debut: '08:00', fin: '17:00', jours: 'ouvres' }, params: {} }),
      ['schedule', 'set', 'x', '--modele', 'toutes-les-n-heures', '--heures', '3', '--debut', '08:00', '--fin', '17:00', '--jours', 'ouvres']);
  });
});

// --- Process -----------------------------------------------------------------------------------------------------------

describe('agenticos suggestions (process)', () => {
  let scratch: string;
  let registryFile: string;
  let configFile: string;
  before(() => {
    scratch = mkdtempSync(path.join(tmpdir(), 'agenticos-suggestions-cli-'));
    for (const dir of ['runs', 'state', 'lock']) mkdirSync(path.join(scratch, dir), { recursive: true });
    registryFile = path.join(scratch, 'actions.yaml');
    writeFileSync(registryFile, ['actions:', ...claude('sante', 'suggestion:', '  cadence: { modele: quotidien, heure: "07:30" }', `  autonomie: { accords: [${JIRA}] }`), ''].join('\n'));
    configFile = path.join(scratch, 'config.yaml');
    writeFileSync(configFile, `registry: ${registryFile}\n`);
  });
  after(() => rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));

  const run = (args: string[], folders: string) => {
    const inherited = { ...process.env };
    delete inherited.AGENTICOS_SCHEDULER_REAL;
    const result = spawnSync(process.execPath, [path.join(import.meta.dirname, '..', 'src', 'cli.ts'), 'suggestions', ...args], {
      encoding: 'utf8', timeout: 60_000,
      env: {
        ...inherited, AGENTICOS_RUNS_DIR: path.join(scratch, 'runs'), AGENTICOS_STATE_DIR: path.join(scratch, 'state'),
        AGENTICOS_LOCK_DIR: path.join(scratch, 'lock'), AGENTICOS_CONFIG: configFile, AGENTICOS_TASK_FOLDERS: folders,
      },
    });
    return { code: result.status, out: result.stdout, err: result.stderr };
  };

  it('--json : forme lue par la procédure, code 0 même sans Planificateur lisible', () => {
    // Sous node --test, la lecture réelle du Planificateur est refusée : la cadence reste d'état inconnu.
    const result = run(['--json', '--registry', registryFile], '\\AgenticOS\\');
    assert.equal(result.code, 0, result.err);
    const report = JSON.parse(result.out);
    assert.equal(report.schemaVersion, 1);
    assert.equal(report.planificateur.lisible, false);
    assert.equal(report.actions[0].cadence.etat, 'inconnu');
    assert.deepEqual(report.actions[0].autonomie[0].commande, ['autonomie', 'sante', '--accorder', JIRA, '--registry', registryFile]);
    const off = JSON.parse(run(['--json', '--registry', registryFile], '\\Zz\\').out);
    assert.match(off.planificateur.erreur, /scheduleFolder/);
  });

  it('texte par défaut ; argument en trop : code 2', () => {
    const text = run(['--registry', registryFile], '\\Zz\\');
    assert.equal(text.code, 0, text.err);
    assert.match(text.out, /^sante — sante/m);
    assert.equal(run(['sante', '--registry', registryFile], '\\Zz\\').code, 2);
  });
});
