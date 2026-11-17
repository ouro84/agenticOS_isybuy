import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import type { InboxGroup, InboxItem, RunFilters } from '../api.ts';
import { groupLabel, plural } from '../format.ts';
import { useRuns } from '../hooks.ts';
import { useInbox } from '../inbox.tsx';
import { getInboxVisit, touchInboxVisit } from '../prefs.ts';
import { screenTitleRef } from '../routes.ts';
import { Casiers, groupAnchor } from './Casiers.tsx';
import { ErrorBanner } from './ErrorBanner.tsx';
import { InboxZero } from './InboxZero.tsx';
import { RunRow } from './RunRow.tsx';
import { RunningBand } from './RunningBand.tsx';
import { TriggerCards } from './TriggerCards.tsx';

const RUNNING: RunFilters = { status: ['EN_COURS'] };
/** « glisser » : un groupe qui apparaît ou disparaît pousse les autres sans saut. */
const GLIDE = { type: 'spring', stiffness: 380, damping: 34 } as const;

/** Regroupe en gardant l'ordre du serveur : groupes puis récence, sans table d'ordre côté front. */
function groupItems(items: InboxItem[]): { group: InboxGroup; items: InboxItem[] }[] {
  const groups: { group: InboxGroup; items: InboxItem[] }[] = [];
  for (const item of items) {
    const last = groups[groups.length - 1];
    if (last && last.group === item.group) last.items.push(item);
    else groups.push({ group: item.group, items: [item] });
  }
  return groups;
}

/**
 * Dernière ouverture de la Boîte (D14) : lue une fois à l'arrivée sur l'écran (c'est elle qui allume les casiers),
 * puis remise à l'heure à l'arrivée, quand l'onglet passe en arrière-plan et au départ de l'écran.
 */
function useVisit(): number | null {
  const [visit] = useState(() => getInboxVisit());
  useEffect(() => {
    touchInboxVisit();
    const onHide = (): void => {
      if (document.visibilityState === 'hidden') touchInboxVisit();
    };
    document.addEventListener('visibilitychange', onHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      touchInboxVisit();
    };
  }, []);
  return visit;
}

/** Ids arrivés pendant que la boîte est affichée (pas ceux du premier chargement) : leur lampe joue « allumer ». */
function useArrivals(items: InboxItem[] | null): ReadonlySet<string> {
  const known = useRef<Set<string> | null>(null);
  const arrived = useRef(new Set<string>());
  if (items) {
    if (known.current === null) known.current = new Set(items.map((item) => item.id));
    else
      for (const item of items) {
        if (!known.current.has(item.id)) {
          known.current.add(item.id);
          arrived.current.add(item.id);
        }
      }
  }
  return arrived.current;
}

export function InboxView() {
  const { state, refresh, zeroPlayed } = useInbox();
  const { data, error, loading } = state;
  const running = useRuns(RUNNING).data?.items ?? [];
  const visit = useVisit();
  const arrivals = useArrivals(data?.items ?? null);

  // Retour à la boîte : lecture immédiate, sans attendre le prochain tick de 5 s.
  useEffect(() => {
    refresh();
  }, [refresh]);

  const showZero = data !== null && data.total === 0 && error === null;
  const groups = data ? groupItems(data.items) : [];

  return (
    <main className="page page--inbox">
      <div className="pagehead">
        <h1 className="pagehead__title" ref={screenTitleRef} tabIndex={-1}>
          Boîte CR
        </h1>
        {data && data.total > 0 ? (
          <p className="pagehead__count">
            <span className="pagehead__number num">{data.total}</span> à relire
          </p>
        ) : null}
      </div>

      {data || running.length > 0 ? <Casiers items={data?.items ?? null} running={running} visit={visit} /> : null}

      <RunningBand />

      <TriggerCards />

      {error ? (
        <ErrorBanner
          title="Le serveur AgenticOS ne répond pas."
          detail={
            data
              ? 'La boîte affichée peut être périmée. Nouvelle tentative toutes les 10 s.'
              : 'Nouvelle tentative toutes les 10 s. Vérifier que « agenticos serve » tourne.'
          }
        />
      ) : null}

      {loading && !data ? (
        <p className="state" role="status">
          Chargement de la boîte…
        </p>
      ) : null}

      {showZero ? <InboxZero played={zeroPlayed} /> : null}

      <div className="groups">
        {groups.map(({ group, items }) => (
          <motion.section
            layout="position"
            transition={{ layout: GLIDE }}
            className="group"
            data-group={group}
            key={group}
            aria-labelledby={groupAnchor(group)}
          >
            <h2 className="group__title" id={groupAnchor(group)} tabIndex={-1}>
              {groupLabel(group)}
              <span className="group__count num" aria-label={plural(items.length, 'CR', 'CR')}>
                {items.length}
              </span>
            </h2>
            <ul className="runs">
              <AnimatePresence initial={false}>
                {items.map((run) => (
                  <RunRow key={run.id} run={run} ignite={arrivals.has(run.id)} />
                ))}
              </AnimatePresence>
            </ul>
          </motion.section>
        ))}
      </div>
    </main>
  );
}
