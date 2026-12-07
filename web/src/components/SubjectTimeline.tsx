// Frise d'un sujet, variante B (#39, ADR-0032) : une station par étape sur un rail horizontal, branches au-dessus, retours
// annotés dessous, puis le détail de l'étape choisie (run qui fait foi, anciens runs repliés, gestes). Le serveur calcule
// tout : états, repère, étape suivante ; ici, seulement le dessin. Chaque état se lit sans la couleur (forme du losange + mot).
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import type { ActionsJourney, ActionSummary, StepState, SubjectDetail, Timeline, TimelineStep } from '../api.ts';
import { isUnread } from '../filters.ts';
import { formatDate, formatDuration, formatWhen } from '../format.ts';
import { useActions } from '../hooks.ts';
import { runPath } from '../routes.ts';
import { hereOf, nextActionAfter, noteText, noteTone, orderRuns, runsOfStep, rulingRunId, stateWord, STEP_STATES, stepLinks, timelineArcs } from '../subjectModel.ts';
import { ActionTip } from './ActionTip.tsx';
import { tipActionOf } from '../actionTip.ts';
import { Link } from './Link.tsx';
import { StatusBadge } from './StatusBadge.tsx';
import { StatusGlyph } from './StatusGlyph.tsx';
import { Icon, StepGestureBar, continuePath } from './StepActions.tsx';
import type { ActsShared } from './StepActions.tsx';

type Run = SubjectDetail['runs'][number];

/** Id de la station d'une étape (les ids d'étape suivent le motif des ids de sujet : sûrs en attribut). */
export const tabIdOf = (stepId: string): string => `subj-tab-${stepId}`;
const DETAIL_ID = 'subj-detail';
const NO_JOURNEYS: readonly ActionsJourney[] = [];

// ---------- Losange d'état : une forme par état, petit pour un jalon, anneau sarcelle pour la suivante ----------

export function StepGlyph({ state, kind, className = 'sgl' }: { state: StepState; kind: TimelineStep['kind']; className?: string }) {
  const big = kind !== 'jalon';
  const body = big ? 'M13 2.5l10.5 10.5L13 23.5 2.5 13z' : 'M13 6l7 7-7 7-7-7z';
  const ring = big ? 'M13 -0.6l13.6 13.6L13 26.6-0.6 13z' : 'M13 2.4l10.6 10.6L13 23.6 2.4 13z';
  let mark = null;
  if (state === 'fait') mark = <path className="sgl__mark" d={big ? 'M8.8 13.2l2.8 2.8 5-5.4' : 'M10.3 13.1l1.9 1.9 3.4-3.7'} />;
  else if (state === 'en-cours') mark = <path className="sgl__fill" d="M11 9.2l5.2 3.8-5.2 3.8z" />;
  else if (state === 'a-reprendre') mark = <path className="sgl__mark" d="M16.6 14.6a3.9 3.9 0 1 1-1.1-4.3M16.4 7.9v3h-3" />;
  else if (state === 'sans-objet') mark = <path className="sgl__mark" d={big ? 'M9.2 16.8l7.6-7.6' : 'M10.5 15.5l5-5'} />;
  return (
    <svg className={className} viewBox="0 0 26 26" aria-hidden="true" focusable="false">
      <path className="sgl__ring" d={ring} />
      <path className="sgl__body" d={body} />
      {mark}
    </svg>
  );
}

/** Plaque d'état : glyphe, mot, rappel éventuel. */
export function StatePlate({ step }: { step: TimelineStep }) {
  const note = noteText(step.note);
  return (
    <span className="tl-plate" data-step-state={step.state} data-kind={step.kind}>
      <StepGlyph state={step.state} kind={step.kind} />
      {stateWord(step.state)}
      {note ? (
        <span className="tl-plate__extra" data-tone={noteTone(step.note) ?? undefined}>
          {note}
        </span>
      ) : null}
    </span>
  );
}

