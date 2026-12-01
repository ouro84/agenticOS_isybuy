// Échelle d'autonomie (#44, ADR-0047) : fichier `autonomie.json` relu défensivement, règles pures du geste automatique.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { emptyAutonomy, levelOf, parseAutonomy, readAutonomy } from '../src/autonomy/file.ts';
import type { AutonomyFile, AutonomyRead } from '../src/autonomy/file.ts';
import { autoGesture, autonomyStateOf, planAnswers, planAuthorization, suspensionOf } from '../src/autonomy/rules.ts';
import type { AutoInput, MeasuredDecision } from '../src/autonomy/rules.ts';
import type { QualityMark } from '../src/quality/mark.ts';
import type { Proposal } from '../src/runs/proposals.ts';
import type { Question } from '../src/runs/questions.ts';

const T1 = 'mcp__claude_ai_Atlassian__createJiraIssue';
const T2 = 'mcp__claude_ai_Atlassian__editJiraIssue';
const DEPUIS = '2026-12-02T08:00:00.000Z';

const scratch = mkdtempSync(path.join(tmpdir(), 'agenticos-autonomy-'));
after(() => rmSync(scratch, { recursive: true, force: true }));

const ok = (file: AutonomyFile): AutonomyRead => ({ state: 'ok', file, warnings: [] });
function fileWith(actions: AutonomyFile['actions'], pause: AutonomyFile['pause'] = null): AutonomyFile {
  return { schemaVersion: 1, pause, actions };
}
const auto = (accords: string[] = []) => ({ niveau: 'automatique' as const, depuis: DEPUIS, accords: accords.map((outil) => ({ outil, at: DEPUIS })) });

function question(n: number, id: string, recommended: string[], blocking: boolean, issue: string | null = null): Question {
  return {
    n, id, text: `Question ${id} ?`, type: 'unique', options: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }], recommended,
    reason: null, missingSource: null, source: null, theme: null, ref: null, blocking, origin: 'block', issue,
  };
}
const proposal = (n: number, tool: string, issue: string | null = null): Proposal => ({ n, tool, target: 'IDT-1', preview: 'x', previewTruncated: false, issue });
const decision = (runId: string, verdict: QualityMark['verdict'], at: string): MeasuredDecision => ({
  runId, mark: verdict === 'rejete' ? { verdict, geste: 'refuser', at } : { verdict, geste: 'repondre', at },
});

describe('autonomie.json', () => {
  it('fichier absent : vide, toute action « après 5 »', () => {
    const read = readAutonomy(path.join(scratch, 'absent.json'));
    if (read.state !== 'absent') return assert.fail(`état ${read.state}`);
    assert.equal(levelOf(read.file, 'product-spec'), 'apres-5');
  });

  it('fichier valide relu, entrée mal formée ignorée seule avec un avertissement', () => {
    const target = path.join(scratch, 'valide.json');
    writeFileSync(target, JSON.stringify({
      schemaVersion: 1, pause: { active: true, at: DEPUIS },
      actions: { 'product-spec': auto([T1]), 'revision-spec': { niveau: 'automatique' }, 'x-y': { niveau: 'demander', accords: [] } },
    }), 'utf8');
    const read = readAutonomy(target);
    assert.equal(read.state, 'ok');
    if (read.state !== 'ok') return;
    assert.deepEqual(read.file.actions['product-spec'], auto([T1]));
    assert.equal(read.file.actions['revision-spec'], undefined);
    assert.equal(levelOf(read.file, 'x-y'), 'demander');
    assert.equal(read.file.pause?.active, true);
    assert.equal(read.warnings.length, 1);
  });

  it('illisible, JSON cassé, schéma inconnu ou clé inconnue : invalide (rien d’automatique)', () => {
    const target = path.join(scratch, 'casse.json');
    writeFileSync(target, '{ pas du json', 'utf8');
    assert.equal(readAutonomy(target).state, 'invalid');
    assert.equal(parseAutonomy({ schemaVersion: 2, actions: {} }).ok, false);
    assert.equal(parseAutonomy({ schemaVersion: 1, actions: {}, bonus: 1 }).ok, false);
    assert.equal(parseAutonomy({ schemaVersion: 1, pause: { active: 'oui', at: DEPUIS } }).ok, false);
    assert.equal(parseAutonomy([]).ok, false);
  });

  it('accords : outil MCP complet, sans doublon, 20 au plus ; « depuis » réservé à automatique', () => {
    const one = (entry: unknown) => {
      const parsed = parseAutonomy({ schemaVersion: 1, actions: { a: entry } });
      assert.equal(parsed.ok, true);
      return parsed.ok ? parsed.file.actions.a : undefined;
    };
    assert.equal(one({ niveau: 'automatique', depuis: DEPUIS, accords: [{ outil: 'Bash(*)', at: DEPUIS }] }), undefined);
    assert.equal(one({ niveau: 'automatique', depuis: DEPUIS, accords: [{ outil: T1, at: DEPUIS }, { outil: T1, at: DEPUIS }] }), undefined);
    assert.equal(one({ niveau: 'apres-5', depuis: DEPUIS, accords: [] }), undefined);
    assert.equal(one({ niveau: 'automatique', depuis: 'hier', accords: [] }), undefined);
    const many = Array.from({ length: 21 }, (_, i) => ({ outil: `mcp__s__t${i}`, at: DEPUIS }));
    assert.equal(one({ niveau: 'demander', accords: many }), undefined);
    assert.deepEqual(one({ niveau: 'demander' }), { niveau: 'demander', accords: [] });
  });
});

