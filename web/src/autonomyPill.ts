// Départs automatiques du jour (#45, ADR-0050) : ce que la bande Autonomie de la vue « À décider » dit des déclencheurs,
// sans React ni DOM. C'était la pastille de la barre haute ; elle a quitté la barre (ADR-0058) et se lit désormais en clair
// dans la bande, à côté de « Pause autonome », qui reste le seul bouton de bascule.
import type { AutonomyState } from './autonomyApi.ts';

const departs = (n: number): string => `${n} ${n > 1 ? 'départs automatiques' : 'départ automatique'}`;

export interface Departures {
  text: string;
  /** `cap` : plafond atteint ou départs coupés, la bande le marque. */
  tone: 'on' | 'cap';
}

/**
 * Départs d'événement du jour sur le plafond (`autoRunsPerDay`). null quand rien n'est à dire : pause ou fichier illisible
 * (la bande dit déjà que rien ne part), serveur ancien sans compte.
 */
export function departuresText(state: AutonomyState | null): Departures | null {
  if (state === null || state.pause.active || !state.readable) return null;
  const d = state.declenches;
  if (d === undefined) return null;
  // Plafond à 0 : coupé par la configuration, ce n'est pas un plafond atteint.
  if (d.cap === 0) return { text: 'départs d’événement coupés (autoRunsPerDay: 0)', tone: 'cap' };
  if (d.today >= d.cap) return { text: `plafond atteint : ${departs(d.today)} aujourd’hui, les suivants attendront demain`, tone: 'cap' };
  if (d.today === 0) return { text: `aucun départ automatique aujourd’hui (plafond : ${d.cap})`, tone: 'on' };
  return { text: `${departs(d.today)} sur ${d.cap} aujourd’hui`, tone: 'on' };
}
