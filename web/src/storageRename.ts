// Reprise unique des préférences du navigateur au renommage technique (#51, ADR-0066, D486) : chaque clé
// `agenticos:*` est copiée vers `izy-os:*` si la nouvelle n'existe pas, puis effacée. Lecture défensive : un stockage
// absent, plein ou refusé ne casse jamais le chargement de l'interface.

/** Ce que la reprise utilise de `localStorage`. */
export interface RenamableStorage {
  readonly length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const LEGACY_PREFIX = 'agenticos:';
const PREFIX = 'izy-os:';

/** Reprend les anciennes clés ; rend le nombre de valeurs copiées. Sans ancienne clé, ne fait rien. */
export function migrateLegacyKeys(storage: RenamableStorage | null): number {
  if (storage === null) return 0;
  let copied = 0;
  try {
    const legacy: string[] = [];
    for (let index = 0; index < storage.length; index++) {
      const key = storage.key(index);
      if (key !== null && key.startsWith(LEGACY_PREFIX)) legacy.push(key);
    }
    for (const key of legacy) {
      const value = storage.getItem(key);
      const target = PREFIX + key.slice(LEGACY_PREFIX.length);
      try {
        if (value !== null && storage.getItem(target) === null) {
          storage.setItem(target, value);
          copied++;
        }
        storage.removeItem(key);
      } catch {
        // Écriture refusée (quota, mode privé) : l'ancienne clé reste, la reprise se refera au prochain chargement.
      }
    }
  } catch {
    // Stockage illisible : rien à reprendre.
  }
  return copied;
}

/** `localStorage` du navigateur, ou null s'il est refusé. */
export function browserStorage(): RenamableStorage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}
