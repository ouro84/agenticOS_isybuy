import { useCallback, useEffect, useState } from 'react';
import type { SyntheticEvent } from 'react';
import type { RunDetail } from '../api.ts';
import { formatCost, formatDate, formatDuration, formatValue } from '../format.ts';
import type { LiveState } from '../liveSteps.ts';
import { shownModelLabel } from '../modelLabel.ts';
import { stepKey } from '../runLive.ts';
import type { StepsDigest } from '../runLive.ts';
import { techSummary } from '../runDetailModel.ts';
import { runPath } from '../routes.ts';
import { Link } from './Link.tsx';
import { RunInstruments } from './RunInstruments.tsx';
import { RunLastAction } from './RunLastAction.tsx';
import { RunStepsList, runStepId } from './RunRecorder.tsx';
import { RunTechFacts } from './RunFiche.tsx';
import { StatusBadge } from './StatusBadge.tsx';
import { Transcript } from './Transcript.tsx';

/** État du repli « Détails techniques » : ouvert ou non, et l'appel où « Approfondir » doit mener. */
export interface TechFold {
  open: boolean;
  focusKey: string | null;
  setOpen: (open: boolean) => void;
  /** Ouvre le repli et met le focus sur l'étape `key`. */
  deepen: (key: string) => void;
  clearFocus: () => void;
}

export function useTechFold(): TechFold {
  const [open, setOpen] = useState(false);
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const deepen = useCallback((key: string) => {
    setOpen(true);
    setFocusKey(key);
  }, []);
  const clearFocus = useCallback(() => setFocusKey(null), []);
  return { open, focusKey, setOpen, deepen, clearFocus };
}

interface RunTechProps {
  run: RunDetail;
  live: LiveState;
  digest: StepsDigest;
  /** Les étapes du run sont lues (en direct dès qu'il a une place ; à la fin, s'il a un transcript). */
  stepsActive: boolean;
  now: number;
  /** Appels en erreur vus dans le fil (résumé du repli). */
  errors: number;
  fold: TechFold;
}

/**
 * « Détails techniques » (#131, decisions.md) : un seul repli pour tout ce qui ne sert pas à décider. Instruments, journal
 * des appels d'outils (il remplace l'enregistreur), fiche technique, métadonnées du CR, relances, transcript. Ouvert par
 * « Approfondir » depuis le fil, il met le focus sur l'appel en erreur.
 */
export function RunTech({ run, live, digest, stepsActive, now, errors, fold }: RunTechProps) {
  const { open, focusKey, clearFocus } = fold;
  const isLive = run.status === 'EN_COURS';
  const stopped = run.status === 'ARRETE' || run.status === 'TIMEOUT';
  const lastStep = digest.last?.step;
  const excludeKey = !isLive && stopped && lastStep ? stepKey(lastStep) : '';
  const frontmatter = run.report ? Object.entries(run.report.frontmatter) : [];
  const hasSteps = stepsActive && (live.status !== 'ready' || digest.rows.length > 0);
  const replays = run.replays ?? [];
  const summary = techSummary({
    live: isLive,
    steps: hasSteps ? digest.steps : 0,
    tools: digest.tools,
    errors,
    duration: isLive || run.durationMs === null ? null : formatDuration(run.durationMs),
    cost: isLive ? null : formatCost(run.costUsd),
  });

  // « Approfondir » : une fois le repli ouvert et le journal rendu, le focus va sur l'appel visé.
  useEffect(() => {
    if (!open || focusKey === null) return undefined;
    const frame = requestAnimationFrame(() => {
      const target = document.getElementById(runStepId(focusKey)) ?? document.getElementById('run-tech-title');
      target?.scrollIntoView({ block: 'center' });
      target?.focus({ preventScroll: true });
      clearFocus();
    });
    return () => cancelAnimationFrame(frame);
  }, [open, focusKey, clearFocus]);

  const onDetailsToggle = (event: SyntheticEvent<HTMLDetailsElement>): void => {
    if (event.currentTarget.open !== open) fold.setOpen(event.currentTarget.open);
  };

  return (
    <details className="panel run-tech" open={open} onToggle={onDetailsToggle}>
      <summary className="run-tech__summary">
        <h2 className="zone-head__title" id="run-tech-title" tabIndex={-1}>
          Détails techniques
        </h2>
        <span className="run-tech__sum">{summary}</span>
      </summary>
      {open ? (
        <div className="run-tech__body">
          {hasSteps && !run.queued ? (
            <RunInstruments digest={digest} now={now} live={isLive} boot={run.facts?.bootMs ?? null} model={shownModelLabel(run.model, run.facts?.requestedModel)} />
          ) : null}

          {hasSteps ? (
            <section className="run-tech__part" aria-labelledby="run-tech-steps">
              <h3 className="run-tech__h" id="run-tech-steps">
                {isLive ? 'Appels d’outils' : 'Étapes du run'}
              </h3>
              {stopped && digest.last ? <RunLastAction item={digest.last} now={Date.parse(run.endedAt ?? '') || now} stopped /> : null}
              <RunStepsList live={live} digest={digest} excludeKey={excludeKey} omitSays={isLive} startedAt={run.startedAt} runId={run.id} />
            </section>
          ) : null}

          <section className="run-tech__part" aria-labelledby="run-tech-facts">
            <h3 className="run-tech__h" id="run-tech-facts">
              Fiche technique
            </h3>
            <RunTechFacts run={run} />
          </section>

          {frontmatter.length > 0 ? (
            <section className="run-tech__part" aria-labelledby="run-tech-meta">
              <h3 className="run-tech__h" id="run-tech-meta">
                Métadonnées du compte rendu
              </h3>
              <dl className="run-kv">
                {frontmatter.map(([key, value]) => (
                  <div className="run-kv__pair" key={key}>
                    <dt>{key}</dt>
                    <dd>{formatValue(value)}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ) : null}

          {replays.length > 0 ? (
            <section className="run-tech__part" aria-labelledby="run-tech-replays">
              <h3 className="run-tech__h" id="run-tech-replays">
                Relances
              </h3>
              <ol className="chainlist">
                {replays.map((item) => (
                  <li key={item.id}>
                    <Link to={runPath(item.id)} className="chainlist__link">
                      <StatusBadge status={item.status} />
                      <span className="chainlist__label">{item.label}</span>
                      <time className="chainlist__date num" dateTime={item.createdAt}>
                        {formatDate(item.createdAt)}
                      </time>
                    </Link>
                  </li>
                ))}
              </ol>
            </section>
          ) : null}

          {run.hasTranscript ? (
            <div className="run-transcript">
              <Transcript runId={run.id} />
            </div>
          ) : run.transcriptPurgedAt ? (
            <p className="run-transcript__purged">
              Journal détaillé purgé le {new Date(run.transcriptPurgedAt).toLocaleDateString('fr-FR')} (rétention des runs) ; le compte rendu reste lisible.
            </p>
          ) : null}
        </div>
      ) : null}
    </details>
  );
}
