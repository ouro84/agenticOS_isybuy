// « En cours » (DESIGN.md, « En cours et iZy en grand ») : panneau surélevé, angle EN_COURS. À gauche iZy en grand
// (236 px), son socle radial et « iZy · état » ; à droite sa bulle, puis le run en cours : pastille et clé du ticket,
// titre, méta, chrono, jauge du délai (une case par minute), « Dernière action », « Suivre le run » et Arrêter. Les
// autres runs actifs et la file suivent (`RunningBand`). Sans run : « Aucun run en cours. », le dernier run et
// « Lancer une action ». Dessous, la frise « Aujourd'hui ».
//
// iZy : l'état vient de `useIzyView()` (publié par la miniature, masquée ici) ; l'accueil ne recalcule rien.
import { providerLabel } from '../provider.ts';
import type { InboxItem, RunSummary, Step } from '../api.ts';
import type { LiveState } from '../liveSteps.ts';
import { statusLabel } from '../format.ts';
import { MAX_RUNS, agoShort, chrono, hm, shortTool, startOf, toolFamily, useNow } from '../homeData.ts';
import type { PersonaPayload } from '../izy/persona.ts';
import { IZY_STATE_LABELS, IzyFigure } from '../izy/IzyFigure.tsx';
import { useIzyView } from '../izy/store.ts';
import { useLiveSteps } from '../liveSteps.ts';
import { useRun, useStopControl } from '../hooks.ts';
import { actionsPath, runPath } from '../routes.ts';
import { Gauge, Panel, Slot, ZoneHeader } from './Hud.tsx';
import { HOME_ANCHORS } from './HomeAnnunciator.tsx';
import { HomeBubble } from './HomeBubble.tsx';
import { BoltIcon, ChatIcon, ShieldIcon, ToolFamilyIcon } from './HomeIcons.tsx';
import { HomeToday } from './HomeToday.tsx';
import { PulseIcon } from './Icons.tsx';
import { Link } from './Link.tsx';
import { RunningBand } from './RunningBand.tsx';
import { StatusBadge } from './StatusBadge.tsx';
import { StopButton } from './StopButton.tsx';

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
          <span className="lastact__k">{kicker} · rapport d’agent</span>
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

/** Le run suivi : détail (délai, clé), étapes (dernière action), chrono à la seconde, arrêt. */
function LiveRun({ run, live }: { run: RunSummary; live: LiveState }) {
  const now = useNow(1000);
  const { data: detail, reload } = useRun(run.id);
  const stop = useStopControl(detail, reload);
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

  return (
    <div className="live-run">
      <div className="live-run__title">
        <StatusBadge status="EN_COURS" />
        {ticket ? <span className="chip live-run__ticket">{ticket}</span> : null}
      </div>
      <h3 className="live-run__label">
        <Link to={runPath(run.id)}>{run.label}</Link>
      </h3>
      <p className="live-run__meta">
        {providerLabel(run.provider)} · lancé à <span className="num">{hm(started)}</span>
        {detail?.replayOfRef ? (
          <>
            {' '}
            · rejoue un run {statusLabel(detail.replayOfRef.status).toLowerCase()}
          </>
        ) : run.replayOf ? (
          ' · relance'
        ) : null}
        {run.parentRunId ? ' · suite' : null}
      </p>
      <div className="live-run__clock">
        <span className="live-run__timer num" role="timer" aria-label={`${minutes} minute${minutes > 1 ? 's' : ''} écoulée${minutes > 1 ? 's' : ''}`}>
          {chrono(elapsed)}
        </span>
        <span className="live-run__unit">
          écoulées
          <br />
          <b className="num">{actions.length}</b> étape{actions.length > 1 ? 's' : ''}
        </span>
      </div>
      {minutesTotal && timeout ? (
        <div className="live-run__gauge">
          <Gauge total={cells} filled={Math.floor(minutes / perCell)} current height={16} />
          <p className="live-run__legend">
            <span>
              <span className="num">{minutes}</span> min écoulées sur <span className="num">{minutesTotal}</span> · délai à{' '}
              <span className="num">{hm(started + timeout)}</span>
            </span>
            <span>{perCell === 1 ? 'une case par minute' : `une case par ${perCell} minutes`}</span>
          </p>
        </div>
      ) : null}
      {last ? <LastAction key={`${last.step.o}:${last.step.i}`} step={last.step} fresh={last.fresh} stopped={Boolean(run.stopRequestedAt)} now={now} /> : null}
      <div className="live-run__actions">
        <Link to={runPath(run.id)} className="btn btn--primary">
          <PulseIcon />
          Suivre le run
        </Link>
        <StopButton control={stop} />
      </div>
      {stop.error ? (
        <p className="live-run__error" role="alert">
          {stop.error}
        </p>
      ) : null}
      {stop.notice ? (
        <p className="live-run__notice" role="status">
          {stop.notice}
        </p>
      ) : null}
    </div>
  );
}

