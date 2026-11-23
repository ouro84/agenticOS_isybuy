/// <reference lib="dom" />
// Ces tests importent du code de web/src, écrit pour le navigateur : la directive donne au `tsc` racine (sans lib DOM) les types qu’il attend.
// Fin de run marquée (M4, lot H2) : logique pure de `useFinish.ts` (durées, contenu et file des toasts, plafond de trois,
// règle « détail ouvert », onglet caché, synthèse du retour, titre). Aucun DOM, aucune horloge.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { RunStatus, RunSummary } from '../web/src/api.ts';
import { formatCost, formatDuration } from '../web/src/format.ts';
import {
  createFinishState, ctaFor, dismissToast, dropRunToasts, FAVICON_LAMP_HREF, flushMissed, MAX_TOASTS, metaFor, pushToast,
  reduceFinish, releaseHeld, runToast, shouldToast, summaryToast, titleFor, toastDuration, TOAST_DURATIONS_MS,
} from '../web/src/finish/useFinish.ts';
import type { FinishContext, FinishState, Toast } from '../web/src/finish/useFinish.ts';
import type { Signal } from '../web/src/signals.ts';

const T0 = new Date(2026, 10, 17, 9, 12, 0).getTime();
const iso = (ms: number): string => new Date(ms).toISOString();

function run(id: string, status: RunStatus, over: Partial<RunSummary> = {}): RunSummary {
  return {
    id, legacy: false, actionId: 'specs-reader', label: 'Specs Reader', provider: 'AgentPO', runner: 'claude',
    status, cause: null, createdAt: iso(T0), startedAt: iso(T0), endedAt: iso(T0 + 82_000), durationMs: 82_000, costUsd: 0.42,
    sessionId: null, parentRunId: null, readAt: null, hasTranscript: true, outputsCount: 0, queued: false, queuePosition: null,
    stopRequestedAt: null, ...over,
  };
}

const fini = (r: RunSummary): Signal => ({ name: 'run_fini', at: T0, runId: r.id, run: r, runs: null, vars: { statut: r.status } });
const rattrapage = (runs: RunSummary[]): Signal => ({ name: 'rattrapage', at: T0, runId: null, run: null, runs, vars: { n: runs.length } });

const DURATION = formatDuration(82_000);
const FULL = `${DURATION} · ${formatCost(0.42)}`;
const SEEN: FinishContext = { openRunId: null, hidden: false };
const HIDDEN: FinishContext = { openRunId: null, hidden: true };
const ids = (toasts: readonly Toast[]): string[] => toasts.map((t) => t.id);

describe('durées et contenu', () => {
  it('suit le tableau de la section 2', () => {
    assert.equal(toastDuration('OK'), 6_000);
    assert.equal(toastDuration('PARTIEL'), 8_000);
    assert.equal(toastDuration('INCONNU'), 8_000);
    assert.equal(toastDuration('A_VALIDER'), 12_000);
    assert.equal(toastDuration('PANNE'), 12_000);
    assert.equal(toastDuration('ECHEC'), 12_000);
    assert.equal(toastDuration('TIMEOUT'), 12_000);
    assert.equal(toastDuration('ARRETE'), 4_000);
    for (const [status, ms] of Object.entries(TOAST_DURATIONS_MS)) assert.ok(ms > 0, status);
  });

  it('« Décider » pour un A_VALIDER, « Ouvrir le CR » ailleurs', () => {
    assert.equal(ctaFor('A_VALIDER'), 'Décider');
    assert.equal(ctaFor('A_REPONDRE'), 'Répondre');
    for (const s of ['OK', 'PARTIEL', 'PANNE', 'ECHEC', 'TIMEOUT', 'INCONNU', 'ARRETE'] as const) assert.equal(ctaFor(s), 'Ouvrir le CR');
  });

  it('méta : durée et coût, ou cause pour un échec', () => {
    assert.equal(metaFor(run('a', 'OK')), FULL);
    assert.equal(metaFor(run('a', 'OK', { costUsd: null })), DURATION);
    assert.equal(metaFor(run('a', 'OK', { durationMs: null, costUsd: null })), '');
    assert.equal(metaFor(run('a', 'PANNE', { cause: 'Fichier\n  introuvable' })), 'Fichier introuvable');
    assert.equal(metaFor(run('a', 'ECHEC', { cause: null })), FULL);
    assert.equal(metaFor(run('a', 'OK', { cause: 'ignorée hors échec' })), FULL);
    assert.ok(metaFor(run('a', 'PANNE', { cause: 'x'.repeat(500) })).length <= 120);
  });

  it('un toast de run porte le libellé, le lien et la durée du statut', () => {
    const toast = runToast(run('r1', 'A_VALIDER'));
    assert.equal(toast.id, 'r1');
    assert.equal(toast.title, 'Specs Reader');
    assert.equal(toast.href, '/runs/r1');
    assert.equal(toast.durationMs, 12_000);
    assert.equal(toast.cta, 'Décider');
    assert.equal(runToast(run('r2', 'OK', { label: '' })).title, 'specs-reader');
  });
});