/** Légende des états : la forme et le mot de chaque état, jalon, suivante, « vous êtes ici ». */
export function Legend() {
  return (
    <ul className="tl-legend" aria-label="Légende des états">
      {STEP_STATES.map((state) => (
        <li key={state} data-step-state={state}>
          <StepGlyph state={state} kind="action" />
          {stateWord(state)}
        </li>
      ))}
      <li className="tl-legend__sep" aria-hidden="true" />
      <li data-step-state="a-faire" data-kind="jalon">
        <StepGlyph state="a-faire" kind="jalon" />
        jalon
      </li>
      <li data-step-state="a-faire" data-next="">
        <span className="tl-legend__next">
          <StepGlyph state="a-faire" kind="action" />
        </span>
        suivante
      </li>
      <li>
        <Icon name="pin" />
        vous êtes ici
      </li>
    </ul>
  );
}

/**
 * Repère de l'étape en cours, en phrase, au-dessus de la frise (#131) : où l'on est (l'étape suivante, à défaut celle qui
 * tourne, à défaut la dernière faite), la dernière étape faite, et après un jalon la première étape qui lance une action.
 */
export function HereLine({ timeline, closed }: { timeline: Timeline; closed: boolean }) {
  const { steps, next } = timeline;
  const here = hereOf(steps, closed ? { ...next, principal: null } : next);
  if (!here) return null;
  const anchor = next.anchor ? steps.find((step) => step.id === next.anchor?.stepId) : undefined;
  const after = nextActionAfter(steps, here.step);
  return (
    <p className="tl-here">
      <Icon name="pin" />
      <span>
        Vous êtes à <b>{here.step.label}</b>, {stateWord(here.step.state)}.{' '}
        {anchor && next.anchor ? (
          anchor.id === here.step.id ? (
            <>Dernière étape faite le {formatWhen(next.anchor.at)}</>
          ) : (
            <>
              Dernière étape faite : <b>{anchor.label}</b>, le {formatWhen(next.anchor.at)}
            </>
          )
        ) : (
          <>Aucune étape n’est encore faite</>
        )}
        {after ? (
          <>
            {' '}
            ; la suivante qui lance une action est <b>{after.label}</b>.
          </>
        ) : (
          '.'
        )}
      </span>
    </p>
  );
}

// ---------- Une ligne de run ----------

/** Une ligne de run : état, cause, tags (relance, suite, déduit, propositions refusées), date et durée. */
export function RunLine({ run }: { run: Run }) {
  const unread = isUnread(run);
  const when = run.startedAt ?? run.createdAt;
  return (
    <li>
      <Link to={runPath(run.id)} className="jrun" data-unread={unread ? '' : undefined}>
        <StatusBadge status={run.status} queued={run.queued} />
        <span className="jrun__main">
          <span className="jrun__label">
            {unread ? <span className="visually-hidden">Non lu : </span> : null}
            {run.cause ?? run.label}
          </span>
          <span className="jrun__cause">
            {unread ? <span className="lamp" aria-hidden="true" /> : null}
            {run.replayOf ? <span className="history-tag">relance</span> : null}
            {run.parentRunId ? <span className="history-tag">suite</span> : null}
            {run.decision?.outcome === 'refused' ? <span className="history-tag" data-warn="">propositions refusées</span> : null}
            {run.attachment === 'deduit' ? <span className="history-tag subj-deduced">déduit</span> : null}
            {/* Le libellé de l'action ne se répète pas : il n'apparaît ici que sous une cause (#131). */}
            {run.cause ? <span className="mono">{run.label}</span> : null}
          </span>
        </span>
        <span className="jrun__when">
          <b className="num">{formatDate(when)}</b>
          <span className="num">{run.status === 'EN_COURS' ? 'en cours' : formatDuration(run.durationMs)}</span>
        </span>
      </Link>
    </li>
  );
}

