// « En cours » de l'Accueil (ADR-0059 ; maquette #131, écran 2) : panneau surélevé, angle EN_COURS. Le run suivi : pastille
// et clé du ticket, titre, heure de lancement et sujet, chrono à droite, « Dernière action », jauge du délai (une case
// par minute) avec « Suivre le run ». Les autres runs actifs et la file suivent (`RunningBand`). Sans run : « Aucun run
// en cours. » et le lien vers le dernier run fini. En pied, une seule ligne « Prochain passage 11:00 · action ».
//
// « Lancer une action » est le bouton principal de la tête de l'Accueil ; « Arrêter » vit sur l'écran du run.
import type { RunSummary, Step } from '../api.ts';
import type { LiveState } from '../liveSteps.ts';
import { statusLabel } from '../format.ts';
import { MAX_RUNS, agoShort, chrono, dayLabel, hm, shortTool, startOf, toolFamily, useNow } from '../homeData.ts';
import type { Passage } from '../homeData.ts';
import { useLiveSteps } from '../liveSteps.ts';
import { useRun } from '../hooks.ts';
import { actionPath, runPath } from '../routes.ts';
import { Gauge, Panel, Slot, ZoneHeader } from './Hud.tsx';
import { CalendarIcon, ChatIcon, ToolFamilyIcon } from './HomeIcons.tsx';
import { Link } from './Link.tsx';
import { RunningBand } from './RunningBand.tsx';
import { StatusBadge } from './StatusBadge.tsx';

const MINUTE_MS = 60_000;
/** Au-delà, une case de la jauge compte plusieurs minutes : la jauge garde une largeur lisible. */
const MAX_GAUGE_CELLS = 60;
const TICKET = /^[A-Z][A-Z0-9]+-\d+$/;

/** Étape qui compte comme action : un appel d'outil ou un message de l'agent. */
const isAction = (step: Step): boolean => (step.kind === 'tool' && Boolean(step.name)) || (step.kind === 'text' && Boolean(step.text?.trim()));

/** Clé de ticket parmi les paramètres du run (« IDT-15968 »), sinon null. */
function ticketOf(meta: Record<string, unknown> | null | undefined): string | null {
  const params = meta?.params;
  if (!params || typeof params !== 'object') return null;
  for (const value of Object.values(params as Record<string, unknown>)) {
    if (typeof value === 'string' && TICKET.test(value.trim())) return value.trim();
  }
  return null;
}

/** Délai du run (ms), lu dans l'instantané de son action ; null s'il n'est pas lisible. */
function timeoutOf(meta: Record<string, unknown> | null | undefined): number | null {
  const action = meta?.action;
  if (!action || typeof action !== 'object') return null;
  const value = (action as { timeoutMs?: unknown }).timeoutMs;
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
}

/** « Dernière action » compacte : case de la famille, outil, argument, âge ; la phrase de l'agent entre guillemets. */
function LastAction({ step, fresh, stopped, now }: { step: Step; fresh: boolean; stopped: boolean; now: number }) {
  const at = Date.parse(step.at);
  const kicker = stopped ? 'Dernière action avant l’arrêt' : 'Dernière action';
  const age = Number.isNaN(at) ? null : (
    <time className="lastact__age num" dateTime={step.at}>
      {agoShort(at, now)}
    </time>
  );
  if (step.kind === 'text') {
    return (
      <div className={`lastact${fresh ? ' is-fresh' : ''}`} data-stopped={stopped ? 'true' : undefined}>
        <Slot report>
          <ChatIcon />
        </Slot>
        <div className="lastact__body">
          <span className="lastact__k">{kicker} · message de l’agent</span>
          <span className="lastact__say">« {step.text?.trim()} »</span>
        </div>
        {age}
      </div>
    );
  }
  const name = step.name ?? '';
  const family = toolFamily(name);
  return (
    <div className={`lastact${fresh ? ' is-fresh' : ''}`} data-stopped={stopped ? 'true' : undefined}>
      <Slot>
        <ToolFamilyIcon family={family.key} />
      </Slot>
      <div className="lastact__body">
        <span className="lastact__k">
          {kicker} · {family.label}
        </span>
        <span className="lastact__tool">{shortTool(name)}</span>
        {step.summary ? (
          <span className="lastact__arg" title={step.summary}>
            {step.summary}
          </span>
        ) : null}
      </div>
      {age}
    </div>
  );
}

