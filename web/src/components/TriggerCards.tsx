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

function TriggerCard({ action, now, level }: { action: ActionSummary; now: number; level: 'h3' | 'h5' }) {
  const Title = level;
  const read = action.stateRun;
  const reading = read !== null && read.status === 'EN_COURS';
  const titleId = `trigger-${action.id}`;

  return (
    <li className="trigger" aria-labelledby={titleId}>
      <div className="trigger__head">
        <div className="trigger__id">
          <Title className="trigger__title" id={titleId}>
            {action.label}
          </Title>
          {/* Le fournisseur reste dans les détails techniques (#131) : la carte dit ce qu'est l'action. */}
          <p className="trigger__provider">
            <CloudIcon />
            Déclencheur cloud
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
 * Déclencheurs cloud : une carte par action cloud-trigger du registre (horaire, dernière lecture d'état, lien vers la page
 * du déclencheur). Rien à afficher sans cloud-trigger. `embedded` (#131) : dans le bloc Planifiées de l'écran Lancer, une
 * sous-section titrée au lieu d'un panneau ; sinon un panneau, comme sur l'accueil.
 */
export function TriggerCards({ embedded = false }: { embedded?: boolean }) {
  const { data } = useActions();
  const now = useNow();
  const triggers = (data?.items ?? []).filter((action) => action.runner === 'cloud-trigger');
  if (triggers.length === 0) return null;

  if (embedded) {
    return (
      <section className="triggers triggers--embedded" aria-labelledby="triggers-embedded-title">
        <h4 className="triggers__sub" id="triggers-embedded-title">
          Déclencheurs cloud <span className="triggers__count">{triggers.length} hors du poste, ils se lisent et ne se lancent pas d’ici</span>
        </h4>
        <ul className="triggers__list">
          {triggers.map((action) => (
            <TriggerCard key={action.id} action={action} now={now} level="h5" />
          ))}
        </ul>
      </section>
    );
  }

  return (
    <Panel className="triggers" aria-labelledby="triggers-title">
      <ZoneHeader title="Déclencheurs cloud" id="triggers-title" unit={`${triggers.length} hors du poste`} />
      <ul className="triggers__list">
        {triggers.map((action) => (
          <TriggerCard key={action.id} action={action} now={now} level="h3" />
        ))}
      </ul>
    </Panel>
  );
}