describe('file des toasts', () => {
  it('le plus récent en bas, un toast de même run est remplacé', () => {
    let toasts: Toast[] = [];
    toasts = pushToast(toasts, runToast(run('a', 'OK')));
    toasts = pushToast(toasts, runToast(run('b', 'PANNE')));
    toasts = pushToast(toasts, runToast(run('a', 'PARTIEL')));
    assert.deepEqual(ids(toasts), ['b', 'a']);
    assert.equal(toasts[1]?.status, 'PARTIEL');
  });

  it('trois fins donnent trois toasts', () => {
    let toasts: Toast[] = [];
    for (const id of ['a', 'b', 'c']) toasts = pushToast(toasts, runToast(run(id, 'OK')));
    assert.deepEqual(ids(toasts), ['a', 'b', 'c']);
  });

  it('au-delà de trois, les plus anciens se replient dans « + n autres », en haut de la pile', () => {
    let toasts: Toast[] = [];
    for (const id of ['a', 'b', 'c', 'd']) toasts = pushToast(toasts, runToast(run(id, 'OK')));
    assert.deepEqual(ids(toasts), ['more', 'b', 'c', 'd']);
    assert.equal(toasts[0]?.count, 1);
    assert.equal(toasts[0]?.title, '+ 1 autre');
    const stamp = toasts[0]?.stamp ?? 0;
    toasts = pushToast(toasts, runToast(run('e', 'OK')));
    assert.deepEqual(ids(toasts), ['more', 'c', 'd', 'e']);
    assert.equal(toasts[0]?.count, 2);
    assert.equal(toasts[0]?.title, '+ 2 autres');
    assert.ok((toasts[0]?.stamp ?? 0) > stamp, 'le compte à rebours du repli repart');
    assert.equal(toasts.filter((t) => t.kind !== 'more').length, MAX_TOASTS);
  });

  it('remplacer un run déjà affiché ne replie rien', () => {
    let toasts: Toast[] = [];
    for (const id of ['a', 'b', 'c']) toasts = pushToast(toasts, runToast(run(id, 'OK')));
    toasts = pushToast(toasts, runToast(run('b', 'PANNE'), 1));
    assert.deepEqual(ids(toasts), ['a', 'c', 'b']);
  });

  it('fermer retire un toast ; ouvrir le détail d’un run retire son toast seulement', () => {
    let toasts: Toast[] = [];
    for (const id of ['a', 'b']) toasts = pushToast(toasts, runToast(run(id, 'OK')));
    assert.deepEqual(ids(dismissToast(toasts, 'a')), ['b']);
    assert.deepEqual(ids(dropRunToasts(toasts, 'b')), ['a']);
    assert.deepEqual(ids(dropRunToasts(toasts, 'zzz')), ['a', 'b']);
  });
});

