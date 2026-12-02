/// <reference lib="dom" />
// Ces tests importent du code de web/src, écrit pour le navigateur : la directive donne au `tsc` racine les types DOM.
// Résumé d'un CR côté navigateur (ADR-0048) : découpe de la réplique, toast web, signal de fin de run, ton par défaut.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { RunSummary } from '../web/src/api.ts';
import { runToast } from '../web/src/finish/useFinish.ts';
import { splitSaid } from '../web/src/izy/said.ts';
import { toneOf } from '../web/src/izy/toneApi.ts';
import { cachedTone, refreshTone, resetTone, subscribeTone } from '../web/src/izy/toneStore.ts';
import { createSignalState, formatVars, reduce } from '../web/src/signals.ts';

const T0 = new Date(2026, 11, 2, 9, 0, 0).getTime();
const iso = (ms: number) => new Date(ms).toISOString();

function run(over: Partial<RunSummary> = {}): RunSummary {
  return {
    id: '20261202-090000-brief-ab12', actionId: 'brief', label: 'Brief', provider: 'AgentPO', runner: 'claude', status: 'OK',
    cause: null, createdAt: iso(T0 - 30_000), startedAt: iso(T0 - 30_000), endedAt: iso(T0), durationMs: 30_000, costUsd: 0.4,
    sessionId: null, parentRunId: null, readAt: null, hasTranscript: false, outputsCount: 0, ...over,
  } as RunSummary;
}

describe('splitSaid', () => {
  it('coupe la réplique autour de la phrase citée', () => {
    assert.deepEqual(splitSaid('« Brief » est bouclé. Six doublons trouvés.', 'Six doublons trouvés.'), {
      before: '« Brief » est bouclé.', said: 'Six doublons trouvés.', after: '',
    });
    assert.deepEqual(splitSaid('Avant : Phrase. Après.', 'Phrase.'), { before: 'Avant :', said: 'Phrase.', after: 'Après.' });
  });

  it('sans phrase, ou phrase non citée : null (réplique telle quelle)', () => {
    assert.equal(splitSaid('Brief : terminé.', null), null);
    assert.equal(splitSaid('Brief : terminé.', ''), null);
    assert.equal(splitSaid('Brief : terminé.', 'Autre chose.'), null);
  });
});

describe('toast web', () => {
  it('le résumé tient lieu de méta, marqué ; sans résumé, la méta d’avant et aucune clé de plus', () => {
    const withResume = runToast(run({ resume: '38 tickets audités, 6 doublons probables.' }));
    assert.equal(withResume.meta, '38 tickets audités, 6 doublons probables.');
    assert.equal(withResume.metaIsResume, true);
    const without = runToast(run({ resume: null }));
    assert.equal(Object.hasOwn(without, 'metaIsResume'), false);
    assert.notEqual(without.meta, '');
  });
});

describe('signal run_fini', () => {
  const finish = (r: RunSummary) => {
    let state = createSignalState(T0 - 60_000);
    state = reduce(state, { type: 'run', run: { ...r, status: 'EN_COURS', endedAt: null, durationMs: null } }, T0 - 30_000).state;
    return reduce(state, { type: 'run', run: r }, T0).signals.find((signal) => signal.name === 'run_fini');
  };

  it('porte la phrase de l’agent quand le run en a une', () => {
    const signal = finish(run({ resume: 'Trois fichiers exportés.' }));
    assert.equal(signal?.vars.resume, 'Trois fichiers exportés.');
    assert.equal(formatVars(signal!).resume, 'Trois fichiers exportés.');
  });

  it('sans phrase : aucune variable resume (les répliques à {resume} sont écartées)', () => {
    const signal = finish(run({ resume: null }));
    assert.ok(signal);
    assert.equal(Object.hasOwn(signal.vars, 'resume'), false);
    assert.equal(formatVars(signal).resume, undefined);
  });
});

describe('ton côté navigateur', () => {
  it('toneOf : l’action d’abord, la semaine en repli, neutre sans vue', () => {
    const view = { semaine: 'prudent' as const, actions: { brief: 'confiant' as const } };
    assert.equal(toneOf(view, 'brief'), 'confiant');
    assert.equal(toneOf(view, 'autre'), 'prudent');
    assert.equal(toneOf(view, null), 'prudent');
    assert.equal(toneOf(null, 'brief'), 'neutre');
  });

  it('refreshTone : garde la vue précédente sur un échec ; une rafale pendant une lecture donne une seule relecture', async () => {
    resetTone();
    let calls = 0;
    const ok = async () => (calls++, { semaine: 'confiant' as const, actions: {} });
    let notified = 0;
    subscribeTone(() => (notified += 1));
    // La 1re part ; les deux suivantes arrivent pendant qu'elle court (revue #9) : une relecture de plus, pas deux.
    await Promise.all([refreshTone(ok), refreshTone(ok), refreshTone(ok)]);
    assert.equal(calls, 2);
    assert.equal(notified, 2);
    await refreshTone(ok);
    assert.equal(calls, 3);
    assert.deepEqual(cachedTone(), { semaine: 'confiant', actions: {} });
    await refreshTone(async () => null);
    assert.deepEqual(cachedTone(), { semaine: 'confiant', actions: {} });
    resetTone();
  });
});
