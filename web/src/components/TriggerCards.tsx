import { providerLabel } from '../provider.ts';
import { useEffect, useState } from 'react';
import type { ActionSummary, StateRunRef } from '../api.ts';
import { formatAgo, formatDate } from '../format.ts';
import { useActions } from '../hooks.ts';
import { runPath } from '../routes.ts';
import { CloudIcon, ExternalIcon } from './HomeIcons.tsx';
import { Panel, ZoneHeader } from './Hud.tsx';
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
          <p className="trigger__provider">
            <CloudIcon />
            {providerLabel(action.provider)}
          </p>
        </div>
        {action.url ? (
          <a className="btn btn--sm trigger__open" href={action.url} target="_blank" rel="noopener noreferrer">
            Ouvrir
            <ExternalIcon className="icon trigger__icon" />
            <span className="visually-hidden"> (nouvel onglet)</span>
          </a>
        ) : null}
      </div>

      {action.schedule ? <p className="trigger__schedule">{action.schedule}</p> : null}

      <div className="trigger__state" data-state={read === null ? 'none' : reading ? 'reading' : 'read'}>
        {read === null ? (
          <p className="trigger__none">non surveillé par iZy OS</p>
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

/**
 * Déclencheurs cloud de l'accueil : un panneau, une carte par action cloud-trigger du registre (fournisseur, horaire,
 * dernière lecture d'état, lien vers la page du déclencheur). Rien à afficher sans cloud-trigger.
 */
export function TriggerCards() {
  const { data } = useActions();
  const now = useNow();
  const triggers = (data?.items ?? []).filter((action) => action.runner === 'cloud-trigger');
  if (triggers.length === 0) return null;

  return (
    <Panel className="triggers" aria-labelledby="triggers-title">
      <ZoneHeader title="Déclencheurs cloud" id="triggers-title" unit={`${triggers.length} hors du poste`} />
      <ul className="triggers__list">
        {triggers.map((action) => (
          <TriggerCard key={action.id} action={action} now={now} />
        ))}
      </ul>
    </Panel>
  );
}
