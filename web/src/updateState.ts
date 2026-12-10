// État de l'avis de mise à jour dans la page (#225, ADR-0069) : la dernière vue lue sur le serveur et l'ouverture du
// panneau, dans un magasin de module partagé par la pastille de la barre haute, le panneau et la palette. Lecture au
// montage de la barre, puis toutes les 10 minutes ; pendant une vérification, toutes les 3 secondes jusqu'à sa fin ; toutes
// les 30 secondes avant la première lecture du serveur et pendant un redémarrage en attente (la pastille s'éteint peu après
// le redémarrage, sans recharger la page).
import { useEffect, useSyncExternalStore } from 'react';
import { checkUpdates, fetchUpdates } from './api.ts';
import type { UpdateView } from './updateModel.ts';

/** Relecture de l'avis au repos : il ne change qu'une fois par jour côté serveur (D530). */
export const UPDATE_POLL_MS = 10 * 60_000;
/** Relecture pendant une vérification en cours (fetch borné à 60 s côté serveur). */
export const UPDATE_BUSY_POLL_MS = 3_000;
/** Relecture tant que le serveur n'a pas fini sa première lecture (30 s après son démarrage, plus le fetch), et pendant un
 * redémarrage en attente. */
export const UPDATE_STARTUP_POLL_MS = 30_000;

interface State {
  view: UpdateView | null;
  open: boolean;
  /** Dernière réponse de « Vérifier maintenant » : 429 (trop tôt) ou erreur réseau. */
  notice: string | null;
}

let state: State = { view: null, open: false, notice: null };
const listeners = new Set<() => void>();
let busyTimer: ReturnType<typeof setTimeout> | null = null;

function set(patch: Partial<State>): void {
  state = { ...state, ...patch };
  for (const listener of [...listeners]) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export const useUpdateState = (): State => useSyncExternalStore(subscribe, () => state, () => state);

/** Relecture rapprochée : pendant une vérification, tant que le serveur fraîchement démarré n'a rien lu, et tant qu'un
 * redémarrage est en attente (le serveur relancé repart en `inconnu`, ce qui éteint la pastille). */
function followBusy(view: UpdateView): void {
  if (busyTimer !== null) clearTimeout(busyTimer);
  busyTimer = null;
  const delay = view.enCours ? UPDATE_BUSY_POLL_MS : view.etat === 'inconnu' || view.etat === 'redemarrage' ? UPDATE_STARTUP_POLL_MS : null;
  if (delay === null) return;
  busyTimer = setTimeout(() => {
    busyTimer = null;
    void readUpdates();
  }, delay);
}

/** Relit l'avis ; une erreur garde la vue précédente (le bandeau de santé dit déjà un serveur injoignable). */
export async function readUpdates(): Promise<void> {
  try {
    const view = await fetchUpdates();
    set({ view });
    followBusy(view);
  } catch {
    // Silence : la pastille garde sa dernière lecture.
  }
}

/** « Vérifier maintenant » (D536). */
export async function checkNow(): Promise<void> {
  try {
    const { status, view } = await checkUpdates();
    set({ view, notice: status === 429 ? 'Déjà vérifié il y a moins d’une minute.' : null });
    followBusy(view);
  } catch {
    set({ notice: 'Vérification impossible : le serveur ne répond pas.' });
  }
}

/** Élément qui avait le focus à l'ouverture : la pastille, ou le champ de la palette (déjà démonté à la fermeture). */
let opener: HTMLElement | null = null;

export function openUpdates(): void {
  if (!state.open) opener = typeof document === 'undefined' || !(document.activeElement instanceof HTMLElement) ? null : document.activeElement;
  set({ open: true, notice: null });
}
export const closeUpdates = (): void => set({ open: false });

/** Rend le focus à fermeture du panneau (pas de Dialog.Trigger) : à l'élément d'ouverture s'il est encore là, sinon au
 * bouton de la palette de la barre haute. */
export function restoreFocus(): void {
  const target = opener !== null && opener.isConnected ? opener : document.querySelector<HTMLElement>('.topbar__cmd');
  opener = null;
  target?.focus();
}

/** Palette : ouvre le panneau et lance une vérification. */
export function openAndCheck(): void {
  openUpdates();
  void checkNow();
}

/** Lecture au montage, puis au rythme de repos ; une seule instance (la barre haute). */
export function useUpdatePolling(): void {
  useEffect(() => {
    void readUpdates();
    const timer = setInterval(() => void readUpdates(), UPDATE_POLL_MS);
    return () => clearInterval(timer);
  }, []);
}
