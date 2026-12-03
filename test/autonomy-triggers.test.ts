// Règles pures des garde-fous des départs automatiques (#45, ADR-0050) : validation de la source et de la clé, relecture
// du champ `declencheur`, décision (pause, clé déjà vue sur 90 jours, plafond du jour local, lecture incomplète).

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  DEDUP_WINDOW_DAYS, KEY_PATTERN, SOURCE_PATTERN, keyProblem, readRunTrigger, sourceProblem, triggerDecision,
} from '../src/autonomy/triggers.ts';
import type { RunTrigger, TriggerRun } from '../src/autonomy/triggers.ts';
import type { AutonomyRead } from '../src/autonomy/file.ts';
import { emptyAutonomy } from '../src/autonomy/file.ts';

const DAY = 86_400_000;
// 2 décembre 2026, midi, heure locale du poste : les bords de journée se calculent en local.
const NOW = new Date(2026, 11, 2, 12, 0, 0).getTime();
const MIDNIGHT = new Date(2026, 11, 2, 0, 0, 0).getTime();

const absent: AutonomyRead = { state: 'absent', file: emptyAutonomy(), warnings: [] };
const paused: AutonomyRead = { state: 'ok', file: { ...emptyAutonomy(), pause: { active: true, at: '2026-12-02T08:00:00.000Z' } }, warnings: [] };
const resumed: AutonomyRead = { state: 'ok', file: { ...emptyAutonomy(), pause: { active: false, at: '2026-12-02T08:00:00.000Z' } }, warnings: [] };
const invalid: AutonomyRead = { state: 'invalid', error: 'autonomie.json : JSON illisible' };

const trig = (cle: string, over: Partial<RunTrigger> = {}): RunTrigger => ({ source: 'sonde-jira', cle, at: new Date(NOW).toISOString(), rang: 1, ...over });
const run = (actionId: string, createdMs: number, declencheur?: RunTrigger | null): TriggerRun => ({
  id: `r-${actionId}-${createdMs}`, actionId, createdAt: new Date(createdMs).toISOString(), ...(declencheur !== undefined && { declencheur }),
});

const decide = (over: Partial<Parameters<typeof triggerDecision>[0]> = {}) => triggerDecision({
  now: NOW, pause: absent, actionId: 'refine', key: 'jira:IDT-1:recette', cap: 10, runs: [], unreadable: null, ...over,
});

describe('source et clé', () => {
  it('source : minuscules, chiffres, tiret ; 1 à 40 caractères', () => {
    for (const ok of ['sonde-jira', 'a', '0x', 'agenda-2', 'a'.repeat(40)]) assert.equal(sourceProblem(ok), null, ok);
    for (const bad of ['', 'Sonde', '-jira', 'sonde jira', 'a'.repeat(41), 'sonde_jira', 'sonde\n', 'é']) assert.notEqual(sourceProblem(bad), null, JSON.stringify(bad));
    assert.ok(SOURCE_PATTERN.test('sonde-jira'));
  });

  it('clé : alphanumérique puis A-Za-z0-9:._- ; 1 à 120 caractères ; un saut de ligne final est refusé', () => {
    for (const ok of ['jira:IDT-123:recette', 'a', 'A.b_c-d:1', 'x'.repeat(120)]) assert.equal(keyProblem(ok), null, ok);
    for (const bad of ['', ':jira', '-x', 'jira IDT', 'jira/IDT', 'x'.repeat(121), 'abc\n', 'é', 'a,b']) assert.notEqual(keyProblem(bad), null, JSON.stringify(bad));
    assert.ok(KEY_PATTERN.test('jira:IDT-123:recette'));
  });
});

