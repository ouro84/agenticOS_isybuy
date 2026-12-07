// Écran « Aujourd'hui » (#48, ADR-0055, maquette `docs/design/aujourdhui-48/maquette.html`) : le nouvel accueil `/`.
// Trois bandes par urgence (D334) : ce qui bloque (santé, lectures échouées, questions et propositions ; cinq lignes au
// plus, D349), la route du jour (réunions et leur support, D336, D347), ensuite (le reste d'« À décider », les attentes,
// le prochain jour ouvré replié, D337, D343). Tout vient de l'API ; le calcul est dans `todayModel.ts`.
//
// Rien n'est écrit ailleurs que par les routes existantes : « Préparer » lance un run (`POST /api/runs`), « Ouvrir le
// support » ouvre une sortie (`POST /api/runs/:id/outputs/:n/open`), « Rafraîchir » relance une lecture.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { ApiError, launchRun, openOutput, refreshFeed } from '../api.ts';
import type { ActionSummary, AttenteView, HealthError, MeetingView, RunStatus, RunSummary, RunFilters } from '../api.ts';
import type { DecideItem } from '../decideApi.ts';
import { decidePath, outsideQueue } from '../decideModel.ts';
import { echeanceLabel, itemTitle, kindChip, localDayOf } from '../decideView.ts';
import { useDecide } from '../decide.tsx';
import { healthMessage, healthSource, fixIsCommand } from '../health.ts';
import { useScreenError } from '../healthState.ts';
import { DAY_MS, arrival, useNow, usePersona } from '../homeData.ts';
import { useActions, useAgenda, useAttentes, useHealth, useRuns, useTodo } from '../hooks.ts';
import { useInbox } from '../inbox.tsx';
import { IZY_STATE_LABELS, IzyFigure } from '../izy/IzyFigure.tsx';
import { useIzyView } from '../izy/store.ts';
import { modelOptions } from '../modelLabel.ts';
import { runPath, screenTitleRef } from '../routes.ts';
import {
  blockBand,
  carriedRunIds,
  clockOf,
  durationLabel,
  longDayLabel,
  nextDayLabel,
  nextDayOf,
  nextDaySummary,
  nowIndex,
  planQueue,
  readFailureOf,
  sinceDayLabel,
  sinceLabel,
  sortedAttentes,
  stopsOf,
  wantsDayRefresh,
} from '../todayModel.ts';
import type { BlockRow, ReadFailure, Stop } from '../todayModel.ts';
import { ErrorBanner } from './ErrorBanner.tsx';
import { HEALTH_POLL_MS } from './ServerIssues.tsx';
import { HomeBubble } from './HomeBubble.tsx';
import { Panel, ZoneHeader } from './Hud.tsx';
import { Link } from './Link.tsx';
import { StatusGlyph } from './StatusGlyph.tsx';
import { ExternalIcon } from './SubjectIcons.tsx';
import '../home.css';
import '../today.css';

const RUNNING: RunFilters = { status: ['EN_COURS'] };
const NOW_TICK_MS = 30_000;
const NBSP = ' ';

