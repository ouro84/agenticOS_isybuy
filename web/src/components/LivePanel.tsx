import { motion, useReducedMotion } from 'motion/react';
import { memo, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Step } from '../api.ts';
import { formatBytes, formatClock, motionSeconds, plural } from '../format.ts';
import { useLinkState } from '../hooks.ts';
import type { StopControl } from '../hooks.ts';
import { useLiveSteps } from '../liveSteps.ts';
import type { LiveItem, LiveState } from '../liveSteps.ts';
import { Activity } from './Activity.tsx';
import { RankNumber } from './Queue.tsx';
import { StatusGlyph } from './StatusGlyph.tsx';
import { StepIcon } from './StepIcon.tsx';
import { StopButton } from './StopButton.tsx';

/** « En bas » : à moins de 48 px de la fin du conteneur. */
const BOTTOM_GAP_PX = 48;

function ResultPill({ result }: { result: Step }) {
  const ok = result.ok !== false;
  const size = formatBytes(result.bytes);
  return (
    <span className="pill" data-ok={ok}>
      <StatusGlyph status={ok ? 'OK' : 'ECHEC'} />
      {ok ? 'ok' : 'erreur'}
      {size ? <span className="pill__size num">{size}</span> : null}
    </span>
  );
}

interface StepRowProps {
  item: LiveItem;
  /** Résultat rattaché à cet appel d'outil (par `toolUseId`). */
  result: Step | undefined;
  /** Dernier appel sans retour : le run attend sa réponse. */
  waiting: boolean;
}

/** Texte brut partout : jamais de markdown ni de HTML venant d'un transcript. */
const StepRow = memo(function StepRow({ item, result, waiting }: StepRowProps) {
  const { step, fresh } = item;
  const attrs = {
    className: 'step',
    'data-kind': step.kind,
    'data-nested': step.parentToolUseId ? 'true' : undefined,
    'data-stream': step.stream,
  };

  let body;
  switch (step.kind) {
    case 'init':
      body = (
        <p className="step__head">
          <span className="step__title">Run démarré</span>
          {step.model ? <span className="step__meta mono">{step.model}</span> : null}
        </p>
      );
      break;
    case 'tool':
      body = (
        <>
          <p className="step__head">
            <span className="step__name mono">{step.name ?? 'outil'}</span>
            {result ? <ResultPill result={result} /> : waiting ? <span className="step__wait">en attente du résultat</span> : null}
          </p>
          {step.summary ? <p className="step__summary mono">{step.summary}</p> : null}
        </>
      );
      break;
    case 'result':
      body = (
        <p className="step__head">
          <span className="step__title">Résultat</span>
          <ResultPill result={step} />
        </p>
      );
      break;
    case 'text':
      body = <p className="step__text">{step.text}</p>;
      break;
    case 'denied':
      body = (
        <>
          <p className="step__head">
            <span className="step__title">Permission refusée</span>
            {step.name ? <span className="step__name mono">{step.name}</span> : null}
          </p>
          {step.summary ? <p className="step__summary mono">{step.summary}</p> : null}
        </>
      );
      break;
    case 'end':
      body = (
        <p className="step__head">
          <span className="step__title">Fin du run</span>
          {step.status ? <span className="step__meta mono">{step.status}</span> : null}
        </p>
      );
      break;
    default:
      body = <p className="step__line mono">{step.text}</p>;
  }

  const content = (
    <>
      <span className="step__icon">
        <StepIcon kind={step.kind} />
      </span>
      <div className="step__body">{body}</div>
      <time className="step__time num" dateTime={step.at}>
        {formatClock(step.at)}
      </time>
    </>
  );

  // Apparition en opacité seule, sans `layout` : la liste peut compter 2 000 lignes.
  return fresh ? (
    <motion.li
      {...attrs}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: motionSeconds('--motion-base'), ease: [0.16, 1, 0.3, 1] }}
    >
      {content}
    </motion.li>
  ) : (
    <li {...attrs}>{content}</li>
  );
});

interface LivePanelProps {
  runId: string;
  /** Run en file : pas encore de worker actif, donc ni étapes ni flux à suivre. */
  queued: boolean;
  queuePosition: number | null;
  stop: StopControl;
}

/**
 * Panneau « En direct » d'un run non final. L'en-tête (titre, compteur, Arrêter) est commun au run en file et au run
 * actif : le bouton garde sa place quand le run démarre, et le focus avec lui. Dessous, soit l'attente d'une place,
 * soit les étapes. Le flux d'étapes ne s'ouvre qu'une fois le run démarré.
 */
export function LivePanel({ runId, queued, queuePosition, stop }: LivePanelProps) {
  const live = useLiveSteps(runId, !queued);
  const count = live.items.length + live.hidden;
  return (
    <section className="section live" aria-labelledby="live-title">
      <div className="live__head">
        <h2 id="live-title" className="section__title live__title">
          En direct
        </h2>
        {queued ? null : <Activity />}
        <div className="live__tools">
          {!queued && count > 0 ? <span className="live__count num">{plural(count, 'étape', 'étapes')}</span> : null}
          <StopButton control={stop} />
        </div>
      </div>
      {queued ? <QueuedBody position={queuePosition} /> : <StepsBody live={live} />}
    </section>
  );
}

