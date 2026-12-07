import type { CSSProperties } from 'react';
import type { ActionSummary, PlannedView, SchedulerState } from '../api.ts';
import { activityOf, countdown, lastResultOf, mapPosition, mapWindow, RECHARGE_CELLS, recharge } from '../actionsModel.ts';
import type { ActionActivity, MapWindow } from '../actionsModel.ts';
import { formatWhen, plural, statusLabel } from '../format.ts';
import { runPath } from '../routes.ts';
import { CalendarIcon } from './ActionsIcons.tsx';
import { actionHref } from './ActionRow.tsx';
import { Gauge } from './Hud.tsx';
import { Link } from './Link.tsx';
import { StatusGlyph } from './StatusGlyph.tsx';

const dayNumber = new Intl.DateTimeFormat('fr-FR', { day: 'numeric' });
const dayLong = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
const monthLong = new Intl.DateTimeFormat('fr-FR', { month: 'long' });
const dayMonth = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' });

/** « du 16 au 30 novembre », ou « du 27 nov. au 11 déc. » quand la fenêtre change de mois. */
function rangeLabel(frame: MapWindow): string {
  const first = frame.days[0] as Date;
  const last = frame.days[frame.days.length - 1] as Date;
  if (first.getMonth() === last.getMonth()) return `du ${dayNumber.format(first)} au ${dayNumber.format(last)} ${monthLong.format(last)}`;
  return `du ${dayMonth.format(first)} au ${dayMonth.format(last)}`;
}

const at = (x: number): CSSProperties => ({ '--x': `${x}%` }) as CSSProperties;

/** Compte à rebours de la colonne gauche : état du Planificateur quand il n'y a pas de date. */
function Countdown({ planned, now }: { planned: PlannedView; now: number }) {
  if (planned.state === 'Disabled') return <p className="lane__cd lane__cd--quiet">tâche désactivée</p>;
  if (planned.state === 'Running') return <p className="lane__cd lane__cd--quiet">passage en cours</p>;
  if (!planned.nextRunAt) return <p className="lane__cd lane__cd--quiet">aucun passage prévu</p>;
  return (
    <p className="lane__cd">
      <b className="num">{countdown(planned.nextRunAt, now)}</b>
      <span>
        avant <time dateTime={planned.nextRunAt}>{formatWhen(planned.nextRunAt, now)}</time>
      </span>
    </p>
  );
}

interface LaneProps {
  action: ActionSummary & { planned: PlannedView };
  activity: ActionActivity;
  frame: MapWindow;
  now: number;
  soon: boolean;
  /** Query string des filtres, gardée dans le lien (comme les lignes et les cartes de routine). */
  search: string;
}

/** Couloir d'une action planifiée : nom, compte à rebours et recharge | piste sur 15 jours. */
function Lane({ action, activity, frame, now, soon, search }: LaneProps) {
  const { planned } = action;
  const share = recharge(planned, now);
  const last = lastResultOf(action, activity);
  const lastX = last ? mapPosition(frame, Date.parse(last.at)) : null;
  const missX = planned.missed ? mapPosition(frame, Date.parse(planned.missed.at)) : null;
  const nextX = planned.nextRunAt && planned.state !== 'Disabled' ? mapPosition(frame, Date.parse(planned.nextRunAt)) : null;
  const nowX = mapPosition(frame, now);
  return (
    <li className="lane" data-soon={soon ? '' : undefined}>
      <div className="lane__info">
        <Link to={actionHref(action.id, search)} className="lane__name">
          {action.label}
        </Link>
        <Countdown planned={planned} now={now} />
        <Gauge total={RECHARGE_CELLS} filled={share === null ? 0 : share * RECHARGE_CELLS} tone="accent" height={8} className="lane__gauge" />
        <p className="lane__recharge">
          {share !== null ? `recharge ${Math.round(share * 100)} %` : 'aucun déclenchement relevé'}
          <span className="visually-hidden"> : part écoulée depuis le dernier déclenchement, une case par douzième</span>
        </p>
      </div>
      <div className="lane__track">
        <span className="lane__rail" aria-hidden="true" />
        {last && lastX !== null ? (
          <Link to={runPath(last.id)} className="mark" style={at(lastX)} data-status={last.status} title={`dernier résultat ${statusLabel(last.status)}, ${formatWhen(last.at, now)}`}>
            <span className="mark__box">
              <StatusGlyph status={last.status} />
            </span>
            <span className="visually-hidden">
              Dernier résultat {statusLabel(last.status)}, {formatWhen(last.at, now)} : ouvrir le CR
            </span>
          </Link>
        ) : null}
        {planned.missed && missX !== null ? (
          <span
            className="mark mark--missed"
            style={at(missX)}
            data-status="TIMEOUT"
            role="img"
            aria-label={`Passage manqué ${formatWhen(planned.missed.at, now)}, code ${planned.missed.code} : aucun run n’a suivi`}
            title={`passage manqué ${formatWhen(planned.missed.at, now)}, code ${planned.missed.code}`}
          >
            <span className="mark__box">
              <StatusGlyph status="TIMEOUT" />
            </span>
          </span>
        ) : null}
        {nextX !== null && planned.nextRunAt ? (
          <span
            className="mark mark--next"
            style={at(nextX)}
            role="img"
            aria-label={`Prochain passage ${formatWhen(planned.nextRunAt, now)}`}
            title={`prochain passage ${formatWhen(planned.nextRunAt, now)}`}
          >
            <span className="mark__box">
              <CalendarIcon />
            </span>
          </span>
        ) : null}
        {nowX !== null ? <span className="lane__now" style={at(nowX)} aria-hidden="true" /> : null}
      </div>
    </li>
  );
}

