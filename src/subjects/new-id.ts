// Identifiants candidats d'un sujet créé depuis un titre (#38, D159). Pur : aucune lecture de disque.
import { slugify } from './store.ts';

const MAX_ID = 64;
/** Suffixes essayés quand l'id est pris : -2 à -9. */
const LAST_SUFFIX = 9;

function dayStamp(today: Date): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return `${today.getFullYear()}${two(today.getMonth() + 1)}${two(today.getDate())}`;
}

/**
 * Base puis base-2 à base-9 (9 ids, 64 caractères au plus suffixe compris, sans tiret avant le suffixe).
 * Base = slug du titre (règle du CLI, `slugify`), à défaut `sujet-AAAAMMJJ` (date locale de `today`).
 */
export function idCandidates(title: string, today: Date): string[] {
  const base = slugify(title) ?? `sujet-${dayStamp(today)}`;
  const ids = [base];
  for (let n = 2; n <= LAST_SUFFIX; n++) {
    const suffix = `-${n}`;
    ids.push(`${base.slice(0, MAX_ID - suffix.length).replace(/-+$/, '')}${suffix}`);
  }
  return ids;
}
