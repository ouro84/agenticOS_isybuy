import { AnimatePresence } from 'motion/react';
import { useEffect } from 'react';
import type { InboxGroup, InboxItem } from '../api.ts';
import { groupLabel, plural } from '../format.ts';
import { useInbox } from '../inbox.tsx';
import { screenTitleRef } from '../routes.ts';
import { ErrorBanner } from './ErrorBanner.tsx';
import { InboxZero } from './InboxZero.tsx';
import { RunRow } from './RunRow.tsx';
import { RunningBand } from './RunningBand.tsx';
import { TriggerCards } from './TriggerCards.tsx';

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

export function InboxView() {
  const { state, refresh, zeroPlayed } = useInbox();
  const { data, error, loading } = state;

  // Retour à la boîte : lecture immédiate, sans attendre le prochain tick de 5 s.
  useEffect(() => {
    refresh();
  }, [refresh]);

  const showZero = data !== null && data.total === 0 && error === null;
  const groups = data ? groupItems(data.items) : [];

  return (
    <main className="page">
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

      <TriggerCards />

      <RunningBand />

      {error ? (
        <ErrorBanner
          title="Le serveur AgenticOS ne répond pas."
          detail={
            data
              ? 'La boîte affichée peut être périmée. Nouvelle tentative toutes les 10 s.'
              : 'Nouvelle tentative toutes les 10 s. Vérifie que « agenticos serve » tourne.'
          }
        />
      ) : null}

      {loading && !data ? (
        <p className="state" role="status">
          Chargement de la boîte…
        </p>
      ) : null}

      {showZero ? <InboxZero played={zeroPlayed} /> : null}

      {groups.map(({ group, items }) => (
        <section className="group" data-group={group} key={group} aria-labelledby={`group-${group}`}>
          <h2 className="group__title" id={`group-${group}`}>
            {groupLabel(group)}
            <span className="group__count num" aria-label={plural(items.length, 'CR', 'CR')}>
              {items.length}
            </span>
          </h2>
          <ul className="runs">
            <AnimatePresence initial={false}>
              {items.map((run) => (
                <RunRow key={run.id} run={run} />
              ))}
            </AnimatePresence>
          </ul>
        </section>
      ))}
    </main>
  );
}