interface MapProps {
  /** Actions lançables qui ont une tâche planifiée. */
  actions: ActionSummary[];
  scheduler: SchedulerState | null;
  activity: Map<string, ActionActivity>;
  now: number;
  /** Query string des filtres de l'écran (« ?q=… » ou vide), gardée dans les liens vers une fiche d'action. */
  search: string;
}

/**
 * Carte des passages (DESIGN.md, signature de l'écran Actions) : un couloir par action planifiée sur 15 jours,
 * dernier résultat, passage manqué, prochain passage et trait « maintenant » ; colonne gauche : compte à rebours et
 * minuteur de recharge. Les dates viennent du Planificateur (R24, ADR-0018), lues par le serveur. Depuis #131, elle se
 * déplie dans le bloc Planifiées de l'écran Lancer : une section sans panneau, le bandeau replié porte déjà son titre.
 */
export function ActionsPassMap({ actions, scheduler, activity, now, search }: MapProps) {
  const frame = mapWindow(now);
  const planned = actions.filter((action): action is ActionSummary & { planned: PlannedView } => Boolean(action.planned));
  // Le plus proche en tête : c'est le prochain, en sarcelle.
  const sorted = [...planned].sort((a, b) => {
    const next = (x: PlannedView): number => (x.nextRunAt && x.state !== 'Disabled' ? Date.parse(x.nextRunAt) : Number.POSITIVE_INFINITY);
    return next(a.planned) - next(b.planned);
  });
  const soonId = sorted[0]?.planned.nextRunAt && sorted[0].planned.state !== 'Disabled' ? sorted[0].id : null;

  return (
    <section className="passmap" aria-label="Carte des passages">
      <p className="passmap__range">
        {rangeLabel(frame)} · {plural(planned.length, 'action planifiée', 'actions planifiées')}
      </p>
      {scheduler?.error ? (
        <p className="passmap__warn" role="status">
          <StatusGlyph status="TIMEOUT" />
          <span>
            Lecture du Planificateur en échec : {scheduler.error}
            {scheduler.readAt ? ` (dernière lecture réussie ${formatWhen(scheduler.readAt, now)})` : ''}. Les dates ci-dessous peuvent dater.
          </span>
        </p>
      ) : scheduler?.pending && !scheduler.readAt ? (
        <p className="passmap__warn passmap__warn--quiet" role="status">
          Lecture du Planificateur en cours…
        </p>
      ) : null}
      {sorted.length > 0 ? (
        <>
          <div className="lane lane--head" aria-hidden="true">
            <span className="lane__info">Action et recharge</span>
            <div className="lane__days">
              {frame.days.map((day, index) => (
                <span key={day.getTime()} className="lane__day" data-today={index === frame.today ? '' : undefined} title={dayLong.format(day)}>
                  {dayNumber.format(day)}
                </span>
              ))}
            </div>
          </div>
          <ol className="lanes">
            {sorted.map((action) => (
              <Lane key={action.id} action={action} activity={activityOf(activity, action.id)} frame={frame} now={now} soon={action.id === soonId} search={search} />
            ))}
          </ol>
          <p className="passmap__legend">
            <span>
              <StatusGlyph status="OK" />
              dernier résultat (lien vers le CR)
            </span>
            <span>
              <StatusGlyph status="TIMEOUT" />
              passage manqué (code au survol)
            </span>
            <span>
              <CalendarIcon />
              prochain passage
            </span>
            <span>
              <i className="passmap__now-key" aria-hidden="true" />
              maintenant
            </span>
            <span className="passmap__scale">recharge : une case par douzième de l’intervalle entre deux passages</span>
          </p>
        </>
      ) : null}
    </section>
  );
}
