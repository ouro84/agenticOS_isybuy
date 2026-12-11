// Accueil (`/`, ADR-0059 ; maquette `docs/design/epuration-131/maquette.html`, écran 2) : fusion de l'ancien écran
// « Aujourd'hui » (#48, ADR-0055) et de l'ancien Dashboard. Il se lit dans l'ordre de la boucle :
//
// 1. la tête : iZy, « Accueil » et la date, une seule bulle, et « Lancer une action », le bouton principal ;
// 2. Ce qui bloque : un seul bloc rouge pour les problèmes du poste qui bloquent un geste (« iZy OS ne répond plus »
//    compris : le bandeau serveur n'est pas affiché ici), les pannes de runs récentes et les décisions en attente ;
//    les points à surveiller du poste, qui ne bloquent rien, y sont repliés ;
// 3. En cours (HomeMission) | À relire (HomeInbox) ;
// 4. Sujets récents (HomeSubjects) ;
// 5. Agenda | Ensuite (attentes ailleurs), replié.
//
// Un bloc dont la source n'est pas branchée ou reste vide (agenda, attentes, sujets) est masqué, sans état vide ; seul
// « Ce qui bloque » vide dit une ligne calme. Tout vient de l'API ; le calcul est dans `todayModel.ts`.
//
// Rien n'est écrit ailleurs que par les routes existantes : « Préparer » lance un run (`POST /api/runs`), « Ouvrir le
// support » ouvre une sortie, « Lu » et « Tout marquer lu » posent une marque de lecture. L'agenda et les attentes se
// relisent seuls une fois par jour à l'ouverture (D339).
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { ApiError, launchRun, openOutput, refreshFeed } from '../api.ts';
import type { ActionSummary, AgendaView, AttenteView, HealthError, InboxItem, MeetingView, RunFilters, RunStatus } from '../api.ts';
import { decidePath } from '../decideModel.ts';
import { localDayOf } from '../decideView.ts';
import { useDecide } from '../decide.tsx';
import { outputErrorText } from '../documentModel.ts';
import { fixIsCommand, isUnreachable } from '../health.ts';
import type { IssueView } from '../health.ts';
import { useScreenError } from '../healthState.ts';
import { DAY_MS, arrival, localDayKey, passages, useNow, usePersona } from '../homeData.ts';
import { useActions, useAgenda, useAttentes, useHealth, useLinkState, useRun, useRuns, useSubjects, useTabVisible } from '../hooks.ts';
import { useInbox } from '../inbox.tsx';
import { IZY_STATE_LABELS, IzyFigure } from '../izy/IzyFigure.tsx';
import { Snowfall } from '../izy/Snowfall.tsx';
import { snowKeyAfter } from '../izy/snowModel.ts';
import { useIzyView } from '../izy/store.ts';
import { launchFailure } from '../launchOutcome.ts';
import { modelOptions } from '../modelLabel.ts';
import { shortcutHint } from '../palette.ts';
import { actionsPath, historyPath, runPath, screenTitleRef } from '../routes.ts';
import { isWaiting } from '../skeletonGate.ts';
import {
  ENSUITE_SHOWN,
  FAILING,
  agendaShown,
  blockRows,
  blockingIssues,
  clockOf,
  durationLabel,
  ensuiteSummary,
  failuresText,
  freshnessOf,
  lastFinished,
  longDayLabel,
  nextDayLabel,
  nextDayOf,
  nextDaySummary,
  nowIndex,
  recentFailures,
  rereadItems,
  sinceDayLabel,
  sinceLabel,
  sortedAttentes,
  prepWhenOf,
  stopsOf,
  supportIconOf,
  wantsDayRefresh,
  watchIssues,
} from '../todayModel.ts';
import type { BlockRow, Stop } from '../todayModel.ts';
import { ErrorBanner } from './ErrorBanner.tsx';
import { HEALTH_POLL_MS } from './ServerIssues.tsx';
import { HomeBubble } from './HomeBubble.tsx';
import { BoltIcon } from './HomeIcons.tsx';
import { HomeInbox } from './HomeInbox.tsx';
import { HomeMission } from './HomeMission.tsx';
import { HomeSubjects } from './HomeSubjects.tsx';
import { Panel, ZoneHeader } from './Hud.tsx';
import { Link } from './Link.tsx';
import { RunOutputs } from './OutputRow.tsx';
import { StatusGlyph } from './StatusGlyph.tsx';
import { ExternalIcon } from './SubjectIcons.tsx';
import '../home.css';
import '../today.css';

