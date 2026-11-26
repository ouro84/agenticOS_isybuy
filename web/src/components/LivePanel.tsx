import { providerLabel } from '../provider.ts';
import type { ReactNode } from 'react';
import type { RunDetail } from '../api.ts';
import { formatClock, formatDate } from '../format.ts';
import type { StopControl } from '../hooks.ts';
import type { LiveState } from '../liveSteps.ts';
import { screenTitleRef } from '../routes.ts';
import { bootPending, deadlineScale, formatChrono, formatHm, paramsOf, prettyTool, stepKey, timeOf, timeoutOf } from '../runLive.ts';
import type { StepsDigest } from '../runLive.ts';
import { Gauge } from './Hud.tsx';
import { RankNumber } from './Queue.tsx';
import { RunFiche } from './RunFiche.tsx';
import { RunInstruments } from './RunInstruments.tsx';
import { RunIzyCard, izyStateForRun, useRunLine } from './RunIzy.tsx';
import { RunBoot, RunLastAction } from './RunLastAction.tsx';
import { RunRecorderTrack, RunStepsList } from './RunRecorder.tsx';
import { StatusBadge } from './StatusBadge.tsx';
import { StatusGlyph } from './StatusGlyph.tsx';
import { StopButton } from './StopButton.tsx';

/** Run en file : une phrase, la position, aucune étape fictive. Le rang se met à jour par le flux. */
function QueuedBody({ position }: { position: number | null }) {
  return (
    <div className="run-queue" role="status">
      <StatusGlyph status="EN_COURS" queued className="run-queue__ring" />
      <p className="run-queue__title">
        En attente d’une place
        {position !== null ? (
          <>
            {' ('}
            <RankNumber position={position} />
            {')'}
          </>
        ) : null}
      </p>
      <p className="run-queue__hint">Le run démarre dès qu’une place se libère. Aucune action requise.</p>
    </div>
  );
}

/** Jauge du délai : une case par minute (ou par 5, 10… min pour un long délai), la case qui court à 55 %. */
function Deadline({ elapsed, timeout, start }: { elapsed: number; timeout: number; start: number }) {
  const scale = deadlineScale(timeout);
  const minutes = Math.floor(elapsed / 60_000);
  const total = Math.round(timeout / 60_000);
  return (
    <div className="run-bar__deadline">
      <Gauge total={scale.cells} filled={elapsed / scale.stepMs} current height={20} />
      <p className="run-bar__legend">
        <span>
          {minutes}&nbsp;min écoulées sur {total} · délai à <span className="num">{formatHm(start + timeout)}</span>
        </span>
        <span>{scale.unit}</span>
      </p>
    </div>
  );
}

interface LiveProps {
  run: RunDetail;
  digest: StepsDigest;
  now: number;
}

/**
 * Barre du run en direct (DESIGN.md, Layout > Run), sur toute la largeur : pastille, paramètres, titre,
 * méta | chrono | Arrêter ; dessous la dernière action et la jauge du délai. Elle est commune au run en file et au
 * run actif : le bouton Arrêter garde sa place quand le run démarre, et le focus avec lui.
 */
export function LiveBar({ run, digest, now, stop }: LiveProps & { stop: StopControl }) {
  const queued = run.queued;
  const startedAt = run.startedAt ?? run.createdAt;
  const start = timeOf(startedAt);
  const elapsed = Number.isFinite(start) ? Math.max(0, now - start) : 0;
  const timeout = timeoutOf(run.meta);
  const params = paramsOf(run.meta).slice(0, 2);
  const last = digest.last;
  const lastStep = last?.step;
  const lastResult = lastStep?.kind === 'tool' && lastStep.toolUseId ? digest.results.get(lastStep.toolUseId) : undefined;
  return (
    <section className="panel panel--raised run-bar" data-tick="EN_COURS" aria-labelledby="run-title">
      <div className="run-bar__who">
        <div className="run-bar__tags">
          <StatusBadge status="EN_COURS" queued={queued} position={run.queuePosition} size="lg" />
          {params.map((param) => (
            <span key={param.name} className="chip" title={param.name}>
              {param.value}
            </span>
          ))}
        </div>
        <h1 className="run-bar__title" id="run-title" ref={screenTitleRef} tabIndex={-1}>
          {run.label}
        </h1>
        <p className="run-bar__meta">
          {providerLabel(run.provider)} ·{' '}
          {queued ? (
            <>en file depuis {formatDate(run.createdAt)}</>
          ) : (
            <>
              lancé à <span className="num">{formatClock(startedAt)}</span>
            </>
          )}
        </p>
      </div>
      {queued ? null : (
        <p className="run-bar__timer">
          <span className="num">{formatChrono(elapsed)}</span>
          <small>écoulées</small>
        </p>
      )}
      <div className="run-bar__stop">
        <StopButton control={stop} big />
      </div>
      {queued ? null : bootPending(digest, queued) ? (
        <RunBoot elapsed={elapsed} />
      ) : (
        <RunLastAction item={last} result={lastResult} waiting={last ? stepKey(last.step) === digest.waitingKey : false} now={now} />
      )}
      {!queued && timeout !== null && Number.isFinite(start) ? <Deadline elapsed={elapsed} timeout={timeout} start={start} /> : null}
    </section>
  );
}

/**
 * Corps d'un run en direct : rangée d'instruments, puis l'enregistreur et les étapes précédentes à côté de la fiche
 * et de la carte iZy (`1fr / 400px`, une colonne ≤ 1180 px). `children` : ce qui suit l'enregistreur dans la colonne
 * principale (autorisation d'une suite, transcript…).
 */
export function LiveBody({ run, live, digest, now, children }: LiveProps & { live: LiveState; children?: ReactNode }) {
  const queued = run.queued;
  const startedAt = run.startedAt ?? run.createdAt;
  const lastStep = digest.last?.step;
  const izy = izyStateForRun(run.status, queued);
  const line = useRunLine(queued ? null : 'run_lance', { action: run.label }, `${run.id}:live`);
  const tool = lastStep?.kind === 'tool' ? prettyTool(lastStep.name).short : undefined;
  const excludeKey = lastStep ? stepKey(lastStep) : '';
  const previous = digest.rows.filter(({ step }) => step.kind !== 'init' && stepKey(step) !== excludeKey).length;
  return (
    <>
      {queued ? null : <RunInstruments digest={digest} now={now} />}
      <div className="run-grid">
        <div className="run-main">
          <section className="panel run-recpanel" aria-labelledby="run-rec-title">
            <header className="zone-head">
              <h2 className="zone-head__title" id="run-rec-title">
                Enregistreur
              </h2>
              {queued ? null : (
                <span className="zone-head__count">
                  <span className="zone-head__unit">un trait par appel d’outil, depuis {formatHm(timeOf(startedAt))}</span>
                </span>
              )}
            </header>
            {queued ? (
              <QueuedBody position={run.queuePosition} />
            ) : (
              <>
                <RunRecorderTrack digest={digest} startedAt={startedAt} endedAt={null} live stopped={false} now={now} />
                <div className="run-steps__head">
                  <h3>Étapes précédentes</h3>
                  <span>
                    <span className="num">{previous}</span> + démarrage
                  </span>
                </div>
                <RunStepsList live={live} digest={digest} excludeKey={excludeKey} startedAt={run.startedAt} runId={run.id} />
              </>
            )}
          </section>
          {children}
        </div>
        <aside className="run-side">
          <RunFiche run={run} />
          <RunIzyCard state={izy} tool={tool} line={line} />
        </aside>
      </div>
    </>
  );
}