describe('décision à la fin d’un run', () => {
  const step = (state: FinishState, signal: Signal, ctx: FinishContext) => reduceFinish(state, signal, ctx);

  it('onglet visible : un toast et un son', () => {
    const { state, effects } = step(createFinishState(), fini(run('a', 'OK')), SEEN);
    assert.deepEqual(ids(state.toasts), ['a']);
    assert.deepEqual(effects, { sound: { status: 'OK', runId: 'a' }, lamp: false });
  });

  it('OK, PANNE et A_VALIDER donnent chacun leur toast', () => {
    let state = createFinishState();
    for (const [id, status] of [['a', 'OK'], ['b', 'PANNE'], ['c', 'A_VALIDER']] as const) state = step(state, fini(run(id, status)), SEEN).state;
    assert.deepEqual(state.toasts.map((t) => [t.id, t.durationMs, t.cta]), [['a', 6_000, 'Ouvrir le CR'], ['b', 12_000, 'Ouvrir le CR'], ['c', 12_000, 'Décider']]);
  });

  it('trois fins rapprochées : trois toasts, trois appels au son (que `sound.ts` réunit en un)', () => {
    let state = createFinishState();
    const sounds: unknown[] = [];
    for (const id of ['a', 'b', 'c']) {
      const out = step(state, fini(run(id, 'OK')), SEEN);
      state = out.state;
      sounds.push(out.effects.sound);
    }
    assert.equal(state.toasts.length, 3);
    assert.equal(sounds.filter((s) => s !== null).length, 3);
  });

  it('le détail ouvert ne reçoit pas de toast, mais le son joue', () => {
    assert.equal(shouldToast('a', { openRunId: 'a', hidden: false }), false);
    assert.equal(shouldToast('b', { openRunId: 'a', hidden: false }), true);
    const { state, effects } = step(createFinishState(), fini(run('a', 'PANNE')), { openRunId: 'a', hidden: false });
    assert.equal(state.toasts.length, 0);
    assert.deepEqual(effects.sound, { status: 'PANNE', runId: 'a' });
  });

  it('onglet caché : pas de toast, le son joue, la lampe s’allume, la fin est retenue', () => {
    const { state, effects } = step(createFinishState(), fini(run('a', 'OK')), HIDDEN);
    assert.equal(state.toasts.length, 0);
    assert.equal(effects.lamp, true);
    assert.deepEqual(effects.sound, { status: 'OK', runId: 'a' });
    assert.deepEqual([...state.missed], [['a', 'OK']]);
  });

  it('un signal sans run ou d’un autre nom ne fait rien', () => {
    const out = step(createFinishState(), { name: 'inbox_zero', at: T0, runId: null, run: null, runs: null, vars: {} }, SEEN);
    assert.deepEqual(out.effects, { sound: null, lamp: false });
    assert.equal(out.state.toasts.length, 0);
  });
});

