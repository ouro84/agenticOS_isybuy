import { memo, useLayoutEffect, useRef, useState } from 'react';
import type { Step } from '../api.ts';
import { formatBytes, formatClock, plural } from '../format.ts';
import { useLinkState } from '../hooks.ts';
import type { LiveItem, LiveState } from '../liveSteps.ts';
import { prettyTool, shortArg, stepKey, toolFamily } from '../runLive.ts';
import type { StepsDigest } from '../runLive.ts';
import { waitingLocal } from '../skeletons/detailTemplates.ts';
import { Slot } from './Hud.tsx';
import { SkeletonZone } from './Skeleton.tsx';
import { StepsSkeleton } from './skeletons/DetailSkeletons.tsx';
import { StatusGlyph } from './StatusGlyph.tsx';
import { StepIcon } from './StepIcon.tsx';

/** « En haut » de la liste (la plus récente) : à moins de 48 px du début du conteneur. */
const TOP_GAP_PX = 48;

/** Id d'une étape dans la liste des détails techniques : « Approfondir » y met le focus. */
export const runStepId = (key: string): string => `run-step-${key.replace(':', '-')}`;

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

/**
 * Une étape du journal. Texte brut partout : jamais de markdown ni de HTML venant d'un transcript. Chaque ligne porte un
 * id et reçoit le focus par programme : « Approfondir », dans le fil, y mène. Un appel revenu en erreur est surligné.
 */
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
      id={runStepId(stepKey(step))}
      tabIndex={-1}
      className={fresh ? 'run-step run-step--fresh' : 'run-step'}
      data-kind={step.kind}
      data-err={result?.ok === false ? 'true' : undefined}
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
  /** Retire les messages de l'agent (en direct, ils sont déjà dans le fil « Ce que dit Claude »). */
  omitSays?: boolean;
  /** Début du run, pour la ligne « Démarrage » quand le transcript n'en a pas. */
  startedAt: string | null;
  runId: string;
}

/**
 * Journal des étapes (détails techniques), de la plus récente à la plus ancienne ; la dernière ligne est le démarrage.
 * La liste est une région `aria-live="polite"`. Quand Arnaud est descendu dans la liste et qu'une étape arrive, un
 * bouton le ramène en haut.
 */
export function RunStepsList({ live, digest, excludeKey, omitSays = false, startedAt, runId }: StepsListProps) {
  const link = useLinkState();
  const scroller = useRef<HTMLOListElement>(null);
  const seen = useRef(0);
  const [behind, setBehind] = useState(false);

  const rows = digest.rows.filter(({ step }) => stepKey(step) !== excludeKey && !(omitSays && step.kind === 'text'));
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
            aria-label={omitSays ? 'Appels d’outils, le plus récent d’abord' : 'Étapes du run, la plus récente d’abord'}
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
