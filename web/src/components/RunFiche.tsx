import { providerLabel } from '../provider.ts';
import type { ReactNode } from 'react';
import type { PrepareFact, RunDetail } from '../api.ts';
import { formatCost, formatDate, formatDuration, runnerLabel } from '../format.ts';
import { costByModelLines, shownModelLabel } from '../modelLabel.ts';
import type { ReadControl } from '../hooks.ts';
import { autoReadTitle } from '../autoRead.ts';
import { BOOT_SLOW_MS, formatBoot } from '../runLive.ts';
import { launchedByText } from '../historyRow.ts';
import { Lineage } from './Chain.tsx';
import { CloudGlyph } from './CloudBits.tsx';
import { Link } from './Link.tsx';
import { runPath } from '../routes.ts';
import { RunSubjectRow } from './RunSubject.tsx';

/** Étape de préparation (ADR-0019) en une ligne : issue, durée, code de sortie ; null sans préparation. */
function prepareFact(prepare: PrepareFact | null | undefined): string | null {
  if (!prepare) return null;
  const parts = [prepare.status, formatDuration(prepare.durationMs)];
  if (prepare.exitCode !== null) parts.push(`code ${prepare.exitCode}`);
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
      <span className="run-read__state" title={control.autoRead ? autoReadTitle(control.autoRead) : undefined}>
        {isRead ? null : <span className="lamp" aria-hidden="true" />}
        {control.autoRead ? 'Lu d’office' : isRead ? `Lu le ${formatDate(control.readAt)}` : 'Non lu'}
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

/**
 * Fiche du run, réduite (#131) : ce qui situe le run pour un PO. Paramètres, sujet, début, filiation (« Suite de… »),
 * état de lecture. Fournisseur, runner, session, délai et coût sont dans la fiche technique (`RunTechFacts`), repliée.
 */
export function RunFiche({ run, read }: { run: RunDetail; read?: ReadControl }) {
  const params = run.facts?.params ?? [];
  return (
    <section className="panel run-fiche" aria-labelledby="run-fiche-title">
      <header className="zone-head">
        <h2 className="zone-head__title" id="run-fiche-title">
          Fiche
        </h2>
      </header>
      <dl className="run-kv">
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
        {run.subject ? <RunSubjectRow attachment={run.subject} params={params} /> : null}
        <Row k={run.queued ? 'En file depuis' : 'Début'}>
          <span className="num">{formatDate(run.queued ? run.createdAt : (run.startedAt ?? run.createdAt))}</span>
          {run.cloud?.kind === 'passage' ? <span className="run-kv__note">passage de la routine, sans dépôt</span> : null}
        </Row>
      </dl>
      <Lineage run={run} />
      {read ? <ReadBar control={read} /> : null}
    </section>
  );
}

/**
 * Fiche technique (détails techniques, #131) : action, fournisseur, runner, exécution, délai accordé, durée, coût,
 * modèle, préparation, démarrage, session. Rien ici ne sert à décider ; tout reste lisible pour comprendre un run.
 */
export function RunTechFacts({ run }: { run: RunDetail }) {
  // Faits projetés par le serveur (ADR-0060).
  const facts = run.facts;
  const timeout = facts?.timeoutMs ?? null;
  const model = shownModelLabel(run.model, facts?.requestedModel) ?? facts?.requestedModel ?? null;
  const prepare = prepareFact(facts?.prepare);
  const boot = facts?.bootMs ?? null;
  const final = run.status !== 'EN_COURS';
  const cost = formatCost(run.costUsd);
  const byModel = costByModelLines(run.costByModel);
  return (
    <dl className="run-kv run-tech__facts">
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
      {run.automatic === 'declencheur' ? <Row k="Déclencheur">{launchedBy(run)}</Row> : null}
      {timeout !== null && !run.cloud ? (
        <Row k="Délai accordé">
          <span className="num">{formatDuration(timeout)}</span>
        </Row>
      ) : null}
      {final && run.cloud?.kind !== 'passage' ? (
        <Row k="Durée">
          <span className="num">{formatDuration(run.durationMs)}</span>
        </Row>
      ) : null}
      {final ? (
        <Row k="Coût">
          <span className="num">{cost ?? 'non mesuré'}</span>
          {byModel.length > 0 ? <span className="run-kv__note">{byModel.join(' · ')}</span> : null}
        </Row>
      ) : null}
      {run.cloud ? <CloudRows run={run} /> : null}
      {model ? <Row k="Modèle">{model}</Row> : null}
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
  );
}