describe('readRunTrigger : champ relu et revalidé', () => {
  const good = { source: 'sonde-jira', cle: 'jira:IDT-1:recette', at: '2026-12-02T10:00:00.000Z', rang: 3 };
  it('forme stricte acceptée', () => assert.deepEqual(readRunTrigger(good), good));
  it('mal formé : null', () => {
    for (const bad of [
      null, 'x', [], 12, {}, { ...good, source: 'Sonde' }, { ...good, cle: '' }, { ...good, cle: 'a b' }, { ...good, at: 'hier' },
      { ...good, at: '2026-12-02' }, { ...good, rang: 0 }, { ...good, rang: 101 }, { ...good, rang: 1.5 }, { ...good, rang: '3' },
      { ...good, source: undefined },
    ]) assert.equal(readRunTrigger(bad), null, JSON.stringify(bad));
  });
  it('clé en trop ignorée, jamais recopiée', () => assert.deepEqual(readRunTrigger({ ...good, extra: 1 }), good));
});

describe('triggerDecision', () => {
  it('rien contre : part, rang 1', () => assert.deepEqual(decide(), { ok: true, rang: 1 }));

  it('rang : un de plus que les départs du jour', () => {
    const runs = [run('a', NOW - 1000, trig('k1')), run('b', NOW - 2000, trig('k2'))];
    assert.deepEqual(decide({ runs }), { ok: true, rang: 3 });
  });

  describe('pause', () => {
    it('active : code 5', () => {
      const d = decide({ pause: paused });
      assert.equal(d.ok, false);
      assert.equal((d as { code: number }).code, 5);
      assert.match((d as { reason: string }).reason, /pause/i);
    });
    it('levée ou absente : part', () => {
      assert.equal(decide({ pause: resumed }).ok, true);
      assert.equal(decide({ pause: absent }).ok, true);
    });
    it('autonomie.json illisible : code 5, échec fermé', () => {
      const d = decide({ pause: invalid });
      assert.deepEqual([d.ok, (d as { code?: number }).code], [false, 5]);
      assert.match((d as { reason: string }).reason, /autonomie\.json/);
    });
    it('la pause passe avant la clé déjà vue : code 5', () => {
      const runs = [run('refine', NOW - DAY, trig('jira:IDT-1:recette'))];
      assert.equal((decide({ pause: paused, runs }) as { code: number }).code, 5);
    });
  });

  describe('clé déjà vue', () => {
    const key = 'jira:IDT-1:recette';
    it('même action, même clé : code 4, run cité', () => {
      const runs = [run('refine', NOW - 3600_000, trig(key))];
      const d = decide({ runs }) as { ok: false; code: number; reason: string };
      assert.deepEqual([d.ok, d.code], [false, 4]);
      assert.match(d.reason, new RegExp(runs[0]!.id));
    });
    it('même clé, autre action : part', () => assert.equal(decide({ runs: [run('autre', NOW - 1000, trig(key))] }).ok, true));
    it('même action, autre clé : part', () => assert.equal(decide({ runs: [run('refine', NOW - 1000, trig('jira:IDT-2:recette'))] }).ok, true));
    it('sans champ declencheur (run manuel de même action) : part', () => assert.equal(decide({ runs: [run('refine', NOW - 1000)] }).ok, true));
    it('90 jours : 89 jours bloque, 91 jours libère', () => {
      assert.equal(DEDUP_WINDOW_DAYS, 90);
      assert.equal((decide({ runs: [run('refine', NOW - 89 * DAY, trig(key))] }) as { code?: number }).code, 4);
      assert.equal(decide({ runs: [run('refine', NOW - 91 * DAY, trig(key))] }).ok, true);
    });
    it('un champ mal formé (null) ne correspond à aucune clé', () => assert.equal(decide({ runs: [run('refine', NOW - 1000, null)] }).ok, true));
    it('la clé passe avant le plafond : un doublon reste un doublon (code 4)', () => {
      const runs = [run('refine', NOW - 1000, trig(key)), run('x', NOW - 2000, trig('k2'))];
      assert.equal((decide({ runs, cap: 2 }) as { code?: number }).code, 4);
    });
  });

  describe('plafond du jour local', () => {
    const today = (n: number) => Array.from({ length: n }, (_, i) => run('a', NOW - 1000 * (i + 1), trig(`k${i}`)));
    it('sous le plafond : part ; au plafond : code 5', () => {
      assert.equal(decide({ runs: today(2), cap: 3 }).ok, true);
      const d = decide({ runs: today(3), cap: 3 }) as { ok: false; code: number; reason: string };
      assert.deepEqual([d.ok, d.code], [false, 5]);
      assert.match(d.reason, /plafond/i);
    });
    it('compte toutes les actions', () => {
      const runs = [run('a', NOW - 1000, trig('k1')), run('b', NOW - 2000, trig('k2')), run('c', NOW - 3000, trig('k3'))];
      assert.equal((decide({ runs, cap: 3 }) as { code?: number }).code, 5);
    });
    it('minuit local : à 00:00:00.000 compte, une milliseconde avant ne compte pas', () => {
      assert.equal((decide({ runs: [run('a', MIDNIGHT, trig('k1'))], cap: 1 }) as { code?: number }).code, 5);
      assert.equal(decide({ runs: [run('a', MIDNIGHT - 1, trig('k1'))], cap: 1 }).ok, true);
    });
    it('juste après minuit le lendemain : le compte repart de zéro', () => {
      const lendemain = MIDNIGHT + DAY + 1;
      const runs = [run('a', NOW, trig('k1'))];
      assert.equal(decide({ now: lendemain, runs, cap: 1 }).ok, true);
    });
    it('un run sans declencheur ne compte pas', () => {
      const runs = Array.from({ length: 5 }, (_, i) => run('a', NOW - 1000 * (i + 1)));
      assert.deepEqual(decide({ runs, cap: 1 }), { ok: true, rang: 1 });
    });
    it('un champ mal formé compte dans le plafond (échec fermé)', () => {
      assert.equal((decide({ runs: [run('a', NOW - 1000, null)], cap: 1 }) as { code?: number }).code, 5);
    });
    it('plafond 0 : tout départ est refusé', () => {
      const d = decide({ cap: 0 }) as { ok: false; code: number; reason: string };
      assert.deepEqual([d.ok, d.code], [false, 5]);
      assert.match(d.reason, /plafond/i);
    });
    it('rang du dernier départ permis = plafond', () => assert.deepEqual(decide({ runs: today(2), cap: 3 }), { ok: true, rang: 3 }));
  });

  describe('lecture incomplète de runs/', () => {
    it('code 5 avec la raison de la lecture', () => {
      const d = decide({ unreadable: 'runs/ illisible : dossier des runs (EACCES) : rien d’automatique' }) as { ok: false; code: number; reason: string };
      assert.deepEqual([d.ok, d.code], [false, 5]);
      assert.match(d.reason, /EACCES/);
    });
    it('lecture incomplète sans run (ce que rend collectTriggerRuns) : code 5, avant la clé et le plafond', () => {
      const d = decide({ runs: [], unreadable: 'runs/ illisible : x', cap: 0 }) as { ok: false; code: number; reason: string };
      assert.deepEqual([d.ok, d.code], [false, 5]);
      assert.match(d.reason, /runs\/ illisible/);
    });
    it('la lecture incomplète passe avant la clé : jamais de code 4 sur une lecture partielle', () => {
      const runs = [run('refine', NOW - 1000, trig('jira:IDT-1:recette'))];
      assert.equal((decide({ runs, unreadable: 'x' }) as { code?: number }).code, 5);
    });
    it('un code 4 nomme le run qui a consommé la clé', () => {
      const runs = [run('refine', NOW - 1000, trig('jira:IDT-1:recette'))];
      assert.equal((decide({ runs }) as { duplicateOf?: string }).duplicateOf, runs[0]!.id);
    });
  });
});
