// Signaux sémantiques du dashboard (M4, lot S) : source commune d'iZy, des toasts, du son, du tampon et de la lampe.
//
// Personne ne relit le bus brut : ce module s'abonne à `events.ts` (run, removed, hello, état du lien), reçoit la
// boîte par `pushInbox`, lit la liste des runs EN_COURS au démarrage, et publie des signaux (`run_lance`, `run_fini`,
// `rattrapage`, `inbox_zero`, `debut_journee`, `cr_oublie`, `inactivite`, `lien_coupe`, `lien_retabli`,
// `persona_rechargee`) ; les règles sont celles du tableau de la section 1 du plan M4.
//
// Deux couches :
//   1. `reduce(state, input, now)` : pure, sans DOM ni horloge ni réseau. État précédent + une entrée → nouvel
//      état + signaux. C'est ce que `test/signals.test.ts` couvre.
//   2. `createSignalRuntime(deps)` : le branchement (bus, lien, minuteurs, lecture de /api/runs, jour stocké). Toutes
//      les dépendances sont injectables. Le singleton du navigateur est créé à la première utilisation.
//
// Exports (contrat des lots B, E, F, G, H) :
//   subscribeSignals(listener)       → désabonnement ; démarre le branchement au premier abonné, l'arrête au dernier.
//                                      `useEffect(() => subscribeSignals((s) => …), [])`
//   pushInbox({ total, items? })     → à appeler à chaque nouvelle réponse de la boîte (le fournisseur `useInbox` ou
//                                      un composant pont : `useEffect(() => { if (data) pushInbox(data); }, [data])`).
//   notifyPersonaReloaded(n)         → le lot G l'appelle une fois `/api/persona` relu (événement SSE `persona`) ;
//                                      publie `persona_rechargee`. Le bus relaie l'événement brut (`type: 'persona'`).
//   setSignalSettings({ oubliJours, inactiviteMinutes }) → réglages de persona.yaml (défauts 3 j et 45 min).
//   formatVars(signal)               → variables prêtes pour les répliques : `{duree}` « 1 min 22 s », `{cout}`
//                                      « 0,42 $ », `{n_cr}` « 3 CR », `{n_propositions}`, `{resume}`, `{heure}`…
//                                      (null = variable sans valeur : la réplique qui l'utilise est écartée).
//   summarizeStatuses(statuses)      → « 2 OK, 1 en panne » (aussi pour `lot_termine`).
//   reduce, createSignalState, createSignalRuntime, localDay, clockLabel : pour les tests et les lots qui en ont besoin.
//
// Cadences de l'interface (une ambiance toutes les 2 min, `cr_oublie` une fois par jour…) : à la charge des
// consommateurs (iZy). Ici, un signal par fait. `n_propositions` n'est pas dans le résumé d'un run : il vaut null,
// le lot G le lit dans le détail du run s'il veut le dire.
import type { InboxItem, RunStatus, RunSummary } from './api.ts';
import { fetchRuns } from './api.ts';
import { getLinkState, subscribe, subscribeLinkState } from './events.ts';
import type { BusEvent, LinkState } from './events.ts';
import { formatCost, formatDuration, plural, statusLabel } from './format.ts';

export type SignalName =
  | 'run_lance'
  | 'run_fini'
  | 'rattrapage'
  | 'inbox_zero'
  | 'debut_journee'
  | 'cr_oublie'
  | 'inactivite'
  | 'lien_coupe'
  | 'lien_retabli'
  | 'persona_rechargee';

/** Variables brutes d'un signal ; `formatVars` les met en forme. */
export interface SignalVars {
  action?: string;
  statut?: RunStatus;
  statut_libelle?: string;
  /** Millisecondes. */
  duree?: number | null;
  /** Dollars. */
  cout?: number | null;
  cause?: string | null;
  n_propositions?: number | null;
  n?: number;
  resume?: string;
  heure?: string;
  n_cr?: number;
  jours?: number;
}

export interface Signal {
  name: SignalName;
  /** Instant d'émission (ms). */
  at: number;
  /** Run concerné (lien « Ouvrir le CR »), null pour un signal sans run. */
  runId: string | null;
  run: RunSummary | null;
  /** `rattrapage` : les runs finis pendant l'absence. */
  runs: RunSummary[] | null;
  vars: SignalVars;
}

