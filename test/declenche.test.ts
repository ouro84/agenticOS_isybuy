// Départs d'une sonde d'événements (#46, ADR-0052) : plan, arguments du CLI, lecture des codes de sortie, écriture de
// `declenchements`, relecture revalidée. Le CLI est simulé (spawner injecté) : aucun process, aucun claude.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import type { TriggerRule } from '../src/registry/schema.ts';
import type { CliOutcome } from '../src/runs/auto.ts';
import { outcomeOf, planEvents, readTriggerTable, runArgs, runDeclenchements, SUSPENDED_REASON } from '../src/runs/declenche.ts';
import type { TriggerEvent } from '../src/runs/events.ts';
import { normalizeMeta, readDeclenchements } from '../src/runs/store.ts';
import { runMeta } from './fixtures/runs/setup.ts';

const RULES: TriggerRule[] = [
  { evenement: 'recette', action: 'product-recette', params: { version: '{{cible}}', ticket: '{{ref}}' } },
  { evenement: 'question-po', action: 'product-reponse', params: { ticket: '{{ref}}' } },
];
const ev = (type: string, ref: string, cible: string | null = null): TriggerEvent => ({ type, ref, cible });
const ok = (stdout = '', stderr = ''): CliOutcome => ({ code: 0, stdout, stderr, timedOut: false });
const RUN_A = '20261203-100000-cible-aaaa';
const RUN_B = '20261203-100001-cible-bbbb';

describe('planEvents et runArgs', () => {
  it('rend {{ref}} et {{cible}} ; clé = type:ref ; arguments collés, source et clé en options du CLI', () => {
    const [planned] = planEvents([ev('recette', 'IDT-1', 'v2.5')], RULES);
    assert.ok('rule' in planned);
    assert.equal(planned.key, 'recette:IDT-1');
    assert.deepEqual(planned.params, { version: 'v2.5', ticket: 'IDT-1' });
    assert.deepEqual(runArgs('sonde-jira', planned), [
      'run', 'product-recette', '--declencheur', 'sonde-jira', '--evenement', 'recette:IDT-1', '--detach', '--version=v2.5', '--ticket=IDT-1',
    ]);
  });

  it('une valeur qui commence par -- reste une valeur (forme collée)', () => {
    const [planned] = planEvents([ev('question-po', '--x')], RULES);
    assert.ok('invalid' in planned, 'ref hors motif d\'événement : jamais planifié');
    const rules: TriggerRule[] = [{ evenement: 'a', action: 'cible', params: { note: '--detach' } }];
    const [fixed] = planEvents([ev('a', 'r1')], rules);
    assert.ok('rule' in fixed);
    assert.deepEqual(runArgs('s', fixed).slice(-1), ['--note=--detach']);
  });

  it('type absent de la table : invalide, avec sa clé', () => {
    const [planned] = planEvents([ev('inconnu', 'IDT-1')], RULES);
    assert.deepEqual('invalid' in planned && [planned.key, planned.invalid], ['inconnu:IDT-1', 'type absent de la table']);
  });

  it('cible absente mais voulue par le gabarit : invalide, rien à lancer', () => {
    const [planned] = planEvents([ev('recette', 'IDT-1')], RULES);
    assert.ok('invalid' in planned);
    assert.match(planned.invalid, /version.*cible/);
  });

  it('clé hors motif d\'ADR-0050 (ref de 80 + type de 40 dépasse 120) : invalide', () => {
    const rules: TriggerRule[] = [{ evenement: 'a'.repeat(40), action: 'cible' }];
    const [planned] = planEvents([ev('a'.repeat(40), 'r'.repeat(80))], rules);
    assert.ok('invalid' in planned);
    assert.equal(planned.key, null);
  });

  it('sans params : aucun argument de paramètre', () => {
    const [planned] = planEvents([ev('a', 'r1')], [{ evenement: 'a', action: 'cible' }]);
    assert.ok('rule' in planned);
    assert.deepEqual(runArgs('s', planned), ['run', 'cible', '--declencheur', 's', '--evenement', 'a:r1', '--detach']);
  });
});

