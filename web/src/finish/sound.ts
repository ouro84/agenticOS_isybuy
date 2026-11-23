// Son de fin de run (M4, lot H1) : une « sonnette de comptoir » synthétisée par Web Audio, aucun fichier audio
// (la CSP reste intacte, rien à fournir). Un motif par famille de statut final (section 2 du plan M4).
//
// Règles tenues ici :
//   - rien ne joue avant le premier geste de l'utilisateur dans l'onglet (politique d'autoplay) : le contexte audio
//     naît au premier `pointerdown` ou `keydown` ; `isSoundUnlocked()` dit où on en est (le menu d'iZy affiche
//     « en attente d'un clic dans la page » tant que c'est faux) ;
//   - préférences lues dans `prefs.ts` au moment de jouer : son coupé ou volume 0, silence ; gain maître = volume ;
//   - plusieurs fins qui se touchent : un seul son, celui du statut le plus grave. Les fins arrivées dans une même
//     fenêtre de 1,5 s sont réunies (`COALESCE_MS`) ; au-delà, un son par fenêtre, au plus un toutes les 2 s ;
//   - plusieurs onglets : un seul joue. Verrou Web Locks `agenticos:son:<id du run le plus grave>` pris sans attendre
//     (`ifAvailable`) et gardé 3 s : l'onglet qui ne l'obtient pas se tait. Choix de Web Locks plutôt que
//     `BroadcastChannel` ou `localStorage` : le verrou est atomique entre onglets (pas de course « lire puis
//     écrire »), libéré tout seul si l'onglet meurt, et le plan le prescrit. Sans `navigator.locks`, l'onglet joue
//     (un seul onglet suppose). Une course reste possible si deux onglets ne réunissent pas les mêmes fins dans la
//     fenêtre (le verrou porte sur le run le plus grave de chacun) : double tintement rare, jamais de silence.
//
// L'`AudioContext`, l'horloge, les préférences, le verrou et la cible des gestes sont injectables : tout est
// testable sans navigateur (`test/sound.test.ts`).
//
// Exports (contrat des lots F, G, H2) :
//   PATTERNS, patternFor(status), loudestStatus(statuses), FINISH_SEVERITY       données pures
//   playPattern(ctx, pattern, volume, at?)                                       joue un motif sur un contexte
//   createSoundEngine(deps?)                                                     moteur injectable
//   installSoundUnlock()                 à appeler au démarrage de l'app (écoute le premier geste)
//   isSoundUnlocked(), subscribeSoundUnlocked(listener)   `useSyncExternalStore(subscribeSoundUnlocked, isSoundUnlocked)`
//   notifyRunFinished(status, runId)     un run vient de finir : joue (ou réunit avec les voisins) le son du statut
//   testSound(status = 'OK')             « Tester le son » : joue tout de suite, hors verrou et cadence ; geste requis
import type { RunStatus } from '../api.ts';
import { getPrefs } from '../prefs.ts';

export type BellKind = 'bell' | 'dull';

export interface NoteSpec {
  /** Fréquence en Hz. */
  freq: number;
  /** Départ de la note après le début du motif, en secondes. */
  at: number;
  kind: BellKind;
  /** Durée de la décroissance, en secondes. */
  decay: number;
}

export interface Pattern {
  notes: readonly NoteSpec[];
}

export const MI6 = 1318.5;
export const DO6 = 1046.5;
export const MI5 = 659.3;
export const DO5 = 523.3;
/** Partiel inharmonique d'une cloche. */
export const BELL_PARTIAL = 2.76;
export const BELL_ATTACK_S = 0.005;
export const BELL_DECAY_S = 1.4;
export const BELL_SHORT_DECAY_S = 0.9;
export const DULL_DECAY_S = 0.6;
export const DULL_CUTOFF_HZ = 1800;
export const SILENT_FLOOR = 0.0001;
/** Écart des deux tintements de A_VALIDER. */
export const DOUBLE_GAP_S = 0.18;
/** Écart des deux notes descendantes de PANNE. */
export const FALL_GAP_S = 0.22;