/** Un run dont on connaît le dernier statut, pour ne jamais signaler deux fois la même transition. */
interface SeenRun {
  status: RunStatus;
  createdAt: number;
}

export interface SignalSettings {
  /** Un CR non lu fini depuis plus de ce nombre de jours déclenche `cr_oublie`. */
  oubliJours: number;
  /** Calme plat de cette durée (minutes) avant `inactivite`. */
  inactiviteMinutes: number;
}

export const DEFAULT_SETTINGS: SignalSettings = { oubliJours: 3, inactiviteMinutes: 45 };
/** « Il y a moins de 2 min » : fenêtre de run_lance et du run très court. */
export const RECENT_MS = 120_000;
/** Lien coupé depuis 5 s : `lien_coupe`. */
export const LINK_CUT_MS = 5_000;
const MAX_SEEN = 500;
const DAY_MS = 86_400_000;

export interface SignalState {
  seen: ReadonlyMap<string, SeenRun>;
  /** null tant que la boîte n'a pas été chargée : le premier chargement ne déclenche jamais `inbox_zero`. */
  inboxTotal: number | null;
  link: {
    /** Début de la coupure en cours (ms), null si le lien est bon. */
    offlineSince: number | null;
    /** `lien_coupe` déjà émis pour cette coupure. */
    announced: boolean;
    /** Instant où le flux a cessé d'arriver (coupure ou pause) tant qu'aucun rattrapage n'a eu lieu. */
    lostAt: number | null;
  };
  /** Dernier jour civil (AAAA-MM-JJ local) ouvert, pour `debut_journee`. */
  lastDay: string | null;
  /** Dernier signal émis (ms) : base de `inactivite`. */
  lastSignalAt: number;
  settings: SignalSettings;
}

export type SignalInput =
  /** Photo initiale (runs EN_COURS) : enregistre sans signaler. Ne remplace jamais un statut déjà final. */
  | { type: 'seed'; runs: RunSummary[] }
  | { type: 'run'; run: RunSummary }
  | { type: 'removed'; id: string }
  | { type: 'inbox'; total: number; items?: InboxItem[] }
  | { type: 'link'; link: LinkState }
  /** Passage du temps : la coupure dure-t-elle depuis 5 s ? */
  | { type: 'link_tick' }
  /** Résultat de la lecture des runs depuis la coupure. */
  | { type: 'catchup'; runs: RunSummary[] }
  | { type: 'persona'; n: number }
  | { type: 'day_check'; visible: boolean }
  | { type: 'forgotten_check'; items: InboxItem[] }
  | { type: 'idle_check'; visible: boolean }
  | { type: 'settings'; settings: Partial<SignalSettings> };

export interface Reduced {
  state: SignalState;
  signals: Signal[];
}

const NBSP = ' ';
const pad2 = (n: number): string => String(n).padStart(2, '0');