describe('outcomeOf : codes de sortie d\'agenticos run', () => {
  it('0 avec « Run <id> » : lancé', () => {
    assert.deepEqual(outcomeOf(ok(`Run ${RUN_A}\n`)), { entry: { issue: 'lance', runId: RUN_A }, stop: false });
  });
  it('0 sans id lisible : erreur', () => {
    assert.equal(outcomeOf(ok('rien')).entry.issue, 'erreur');
  });
  it('4 : doublon, runId du « Doublon <id> », raison de la sortie d\'erreur', () => {
    const result = outcomeOf({ code: 4, stdout: `Doublon ${RUN_A}\n`, stderr: 'Départ automatique refusé : clé déjà traitée (run X)\n', timedOut: false });
    assert.deepEqual(result, { entry: { issue: 'doublon', runId: RUN_A, raison: 'clé déjà traitée (run X)' }, stop: false });
  });
  it('5 : refus, arrêt du tour, raison sans préfixe', () => {
    const result = outcomeOf({ code: 5, stdout: '', stderr: 'Départ automatique refusé : plafond atteint (10/10)\n', timedOut: false });
    assert.deepEqual(result, { entry: { issue: 'refuse', raison: 'plafond atteint (10/10)' }, stop: true });
  });
  it('2, délai, autre code : erreur, sans arrêt', () => {
    assert.equal(outcomeOf({ code: 2, stdout: '', stderr: 'Lancement impossible\n', timedOut: false }).entry.issue, 'erreur');
    assert.equal(outcomeOf({ code: null, stdout: '', stderr: '', timedOut: true }).stop, false);
    assert.match(outcomeOf({ code: null, stdout: '', stderr: '', timedOut: true }).entry.raison ?? '', /60 s/);
    assert.equal(outcomeOf({ code: 1, stdout: '', stderr: '', timedOut: false }).entry.raison, 'code de sortie 1');
  });
  it('raison bornée à 300 caractères', () => {
    const raison = outcomeOf({ code: 2, stdout: '', stderr: `${'é'.repeat(500)}\n`, timedOut: false }).entry.raison ?? '';
    assert.equal(raison.length, 300);
  });
});

describe('readTriggerTable : l\'instantané est une donnée modifiable', () => {
  it('table valide rendue telle quelle', () => {
    assert.deepEqual(readTriggerTable(RULES, 'sonde-jira'), RULES);
  });
  it('refuse : source hors motif, liste vide, trop longue, ligne mal formée, doublon, gabarit étranger', () => {
    assert.equal(readTriggerTable(RULES, 'Sonde Jira'), null);
    assert.equal(readTriggerTable([], 'sonde'), null);
    assert.equal(readTriggerTable(Array.from({ length: 21 }, (_, n) => ({ evenement: `e${n}`, action: 'a' })), 'sonde'), null);
    assert.equal(readTriggerTable([{ evenement: 'A', action: 'a' }], 'sonde'), null);
    assert.equal(readTriggerTable([{ evenement: 'a', action: 'a b' }], 'sonde'), null);
    assert.equal(readTriggerTable([{ evenement: 'a', action: 'a' }, { evenement: 'a', action: 'b' }], 'sonde'), null);
    assert.equal(readTriggerTable([{ evenement: 'a', action: 'a', params: { x: '{{now}}' } }], 'sonde'), null);
    assert.equal(readTriggerTable([{ evenement: 'a', action: 'a', params: { 'x-y': 'v' } }], 'sonde'), null);
    assert.equal(readTriggerTable('texte', 'sonde'), null);
  });
});

