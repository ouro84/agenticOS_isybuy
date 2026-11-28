// Lignes de l'écran Actions (ADR-0034, D118 et D121) : statut écrit, libellé, description, fournisseur, dernier et
// prochain passage ; et bande « À regarder » (défauts récents, repliable). Tout texte venu du registre ou des runs
// (libellé, description, noms de paramètres, code du Planificateur) est rendu en nœud texte : jamais interprété.
import type { ReactNode } from 'react';
import type { ActionsJourney, PlannedView, RunSummary } from '../api.ts';
import { countdown, lastPassageText, lastResultOf } from '../actionsModel.ts';
import type { ActionActivity, ActionBlockEntry, LastResult } from '../actionsModel.ts';
import { formatAgo, formatDate, formatRank, formatWhen, plural, statusLabel } from '../format.ts';
import { providerLabel } from '../provider.ts';
import { actionPath, runPath } from '../routes.ts';
import { CalendarIcon } from './ActionsIcons.tsx';
import { ActionTip } from './ActionTip.tsx';
import { Slot } from './Hud.tsx';
import { Link } from './Link.tsx';
import { StatusGlyph } from './StatusGlyph.tsx';

/** Lien vers la fiche d'une action en gardant la query string des filtres (`search` : « ?q=… » ou vide). */
export const actionHref = (id: string, search: string): string => `${actionPath(id)}${search}`;

interface LastProps {
  last: LastResult | null;
  running: RunSummary | null;
  /** La liste des runs relue couvre tout l'historique : « jamais lancée » est sûr. */
  complete: boolean;
  now: number;
}

/** Dernier passage écrit : « Échec il y a 3 j », « En cours », « Jamais lancée ». Contenu d'une cellule, sans conteneur. */
export function LastPassage({ last, running, complete, now }: LastProps): ReactNode {
  if (running) {
    return (
      <>
        <b className="arow__st" data-status="EN_COURS">
          {running.queued ? 'En file' : 'En cours'}
        </b>
        <span className="arow__date">
          {running.queued
            ? running.queuePosition !== null
              ? formatRank(running.queuePosition)
              : 'en attente'
            : `démarré ${formatAgo(running.startedAt ?? running.createdAt, now)}`}
        </span>
      </>
    );
  }
  if (last) {
    return (
      <>
        <b className="arow__st" data-status={last.status} title={lastPassageText(last, now)}>
          {statusLabel(last.status)}
        </b>
        <span className="arow__date">{formatAgo(last.at, now)}</span>
      </>
    );
  }
  return <span className="quiet">{complete ? lastPassageText(null, now) : 'Aucun run récent'}</span>;
}

/** Texte du prochain passage d'une action planifiée, ou son état quand il n'y a pas de date (Planificateur). */
export function NextPassageText({ planned, now }: { planned: PlannedView; now: number }): ReactNode {
  if (planned.state === 'Disabled') return <span className="quiet">tâche désactivée</span>;
  if (planned.state === 'Running') return <b className="arow__st" data-status="EN_COURS">passage en cours</b>;
  if (!planned.nextRunAt) return <span className="quiet">aucun passage prévu</span>;
  const left = countdown(planned.nextRunAt, now);
  return (
    <>
      <b>
        <CalendarIcon />
        <time dateTime={planned.nextRunAt} title={formatDate(planned.nextRunAt)}>
          {formatWhen(planned.nextRunAt, now)}
        </time>
      </b>
      <span className="arow__date">{left === 'maintenant' ? 'maintenant' : `dans ${left}`}</span>
    </>
  );
}

/** Voyant 32 px d'une ligne : run en cours, dernier résultat, ou case vide en pointillés. */
export function RowSlot({ last, running, size = 32 }: { last: LastResult | null; running: RunSummary | null; size?: number }) {
  if (running) {
    return (
      <Slot size={size} status="EN_COURS">
        <StatusGlyph status="EN_COURS" queued={running.queued} />
      </Slot>
    );
  }
  return last ? <Slot size={size} status={last.status} /> : <Slot size={size} empty />;
}

/** Noms des paramètres : trois au plus, le reste compté. */
function ParamsLine({ names }: { names: readonly string[] }) {
  if (names.length === 0) return <>sans paramètre</>;
  const shown = names.slice(0, 3);
  return (
    <>
      {names.length > 1 ? 'paramètres' : 'paramètre'}{' '}
      {shown.map((name, index) => (
        <span key={name}>
          {index > 0 ? ', ' : ''}
          <span className="mono">{name}</span>
        </span>
      ))}
      {names.length > shown.length ? ` +${names.length - shown.length}` : ''}
    </>
  );
}