const RUNNING: RunFilters = { status: ['EN_COURS'] };
/** Dernier run fini, quand aucun run ne date d'hier ou d'aujourd'hui. */
const LATEST: RunFilters = { limit: 10 };
const NOW_TICK_MS = 30_000;
const NBSP = ' ';
const FAILURES_PATH = `?${FAILING.map((status) => `status=${status}`).join('&')}`;

/** Pictogrammes des cases qui ne sont pas des statuts (maquette #48). */
const SHAPES = {
  PPT: (
    <>
      <path d="M3 4.5h10.5v11H3z" />
      <path d="M13.5 7h3.5v8.5h-3.5M6 12.5V7.5h2.2a1.6 1.6 0 0 1 0 3.2H6" />
    </>
  ),
  DOC: (
    <>
      <path d="M5 2.5h7l3.5 3.5v11.5H5z" />
      <path d="M12 2.5V6h3.5M7.5 10h5M7.5 13h5" />
    </>
  ),
} as const;
type Shape = keyof typeof SHAPES;

function Glyph({ kind }: { kind: Shape | RunStatus }) {
  if (kind in SHAPES)
    return (
      <svg className="glyph" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
        {SHAPES[kind as Shape]}
      </svg>
    );
  return <StatusGlyph status={kind as RunStatus} />;
}

/** Case d'une ligne ; `tone` choisit sa couleur dans today.css. */
function TdSlot({ kind, tone }: { kind: Shape | RunStatus; tone: string }) {
  return (
    <span className="slot" data-k={tone} aria-hidden="true">
      <Glyph kind={kind} />
    </span>
  );
}

/** Texte d'une ouverture refusée : un code connu donne une phrase précise, jamais le texte reçu (il pourrait citer un chemin). */
const openFailure = (err: unknown): string => outputErrorText(err instanceof ApiError ? err : { status: -1, code: null, reason: null });
const dayOfIso = (iso: string): string => localDayOf(new Date(iso));

/** « 08:02 », « hier à 17:00 », « le 2 déc. à 17:00 ». */
function readClock(iso: string, today: string): string {
  const day = dayOfIso(iso);
  if (day === today) return clockOf(iso);
  const date = new Date(iso);
  const yesterday = localDayOf(new Date(date.getTime() + DAY_MS)) === today;
  return yesterday ? `hier à ${clockOf(iso)}` : `le ${date.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })} à ${clockOf(iso)}`;
}

/** Après un verbe : « à 08:02 », « hier à 17:00 », « le 2 déc. à 17:00 ». */
function atClock(iso: string, today: string): string {
  return dayOfIso(iso) === today ? `à ${clockOf(iso)}` : readClock(iso, today);
}

// --- Tête -----------------------------------------------------------------------------------------------------

function Hello({ today, now, bubble, zeroKey }: { today: string; now: number; bubble: ReactNode; zeroKey: number }) {
  const izy = useIzyView();
  const hint = shortcutHint();
  return (
    <section className="home-hello" aria-label="iZy">
      <div className="home-hello__fig">
        <IzyFigure
          state={izy.state}
          size="var(--home-izy-size)"
          mark={izy.mark}
          effect={zeroKey > 0 ? 'party' : null}
          effectKey={zeroKey}
          label={`iZy, ${IZY_STATE_LABELS[izy.state]}`}
          blink
        />
      </div>
      <h1 className="home-hello__title" ref={screenTitleRef} tabIndex={-1}>
        Accueil
        <small>
          {longDayLabel(today)} · <span className="num">{clockOf(new Date(now).toISOString())}</span>
        </small>
      </h1>
      <div className="home-hello__bubble">{bubble}</div>
      <div className="home-hello__launch">
        <Link to={actionsPath()} className="btn btn--primary btn--big">
          <BoltIcon />
          Lancer une action
        </Link>
        <small>
          ou{' '}
          {hint.keys.map((key) => (
            <kbd key={key} className="kbd">
              {key}
            </kbd>
          ))}{' '}
          de n’importe où
        </small>
      </div>
    </section>
  );
}

