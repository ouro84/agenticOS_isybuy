// Ligne de commande et périmètre d'une tâche planifiée (#75, ADR-0051, ADR-0015) : tests de garde.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import {
  buildTaskCommand, checkParamValues, judgeTask, paramValueProblem, parseTaskCommand, planifiability, reprisable, SAFE_PARAM_VALUE, timeLimitOf,
} from '../src/schedule/command.ts';
import type { CommandContext } from '../src/schedule/command.ts';
import { parseTasks } from '../src/server/schedule.ts';
import type { ScheduledTask } from '../src/server/schedule.ts';

const context: CommandContext = { systemRoot: 'C:\\WINDOWS', nodePath: 'C:\\Program Files\\nodejs\\node.exe', root: 'C:\\Poste\\AgenticOS' };
const scope = { scheduleFolder: '\\AgenticOS\\', systemRoot: context.systemRoot };

const REAL = parseTasks(readFileSync(new URL('./fixtures/schedule/real-tasks.json', import.meta.url), 'utf8'));
const realTask = (folder: string, name: string): ScheduledTask => {
  const found = REAL.find((task) => task.folder === folder && task.name === name);
  assert.ok(found, `${folder}${name} absente de la fixture`);
  return found;
};

const rituel = {
  id: 'rituel-sprint-planning', runner: 'claude' as const,
  params: [
    { name: 'equipe', type: 'string' as const, required: false, default: 'OT', pattern: 'OT|RAS' },
    { name: 'date', type: 'string' as const, required: false, pattern: '\\d{4}-\\d{2}-\\d{2}' },
    { name: 'note', type: 'text' as const, required: false },
    { name: 'libre', type: 'string' as const, required: false },
    { name: 'dossier', type: 'path' as const, required: false },
    { name: 'questions', type: 'questions' as const, required: false },
  ],
};
const simple = (id: string, runner: 'script' | 'claude' = 'script') => ({ id, runner, params: [] });

const planifiable = (action: Parameters<typeof planifiability>[0]) => {
  const result = planifiability(action);
  assert.ok(result.ok, result.ok ? '' : result.reason);
  return result;
};

describe('action planifiable', () => {
  it('tous les paramètres facultatifs : planifiable ; seuls les string à motif se choisissent', () => {
    const result = planifiable(rituel);
    assert.deepEqual(result.choosable.map((param) => param.name), ['equipe', 'date']);
    assert.deepEqual(result.choosable[0], { name: 'equipe', pattern: 'OT|RAS', default: 'OT' });
    assert.deepEqual(planifiable(simple('prune-runs')).choosable, []);
  });

  it('paramètre obligatoire ou runner cloud-trigger : non planifiable', () => {
    const required = planifiability({ id: 'x', runner: 'claude', params: [{ name: 'besoin', type: 'text', required: true }] });
    assert.ok(!required.ok);
    assert.match(required.reason, /besoin.*obligatoire/);
    assert.ok(!planifiability({ id: 'x', runner: 'cloud-trigger', params: [] }).ok);
  });
});

