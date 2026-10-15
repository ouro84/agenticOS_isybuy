import { ApiError, outputUrl } from '../api.ts';
import type { RunDetail } from '../api.ts';
import { formatCost, formatDate, formatDuration, formatValue, runnerLabel } from '../format.ts';
import { useRun } from '../hooks.ts';
import { homePath, runPath } from '../routes.ts';
import { ErrorBanner } from './ErrorBanner.tsx';
import { Link } from './Link.tsx';
import { Markdown } from './Markdown.tsx';
import { StatusBadge } from './StatusBadge.tsx';
import { Transcript } from './Transcript.tsx';

function Facts({ run }: { run: RunDetail }) {
  const cost = formatCost(run.costUsd);
  return (
    <dl className="facts">
      <div className="fact">
        <dt>Début</dt>
        <dd className="num">{formatDate(run.startedAt ?? run.createdAt)}</dd>
      </div>
      <div className="fact">
        <dt>Durée</dt>
        <dd className="num">{formatDuration(run.durationMs)}</dd>
      </div>
      {cost ? (
        <div className="fact">
          <dt>Coût</dt>
          <dd className="num">{cost}</dd>
        </div>
      ) : null}
      <div className="fact">
        <dt>Fournisseur</dt>
        <dd>{run.provider}</dd>
      </div>
      <div className="fact">
        <dt>Runner</dt>
        <dd>{runnerLabel(run.runner)}</dd>
      </div>
      {run.sessionId ? (
        <div className="fact fact--wide">
          <dt>Session</dt>
          <dd className="mono">{run.sessionId}</dd>
        </div>
      ) : null}
      {run.parentRunId ? (
        <div className="fact fact--wide">
          <dt>Run parent</dt>
          <dd className="mono">
            <Link to={runPath(run.parentRunId)}>{run.parentRunId}</Link>
          </dd>
        </div>
      ) : null}
    </dl>
  );
}

export function RunDetailView({ id }: { id: string }) {
  const { data: run, error, loading } = useRun(id);
  const notFound = error instanceof ApiError && error.status === 404;

  return (
    <main className="page">
      <nav className="crumb">
        <Link to={homePath()} className="crumb__back">
          <span aria-hidden="true">←</span> Historique
        </Link>
      </nav>

      {notFound ? <ErrorBanner title="Run introuvable." detail={id} /> : null}
      {error && !notFound ? (
        <ErrorBanner title="Le serveur AgenticOS ne répond pas." detail="Nouvelle tentative toutes les 5 s." />
      ) : null}
      {loading && !run ? <p className="state">Chargement du run…</p> : null}

      {run ? (
        <>
          <header className="hero">
            <div className="hero__top">
              <StatusBadge status={run.status} />
              {run.legacy ? <span className="chip">hérité</span> : null}
            </div>
            <h1 className="hero__title">{run.label}</h1>
            <p className="hero__action mono">{run.actionId}</p>
            {run.cause ? <p className="hero__cause">{run.cause}</p> : null}
          </header>

          <Facts run={run} />

          <section className="section" aria-labelledby="cr-title">
            <h2 id="cr-title" className="section__title">
              Compte rendu
            </h2>
            {run.report ? (
              <>
                {Object.keys(run.report.frontmatter).length > 0 ? (
                  <dl className="frontmatter">
                    {Object.entries(run.report.frontmatter).map(([key, value]) => (
                      <div className="frontmatter__item" key={key}>
                        <dt>{key}</dt>
                        <dd>{formatValue(value)}</dd>
                      </div>
                    ))}
                  </dl>
                ) : null}
                <Markdown source={run.report.body} />
              </>
            ) : run.reportError ? (
              <p className="state" role="alert">
                {run.reportError === 'absent'
                  ? 'Rapport introuvable : le fichier cité par le journal n’existe plus.'
                  : 'Rapport hors du dossier du journal, non lu.'}
              </p>
            ) : (
              <p className="state">
                {run.status === 'EN_COURS'
                  ? 'Le run est en cours : le compte rendu arrivera à la fin.'
                  : 'Pas de compte rendu pour ce run.'}
              </p>
            )}
          </section>

          {run.outputs.length > 0 ? (
            <section className="section" aria-labelledby="outputs-title">
              <h2 id="outputs-title" className="section__title">
                Fichiers produits
              </h2>
              <ul className="files">
                {run.outputs.map((output) => (
                  <li key={output.n}>
                    <a className="files__link" href={outputUrl(run.id, output.n)} target="_blank" rel="noopener noreferrer">
                      {output.name}
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {run.hasTranscript ? (
            <section className="section">
              <Transcript runId={run.id} />
            </section>
          ) : null}
        </>
      ) : null}
    </main>
  );
}
