// État de saison pour React (#82, ADR-0035) : préférence « Tenue de Noël » + date du jour, recalculés à chaque rendu.
//
// Pas de minuterie pour la date : l'état se recalcule à chaque rendu qui le lit, donc un onglet ouvert du 31 décembre
// au 1er janvier perd sa tenue au prochain rendu (rafraîchissement des runs, événement SSE, préférence, navigation),
// pas à minuit pile. La préférence stockée n'est pas touchée : elle resservira l'année suivante.
//
// Exports : useSeason() (hook), seasonFestive() (hors React, pour le tirage des répliques).

import { useSyncExternalStore } from 'react';
import { getPrefs, subscribePrefs } from '../prefs.ts';
import { readSeason, seasonDate } from './season.ts';
import type { SeasonView } from './season.ts';

export function useSeason(): SeasonView {
  const prefs = useSyncExternalStore(subscribePrefs, getPrefs, getPrefs);
  return readSeason(prefs.saison, seasonDate());
}

/** Vrai en décembre quand la tenue est active : `readSeason(getPrefs().saison, seasonDate()).active`. */
export function seasonFestive(): boolean {
  return readSeason(getPrefs().saison, seasonDate()).active;
}