const ding = (freq: number, at: number, decay = BELL_DECAY_S): NoteSpec => ({ freq, at, kind: 'bell', decay });
const thud = (freq: number, at: number): NoteSpec => ({ freq, at, kind: 'dull', decay: DULL_DECAY_S });

const FAILURE: Pattern = { notes: [thud(MI5, 0), thud(DO5, FALL_GAP_S)] };
const SHORT: Pattern = { notes: [ding(DO6, 0, BELL_SHORT_DECAY_S)] };

const ATTENTION: Pattern = { notes: [ding(MI6, 0), ding(MI6, DOUBLE_GAP_S)] };

/** Statut final → motif ; null : aucun son (ARRETE est le geste d'Arnaud, EN_COURS n'est pas une fin). */
export const PATTERNS: Readonly<Record<RunStatus, Pattern | null>> = {
  OK: { notes: [ding(MI6, 0)] },
  PARTIEL: SHORT,
  A_VALIDER: ATTENTION,
  A_REPONDRE: ATTENTION,
  INCONNU: SHORT,
  PANNE: FAILURE,
  ECHEC: FAILURE,
  TIMEOUT: FAILURE,
  ARRETE: null,
  EN_COURS: null,
};

export const patternFor = (status: RunStatus): Pattern | null => PATTERNS[status] ?? null;

/** Du plus grave au moins grave : le son d'un lot de fins est celui du premier statut présent. */
export const FINISH_SEVERITY: readonly RunStatus[] = ['PANNE', 'ECHEC', 'TIMEOUT', 'A_VALIDER', 'A_REPONDRE', 'PARTIEL', 'INCONNU', 'OK'];

/** Le statut le plus grave parmi ceux qui sonnent ; null si aucun ne sonne (ARRETE seul, liste vide). */
export function loudestStatus(statuses: readonly RunStatus[]): RunStatus | null {
  for (const status of FINISH_SEVERITY) if (statuses.includes(status)) return status;
  return null;
}

// ---------------------------------------------------------------------------------------------------------------
// Web Audio : seulement ce qu'on utilise, pour qu'un faux suffise dans les tests.

export interface ParamLike {
  value: number;
  setValueAtTime(value: number, time: number): unknown;
  linearRampToValueAtTime(value: number, time: number): unknown;
  exponentialRampToValueAtTime(value: number, time: number): unknown;
}

export interface NodeLike {
  connect(destination: unknown): unknown;
}

export interface OscillatorLike extends NodeLike {
  type: string;
  frequency: ParamLike;
  start(time: number): void;
  stop(time: number): void;
}

export interface GainLike extends NodeLike {
  gain: ParamLike;
}

export interface FilterLike extends NodeLike {
  type: string;
  frequency: ParamLike;
}

export interface AudioLike {
  readonly currentTime: number;
  readonly state: string;
  readonly destination: unknown;
  createOscillator(): OscillatorLike;
  createGain(): GainLike;
  createBiquadFilter(): FilterLike;
  resume(): Promise<void>;
}

/** Une note : sinus + partiel à 2,76 f au tiers (cloche), ou triangle filtré à 1 800 Hz (note sourde). */
function playNote(ctx: AudioLike, note: NoteSpec, out: NodeLike, when: number): void {
  const envelope = ctx.createGain();
  envelope.gain.setValueAtTime(SILENT_FLOOR, when);
  envelope.gain.linearRampToValueAtTime(1, when + BELL_ATTACK_S);
  envelope.gain.exponentialRampToValueAtTime(SILENT_FLOOR, when + note.decay);
  envelope.connect(out);
  const end = when + note.decay + 0.05;

  const voice = (type: string, freq: number, level: number, into: NodeLike): void => {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = freq;
    if (level === 1) {
      osc.connect(into);
    } else {
      const mix = ctx.createGain();
      mix.gain.value = level;
      osc.connect(mix);
      mix.connect(into);
    }
    osc.start(when);
    osc.stop(end);
  };

  if (note.kind === 'bell') {
    voice('sine', note.freq, 1, envelope);
    voice('sine', note.freq * BELL_PARTIAL, 1 / 3, envelope);
  } else {
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = DULL_CUTOFF_HZ;
    filter.connect(envelope);
    voice('triangle', note.freq, 1, filter);
  }
}