describe('garde : rien de non fiable dans la ligne de commande (ADR-0015)', () => {
  const plan = planifiable(rituel);

  it('une valeur avec espace, guillemet, &, %, ^, |, saut de ligne, tiret en tête, chemin ou trop longue est refusée', () => {
    const bad = [
      'OT RAS', 'OT"', '"OT', 'OT&calc', 'OT%PATH%', 'OT^', 'OT|RAS', 'OT\nRAS', 'OT\r', '-OT', '--help', ' OT', 'OT ', 'OT;ls', 'OT$(x)', 'OT`x`',
      '..\\x', 'C:\\Windows', 'OT>x', 'OT<x', "OT'", 'OT\u0000', '', 'é', `OT${'x'.repeat(70)}`,
    ];
    for (const value of bad) {
      if (value === '') continue; // vide : défaut, pas une écriture
      const result = checkParamValues(plan, { equipe: value });
      assert.ok(!result.ok, `devrait être refusée : ${JSON.stringify(value)}`);
    }
  });

  it('la valeur doit valider le motif du manifeste en entier, en plus du jeu fermé', () => {
    assert.ok(checkParamValues(plan, { equipe: 'RAS' }).ok);
    assert.ok(!checkParamValues(plan, { equipe: 'RASX' }).ok);
    assert.ok(!checkParamValues(plan, { equipe: 'ras' }).ok);
    assert.ok(!checkParamValues(plan, { equipe: 'XOT' }).ok);
    assert.ok(checkParamValues(plan, { date: '2026-12-09' }).ok);
    assert.ok(!checkParamValues(plan, { date: '2026-12-09x' }).ok);
    // Motif trop large (`.*`) : le jeu fermé garde la main.
    const wide = planifiable({ id: 'w', runner: 'script', params: [{ name: 'p', type: 'string', required: false, pattern: '.*' }] });
    assert.ok(!checkParamValues(wide, { p: 'a b' }).ok);
    assert.ok(!checkParamValues(wide, { p: '-a' }).ok);
    assert.ok(checkParamValues(wide, { p: 'a.b_c-d:e' }).ok);
  });

  it('un paramètre text, path, questions ou sans motif ne prend jamais de valeur ; un nom inconnu non plus', () => {
    for (const name of ['note', 'dossier', 'questions', 'libre', 'inconnu', '__proto__', 'detach', 'registry']) {
      assert.ok(!checkParamValues(plan, { [name]: 'RAS' }).ok, name);
    }
  });

  it('une valeur vide ou égale au défaut ne s’écrit pas ; l’ordre est celui du manifeste', () => {
    assert.deepEqual(checkParamValues(plan, { equipe: 'OT' }), { ok: true, params: [] });
    assert.deepEqual(checkParamValues(plan, { equipe: '', date: '' }), { ok: true, params: [] });
    assert.deepEqual(checkParamValues(plan, { date: '2026-12-09', equipe: 'RAS' }), { ok: true, params: [['equipe', 'RAS'], ['date', '2026-12-09']] });
    assert.deepEqual(checkParamValues(plan, undefined), { ok: true, params: [] });
    assert.ok(!checkParamValues(plan, ['RAS']).ok);
    assert.ok(!checkParamValues(plan, { equipe: 3 }).ok);
  });

  it('le jeu fermé de caractères', () => {
    for (const ok of ['a', 'A1', 'a.b', 'a:b', 'a-b', 'a_b', '0', 'x'.repeat(64)]) assert.ok(SAFE_PARAM_VALUE.test(ok), ok);
    for (const bad of ['', '-a', '.a', '_a', ':a', 'x'.repeat(65), 'a b', 'a\n', 'a\u00e9']) assert.ok(!SAFE_PARAM_VALUE.test(bad), JSON.stringify(bad));
    assert.equal(paramValueProblem(plan.choosable[0]!, 'RAS'), null);
  });

  it('la ligne vient du registre et de la configuration : identifiant, chemins et valeurs revérifiés à la construction', () => {
    for (const id of ['A', 'a b', 'a&b', '-x', '', 'a'.repeat(65), 'a"b', 'a%b', 'a\nb', '../x']) {
      assert.ok(!buildTaskCommand(context, id, []).ok, JSON.stringify(id));
    }
    assert.ok(!buildTaskCommand(context, 'x', [['equipe', 'a b']]).ok);
    assert.ok(!buildTaskCommand(context, 'x', [['equipe', '-a']]).ok);
    assert.ok(!buildTaskCommand(context, 'x', [['eq uipe', 'a']]).ok);
    assert.ok(!buildTaskCommand(context, 'x', [['--detach', 'a']]).ok);
    for (const nodePath of ['C:\\p"x\\node.exe', 'C:\\%APPDATA%\\node.exe', 'node.exe', 'C:\\x\\n\nx.exe', '\\\\serveur\\x\\node.exe']) {
      assert.ok(!buildTaskCommand({ ...context, nodePath }, 'x', []).ok, nodePath);
    }
    assert.ok(!buildTaskCommand({ ...context, root: 'C:\\a"b' }, 'x', []).ok);
    assert.ok(!buildTaskCommand({ ...context, systemRoot: 'C:\\W%X%' }, 'x', []).ok);
  });
});