/** Pictogrammes des lignes qui ne sont pas des statuts (maquette #48). */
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
  REV: (
    <>
      <path d="M4 4h12v9H8l-4 3.5z" />
      <path d="M7.5 8.5l1.8 1.8 3.4-3.6" />
    </>
  ),
  REC: (
    <>
      <path d="M4 3.5h12v13H4z" />
      <path d="M7 7.5l1.4 1.4L11 6.3M7 12.5h6" />
    </>
  ),
  PJ: <path d="M13.5 6.5l-6 6a2 2 0 0 0 2.8 2.8l6.4-6.4a3.5 3.5 0 0 0-5-5L5.3 10.3a5 5 0 0 0 7 7" />,
  AT: (
    <>
      <circle cx="10" cy="10" r="3" />
      <path d="M13 10v1.5a2.5 2.5 0 0 0 5 0V10a8 8 0 1 0-3.2 6.4" />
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

const errMessage = (err: unknown): string => (err instanceof ApiError || err instanceof Error ? err.message : 'Erreur inattendue.');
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

// --- Ce qui bloque --------------------------------------------------------------------------------------------

const READ_LABELS: Record<ReadFailure['kind'], string> = {
  agenda: 'Lecture de l’agenda échouée',
  attentes: 'Lecture des attentes échouée',
  todo: 'Lecture de la to-do échouée',
};

function BlockLine({ row, now, today }: { row: BlockRow; now: number; today: string }) {
  if (row.kind === 'health') {
    const error = row.error;
    const body = (
      <>
        <TdSlot kind="PANNE" tone="h" />
        <span className="td-row__main">
          <span className="td-row__title">{healthSource(error.id)}</span>
          <span className="td-row__meta">
            <span>{healthMessage(error)}</span>
            {error.fix ? fixIsCommand(error) ? <code className="td-fix">{error.fix}</code> : <span>{error.fix}</span> : null}
          </span>
        </span>
        <span className="td-row__side">
          <span>{sinceLabel(error.at, now)}</span>
          {error.runId ? <span className="td-row__go">Voir le run</span> : null}
        </span>
      </>
    );
    return error.runId ? (
      <Link to={runPath(error.runId)} className="td-row">
        {body}
      </Link>
    ) : (
      <div className="td-row">{body}</div>
    );
  }
  if (row.kind === 'read') {
    const failure = row.failure;
    return (
      <Link to={runPath(failure.runId)} className="td-row">
        <TdSlot kind="TIMEOUT" tone="r" />
        <span className="td-row__main">
          <span className="td-row__title">{READ_LABELS[failure.kind]}</span>
          <span className="td-row__meta">
            {failure.lastValid
              ? `Dernière lecture valide : ${readClock(failure.lastValid, today)}. La liste affichée peut avoir changé.`
              : 'Aucune lecture valide pour l’instant.'}
          </span>
        </span>
        <span className="td-row__side">
          <span>à {readClock(failure.at, today)}</span>
          <span className="td-row__go">Voir le CR</span>
        </span>
      </Link>
    );
  }
  const item = row.item;
  const { title, action } = itemTitle(item);
  const chip = kindChip(item);
  const question = item.kind === 'question';
  return (
    <Link to={decidePath(item.run.id)} className="td-row">
      <TdSlot kind={question ? 'A_REPONDRE' : 'A_VALIDER'} tone={question ? 'q' : 'p'} />
      <span className="td-row__main">
        <span className="td-row__title">{title}</span>
        <span className="td-row__meta">{[chip, action ?? (title === item.run.label ? null : item.run.label)].filter(Boolean).join(' · ')}</span>
      </span>
      <span className="td-row__side">
        <span>{sinceLabel(item.waitingSince, now)}</span>
        <span className="td-row__go">{question ? 'Répondre' : 'Décider'}</span>
      </span>
    </Link>
  );
}

function BlockPanel({ health, failures, queue, now, today }: { health: HealthError[]; failures: ReadFailure[]; queue: DecideItem[]; now: number; today: string }) {
  const band = blockBand(health, failures, queue);
  return (
    <Panel className="td-block" tick={band.total > 0 ? 'A_VALIDER' : 'OK'} aria-labelledby="td-block-t">
      <ZoneHeader title="Ce qui bloque" id="td-block-t" count={band.total} unit={band.total > 1 ? 'éléments' : 'élément'} />
      {band.total > 0 ? (
        <ul className="td-list">
          {band.rows.map((row) => (
            <li key={row.key}>
              <BlockLine row={row} now={now} today={today} />
            </li>
          ))}
          {band.more > 0 ? (
            <li>
              <Link to={decidePath()} className="td-more">
                +{band.more} {band.more > 1 ? 'autres questions ou propositions' : 'autre question ou proposition'}
                <span>Décider →</span>
              </Link>
            </li>
          ) : null}
        </ul>
      ) : (
        <div className="td-calm">
          <Glyph kind="OK" />
          <b>Rien ne bloque.</b>
          <span>Aucune question, aucune proposition, poste en ordre.</span>
        </div>
      )}
    </Panel>
  );
}

// --- La route du jour -----------------------------------------------------------------------------------------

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
        <small>{support.status === 'A_REPONDRE' ? 'questions' : 'à valider'} · dans Décider</small>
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
            openOutput(support.runId, output.n).catch((err: unknown) => setError(errMessage(err)));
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
        <dd>{meeting.day}</dd>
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
            launchRun({ actionId: prep.actionId, params: { [prep.param]: meeting.day } })
              .then(() => onClose())
              .catch((err: unknown) => {
                setBusy(false);
                setError(errMessage(err));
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

function StopLine({ stop, now, today, open, onToggle, action }: { stop: Stop; now: number; today: string; open: boolean; onToggle: () => void; action: ActionSummary | null }) {
  const { meeting, when } = stop;
  const label = when === 'past' ? 'passée' : when === 'now' ? 'en cours' : null;
  return (
    <li className="td-stop" data-when={when}>
      <span className="td-time">
        <b>{clockOf(meeting.start)}</b>
        <small>{clockOf(meeting.end)}</small>
      </span>
      <span className="td-wp" aria-hidden="true" />
      <span className="td-what">
        <span className="td-what__title">{meeting.title}</span>
        <span className="td-what__meta">
          {label ? <span className="td-when">{label}</span> : null}
          <span>{durationLabel(meeting.start, meeting.end)}</span>
          {meeting.url && when !== 'past' ? (
            <a className="td-join" href={meeting.url} target="_blank" rel="noopener noreferrer">
              Rejoindre
              <ExternalIcon />
              <span className="visually-hidden"> (nouvel onglet)</span>
            </a>
          ) : null}
        </span>
      </span>
      <span className="td-sup">
        <SupportCell meeting={meeting} now={now} today={today} open={open} onPrepare={onToggle} />
      </span>
      {open && meeting.prep ? <PrepareConfirm meeting={meeting} action={action} onClose={onToggle} /> : null}
    </li>
  );
}

function OrphanLine({ item, today }: { item: DecideItem; today: string }) {
  const { title, action } = itemTitle(item);
  const due = echeanceLabel(item.echeance, today);
  return (
    <Link to={decidePath(item.run.id)} className="td-row">
      <TdSlot kind="DOC" tone="d" />
      <span className="td-row__main">
        <span className="td-row__title">{title}</span>
        <span className="td-row__meta">
          {action ?? 'Brouillon'}
          {due ? <Due label={due} /> : null}
        </span>
      </span>
      <span className="td-row__side">
        <span className="td-row__go">Relire</span>
      </span>
    </Link>
  );
}

function Due({ label }: { label: NonNullable<ReturnType<typeof echeanceLabel>> }) {
  return (
    <span className="dech" data-when={label.when === 'tomorrow' || label.when === 'future' ? undefined : label.when}>
      <span className="visually-hidden">{label.name}</span>
      <span aria-hidden="true">
        {label.text}
        {label.when === 'past' ? (
          <>
            {' · '}
            <span className="dech__past">passée</span>
          </>
        ) : null}
      </span>
    </span>
  );
}

const FRESH_WORDS = { agenda: { read: 'agenda lu', never: 'Agenda pas encore lu' }, attentes: { read: 'attentes lues', never: 'Attentes pas encore lues' } } as const;

function Freshness({ kind, readAt, failure, running, today, onRefresh, busy }: { kind: 'agenda' | 'attentes'; readAt: string | null; failure: ReadFailure | null; running: boolean; today: string; onRefresh: () => void; busy: boolean }) {
  const words = FRESH_WORDS[kind];
  const readText = readAt ? `${words.read} ${atClock(readAt, today)}` : null;
  let text: string;
  if (running) text = 'Lecture en cours…';
  else if (failure) text = `Lecture échouée ${atClock(failure.at, today)}${readText ? ` · ${readText}` : ''}`;
  else if (readText) text = readText.charAt(0).toUpperCase() + readText.slice(1);
  else text = words.never;
  const stale = !running && (failure !== null || (readAt !== null && dayOfIso(readAt) < today));
  return (
    <span className="td-fresh" data-stale={stale ? '' : undefined}>
      {stale ? <Glyph kind="TIMEOUT" /> : null}
      <span aria-live="polite">{text}</span>
      <button type="button" className="btn btn--sm" onClick={onRefresh} disabled={running || busy}>
        Rafraîchir
      </button>
    </span>
  );
}

function DayPanel({ agenda, orphans, now, today, actions, onRefresh, refreshBusy, refreshError }: {
  agenda: ReturnType<typeof useAgenda>['data'];
  orphans: DecideItem[];
  now: number;
  today: string;
  actions: ActionSummary[];
  onRefresh: () => void;
  refreshBusy: boolean;
  refreshError: string | null;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const available = agenda?.available === true ? agenda : null;
  const stops = available ? stopsOf(available.meetings, today, now) : [];
  const mark = nowIndex(stops);
  const supports = stops.filter((stop) => stop.meeting.prep?.support).length;
  const failure = available ? readFailureOf('agenda', available) : null;
  const actionOf = (id: string): ActionSummary | null => actions.find((action) => action.id === id) ?? null;
  const nowLine = (
    <li className="td-now" aria-hidden="true" key="now">
      <span>{clockOf(new Date(now).toISOString())}</span>
    </li>
  );

  let body: ReactNode;
  if (agenda === null || agenda === undefined) body = <p className="td-line">Lecture de l’agenda…</p>;
  else if (!available)
    body = (
      <p className="td-line">
        Aucune source d’agenda déclarée. Un fournisseur peut en déclarer une (<span className="mono">fournit: agenda</span>) ; le reste de la page marche sans.
      </p>
    );
  else if (available.readAt === null && stops.length === 0)
    body = <p className="td-line">{available.runningRunId ? 'Première lecture de l’agenda en cours.' : 'L’agenda n’a pas encore été lu.'}</p>;
  else if (stops.length === 0) body = <p className="td-line">Aucune réunion aujourd’hui.</p>;
  else
    body = (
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
            />
          );
          return index === mark ? [nowLine, line] : [line];
        })}
        {mark === stops.length ? nowLine : null}
      </ol>
    );

  return (
    <Panel raised tick="accent" className="td-day" aria-labelledby="td-day-t">
      <header className="td-dayhead">
        <h2 className="zone-head__title" id="td-day-t">
          Aujourd’hui
        </h2>
        {stops.length > 0 ? (
          <span className="zone-head__count">
            <span className="zone-head__unit">
              {stops.length}
              {NBSP}
              {stops.length > 1 ? 'réunions' : 'réunion'}
              {supports > 0 ? `, ${supports}${NBSP}${supports > 1 ? 'supports' : 'support'}` : ''}
            </span>
          </span>
        ) : null}
        {available ? (
          <Freshness kind="agenda" readAt={available.readAt} failure={failure} running={available.runningRunId !== null} today={today} onRefresh={onRefresh} busy={refreshBusy} />
        ) : null}
      </header>
      {refreshError ? (
        <p className="td-err" role="alert">
          {refreshError}
        </p>
      ) : null}
      {body}
      {orphans.length > 0 ? (
        <div className="td-extra">
          <h3 className="td-sub">Aussi pour aujourd’hui</h3>
          <ul className="td-list">
            {orphans.map((item) => (
              <li key={item.run.id}>
                <OrphanLine item={item} today={today} />
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </Panel>
  );
}

// --- Ensuite --------------------------------------------------------------------------------------------------

const NEXT_SHAPES: Record<string, Shape> = { revision: 'REV', recette: 'REC', pieces: 'PJ', brouillon: 'DOC' };
const NEXT_LABELS: Record<string, string> = { revision: 'Révision à valider', recette: 'Recette', pieces: 'Pièces à trier', brouillon: 'Brouillon' };

function NextLine({ item, now, today }: { item: DecideItem; now: number; today: string }) {
  const { title, action } = itemTitle(item);
  const chip = kindChip(item);
  const due = item.kind === 'brouillon' ? echeanceLabel(item.echeance, today) : null;
  return (
    <Link to={decidePath(item.run.id)} className="td-row">
      <TdSlot kind={NEXT_SHAPES[item.kind] ?? 'DOC'} tone="n" />
      <span className="td-row__main">
        <span className="td-row__title">{title}</span>
        <span className="td-row__meta">
          {[NEXT_LABELS[item.kind] ?? item.kind, chip, action].filter(Boolean).join(' · ')}
          {due ? <Due label={due} /> : null}
        </span>
      </span>
      <span className="td-row__side">{sinceLabel(item.waitingSince, now)}</span>
    </Link>
  );
}

function AttenteLine({ item, today }: { item: AttenteView; today: string }) {
  const since = sinceDayLabel(item.since, today);
  return (
    <a className="td-row" href={item.url} target="_blank" rel="noopener noreferrer">
      <TdSlot kind="AT" tone="w" />
      <span className="td-row__main">
        <span className="td-row__title">{item.title}</span>
        <span className="td-row__meta">
          <span className="td-tag">{item.source}</span>
          <span>{item.author ? `${item.author} attend votre réponse` : 'Une réponse est attendue'}</span>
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

function NextPanel({ queue, attentes, feed, refresh, agenda, now, today }: {
  queue: DecideItem[];
  attentes: AttenteView[];
  /** Vue des attentes : sa fraîcheur et « Rafraîchir » s'affichent dès qu'une source est déclarée. */
  feed: ReturnType<typeof useAttentes>['data'];
  refresh: FeedRefresh;
  agenda: ReturnType<typeof useAgenda>['data'];
  now: number;
  today: string;
}) {
  const [open, setOpen] = useState(false);
  const next = nextDayOf(agenda, today);
  const count = queue.length + attentes.length;
  const source = feed?.available === true ? feed : null;
  return (
    <Panel className="td-next" aria-labelledby="td-next-t">
      <ZoneHeader title="Ensuite" id="td-next-t" count={count} unit="en attente" />
      {queue.length > 0 ? (
        <div className="td-group">
          <h3 className="td-sub">À décider</h3>
          <ul className="td-list">
            {queue.map((item) => (
              <li key={item.run.id}>
                <NextLine item={item} now={now} today={today} />
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {source || attentes.length > 0 ? (
        <div className="td-group">
          <div className="td-subhead">
            <h3 className="td-sub">Attendu ailleurs</h3>
            {source ? (
              <Freshness
                kind="attentes"
                readAt={source.readAt}
                failure={readFailureOf('attentes', source)}
                running={source.runningRunId !== null}
                today={today}
                onRefresh={refresh.run}
                busy={refresh.busy}
              />
            ) : null}
          </div>
          {refresh.error ? (
            <p className="td-err" role="alert">
              {refresh.error}
            </p>
          ) : null}
          {attentes.length > 0 ? (
            <ul className="td-list">
              {attentes.map((item) => (
                <li key={item.url}>
                  <AttenteLine item={item} today={today} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="td-line">Aucune mention sans réponse.</p>
          )}
        </div>
      ) : null}
      {count === 0 && !source ? <p className="td-line">Rien d’autre en attente.</p> : null}
      {next ? (
        <>
          <button type="button" className="td-fold" aria-expanded={open} aria-controls="td-tomorrow" onClick={() => setOpen((value) => !value)}>
            <svg className="icon" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
              <path d="M7.5 4.5l5.5 5.5-5.5 5.5" />
            </svg>
            <span>
              <b>{nextDayLabel(next.day, today)}</b>
              <small>{nextDaySummary(next)}</small>
            </span>
            <span className="td-fold__go">{open ? 'Replier' : 'Ouvrir'}</span>
          </button>
          <div className="td-fold-body" id="td-tomorrow" hidden={!open}>
            {open && next.meetings.length > 0 ? (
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
          </div>
        </>
      ) : null}
    </Panel>
  );
}

// --- Écran ----------------------------------------------------------------------------------------------------

/** Vrai quand l'onglet est visible ; suit `visibilitychange`. */
function useVisible(): boolean {
  const [visible, setVisible] = useState(() => document.visibilityState === 'visible');
  useEffect(() => {
    const onChange = (): void => setVisible(document.visibilityState === 'visible');
    document.addEventListener('visibilitychange', onChange);
    return () => document.removeEventListener('visibilitychange', onChange);
  }, []);
  return visible;
}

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

interface FeedRefresh {
  run: () => void;
  busy: boolean;
  error: string | null;
}

/** « Rafraîchir » d'une source : relance la lecture, puis relit la vue. */
function useFeedRefresh(kind: 'agenda' | 'attentes', reload: () => void): FeedRefresh {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = (): void => {
    setBusy(true);
    setError(null);
    refreshFeed(kind)
      .then(() => reload())
      .catch((err: unknown) => setError(errMessage(err)))
      .finally(() => setBusy(false));
  };
  return { run, busy, error };
}

export function TodayView() {
  const now = useNow(NOW_TICK_MS);
  const today = localDayOf(new Date(now));
  const persona = usePersona();
  const izy = useIzyView();
  const decide = useDecide().state;
  const queue = useMemo(() => decide.data?.items ?? [], [decide.data]);
  const agenda = useAgenda();
  const attentes = useAttentes();
  const todo = useTodo();
  const health = useHealth();
  const actions = useActions();
  const inbox = useInbox().state;
  const running = useRuns(RUNNING).data?.items ?? [];
  // Le run en cours ne nourrit que la bulle : pas de ligne « run en cours » ici (D347, le Dashboard la porte).
  const live: RunSummary | null = running.find((run) => !run.queued) ?? null;
  const screenError = useScreenError(decide.error, 'La file « À décider » n’a pas pu être lue.');
  const visible = useVisible();
  const agendaRefresh = useFeedRefresh('agenda', agenda.reload);
  const attentesRefresh = useFeedRefresh('attentes', attentes.reload);

  useDayRefresh('agenda', agenda.data, today, visible);
  useDayRefresh('attentes', attentes.data, today, visible);

  // Santé de « Ce qui bloque » : relue au même rythme que le bandeau du serveur, onglet visible, pour ne pas le contredire.
  const reloadHealth = health.reload;
  useEffect(() => {
    if (!visible) return;
    const timer = setInterval(() => reloadHealth(), HEALTH_POLL_MS);
    return () => clearInterval(timer);
  }, [visible, reloadHealth]);

  const oubliJours = persona.reglages.oubli_jours > 0 ? persona.reglages.oubli_jours : 3;
  const inboxItems = useMemo(() => (inbox.data ? outsideQueue(inbox.data.items, decide.data) : null), [inbox.data, decide.data]);
  const overdue = useMemo(
    () => (inboxItems ?? []).filter((item) => item.readAt === null && now - arrival(item) > oubliJours * DAY_MS).sort((a, b) => arrival(a) - arrival(b)),
    [inboxItems, now, oubliJours],
  );

  const healthErrors = (health.data?.errors ?? []).filter((error) => error.level !== 'warning');
  const failures = [readFailureOf('agenda', agenda.data), readFailureOf('attentes', attentes.data), readFailureOf('todo', todo.data)].filter(
    (failure): failure is ReadFailure => failure !== null,
  );
  const meetings = agenda.data?.available ? agenda.data.meetings : [];
  const plan = planQueue(queue, today, carriedRunIds(meetings.filter((meeting) => meeting.day === today)));
  const attenteItems = attentes.data?.available ? sortedAttentes(attentes.data.items) : [];

  return (
    <main className="page page--today">
      {screenError ? <ErrorBanner title={screenError.title} detail={screenError.detail} /> : null}
      <div className="td">
        <div className="td-top">
          <section className="td-hello" aria-label="iZy">
            <div className="td-hello__fig">
              <IzyFigure state={izy.state} size="var(--td-izy-size)" mark={izy.mark} label={`iZy, ${IZY_STATE_LABELS[izy.state]}`} blink />
            </div>
            <p className="td-hello__state" aria-hidden="true">
              iZy · <b>{IZY_STATE_LABELS[izy.state]}</b>
            </p>
            <div className="td-hello__right">
              <h1 className="td-h1" ref={screenTitleRef} tabIndex={-1}>
                Aujourd’hui
                <small>
                  {longDayLabel(today)} · {clockOf(new Date(now).toISOString())}
                </small>
              </h1>
              <HomeBubble persona={persona} live={live} inbox={inboxItems} overdue={overdue} />
            </div>
          </section>
          <BlockPanel health={healthErrors} failures={failures} queue={queue} now={now} today={today} />
        </div>
        <div className="td-main">
          <DayPanel
            agenda={agenda.data}
            orphans={plan.today}
            now={now}
            today={today}
            actions={actions.data?.items ?? []}
            onRefresh={agendaRefresh.run}
            refreshBusy={agendaRefresh.busy}
            refreshError={agendaRefresh.error}
          />
          <NextPanel queue={plan.next} attentes={attenteItems} feed={attentes.data} refresh={attentesRefresh} agenda={agenda.data} now={now} today={today} />
        </div>
      </div>
    </main>
  );
}