describe('suspension (D240)', () => {
  it('deux écarts d’affilée après « depuis » suspendent ; un tel quel entre deux remet à zéro', () => {
    assert.equal(suspensionOf([decision('r1', 'retouche', '2026-12-02T09:00:00Z'), decision('r2', 'tel-quel', '2026-12-02T10:00:00Z'),
      decision('r3', 'rejete', '2026-12-02T11:00:00Z')], DEPUIS), null);
    assert.deepEqual(suspensionOf([decision('r1', 'retouche', '2026-12-02T09:00:00Z'), decision('r3', 'rejete', '2026-12-02T11:00:00Z')], DEPUIS),
      { at: '2026-12-02T11:00:00Z', runIds: ['r1', 'r3'] });
  });

  it('les écarts d’avant « depuis » ne comptent pas', () => {
    assert.equal(suspensionOf([decision('r1', 'rejete', '2026-12-01T09:00:00Z'), decision('r2', 'rejete', '2026-12-02T09:00:00Z')], DEPUIS), null);
    assert.equal(suspensionOf([decision('r1', 'rejete', DEPUIS), decision('r2', 'rejete', '2026-12-02T09:00:00Z')], DEPUIS), null);
  });

  it('état : niveau, pause, suspension, effectif ; fichier invalide = rien d’effectif', () => {
    const decisions = [decision('r1', 'retouche', '2026-12-02T09:00:00Z'), decision('r3', 'rejete', '2026-12-02T11:00:00Z')];
    assert.equal(autonomyStateOf(ok(fileWith({ a: auto() })), 'a', []).effective, true);
    assert.equal(autonomyStateOf(ok(fileWith({ a: auto() })), 'a', decisions).effective, false);
    assert.equal(autonomyStateOf(ok(fileWith({ a: auto() }, { active: true, at: DEPUIS })), 'a', []).effective, false);
    assert.equal(autonomyStateOf(ok(fileWith({})), 'a', []).niveau, 'apres-5');
    const invalid = autonomyStateOf({ state: 'invalid', error: 'cassé' }, 'a', []);
    assert.equal(invalid.effective, false);
    assert.equal(invalid.invalid, 'cassé');
  });
});

describe('réponses automatiques (D241)', () => {
  it('recommandée → reco ; non bloquante sans reco → plus-tard ; invalide sautée', () => {
    const plan = planAnswers([question(1, 'q1', ['b'], true), question(2, 'q2', [], false), question(3, 'q3', [], true, 'cassée')]);
    assert.ok(plan.ok);
    if (!plan.ok) return;
    assert.deepEqual({ ...plan.answers }, { q1: { state: 'reco' }, q2: { state: 'plus-tard' } });
    assert.deepEqual(plan.ids, ['q1', 'q2']);
  });

  it('bloquante sans recommandation, ou aucune exploitable : aucun geste', () => {
    assert.equal(planAnswers([question(1, 'q1', ['b'], true), question(2, 'q2', [], true)]).ok, false);
    assert.equal(planAnswers([question(1, 'q1', [], true, 'cassée')]).ok, false);
  });
});

