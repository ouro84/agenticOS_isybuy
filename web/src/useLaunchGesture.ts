// Geste qui lance un run, côté écran (#200) : un seul geste en vol, composant encore monté avant toute écriture d'état,
// ouverture du run lancé. La phrase d'un refus vient de `launchOutcome.ts`, pur et testé ; ce hook ne décide de rien.
import { useEffect, useRef, useState } from 'react';
import { navigate, requestTitleFocus, runPath } from './routes.ts';

export interface LaunchGestureOptions {
  /** Verrou partagé par plusieurs composants (gestes d'une page de sujet) ; propre au composant par défaut. */
  lock?: { current: boolean };
  /** Au départ du geste, après la prise du verrou (effacer le refus affiché, dire à la page qu'un geste est en vol). */
  onStart?: () => void;
  /** À la libération du verrou, monté ou non. */
  onEnd?: () => void;
  /**
   * Après un succès, verrou et état occupé restent pris : le geste a ouvert un autre run, l'écran ne se rouvre pas (page
   * du run). Sans lui, ils se libèrent dans tous les cas (frise d'un sujet).
   */
  holdOnSuccess?: boolean;
}

/** Ref vraie tant que le composant est monté : aucun état ne s'écrit après le démontage. */
export function useMounted(): { readonly current: boolean } {
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  return mounted;
}

export function useLaunchGesture<K extends string>(options: LaunchGestureOptions = {}) {
  const mounted = useMounted();
  const own = useRef(false);
  const lock = options.lock ?? own;
  const [busy, setBusy] = useState<K | null>(null);

  /**
   * Joue `work` si aucun geste n'est en vol, sous la clé `key` (bouton occupé). Un refus va à `onError`, composant encore
   * monté seulement ; le verrou se libère ensuite (ou reste pris après un succès, `holdOnSuccess`).
   */
  const run = async (key: K, work: () => Promise<void>, onError: (err: unknown) => void): Promise<void> => {
    if (lock.current) return;
    lock.current = true;
    options.onStart?.();
    setBusy(key);
    let failed = false;
    try {
      await work();
    } catch (err) {
      failed = true;
      if (mounted.current) onError(err);
    } finally {
      if (failed || !options.holdOnSuccess) {
        lock.current = false;
        options.onEnd?.();
        if (mounted.current) setBusy(null);
      }
    }
  };

  /** Ouvre le run lancé, focus sur son titre, si le composant est encore monté. */
  const open = (id: string): void => {
    if (!mounted.current) return;
    requestTitleFocus();
    navigate(runPath(id));
  };

  return { busy, mounted, run, open };
}
