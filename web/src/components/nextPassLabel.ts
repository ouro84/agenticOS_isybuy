// Texte du voyant « Prochain passage » de l'accueil : heure, action, délai. Fonction pure, dans un `.ts` pour que
// `node --test` l'importe (il ne charge pas le TSX). `HomeAnnunciator.tsx` la ré-exporte.

import { relIn } from '../homeData.ts';

export interface NextPassInput {
  time: string;
  actionLabel: string;
  /** Minutes avant le passage (négatif : « passé »). */
  inMinutes: number;
}

export interface NextPassText {
  time: string;
  action: string;
  delay: string;
}

/** `null` sans routine (le bandeau n'existe pas) ; sinon le délai est celui de `relIn` (« dans 20 min », « dans 2 h 00 », « passé »). */
export function nextPassLabel(next: NextPassInput | null): NextPassText | null {
  if (!next) return null;
  return { time: next.time, action: next.actionLabel, delay: relIn(next.inMinutes * 60_000, 0) };
}

/** Le bandeau « Prochain passage » n'est vide que si les routines sont lues et qu'aucune n'est planifiée : pendant le chargement sa place est réservée. */
export function nextBandEmpty(next: unknown, pending: boolean): boolean {
  return !next && !pending;
}
