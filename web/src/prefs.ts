// Préférences du navigateur (M4, décision D7) : son, volume, niveau des bulles d'iZy, tenue de saison, avatar d'iZy, dernière ouverture de la Boîte.
//
// C'est un réglage de ce navigateur, pas un état du système : `localStorage`, aucun fichier, aucune route
// (les fichiers restent la vérité des runs, ADR-0003). Clé `agenticos:prefs:v1` :
//   { "son": { "actif": false, "volume": 0.25 }, "bulles": "toutes", "saison": true, "avatar": "robot" }
// Son coupé par défaut (décision d'Arnaud du 20 novembre 2026, note datée d'ADR-0016) : il s'active par la barre
// haute ou la palette.
// `saison` (#82, ADR-0035) : la « Tenue de Noël » (bonnet, guirlande, neige, répliques de saison), active par défaut ;
// l'interrupteur ne se montre qu'en décembre, la valeur stockée est gardée le reste de l'année. Un JSON d'avant #82
// (sans `saison`) donne `true` sans perdre `son` ni `bulles`.
// `avatar` (#83, ADR-0049) : l'apparence d'iZy, une clé de `izy/avatar.ts`. Absente (JSON d'avant #83), inconnue ou au
// mauvais type : le robot, sans perdre les autres champs.
// La clé `agenticos:boite:ouverture` porte l'horodatage (ms) du dernier passage dans la Boîte (lampe « nouveau
// depuis votre dernier passage », D14) : hors des préférences, pour ne pas les réécrire à chaque visite.
//
// Lecture défensive : JSON corrompu, champ au mauvais type, `localStorage` absent ou qui lève (navigation privée,
// données bloquées) donnent les valeurs par défaut ; l'écriture qui échoue garde la valeur en mémoire pour la
// session. Les autres onglets sont suivis par l'événement `storage`.
//
// Exports (contrat des lots B, E, F, G, H) :
//   DEFAULT_PREFS, PREFS_KEY, VISIT_KEY, VOLUME_STEP, BUBBLE_LEVELS, parsePrefs(raw), clampVolume(v),
//   createPrefsStore(options?)  — magasin injectable (tests) : { get, set, subscribe, getVisit, touchVisit, dispose }
//   getPrefs()                  — instantané ; même objet tant que rien ne change (useSyncExternalStore)
//   subscribePrefs(listener)    — renvoie le désabonnement ; `useSyncExternalStore(subscribePrefs, getPrefs)`
//   setPrefs(patch)             — fusion partielle ; setSound(actif), setVolume(v), setBubbles(niveau), setSeason(saison), setAvatar(avatar)
//   getInboxVisit() / touchInboxVisit(now?)  — dernière ouverture de la Boîte (ms) ou null

import { DEFAULT_AVATAR, isAvatarId } from './izy/avatar.ts';
import type { AvatarId } from './izy/avatar.ts';

export type BubbleLevel = 'toutes' | 'importantes' | 'aucune';

export interface Prefs {
  son: { actif: boolean; volume: number };
  bulles: BubbleLevel;
  saison: boolean;
  avatar: AvatarId;
}

export type PrefsPatch = { son?: Partial<Prefs['son']>; bulles?: BubbleLevel; saison?: boolean; avatar?: AvatarId };

/** Ce que le magasin utilise de `localStorage` ; un faux le remplace dans les tests. */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** Ce que le magasin utilise de `window` pour suivre les autres onglets. */
export interface StorageEventTarget {
  addEventListener(type: 'storage', listener: (event: { key: string | null }) => void): void;
  removeEventListener(type: 'storage', listener: (event: { key: string | null }) => void): void;
}

export const PREFS_KEY = 'agenticos:prefs:v1';
export const VISIT_KEY = 'agenticos:boite:ouverture';
export const VOLUME_STEP = 0.05;
export const BUBBLE_LEVELS: readonly BubbleLevel[] = ['toutes', 'importantes', 'aucune'];

export const DEFAULT_PREFS: Prefs = Object.freeze({
  son: Object.freeze({ actif: false, volume: 0.25 }),
  bulles: 'toutes',
  saison: true,
  avatar: DEFAULT_AVATAR,
}) as Prefs;

/** Volume borné à 0..1 et arrondi au pas de 0,05 ; une valeur illisible vaut le défaut. */
export function clampVolume(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_PREFS.son.volume;
  const stepped = Math.round(Math.min(1, Math.max(0, value)) / VOLUME_STEP) * VOLUME_STEP;
  return Math.round(stepped * 100) / 100;
}

const isBubbleLevel = (value: unknown): value is BubbleLevel => BUBBLE_LEVELS.includes(value as BubbleLevel);

/** Texte stocké → préférences complètes. Chaque champ invalide retombe sur son défaut, les autres sont gardés. */
export function parsePrefs(raw: string | null | undefined): Prefs {
  if (!raw) return DEFAULT_PREFS;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return DEFAULT_PREFS;
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return DEFAULT_PREFS;
  const record = data as { son?: unknown; bulles?: unknown; saison?: unknown; avatar?: unknown };
  const son = record.son && typeof record.son === 'object' && !Array.isArray(record.son) ? (record.son as { actif?: unknown; volume?: unknown }) : {};
  return {
    son: {
      actif: typeof son.actif === 'boolean' ? son.actif : DEFAULT_PREFS.son.actif,
      volume: son.volume === undefined ? DEFAULT_PREFS.son.volume : clampVolume(son.volume),
    },
    bulles: isBubbleLevel(record.bulles) ? record.bulles : DEFAULT_PREFS.bulles,
    saison: typeof record.saison === 'boolean' ? record.saison : DEFAULT_PREFS.saison,
    avatar: isAvatarId(record.avatar) ? record.avatar : DEFAULT_PREFS.avatar,
  };
}

