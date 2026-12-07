// Runs cloud rapatriés (#7, ADR-0056, maquette validée docs/design/cloud-7/maquette.html) : glyphes, bouton « Rapatrier »
// et bloc « Routine cloud » de la fiche d'une action `cloud: true`. Lecture seule de la routine : iZy OS ne la modifie
// jamais (D355, D363) ; « Rapatrier » lance l'action de rapatriement par le chemin habituel (POST /api/runs).

import { useEffect, useId, useState } from 'react';
import { ApiError, launchRun } from '../api.ts';
import type { ActionCloudView, RetrievalView } from '../api.ts';
import { describeHoraire, prepareCommand, rapatriesText, retrievalState, staleDays, whenChecked } from '../cloudModel.ts';
import { formatWhen } from '../format.ts';
import { runPath } from '../routes.ts';
import { Link } from './Link.tsx';
import { StatusBadge } from './StatusBadge.tsx';
import '../cloud.css';

/** Nuage, provenance d'un run rapatrié. */
export function CloudGlyph() {
  return (
    <svg className="glyph" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M7 18h10.5a4 4 0 0 0 .3-8A6 6 0 0 0 6.2 9.3 4.4 4.4 0 0 0 7 18z" />
    </svg>
  );
}

function PullIcon() {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M7 15h10.5a4 4 0 0 0 .3-8A6 6 0 0 0 6.2 6.3 4.4 4.4 0 0 0 7 15z" />
      <path d="M12 11v9M9 17l3 3 3-3" />
    </svg>
  );
}

function PauseGlyph() {
  return (
    <svg className="glyph" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <circle cx="10" cy="10" r="7.5" />
      <path d="M8 7v6M12 7v6" />
    </svg>
  );
}

interface RapatrierProps {
  view: RetrievalView;
  /** Historique : « Cloud vérifié … · N runs rapatriés », état avant le bouton ; fiche d'action : « Vérifié … », après. */
  where: 'history' | 'action';
  now?: number;
}

/**
 * Bouton « Rapatrier » et état de la dernière vérification. Le clic lance l'action de rapatriement ; tant que son run tourne,
 * le bouton dit « Vérification… » et l'état mène au run. Un doublon (409) suit le run déjà en cours.
 */
export function Rapatrier({ view, where, now: nowProp }: RapatrierProps) {
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const now = nowProp ?? Date.now();
  // Le run lancé est arrivé dans la vue servie : c'est elle qui fait foi.
  useEffect(() => {
    if (pending !== null && view.last?.id === pending) setPending(null);
  }, [pending, view.last?.id]);
  const served = retrievalState(view);
  const state = pending !== null ? { kind: 'running' as const, runId: pending } : served;
  const busy = sending || state.kind === 'running';

  const launch = async () => {
    if (busy) return;
    setSending(true);
    setError(null);
    try {
      const { id } = await launchRun({ actionId: view.actionId, params: {} });
      setPending(id);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409 && err.runId) setPending(err.runId);
      else setError(err instanceof Error ? err.message : 'lancement impossible');
    } finally {
      setSending(false);
    }
  };

  const prefix = where === 'history' ? 'Cloud vérifié' : 'Vérifié';
  const text =
    state.kind === 'running' ? (
      <Link to={runPath(state.runId)}>Suivre la vérification</Link>
    ) : state.kind === 'failed' ? (
      <>
        <Link to={runPath(state.runId)}>Dernière vérification</Link> <b>en échec</b> ({formatWhen(state.at, now)})
      </>
    ) : state.kind === 'checked' ? (
      <>
        {prefix} <b>{whenChecked(state.at, now)}</b>
        {where === 'history' ? <> · {rapatriesText(state.rapatries)}</> : null}
      </>
    ) : (
      <>Jamais vérifié : aucun rapatriement réussi</>
    );
  const stateLine = (
    <p className="rapat__state" role="status" data-tone={state.kind === 'failed' ? 'panne' : undefined}>
      {text}
    </p>
  );
  const button = (
    <button type="button" className="btn btn--sm" aria-busy={busy ? 'true' : undefined} aria-disabled={busy ? 'true' : undefined} onClick={() => void launch()}>
      {busy ? <span className="rapat__busy" aria-hidden="true" /> : <PullIcon />}
      <span>{busy ? 'Vérification…' : 'Rapatrier'}</span>
    </button>
  );
  return (
    <div className={where === 'history' ? 'rapat' : 'rapat routine__bar'}>
      {where === 'history' ? stateLine : button}
      {where === 'history' ? button : stateLine}
      {error ? (
        <p className="rapat__error" role="alert">
          Rapatriement impossible : {error}
        </p>
      ) : null}
    </div>
  );
}

/** Ligne « Horaire » : forme connue en clair, sinon l'expression telle que lue. */
function Horaire({ horaire }: { horaire: string | null }) {
  if (horaire === null) return <>inconnu</>;
  const text = describeHoraire(horaire);
  if ('raw' in text) return <span className="mono">{text.raw}</span>;
  return (
    <>
      {text.lead} <b>{text.time}</b>, {text.zone}
    </>
  );
}