/** Le run suivi : délai et clé (détail du run), dernière action (flux d'étapes), chrono à la seconde. */
function LiveRun({ run, live, subject }: { run: RunSummary; live: LiveState; subject: string | null }) {
  const now = useNow(1000);
  const { data: detail } = useRun(run.id);
  const actions = live.items.filter((item) => isAction(item.step));
  const last = actions[actions.length - 1] ?? null;

  const started = startOf(run);
  const elapsed = Math.max(0, now - started);
  const timeout = timeoutOf(detail?.meta);
  const ticket = ticketOf(detail?.meta);
  const minutesTotal = timeout ? Math.max(1, Math.round(timeout / MINUTE_MS)) : null;
  const perCell = minutesTotal ? Math.max(1, Math.ceil(minutesTotal / MAX_GAUGE_CELLS)) : 1;
  const cells = minutesTotal ? Math.ceil(minutesTotal / perCell) : 0;
  const minutes = Math.floor(elapsed / MINUTE_MS);
  const follow = (
    <Link to={runPath(run.id)} className="home-link">
      Suivre le run
    </Link>
  );

  return (
    <div className="live-run">
      <div className="live-run__head">
        <div className="live-run__id">
          <div className="live-run__title">
            <StatusBadge status="EN_COURS" />
            {ticket ? <span className="chip live-run__ticket">{ticket}</span> : null}
          </div>
          <h3 className="live-run__label">
            <Link to={runPath(run.id)}>{run.label}</Link>
          </h3>
          <p className="live-run__meta">
            lancé à <span className="num">{hm(started)}</span>
            {subject ? <> · sujet {subject}</> : null}
            {run.replayOf ? ' · relance' : null}
            {run.parentRunId ? ' · suite' : null}
          </p>
        </div>
        <p className="live-run__clock">
          <span className="live-run__timer num" role="timer" aria-label={`${minutes} minute${minutes > 1 ? 's' : ''} écoulée${minutes > 1 ? 's' : ''}`}>
            {chrono(elapsed)}
          </span>
          <span className="live-run__unit" aria-hidden="true">
            écoulées
          </span>
        </p>
      </div>
      {last ? <LastAction key={`${last.step.o}:${last.step.i}`} step={last.step} fresh={last.fresh} stopped={Boolean(run.stopRequestedAt)} now={now} /> : null}
      {minutesTotal && timeout ? (
        <div className="live-run__gauge">
          <Gauge total={cells} filled={Math.floor(minutes / perCell)} current height={10} />
          <p className="live-run__legend">
            <span>
              <span className="num">{minutes}</span> min sur <span className="num">{minutesTotal}</span> · délai à <span className="num">{hm(started + timeout)}</span>
            </span>
            {follow}
          </p>
        </div>
      ) : (
        <p className="live-run__legend">{follow}</p>
      )}
    </div>
  );
}

/** Le dernier run fini, quand rien ne tourne : une phrase et son lien. */
function Idle({ last }: { last: RunSummary | null }) {
  return (
    <div className="live-run live-run--idle">
      <p className="live-run__empty">
        <strong>Aucun run en cours.</strong>
        {last ? (
          <>
            {' '}
            Dernier run : « {last.label} », {last.status === 'OK' ? 'OK' : statusLabel(last.status).toLowerCase()}
            {last.endedAt ? (
              <>
                {' '}
                à <span className="num">{hm(Date.parse(last.endedAt))}</span>
              </>
            ) : null}
            .
          </>
        ) : null}
      </p>
      {last ? (
        <Link to={runPath(last.id)} className="home-link">
          Voir le dernier run
        </Link>
      ) : null}
    </div>
  );
}

/** « Prochain passage 11:00 · Sonde d'agenda » ; le jour quand ce n'est pas aujourd'hui. */
function NextPassage({ passage, now }: { passage: Passage; now: number }) {
  const day = dayLabel(passage.at, now);
  return (
    <p className="home-next">
      <CalendarIcon />
      <span>Prochain passage</span>
      <b className="num">
        {day === 'aujourd’hui' ? '' : `${day} `}
        {hm(passage.at)}
      </b>
      <Link to={actionPath(passage.action.id)} className="home-next__what">
        {passage.action.label}
      </Link>
    </p>
  );
}

interface HomeMissionProps {
  /** Runs EN_COURS, file comprise. */
  running: RunSummary[];
  /** Dernier run fini, pour l'état « Aucun run en cours ». */
  last: RunSummary | null;
  /** Titre d'un sujet par son id (liste des sujets), pour la méta du run suivi. */
  subjectTitle: (id: string | null | undefined) => string | null;
  /** Prochain passage planifié ; null sans passage. */
  next: Passage | null;
  now: number;
}

export function HomeMission({ running, last, subjectTitle, next, now }: HomeMissionProps) {
  const active = running.filter((run) => !run.queued);
  const live = active[0] ?? null;
  const steps = useLiveSteps(live?.id ?? '', live !== null);
  const queued = running.length - active.length;

  return (
    <Panel tick="EN_COURS" raised className="home-running" aria-labelledby="home-running-title">
      <ZoneHeader
        title="En cours"
        id="home-running-title"
        count={active.length}
        unit={`agent${active.length > 1 ? 's' : ''} sur ${MAX_RUNS}${queued > 0 ? ` · ${queued} en file` : ''}`}
      />
      {live ? <LiveRun key={live.id} run={live} live={steps} subject={subjectTitle(live.subjectId)} /> : <Idle last={last} />}
      <RunningBand exclude={live?.id ?? null} />
      {next ? <NextPassage passage={next} now={now} /> : null}
    </Panel>
  );
}