const sameValue = (a: Prefs, b: Prefs): boolean =>
  a.son.actif === b.son.actif && a.son.volume === b.son.volume && a.bulles === b.bulles && a.saison === b.saison && a.avatar === b.avatar;

export interface PrefsStore {
  /** Instantané ; le même objet tant que les valeurs ne changent pas. */
  get(): Prefs;
  /** Fusionne un changement partiel, l'écrit et prévient les abonnés (seulement si une valeur change). */
  set(patch: PrefsPatch): void;
  subscribe(listener: () => void): () => void;
  /** Dernière ouverture de la Boîte (ms), null si jamais ou illisible. */
  getVisit(): number | null;
  touchVisit(now?: number): void;
  /** Retire l'écoute de `storage` (tests). */
  dispose(): void;
}

export interface PrefsStoreOptions {
  /** `null` : pas de stockage (tout reste en mémoire). Défaut : `localStorage` s'il est lisible. */
  storage?: StorageLike | null;
  /** Source des événements `storage`. Défaut : `window`. */
  target?: StorageEventTarget | null;
}

function browserStorage(): StorageLike | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function browserTarget(): StorageEventTarget | null {
  const target = globalThis as unknown as Partial<StorageEventTarget>;
  return typeof target.addEventListener === 'function' ? (target as StorageEventTarget) : null;
}

export function createPrefsStore(options: PrefsStoreOptions = {}): PrefsStore {
  const storage = options.storage === undefined ? browserStorage() : options.storage;
  const target = options.target === undefined ? browserTarget() : options.target;
  const listeners = new Set<() => void>();
  let visitFallback: number | null = null;

  const read = (): Prefs => {
    try {
      return parsePrefs(storage?.getItem(PREFS_KEY));
    } catch {
      return DEFAULT_PREFS;
    }
  };
  let current = read();

  const notify = (): void => {
    for (const listener of [...listeners]) {
      try {
        listener();
      } catch (err) {
        console.error('abonné des préférences en erreur', err);
      }
    }
  };

  const onStorage = (event: { key: string | null }): void => {
    // `key` nul : le stockage entier a été vidé.
    if (event.key !== null && event.key !== PREFS_KEY) return;
    const next = read();
    if (sameValue(next, current)) return;
    current = next;
    notify();
  };
  target?.addEventListener('storage', onStorage);

  return {
    get: () => current,
    set(patch) {
      const next: Prefs = {
        son: {
          actif: typeof patch.son?.actif === 'boolean' ? patch.son.actif : current.son.actif,
          volume: patch.son?.volume === undefined ? current.son.volume : clampVolume(patch.son.volume),
        },
        bulles: isBubbleLevel(patch.bulles) ? patch.bulles : current.bulles,
        saison: typeof patch.saison === 'boolean' ? patch.saison : current.saison,
        avatar: isAvatarId(patch.avatar) ? patch.avatar : current.avatar,
      };
      if (sameValue(next, current)) return;
      current = next;
      try {
        storage?.setItem(PREFS_KEY, JSON.stringify(next));
      } catch {
        // Quota ou stockage bloqué : la préférence tient pour cette session.
      }
      notify();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getVisit() {
      try {
        const raw = storage?.getItem(VISIT_KEY);
        if (raw) {
          const value = Number(raw);
          if (Number.isFinite(value) && value > 0) return value;
        }
      } catch {
        // Retombe sur la valeur de la session.
      }
      return visitFallback;
    },
    touchVisit(now = Date.now()) {
      visitFallback = now;
      try {
        storage?.setItem(VISIT_KEY, String(now));
      } catch {
        // Idem : valeur de session seulement.
      }
    },
    dispose() {
      target?.removeEventListener('storage', onStorage);
      listeners.clear();
    },
  };
}

// Magasin du navigateur, créé à la première utilisation (jamais à l'import : les tests n'ont ni window ni localStorage).
let shared: PrefsStore | null = null;
const store = (): PrefsStore => (shared ??= createPrefsStore());

export const getPrefs = (): Prefs => store().get();
export const subscribePrefs = (listener: () => void): (() => void) => store().subscribe(listener);
export const setPrefs = (patch: PrefsPatch): void => store().set(patch);
export const setSound = (actif: boolean): void => store().set({ son: { actif } });
export const setVolume = (volume: number): void => store().set({ son: { volume } });
export const setBubbles = (bulles: BubbleLevel): void => store().set({ bulles });
export const setSeason = (saison: boolean): void => store().set({ saison });
export const setAvatar = (avatar: AvatarId): void => store().set({ avatar });
export const getInboxVisit = (): number | null => store().getVisit();
export const touchInboxVisit = (now?: number): void => store().touchVisit(now);