/** Runs d'une étape : le plus récent (celui qui fait foi) d'abord, les anciens repliés. */
function RunsBlock({ runs }: { runs: Run[] }) {
  const [latest, ...older] = runs;
  if (!latest) return null;
  return (
    <div className="tl-runs">
      {older.length > 0 ? <span className="tl-faith">le plus récent fait foi</span> : null}
      <ul className="subj-runs">
        <RunLine run={latest} />
      </ul>
      {older.length > 0 ? (
        <details className="tl-older">
          <summary>
            <Icon name="chevR" />
            {older.length} {older.length > 1 ? 'runs plus anciens' : 'run plus ancien'}
          </summary>
          <ul className="subj-runs">
            {older.map((run) => (
              <RunLine key={run.id} run={run} />
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}

const SEND_WORDS: Record<'running' | 'to-validate' | 'validated' | 'reopened', string> = {
  running: 'Révision en cours',
  'to-validate': 'Révision rendue, à valider',
  validated: 'Révision validée',
  reopened: 'Révision rouverte : l’envoi est à refaire',
};

/** Étape de révision : l'état de l'envoi, ses deux liens (run d'origine, cible), le rappel. Jamais lancée par la frise. */
function RevisionBlock({ step, runs, closed }: { step: TimelineStep; runs: Run[]; closed: boolean }) {
  const ruling = step.ruling?.kind === 'envoi' ? step.ruling : null;
  const lamp = (id: string): boolean => runs.some((run) => run.id === id && isUnread(run));
  if (!ruling) {
    if (closed) return <p className="tl-none">Sujet clos : aucun envoi n’est proposé.</p>;
    return step.origin ? (
      <div className="tl-rv">
        <p className="tl-none">Pas encore d’envoi.</p>
        <ul className="tl-rv__links">
          <li>
            <Link to={runPath(step.origin.runId)} className="tl-rv__link">
              <Icon name="send" />
              <b>Envoyer à… depuis ce run</b>
              <small>run qui porte les questions, d’où part « Envoyer à… »</small>
            </Link>
          </li>
        </ul>
        <p className="tl-rv__note">La frise ne lance pas cette étape : un envoi part d’un run qui porte des questions.</p>
      </div>
    ) : (
      <p className="tl-none">Rien à réviser pour l’instant : aucun run de l’étape précédente ne porte de question.</p>
    );
  }
  const note = step.note === 'revision-a-valider';
  return (
    <div className="tl-rv">
      <p className="tl-rv__state">{SEND_WORDS[ruling.sendState]}</p>
      <ul className="tl-rv__links">
        <li>
          <Link to={runPath(ruling.originRunId)} className="tl-rv__link">
            <Icon name="send" />
            <b>
              Questions
              {lamp(ruling.originRunId) ? <span className="lamp" aria-hidden="true" /> : null}
            </b>
            <small>run qui porte les questions, d’où part « Envoyer à… »</small>
          </Link>
        </li>
        <li>
          <Link to={runPath(ruling.targetRunId)} className="tl-rv__link">
            <Icon name="doc" />
            <b>
              Révision
              {lamp(ruling.targetRunId) ? <span className="lamp" aria-hidden="true" /> : null}
            </b>
            <small>cible : son CR porte « Valider la révision »</small>
          </Link>
        </li>
        {ruling.latestRunId !== ruling.targetRunId ? (
          <li>
            <Link to={runPath(ruling.latestRunId)} className="tl-rv__link">
              <Icon name="cont" />
              <b>Dernière suite</b>
              <small>run le plus récent de la chaîne de la révision</small>
            </Link>
          </li>
        ) : null}
      </ul>
      {note && !closed ? (
        <p className="tl-rv__remind">
          <StatusGlyph status="A_VALIDER" />
          <span>
            <b>Révision à valider.</b> La décision se prend dans son compte rendu (« Valider la révision ») : l’étape compte comme faite d’ici là.
          </span>
        </p>
      ) : null}
      <p className="tl-rv__note">La frise ne lance pas cette étape : un nouvel envoi part d’un run qui porte des questions.</p>
    </div>
  );
}

// ---------- Détail de l'étape choisie ----------

interface DetailProps {
  data: SubjectDetail;
  timeline: Timeline;
  step: TimelineStep;
  select: (id: string) => void;
  reload: () => void;
  shared: ActsShared;
}

function Detail({ data, timeline, step, select, reload, shared }: DetailProps) {
  const { steps, next } = timeline;
  const index = steps.indexOf(step);
  const prev = steps[index - 1];
  const after = steps[index + 1];
  const closed = data.subject.status === 'clos';
  const isNext = !closed && next.principal?.stepId === step.id;
  const isAnchor = next.anchor?.stepId === step.id;
  const links = stepLinks(steps, step);
  const runs = orderRuns(runsOfStep(data.runs, steps, step), rulingRunId(step));
  const mark = step.mark;
  const markBeaten = mark !== null && step.ruling?.kind !== 'marque';
  const questionsOnly = step.action?.questionsOnly === true;
  return (
    <div className="tl-fd" role="tabpanel" id={DETAIL_ID} aria-labelledby={tabIdOf(step.id)} tabIndex={0} data-step-state={step.state} data-kind={step.kind}>
      <div className="tl-fd__head">
        <StepGlyph state={step.state} kind={step.kind} />
        <h3 className="tl-fd__label">
          {step.label}
          {isNext ? <span className="tl-tag tl-tag--next">suivante</span> : null}
          {isAnchor && next.anchor ? (
            <span className="tl-tag">
              <Icon name="pin" />
              repère · {formatWhen(next.anchor.at)}
            </span>
          ) : null}
        </h3>
        <div className="tl-fd__plate">
          <StatePlate step={step} />
        </div>
        <p className="tl-fd__sub">
          {step.action ? <span className="mono">{step.action.id}</span> : <span className="tl-tag tl-tag--dashed">jalon</span>}
          {step.declaredAction ? (
            <span className="jwarn">
              <StatusGlyph status="TIMEOUT" />
              <span>
                action <span className="mono">{step.declaredAction}</span> {step.reason === 'non-lancable' ? 'non lançable depuis iZy OS' : 'introuvable'}
              </span>
            </span>
          ) : null}
          {links.returnFrom.length > 0 ? (
            <span className="tl-edge tl-edge--loop">
              <Icon name="loop" />
              retour depuis {links.returnFrom.join(', ')}
            </span>
          ) : null}
          {links.afterAny.length > 0 ? <span className="tl-edge">après {links.afterAny.join(' ou ')}</span> : null}
          {links.leadsTo.length > 0 ? <span className="tl-edge">mène à {links.leadsTo.join(' et ')}</span> : null}
        </p>
      </div>
      <div className="tl-fd__body">
        {questionsOnly ? (
          <RevisionBlock step={step} runs={data.runs} closed={closed} />
        ) : (
          <>
            {mark ? (
              <p className="tl-mark">
                <Icon name="hand" />
                <span>
                  <b>{mark.state === 'fait' ? 'Marquée faite à la main' : 'Marquée sans objet'}</b> le {formatDate(mark.at)}
                  {markBeaten ? ' : un run plus récent l’emporte, la marque reste annulable.' : ''}
                </span>
              </p>
            ) : null}
            <RunsBlock runs={runs} />
            {runs.length === 0 && !mark ? (
              <p className="tl-none">
                {step.kind === 'jalon'
                  ? step.declaredAction
                    ? step.reason === 'non-lancable'
                      ? 'Jalon : l’action déclarée ne se lance pas depuis iZy OS (déclenchement cloud), rien à lancer, seulement à marquer.'
                      : 'Jalon : l’action déclarée n’est pas au registre, rien à lancer, seulement à marquer.'
                    : 'Jalon : rien à lancer, seulement à marquer.'
                  : 'Aucun run pour cette étape.'}
              </p>
            ) : null}
          </>
        )}
        {!closed && step.ruling?.kind === 'run' && step.note === 'questions-a-repondre' ? (
          <p className="tl-none">
            Ce run porte des questions : répondre depuis son compte rendu, ou <Link to={continuePath(step.ruling.runId)}>continuer</Link> à la main.
          </p>
        ) : null}
        <StepGestureBar key={step.id} subject={data.subject} step={step} closed={closed} reload={reload} shared={shared} emphasize={isNext} />
        <p className="tl-ge__note" role="status">
          {shared.message?.zone === 'detail' ? shared.message.text : null}
        </p>
      </div>
      <div className="tl-fd__walk">
        {prev ? (
          <button type="button" className="btn btn--sm btn--quiet" onClick={() => select(prev.id)}>
            <Icon name="chevL" />
            {prev.label}
          </button>
        ) : (
          <span />
        )}
        {after ? (
          <button type="button" className="btn btn--sm btn--quiet" onClick={() => select(after.id)}>
            {after.label}
            <Icon name="chevR" />
          </button>
        ) : null}
      </div>
    </div>
  );
}

// ---------- Rail, branches et retours : positions lues sur la mise en page ----------

interface Wires {
  width: number;
  height: number;
  rails: { x1: number; y1: number; x2: number; y2: number; to: StepState }[];
  branches: { d: string; arrow: string }[];
  loops: { d: string; arrow: string; label: string; cx: number; low: number }[];
}

function measure(track: HTMLElement, buttons: Record<string, HTMLElement | null>, steps: TimelineStep[]): Wires | null {
  const origin = track.getBoundingClientRect();
  const points: Record<string, { x: number; y: number; half: number; state: StepState }> = {};
  let bottom = 0;
  for (const step of steps) {
    const button = buttons[step.id];
    const glyph = button?.querySelector('.tl-st__mark .sgl')?.getBoundingClientRect();
    if (!button || !glyph) return null;
    const box = button.getBoundingClientRect();
    const half = (glyph.height / 26) * (step.kind === 'jalon' ? 7 : 10.5);
    points[step.id] = { x: glyph.left - origin.left + glyph.width / 2, y: glyph.top - origin.top + glyph.height / 2, half, state: step.state };
    bottom = Math.max(bottom, box.bottom - origin.top);
  }
  const wires: Wires = { width: track.scrollWidth, height: track.offsetHeight, rails: [], branches: [], loops: [] };
  for (let i = 0; i < steps.length - 1; i++) {
    const a = points[steps[i]!.id]!;
    const b = points[steps[i + 1]!.id]!;
    wires.rails.push({ x1: a.x + a.half + 4, y1: a.y, x2: b.x - b.half - 4, y2: b.y, to: b.state });
  }
  const { branches, returns } = timelineArcs(steps);
  const r = 6;
  for (const arc of branches) {
    const a = points[arc.from]!;
    const b = points[arc.to]!;
    const top = a.y - a.half - 10 - arc.lane * 9;
    const sx = a.x + 5;
    const ex = b.x - 5;
    const ey = b.y - b.half - 4;
    wires.branches.push({
      d: `M${sx} ${a.y - a.half - 2} V${top + r} Q${sx} ${top} ${sx + r} ${top} H${ex - r} Q${ex} ${top} ${ex} ${top + r} V${ey}`,
      arrow: `M${ex - 4.5} ${ey - 7} L${ex} ${ey} L${ex + 4.5} ${ey - 7}z`,
    });
  }
  const labelOf = (id: string): string => steps.find((step) => step.id === id)?.label ?? id;
  for (const arc of returns) {
    const a = points[arc.from]!;
    const b = points[arc.to]!;
    const y0 = bottom + 2;
    const low = y0 + 22 + arc.lane * 20;
    const label = `retour depuis ${labelOf(arc.from)}`;
    wires.loops.push({
      d: `M${a.x} ${y0} V${low - r} Q${a.x} ${low} ${a.x - r} ${low} H${b.x + r} Q${b.x} ${low} ${b.x} ${low - r} V${y0 + 6}`,
      arrow: `M${b.x - 4.5} ${y0 + 8} L${b.x} ${y0 + 1} L${b.x + 4.5} ${y0 + 8}z`,
      label,
      cx: (a.x + b.x) / 2,
      low,
    });
  }
  return wires;
}

// ---------- La frise ----------

interface TimelineProps {
  data: SubjectDetail;
  timeline: Timeline;
  selected: string;
  onSelect: (id: string) => void;
  reload: () => void;
  shared: ActsShared;
}

export function SubjectTimeline({ data, timeline, selected, onSelect, reload, shared }: TimelineProps) {
  const { steps, next } = timeline;
  const closed = data.subject.status === 'clos';
  const scroller = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const tabs = useRef<Record<string, HTMLElement | null>>({});
  const [wires, setWires] = useState<Wires | null>(null);
  const [more, setMore] = useState<{ over: boolean; left: boolean; right: boolean }>({ over: false, left: false, right: false });
  const lastWires = useRef('');
  // Infobulle d'action (ADR-0040) d'une étape qui porte une action : résumé et parcours lus dans /api/actions. Tant
  // qu'ils ne sont pas lus (ou pour une action qui a quitté le registre), l'étape n'a pas d'infobulle.
  const { data: actionsData } = useActions();
  const actionsById = useMemo(() => new Map<string, ActionSummary>((actionsData?.items ?? []).map((item) => [item.id, item])), [actionsData]);
  const tipJourneys = actionsData?.journeys ?? NO_JOURNEYS;

  const edges = useCallback((): void => {
    const box = scroller.current;
    if (!box) return;
    const over = box.scrollWidth > box.clientWidth + 2;
    const left = over && box.scrollLeft > 4;
    const right = over && box.scrollLeft < box.scrollWidth - box.clientWidth - 4;
    setMore((current) => (current.over === over && current.left === left && current.right === right ? current : { over, left, right }));
  }, []);

  const wire = useCallback((): void => {
    if (!track.current) return;
    const result = measure(track.current, tabs.current, steps);
    const json = JSON.stringify(result);
    if (json !== lastWires.current) {
      lastWires.current = json;
      setWires(result);
    }
    edges();
  }, [steps, edges]);

  // Les positions se relisent après chaque rendu des étapes et à chaque changement de taille (volets, police, rotation).
  useLayoutEffect(() => {
    wire();
    const observer = new ResizeObserver(() => wire());
    if (track.current) observer.observe(track.current);
    if (scroller.current) observer.observe(scroller.current);
    let cancelled = false;
    void document.fonts?.ready.then(() => {
      if (!cancelled) wire();
    });
    return () => {
      cancelled = true;
      observer.disconnect();
    };
  }, [wire]);

  // L'étape choisie vient au centre de la frise (sans déplacer la page).
  useLayoutEffect(() => {
    const box = scroller.current;
    const tab = tabs.current[selected];
    if (!box || !tab) return;
    const left = tab.offsetLeft - box.clientWidth / 2 + tab.offsetWidth / 2;
    box.scrollTo({ left: Math.max(0, left), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }, [selected]);

  const ids = steps.map((step) => step.id);
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const current = ids.indexOf(selected);
    let target = current;
    if (event.key === 'ArrowRight') target = Math.min(ids.length - 1, current + 1);
    else if (event.key === 'ArrowLeft') target = Math.max(0, current - 1);
    else if (event.key === 'Home') target = 0;
    else if (event.key === 'End') target = ids.length - 1;
    else return;
    event.preventDefault();
    const id = ids[target]!;
    onSelect(id);
    tabs.current[id]?.focus({ preventScroll: true });
  };
  const scrollBy = (sign: number): void => {
    const box = scroller.current;
    if (box) box.scrollBy({ left: sign * box.clientWidth * 0.8 });
  };

  const step = steps.find((candidate) => candidate.id === selected) ?? steps[0]!;
  const here = hereOf(steps, closed ? { ...next, principal: null } : next);
  return (
    <>
      <Legend />
      <HereLine timeline={timeline} closed={closed} />
      <div className="tl" style={{ ['--n' as string]: steps.length }}>
        <div className="tl__bar" hidden={!more.over}>
          <span>Faire défiler les étapes</span>
          <button type="button" className="btn btn--sm btn--icon" aria-label="Étapes précédentes" aria-disabled={!more.left} onClick={() => scrollBy(-1)}>
            <Icon name="chevL" />
          </button>
          <button type="button" className="btn btn--sm btn--icon" aria-label="Étapes suivantes" aria-disabled={!more.right} onClick={() => scrollBy(1)}>
            <Icon name="chevR" />
          </button>
        </div>
        <div className="tl__scroll" ref={scroller} data-more={[more.left ? 'left' : '', more.right ? 'right' : ''].filter(Boolean).join(' ') || undefined} onScroll={edges}>
          <div className="tl__track" ref={track}>
            <svg className="tl__wires" aria-hidden="true" focusable="false" viewBox={wires ? `0 0 ${wires.width} ${wires.height}` : undefined}>
              {wires?.rails.map((rail, i) => (
                <line key={`rail-${i}`} className="tl__rail" data-to={rail.to} x1={rail.x1} y1={rail.y1} x2={rail.x2} y2={rail.y2} />
              ))}
              {wires?.branches.map((branch, i) => (
                <g key={`branch-${i}`}>
                  <path className="tl__branch" d={branch.d} />
                  <path className="tl__arrow" d={branch.arrow} />
                </g>
              ))}
              {wires?.loops.map((loop, i) => (
                <g key={`loop-${i}`}>
                  <path className="tl__loop" d={loop.d} />
                  <path className="tl__arrow tl__arrow--loop" d={loop.arrow} />
                  <text className="tl__loop-label" x={loop.cx} y={loop.low + 4} textAnchor="middle">
                    {loop.label}
                  </text>
                </g>
              ))}
            </svg>
            <div className="tl__stations" role="tablist" aria-label="Étapes du parcours, dans l’ordre" onKeyDown={onKeyDown}>
              {steps.map((entry) => {
                const isNext = !closed && next.principal?.stepId === entry.id;
                const isHere = here?.step.id === entry.id;
                const note = noteText(entry.note);
                const on = entry.id === step.id;
                const tipAction = tipActionOf(entry, actionsById);
                return (
                  <ActionTip key={entry.id} action={tipAction} journeys={tipJourneys}>
                    {(tip) => (
                      <button
                        {...tip}
                        ref={(element) => {
                          tabs.current[entry.id] = element;
                        }}
                        type="button"
                        role="tab"
                        className="tl-st"
                        id={tabIdOf(entry.id)}
                        aria-selected={on}
                        aria-controls={DETAIL_ID}
                        tabIndex={on ? 0 : -1}
                        data-step-state={entry.state}
                        data-kind={entry.kind}
                        data-next={isNext ? '' : undefined}
                        onClick={() => onSelect(entry.id)}
                      >
                        <span className="tl-st__mark" data-next={isNext ? '' : undefined}>
                          <StepGlyph state={entry.state} kind={entry.kind} />
                        </span>
                        <span className="tl-st__label">{entry.label}</span>
                        <span className="tl-st__state">
                          {stateWord(entry.state)}
                          {note ? (
                            <span className="tl-st__extra" data-tone={noteTone(entry.note) ?? undefined}>
                              {note}
                            </span>
                          ) : null}
                        </span>
                        {isHere ? (
                          <span className="tl-st__flag tl-st__flag--next">
                            <Icon name="pin" />
                            Vous êtes ici
                          </span>
                        ) : isNext ? (
                          <span className="tl-st__flag tl-st__flag--next">suivante</span>
                        ) : null}
                        {entry.ruling?.kind === 'marque' ? (
                          <span className="tl-st__flag">
                            <Icon name="hand" />
                            à la main
                          </span>
                        ) : null}
                      </button>
                    )}
                  </ActionTip>
                );
              })}
            </div>
          </div>
        </div>
      </div>
      <Detail data={data} timeline={timeline} step={step} select={onSelect} reload={reload} shared={shared} />
    </>
  );
}

