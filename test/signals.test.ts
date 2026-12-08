/// <reference lib="dom" />
// Ces tests importent du code de web/src, écrit pour le navigateur : la directive donne au `tsc` racine (sans lib DOM) les types qu’il attend.
// Signaux du dashboard (M4, lot S) : dérivation pure (état + entrée → signaux) puis branchement avec faux bus, faux lien
// et fausse horloge. Chaque ligne du tableau de la section 1 du plan M4 a son cas.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { InboxItem, RunStatus, RunSummary } from '../web/src/api.ts';
import type { BusEvent, LinkState } from '../web/src/events.ts';
import {
  clockLabel, createSignalRuntime, createSignalState, DAY_KEY, DEFAULT_SETTINGS, formatVars, LINK_CUT_MS, localDay, RECENT_MS,
  reduce, summarizeStatuses,
} from '../web/src/signals.ts';
import type { RuntimeDeps, Signal, SignalInput, SignalState } from '../web/src/signals.ts';

const T0 = new Date(2026, 10, 17, 9, 12, 0).getTime();
const iso = (ms: number): string => new Date(ms).toISOString();

function run(id: string, over: Partial<RunSummary> = {}): RunSummary {
  return {
    id, actionId: 'specs-reader', label: 'Specs Reader', provider: 'AgentPO', runner: 'claude',
    status: 'EN_COURS', cause: null, createdAt: iso(T0), startedAt: iso(T0), endedAt: null, durationMs: null, costUsd: null,
    sessionId: null, parentRunId: null, readAt: null, hasTranscript: true, outputsCount: 0, queued: false, queuePosition: null,
    stopRequestedAt: null, ...over,
  };
}

const done = (id: string, status: RunStatus, endedAt: number, over: Partial<RunSummary> = {}): RunSummary =>
  run(id, { status, endedAt: iso(endedAt), durationMs: 82_000, costUsd: 0.42, createdAt: iso(endedAt - 82_000), ...over });

const item = (id: string, status: RunStatus, endedAt: number, over: Partial<InboxItem> = {}): InboxItem =>
  ({ ...done(id, status, endedAt), group: 'ok', ...over }) as InboxItem;

/** Rejoue des entrées à des instants donnés ; rend l'état final et tous les signaux dans l'ordre. */
function play(steps: Array<[number, SignalInput]>, start: SignalState = createSignalState(T0)): { state: SignalState; signals: Signal[] } {
  let state = start;
  const signals: Signal[] = [];
  for (const [at, input] of steps) {
    const out = reduce(state, input, at);
    state = out.state;
    signals.push(...out.signals);
  }
  return { state, signals };
}

const names = (signals: Signal[]): string[] => signals.map((signal) => signal.name);

describe('run_lance', () => {
  it('id inconnu EN_COURS créé il y a moins de 2 min : un signal avec l’action', () => {
    const { signals } = play([[T0 + 5_000, { type: 'run', run: run('a') }]]);
    assert.equal(signals.length, 1);
    assert.equal(signals[0]!.name, 'run_lance');
    assert.equal(signals[0]!.runId, 'a');
    assert.deepEqual(signals[0]!.vars, { action: 'Specs Reader' });
  });

  it('une seule fois : mises à jour de progression et rejeu après reconnexion sans doublon', () => {
    const r = run('a');
    const { signals } = play([
      [T0 + 1_000, { type: 'run', run: r }],
      [T0 + 2_000, { type: 'run', run: { ...r, outputsCount: 1 } }],
      [T0 + 3_000, { type: 'link', link: 'offline' }],
      [T0 + 9_000, { type: 'link', link: 'open' }],
      [T0 + 9_100, { type: 'run', run: r }],
    ]);
    assert.deepEqual(names(signals), ['run_lance']);
  });

  it('créé il y a plus de 2 min : pas de signal, mais la fin sera signalée', () => {
    const old = run('b', { createdAt: iso(T0 - RECENT_MS - 1_000) });
    const { signals } = play([
      [T0, { type: 'run', run: old }],
      [T0 + 10_000, { type: 'run', run: { ...old, status: 'OK', endedAt: iso(T0 + 10_000), durationMs: 10_000 } }],
    ]);
    assert.deepEqual(names(signals), ['run_fini']);
  });
});