interface RowProps {
  entry: ActionBlockEntry;
  activity: ActionActivity;
  /** Action choisie (`/actions/:id`) : surlignée à chacune de ses places. */
  selected: boolean;
  /** Première place de l'action choisie : seule à porter `aria-current`. */
  current: boolean;
  complete: boolean;
  now: number;
  /** Query string des filtres, gardée dans le lien. */
  search: string;
  /** Parcours du registre : partie Déroulé de l'infobulle (ADR-0040). */
  journeys: readonly ActionsJourney[];
}

/** Ligne d'une action : lien vers sa fiche, sur une grille de colonnes fixes (comparer d'un balayage). */
export function ActionRow({ entry, activity, selected, current, complete, now, search, journeys }: RowProps) {
  const { action, alsoIn } = entry;
  const last = lastResultOf(action, activity);
  const running = activity.running;
  const description = action.description ?? null;
  // Infobulle d'action (ADR-0040) au survol et au focus clavier : elle remplace le `title` natif de la description.
  return (
    <li>
      <ActionTip action={action} journeys={journeys}>
        {(tip) => (
          <Link
            {...tip}
            to={actionHref(action.id, search)}
            className="crow arow"
            current={current}
            data-selected={selected ? '' : undefined}
            data-live={running ? (running.queued ? 'queued' : 'running') : undefined}
          >
            <span className="crow__slot">
              <RowSlot last={last} running={running} />
            </span>
            <span className="crow__name">
              <span className="arow__title">{action.label}</span>
              {alsoIn.length > 0 ? (
                <span className="atag arow__also" title={`aussi dans ${alsoIn.join(' ; ')}`}>
                  aussi dans {alsoIn.join(' ; ')}
                </span>
              ) : null}
              {description ? <span className="arow__desc">{description}</span> : null}
              <span className="arow__sub">
                <ParamsLine names={action.params.map((param) => param.name)} />
              </span>
            </span>
            <span className="aprov arow__prov">{providerLabel(action.provider)}</span>
            <span className="arow__last">
              <LastPassage last={last} running={running} complete={complete} now={now} />
            </span>
            <span className="arow__next">
              {action.planned ? <NextPassageText planned={action.planned} now={now} /> : <span className="quiet">à la demande</span>}
            </span>
          </Link>
        )}
      </ActionTip>
    </li>
  );
}

// ---------- « À regarder » ----------

interface LookProps {
  /** Id unique du bloc (`aria-controls`, titre). */
  id: string;
  entries: readonly ActionBlockEntry[];
  activity: Map<string, ActionActivity>;
  open: boolean;
  onToggle: (open: boolean) => void;
  now: number;
  search: string;
}

/**
 * Défauts récents (14 jours) : un dernier résultat en défaut ou un passage manqué. Repliable, état mémorisé par
 * l'écran. Signalé sans alarme : aucune couleur ne porte seule le statut, le mot et la date sont écrits.
 */
export function LookBand({ id, entries, activity, open, onToggle, now, search }: LookProps) {
  const listId = `${id}-list`;
  return (
    <section className="look" aria-labelledby={`${id}-title`} data-open={open ? 'true' : 'false'}>
      <h3 className="look__heading" id={`${id}-title`}>
        <button type="button" className="look__head" aria-expanded={open} aria-controls={listId} onClick={() => onToggle(!open)}>
          <span className="look__title">
            <svg className="icon look__chev" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
              <path d="m7.5 5 5 5-5 5" />
            </svg>
            À regarder
          </span>
          <span className="look__meta">
            {plural(entries.length, 'action', 'actions')}, dernier passage hors OK ou manqué depuis moins de 14 jours
          </span>
        </button>
      </h3>
      <ul className="look__list" id={listId} hidden={!open}>
        {open
          ? entries.map(({ action, defect }) => {
              const last = lastResultOf(action, activity.get(action.id) ?? { last: null, running: null });
              const missed = action.planned?.missed ?? null;
              const failed = defect?.reason === 'echec' && last !== null;
              return (
                <li className="look__item" key={action.id}>
                  <Link to={actionHref(action.id, search)} className="look__main">
                    <Slot size={28} status={failed && last ? last.status : 'TIMEOUT'} />
                    <span className="look__text">
                      <b>{action.label}</b>
                      <span className="look__why">
                        {failed
                          ? lastPassageText(last, now)
                          : `Passage manqué · ${formatAgo(defect?.at ?? missed?.at, now)}${missed ? ` · code ${missed.code}` : ''}`}
                      </span>
                    </span>
                  </Link>
                  {failed && defect?.runId ? (
                    <Link to={runPath(defect.runId)} className="btn btn--sm look__btn">
                      Ouvrir le CR
                      <span className="visually-hidden"> : {action.label}</span>
                    </Link>
                  ) : null}
                </li>
              );
            })
          : null}
      </ul>
    </section>
  );
}
