// Texte du voyant « Prochain passage » de l'accueil : heure, action, délai. Fonction pure, dans un `.ts` pour que
// `node --test` l'importe (il ne charge pas le TSX). `HomeAnnunciator.tsx` la ré-exporte.

export interface NextPassInput {
  time: string;
  actionLabel: string;
  /** Minutes avant le passage ; négatif ramené à 0. */
  inMinutes: number;
}

export interface NextPassText {
  time: string;
  action: string;
  delay: string;
}

/** `null` sans routine (le bandeau n'existe pas) ; sinon « dans 20 min », « dans 1 h 28 », « dans 2 h », « dans 3 j ». */
export function nextPassLabel(next: NextPassInput | null): NextPassText | null {
  if (!next) return null;
  const minutes = Math.max(0, Math.round(next.inMinutes));
  let delay: string;
  if (minutes < 60) delay = `dans ${minutes} min`;
  else if (minutes < 24 * 60) {
    const rest = minutes % 60;
    delay = `dans ${Math.floor(minutes / 60)} h${rest === 0 ? '' : ` ${String(rest).padStart(2, '0')}`}`;
  } else delay = `dans ${Math.round(minutes / (24 * 60))} j`;
  return { time: next.time, action: next.actionLabel, delay };
}