describe('construction et lecture de la commande', () => {
  it('forme écrite : conhost du système, node entre guillemets, cli du code, run, paramètres en --nom=valeur', () => {
    const built = buildTaskCommand(context, 'rituel-sprint-planning', [['equipe', 'RAS'], ['date', '2026-12-09']]);
    assert.ok(built.ok);
    assert.deepEqual(built.command, {
      execute: 'C:\\WINDOWS\\System32\\conhost.exe',
      arguments: '--headless "C:\\Program Files\\nodejs\\node.exe" "C:\\Poste\\AgenticOS\\src\\cli.ts" run rituel-sprint-planning --equipe=RAS --date=2026-12-09',
      workingDirectory: 'C:\\Poste\\AgenticOS',
    });
    const bare = buildTaskCommand(context, 'sante-connecteurs', []);
    assert.ok(bare.ok);
    assert.ok(bare.command.arguments.endsWith(' run sante-connecteurs'));
  });

  it('aller-retour : ce qui s’écrit se relit, avec ses paramètres', () => {
    const plan = planifiable(rituel);
    const built = buildTaskCommand(context, rituel.id, [['equipe', 'RAS']]);
    assert.ok(built.ok);
    assert.deepEqual(parseTaskCommand(plan, rituel.id, context, built.command.execute, built.command.arguments), { params: { equipe: 'RAS' } });
  });

  it('autre emplacement de node ou du code (mise à jour, autre copie) : reconnu ; l’écriture suivante le corrige', () => {
    const plan = planifiable(simple('audit-hygiene'));
    const args = '--headless "D:\\outils\\Node 24\\node.exe" "D:\\Copie\\AgenticOS\\src\\cli.ts" run audit-hygiene';
    assert.deepEqual(parseTaskCommand(plan, 'audit-hygiene', context, 'c:\\windows\\system32\\CONHOST.exe', args), { params: {} });
  });

  it('toute autre forme est refusée', () => {
    const plan = planifiable(rituel);
    const ok = '--headless "C:\\Program Files\\nodejs\\node.exe" "C:\\Poste\\AgenticOS\\src\\cli.ts" run rituel-sprint-planning';
    const conhost = 'C:\\WINDOWS\\System32\\conhost.exe';
    assert.ok(parseTaskCommand(plan, rituel.id, context, conhost, ok));
    const bad: Array<[string, string]> = [
      [conhost, `${ok} --equipe=RASX`],
      [conhost, `${ok} --equipe=RAS --equipe=OT`],
      [conhost, `${ok} --note=x`],
      [conhost, `${ok} --detach`],
      [conhost, `${ok} extra`],
      [conhost, `${ok} & calc`],
      [conhost, `${ok} --equipe=RAS --date=2026-12-09 --libre=x`],
      [conhost, ok.replace('run rituel-sprint-planning', 'run autre-action')],
      [conhost, ok.replace('--headless ', '')],
      [conhost, ok.replace('node.exe', 'powershell.exe')],
      [conhost, ok.replace('cli.ts', 'autre.ts')],
      [conhost, ok.replace('C:\\Poste', 'C:\\%USERPROFILE%')],
      [conhost, ok.replace('run ', 'run  ')],
      ['C:\\Windows\\System32\\cmd.exe', ok],
      ['C:\\Temp\\conhost.exe', ok],
      [conhost, `/c ${ok}`],
      [conhost, ''],
    ];
    for (const [execute, args] of bad) assert.equal(parseTaskCommand(plan, rituel.id, context, execute, args), null, `${execute} ${args}`);
  });

  it('durée limite : délai de l’action plus 15 minutes', () => {
    assert.equal(timeLimitOf(75 * 60_000), 'PT1H30M');
    assert.equal(timeLimitOf(60 * 60_000), 'PT1H15M');
    assert.equal(timeLimitOf(5 * 60_000), 'PT20M');
    assert.equal(timeLimitOf(10 * 24 * 3600_000), 'PT72H');
  });
});

