// Préférences d'affichage de Runs et de Lancer (ADR-0034 §4, ADR-0016) : `localStorage`, valeur brute (pas de
// JSON), distinctes de `prefs.ts`. Aucun filtre n'y vit : Runs s'ouvre non filtré, sauf URL.
//
//   agenticos:historique:vue:v1      "jour" | "action"      défaut "jour"
//   agenticos:actions:carte:v1       "ouvert" | "replie"    défaut "replie"
//   agenticos:actions:regarder:v1    "ouvert" | "replie"    défaut "ouvert"
//   agenticos:actions:planifiees:v1  "ouvert" | "replie"    défaut "replie"
//   agenticos:actions:maintenance:v1 "ouvert" | "replie"    défaut "replie"
//
// Lecture défensive : stockage absent, qui lève, ou valeur hors liste donnent le défaut. Une écriture qui échoue garde
// la valeur en mémoire pour la session (elle l'emporte alors sur ce que le stockage contient encore).
import { useCallback, useState } from 'react';
import type { StorageLike } from './prefs.ts';

export type ViewPrefKey =
  | 'agenticos:historique:vue:v1'
  | 'agenticos:actions:carte:v1'
  | 'agenticos:actions:regarder:v1'
  | 'agenticos:actions:planifiees:v1'
  | 'agenticos:actions:maintenance:v1';

function browserStorage(): StorageLike | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/** Valeurs dont l'écriture a échoué, par stockage (un faux de test ne fuit pas vers un autre) ; `null` : un seul jeu. */
const noStorage = new Map<string, string>();
const failedWrites = new WeakMap<object, Map<string, string>>();

function memoryOf(storage: StorageLike | null): Map<string, string> {
  if (!storage) return noStorage;
  let memory = failedWrites.get(storage);
  if (!memory) {
    memory = new Map();
    failedWrites.set(storage, memory);
  }
  return memory;
}

/** Valeur de la clé si elle fait partie de `allowed`, sinon `fallback`. `storage` : `null` = pas de stockage. */
export function readViewPref<T extends string>(
  key: ViewPrefKey,
  allowed: readonly T[],
  fallback: T,
  storage: StorageLike | null = browserStorage(),
): T {
  const accept = (value: unknown): value is T => typeof value === 'string' && (allowed as readonly string[]).includes(value);
  const kept = memoryOf(storage).get(key);
  if (accept(kept)) return kept;
  try {
    const raw = storage?.getItem(key);
    if (accept(raw)) return raw;
  } catch {
    // Retombe sur le défaut.
  }
  return fallback;
}

export function writeViewPref(key: ViewPrefKey, value: string, storage: StorageLike | null = browserStorage()): void {
  const memory = memoryOf(storage);
  try {
    if (!storage) throw new Error('pas de stockage');
    storage.setItem(key, value);
    memory.delete(key);
  } catch {
    memory.set(key, value);
  }
}

/** Préférence liée à un état React : lue une fois au montage, écrite à chaque changement. */
export function useViewPref<T extends string>(key: ViewPrefKey, allowed: readonly T[], fallback: T): [T, (value: T) => void] {
  const [value, setValue] = useState<T>(() => readViewPref(key, allowed, fallback));
  const update = useCallback(
    (next: T) => {
      setValue(next);
      writeViewPref(key, next);
    },
    [key],
  );
  return [value, update];
}