// --- Ce qui bloque --------------------------------------------------------------------------------------------

/** Réparation d'un problème du poste : commande à copier dans PowerShell, ou geste en phrase. */
function Fix({ error }: { error: HealthError }) {
  if (!error.fix) return null;
  return fixIsCommand(error) ? (
    <p className="home-block__fix">
      Pour réparer, dans PowerShell : <code className="td-fix">{error.fix}</code>
    </p>
  ) : (
    <p className="home-block__fix">Pour réparer : {error.fix}</p>
  );
}

function BlockLine({ row, now }: { row: BlockRow; now: number }) {
  if (row.kind === 'issue') {
    const { issue } = row;
    return (
      <div className="home-block">
        <TdSlot kind="PANNE" tone="h" />
        <div className="home-block__main">
          <h3 className="home-block__title">{issue.headline}</h3>
          <p className="home-block__text">{issue.effect}</p>
          <Fix error={issue.error} />
        </div>
        <div className="home-block__side">
          <span className="home-block__age">{sinceLabel(issue.error.at, now)}</span>
          {issue.error.runId ? (
            <Link to={runPath(issue.error.runId)} className="btn btn--sm">
              Ouvrir le run
            </Link>
          ) : null}
        </div>
      </div>
    );
  }
  if (row.kind === 'failures') {
    const text = failuresText(row.runs);
    const first = row.runs[0];
    return (
      <div className="home-block">
        <TdSlot kind={first.status} tone="h" />
        <div className="home-block__main">
          <h3 className="home-block__title">{text.title}</h3>
          <p className="home-block__text">{text.text}</p>
          <p className="home-block__fix">{text.fix}</p>
        </div>
        <div className="home-block__side">
          <span className="home-block__age">{sinceLabel(first.endedAt ?? first.startedAt ?? first.createdAt, now)}</span>
          {row.runs.length === 1 ? (
            <Link to={runPath(first.id)} className="btn btn--sm">
              Voir le CR
            </Link>
          ) : (
            <Link to={historyPath(FAILURES_PATH)} className="btn btn--sm">
              Voir les pannes
            </Link>
          )}
        </div>
      </div>
    );
  }
  const { decisions } = row;
  return (
    <div className="home-block">
      <TdSlot kind="A_VALIDER" tone="p" />
      <div className="home-block__main">
        <h3 className="home-block__title">{decisions.title}</h3>
        {decisions.text ? <p className="home-block__text">{decisions.text}</p> : null}
      </div>
      <div className="home-block__side">
        {decisions.oldest ? <span className="home-block__age">{sinceLabel(decisions.oldest, now)}</span> : null}
        <Link to={decidePath()} className="btn btn--sm">
          Décider
        </Link>
      </div>
    </div>
  );
}

/** Points à surveiller, repliés sous « Ce qui bloque » : ils ne bloquent aucun geste, la page ne les crie pas. */
function WatchFold({ issues }: { issues: IssueView[] }) {
  if (issues.length === 0) return null;
  const many = issues.length > 1;
  return (
    <details className="home-fold">
      <summary>
        <Chevron />
        <b>{`${issues.length}${NBSP}${many ? 'points à surveiller' : 'point à surveiller'}`}</b>
        <small>{many ? 'ne bloquent aucun geste' : 'ne bloque aucun geste'}</small>
      </summary>
      <ul className="home-watch">
        {issues.map((issue) => (
          <li key={issue.error.id}>
            <b>{issue.headline}</b> {issue.effect}
            <Fix error={issue.error} />
          </li>
        ))}
      </ul>
    </details>
  );
}

