// Limite d'usage de claude : ECHEC dont la cause dit quand relancer (#23).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { claudeOutcome, quotaCause } from '../src/runs/worker.ts';

const run = (text: string, isError = true) => ({
  exitCode: 1, timedOut: false, stopped: false, unresponsive: false,
  result: { type: 'result', subtype: 'success', is_error: isError, result: text },
}) as unknown as Parameters<typeof claudeOutcome>[0];

describe('quotaCause', () => {
  it('message « resets » : la cause reprend l’heure de remise à zéro', () => {
    assert.equal(
      quotaCause('You\'ve hit your limit · resets 3pm (Europe/Paris)'),
      'quota Claude atteint, resets 3pm (Europe/Paris) : relancer après la remise à zéro',
    );
    assert.equal(quotaCause('Claude usage limit reached.'), 'quota Claude atteint : relancer après la remise à zéro');
  });

  it('message à epoch : heure locale, date si ce n’est pas aujourd’hui', () => {
    const now = new Date(2026, 10, 18, 14, 0);
    const today = Math.floor(new Date(2026, 10, 18, 17, 5).getTime() / 1000);
    assert.equal(quotaCause(`Claude AI usage limit reached|${today}`, now), 'quota Claude atteint, remise à zéro à 17:05 : relancer ensuite');
    const later = Math.floor(new Date(2026, 10, 20, 9, 0).getTime() / 1000);
    assert.match(quotaCause(`Claude AI usage limit reached|${later}`, now) ?? '', /le 20\/11\/2026 à 09:00/);
  });

  it('rapport normal qui cite la phrase, texte long ou sans motif : null', () => {
    assert.equal(quotaCause('STATUT: OK\n\nLe lanceur reconnaît « usage limit ».'), null);
    assert.equal(quotaCause(`usage limit ${'x'.repeat(3000)}`), null);
    assert.equal(quotaCause('Erreur réseau'), null);
    assert.equal(quotaCause(''), null);
  });
});

describe('claudeOutcome sur une erreur signalée par claude', () => {
  it('is_error : la cause est la première ligne du message, pas le sous-type « success »', () => {
    const outcome = claudeOutcome(run('Failed to authenticate: this login reached its time limit and cannot be renewed.\nRun `claude auth login`.'), 60_000);
    assert.equal(outcome.status, 'ECHEC');
    assert.equal(outcome.cause, 'Failed to authenticate: this login reached its time limit and cannot be renewed.');
    assert.equal(claudeOutcome(run(''), 60_000).cause, 'success', 'sans message : le sous-type, comme avant');
  });
});

describe('claudeOutcome sur la limite d’usage', () => {
  it('is_error ou non : ECHEC avec la cause du quota, jamais INCONNU', () => {
    assert.deepEqual(claudeOutcome(run('You\'ve hit your limit · resets 3pm'), 60_000), {
      status: 'ECHEC', cause: 'quota Claude atteint, resets 3pm : relancer après la remise à zéro',
    });
    assert.equal(claudeOutcome(run('Claude usage limit reached.', false), 60_000).status, 'ECHEC');
    assert.equal(claudeOutcome(run('STATUT: OK\n\nRien à signaler.', false), 60_000).status, 'OK');
  });
});
