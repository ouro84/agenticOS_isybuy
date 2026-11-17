import { motion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { ApiError, outputUrl } from '../api.ts';
import type { RunDetail } from '../api.ts';
import { causeEchoesStatus, formatCost, formatDate, formatDuration, formatValue, runnerLabel } from '../format.ts';
import { useReadControl, useRun, useStopControl } from '../hooks.ts';
import type { ReadControl } from '../hooks.ts';
import { screenTitleRef } from '../routes.ts';
import { ChainList, Lineage } from './Chain.tsx';
import { ErrorBanner } from './ErrorBanner.tsx';
import { LivePanel } from './LivePanel.tsx';
import { Markdown } from './Markdown.tsx';
import { NextActions } from './NextActions.tsx';
import { Proposals } from './Proposals.tsx';
import { StatusBadge } from './StatusBadge.tsx';
import { StatusGlyph } from './StatusGlyph.tsx';
import { Transcript } from './Transcript.tsx';

function Facts({ run }: { run: RunDetail }) {
  const cost = formatCost(run.costUsd);
  const prepare = prepareFact(run.meta);
  return (
    <dl className="facts">
      <div className="fact">
        <dt>{run.queued ? 'En file depuis' : 'Début'}</dt>
        <dd className="num">{formatDate(run.queued ? run.createdAt : (run.startedAt ?? run.createdAt))}</dd>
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
      {prepare ? (
        <div className="fact fact--wide">
          <dt>Préparation</dt>
          <dd>{prepare}</dd>
        </div>
      ) : null}
      {run.sessionId ? (
        <div className="fact fact--wide">
          <dt>Session</dt>
          <dd className="mono">{run.sessionId}</dd>
        </div>
      ) : null}
    </dl>
  );
}

/** Étape de préparation (ADR-0019) en une ligne : issue, durée, code de sortie ; null sans préparation. */
function prepareFact(meta: Record<string, unknown> | null): string | null {
  const prepare = meta?.prepare as { status?: unknown; durationMs?: unknown; exitCode?: unknown } | null | undefined;
  if (!prepare || typeof prepare.status !== 'string') return null;
  const parts = [prepare.status, formatDuration(typeof prepare.durationMs === 'number' ? prepare.durationMs : null)];
  if (typeof prepare.exitCode === 'number') parts.push(`code ${prepare.exitCode}`);
  return parts.join(' · ');
}

/** Ressort du geste « tamponner » (DESIGN.md, Motion). */
const STAMP = { type: 'spring', stiffness: 600, damping: 26 } as const;

/**
 * Plaque de statut du titre. Quand le run passe d'EN_COURS à un statut final pendant que ce détail est ouvert, la
 * plaque finale arrive par « tamponner » (échelle 1,18 et -4°, puis posée), une fois. Ouvrir un run déjà fini ne
 * tamponne rien. En mouvement réduit, `MotionConfig reducedMotion="user"` rend le changement instantané.
 */
function StampedBadge({ run }: { run: RunDetail }) {
  const watched = useRef<{ id: string; live: boolean }>({ id: run.id, live: false });
  const [stamped, setStamped] = useState<string | null>(null);
  const live = run.status === 'EN_COURS' && !run.legacy;

  useEffect(() => {
    if (watched.current.id !== run.id) {
      watched.current = { id: run.id, live };
      setStamped(null);
      return;
    }
    if (live) watched.current.live = true;
    else if (watched.current.live) {
      watched.current.live = false;
      setStamped(run.status);
    }
  }, [run.id, run.status, live]);

  const badge = <StatusBadge status={run.status} queued={run.queued} position={run.queuePosition} />;
  if (stamped !== run.status) return badge;
  return (
    <motion.span
      key={stamped}
      className="stamp"
      initial={{ scale: 1.18, rotate: -4 }}
      animate={{ scale: 1, rotate: 0 }}
      transition={STAMP}
    >
      {badge}
    </motion.span>
  );
}

/** État lu / non lu et bouton inverse. Une erreur de marquage reste discrète : le CR se lit quand même. */
function ReadBar({ control }: { control: ReadControl }) {
  if (!control.markable) return null;
  const isRead = control.readAt !== null;
  return (
    <div className="readbar" data-read={isRead}>
      <span className="readbar__state">
        <span className="readbar__dot" aria-hidden="true" />
        {isRead ? `Lu le ${formatDate(control.readAt)}` : 'Non lu'}
      </span>
      <button type="button" className="btn" disabled={control.busy} onClick={isRead ? control.unread : control.read}>
        {isRead ? 'Marquer non lu' : 'Marquer lu'}
      </button>
      {control.error ? (
        <span className="readbar__error" role="status">
          Marquage impossible : {control.error}
        </span>
      ) : null}
    </div>
  );
}

export function RunDetailView({ id }: { id: string }) {
  const { data: run, error, loading, reload } = useRun(id);
  const notFound = error instanceof ApiError && error.status === 404;
  const readControl = useReadControl(id, run, error !== null);
  const stop = useStopControl(run, reload);
  const stopMessage = stop.error ?? stop.notice;
  const crTitle = useRef<HTMLHeadingElement>(null);

  // Le panneau « En direct » (et son bouton) disparaît au statut final : si le focus est tombé sur <body>, il va au CR.
  useEffect(() => {
    if (!stop.settled) return;
    const focused = document.activeElement;
    if (!focused || focused === document.body) crTitle.current?.focus();
  }, [stop.settled]);

  return (
    <main className="page">
      {notFound ? <ErrorBanner title="Run introuvable." detail={id} /> : null}
      {error && !notFound ? (
        <ErrorBanner title="Le serveur AgenticOS ne répond pas." detail="Reconnexion automatique, nouvelle tentative toutes les 10 s." />
      ) : null}
      {loading && !run ? <p className="state">Chargement du run…</p> : null}

      {run ? (
        <>
          <header className="hero">
            <div className="hero__top">
              <StampedBadge run={run} />
              {run.legacy ? <span className="chip">hérité</span> : null}
            </div>
            <h1 className="hero__title" ref={screenTitleRef} tabIndex={-1}>
              {run.label}
            </h1>
            <p className="hero__action mono">{run.actionId}</p>
            <Lineage run={run} />
            <ReadBar control={readControl} />
          </header>

          {run.cause && !causeEchoesStatus(run.cause, run.status) ? (
            <p className="cause" data-status={run.status}>
              <StatusGlyph status={run.status} still className="cause__glyph" />
              <span className="cause__text">
                <span className="cause__label">Cause</span>
                {run.cause}
              </span>
            </p>
          ) : null}

          <Facts run={run} />

          {/* Zone d'alerte de l'arrêt, toujours montée : un échec d'envoi, ou le 409 « déjà terminé » qui survit au panneau. */}
          {run.legacy ? null : (
            <div className="stopalert" role="alert" data-tone={stop.error ? 'error' : 'info'}>
              {stopMessage ? `${stop.error ? 'Arrêt impossible : ' : ''}${stopMessage}` : null}
            </div>
          )}

          {/* Le panneau vit tant que le run est EN_COURS ; au statut final le détail rechargé montre le CR. */}
          {run.status === 'EN_COURS' && !run.legacy ? (
            <LivePanel runId={run.id} queued={run.queued} queuePosition={run.queuePosition} stop={stop} />
          ) : null}

          <Proposals key={run.id} run={run} reload={reload} />

          <section className="section" aria-labelledby="cr-title">
            <h2 id="cr-title" className="section__title" ref={crTitle} tabIndex={-1}>
              Compte rendu
            </h2>
            {run.report ? (
              <>
                {Object.keys(run.report.frontmatter).length > 0 ? (
                  <details className="meta">
                    <summary className="meta__summary">
                      Métadonnées
                      <span className="section__count num">{Object.keys(run.report.frontmatter).length}</span>
                    </summary>
                    <dl className="facts meta__facts">
                      {Object.entries(run.report.frontmatter).map(([key, value]) => (
                        <div className="fact" key={key}>
                          <dt>{key}</dt>
                          <dd>{formatValue(value)}</dd>
                        </div>
                      ))}
                    </dl>
                  </details>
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
                  ? run.queued
                    ? 'Le run attend une place : le compte rendu arrivera après son exécution.'
                    : 'Le run est en cours : le compte rendu arrivera à la fin.'
                  : 'Pas de compte rendu pour ce run.'}
              </p>
            )}
            <NextActions run={run} reload={reload} />
          </section>

          <ChainList id="children-title" title="Suites" items={run.children} />
          <ChainList id="replays-title" title="Relances" items={run.replays} />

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
