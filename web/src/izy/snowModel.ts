// Neige de Noël (#82, ADR-0035 §6) : logique pure du déclenchement et du retrait, testée par `test/snow-model.test.ts`.
// Module pur : ni DOM ni React (le rendu vit dans `Snowfall.tsx`).

import { SNOW_MS } from './season.ts';
import type { Snowflake } from './season.ts';

/** Marge ajoutée à la plus longue chute avant de retirer le calque du DOM (ms). */
export const SNOW_CLEANUP_MARGIN_MS = 50;

/**
 * Clé de rejeu de la neige : +1 chaque fois que la boîte « passe à l'affichage » de l'inbox zero, soit à la première
 * lecture vide et à chaque passage de non vide à vide. Inchangée tant que la boîte reste vide (relecture toutes les 5 s),
 * quand elle se remplit, et tant qu'elle n'est pas lue (`null`).
 */
export function snowKeyAfter(previousEmpty: boolean | null, empty: boolean | null, key: number): number {
  if (empty !== true) return key;
  return previousEmpty === true ? key : key + 1;
}

/** Délai du seul `setTimeout` d'une chute : la plus longue chute (plafonnée à `SNOW_MS`) + `SNOW_CLEANUP_MARGIN_MS`. */
export function snowTimeoutMs(flakes: readonly Snowflake[]): number {
  const longest = flakes.reduce((max, flake) => Math.max(max, flake.delay + flake.duration), 0);
  return Math.min(longest, SNOW_MS) + SNOW_CLEANUP_MARGIN_MS;
}