describe('run_fini', () => {
  it('EN_COURS → statut final : variables complètes, une seule fois même si l’événement revient (marque de lecture)', () => {
    const start = run('a');
    const end = done('a', 'PANNE', T0 + 82_000, { cause: 'Jira ne répond pas', createdAt: start.createdAt });
    const { signals } = play([
      [T0, { type: 'run', run: start }],
      [T0 + 82_000, { type: 'run', run: end }],
      [T0 + 83_000, { type: 'run', run: { ...end, readAt: iso(T0 + 83_000) } }],
      [T0 + 90_000, { type: 'run', run: end }],
    ]);
    assert.deepEqual(names(signals), ['run_lance', 'run_fini']);
    const fini = signals[1]!;
    assert.equal(fini.runId, 'a');
    assert.deepEqual(fini.vars, {
      action: 'Specs Reader', statut: 'PANNE', statut_libelle: 'Panne', duree: 82_000, cout: 0.42, cause: 'Jira ne répond pas', n_propositions: null,
    });
  });

  it('lu d’office (ADR-0061) : ni run_fini (toast, son, réplique), ni place dans le rattrapage', () => {
    const start = run('s');
    const end = done('s', 'OK', T0 + 5_000, { createdAt: start.createdAt, autoRead: 'sonde', readAt: iso(T0 + 5_000) });
    const { signals } = play([
      [T0, { type: 'run', run: start }],
      [T0 + 100, { type: 'run', run: run('u') }],
      [T0 + 5_000, { type: 'run', run: end }],
      [T0 + 6_000, { type: 'run', run: done('t', 'OK', T0 + 5_500, { autoRead: 'maintenance' }) }],
      [T0 + 7_000, { type: 'catchup', runs: [done('u', 'OK', T0 + 6_500, { autoRead: 'lecture' })] }],
    ]);
    assert.deepEqual(names(signals), ['run_lance', 'run_lance']);
  });

  it('run très court : on ne voit que la fin d’un id inconnu récent → un run_fini, et pas de run_lance', () => {
    const end = done('c', 'OK', T0 - 1_000);
    const { signals } = play([
      [T0, { type: 'run', run: end }],
      [T0 + 500, { type: 'run', run: end }],
    ]);
    assert.deepEqual(names(signals), ['run_fini']);
  });

  it('run très court vu en entier (lance puis fini dans la foulée) : les deux, chacun une fois', () => {
    const { signals } = play([
      [T0, { type: 'run', run: run('d') }],
      [T0 + 300, { type: 'run', run: done('d', 'OK', T0 + 200, { createdAt: iso(T0) }) }],
    ]);
    assert.deepEqual(names(signals), ['run_lance', 'run_fini']);
  });

  it('id inconnu fini depuis plus de 2 min (chargement tardif, relance d’un vieux run) : rien', () => {
    const { signals } = play([[T0, { type: 'run', run: done('e', 'OK', T0 - RECENT_MS - 1_000) }]]);
    assert.deepEqual(signals, []);
  });

  it('chaque statut final donne son signal, ARRETE compris', () => {
    for (const status of ['OK', 'PARTIEL', 'A_VALIDER', 'A_REPONDRE', 'INCONNU', 'PANNE', 'ECHEC', 'TIMEOUT', 'ARRETE'] as RunStatus[]) {
      const { signals } = play([
        [T0, { type: 'run', run: run('x') }],
        [T0 + 1_000, { type: 'run', run: done('x', status, T0 + 1_000) }],
      ]);
      assert.equal(signals[1]?.name, 'run_fini', status);
      assert.equal(signals[1]?.vars.statut, status);
    }
  });

  it('run retiré (removed) puis revenu : traité comme inconnu', () => {
    const { signals } = play([
      [T0, { type: 'run', run: run('a') }],
      [T0 + 1_000, { type: 'removed', id: 'a' }],
      [T0 + 2_000, { type: 'run', run: run('a') }],
    ]);
    assert.deepEqual(names(signals), ['run_lance', 'run_lance']);
  });

  it('photo initiale : un run déjà EN_COURS au chargement ne lance rien, sa fin est signalée', () => {
    const early = run('a', { createdAt: iso(T0 - 30_000) });
    const { signals } = play([
      [T0, { type: 'seed', runs: [early] }],
      [T0 + 1_000, { type: 'run', run: early }],
      [T0 + 20_000, { type: 'run', run: { ...early, status: 'OK', endedAt: iso(T0 + 20_000), durationMs: 50_000 } }],
    ]);
    assert.deepEqual(names(signals), ['run_fini']);
  });

  it('la photo initiale ne fait pas revenir en arrière un run déjà vu final', () => {
    const { signals } = play([
      [T0, { type: 'run', run: run('a') }],
      [T0 + 1_000, { type: 'run', run: done('a', 'OK', T0 + 1_000) }],
      [T0 + 2_000, { type: 'seed', runs: [run('a')] }],
      [T0 + 3_000, { type: 'run', run: done('a', 'OK', T0 + 1_000) }],
    ]);
    assert.deepEqual(names(signals), ['run_lance', 'run_fini']);
  });
});

