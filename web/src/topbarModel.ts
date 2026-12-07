// Pastilles de l'onglet Runs de la barre haute (ADR-0058) : runs en cours et runs à décider. Pur, testé sous node.

export interface RunsTabBadges {
  /** Runs EN_COURS qui tournent (hors file d'attente). */
  running: number;
  /** Éléments de la file « À décider » (ADR-0038). */
  toDecide: number;
}

/**
 * Libellé complet de l'onglet pour les lecteurs d'écran : « Runs, 1 run en cours, 3 à décider ». Sans rien en cours ni à
 * décider : null, le texte visible « Runs » suffit.
 */
export function runsTabLabel({ running, toDecide }: RunsTabBadges): string | null {
  const parts: string[] = [];
  if (running > 0) parts.push(`${running} run${running > 1 ? 's' : ''} en cours`);
  if (toDecide > 0) parts.push(`${toDecide} à décider`);
  return parts.length === 0 ? null : `Runs, ${parts.join(', ')}`;
}
