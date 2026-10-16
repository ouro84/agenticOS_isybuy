import { useEffect, useState } from 'react';
import type { ActionSummary, StateRunRef } from '../api.ts';
import { formatAgo, formatDate } from '../format.ts';
import { useActions } from '../hooks.ts';
import { runPath } from '../routes.ts';
import { Link } from './Link.tsx';
import { StatusBadge } from './StatusBadge.tsx';

const AGO_REFRESH_MS = 30_000;

/** Horloge de l'affichage « il y a … » : le texte vieillit sans rechargement de données. */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), AGO_REFRESH_MS);
    return () => clearInterval(timer);
  }, []);
  return now;
}

function OpenIcon() {
  return (
    <svg className="trigger__icon" viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M6.5 3.5h-3v9h9v-3" />
      <path d="M9 3h4v4M13 3 7.5 8.5" />
    </svg>
  );
}

/** Dernière lecture finie : statut, date de lecture (pas celle de la page suivie), cause hors OK, lien vers le CR. */
function ReadState({ read, now }: { read: StateRunRef; now: number }) {
  return (
    <>
      <div className="trigger__verdict">
        <StatusBadge status={read.status} />
        <span className="trigger__when">
          état lu le <span className="num">{formatDate(read.createdAt)}</span> ({formatAgo(read.createdAt, now)})
        </span>
      </div>
      {read.status !== 'OK' && read.cause ? <p className="trigger__cause">{read.cause}</p> : null}
      <Link to={runPath(read.id)} className="trigger__more">
        Lire le CR
      </Link>
    </>
  );
}

function TriggerCard({ action, now }: { action: ActionSummary; now: number }) {
  const read = action.stateRun;
  const reading = read !== null && read.status === 'EN_COURS';
  const titleId = `trigger-${action.id}`;

  return (
    <li className="trigger" aria-labelledby={titleId}>
      <div className="trigger__head">
        <div className="trigger__id">
          <h3 className="trigger__title" id={titleId}>
            {action.label}
          </h3>
          <p className="trigger__provider">{action.provider}</p>
        </div>
        {action.url ? (
          <a className="trigger__open" href={action.url} target="_blank" rel="noopener noreferrer">
            Ouvrir
            <OpenIcon />
            <span className="visually-hidden"> (nouvel onglet)</span>
          </a>
        ) : null}
      </div>

      {action.schedule ? <p className="trigger__schedule">{action.schedule}</p> : null}

      <div className="trigger__state" data-state={read === null ? 'none' : reading ? 'reading' : 'read'}>
        {read === null ? (
          <p className="trigger__none">non surveillé par AgenticOS</p>
        ) : reading ? (
          <>
            <div className="trigger__verdict">
              <StatusBadge status="EN_COURS" queued={read.queued === true} />
              <span className="trigger__when">{read.queued === true ? 'lecture en file' : 'lecture en cours'}</span>
            </div>
            {read.lastFinal ? (
              <div className="trigger__previous">
                <p className="trigger__previous-title">Dernière lecture terminée</p>
                <ReadState read={read.lastFinal} now={now} />
              </div>
            ) : (
              <Link to={runPath(read.id)} className="trigger__more">
                Suivre la lecture
              </Link>
            )}
          </>
        ) : (
          <ReadState read={read} now={now} />
        )}
      </div>
    </li>
  );
}

/** Une carte par action cloud-trigger du registre, au-dessus du bandeau « En cours ». Rien à afficher sans cloud-trigger. */
export function TriggerCards() {
  const { data } = useActions();
  const now = useNow();
  const triggers = (data?.items ?? []).filter((action) => action.runner === 'cloud-trigger');
  if (triggers.length === 0) return null;

  return (
    <section className="triggers" aria-labelledby="triggers-title">
      <h2 className="triggers__title" id="triggers-title">
        Déclencheurs cloud
      </h2>
      <ul className="triggers__list">
        {triggers.map((action) => (
          <TriggerCard key={action.id} action={action} now={now} />
        ))}
      </ul>
    </section>
  );
}