describe('inbox_zero', () => {
  it('premier chargement à zéro : aucun signal', () => {
    assert.deepEqual(play([[T0, { type: 'inbox', total: 0, items: [] }]]).signals, []);
  });

  it('passage de plusieurs à zéro : un signal ; zéro qui reste zéro ou qui remonte : aucun', () => {
    const { signals } = play([
      [T0, { type: 'inbox', total: 3 }],
      [T0 + 1_000, { type: 'inbox', total: 2 }],
      [T0 + 2_000, { type: 'inbox', total: 0 }],
      [T0 + 3_000, { type: 'inbox', total: 0 }],
      [T0 + 4_000, { type: 'inbox', total: 1 }],
      [T0 + 5_000, { type: 'inbox', total: 0 }],
    ]);
    assert.deepEqual(names(signals), ['inbox_zero', 'inbox_zero']);
  });

  it('les CR de la boîte sont connus : leur marque de lecture ne rejoue pas run_fini', () => {
    const finished = item('a', 'OK', T0 - 30_000);
    const { signals } = play([
      [T0, { type: 'inbox', total: 1, items: [finished] }],
      [T0 + 1_000, { type: 'run', run: { ...finished, readAt: iso(T0 + 1_000) } }],
    ]);
    assert.deepEqual(signals, []);
  });
});

describe('rattrapage', () => {
  const cut = T0 + 10_000;

  it('retour après coupure : un seul signal avec les runs finis pendant l’absence, résumé « 2 OK, 1 en panne »', () => {
    const waiting = run('w', { createdAt: iso(T0 - 20_000) });
    const { state, signals } = play([
      [T0, { type: 'seed', runs: [waiting] }],
      [cut, { type: 'link', link: 'offline' }],
      [cut + 60_000, { type: 'link', link: 'open' }],
      [cut + 61_000, {
        type: 'catchup',
        runs: [
          { ...waiting, status: 'OK', endedAt: iso(cut + 20_000), durationMs: 90_000 },
          done('n1', 'PANNE', cut + 30_000),
          done('n2', 'OK', cut + 40_000),
          done('avant', 'OK', cut - 5_000),
        ],
      }],
    ]);
    const catchup = signals.filter((signal) => signal.name === 'rattrapage');
    assert.equal(catchup.length, 1);
    assert.deepEqual(catchup[0]!.vars, { n: 3, resume: '2 OK, 1 en panne' });
    assert.deepEqual(catchup[0]!.runs!.map((r) => r.id), ['w', 'n1', 'n2']);
    assert.ok(!names(signals).includes('run_fini'), 'pas de run_fini individuel pour le rattrapage');
    assert.equal(state.link.lostAt, null);
  });

  it('sans doublon : la fin d’un run rattrapé qui arrive ensuite par le flux, ou un second rattrapage, ne signalent rien', () => {
    const r = run('w', { createdAt: iso(T0 - 20_000) });
    const end = { ...r, status: 'OK' as const, endedAt: iso(cut + 20_000), durationMs: 90_000 };
    const { signals } = play([
      [T0, { type: 'seed', runs: [r] }],
      [cut, { type: 'link', link: 'paused' }],
      [cut + 60_000, { type: 'catchup', runs: [end] }],
      [cut + 61_000, { type: 'run', run: end }],
      [cut + 62_000, { type: 'catchup', runs: [end] }],
    ]);
    assert.deepEqual(names(signals), ['rattrapage']);
  });

  it('coupure sans rien de fini : aucun signal', () => {
    const { signals } = play([
      [cut, { type: 'link', link: 'offline' }],
      [cut + 2_000, { type: 'link', link: 'open' }],
      [cut + 2_100, { type: 'catchup', runs: [done('ancien', 'OK', cut - 60_000), run('en-cours', { createdAt: iso(cut - 1_000) })] }],
    ]);
    assert.deepEqual(signals, []);
  });

  it('sans coupure connue, un id inconnu fini n’est pas compté (seule une transition EN_COURS → final l’est)', () => {
    const { signals } = play([[T0, { type: 'catchup', runs: [done('z', 'OK', T0 - 1_000)] }]]);
    assert.deepEqual(signals, []);
  });
});