/** Jour civil local « AAAA-MM-JJ ». */
export function localDay(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/** Heure locale « 9 h 12 » (espaces insécables). */
export function clockLabel(ms: number): string {
  const d = new Date(ms);
  return `${d.getHours()}${NBSP}h${NBSP}${pad2(d.getMinutes())}`;
}

const RESUME: Array<[RunStatus, string, string]> = [
  ['OK', 'OK', 'OK'],
  ['PARTIEL', 'partiel', 'partiels'],
  ['INCONNU', 'inconnu', 'inconnus'],
  ['A_VALIDER', 'à valider', 'à valider'],
  ['A_REPONDRE', 'à répondre', 'à répondre'],
  ['ARRETE', 'arrêté', 'arrêtés'],
  ['TIMEOUT', 'délai dépassé', 'délais dépassés'],
  ['ECHEC', 'en échec', 'en échec'],
  ['PANNE', 'en panne', 'en panne'],
];

/** « 2 OK, 1 en panne » : du moins grave au plus grave, un statut absent n'apparaît pas. */
export function summarizeStatuses(statuses: readonly RunStatus[]): string {
  const parts: string[] = [];
  for (const [status, one, many] of RESUME) {
    const n = statuses.filter((s) => s === status).length;
    if (n > 0) parts.push(`${n} ${n > 1 ? many : one}`);
  }
  return parts.join(', ');
}

const runLabel = (run: RunSummary): string => run.label || run.actionId;

const emit = (name: SignalName, at: number, extra: Partial<Omit<Signal, 'name' | 'at'>> = {}): Signal => ({
  name,
  at,
  runId: extra.run?.id ?? null,
  run: null,
  runs: null,
  vars: {},
  ...extra,
});

const timeOf = (iso: string | null | undefined): number => (iso ? Date.parse(iso) : Number.NaN);

export function createSignalState(now: number, init: { lastDay?: string | null; settings?: Partial<SignalSettings> } = {}): SignalState {
  return {
    seen: new Map(),
    inboxTotal: null,
    link: { offlineSince: null, announced: false, lostAt: null },
    lastDay: init.lastDay ?? null,
    lastSignalAt: now,
    settings: { ...DEFAULT_SETTINGS, ...init.settings },
  };
}

/** Garde la table de mémoire bornée : on oublie d'abord les runs finis les plus anciens. */
function prune(seen: Map<string, SeenRun>): void {
  if (seen.size <= MAX_SEEN) return;
  const finals = [...seen.entries()].filter(([, run]) => run.status !== 'EN_COURS').sort((a, b) => a[1].createdAt - b[1].createdAt);
  for (const [id] of finals) {
    if (seen.size <= MAX_SEEN) break;
    seen.delete(id);
  }
}

const remember = (run: RunSummary): SeenRun => ({ status: run.status, createdAt: timeOf(run.createdAt) });

function finished(run: RunSummary, now: number): Signal {
  return emit('run_fini', now, {
    run,
    vars: {
      action: runLabel(run),
      statut: run.status,
      statut_libelle: statusLabel(run.status),
      duree: run.durationMs,
      cout: run.costUsd,
      cause: run.cause,
      n_propositions: null,
      // Phrase de l'agent (ADR-0048) : absente sans résumé, les répliques à {resume} sont alors écartées.
      ...(run.resume ? { resume: run.resume } : {}),
    },
  });
}

/**
 * Cœur du module : une entrée, l'état précédent, l'instant → l'état suivant et les signaux.
 * Ne touche à rien d'extérieur ; l'état renvoyé n'est jamais l'ancien objet modifié.
 */
export function reduce(prev: SignalState, input: SignalInput, now: number): Reduced {
  const signals: Signal[] = [];
  let state = prev;
  const patch = (changes: Partial<SignalState>): void => {
    state = { ...state, ...changes };
  };

  switch (input.type) {
    case 'seed': {
      const seen = new Map(state.seen);
      for (const run of input.runs) {
        const known = seen.get(run.id);
        if (!known || (known.status === 'EN_COURS' && run.status !== 'EN_COURS')) seen.set(run.id, remember(run));
      }
      prune(seen);
      patch({ seen });
      break;
    }

    case 'run': {
      const { run } = input;
      const known = state.seen.get(run.id);
      if (!known) {
        // Id inconnu : un run lancé à l'instant, ou un run si court qu'on n'a vu que sa fin.
        if (run.status === 'EN_COURS') {
          if (now - timeOf(run.createdAt) < RECENT_MS) signals.push(emit('run_lance', now, { run, vars: { action: runLabel(run) } }));
        } else if (now - timeOf(run.endedAt) < RECENT_MS && !run.autoRead) {
          signals.push(finished(run, now));
        }
      } else if (known.status === 'EN_COURS' && run.status !== 'EN_COURS' && !run.autoRead) {
        // Lu d'office (ADR-0061) : ni toast, ni son, ni réplique d'iZy.
        signals.push(finished(run, now));
      }
      // Même statut, ou mise à jour d'un run déjà final (marque de lecture) : rien. On ne revient jamais en arrière.
      if (!known || known.status === 'EN_COURS') {
        const seen = new Map(state.seen);
        seen.set(run.id, remember(run));
        prune(seen);
        patch({ seen });
      }
      break;
    }

    case 'removed': {
      if (state.seen.has(input.id)) {
        const seen = new Map(state.seen);
        seen.delete(input.id);
        patch({ seen });
      }
      break;
    }

    case 'inbox': {
      const before = state.inboxTotal;
      if (input.items) {
        // Les CR déjà dans la boîte sont connus : une mise à jour de leur marque de lecture ne rejoue rien.
        const seen = new Map(state.seen);
        for (const item of input.items) if (!seen.has(item.id)) seen.set(item.id, remember(item));
        prune(seen);
        patch({ seen });
      }
      patch({ inboxTotal: input.total });
      if (before !== null && before > 0 && input.total === 0) signals.push(emit('inbox_zero', now));
      break;
    }

    case 'link': {
      const link = { ...state.link };
      if (input.link === 'offline') {
        link.offlineSince ??= now;
        link.lostAt ??= now;
      } else if (input.link === 'paused') {
        link.lostAt ??= now;
        link.offlineSince = null;
      } else if (input.link === 'open') {
        if (link.announced) signals.push(emit('lien_retabli', now));
        link.announced = false;
        link.offlineSince = null;
      }
      patch({ link });
      break;
    }

    case 'link_tick': {
      const { offlineSince, announced } = state.link;
      if (offlineSince !== null && !announced && now - offlineSince >= LINK_CUT_MS) {
        patch({ link: { ...state.link, announced: true } });
        signals.push(emit('lien_coupe', now));
      }
      break;
    }

    case 'catchup': {
      const lostAt = state.link.lostAt;
      const seen = new Map(state.seen);
      const done: RunSummary[] = [];
      for (const run of input.runs) {
        const known = seen.get(run.id);
        if (run.status !== 'EN_COURS') {
          const endedAt = timeOf(run.endedAt);
          const meanwhile = known ? known.status === 'EN_COURS' : lostAt !== null && endedAt >= lostAt;
          if (meanwhile && !run.autoRead) done.push(run);
        }
        if (!known || known.status === 'EN_COURS') seen.set(run.id, remember(run));
      }
      prune(seen);
      patch({ seen, link: { ...state.link, lostAt: null } });
      if (done.length > 0) {
        done.sort((a, b) => timeOf(a.endedAt) - timeOf(b.endedAt));
        signals.push(emit('rattrapage', now, { runs: done, vars: { n: done.length, resume: summarizeStatuses(done.map((r) => r.status)) } }));
      }
      break;
    }

    case 'persona':
      signals.push(emit('persona_rechargee', now, { vars: { n: input.n } }));
      break;

    case 'day_check': {
      const today = localDay(now);
      if (input.visible && state.inboxTotal !== null && state.lastDay !== today) {
        patch({ lastDay: today });
        signals.push(emit('debut_journee', now, { vars: { heure: clockLabel(now), n_cr: state.inboxTotal } }));
      }
      break;
    }

    case 'forgotten_check': {
      const limit = state.settings.oubliJours * DAY_MS;
      let oldest: InboxItem | null = null;
      for (const item of input.items) {
        if (item.readAt !== null || item.status === 'EN_COURS') continue;
        const ended = timeOf(item.endedAt);
        if (Number.isNaN(ended) || now - ended <= limit) continue;
        if (!oldest || ended < timeOf(oldest.endedAt)) oldest = item;
      }
      if (oldest) {
        const jours = Math.floor((now - timeOf(oldest.endedAt)) / DAY_MS);
        signals.push(emit('cr_oublie', now, { run: oldest, vars: { action: runLabel(oldest), jours } }));
      }
      break;
    }

    case 'idle_check': {
      const running = [...state.seen.values()].some((run) => run.status === 'EN_COURS');
      const quiet = now - state.lastSignalAt >= state.settings.inactiviteMinutes * 60_000;
      if (input.visible && !running && state.inboxTotal === 0 && quiet) signals.push(emit('inactivite', now));
      break;
    }

    case 'settings':
      patch({ settings: { ...state.settings, ...input.settings } });
      break;
  }

  if (signals.length > 0) patch({ lastSignalAt: now });
  return { state, signals };
}

/** Variables mises en forme pour les répliques ; `null` : variable sans valeur (la réplique qui l'utilise est écartée). */
export function formatVars(signal: Signal): Record<string, string | null> {
  const { vars } = signal;
  const out: Record<string, string | null> = {};
  if (vars.action !== undefined) out.action = vars.action;
  if (vars.statut !== undefined) out.statut = vars.statut;
  if (vars.statut_libelle !== undefined) out.statut_libelle = vars.statut_libelle;
  if (vars.duree !== undefined) out.duree = vars.duree === null ? null : formatDuration(vars.duree);
  if (vars.cout !== undefined) out.cout = formatCost(vars.cout);
  if (vars.cause !== undefined) out.cause = vars.cause && vars.cause.trim() !== '' ? vars.cause : null;
  if (vars.n_propositions !== undefined) out.n_propositions = vars.n_propositions === null ? null : plural(vars.n_propositions, 'proposition', 'propositions');
  if (vars.n !== undefined) out.n = String(vars.n);
  if (vars.resume !== undefined) out.resume = vars.resume;
  if (vars.heure !== undefined) out.heure = vars.heure;
  if (vars.n_cr !== undefined) out.n_cr = plural(vars.n_cr, 'CR', 'CR');
  if (vars.jours !== undefined) out.jours = String(vars.jours);
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Branchement

export const DAY_KEY = 'agenticos:izy:jour';
const SEED_LIMIT = 200;
const IDLE_EVERY_S = 60;
const FORGOTTEN_EVERY_S = 3600;
/** Un arrêt plus long que ça (aucun abonné) déclenche un rattrapage au redémarrage. */
const RESTART_GRACE_MS = 2000;
const MAX_BUFFER = 200;

export interface RuntimeDeps {
  now(): number;
  subscribeBus(listener: (event: BusEvent) => void): () => void;
  getLink(): LinkState;
  subscribeLink(listener: () => void): () => void;
  fetchRuns(filters: { status?: RunStatus[]; from?: string; limit?: number }): Promise<{ items: RunSummary[] }>;
  visible(): boolean;
  onVisible(listener: () => void): () => void;
  storage: { getItem(key: string): string | null; setItem(key: string, value: string): void } | null;
  setInterval(callback: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
  /** Journal des signaux (console en développement). */
  log?: (signal: Signal) => void;
}

export interface SignalRuntime {
  subscribe(listener: (signal: Signal) => void): () => void;
  pushInbox(data: { total: number; items?: InboxItem[] }): void;
  notifyPersonaReloaded(n: number): void;
  setSettings(settings: Partial<SignalSettings>): void;
  /** État courant (tests). */
  snapshot(): SignalState;
}

export function createSignalRuntime(deps: RuntimeDeps): SignalRuntime {
  const listeners = new Set<(signal: Signal) => void>();
  let state = createSignalState(deps.now(), { lastDay: readDay() });
  let lastItems: InboxItem[] = [];
  let started = false;
  let stoppedAt: number | null = null;
  let seeded = false;
  let seeding = false;
  let catching = false;
  let buffer: SignalInput[] | null = null;
  let cleanup: Array<() => void> = [];
  let ticker: unknown;
  let seconds = 0;

  function readDay(): string | null {
    try {
      return deps.storage?.getItem(DAY_KEY) ?? null;
    } catch {
      return null;
    }
  }

  function dispatch(input: SignalInput): void {
    const result = reduce(state, input, deps.now());
    const dayChanged = result.state.lastDay !== state.lastDay;
    state = result.state;
    if (dayChanged && state.lastDay) {
      try {
        deps.storage?.setItem(DAY_KEY, state.lastDay);
      } catch {
        // Le jour ne sera pas retenu au prochain chargement : au pire un second « bonjour » ce jour-là.
      }
    }
    for (const signal of result.signals) {
      deps.log?.(signal);
      for (const listener of [...listeners]) {
        try {
          listener(signal);
        } catch (err) {
          console.error('abonné des signaux en erreur', err);
        }
      }
    }
  }

  /** Les événements arrivés avant la photo initiale attendent : sinon un run déjà EN_COURS serait pris pour un nouveau. */
  function feed(input: SignalInput): void {
    if (buffer) {
      if (buffer.length < MAX_BUFFER) buffer.push(input);
      return;
    }
    dispatch(input);
  }

  function flush(): void {
    const queued = buffer ?? [];
    buffer = null;
    for (const input of queued) dispatch(input);
  }

  async function seed(): Promise<void> {
    if (seeding || seeded) return;
    seeding = true;
    try {
      const { items } = await deps.fetchRuns({ status: ['EN_COURS'], limit: SEED_LIMIT });
      dispatch({ type: 'seed', runs: items });
      seeded = true;
    } catch {
      // Serveur injoignable : le prochain `hello` réessaie.
    } finally {
      seeding = false;
      flush();
    }
  }

  async function catchUp(): Promise<void> {
    const lostAt = state.link.lostAt;
    if (lostAt === null || catching) return;
    catching = true;
    try {
      // `from` filtre sur la date de lancement : un run parti avant la coupure et fini pendant se cherche depuis son départ.
      let from = lostAt;
      for (const run of state.seen.values()) if (run.status === 'EN_COURS' && run.createdAt < from) from = run.createdAt;
      const { items } = await deps.fetchRuns({ from: new Date(from).toISOString(), limit: SEED_LIMIT });
      dispatch({ type: 'catchup', runs: items });
    } catch {
      // `lostAt` reste posé : le prochain `hello` réessaie.
    } finally {
      catching = false;
    }
  }

  function onBus(event: BusEvent): void {
    if (event.type === 'run') feed({ type: 'run', run: event.run });
    else if (event.type === 'removed') feed({ type: 'removed', id: event.id });
    else if (event.type === 'hello') {
      if (!seeded) void seed();
      void catchUp();
    }
  }

  function tick(): void {
    seconds += 1;
    dispatch({ type: 'link_tick' });
    if (seconds % IDLE_EVERY_S === 0) dispatch({ type: 'idle_check', visible: deps.visible() });
    if (seconds % FORGOTTEN_EVERY_S === 0) dispatch({ type: 'forgotten_check', items: lastItems });
  }

  function start(): void {
    started = true;
    seeded = false;
    buffer = [];
    if (stoppedAt !== null && deps.now() - stoppedAt > RESTART_GRACE_MS) {
      state = { ...state, link: { ...state.link, lostAt: state.link.lostAt ?? stoppedAt } };
    }
    stoppedAt = null;
    let lastLink = deps.getLink();
    dispatch({ type: 'link', link: lastLink });
    cleanup = [
      deps.subscribeBus(onBus),
      deps.subscribeLink(() => {
        const link = deps.getLink();
        if (link === lastLink) return;
        lastLink = link;
        dispatch({ type: 'link', link });
      }),
      deps.onVisible(() => {
        if (deps.visible()) dispatch({ type: 'day_check', visible: true });
      }),
    ];
    ticker = deps.setInterval(tick, 1000);
    void seed().then(() => {
      if (state.link.lostAt !== null && lastLink === 'open') void catchUp();
    });
  }

  function stop(): void {
    started = false;
    stoppedAt = deps.now();
    for (const undo of cleanup) undo();
    cleanup = [];
    deps.clearInterval(ticker);
    buffer = null;
  }

  return {
    subscribe(listener) {
      listeners.add(listener);
      if (!started) start();
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0 && started) stop();
      };
    },
    pushInbox(data) {
      const first = state.inboxTotal === null;
      dispatch({ type: 'inbox', total: data.total, items: data.items });
      if (data.items) lastItems = data.items;
      dispatch({ type: 'day_check', visible: deps.visible() });
      if (first && data.items) dispatch({ type: 'forgotten_check', items: data.items });
    },
    notifyPersonaReloaded(n) {
      dispatch({ type: 'persona', n });
    },
    setSettings(settings) {
      dispatch({ type: 'settings', settings });
    },
    snapshot: () => state,
  };
}

function isDev(): boolean {
  // Lecture typée à la main : le front ne charge pas les types `vite/client`. Nul sous Node (tests).
  return (import.meta as { env?: { DEV?: boolean } }).env?.DEV === true;
}

function browserStorage(): RuntimeDeps['storage'] {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

let shared: SignalRuntime | null = null;
const runtime = (): SignalRuntime =>
  (shared ??= createSignalRuntime({
    now: () => Date.now(),
    subscribeBus: subscribe,
    getLink: getLinkState,
    subscribeLink: subscribeLinkState,
    fetchRuns: (filters) => fetchRuns(filters),
    visible: () => document.visibilityState === 'visible',
    onVisible: (listener) => {
      document.addEventListener('visibilitychange', listener);
      return () => document.removeEventListener('visibilitychange', listener);
    },
    storage: browserStorage(),
    setInterval: (callback, ms) => setInterval(callback, ms),
    clearInterval: (handle) => clearInterval(handle as ReturnType<typeof setInterval>),
    log: isDev() ? (signal) => console.debug('[signal]', signal.name, signal.runId ?? '', signal.vars) : undefined,
  }));

export const subscribeSignals = (listener: (signal: Signal) => void): (() => void) => runtime().subscribe(listener);
export const pushInbox = (data: { total: number; items?: InboxItem[] }): void => runtime().pushInbox(data);
export const notifyPersonaReloaded = (n: number): void => runtime().notifyPersonaReloaded(n);
export const setSignalSettings = (settings: Partial<SignalSettings>): void => runtime().setSettings(settings);
