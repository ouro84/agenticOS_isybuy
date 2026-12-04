import { providerLabel } from '../provider.ts';
import type { ReactNode } from 'react';
import type { RunDetail } from '../api.ts';
import { formatDate, formatDuration, runnerLabel } from '../format.ts';
import type { ReadControl } from '../hooks.ts';
import { BOOT_SLOW_MS, bootOf, formatBoot, modelOf, paramsOf, timeoutOf } from '../runLive.ts';
import { launchedByText } from '../historyRow.ts';
import { Lineage } from './Chain.tsx';
import { CloudGlyph } from './CloudBits.tsx';
import { Link } from './Link.tsx';
import { runPath } from '../routes.ts';
import { RunSubjectRow } from './RunSubject.tsx';

/** Étape de préparation (ADR-0019) en une ligne : issue, durée, code de sortie ; null sans préparation. */
function prepareFact(meta: Record<string, unknown> | null): string | null {
  const prepare = meta?.prepare as { status?: unknown; durationMs?: unknown; exitCode?: unknown } | null | undefined;
  if (!prepare || typeof prepare.status !== 'string') return null;
  const parts = [prepare.status, formatDuration(typeof prepare.durationMs === 'number' ? prepare.durationMs : null)];
  if (typeof prepare.exitCode === 'number') parts.push(`code ${prepare.exitCode}`);
  return parts.join(' · ');
}

function Row({ k, children, mono = false }: { k: string; children: ReactNode; mono?: boolean }) {
  return (
    <>
      <dt>{k}</dt>
      <dd className={mono ? 'mono' : undefined}>{children}</dd>
    </>
  );
}

/** État lu / non lu et bouton inverse. Une erreur de marquage reste discrète : le CR se lit quand même. */
function ReadBar({ control }: { control: ReadControl }) {
  if (!control.markable) return null;
  const isRead = control.readAt !== null;
  return (
    <div className="run-read" data-read={isRead}>
      <span className="run-read__state">
        {isRead ? null : <span className="lamp" aria-hidden="true" />}
        {isRead ? `Lu le ${formatDate(control.readAt)}` : 'Non lu'}
      </span>
      <button
        type="button"
        className="btn btn--sm"
        aria-disabled={control.busy ? 'true' : undefined}
        onClick={() => {
          if (!control.busy) (isRead ? control.unread : control.read)();
        }}
      >
        {isRead ? 'Marquer non lu' : 'Marquer lu'}
      </button>
      {control.error ? (
        <span className="run-read__error" role="status">
          Marquage impossible : {control.error}
        </span>
      ) : null}
    </div>
  );
}

/** Rangées d'un run rapatrié (ADR-0056) : où il a tourné, le paquet qu'il a lu, le run qui l'a rapatrié. */
function CloudRows({ run }: { run: RunDetail }) {
  const cloud = run.cloud!;
  const retrieval = run.cloudRetrieval ?? null;
  return (
    <>
      <Row k="Paquet">
        {cloud.paquet ? (
          <>
            <span className="num">construit {formatDate(cloud.paquet.construitLe)}</span>
            <span className="run-kv__note">
              empreinte <span className="mono">{cloud.paquet.empreinte}</span>
            </span>
          </>
        ) : (
          'inconnu : rien n’a été déposé'
        )}
      </Row>
      <Row k="Rapatrié">
        <span className="num">{formatDate(cloud.rapatrieLe)}</span>
        {retrieval ? (
          <>
            , par <Link to={runPath(retrieval.id)}>{retrieval.label}</Link>
          </>
        ) : null}
      </Row>
    </>
  );
}

const launchedBy = (run: RunDetail) => <span className="run-kv__value">{launchedByText(run.automaticSource, run.automaticKey)}</span>;

/** Fiche du run (colonne latérale) : action, fournisseur, paramètres, horaires, délai, session, filiation, lecture. */
export function RunFiche({ run, read }: { run: RunDetail; read?: ReadControl }) {
  const params = paramsOf(run.meta);
  const timeout = timeoutOf(run.meta);
  const model = modelOf(run.meta);
  const prepare = prepareFact(run.meta);
  const boot = bootOf(run.meta);
  const final = run.status !== 'EN_COURS';
  return (
    <section className="panel run-fiche" aria-labelledby="run-fiche-title">
      <header className="zone-head">
        <h2 className="zone-head__title" id="run-fiche-title">
          Fiche
        </h2>
      </header>
      <dl className="run-kv">
        <Row k="Action" mono>
          {run.actionId}
        </Row>
        <Row k="Fournisseur">{providerLabel(run.provider)}</Row>
        <Row k="Runner">{runnerLabel(run.runner)}</Row>
        {run.cloud ? (
          <Row k="Exécution">
            <span className="cloudrow">
              <CloudGlyph />
              Dans le cloud, sur claude.ai
            </span>
            <span className="run-kv__note">routine « iZy OS · {run.actionId} »</span>
          </Row>
        ) : null}
        {params.length > 0 ? (
          <Row k={params.length > 1 ? 'Paramètres' : 'Paramètre'}>
            <ul className="run-kv__params">
              {params.map((param) => (
                <li key={param.name}>
                  <span className="mono">{param.name}</span> = <span className="run-kv__value">{param.value}</span>
                </li>
              ))}
            </ul>
          </Row>
        ) : null}
        {run.automatic === 'declencheur' ? <Row k="Déclencheur">{launchedBy(run)}</Row> : null}
        {run.subject ? <RunSubjectRow attachment={run.subject} params={params} /> : null}
        <Row k={run.queued ? 'En file depuis' : 'Début'}>
          <span className="num">{formatDate(run.queued ? run.createdAt : (run.startedAt ?? run.createdAt))}</span>
          {run.cloud?.kind === 'passage' ? <span className="run-kv__note">passage de la routine, sans dépôt</span> : null}
        </Row>
        {final && run.cloud?.kind !== 'passage' ? (
          <Row k="Durée">
            <span className="num">{formatDuration(run.durationMs)}</span>
          </Row>
        ) : null}
        {timeout !== null && !run.cloud ? (
          <Row k="Délai accordé">
            <span className="num">{formatDuration(timeout)}</span>
          </Row>
        ) : null}
        {run.cloud ? <CloudRows run={run} /> : null}
        {model ? (
          <Row k="Modèle" mono>
            {model}
          </Row>
        ) : null}
        {prepare ? <Row k="Préparation">{prepare}</Row> : null}
        {boot !== null ? (
          <Row k="Démarrage">
            <span className="num" title="Du lancement de claude à son premier événement (system/init)">{formatBoot(boot)}</span>
            {boot >= BOOT_SLOW_MS ? ' · lent' : null}
          </Row>
        ) : null}
        {run.sessionId ? (
          <Row k="Session" mono>
            <span className="run-kv__session">{run.sessionId}</span>
          </Row>
        ) : null}
      </dl>
      <Lineage run={run} />
      {read ? <ReadBar control={read} /> : null}
    </section>
  );
}