describe('lien_coupe et lien_retabli', () => {
  it('coupé depuis 5 s : lien_coupe une fois ; retour : lien_retabli une fois', () => {
    const { signals } = play([
      [T0, { type: 'link', link: 'offline' }],
      [T0 + LINK_CUT_MS - 1, { type: 'link_tick' }],
      [T0 + LINK_CUT_MS, { type: 'link_tick' }],
      [T0 + LINK_CUT_MS + 1_000, { type: 'link_tick' }],
      [T0 + 20_000, { type: 'link', link: 'offline' }],
      [T0 + 21_000, { type: 'link', link: 'open' }],
      [T0 + 22_000, { type: 'link', link: 'open' }],
    ]);
    assert.deepEqual(names(signals), ['lien_coupe', 'lien_retabli']);
  });

  it('coupure de moins de 5 s : ni coupe ni rétabli', () => {
    const { signals } = play([
      [T0, { type: 'link', link: 'offline' }],
      [T0 + 3_000, { type: 'link_tick' }],
      [T0 + 3_500, { type: 'link', link: 'open' }],
    ]);
    assert.deepEqual(signals, []);
  });

  it('une nouvelle coupure annonce de nouveau ; pause d’onglet et reconnexion en cours : rien', () => {
    const { signals } = play([
      [T0, { type: 'link', link: 'offline' }],
      [T0 + 6_000, { type: 'link_tick' }],
      [T0 + 7_000, { type: 'link', link: 'open' }],
      [T0 + 8_000, { type: 'link', link: 'offline' }],
      [T0 + 9_000, { type: 'link', link: 'connecting' }],
      [T0 + 14_000, { type: 'link_tick' }],
      [T0 + 15_000, { type: 'link', link: 'paused' }],
      [T0 + 16_000, { type: 'link_tick' }],
    ]);
    assert.deepEqual(names(signals), ['lien_coupe', 'lien_retabli', 'lien_coupe']);
  });
});

describe('debut_journee', () => {
  const loaded = (): SignalState => play([[T0, { type: 'inbox', total: 4 }]]).state;

  it('premier chargement visible du jour, boîte chargée : heure et nombre de CR', () => {
    const { signals } = play([[T0, { type: 'day_check', visible: true }]], loaded());
    assert.equal(signals.length, 1);
    assert.deepEqual(signals[0]!.vars, { heure: clockLabel(T0), n_cr: 4 });
    assert.equal(clockLabel(T0), '9 h 12');
  });

  it('pas tant que la boîte n’est pas chargée ni tant que l’onglet est caché ; une seule fois par jour civil', () => {
    const { signals } = play([
      [T0, { type: 'day_check', visible: true }],
      [T0 + 1, { type: 'inbox', total: 0 }],
      [T0 + 2, { type: 'day_check', visible: false }],
      [T0 + 3, { type: 'day_check', visible: true }],
      [T0 + 4, { type: 'day_check', visible: true }],
      [T0 + 86_400_000, { type: 'day_check', visible: true }],
    ]);
    assert.deepEqual(names(signals), ['debut_journee', 'debut_journee']);
    assert.equal(signals[0]!.vars.n_cr, 0);
  });

  it('le jour déjà ouvert (lu du stockage) ne recommence pas', () => {
    const start = { ...loaded(), lastDay: localDay(T0) };
    assert.deepEqual(play([[T0, { type: 'day_check', visible: true }]], start).signals, []);
  });
});