describe('garde : périmètre modifiable (sorties réelles du poste)', () => {
  it('<scheduleFolder><action> d’une action planifiable, déclencheur reconnu, commande de la forme écrite : modifiable', () => {
    const verdict = judgeTask(simple('sante-connecteurs'), realTask('\\AgenticOS\\', 'sante-connecteurs'), scope);
    assert.ok(verdict.modifiable);
    assert.deepEqual(verdict.frequency, { type: 'quotidien', heure: '07:30' });
    assert.deepEqual(verdict.params, {});
  });

  it('serveur, prune (nommée autrement que son action) et un nom inconnu ne sont jamais modifiables', () => {
    const registry = [simple('prune-runs'), simple('sante-connecteurs'), rituel];
    const find = (name: string) => registry.find((action) => action.id === name) ?? null;
    for (const name of ['serveur', 'prune']) {
      const verdict = judgeTask(find(name), realTask('\\AgenticOS\\', name), scope);
      assert.ok(!verdict.modifiable, name);
      assert.equal(verdict.reason, 'non-planifiable');
    }
    const stray: ScheduledTask = { ...realTask('\\AgenticOS\\', 'sante-connecteurs'), name: 'inconnue' };
    assert.equal(judgeTask(null, stray, scope).modifiable, false);
    // Une action au nom proche ne suffit pas.
    assert.equal(judgeTask(simple('sante-connecteur'), realTask('\\AgenticOS\\', 'sante-connecteurs'), scope).modifiable, false);
  });

  it('une tâche \\AgentPO\\ reste en lecture seule (héritée), même reconnue ; sa reprise est possible', () => {
    for (const name of ['audit-hygiene', 'collecte-reporting', 'fin-de-sprint', 'rafraichissement-graphe', 'veille']) {
      const task = realTask('\\AgentPO\\', name);
      const verdict = judgeTask(simple(name, 'claude'), task, scope);
      assert.ok(!verdict.modifiable, name);
      assert.equal(verdict.reason, 'heritee');
      assert.ok(verdict.frequency, `${name} : réglage reconnu pour l’affichage`);
      const taken = reprisable(simple(name, 'claude'), task, scope);
      assert.ok(taken.ok, name);
    }
    const finDeSprint = reprisable(simple('fin-de-sprint', 'claude'), realTask('\\AgentPO\\', 'fin-de-sprint'), scope);
    assert.ok(finDeSprint.ok);
    assert.deepEqual(finDeSprint.frequency, { type: 'hebdomadaire', jours: ['lun'], heure: '12:45', semaines: 2 });
    assert.equal(finDeSprint.startDate, '2026-10-05');
  });

  it('hors modèles ou commande d’une autre forme : lecture seule avec la raison', () => {
    const base = realTask('\\AgenticOS\\', 'sante-connecteurs');
    const logon = { ...base, triggers: realTask('\\AgenticOS\\', 'serveur').triggers };
    const horsModeles = judgeTask(simple('sante-connecteurs'), logon, scope);
    assert.ok(!horsModeles.modifiable);
    assert.equal(horsModeles.reason, 'hors-modeles');
    assert.equal(horsModeles.detail, 'à l’ouverture de session');
    const twice = judgeTask(simple('sante-connecteurs'), { ...base, triggers: [...base.triggers, ...logon.triggers] }, scope);
    assert.ok(!twice.modifiable && twice.reason === 'hors-modeles');
    const otherCommand = judgeTask(simple('sante-connecteurs'), { ...base, actions: [{ execute: 'C:\\Windows\\System32\\cmd.exe', arguments: '/c calc' }] }, scope);
    assert.ok(!otherCommand.modifiable);
    assert.equal(otherCommand.reason, 'commande');
    const two = judgeTask(simple('sante-connecteurs'), { ...base, actions: [...base.actions, ...base.actions] }, scope);
    assert.ok(!two.modifiable && two.reason === 'commande');
    const none = judgeTask(simple('sante-connecteurs'), { ...base, actions: [] }, scope);
    assert.ok(!none.modifiable && none.reason === 'commande');
  });

  it('action non planifiable : jamais modifiable, même sous \\AgenticOS\\', () => {
    const task = realTask('\\AgenticOS\\', 'sante-connecteurs');
    const action = { id: 'sante-connecteurs', runner: 'claude' as const, params: [{ name: 'p', type: 'text' as const, required: true }] };
    const verdict = judgeTask(action, task, scope);
    assert.ok(!verdict.modifiable && verdict.reason === 'non-planifiable');
  });

  it('dossier comparé sans tenir compte de la casse ; un autre dossier de même nom de tâche reste hérité', () => {
    const task = { ...realTask('\\AgenticOS\\', 'sante-connecteurs'), folder: '\\agenticos\\' };
    assert.ok(judgeTask(simple('sante-connecteurs'), task, scope).modifiable);
    assert.equal(judgeTask(simple('sante-connecteurs'), { ...task, folder: '\\AgenticOS\\Sous\\' }, scope).modifiable, false);
    assert.equal(judgeTask(simple('sante-connecteurs'), { ...task, folder: '\\' }, scope).modifiable, false);
  });

  it('une tâche hérité dont le déclencheur sort des modèles ne se reprend pas', () => {
    const task = realTask('\\AgentPO\\', 'veille');
    const odd = { ...task, triggers: [...task.triggers, ...task.triggers] };
    const result = reprisable(simple('veille', 'claude'), odd, scope);
    assert.ok(!result.ok);
    assert.match(result.reason, /sort des modèles/);
    assert.ok(!reprisable(simple('veille', 'claude'), { ...task, actions: [{ execute: 'x', arguments: 'y' }] }, scope).ok);
  });
});