function BlockPanel({ rows, watch, now }: { rows: BlockRow[]; watch: IssueView[]; now: number }) {
  return (
    <Panel className="home-blocks" data-tour="bloque" tick={rows.length > 0 ? 'PANNE' : 'OK'} aria-labelledby="home-block-t">
      <ZoneHeader title="Ce qui bloque" id="home-block-t" count={rows.length > 0 ? rows.length : undefined} unit={rows.length > 0 ? (rows.length > 1 ? 'points' : 'point') : undefined} />
      {rows.length > 0 ? (
        <ul className="home-blocks__list">
          {rows.map((row) => (
            <li key={row.key}>
              <BlockLine row={row} now={now} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="td-calm">
          <Glyph kind="OK" />
          <b>Rien ne bloque.</b>
          <span>{watch.length > 0 ? 'Aucune décision en attente, aucune panne récente.' : 'Aucune décision en attente, aucune panne récente, poste en ordre.'}</span>
        </p>
      )}
      <WatchFold issues={watch} />
    </Panel>
  );
}

// --- Agenda ---------------------------------------------------------------------------------------------------

function SupportCell({ meeting, now, today, open, onPrepare }: { meeting: MeetingView; now: number; today: string; open: boolean; onPrepare: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const prep = meeting.prep;
  if (!prep) return null;
  const support = prep.support;
  const prepare = prep.launchable ? (
    <button type="button" className="btn btn--sm" aria-expanded={open} onClick={onPrepare}>
      {support?.state === 'failed' ? 'Préparer de nouveau' : 'Préparer'}
    </button>
  ) : null;
  if (!support) return prepare;
  if (support.state === 'running')
    return (
      <Link to={runPath(support.runId)} className="td-support" data-s="run">
        <TdSlot kind="EN_COURS" tone="s" />
        <b>Préparation en cours</b>
        <small>{sinceLabel(support.since, now)} · voir le run</small>
      </Link>
    );
  if (support.state === 'waiting')
    return (
      <Link to={decidePath(support.runId)} className="td-support" data-s="wait">
        <TdSlot kind={support.status === 'A_REPONDRE' ? 'A_REPONDRE' : 'A_VALIDER'} tone="s" />
        <b>Préparation à décider</b>
        <small>{support.status === 'A_REPONDRE' ? 'questions' : 'à valider'} · dans À décider</small>
      </Link>
    );
  if (support.state === 'failed')
    return (
      <span className="td-supwrap">
        <Link to={runPath(support.runId)} className="td-support" data-s="fail">
          <TdSlot kind="PANNE" tone="s" />
          <b>Préparation échouée</b>
          <small>{readClock(support.at, today)} · voir le CR</small>
        </Link>
        {prepare}
      </span>
    );
  const output = support.output;
  const late = Date.parse(support.at) > Date.parse(meeting.start);
  const when = `prêt ${atClock(support.at, today)}${late ? ', après le début' : ''}`;
  return (
    <span className="td-supwrap">
      {output ? (
        <button
          type="button"
          className="td-support"
          data-s="ready"
          title={`Ouvrir ${output.name} dans l’application associée`}
          onClick={() => {
            setError(null);
            openOutput(output.runId, output.n).catch((err: unknown) => setError(openFailure(err)));
          }}
        >
          <TdSlot kind={output.name.toLowerCase().endsWith('.pptx') ? 'PPT' : 'DOC'} tone="s" />
          <b>Ouvrir le support</b>
          <small className="mono">{output.name}</small>
        </button>
      ) : (
        <Link to={support.pending ? decidePath(support.runId) : runPath(support.runId)} className="td-support" data-s="ready">
          <TdSlot kind="DOC" tone="s" />
          <b>Voir le support</b>
          <small>compte rendu du run</small>
        </Link>
      )}
      <Link to={support.pending ? decidePath(support.runId) : runPath(support.runId)} className="td-suplink">
        {when} · {support.pending ? 'dans À décider' : 'voir le run'}
      </Link>
      {error ? (
        <span className="td-err" role="alert">
          {error}
        </span>
      ) : null}
    </span>
  );
}

function PrepareConfirm({ meeting, action, onClose }: { meeting: MeetingView; action: ActionSummary | null; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const prep = meeting.prep!;
  const model = modelOptions(action?.modelDefault)[0];
  return (
    <div className="td-confirm" role="group" aria-label={`Confirmer la préparation de « ${meeting.title} »`}>
      <dl>
        <dt>Action</dt>
        <dd>{prep.label}</dd>
        <dt>Date</dt>
        <dd>{prepWhenOf(meeting)}</dd>
        <dt>Modèle</dt>
        <dd>{model ? `${model.label} (${model.note ?? 'défaut'})` : 'défaut de l’action'}</dd>
      </dl>
      {error ? (
        <p className="td-err" role="alert">
          {error}
        </p>
      ) : null}
      <div className="td-confirm__btns">
        <button
          type="button"
          className="btn btn--sm btn--primary"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            setError(null);
            launchRun(prep.actionId, { [prep.param]: prep.value })
              .then(() => onClose())
              .catch((err: unknown) => {
                setBusy(false);
                setError(launchFailure(err, 'prep').message);
              });
          }}
        >
          {busy ? 'Lancement…' : 'Lancer la préparation'}
        </button>
        <button type="button" className="btn btn--sm" onClick={onClose} disabled={busy}>
          Annuler
        </button>
      </div>
    </div>
  );
}

/** Pièces d'une réunion préparée : le détail du dernier run, chargé à l'ouverture du dépliant seulement (composant monté ouvert). */
function SupportPieces({ runId }: { runId: string }) {
  const { data, error } = useRun(runId);
  return (
    <div className="td-pieces" id={`td-pieces-${runId}`}>
      {data ? (
        <RunOutputs run={data} />
      ) : error ? (
        <p className="td-err" role="alert">
          Les pièces n’ont pas pu être lues.
        </p>
      ) : (
        <p className="td-calm" role="status">
          Lecture des pièces…
        </p>
      )}
    </div>
  );
}

function StopLine({
  stop, now, today, open, onToggle, action, piecesOpen, onTogglePieces,
}: {
  stop: Stop; now: number; today: string; open: boolean; onToggle: () => void; action: ActionSummary | null; piecesOpen: boolean; onTogglePieces: () => void;
}) {
  const { meeting, when } = stop;
  const icon = supportIconOf(meeting);
  const [iconError, setIconError] = useState<string | null>(null);
  const label = when === 'past' ? 'passée' : when === 'now' ? 'en cours' : null;
  return (
    <li className="td-stop" data-when={when}>
      <span className="td-time">
        <b>{clockOf(meeting.start)}</b>
      </span>
      <span className="td-wp" aria-hidden="true" />
      <span className="td-what">
        <span className="td-what__head">
          <span className="td-what__title">{meeting.title}</span>
          {icon ? (
            <button
              type="button"
              className="td-doc"
              aria-label={icon.label}
              title={icon.label}
              onClick={() => {
                setIconError(null);
                openOutput(icon.runId, icon.n).catch((err: unknown) => setIconError(openFailure(err)));
              }}
            >
              <TdSlot kind={icon.kind} tone="s" />
            </button>
          ) : null}
        </span>
        <span className="td-what__meta">
          {label ? <span className="td-when">{label}</span> : null}
          <span>
            {[durationLabel(meeting.start, meeting.end), `fin à ${clockOf(meeting.end)}`].filter(Boolean).join(' · ')}
          </span>
          {meeting.url && when !== 'past' ? (
            <a className="td-join" href={meeting.url} target="_blank" rel="noopener noreferrer">
              Rejoindre
              <ExternalIcon />
              <span className="visually-hidden"> (nouvel onglet)</span>
            </a>
          ) : null}
          {icon ? (
            <button type="button" className="td-piecesbtn" aria-expanded={piecesOpen} aria-controls={`td-pieces-${icon.detailRunId}`} onClick={onTogglePieces}>
              Pièces
              <Chevron />
            </button>
          ) : null}
        </span>
        {iconError ? (
          <span className="td-err" role="alert">
            {iconError}
          </span>
        ) : null}
      </span>
      <span className="td-sup">
        <SupportCell meeting={meeting} now={now} today={today} open={open} onPrepare={onToggle} />
      </span>
      {open && meeting.prep ? <PrepareConfirm meeting={meeting} action={action} onClose={onToggle} /> : null}
      {piecesOpen && icon ? <SupportPieces runId={icon.detailRunId} /> : null}
    </li>
  );
}

/** Chevron des replis (`<details>`) : tourne d'un quart à l'ouverture (today.css). */
const Chevron = () => (
  <svg className="icon home-fold__chev" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
    <path d="M7.5 4.5l5.5 5.5-5.5 5.5" />
  </svg>
);

function AgendaPanel({ agenda, now, today, actions }: { agenda: AgendaView | null; now: number; today: string; actions: ActionSummary[] }) {
  const [open, setOpen] = useState<string | null>(null);
  const [pieces, setPieces] = useState<string | null>(null);
  if (!agenda || !agenda.available || !agendaShown(agenda, today)) return null;
  const stops = stopsOf(agenda.meetings, today, now);
  const mark = nowIndex(stops);
  const next = nextDayOf(agenda, today);
  const fresh = freshnessOf('agenda', agenda, today, (iso) => atClock(iso, today), dayOfIso);
  const actionOf = (id: string): ActionSummary | null => actions.find((action) => action.id === id) ?? null;
  const nowLine = (
    <li className="td-now" aria-hidden="true" key="now">
      <span>{clockOf(new Date(now).toISOString())}</span>
    </li>
  );

  return (
    <Panel className="home-agenda" aria-labelledby="home-agenda-t">
      <header className="zone-head">
        <h2 className="zone-head__title" id="home-agenda-t">
          Agenda
        </h2>
        <span className="zone-head__count" title={fresh.text}>
          {stops.length > 0 ? <b className="num">{stops.length}</b> : null}
          <span className="zone-head__unit">
            {stops.length === 0 ? 'aucune réunion aujourd’hui' : stops.length > 1 ? 'réunions aujourd’hui' : 'réunion aujourd’hui'}
          </span>
          {fresh.stale ? (
            <span className="home-stale">
              <StatusGlyph status="TIMEOUT" />
            </span>
          ) : null}
          <span className="visually-hidden"> · {fresh.text}</span>
        </span>
      </header>
      {stops.length > 0 ? (
        <ol className="td-route" aria-label={`Réunions du jour, ${stops.length}`}>
          {stops.flatMap((stop, index) => {
            const key = `${stop.meeting.start}|${stop.meeting.title}`;
            const line = (
              <StopLine
                key={key}
                stop={stop}
                now={now}
                today={today}
                open={open === key}
                onToggle={() => setOpen((current) => (current === key ? null : key))}
                action={stop.meeting.prep ? actionOf(stop.meeting.prep.actionId) : null}
                piecesOpen={pieces === key}
                onTogglePieces={() => setPieces((current) => (current === key ? null : key))}
              />
            );
            return index === mark ? [nowLine, line] : [line];
          })}
          {mark === stops.length ? nowLine : null}
        </ol>
      ) : null}
      {next ? (
        <details className="home-fold">
          <summary>
            <Chevron />
            <b>{nextDayLabel(next.day, today)}</b>
            <small>{nextDaySummary(next)}</small>
          </summary>
          {next.meetings.length > 0 ? (
            <ul className="td-mini">
              {next.meetings.map((meeting) => (
                <li key={`${meeting.start}|${meeting.title}`}>
                  <b>{clockOf(meeting.start)}</b>
                  <span>{meeting.title}</span>
                  <span>{meeting.prep?.support?.state === 'ready' ? <span className="td-tag">support prêt</span> : null}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </details>
      ) : null}
    </Panel>
  );
}

// --- Ensuite --------------------------------------------------------------------------------------------------

function AttenteLine({ item, today }: { item: AttenteView; today: string }) {
  const since = sinceDayLabel(item.since, today);
  return (
    <a className="td-row" href={item.url} target="_blank" rel="noopener noreferrer">
      <span className="td-row__main">
        <span className="td-row__title">{item.title}</span>
        <span className="td-row__meta">
          {item.author ? `${item.author} attend votre réponse dans ${item.source}` : `Une réponse est attendue dans ${item.source}`}
          {item.excerpt ? ' :' : '.'}
        </span>
        {item.excerpt ? <q className="td-quote">{item.excerpt}</q> : null}
      </span>
      <span className="td-row__side">
        {since ? <span>{since}</span> : null}
        <ExternalIcon />
        <span className="visually-hidden">ouvrir dans un nouvel onglet</span>
      </span>
    </a>
  );
}

function EnsuitePanel({ attentes, today }: { attentes: ReturnType<typeof useAttentes>['data']; today: string }) {
  const [all, setAll] = useState(false);
  if (!attentes || !attentes.available || attentes.items.length === 0) return null;
  const items = sortedAttentes(attentes.items);
  const shown = all ? items : items.slice(0, ENSUITE_SHOWN);
  const fresh = freshnessOf('attentes', attentes, today, (iso) => atClock(iso, today), dayOfIso);
  return (
    <Panel className="home-ensuite" aria-labelledby="home-ensuite-t">
      <details className="home-fold home-fold--panel">
        <summary title={fresh.text}>
          <Chevron />
          <h2 className="home-fold__title" id="home-ensuite-t">
            Ensuite
          </h2>
          <small>
            {ensuiteSummary(items, today)}
            {fresh.stale ? (
              <span className="home-stale">
                <StatusGlyph status="TIMEOUT" />
              </span>
            ) : null}
            <span className="visually-hidden"> · {fresh.text}</span>
          </small>
        </summary>
        <ul className="td-list">
          {shown.map((item) => (
            <li key={item.url}>
              <AttenteLine item={item} today={today} />
            </li>
          ))}
        </ul>
        {items.length > ENSUITE_SHOWN ? (
          <button type="button" className="more-btn" aria-expanded={all} onClick={() => setAll((value) => !value)}>
            {all ? 'Replier' : `Voir les ${items.length - ENSUITE_SHOWN}${NBSP}autres`}
          </button>
        ) : null}
      </details>
    </Panel>
  );
}

// --- Écran ----------------------------------------------------------------------------------------------------

/**
 * Relecture à l'ouverture quand le cache date d'un jour précédent (D339) : une fois par jour et par source, onglet
 * visible seulement. Un onglet laissé ouvert ne relance rien à minuit ni au réveil du poste tant qu'Arnaud ne le regarde pas.
 */
function useDayRefresh(kind: 'agenda' | 'attentes', view: Parameters<typeof wantsDayRefresh>[0], today: string, visible: boolean): void {
  const done = useRef<string | null>(null);
  useEffect(() => {
    if (!visible || done.current === today || !wantsDayRefresh(view, today, dayOfIso)) return;
    done.current = today;
    refreshFeed(kind).catch(() => undefined);
  }, [kind, view, today, visible]);
}

/** Ids arrivés pendant que l'Accueil est affiché (pas ceux du premier chargement) : leur marque de non-lu s'allume. */
function useArrivals(items: readonly InboxItem[] | null): ReadonlySet<string> {
  const known = useRef<Set<string> | null>(null);
  const arrived = useRef(new Set<string>());
  if (items) {
    if (known.current === null) known.current = new Set(items.map((item) => item.id));
    else
      for (const item of items) {
        if (!known.current.has(item.id)) {
          known.current.add(item.id);
          arrived.current.add(item.id);
        }
      }
  }
  return arrived.current;
}

/**
 * Heure du premier échec « serveur tombé » de la santé (réseau, 502-504), tant qu'il dure ; null dès qu'une lecture
 * aboutit. Sur l'Accueil, « Ce qui bloque » dit alors « iZy OS ne répond plus » à la place du bandeau.
 */
function useUnreachableSince(error: Error | null): string | null {
  const [since, setSince] = useState<string | null>(null);
  const down = error !== null && isUnreachable(error);
  useEffect(() => {
    setSince((current) => (down ? (current ?? new Date().toISOString()) : null));
  }, [down]);
  return since;
}

export function TodayView() {
  const now = useNow(NOW_TICK_MS);
  const today = localDayOf(new Date(now));
  const persona = usePersona();
  const link = useLinkState();
  const decideQuery = useDecide().state;
  const queue = decideQuery.data;
  const { state: inbox, refresh, zeroPlayed } = useInbox();
  const agenda = useAgenda();
  const attentes = useAttentes();
  const health = useHealth();
  const actions = useActions();
  const subjects = useSubjects();
  const running = useRuns(RUNNING).data?.items ?? [];
  // Runs d'hier et d'aujourd'hui : pannes des dernières 24 h et leurs relances, dernier run fini. La requête change une fois par jour.
  const since = localDayKey(now - DAY_MS);
  const recentFilters = useMemo<RunFilters>(() => ({ from: since, limit: 500 }), [since]);
  const recent = useRuns(recentFilters).data?.items ?? null;
  const lastRecent = recent ? lastFinished(recent) : null;
  const latest = useRuns(LATEST, recent !== null && lastRecent === null).data?.items ?? [];
  const last = lastRecent ?? lastFinished(latest);
  const visible = useTabVisible();
  const unreachableSince = useUnreachableSince(health.error);

  useDayRefresh('agenda', agenda.data, today, visible);
  useDayRefresh('attentes', attentes.data, today, visible);

  // Retour à l'Accueil : la boîte se relit tout de suite, sans attendre le prochain tick.
  useEffect(() => {
    refresh();
  }, [refresh]);

  // Santé de « Ce qui bloque » : relue au même rythme que le bandeau des autres écrans, onglet visible.
  const reloadHealth = health.reload;
  useEffect(() => {
    if (!visible) return;
    const timer = setInterval(() => reloadHealth(), HEALTH_POLL_MS);
    return () => clearInterval(timer);
  }, [visible, reloadHealth]);

  // Serveur injoignable : « Ce qui bloque » le dit seul, les encarts d'écran se taisent (une seule annonce par panne).
  const screenError = useScreenError(unreachableSince ? null : (decideQuery.error ?? inbox.error), 'L’Accueil n’a pas pu être lu en entier.');

  const failures = useMemo(() => (recent ? recentFailures(recent, now) : []), [recent, now]);
  const issues = blockingIssues(health.data?.errors ?? [], unreachableSince);
  const watch = watchIssues(health.data?.errors ?? [], unreachableSince);
  const rows = blockRows(issues, failures, queue);

  const oubliJours = persona.reglages.oubli_jours > 0 ? persona.reglages.oubli_jours : 3;
  const shownFailures = useMemo(() => new Set(failures.map((run) => run.id)), [failures]);
  const items = useMemo(() => rereadItems(inbox.data?.items ?? null, queue, shownFailures), [inbox.data, queue, shownFailures]);
  const overdue = useMemo(
    () => (items ?? []).filter((item) => item.readAt === null && now - arrival(item) > oubliJours * DAY_MS),
    [items, now, oubliJours],
  );
  const arrivals = useArrivals(inbox.data?.items ?? null);
  const live = running.find((run) => !run.queued) ?? null;
  const next = useMemo(() => passages(actions.data?.items ?? [], now)[0] ?? null, [actions.data, now]);
  const subjectTitle = (id: string | null | undefined): string | null => (id ? (subjects.data?.items.find((item) => item.id === id)?.title ?? null) : null);

  // Inbox zero : iZy joue ses confettis une fois par passage à zéro, la neige retombe (#82).
  const empty = items === null || inbox.error ? null : items.length === 0;
  const [zeroKey, setZeroKey] = useState(0);
  const zeroArmed = useRef(!zeroPlayed.current);
  const [snowKey, setSnowKey] = useState(0);
  const previousEmpty = useRef<boolean | null>(null);
  useEffect(() => {
    if (empty === null) return;
    if (!empty) zeroArmed.current = true;
    else if (zeroArmed.current) {
      zeroArmed.current = false;
      setZeroKey((key) => key + 1);
    }
    const before = previousEmpty.current;
    previousEmpty.current = empty;
    setSnowKey((key) => snowKeyAfter(before, empty, key));
  }, [empty]);

  return (
    <main className="page page--home">
      {screenError ? <ErrorBanner title={screenError.title} detail={screenError.detail} /> : null}
      <div className="home">
        <Hello today={today} now={now} zeroKey={zeroKey} bubble={<HomeBubble persona={persona} live={live} inbox={items} overdue={overdue} />} />
        <BlockPanel rows={rows} watch={watch} now={now} />
        <div className="home-pair">
          <HomeMission running={running} last={last} subjectTitle={subjectTitle} next={next} now={now} />
          <HomeInbox
            items={inbox.loading && !inbox.data ? null : items}
            failed={inbox.error !== null}
            overdue={overdue.length}
            oubliJours={oubliJours}
            arrivals={arrivals}
            zeroPlayed={zeroPlayed}
            refresh={refresh}
            now={now}
          />
        </div>
        <HomeSubjects data={subjects.data} waiting={isWaiting(subjects.loading, subjects.data, subjects.error, link)} now={now} />
        <div className="home-pair home-pair--soft" data-tour="agenda">
          <AgendaPanel agenda={agenda.data} now={now} today={today} actions={actions.data?.items ?? []} />
          <EnsuitePanel attentes={attentes.data} today={today} />
        </div>
      </div>
      <Snowfall playKey={snowKey} />
    </main>
  );
}