describe('cr_oublie', () => {
  const day = 86_400_000;

  it('le plus ancien CR non lu fini depuis plus de 3 jours ; jours arrondis vers le bas', () => {
    const items = [
      item('recent', 'OK', T0 - day),
      item('vieux', 'PARTIEL', T0 - 5.5 * day, { label: 'Refinement' }),
      item('lu', 'OK', T0 - 20 * day, { readAt: iso(T0 - day) }),
      item('moyen', 'OK', T0 - 4 * day),
    ];
    const { signals } = play([[T0, { type: 'forgotten_check', items }]]);
    assert.equal(signals.length, 1);
    assert.equal(signals[0]!.runId, 'vieux');
    assert.deepEqual(signals[0]!.vars, { action: 'Refinement', jours: 5 });
  });

  it('rien sous le seuil ; le seuil suit le réglage', () => {
    const items = [item('a', 'OK', T0 - 2 * day)];
    assert.deepEqual(play([[T0, { type: 'forgotten_check', items }]]).signals, []);
    const { signals } = play([
      [T0, { type: 'settings', settings: { oubliJours: 1 } }],
      [T0, { type: 'forgotten_check', items }],
    ]);
    assert.deepEqual(names(signals), ['cr_oublie']);
  });
});

describe('inactivite', () => {
  const quiet = (): SignalState => play([[T0, { type: 'inbox', total: 0 }]]).state;
  const later = T0 + DEFAULT_SETTINGS.inactiviteMinutes * 60_000;

  it('onglet visible, aucun run en cours, boîte vide, calme depuis 45 min', () => {
    assert.deepEqual(names(play([[later, { type: 'idle_check', visible: true }]], quiet()).signals), ['inactivite']);
  });

  it('pas avant le délai, pas caché, pas avec un run en cours, pas avec une boîte pleine', () => {
    assert.deepEqual(play([[later - 1, { type: 'idle_check', visible: true }]], quiet()).signals, []);
    assert.deepEqual(play([[later, { type: 'idle_check', visible: false }]], quiet()).signals, []);
    const busy = play([[T0 + 1, { type: 'run', run: run('a') }]], quiet()).state;
    assert.deepEqual(play([[later, { type: 'idle_check', visible: true }]], busy).signals, []);
    const full = play([[T0 + 1, { type: 'inbox', total: 2 }]], quiet()).state;
    assert.deepEqual(play([[later, { type: 'idle_check', visible: true }]], full).signals, []);
  });

  it('tout signal repart le délai ; l’inactivité elle-même aussi', () => {
    const { signals } = play(
      [
        [later - 1_000, { type: 'persona', n: 12 }],
        [later, { type: 'idle_check', visible: true }],
        [later + 1_000, { type: 'idle_check', visible: true }],
        [later + DEFAULT_SETTINGS.inactiviteMinutes * 60_000 - 2_000, { type: 'idle_check', visible: true }],
      ],
      quiet(),
    );
    assert.deepEqual(names(signals), ['persona_rechargee']);
  });
});

describe('persona_rechargee', () => {
  it('porte le nombre de répliques', () => {
    const { signals } = play([[T0, { type: 'persona', n: 87 }]]);
    assert.deepEqual(signals.map((s) => [s.name, s.vars.n]), [['persona_rechargee', 87]]);
  });
});