describe('retour d’un onglet caché', () => {
  it('un seul toast de synthèse, sans son', () => {
    let state = createFinishState();
    for (const [id, status] of [['a', 'OK'], ['b', 'OK'], ['c', 'PANNE']] as const) state = reduceFinish(state, fini(run(id, status)), HIDDEN).state;
    const back = flushMissed(state, SEEN);
    assert.equal(back.toasts.length, 1);
    const toast = back.toasts[0];
    assert.equal(toast?.kind, 'summary');
    assert.equal(toast?.title, 'Terminés entre-temps : 2 OK, 1 en panne');
    assert.equal(toast?.status, 'PANNE');
    assert.equal(toast?.href, '/');
    assert.equal(back.missed.size, 0);
  });

  it('un seul run manqué : forme au singulier ; rien de manqué : rien', () => {
    assert.match(summaryToast(['OK'])?.title ?? '', /^Terminé entre-temps : 1 OK$/);
    assert.equal(summaryToast([]), null);
    const state = createFinishState();
    assert.equal(flushMissed(state, SEEN), state);
  });

  it('le run dont le détail est ouvert n’entre pas dans la synthèse', () => {
    let state = createFinishState();
    for (const [id, status] of [['a', 'OK'], ['b', 'PANNE']] as const) state = reduceFinish(state, fini(run(id, status)), HIDDEN).state;
    const back = flushMissed(state, { openRunId: 'b', hidden: false });
    assert.equal(back.toasts[0]?.title, 'Terminé entre-temps : 1 OK');
    assert.equal(flushMissed(reduceFinish(createFinishState(), fini(run('b', 'PANNE')), HIDDEN).state, { openRunId: 'b', hidden: false }).toasts.length, 0);
  });

  it('le signal `rattrapage` visible donne la synthèse tout de suite, sans son', () => {
    const out = reduceFinish(createFinishState(), rattrapage([run('a', 'OK'), run('b', 'A_VALIDER')]), SEEN);
    assert.equal(out.effects.sound, null);
    assert.equal(out.effects.lamp, false);
    assert.equal(out.state.toasts[0]?.kind, 'summary');
    assert.equal(out.state.toasts[0]?.status, 'A_VALIDER');
  });

  it('`rattrapage` onglet caché : retenu pour le retour, lampe allumée, jamais de doublon avec run_fini', () => {
    let state = reduceFinish(createFinishState(), fini(run('a', 'OK')), HIDDEN).state;
    const out = reduceFinish(state, rattrapage([run('a', 'OK'), run('b', 'PANNE')]), HIDDEN);
    assert.equal(out.state.toasts.length, 0);
    assert.equal(out.effects.lamp, true);
    assert.equal(out.state.missed.size, 2);
    state = flushMissed(out.state, SEEN);
    assert.equal(state.toasts[0]?.title, 'Terminés entre-temps : 1 OK, 1 en panne');
  });
});

describe('saisie d’un formulaire de lancement', () => {
  const TYPING: FinishContext = { openRunId: null, hidden: false, formFocused: true };

  it('retient les toasts pendant la saisie, garde le son, puis les pose dans l’ordre au blur ou à l’envoi', () => {
    let state = createFinishState();
    const first = reduceFinish(state, fini(run('a', 'OK')), TYPING);
    assert.deepEqual(first.effects.sound, { status: 'OK', runId: 'a' });
    assert.equal(first.state.toasts.length, 0);
    state = reduceFinish(first.state, fini(run('b', 'PANNE')), TYPING).state;
    state = reduceFinish(state, fini(run('a', 'OK')), TYPING).state;
    assert.deepEqual(ids(state.held ?? []), ['b', 'a']);
    assert.equal(state.held?.find((t) => t.id === 'a')?.stamp, 2);
    const released = releaseHeld(state);
    assert.deepEqual(ids(released.toasts), ['b', 'a']);
    assert.deepEqual(released.held, []);
    assert.equal(releaseHeld(released), released);
  });

  it('la synthèse d’un rattrapage attend aussi, et le plafond de trois s’applique à la sortie', () => {
    let state = reduceFinish(createFinishState(), rattrapage([run('a', 'OK')]), TYPING).state;
    for (const id of ['b', 'c', 'd']) state = reduceFinish(state, fini(run(id, 'OK')), TYPING).state;
    assert.equal(state.toasts.length, 0);
    assert.deepEqual(ids(releaseHeld(state).toasts), ['more', 'b', 'c', 'd']);
  });
});

describe('titre et favicon', () => {
  it('le titre suit la boîte', () => {
    assert.equal(titleFor(14), '(14) AgenticOS');
    assert.equal(titleFor(0), 'AgenticOS');
    assert.equal(titleFor(null), 'AgenticOS');
  });

  it('la favicon à lampe est un SVG en data:, sans ressource distante', () => {
    assert.ok(FAVICON_LAMP_HREF.startsWith('data:image/svg+xml,'));
    assert.ok(!/https?:\/\/(?!www\.w3\.org)/.test(decodeURIComponent(FAVICON_LAMP_HREF)));
    assert.match(decodeURIComponent(FAVICON_LAMP_HREF), /<circle/);
  });
});
