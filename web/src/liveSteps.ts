// Étapes d'un run en cours : fusion du flux (`steps`) et de la reprise (`steps?from=`), sans perte ni doublon.
//
// Un offset `to` est la position juste après la dernière ligne complète lue : `lastTo`. Une étape dont `o < lastTo`
// est déjà connue. Un message dont `from > lastTo` laisse un trou : on le comble par `steps?from=lastTo` (rappelé
// tant que `more`) avant de l'appliquer. `reset` vide la liste (transcript tronqué ou remplacé). Tout passe par
// une file unique : un message du flux ne double jamais une reprise en cours.
import { useEffect, useState } from 'react';
import { ApiError, fetchSteps } from './api.ts';
import type { Step, StepsMessage } from './api.ts';
import { subscribe, watch } from './events.ts';

/** Étapes gardées en mémoire ; au-delà, les plus anciennes sont comptées puis retirées. */
export const MAX_STEPS = 2000;
/** Garde-fou d'une reprise : jamais plus de pages que n'en contient un transcript raisonnable. */
const MAX_PAGES = 200;

export interface LiveItem {
  step: Step;
  /** Arrivée après le chargement initial : seule celle-là apparaît en fondu. */
  fresh: boolean;
}

export interface LiveState {
  items: LiveItem[];
  /** Étapes plus anciennes retirées de la liste. */
  hidden: number;
  status: 'loading' | 'ready' | 'unavailable';
  /** Dernière erreur de lecture, les étapes déjà reçues restent affichées. */
  error: string | null;
}

const INITIAL: LiveState = { items: [], hidden: 0, status: 'loading', error: null };

export function useLiveSteps(id: string, active: boolean): LiveState {
  const [state, setState] = useState<LiveState>(INITIAL);

  useEffect(() => {
    if (!active) return undefined;
    setState(INITIAL);
    const abort = new AbortController();
    let list: LiveItem[] = [];
    let hidden = 0;
    let lastTo = 0;
    let loaded = false;
    let chain: Promise<void> = Promise.resolve();

    const publish = (error: string | null = null): void => {
      setState({ items: list, hidden, status: 'ready', error });
    };

    const take = (steps: Step[]): void => {
      const wanted = steps.filter((step) => step.o >= lastTo);
      if (wanted.length === 0) return;
      const next = list.concat(wanted.map((step) => ({ step, fresh: loaded })));
      if (next.length > MAX_STEPS) {
        hidden += next.length - MAX_STEPS;
        list = next.slice(next.length - MAX_STEPS);
      } else {
        list = next;
      }
    };

    const clear = (): void => {
      list = [];
      hidden = 0;
    };

    /** Reprise depuis `lastTo`, page après page. */
    const pull = async (): Promise<void> => {
      for (let page = 0; page < MAX_PAGES; page += 1) {
        const res = await fetchSteps(id, lastTo, abort.signal);
        if (res.reset) {
          clear();
          lastTo = res.from;
        }
        take(res.steps);
        const advanced = res.to > lastTo;
        lastTo = Math.max(lastTo, res.to);
        if (!res.more || !advanced) return;
      }
    };

    const fromStream = async (msg: StepsMessage): Promise<void> => {
      if (msg.reset) {
        clear();
        lastTo = 0;
      }
      if (msg.from > lastTo) await pull();
      take(msg.steps);
      lastTo = Math.max(lastTo, msg.to);
    };

    const enqueue = (job: () => Promise<void>): void => {
      chain = chain
        .then(job)
        .then(() => {
          if (!abort.signal.aborted) publish();
        })
        .catch((err: unknown) => {
          if (abort.signal.aborted) return;
          if (err instanceof ApiError && (err.status === 404 || err.status === 400)) {
            setState({ items: list, hidden, status: 'unavailable', error: err.message });
            return;
          }
          publish(err instanceof Error ? err.message : String(err));
        });
    };

    const unwatch = watch(id);
    const unsubscribe = subscribe((event) => {
      if (event.type === 'steps' && event.msg.id === id) enqueue(() => fromStream(event.msg));
      // Reconnexion (hello) ou repli hors connexion (tick) : on reprend depuis le dernier offset connu.
      else if (event.type === 'hello' || event.type === 'tick') enqueue(pull);
    });
    enqueue(async () => {
      await pull();
      loaded = true;
    });

    return () => {
      abort.abort();
      unsubscribe();
      unwatch();
    };
  }, [id, active]);

  return state;
}