describe('formatVars et résumé', () => {
  it('met en forme durée, coût, CR, propositions, cause absente', () => {
    const fini = play([
      [T0, { type: 'run', run: run('a') }],
      [T0 + 82_000, { type: 'run', run: done('a', 'OK', T0 + 82_000, { costUsd: null }) }],
    ]).signals[1]!;
    assert.deepEqual(formatVars(fini), {
      action: 'Specs Reader', statut: 'OK', statut_libelle: 'OK', duree: '1 min 22 s', cout: null, cause: null, n_propositions: null,
    });
    const jour = play([[T0, { type: 'inbox', total: 3 }], [T0, { type: 'day_check', visible: true }]]).signals[0]!;
    assert.equal(formatVars(jour).n_cr, '3 CR');
    assert.equal(formatVars({ ...jour, vars: { n_propositions: 2, cout: 0.42 } }).n_propositions, '2 propositions');
    assert.equal(formatVars({ ...jour, vars: { cout: 0.42 } }).cout, '0,42 $');
  });

  it('summarizeStatuses : du moins grave au plus grave', () => {
    assert.equal(summarizeStatuses(['PANNE', 'OK', 'OK']), '2 OK, 1 en panne');
    assert.equal(summarizeStatuses(['ECHEC', 'PARTIEL', 'PARTIEL', 'A_VALIDER']), '2 partiels, 1 à valider, 1 en échec');
    assert.equal(summarizeStatuses(['A_REPONDRE', 'A_REPONDRE', 'OK']), '1 OK, 2 à répondre');
    assert.equal(summarizeStatuses([]), '');
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Branchement : faux bus, faux lien, fausse horloge

function makeRuntime(opts: { seedRuns?: RunSummary[]; seedFails?: boolean; storage?: Record<string, string> } = {}) {
  let time = T0;
  let link: LinkState = 'idle';
  let bus: ((event: BusEvent) => void) | null = null;
  let linkListener: (() => void) | null = null;
  let ticker: (() => void) | null = null;
  let visibleNow = true;
  let releaseSeed: (() => void) | null = null;
  const calls: Array<{ status?: RunStatus[]; from?: string }> = [];
  const store = opts.storage ?? {};
  let listed: RunSummary[] = [];
  const deps: RuntimeDeps = {
    now: () => time,
    subscribeBus: (listener) => {
      bus = listener;
      return () => {
        bus = null;
      };
    },
    getLink: () => link,
    subscribeLink: (listener) => {
      linkListener = listener;
      return () => {
        linkListener = null;
      };
    },
    fetchRuns: async (filters) => {
      calls.push(filters);
      if (filters.status) {
        if (opts.seedFails) throw new Error('hors ligne');
        await new Promise<void>((resolve) => (releaseSeed = resolve));
        return { items: opts.seedRuns ?? [] };
      }
      return { items: listed };
    },
    visible: () => visibleNow,
    onVisible: () => () => undefined,
    storage: { getItem: (key) => store[key] ?? null, setItem: (key, value) => void (store[key] = value) },
    setInterval: (callback) => {
      ticker = callback;
      return 1;
    },
    clearInterval: () => {
      ticker = null;
    },
  };
  const runtime = createSignalRuntime(deps);
  const received: Signal[] = [];
  const flushAsync = async (): Promise<void> => {
    for (let n = 0; n < 10; n += 1) await Promise.resolve();
  };
  return {
    runtime, received, calls, store,
    subscribe: () => runtime.subscribe((signal) => received.push(signal)),
    emit: (event: BusEvent) => bus?.(event),
    advance: (ms: number) => {
      for (let n = 0; n < Math.round(ms / 1000); n += 1) {
        time += 1000;
        ticker?.();
      }
    },
    setTime: (ms: number) => (time = ms),
    setLink: (next: LinkState) => {
      link = next;
      linkListener?.();
    },
    setListed: (runs: RunSummary[]) => (listed = runs),
    setVisible: (value: boolean) => (visibleNow = value),
    releaseSeed: async () => {
      await flushAsync();
      releaseSeed?.();
      await flushAsync();
    },
    flushAsync,
    isRunning: () => ticker !== null && bus !== null,
  };
}

describe('branchement', () => {
  it('les événements arrivés avant la photo initiale attendent : un run déjà en cours ne « se lance » pas', async () => {
    const early = run('a', { createdAt: iso(T0 - 20_000) });
    const h = makeRuntime({ seedRuns: [early] });
    h.subscribe();
    h.emit({ type: 'run', id: 'a', run: early });
    assert.equal(h.received.length, 0, 'rien tant que la photo n’est pas revenue');
    await h.releaseSeed();
    assert.equal(h.received.length, 0);
    h.setTime(T0 + 30_000);
    h.emit({ type: 'run', id: 'a', run: { ...early, status: 'OK', endedAt: iso(T0 + 30_000), durationMs: 50_000 } });
    assert.deepEqual(names(h.received), ['run_fini']);
  });

  it('serveur injoignable à l’ouverture : les événements sont quand même traités', async () => {
    const h = makeRuntime({ seedFails: true });
    h.subscribe();
    await h.flushAsync();
    h.emit({ type: 'run', id: 'a', run: run('a') });
    assert.deepEqual(names(h.received), ['run_lance']);
  });

  it('coupure, retour : lien_coupe à 5 s, lien_retabli, puis un rattrapage lu depuis le départ du run encore en cours', async () => {
    const waiting = run('w', { createdAt: iso(T0 - 90_000) });
    const h = makeRuntime({ seedRuns: [waiting] });
    h.subscribe();
    await h.releaseSeed();
    h.setLink('open');
    h.emit({ type: 'hello', resync: true });
    await h.flushAsync();
    assert.equal(h.calls.filter((call) => call.from).length, 0, 'premier hello : pas de rattrapage');

    h.setLink('offline');
    h.advance(4_000);
    assert.equal(h.received.length, 0);
    h.advance(1_000);
    assert.deepEqual(names(h.received), ['lien_coupe']);

    h.advance(30_000);
    h.setListed([{ ...waiting, status: 'OK', endedAt: iso(T0 + 20_000), durationMs: 110_000 }, done('n', 'PANNE', T0 + 25_000)]);
    h.setLink('open');
    h.emit({ type: 'hello', resync: true });
    await h.flushAsync();
    assert.deepEqual(names(h.received), ['lien_coupe', 'lien_retabli', 'rattrapage']);
    const from = h.calls.find((call) => call.from)!.from!;
    assert.equal(from, iso(T0 - 90_000), 'depuis le lancement du plus ancien run encore en cours');
    assert.deepEqual(h.received[2]!.vars, { n: 2, resume: '1 OK, 1 en panne' });

    // Un second hello (reconnexion native) ne redit rien.
    h.emit({ type: 'hello', resync: false });
    await h.flushAsync();
    assert.equal(h.received.length, 3);
  });

  it('boîte : premier chargement à zéro muet, puis passage à zéro ; bonjour une fois, jour retenu dans le stockage', () => {
    const h = makeRuntime();
    h.subscribe();
    h.runtime.pushInbox({ total: 0, items: [] });
    assert.deepEqual(names(h.received), ['debut_journee']);
    assert.equal(h.store[DAY_KEY], localDay(T0));
    h.runtime.pushInbox({ total: 2, items: [item('a', 'OK', T0 - 1_000), item('b', 'OK', T0 - 2_000)] });
    h.runtime.pushInbox({ total: 0, items: [] });
    assert.deepEqual(names(h.received), ['debut_journee', 'inbox_zero']);
  });

  it('le jour déjà vu dans le stockage : pas de bonjour', () => {
    const h = makeRuntime({ storage: { [DAY_KEY]: localDay(T0) } });
    h.subscribe();
    h.runtime.pushInbox({ total: 3 });
    assert.equal(h.received.length, 0);
  });

  it('CR oublié au chargement de la boîte ; réglages de persona pris en compte ; persona_rechargee', () => {
    const h = makeRuntime({ storage: { [DAY_KEY]: localDay(T0) } });
    h.subscribe();
    h.runtime.pushInbox({ total: 1, items: [item('v', 'OK', T0 - 5 * 86_400_000)] });
    assert.deepEqual(names(h.received), ['cr_oublie']);
    h.runtime.notifyPersonaReloaded(40);
    assert.equal(h.received.at(-1)!.vars.n, 40);
    h.runtime.setSettings({ inactiviteMinutes: 1 });
    assert.equal(h.runtime.snapshot().settings.inactiviteMinutes, 1);
  });

  it('inactivité : le minuteur la vérifie chaque minute, onglet visible seulement', () => {
    const h = makeRuntime({ storage: { [DAY_KEY]: localDay(T0) } });
    h.subscribe();
    h.runtime.pushInbox({ total: 0, items: [] });
    h.runtime.setSettings({ inactiviteMinutes: 1 });
    h.setVisible(false);
    h.advance(60_000);
    assert.equal(h.received.length, 0);
    h.setVisible(true);
    h.advance(60_000);
    assert.deepEqual(names(h.received), ['inactivite']);
  });

  it('dernier abonné parti : plus de bus ni de minuteur ; retour : tout repart', () => {
    const h = makeRuntime();
    const off = h.subscribe();
    assert.equal(h.isRunning(), true);
    off();
    assert.equal(h.isRunning(), false);
    h.subscribe();
    assert.equal(h.isRunning(), true);
  });
});