/** Joue un motif ; renvoie sa durée totale en secondes. `volume` est le gain maître (0 à 1). */
export function playPattern(ctx: AudioLike, pattern: Pattern, volume: number, at: number = ctx.currentTime): number {
  const master = ctx.createGain();
  master.gain.value = Math.min(1, Math.max(0, volume));
  master.connect(ctx.destination);
  let total = 0;
  for (const note of pattern.notes) {
    playNote(ctx, note, master, at + note.at);
    total = Math.max(total, note.at + note.decay);
  }
  return total;
}

// ---------------------------------------------------------------------------------------------------------------
// Moteur

export interface GestureTarget {
  addEventListener(type: string, listener: () => void, options?: unknown): void;
  removeEventListener(type: string, listener: () => void, options?: unknown): void;
}

export interface SoundDeps {
  /** Crée le contexte audio ; appelé au premier geste seulement. Défaut : `new AudioContext()`. */
  createContext?: () => AudioLike;
  prefs?: () => { son: { actif: boolean; volume: number } };
  now?: () => number;
  /** Prend le verrou du son d'un run ; faux si un autre onglet l'a. */
  claim?: (key: string) => Promise<boolean>;
  /** Où écouter le premier geste. Défaut : `document`. `null` : aucun (le test appelle `unlock()`). */
  gestureTarget?: GestureTarget | null;
  setTimer?: (callback: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

/** Fenêtre de réunion des fins proches : un seul son pour elles. */
export const COALESCE_MS = 1500;
/** Un son toutes les 2 s au plus. */
export const MIN_GAP_MS = 2000;
/** Durée de garde du verrou entre onglets. */
export const LOCK_HOLD_MS = 3000;
export const GESTURE_EVENTS = ['pointerdown', 'keydown'] as const;

export interface SoundEngine {
  isUnlocked(): boolean;
  subscribeUnlocked(listener: () => void): () => void;
  /** Écoute le premier geste (idempotent). */
  install(): void;
  /** Crée le contexte audio ; à appeler depuis un geste de l'utilisateur. Vrai si le son est débloqué. */
  unlock(): boolean;
  /** Une fin de run : réunie avec celles de la fenêtre, jouée à son échéance si les conditions tiennent. */
  notifyFinished(status: RunStatus, runId: string): void;
  /** Joue le motif du statut tout de suite (geste requis) ; vrai si joué. */
  test(status?: RunStatus): boolean;
  dispose(): void;
}

function realContext(): AudioLike {
  const Ctor = (globalThis as { AudioContext?: new () => AudioLike }).AudioContext;
  if (!Ctor) throw new Error('Web Audio indisponible');
  return new Ctor();
}

/** Verrou inter-onglets Web Locks ; sans lui, l'onglet joue. */
function realClaim(holdMs: number): (key: string) => Promise<boolean> {
  return (key) => {
    const locks = (globalThis as { navigator?: { locks?: LockManager } }).navigator?.locks;
    if (!locks) return Promise.resolve(true);
    return new Promise<boolean>((resolve) => {
      locks
        .request(key, { ifAvailable: true }, (lock) => {
          resolve(lock !== null);
          return lock === null ? undefined : new Promise<void>((release) => setTimeout(release, holdMs));
        })
        .catch(() => resolve(true));
    });
  };
}

export function createSoundEngine(deps: SoundDeps = {}): SoundEngine {
  const createContext = deps.createContext ?? realContext;
  const prefs = deps.prefs ?? getPrefs;
  const now = deps.now ?? Date.now;
  const claim = deps.claim ?? realClaim(LOCK_HOLD_MS);
  const setTimer = deps.setTimer ?? ((callback, ms) => setTimeout(callback, ms));
  const clearTimer = deps.clearTimer ?? ((handle) => clearTimeout(handle as ReturnType<typeof setTimeout>));
  const target = deps.gestureTarget === undefined ? ((globalThis as { document?: GestureTarget }).document ?? null) : deps.gestureTarget;

  const listeners = new Set<() => void>();
  let ctx: AudioLike | null = null;
  let installed = false;
  let lastPlayedAt = Number.NEGATIVE_INFINITY;
  let batch: Array<{ status: RunStatus; runId: string }> = [];
  let batchTimer: unknown;

  const onGesture = (): void => {
    unlock();
  };
  const removeGestureListeners = (): void => {
    if (!target) return;
    for (const name of GESTURE_EVENTS) target.removeEventListener(name, onGesture, { capture: true });
  };

  function unlock(): boolean {
    if (!ctx) {
      try {
        ctx = createContext();
      } catch {
        return false;
      }
      removeGestureListeners();
      installed = false;
      for (const listener of [...listeners]) listener();
    }
    if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
    return true;
  }

  function play(status: RunStatus, volume: number): boolean {
    const pattern = patternFor(status);
    if (!ctx || !pattern || volume <= 0) return false;
    if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
    playPattern(ctx, pattern, volume);
    lastPlayedAt = now();
    return true;
  }

  async function fire(): Promise<void> {
    const finished = batch;
    batch = [];
    batchTimer = undefined;
    const settings = prefs().son;
    if (!ctx || !settings.actif || settings.volume <= 0) return;
    const status = loudestStatus(finished.map((entry) => entry.status));
    if (status === null) return;
    if (now() - lastPlayedAt < MIN_GAP_MS) return;
    // Le run le plus grave porte le verrou ; à gravité égale, l'id le plus petit (même choix dans tous les onglets).
    const runId = finished
      .filter((entry) => entry.status === status)
      .map((entry) => entry.runId)
      .sort()[0]!;
    if (!(await claim(`agenticos:son:${runId}`))) return;
    // Les préférences ont pu changer pendant l'attente du verrou.
    const latest = prefs().son;
    if (latest.actif) play(status, latest.volume);
  }

  return {
    isUnlocked: () => ctx !== null,
    subscribeUnlocked(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    install() {
      if (installed || ctx || !target) return;
      installed = true;
      for (const name of GESTURE_EVENTS) target.addEventListener(name, onGesture, { capture: true });
    },
    unlock,
    notifyFinished(status, runId) {
      batch.push({ status, runId });
      if (batchTimer === undefined) batchTimer = setTimer(() => void fire(), COALESCE_MS);
    },
    test(status = 'OK') {
      // « Tester le son » est lui-même un geste : il débloque au besoin, et ignore le verrou et la cadence.
      if (!unlock()) return false;
      return play(status, prefs().son.volume);
    },
    dispose() {
      removeGestureListeners();
      installed = false;
      if (batchTimer !== undefined) clearTimer(batchTimer);
      batchTimer = undefined;
      batch = [];
      listeners.clear();
    },
  };
}

// Moteur du navigateur, créé à la première utilisation.
let shared: SoundEngine | null = null;
const engine = (): SoundEngine => (shared ??= createSoundEngine());

export const installSoundUnlock = (): void => engine().install();
export const isSoundUnlocked = (): boolean => engine().isUnlocked();
export const subscribeSoundUnlocked = (listener: () => void): (() => void) => engine().subscribeUnlocked(listener);
export const notifyRunFinished = (status: RunStatus, runId: string): void => {
  const sound = engine();
  sound.install();
  sound.notifyFinished(status, runId);
};
export const testSound = (status: RunStatus = 'OK'): boolean => engine().test(status);