describe('autorisation automatique (D242) : verrou des écritures externes', () => {
  const accords = (...tools: string[]) => tools.map((outil) => ({ outil, at: DEPUIS }));
  it('tout accordé, déclaré au registre et dans l’instantané : toutes les accordables, outils du registre', () => {
    const plan = planAuthorization([proposal(2, T2), proposal(1, T1), proposal(3, T1, 'outil inconnu')], accords(T1, T2), [T1, T2], [T1, T2]);
    assert.deepEqual(plan, { ok: true, allow: [1, 2], tools: [T2, T1] });
  });

  it('un seul outil sans accord : rien (tout ou rien)', () => {
    assert.equal(planAuthorization([proposal(1, T1), proposal(2, T2)], accords(T1), [T1, T2], [T1, T2]).ok, false);
  });

  it('accord sur un outil retiré du registre ou absent de l’instantané : rien', () => {
    assert.equal(planAuthorization([proposal(1, T1)], accords(T1), [T2], [T1]).ok, false);
    assert.equal(planAuthorization([proposal(1, T1)], accords(T1), undefined, [T1]).ok, false);
    assert.equal(planAuthorization([proposal(1, T1)], accords(T1), [T1], [T2]).ok, false);
    assert.equal(planAuthorization([proposal(1, T1)], accords(T1), [T1], 'x').ok, false);
  });

  it('aucune proposition accordable : rien', () => {
    assert.equal(planAuthorization([proposal(1, T1, 'cassée')], accords(T1), [T1], [T1]).ok, false);
  });
});

describe('autoGesture', () => {
  const base = (over: Partial<AutoInput> = {}): AutoInput => ({
    status: 'A_REPONDRE', runner: 'claude', actionId: 'a', read: ok(fileWith({ a: auto([T1]) })), decisions: [], lineageAuto: 0, settled: null,
    questions: [question(1, 'q1', ['b'], true)], proposals: [proposal(1, T1)], registryTools: [T1], snapshotTools: [T1], ...over,
  });

  it('A_REPONDRE au niveau automatique : répondre', () => {
    const gesture = autoGesture(base());
    assert.ok('gesture' in gesture && gesture.gesture === 'repondre');
  });

  it('A_VALIDER avec accord : autoriser ; sans accord : refus tracé (automatique)', () => {
    assert.deepEqual(autoGesture(base({ status: 'A_VALIDER' })), { gesture: 'autoriser', allow: [1], tools: [T1] });
    const refused = autoGesture(base({ status: 'A_VALIDER', read: ok(fileWith({ a: auto() })) }));
    assert.ok('skip' in refused && refused.automatic && /sans accord/.test(refused.skip));
  });

  it('action sans entrée, ou au niveau après 5 / demander : aucun geste, non tracé', () => {
    for (const read of [ok(emptyAutonomy()), ok(fileWith({ a: { niveau: 'apres-5', accords: [] } })), ok(fileWith({ a: { niveau: 'demander', accords: [] } }))]) {
      const gesture = autoGesture(base({ read, status: 'A_VALIDER' }));
      assert.ok('skip' in gesture && !gesture.automatic);
    }
  });

  it('pause, suspension, borne de la chaîne, suite existante : aucun geste', () => {
    const cases: Array<Partial<AutoInput>> = [
      { read: ok(fileWith({ a: auto([T1]) }, { active: true, at: DEPUIS })) },
      { decisions: [decision('r1', 'retouche', '2026-12-02T09:00:00Z'), decision('r2', 'rejete', '2026-12-02T10:00:00Z')] },
      { lineageAuto: 2 },
      { settled: 'le run a déjà une suite' },
      { status: 'OK' },
      { runner: 'script' },
      { read: { state: 'invalid', error: 'cassé' } },
    ];
    for (const over of cases) assert.ok('skip' in autoGesture(base(over)), JSON.stringify(over));
    for (const over of cases) assert.ok('skip' in autoGesture(base({ ...over, status: over.status ?? 'A_VALIDER' })), JSON.stringify(over));
  });
});