describe('lecture enrichie : parseTasks sur des sorties réelles', () => {
  it('déclencheurs et actions de chaque tâche', () => {
    assert.equal(REAL.length, 8);
    const fin = realTask('\\AgentPO\\', 'fin-de-sprint');
    assert.deepEqual(fin.triggers, [{
      type: 'Weekly', startBoundary: '2026-10-05T12:45:00', endBoundary: '', enabled: true, randomDelay: '', repetitionInterval: '', repetitionDuration: '',
      daysInterval: null, weeksInterval: 2, daysOfWeek: 2,
    }]);
    assert.equal(fin.actions.length, 1);
    assert.equal(fin.actions[0]!.execute, 'C:\\WINDOWS\\System32\\conhost.exe');
    assert.match(fin.actions[0]!.arguments, /run fin-de-sprint$/);
    assert.equal(realTask('\\AgenticOS\\', 'serveur').triggers[0]!.type, 'Logon');
    assert.equal(realTask('\\AgenticOS\\', 'sante-connecteurs').triggers[0]!.daysInterval, 1);
  });

  it('un déclencheur ou une action de mauvaise forme est ignoré ; un objet seul vaut un tableau ; rien : listes vides', () => {
    const [task] = parseTasks(JSON.stringify([{ folder: '\\X\\', name: 'a', triggers: { type: 'Daily', startBoundary: '2026-12-02T07:30:00', daysInterval: 1 }, actions: [{ execute: 3 }, null, { execute: 'x' }] }]));
    assert.equal(task!.triggers.length, 1);
    assert.equal(task!.triggers[0]!.enabled, true);
    assert.deepEqual(task!.actions, [{ execute: 'x', arguments: '' }]);
    const [bare] = parseTasks(JSON.stringify([{ folder: '\\X\\', name: 'b' }]));
    assert.deepEqual([bare!.triggers, bare!.actions], [[], []]);
    const [long] = parseTasks(JSON.stringify([{ folder: '\\X\\', name: 'c', actions: [{ execute: 'x', arguments: 'a'.repeat(5000) }] }]));
    assert.equal(long!.actions[0]!.arguments.length, 1200);
  });
});
