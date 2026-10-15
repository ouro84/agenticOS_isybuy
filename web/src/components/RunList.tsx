import { AnimatePresence } from 'motion/react';
import { useRuns } from '../hooks.ts';
import { ErrorBanner } from './ErrorBanner.tsx';
import { RunRow } from './RunRow.tsx';

export function RunList() {
  const { data, error, loading } = useRuns();
  const count = data?.length ?? 0;

  return (
    <main className="page">
      <header className="masthead">
        <h1 className="masthead__title">
          <span className="masthead__mark" aria-hidden="true" />
          AgenticOS
        </h1>
        {data ? (
          <p className="masthead__count">
            <span className="masthead__number num">{count}</span> {count > 1 ? 'runs' : 'run'}
          </p>
        ) : null}
      </header>

      {error ? (
        <ErrorBanner
          title="Le serveur AgenticOS ne répond pas."
          detail={
            data
              ? 'La liste affichée peut être périmée. Nouvelle tentative toutes les 5 s.'
              : 'Nouvelle tentative toutes les 5 s. Vérifie que « agenticos serve » tourne.'
          }
        />
      ) : null}

      {loading && !data ? <p className="state">Chargement des runs…</p> : null}

      {data && data.length === 0 && !error ? (
        <div className="empty">
          <p className="empty__title">Aucun run pour l’instant.</p>
          <p className="empty__text">
            Lance une action avec <code>agenticos run &lt;action&gt;</code> : elle apparaîtra ici dans les secondes qui suivent.
          </p>
        </div>
      ) : null}

      {data && data.length > 0 ? (
        <ul className="runs">
          <AnimatePresence initial={false}>
            {data.map((run) => (
              <RunRow key={run.id} run={run} />
            ))}
          </AnimatePresence>
        </ul>
      ) : null}
    </main>
  );
}
