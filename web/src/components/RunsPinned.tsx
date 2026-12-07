// Runs en cours, épinglés en tête de l'écran Runs (#131, ADR-0058) : l'écran « Run en direct » séparé disparaît. Un panneau
// par run : statut, titre et paramètre, sujet, dernière action en clair, chrono et jauge fine du délai, Suivre et Arrêter.
// Le détail (déroulé, instruments) reste sur la page du run. Les runs en file d'attente n'ont ni chrono ni dernière action.
import type { RunsSubjectRef, RunSummary } from '../api.ts';
import { paramText, subjectChip } from '../historyRow.ts';
import { agoShort, useNow } from '../homeData.ts';
import { useRun, useStopControl } from '../hooks.ts';
import { useLiveSteps } from '../liveSteps.ts';
import { deadlineProgress, lastActionText } from '../runDetailModel.ts';
import { timeoutOf } from '../runLive.ts';
import { lastStepOf, elapsedClock } from '../runsModel.ts';
import { runPath, subjectPath } from '../routes.ts';
import { Link } from './Link.tsx';
import { StatusBadge } from './StatusBadge.tsx';
import { StopButton } from './StopButton.tsx';

const CLOCK_TICK_MS = 1000;

interface Props {
  runs: readonly RunSummary[];
  subjects: readonly RunsSubjectRef[];
}

export function RunsPinned({ runs, subjects }: Props) {
  const now = useNow(CLOCK_TICK_MS);
  if (runs.length === 0) return null;
  return (
    <section className="runpins" aria-label={runs.length > 1 ? `${runs.length} runs en cours` : 'Run en cours'}>
      {runs.map((run) => (
        <PinnedRun key={run.id} run={run} subjects={subjects} now={now} />
      ))}
    </section>
  );
}

function PinnedRun({ run, subjects, now }: { run: RunSummary; subjects: readonly RunsSubjectRef[]; now: number }) {
  const detail = useRun(run.id);
  const live = useLiveSteps(run.id, !run.queued);
  const stop = useStopControl(detail.data, detail.reload);
  const param = run.paramPreview ? paramText(run.paramPreview) : null;
  const subject = subjectChip(run, subjects);
  const started = Date.parse(run.startedAt ?? run.createdAt);
  const elapsed = Number.isNaN(started) ? 0 : now - started;
  const timeout = detail.data ? timeoutOf(detail.data.meta) : null;
  const gauge = !run.queued && timeout ? deadlineProgress(elapsed, timeout) : null;
  const last = lastStepOf(live.items.map((item) => item.step));
  const said = last ? lastActionText(last) : null;
  const lastAt = last ? Date.parse(last.at) : Number.NaN;
  const titleId = `runpin-${run.id}`;

  return (
    <article className="panel panel--raised runpin" data-tick="EN_COURS" aria-labelledby={titleId}>
      <span className="runpin__status">
        <StatusBadge status={run.status} queued={run.queued} />
      </span>
      <div className="runpin__main">
        <h2 className="runpin__title" id={titleId}>
          <Link to={runPath(run.id)} className="runpin__link">
            {run.label}
          </Link>
          {param ? (
            <span className="runpin__param" title={run.paramPreview?.name}>
              <span className="visually-hidden">{run.paramPreview?.name} : </span>
              {param.text}
            </span>
          ) : null}
        </h2>
        <p className="runpin__say">
          {run.queued ? (
            <>En file d’attente{run.queuePosition ? `, position ${run.queuePosition}` : ''} : il démarre dès qu’une place se libère.</>
          ) : said ? (
            <>
              <span className="runpin__k">{run.stopRequestedAt ? 'Dernière action avant l’arrêt :' : 'Dernière action :'}</span>{' '}
              {said.kind === 'say' ? <q className="runpin__quote">{said.text}</q> : said.text}
              {Number.isNaN(lastAt) ? null : <span className="runpin__age num"> · {agoShort(lastAt, now)}</span>}
            </>
          ) : (
            <span className="runpin__k">L’agent démarre…</span>
          )}
        </p>
        {subject ? (
          <Link to={subjectPath(subject.id)} className="hrow__subject runpin__subject" title={subject.label}>
            <span className="hrow__stext">{subject.label}</span>
            <span className="visually-hidden"> : ouvrir le sujet</span>
          </Link>
        ) : null}
      </div>
      {run.queued ? null : (
        <p className="runpin__clock">
          <span className="num" role="timer" aria-label={`${Math.floor(elapsed / 60_000)} min écoulées`}>
            {elapsedClock(elapsed)}
          </span>
          {gauge ? <small aria-hidden="true">sur {gauge.total} min</small> : null}
        </p>
      )}
      <div className="runpin__acts">
        <Link to={runPath(run.id)} className="btn">
          Suivre
          <span className="visually-hidden"> le run {run.label}</span>
        </Link>
        {detail.data ? <StopButton control={stop} /> : null}
      </div>
      {gauge ? (
        <div className="runpin__gauge" role="img" aria-label={`${gauge.minutes} minutes écoulées sur ${gauge.total}`}>
          <i style={{ width: `${gauge.pct}%` }} />
        </div>
      ) : null}
    </article>
  );
}