describe('runDeclenchements', () => {
  let root: string;
  let saved: string | undefined;
  let counter = 0;

  before(() => {
    saved = process.env.AGENTICOS_RUNS_DIR;
    root = mkdtempSync(path.join(tmpdir(), 'agenticos-declenche-unit-'));
    process.env.AGENTICOS_RUNS_DIR = root;
  });
  after(() => {
    if (saved === undefined) delete process.env.AGENTICOS_RUNS_DIR;
    else process.env.AGENTICOS_RUNS_DIR = saved;
    rmSync(root, { recursive: true, force: true });
  });

  /** Run de sonde final, écrit à la main. */
  function newProbe(): string {
    const id = `20261203-1${String(++counter).padStart(5, '0')}-sonde-jira-c${String(counter).padStart(3, '0')}`;
    mkdirSync(path.join(root, id));
    writeFileSync(path.join(root, id, 'meta.json'), JSON.stringify(runMeta(id, { runner: 'claude', status: 'OK', endedAt: new Date().toISOString() })));
    return id;
  }
  const metaOf = (id: string) => JSON.parse(readFileSync(path.join(root, id, 'meta.json'), 'utf8')) as Record<string, any>;

  it('un départ à la fois, dans l\'ordre ; lancé, doublon, erreur ; trace dans meta.json', async () => {
    const id = newProbe();
    const calls: string[][] = [];
    const answers = [ok(`Run ${RUN_A}\n`), { code: 4, stdout: `Doublon ${RUN_B}\n`, stderr: 'Doublon : x\n', timedOut: false }, { code: 2, stdout: '', stderr: 'Lancement impossible\n', timedOut: false }];
    let running = 0;
    const entries = await runDeclenchements(id, 'sonde-jira', RULES, [ev('question-po', 'IDT-1:c1'), ev('question-po', 'IDT-1:c2'), ev('question-po', 'IDT-1:c3')], {
      spawnCli: async (args) => {
        assert.equal(++running, 1, 'jamais deux départs en même temps');
        calls.push(args);
        await new Promise((resolve) => setTimeout(resolve, 5));
        running -= 1;
        return answers[calls.length - 1]!;
      },
    });
    assert.deepEqual(calls.map((args) => args[args.indexOf('--evenement') + 1]), ['question-po:IDT-1:c1', 'question-po:IDT-1:c2', 'question-po:IDT-1:c3']);
    assert.deepEqual(entries.map((entry) => entry.issue), ['lance', 'doublon', 'erreur']);
    assert.deepEqual(metaOf(id).declenchements, entries);
    assert.equal(metaOf(id).declenchements[0].runId, RUN_A);
    assert.equal(metaOf(id).status, 'OK', 'le statut de la sonde ne bouge pas');
  });

  it('code 5 : arrêt ; les suivants valides sont refuse « départs suspendus », les invalides restent invalide', async () => {
    const id = newProbe();
    const calls: string[][] = [];
    const entries = await runDeclenchements(id, 'sonde-jira', RULES, [
      ev('question-po', 'A1'), ev('inconnu', 'B2'), ev('question-po', 'C3'), ev('recette', 'D4'), ev('question-po', 'E5'),
    ], {
      spawnCli: async (args) => {
        calls.push(args);
        return { code: 5, stdout: '', stderr: 'Départ automatique refusé : pause autonome active\n', timedOut: false };
      },
    });
    assert.equal(calls.length, 1, 'un seul départ tenté');
    assert.deepEqual(entries.map((entry) => entry.issue), ['refuse', 'invalide', 'refuse', 'invalide', 'refuse']);
    assert.equal(entries[0].raison, 'pause autonome active');
    assert.equal(entries[2].raison, SUSPENDED_REASON);
    assert.equal(entries[4].raison, SUSPENDED_REASON);
    assert.deepEqual(metaOf(id).declenchements, entries);
  });

  it('un événement invalide ne lance rien et n\'arrête pas les suivants', async () => {
    const id = newProbe();
    let calls = 0;
    const entries = await runDeclenchements(id, 'sonde-jira', RULES, [ev('inconnu', 'X1'), ev('question-po', 'Y2')], {
      spawnCli: async () => {
        calls += 1;
        return ok(`Run ${RUN_A}\n`);
      },
    });
    assert.equal(calls, 1);
    assert.deepEqual(entries.map((entry) => [entry.issue, entry.cle]), [['invalide', 'inconnu:X1'], ['lance', 'question-po:Y2']]);
  });

  it('aucun événement : meta.json intact à l\'octet', async () => {
    const id = newProbe();
    const before = readFileSync(path.join(root, id, 'meta.json'), 'utf8');
    assert.deepEqual(await runDeclenchements(id, 'sonde-jira', RULES, [], { spawnCli: async () => assert.fail('rien à lancer') }), []);
    assert.equal(readFileSync(path.join(root, id, 'meta.json'), 'utf8'), before);
  });

  it('50 entrées au plus', async () => {
    const id = newProbe();
    const rules: TriggerRule[] = [{ evenement: 'a', action: 'cible' }];
    const events = Array.from({ length: 60 }, (_, n) => ev('a', `r${n}`));
    const entries = await runDeclenchements(id, 'sonde-jira', rules, events, { spawnCli: async () => ok(`Run ${RUN_A}\n`) });
    assert.equal(entries.length, 50);
    assert.equal(metaOf(id).declenchements.length, 50);
  });

  it('un spawner qui lève : rien ne remonte, la trace garde ce qui est fait', async () => {
    const id = newProbe();
    const entries = await runDeclenchements(id, 'sonde-jira', RULES, [ev('question-po', 'A1'), ev('question-po', 'B2')], {
      spawnCli: async (args) => {
        if (args.includes('question-po:B2')) throw new Error('boum');
        return ok(`Run ${RUN_A}\n`);
      },
    });
    assert.equal(entries.length, 1);
    assert.equal(metaOf(id).declenchements.length, 1);
  });
});

