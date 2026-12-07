// État « serveur injoignable » du bandeau de santé, partagé avec les écrans (#63) : un écran ne se tait sur une panne
// réseau que si le bandeau l'annonce vraiment ; sinon il dit son erreur lui-même.
import { useEffect, useSyncExternalStore } from 'react';
import { coveredByHealthBanner, isUnreachable, screenErrorMessage } from './health.ts';

let unreachable = false;
let rereader: () => void = () => undefined;
const listeners = new Set<() => void>();

/** Appelé par le bandeau : vrai tant qu'il affiche « Serveur injoignable ». */
export function setServerUnreachable(value: boolean): void {
  if (unreachable === value) return;
  unreachable = value;
  for (const listener of [...listeners]) listener();
}

/** Le bandeau enregistre ici sa relecture de /api/health (null au démontage). */
export function registerHealthReader(reader: (() => void) | null): void {
  rereader = reader ?? (() => undefined);
}

/** Relit /api/health tout de suite : un écran qui échoue sur le réseau n'attend pas le prochain sondage. */
export const requestHealthRead = (): void => rereader();

const subscribeUnreachable = (notify: () => void): (() => void) => {
  listeners.add(notify);
  return () => void listeners.delete(notify);
};

export const useServerUnreachable = (): boolean => useSyncExternalStore(subscribeUnreachable, () => unreachable, () => false);

/**
 * Encart d'un écran pour son erreur de lecture : `null` quand il n'y en a pas, ou quand le bandeau de santé annonce déjà
 * le serveur injoignable (une seule annonce par panne). Un échec réseau d'écran déclenche une relecture immédiate de
 * /api/health, pour que le bandeau prenne le relais sans attendre le sondage.
 */
export function useScreenError(error: Error | null, title: string): { title: string; detail: string } | null {
  const covered = useServerUnreachable();
  const network = error !== null && isUnreachable(error);
  useEffect(() => {
    if (network) requestHealthRead();
  }, [network, error]);
  if (error === null || coveredByHealthBanner(error, covered)) return null;
  return { title, detail: screenErrorMessage(error) };
}