/**
 * Bloc « Routine cloud » (panneau Lancement, à la place de « Planification ») : état de la routine lue au dernier rapatriement,
 * horaire, prochain et dernier passage, âge du paquet, marche à suivre quand elle manque, et « Rapatrier ».
 */
export function RoutineCloudBlock({ actionId, cloud, localTask = false, now: nowProp }: { actionId: string; cloud: ActionCloudView; localTask?: boolean; now?: number }) {
  const titleId = useId();
  const now = nowProp ?? Date.now();
  const routine = cloud.routine;
  const name = `iZy OS · ${actionId}`;
  const stale = cloud.paquet ? staleDays(cloud.paquet.construitLe, now) : null;
  const state = routine === null ? 'none' : routine.active === false ? 'off' : 'on';
  const badge = routine === null ? (cloud.luLe === null ? 'Pas encore lue' : 'Pas de routine') : routine.active === false ? 'Désactivée sur claude.ai' : 'Active sur claude.ai';

  const paquetLine = cloud.paquet ? (
    <>
      construit {formatWhen(cloud.paquet.construitLe, now)}
      {cloud.paquet.commit ? (
        <>
          {' '}
          · commit <span className="mono">{cloud.paquet.commit.slice(0, 7)}</span>
        </>
      ) : null}
    </>
  ) : (
    'aucun'
  );

  return (
    <section className="ordre__section routine" aria-labelledby={titleId}>
      <h4 className="ordre__sub" id={titleId}>
        Routine cloud
      </h4>
      <div className="routine__head">
        <span className="badge routine__state" data-state={state}>
          {state === 'off' ? <PauseGlyph /> : <CloudGlyph />}
          {badge}
        </span>
        {routine !== null ? <span className="routine__name">{routine.nom}</span> : null}
      </div>
      {routine !== null ? (
        <dl className="routine__facts">
          <dt>Horaire</dt>
          <dd>
            <Horaire horaire={routine.horaire} />
          </dd>
          <dt>Prochain</dt>
          <dd>
            {routine.active === false ? (
              'aucun tant qu’elle est désactivée'
            ) : routine.prochain ? (
              <>
                <b>{formatWhen(routine.prochain, now)}</b>, poste allumé ou non
              </>
            ) : (
              'aucun connu'
            )}
          </dd>
          <dt>Dernier</dt>
          <dd>
            {cloud.dernier ? (
              <>
                {formatWhen(cloud.dernier.debut, now)} ·{' '}
                <Link to={runPath(cloud.dernier.id)} aria-label={`Ouvrir le run du ${formatWhen(cloud.dernier.debut, now)}`}>
                  <StatusBadge status={cloud.dernier.status} />
                </Link>
              </>
            ) : (
              'aucun run rapatrié'
            )}
          </dd>
          <dt>Paquet</dt>
          <dd>{paquetLine}</dd>
        </dl>
      ) : null}
      {routine === null ? null : stale !== null ? (
        <p className="routine__warn">
          Paquet construit il y a {stale} {stale > 1 ? 'jours' : 'jour'} : la routine travaille sur une consigne et des sujets anciens. La tâche{' '}
          <code>cloud-paquet</code> du Planificateur ne tourne plus.
        </p>
      ) : cloud.paquet === null ? (
        <p className="routine__warn">
          Aucun paquet construit : la routine ne trouvera pas sa consigne. Lancer <code>agenticos cloud paquet {actionId}</code>.
        </p>
      ) : null}
      {localTask ? (
        <p className="routine__warn">
          Une tâche du Planificateur lance aussi cette action sur le poste : les jours où il est allumé, elle tournerait deux fois. La supprimer dans
          « Planification », plus bas.
        </p>
      ) : null}
      {routine !== null && routine.active === false ? (
        <p className="routine__why">Elle se réactive sur claude.ai, dans Routines. iZy OS la relit au prochain rapatriement.</p>
      ) : null}
      {routine === null && cloud.luLe === null ? (
        <p className="routine__why">Aucun rapatriement réussi pour l’instant : les routines de claude.ai n’ont pas encore été lues. « Rapatrier » les lit.</p>
      ) : null}
      {routine === null && cloud.luLe !== null ? (
        <>
          <p className="routine__why">
            Le fournisseur permet à cette action de tourner sur claude.ai, poste éteint. Aucune routine <strong>{name}</strong> n’a été trouvée au dernier
            rapatriement.
          </p>
          <ol className="routine__steps">
            <li>
              Préparer le corps de la routine :<code className="routine__cmd">{prepareCommand(actionId)}</code>
            </li>
            <li>
              Dans une session Claude, demander de créer la routine depuis le fichier <code>{actionId}.routine.json</code> que la commande indique, la relire,
              puis l’approuver.
            </li>
            <li>« Rapatrier » : la routine apparaît ici.</li>
          </ol>
        </>
      ) : null}
      <Rapatrier view={cloud.retrieval} where="action" now={now} />
    </section>
  );
}