describe('relecture de declenchements (donnée modifiable)', () => {
  const entry = { evenement: 'recette', ref: 'IDT-1', cle: 'recette:IDT-1', issue: 'lance', runId: RUN_A };
  it('valide : relue telle quelle ; cle null permise (invalide)', () => {
    assert.deepEqual(readDeclenchements([entry, { evenement: 'x', ref: 'r', cle: null, issue: 'invalide', raison: 'type absent de la table' }]), [
      entry, { evenement: 'x', ref: 'r', cle: null, issue: 'invalide', raison: 'type absent de la table' },
    ]);
  });
  it('une entrée mal formée, un autre type, plus de 50 entrées : null', () => {
    for (const bad of [
      'texte', {}, [{ ...entry, issue: 'autre' }], [{ ...entry, runId: '../x' }], [{ ...entry, cle: 'a b' }], [{ ...entry, evenement: 'A' }],
      [{ ...entry, ref: '' }], [{ ...entry, raison: 5 }], [null], Array.from({ length: 51 }, () => entry),
    ]) assert.equal(readDeclenchements(bad), null, JSON.stringify(bad).slice(0, 60));
  });
  it('raison trop longue : coupée à 300', () => {
    assert.equal(readDeclenchements([{ ...entry, raison: 'é'.repeat(400) }])![0].raison!.length, 300);
  });
  it('normalizeMeta : absent sans clé, mal formé null', () => {
    const base = runMeta('20261203-100000-sonde-jira-d001', { runner: 'claude', status: 'OK' });
    assert.equal(Object.hasOwn(normalizeMeta(base)!, 'declenchements'), false);
    assert.equal(normalizeMeta({ ...base, declenchements: 'x' })!.declenchements, null);
    assert.deepEqual(normalizeMeta({ ...base, declenchements: [entry] })!.declenchements, [entry]);
  });
});
