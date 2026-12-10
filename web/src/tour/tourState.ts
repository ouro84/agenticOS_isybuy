// Tour guidé du premier lancement (#226, D522, D523, D526, D527) : ce que le navigateur sait du tour, et le tour en cours.
//
// Une clé de `localStorage`, `izy-os:tour:v1` : { "statut": "nouveau" | "vu" | "refuse", "plusTard": 0..3 }. C'est un état de
// ce navigateur, comme les préférences (D7) : aucune route, aucun fichier (ADR-0003). Une valeur illisible vaut « jamais
// proposé » ; tout navigateur sans la clé voit la proposition, qu'il ait servi ou non (D526).
//
// La proposition, dans la bulle de l'Accueil : « Visiter » lance le tour ; « Plus tard » la retire jusqu'au prochain
// chargement de la page, trois fois au plus ; « Non merci » la retire pour de bon. Le tour fini, passé ou quitté par
// `Échap` vaut « vu » (D527). Le tour se rejoue toujours à la demande (palette, menu d'iZy), quel que soit le statut.
//
// `notice` : « fin » quand la proposition ne reviendra plus (refus, troisième « Plus tard », tour fini ou passé) ; la bulle
// dit alors où retrouver le tour. En mémoire seulement : il ne survit pas au rechargement.
import { useSyncExternalStore } from 'react';
import type { StorageLike } from '../prefs.ts';

export type TourStatus = 'nouveau' | 'vu' | 'refuse';

export interface TourMemory {
  statut: TourStatus;
  plusTard: number;
}

export interface TourView {
  /** La bulle de l'Accueil propose le tour. */
  propose: boolean;
  running: boolean;
  /** Arrêt affiché, de 0 au dernier. */
  step: number;
  notice: 'fin' | null;
}

export const TOUR_KEY = 'izy-os:tour:v1';
export const MAX_LATER = 3;
export const DEFAULT_TOUR: TourMemory = Object.freeze({ statut: 'nouveau', plusTard: 0 }) as TourMemory;

const STATUSES: readonly TourStatus[] = ['nouveau', 'vu', 'refuse'];

export function parseTour(raw: string | null | undefined): TourMemory {
  if (!raw) return DEFAULT_TOUR;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return DEFAULT_TOUR;
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return DEFAULT_TOUR;
  const record = data as { statut?: unknown; plusTard?: unknown };
  if (!STATUSES.includes(record.statut as TourStatus)) return DEFAULT_TOUR;
  const later = typeof record.plusTard === 'number' && Number.isFinite(record.plusTard) ? Math.trunc(record.plusTard) : 0;
  return { statut: record.statut as TourStatus, plusTard: Math.min(MAX_LATER, Math.max(0, later)) };
}

const proposable = (memory: TourMemory): boolean => memory.statut === 'nouveau' && memory.plusTard < MAX_LATER;

export interface TourStore {
  get(): TourView;
  subscribe(listener: () => void): () => void;
  start(): void;
  next(): void;
  previous(): void;
  goTo(step: number): void;
  /** Quitter en cours de route (« Passer le tour », `Échap`, retour arrière du navigateur) : vaut « vu ». */
  skip(): void;
  later(): void;
  decline(): void;
  clearNotice(): void;
}

export interface TourStoreOptions {
  /** `null` : rien n'est gardé. Défaut : `localStorage` s'il est lisible. */
  storage?: StorageLike | null;
  /** Nombre d'arrêts. Défaut : neuf (D520). */
  steps?: number;
}

function browserStorage(): StorageLike | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export function createTourStore(options: TourStoreOptions = {}): TourStore {
  const storage = options.storage === undefined ? browserStorage() : options.storage;
  const last = Math.max(0, (options.steps ?? 9) - 1);
  const listeners = new Set<() => void>();

  let memory: TourMemory;
  try {
    memory = parseTour(storage?.getItem(TOUR_KEY));
  } catch {
    memory = DEFAULT_TOUR;
  }
  // « Plus tard » ne vaut que pour ce chargement : la page suivante relit la clé.
  let deferred = false;
  let view: TourView = { propose: proposable(memory), running: false, step: 0, notice: null };

  const write = (next: TourMemory): void => {
    memory = next;
    try {
      storage?.setItem(TOUR_KEY, JSON.stringify(next));
    } catch {
      // Stockage bloqué : l'état tient pour ce chargement.
    }
  };

  const update = (patch: Partial<TourView>): void => {
    const next: TourView = { ...view, ...patch };
    next.propose = !next.running && !deferred && proposable(memory);
    if (next.propose === view.propose && next.running === view.running && next.step === view.step && next.notice === view.notice) return;
    view = next;
    for (const listener of [...listeners]) {
      try {
        listener();
      } catch (err) {
        console.error('abonné du tour en erreur', err);
      }
    }
  };

  const finish = (): void => {
    write({ statut: 'vu', plusTard: memory.plusTard });
    update({ running: false, step: 0, notice: 'fin' });
  };

  return {
    get: () => view,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    start: () => update({ running: true, step: 0, notice: null }),
    next: () => {
      if (!view.running) return;
      if (view.step >= last) finish();
      else update({ step: view.step + 1 });
    },
    previous: () => {
      if (view.running) update({ step: Math.max(0, view.step - 1) });
    },
    goTo: (step) => {
      if (view.running) update({ step: Math.min(last, Math.max(0, Math.trunc(step))) });
    },
    skip: () => {
      if (view.running) finish();
    },
    later: () => {
      const plusTard = Math.min(MAX_LATER, memory.plusTard + 1);
      write({ statut: memory.statut, plusTard });
      deferred = true;
      update({ notice: plusTard >= MAX_LATER ? 'fin' : null });
    },
    decline: () => {
      write({ statut: 'refuse', plusTard: memory.plusTard });
      update({ notice: 'fin' });
    },
    clearNotice: () => update({ notice: null }),
  };
}

// Magasin du navigateur, créé à la première utilisation (jamais à l'import : les tests n'ont pas de localStorage).
let shared: TourStore | null = null;
export const tourStore = (): TourStore => (shared ??= createTourStore());

const subscribeTour = (listener: () => void): (() => void) => tourStore().subscribe(listener);
const getTour = (): TourView => tourStore().get();
const SERVER_VIEW: TourView = { propose: false, running: false, step: 0, notice: null };

export const useTour = (): TourView => useSyncExternalStore(subscribeTour, getTour, () => SERVER_VIEW);
export const startTour = (): void => tourStore().start();