/** Run en file : une phrase, la position, aucune étape fictive. Le rang se met à jour par le flux. */
function QueuedBody({ position }: { position: number | null }) {
  return (
    <div className="live__queue" role="status">
      <StatusGlyph status="EN_COURS" queued className="live__queue-ring" />
      <p className="live__queue-title">
        En attente d’une place
        {position !== null ? (
          <>
            {' ('}
            <RankNumber position={position} />
            {')'}
          </>
        ) : null}
      </p>
      <p className="live__queue-hint">Le run démarre dès qu’une place se libère. Aucune action requise.</p>
    </div>
  );
}

/** Étapes projetées par le serveur, défilement propre. */
function StepsBody({ live }: { live: LiveState }) {
  const link = useLinkState();
  const reduced = useReducedMotion() === true;
  const scroller = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const lastTop = useRef(0);
  const seen = useRef(0);
  const [behind, setBehind] = useState(false);

  const { rows, results, waitingKey } = useMemo(() => {
    const toolIds = new Set<string>();
    const byId = new Map<string, Step>();
    for (const { step } of live.items) {
      if (step.kind === 'tool' && step.toolUseId) toolIds.add(step.toolUseId);
      else if (step.kind === 'result' && step.toolUseId) byId.set(step.toolUseId, step);
    }
    const shown = live.items.filter(({ step }) => step.kind !== 'result' || !step.toolUseId || !toolIds.has(step.toolUseId));
    let waiting = '';
    for (let n = live.items.length - 1; n >= 0; n -= 1) {
      const step = live.items[n]?.step;
      if (step?.kind === 'tool' && step.toolUseId && !byId.has(step.toolUseId)) {
        waiting = `${step.o}:${step.i}`;
        break;
      }
      if (step?.kind === 'tool' || step?.kind === 'text') break;
    }
    return { rows: shown, results: byId, waitingKey: waiting };
  }, [live.items]);

  const toBottom = (instant: boolean): void => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: instant || reduced ? 'auto' : 'smooth' });
  };

  // Nouvelles étapes : on suit le bas tant que l'utilisateur n'a pas remonté, sinon on le signale.
  useLayoutEffect(() => {
    // Total cumulé (liste + masquées) : la liste plafonnée ne grandit plus, ce total si.
    const total = live.items.length + live.hidden;
    const grew = total !== seen.current;
    const first = seen.current === 0;
    seen.current = total;
    if (!grew) return;
    if (pinned.current) toBottom(first);
    else setBehind(true);
  }, [live.items]);

  const onScroll = (): void => {
    const el = scroller.current;
    if (!el) return;
    const gap = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (gap < BOTTOM_GAP_PX) {
      pinned.current = true;
      setBehind(false);
    } else if (el.scrollTop < lastTop.current - 2) {
      pinned.current = false;
    }
    lastTop.current = el.scrollTop;
  };

  const count = live.items.length + live.hidden;

  return (
    <>
      {link === 'offline' ? (
        <p className="live__note" role="status">
          Flux interrompu : reconnexion automatique, relecture toutes les 10 s en attendant.
        </p>
      ) : null}
      {live.error && live.status !== 'unavailable' ? (
        <p className="live__note" role="status">
          Lecture des étapes interrompue : {live.error}
        </p>
      ) : null}

      {live.status === 'unavailable' ? (
        <p className="state" role="alert">
          Suivi en direct indisponible pour ce run{live.error ? ` : ${live.error}` : ''}.
        </p>
      ) : (
        <div className="live__frame">
          <div
            ref={scroller}
            className="live__scroll"
            role="log"
            aria-live="off"
            aria-label="Étapes du run, en direct"
            tabIndex={0}
            onScroll={onScroll}
          >
            {live.status === 'loading' ? <p className="live__empty">Chargement des étapes…</p> : null}
            {live.status === 'ready' && count === 0 ? <p className="live__empty">En attente de la première étape…</p> : null}
            {count > 0 ? (
              <ol className="live__list">
                {live.hidden > 0 ? (
                  <li className="live__hidden">{plural(live.hidden, 'étape plus ancienne masquée', 'étapes plus anciennes masquées')}</li>
                ) : null}
                {rows.map((item) => {
                  const { step } = item;
                  const key = `${step.o}:${step.i}`;
                  return (
                    <StepRow
                      key={key}
                      item={item}
                      result={step.kind === 'tool' && step.toolUseId ? results.get(step.toolUseId) : undefined}
                      waiting={key === waitingKey}
                    />
                  );
                })}
              </ol>
            ) : null}
          </div>
          {behind ? (
            <button
              type="button"
              className="live__more"
              onClick={() => {
                pinned.current = true;
                setBehind(false);
                toBottom(false);
              }}
            >
              <svg className="icon" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
                <path d="M10 4v11" />
                <path d="M5.5 11l4.5 4.5 4.5-4.5" />
              </svg>
              Nouvelles étapes
            </button>
          ) : null}
        </div>
      )}
    </>
  );
}
