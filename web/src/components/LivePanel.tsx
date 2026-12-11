import type { ReactNode } from 'react';
import type { RunDetail } from '../api.ts';
import { formatClock, formatDate } from '../format.ts';
import type { StopControl } from '../hooks.ts';
import type { LiveState } from '../liveSteps.ts';
import { screenTitleRef } from '../routes.ts';
import { SIGN_ALERT_MS, deadlineProgress } from '../runDetailModel.ts';
import type { FeedItem } from '../runDetailModel.ts';
import { bootPending, formatChrono, formatHm, prettyTool, stepKey, timeOf } from '../runLive.ts';
import { outputGroupsOf } from '../runOutputsModel.ts';
import type { StepsDigest } from '../runLive.ts';
import { RankNumber } from './Queue.tsx';
import { RunOutputs } from './OutputRow.tsx';
import { RunFeed } from './RunFeed.tsx';
import { RunFiche } from './RunFiche.tsx';
import { RunIzyCard, izyStateForRun, useRunLine } from './RunIzy.tsx';
import { RunBoot, RunLastAction } from './RunLastAction.tsx';
import { RunTech } from './RunTech.tsx';
import type { TechFold } from './RunTech.tsx';
import { StatusBadge } from './StatusBadge.tsx';
import { StatusGlyph } from './StatusGlyph.tsx';
import { StopButton } from './StopButton.tsx';
import { SubjectBadge } from './SubjectBadge.tsx';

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

/** Jauge fine du délai : « 12 min sur 45 · délai à 11:16 », le run s'arrête seul au délai. */
function Deadline({ elapsed, timeout, start }: { elapsed: number; timeout: number; start: number }) {
  const { minutes, total, pct } = deadlineProgress(elapsed, timeout);
  return (
    <div className="run-bar__deadline">
      <span className="run-bar__track" aria-hidden="true">
        <span className="run-bar__fill" style={{ inlineSize: `${pct}%` }} />
      </span>
      <p className="run-bar__legend">
        <span>
          <span className="num">{minutes}</span>&nbsp;min sur <span className="num">{total}</span> · délai à <span className="num">{formatHm(start + timeout)}</span>
        </span>
        <span>le run s’arrête seul au délai</span>
      </p>
    </div>
  );
}

/**
 * Barre du run en direct (#131) : pastille, paramètres, titre, heure de lancement et sujet | chrono | Arrêter ; dessous
 * la dernière action en clair, l'alerte « aucun signe » au-delà de 5 min, et la jauge fine du délai. Commune au run en
 * file et au run actif : le bouton Arrêter garde sa place quand le run démarre, et le focus avec lui. Le fournisseur
 * n'y figure plus (détails techniques).
 */
export function LiveBar({ run, digest, now, stop }: { run: RunDetail; digest: StepsDigest; now: number; stop: StopControl }) {
  const queued = run.queued === true;
  const startedAt = run.startedAt ?? run.createdAt;
  const start = timeOf(startedAt);
  const elapsed = Number.isFinite(start) ? Math.max(0, now - start) : 0;
  const timeout = run.facts?.timeoutMs ?? null;
  const params = (run.facts?.params ?? []).slice(0, 2);
  const last = digest.last;
  const lastStep = last?.step;
  const lastResult = lastStep?.kind === 'tool' && lastStep.toolUseId ? digest.results.get(lastStep.toolUseId) : undefined;
  const signAt = timeOf(digest.lastSignAt);
  const silent = !queued && Number.isFinite(signAt) && now - signAt > SIGN_ALERT_MS;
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
          {queued ? (
            <>en file depuis {formatDate(run.createdAt)}</>
          ) : (
            <>
              lancé à <span className="num">{formatClock(startedAt)}</span>
            </>
          )}
          {run.subject ? (
            <>
              {' · sujet '}
              <SubjectBadge attachment={run.subject} />
            </>
          ) : null}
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
      {silent ? (
        <p className="run-bar__silent" role="status">
          <StatusGlyph status="TIMEOUT" />
          <span>
            Aucun signe de l’agent depuis plus de 5 min (dernier à <span className="num">{formatHm(signAt)}</span>). Il peut attendre
            une longue commande ; sinon, l’arrêter.
          </span>
        </p>
      ) : null}
      {!queued && timeout !== null && Number.isFinite(start) ? <Deadline elapsed={elapsed} timeout={timeout} start={start} /> : null}
    </section>
  );
}

interface LiveBodyProps {
  run: RunDetail;
  live: LiveState;
  digest: StepsDigest;
  now: number;
  feed: FeedItem[];
  errors: number;
  fold: TechFold;
  /** Ce qui suit le fil dans la colonne principale (autorisation d'une suite…). */
  children?: ReactNode;
}

/**
 * Corps d'un run en direct (#131) : le fil « Ce que dit Claude », puis les détails techniques repliés, à côté de la
 * fiche et de la carte iZy (`1fr / 400px`, une colonne ≤ 1180 px).
 */
export function LiveBody({ run, live, digest, now, feed, errors, fold, children }: LiveBodyProps) {
  const queued = run.queued;
  const lastStep = digest.last?.step;
  const izy = izyStateForRun(run.status, queued);
  const line = useRunLine(queued ? null : 'run_lance', { action: run.label }, `${run.id}:live`);
  const tool = lastStep?.kind === 'tool' ? prettyTool(lastStep.name).short : undefined;
  return (
    <div className="run-grid">
      <div className="run-main">
        {queued ? (
          <section className="panel" aria-label="File d’attente">
            <QueuedBody position={run.queuePosition ?? null} />
          </section>
        ) : (
          <RunFeed feed={feed} live onDeepen={fold.deepen} />
        )}
        {children}
        <RunTech run={run} live={live} digest={digest} stepsActive={!queued} now={now} errors={errors} fold={fold} />
      </div>
      <aside className="run-side">
        <RunFiche run={run} />
        {outputGroupsOf(run).length > 0 ? <RunOutputs run={run} /> : null}
        <RunIzyCard state={izy} tool={tool} line={line} />
      </aside>
    </div>
  );
}
