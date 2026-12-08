import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { autoReadReason } from '../src/runs/autoread.ts';
import { buildInbox, runSummary } from '../src/server/view.ts';
import { runMeta } from './fixtures/runs/setup.ts';

const SONDE = { declenche: [{ evenement: 'recette', action: 'brouillon-recette', params: {} }] };
const input = (status: string, action: object | null, provider = 'AgentPO', declenchements?: { issue: string }[] | null) =>
  ({ action, provider, status, ...(declenchements !== undefined && { declenchements }) });

describe('autoReadReason (#217, ADR-0061)', () => {
  it('lectures silencieuses : leur règle d’avant (OK et PARTIEL ; OK seul pour depots)', () => {
    for (const provides of ['todo', 'agenda', 'attentes']) {
      assert.equal(autoReadReason(input('OK', { provides })), 'lecture', provides);
      assert.equal(autoReadReason(input('PARTIEL', { provides })), 'lecture', provides);
      assert.equal(autoReadReason(input('PANNE', { provides })), null, provides);
    }
    assert.equal(autoReadReason(input('OK', { provides: 'depots' }, 'AgenticOS')), 'lecture');
    assert.equal(autoReadReason(input('PARTIEL', { provides: 'depots' }, 'AgenticOS')), null, 'un dépôt manquant reste visible');
  });

  it('sonde en OK : lue d’office sans départ, avec des départs lancés ou en doublon', () => {
    assert.equal(autoReadReason(input('OK', SONDE)), 'sonde');
    assert.equal(autoReadReason(input('OK', SONDE, 'AgentPO', [])), 'sonde');
    assert.equal(autoReadReason(input('OK', SONDE, 'AgentPO', [{ issue: 'lance' }, { issue: 'doublon' }])), 'sonde');
  });

  it('sonde : un départ en erreur, refusé ou invalide, ou une trace illisible, la laisse visible', () => {
    for (const issue of ['erreur', 'refuse', 'invalide']) {
      assert.equal(autoReadReason(input('OK', SONDE, 'AgentPO', [{ issue: 'lance' }, { issue }])), null, issue);
    }
    assert.equal(autoReadReason(input('OK', SONDE, 'AgentPO', null)), null, 'declenchements mal formé');
  });

  it('sonde, maintenance et relevé : OK seulement', () => {
    for (const status of ['PARTIEL', 'PANNE', 'ECHEC', 'TIMEOUT', 'INCONNU', 'ARRETE', 'A_VALIDER', 'A_REPONDRE', 'EN_COURS']) {
      assert.equal(autoReadReason(input(status, SONDE)), null, `sonde ${status}`);
      assert.equal(autoReadReason(input(status, {}, 'AgenticOS')), null, `maintenance ${status}`);
      assert.equal(autoReadReason(input(status, { provides: 'releves' })), null, `relevé ${status}`);
    }
    assert.equal(autoReadReason(input('OK', {}, 'AgenticOS')), 'maintenance');
    assert.equal(autoReadReason(input('OK', { provides: 'releves' })), 'releve');
  });

  it('tout autre run se lit comme avant : autre fournisseur, `declenche` vide, brouillon, instantané absent', () => {
    assert.equal(autoReadReason(input('OK', {})), null);
    assert.equal(autoReadReason(input('OK', { declenche: [] })), null);
    assert.equal(autoReadReason(input('OK', { provides: 'brouillon' })), null);
    for (const action of [null, 'x', 42]) assert.equal(autoReadReason({ action, provider: 'AgenticOS', status: 'OK' }), null);
  });
});

describe('runSummary et boîte CR : lu d’office', () => {
  const ENDED = '2026-12-08T15:00:30.000Z';
  const entry = (status: string, action: object, provider: string, marks: Record<string, unknown> = { readAt: null }) => {
    const base = runMeta('20261208-150003-sonde-agenda-043b', { status, runner: 'claude' });
    const meta = { ...base, status, provider, endedAt: ENDED, action: { ...(base.action as object), runner: 'claude', ...action } };
    return { folder: String(base.id), meta, marks, hasTranscript: false, transcriptSize: null, metaStat: { mtimeMs: 0, size: 0 }, marksStat: null, reportCache: null };
  };
  const summaryOf = (...args: Parameters<typeof entry>) => runSummary(entry(...args) as never);

  it('règle seule : lu à sa fin, `autoRead` porte la raison, hors boîte CR', () => {
    const run = summaryOf('OK', SONDE, 'AgentPO');
    assert.equal(run.readAt, ENDED);
    assert.equal(run.autoRead, 'sonde');
    assert.equal(buildInbox([run]).total, 0);
  });

  it('la marque d’Arnaud l’emporte : lu par lui, `autoRead` absent ; remis non lu, il revient dans la boîte', () => {
    const read = summaryOf('OK', {}, 'AgenticOS', { readAt: '2026-12-08T16:00:00.000Z' });
    assert.equal(read.readAt, '2026-12-08T16:00:00.000Z');
    assert.equal('autoRead' in read, false);
    const unread = summaryOf('OK', {}, 'AgenticOS', { readAt: null, unreadAt: '2026-12-08T16:05:00.000Z' });
    assert.equal(unread.readAt, null);
    assert.equal('autoRead' in unread, false);
    assert.equal(buildInbox([unread]).total, 1);
    const todo = summaryOf('PARTIEL', { provides: 'todo' }, 'AgentPO', { readAt: null, unreadAt: '2026-12-08T16:05:00.000Z' });
    assert.equal(buildInbox([todo]).total, 1, 'une lecture silencieuse remise non lue revient aussi');
  });

  it('un run hors règle garde sa marque telle quelle et reste dans la boîte', () => {
    const run = summaryOf('OK', {}, 'AgentPO');
    assert.equal(run.readAt, null);
    assert.equal('autoRead' in run, false);
    assert.equal(buildInbox([run]).total, 1);
    const failed = summaryOf('PANNE', {}, 'AgenticOS');
    assert.equal(failed.readAt, null);
    assert.equal(buildInbox([failed]).total, 1, 'une maintenance en panne reste à relire');
  });
});
