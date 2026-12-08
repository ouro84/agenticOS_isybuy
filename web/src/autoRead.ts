// Lu d'office (#217, ADR-0061) : texte de l'infobulle qui dit pourquoi un run se lit sans geste d'Arnaud.

import type { AutoReadReason } from './api.ts';

const REASONS: Record<AutoReadReason, string> = {
  lecture: 'lecture de routine réussie',
  sonde: 'sonde sans départ en échec',
  maintenance: 'maintenance d’iZy OS réussie',
  releve: 'relevé de suivi réussi',
};

/** « Lu d'office : sonde sans départ en échec » ; une raison inconnue (serveur plus récent) garde la première moitié. */
export function autoReadTitle(reason: AutoReadReason): string {
  const why = REASONS[reason] as string | undefined;
  return why ? `Lu d’office : ${why}` : 'Lu d’office';
}