interface HomeMissionProps {
  running: RunSummary[];
  /** Runs de la semaine (le plus récent d'abord) : dernier run fini, frise du jour. */
  recent: RunSummary[];
  persona: PersonaPayload;
  inbox: InboxItem[] | null;
  overdue: InboxItem[];
  /** Vrai à chaque passage de la boîte à zéro : iZy joue ses confettis une fois. */
  zeroKey: number;
  now: number;
}

export function HomeMission({ running, recent, persona, inbox, overdue, zeroKey, now }: HomeMissionProps) {
  const izy = useIzyView();
  const active = running.filter((run) => !run.queued);
  const live = active[0] ?? null;
  const lastFinal = recent.find((run) => run.status !== 'EN_COURS') ?? null;
  // Un seul flux d'étapes pour la dernière action et la tablette d'iZy « au travail ».
  const steps = useLiveSteps(live?.id ?? '', live !== null);
  const tools = steps.items.filter((item) => item.step.kind === 'tool' && item.step.name);
  const lastTool = tools[tools.length - 1]?.step.name;
  const tool = live && lastTool ? shortTool(lastTool).slice(0, 12) : undefined;

  return (
    <Panel tick="EN_COURS" raised className="home-running" id={HOME_ANCHORS.running} aria-labelledby="home-running-title" tabIndex={-1}>
      <ZoneHeader
        title="En cours"
        id="home-running-title"
        unit={`${active.length} agent${active.length > 1 ? 's' : ''} sur ${MAX_RUNS}${running.length > active.length ? ` · ${running.length - active.length} en file` : ''}`}
      />
      <div className="running-top">
        <div className="running-top__izy">
          <IzyFigure
            state={izy.state}
            size="var(--home-izy-size)"
            tool={izy.state === 'travail' ? tool : undefined}
            mark={izy.mark}
            effect={zeroKey > 0 ? 'party' : null}
            effectKey={zeroKey}
            label={`iZy, ${IZY_STATE_LABELS[izy.state]}`}
            blink
          />
          <span className="running-top__pedestal" aria-hidden="true" />
          <p className="running-top__state" aria-hidden="true">
            iZy <span>·</span> <b>{IZY_STATE_LABELS[izy.state]}</b>
          </p>
        </div>
        <div className="running-top__main">
          <HomeBubble persona={persona} live={live} inbox={inbox} overdue={overdue} />
          {live ? (
            <LiveRun key={live.id} run={live} live={steps} />
          ) : (
            <div className="live-run live-run--idle">
              <p className="live-run__empty">
                <ShieldIcon />
                <span>
                  <strong>Aucun run en cours.</strong>
                  {lastFinal ? (
                    <>
                      {' '}
                      Dernier run : « {lastFinal.label} », {statusLabel(lastFinal.status).toLowerCase()}
                      {lastFinal.endedAt ? ` à ${hm(Date.parse(lastFinal.endedAt))}` : ''}.
                    </>
                  ) : null}
                </span>
              </p>
              <div className="live-run__actions">
                <Link to={actionsPath()} className="btn btn--primary">
                  <BoltIcon />
                  Lancer une action
                </Link>
                {lastFinal ? (
                  <Link to={runPath(lastFinal.id)} className="btn">
                    Voir le dernier run
                  </Link>
                ) : null}
              </div>
            </div>
          )}
          <RunningBand exclude={live?.id ?? null} />
        </div>
      </div>
      <HomeToday runs={recent} now={now} />
    </Panel>
  );
}
