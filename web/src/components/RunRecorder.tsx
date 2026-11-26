import { memo, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import type { Step } from '../api.ts';
import { formatBytes, formatClock, plural } from '../format.ts';
import { useLinkState } from '../hooks.ts';
import type { LiveItem, LiveState } from '../liveSteps.ts';
import { axisPct, formatHm, prettyTool, recorderAxis, shortArg, stepKey, timeOf, toolFamily } from '../runLive.ts';
import type { RecorderAxis, StepsDigest } from '../runLive.ts';
import { waitingLocal } from '../skeletons/detailTemplates.ts';
import { Slot } from './Hud.tsx';
import { SkeletonZone } from './Skeleton.tsx';
import { StepsSkeleton } from './skeletons/DetailSkeletons.tsx';
import { StatusGlyph } from './StatusGlyph.tsx';
import { StepIcon } from './StepIcon.tsx';

/** « En haut » de la liste (la plus récente) : à moins de 48 px du début du conteneur. */
const TOP_GAP_PX = 48;

const markStyle = (x: number): CSSProperties => ({ '--x': `${x}%` }) as CSSProperties;

/** Repère d'une étape sur l'axe : trait par appel d'outil, case « rapport » par message de l'agent. */
function markOf(step: Step): { kind: string; label: string } {
  switch (step.kind) {
    case 'tool':
      return { kind: 'tool', label: prettyTool(step.name).short };
    case 'text':
      return { kind: 'say', label: 'Rapport d’agent' };
    case 'denied':
      return { kind: 'denied', label: `Permission refusée${step.name ? ` : ${step.name}` : ''}` };
    default:
      return { kind: 'line', label: 'Sortie' };
  }
}

interface TrackProps {
  marks: LiveItem[];
  axis: RecorderAxis;
  /** Clé de la dernière étape, plus haute, en EN_COURS tant que le run tourne. */
  lastKey: string;
  live: boolean;
}

/** Piste et graduations : recalculées quand une étape arrive ou que l'axe s'allonge (une fois par minute). */
const Track = memo(function Track({ marks, axis, lastKey, live }: TrackProps) {
  return (
    <>
      <ul className="run-rec__marks">
        {marks.map(({ step }) => {
          const key = stepKey(step);
          const at = timeOf(step.at);
          if (!Number.isFinite(at)) return null;
          const mark = markOf(step);
          const last = key === lastKey;
          return (
            <li
              key={key}
              className="run-rec__mark"
              data-kind={mark.kind}
              data-last={last ? (live ? 'live' : 'end') : undefined}
              style={markStyle(axisPct(at, axis))}
              title={`${mark.label} · ${formatClock(step.at)}`}
            >
              {mark.kind === 'say' || last ? (
                <span className="run-rec__pin">
                  <StepIcon kind={step.kind} name={step.name} />
                </span>
              ) : null}
              <span className="run-rec__stem" />
            </li>
          );
        })}
      </ul>
      <div className="run-rec__axis">
        {axis.ticks.map((tick) => (
          <span key={tick} className="run-rec__tick num" style={markStyle(axisPct(tick, axis))}>
            {formatHm(tick)}
          </span>
        ))}
      </div>
    </>
  );
});

interface RecorderTrackProps {
  digest: StepsDigest;
  /** Début du run (axe) ; à défaut, la première étape. */
  startedAt: string | null;
  /** Fin du run, ou null en direct. */
  endedAt: string | null;
  live: boolean;
  /** Arrêt du run (ARRETE) : le trait de fin s'appelle « arrêt ». */
  stopped: boolean;
  now: number;
}

/** L'enregistreur (signature de l'écran Run) : axe horaire du run, au moins 4 minutes, une graduation par minute. */
export function RunRecorderTrack({ digest, startedAt, endedAt, live, stopped, now }: RecorderTrackProps) {
  const marks = useMemo(
    () => digest.rows.filter(({ step }) => step.kind === 'tool' || step.kind === 'text' || step.kind === 'line' || step.kind === 'denied'),
    [digest.rows],
  );
  const first = digest.rows[0]?.step.at ?? null;
  const start = timeOf(startedAt ?? first);
  const endAt = live ? now : timeOf(endedAt ?? digest.lastSignAt);
  const end = Number.isFinite(endAt) ? endAt : now;
  // En direct, l'axe ne change qu'à la minute : les repères restent en place, seul « maintenant » avance.
  const bucket = live ? Math.floor(end / 60_000) * 60_000 : end;
  const axis = useMemo(() => recorderAxis(start, bucket, live), [start, bucket, live]);
  if (!Number.isFinite(start)) return null;
  const lastKey = digest.last ? stepKey(digest.last.step) : '';
  const nowPct = axisPct(end, axis);
  return (
    <div className="run-rec" role="img" aria-label={`Enregistreur : ${plural(digest.steps, 'étape', 'étapes')} depuis ${formatHm(start)}`}>
      <Track marks={marks} axis={axis} lastKey={lastKey} live={live} />
      <span className="run-rec__now" data-flip={nowPct > 82 ? 'true' : undefined} style={markStyle(nowPct)}>
        <b>{live ? 'maintenant' : stopped ? 'arrêt' : 'fin'}</b>
      </span>
    </div>
  );
}

function ResultPill({ result }: { result: Step }) {
  const ok = result.ok !== false;
  const size = formatBytes(result.bytes);
  return (
    <span className="run-pill" data-ok={ok}>
      <StatusGlyph status={ok ? 'OK' : 'ECHEC'} />
      {ok ? 'ok' : 'erreur'}
      {size ? <span className="run-pill__size num">{size}</span> : null}
    </span>
  );
}

interface RowProps {
  item: LiveItem;
  result: Step | undefined;
  waiting: boolean;
}

/** Une étape précédente. Texte brut partout : jamais de markdown ni de HTML venant d'un transcript. */
const StepRow = memo(function StepRow({ item, result, waiting }: RowProps) {
  const { step, fresh } = item;
  let main;
  switch (step.kind) {
    case 'init':
      main = (
        <span className="run-step__tool">
          <b>Démarrage</b>
          {step.model ? <span className="mono">{step.model}</span> : null}
        </span>
      );
      break;
    case 'tool': {
      const tool = prettyTool(step.name);
      const arg = shortArg(step.summary);
      main = (
        <>
          <span className="run-step__tool">
            <b className="mono">{tool.short}</b>
            <span>{toolFamily(step.name).label}</span>
          </span>
          <span className="run-step__arg" title={step.summary}>
            {arg}
          </span>
          {result ? <ResultPill result={result} /> : waiting ? <span className="run-step__wait">en attente</span> : null}
        </>
      );
      break;
    }
    case 'result':
      main = (
        <>
          <span className="run-step__tool">
            <b>Résultat</b>
          </span>
          <span className="run-step__arg" />
          <ResultPill result={step} />
        </>
      );
      break;
    case 'text':
      main = <q className="run-step__say">{(step.text ?? '').trim()}</q>;
      break;
    case 'denied':
      main = (
        <>
          <span className="run-step__tool">
            <b>Permission refusée</b>
            {step.name ? <span className="mono">{step.name}</span> : null}
          </span>
          <span className="run-step__arg" title={step.summary}>
            {shortArg(step.summary)}
          </span>
        </>
      );
      break;
    case 'end':
      main = (
        <span className="run-step__tool">
          <b>Fin du run</b>
          {step.status ? <span className="mono">{step.status}</span> : null}
        </span>
      );
      break;
    default:
      main = <span className="run-step__line mono">{step.text}</span>;
  }
  return (
    <li
      className={fresh ? 'run-step run-step--fresh' : 'run-step'}
      data-kind={step.kind}
      data-nested={step.parentToolUseId ? 'true' : undefined}
      data-stream={step.stream}
    >
      <time className="run-step__time num" dateTime={step.at}>
        {formatClock(step.at)}
      </time>
      <Slot size={28} report={step.kind === 'text'} className="run-step__slot">
        <StepIcon kind={step.kind} name={step.name} />
      </Slot>
      {main}
    </li>
  );
});

interface StepsListProps {
  live: LiveState;
  digest: StepsDigest;
  /** Clé de l'étape montrée en « Dernière action », retirée de la liste. */
  excludeKey: string;
  /** Début du run, pour la ligne « Démarrage » quand le transcript n'en a pas. */
  startedAt: string | null;
  runId: string;
}

/**
 * Étapes précédentes, de la plus récente à la plus ancienne ; la dernière ligne est le démarrage. La liste est une
 * région `aria-live="polite"`. Quand Arnaud est descendu dans la liste et qu'une étape arrive, un bouton le ramène
 * en haut.
 */
export function RunStepsList({ live, digest, excludeKey, startedAt, runId }: StepsListProps) {
  const link = useLinkState();
  const scroller = useRef<HTMLOListElement>(null);
  const seen = useRef(0);
  const [behind, setBehind] = useState(false);

  const rows = digest.rows.filter(({ step }) => stepKey(step) !== excludeKey);
  const hasInit = rows.some(({ step }) => step.kind === 'init');
  const total = live.items.length + live.hidden;

  useLayoutEffect(() => {
    const grew = total !== seen.current;
    const first = seen.current === 0;
    seen.current = total;
    const el = scroller.current;
    if (!grew || first || !el) return;
    if (el.scrollTop > TOP_GAP_PX) setBehind(true);
  }, [total]);

  const onScroll = (): void => {
    if ((scroller.current?.scrollTop ?? 0) <= TOP_GAP_PX) setBehind(false);
  };

  return (
    <>
      {link === 'offline' ? (
        <p className="run-note" role="status">
          Flux interrompu : reconnexion automatique, relecture toutes les 10 s en attendant.
        </p>
      ) : null}
      {live.error && live.status !== 'unavailable' ? (
        <p className="run-note" role="status">
          Lecture des étapes interrompue : {live.error}
        </p>
      ) : null}
      {live.status === 'unavailable' ? (
        <p className="run-empty" role="alert">
          Suivi des étapes indisponible pour ce run{live.error ? ` : ${live.error}` : ''}.
        </p>
      ) : (
        <SkeletonZone waiting={waitingLocal(live.status === 'loading', link)} label="des étapes" skeleton={<StepsSkeleton />}>
          {live.status === 'loading' ? (
            // Hors ligne, pas de squelette (D141) : la phrase seule reste.
            <p className="run-empty">Chargement des étapes…</p>
          ) : (
        <div className="run-steps__frame">
          <ol
            ref={scroller}
            className="run-steps"
            aria-live="polite"
            aria-relevant="additions"
            aria-label="Étapes précédentes, la plus récente d’abord"
            tabIndex={0}
            onScroll={onScroll}
          >
            {[...rows].reverse().map((item) => {
              const { step } = item;
              const key = stepKey(step);
              return (
                <StepRow
                  key={key}
                  item={item}
                  result={step.kind === 'tool' && step.toolUseId ? digest.results.get(step.toolUseId) : undefined}
                  waiting={key === digest.waitingKey}
                />
              );
            })}
            {live.hidden > 0 ? (
              <li className="run-step run-step--hidden">{plural(live.hidden, 'étape plus ancienne masquée', 'étapes plus anciennes masquées')}</li>
            ) : null}
            {!hasInit && live.hidden === 0 && startedAt ? (
              <li className="run-step" data-kind="init">
                <time className="run-step__time num" dateTime={startedAt}>
                  {formatClock(startedAt)}
                </time>
                <Slot size={28} className="run-step__slot">
                  <StepIcon kind="init" />
                </Slot>
                <span className="run-step__tool">
                  <b>Démarrage</b>
                  <span className="mono">run {runId.slice(-4)}</span>
                </span>
              </li>
            ) : null}
          </ol>
          {behind ? (
            <button
              type="button"
              className="btn btn--sm run-steps__more"
              onClick={() => {
                setBehind(false);
                scroller.current?.scrollTo({ top: 0, behavior: 'auto' });
              }}
            >
              Nouvelles étapes
            </button>
          ) : null}
        </div>
          )}
        </SkeletonZone>
      )}
    </>
  );
}
