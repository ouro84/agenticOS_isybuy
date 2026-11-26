import { providerLabel } from '../provider.ts';
import { useEffect, useId, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { ActionsResponse, ActionSummary, PlannedView, RunFilters } from '../api.ts';
import { activityByAction, activityOf, isLaunchable, lastResultOf } from '../actionsModel.ts';
import type { ActionActivity } from '../actionsModel.ts';
import { formatDate, formatWhen, plural, runnerLabel, statusLabel } from '../format.ts';
import { useActions, useRuns } from '../hooks.ts';
import { actionPath, homePath, screenTitleRef } from '../routes.ts';
import '../actions.css';
import { CalendarIcon, RunnerIcon } from './ActionsIcons.tsx';
import { ActionsPassMap } from './ActionsPassMap.tsx';
import { useScreenError } from '../healthState.ts';
import { ErrorBanner } from './ErrorBanner.tsx';
import { Panel, Slot, ZoneHeader } from './Hud.tsx';
import { Link } from './Link.tsx';
import { RegistryErrors, UndeclaredPrompts } from './RegistryIssues.tsx';
import { StatusGlyph } from './StatusGlyph.tsx';

/** Runs relus pour le dernier résultat et les runs en cours de chaque action (du plus récent au plus ancien). */
const RECENT_RUNS: RunFilters = { limit: 500 };

/** Heure courante relue chaque minute : « dans 12 min » et la carte des passages restent justes sans requête. */
export function useMinuteClock(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/** Ce que l'écran a lu, passé au panneau Lancement. */
export interface ActionsContext {
  data: ActionsResponse | null;
  error: Error | null;
  loading: boolean;
  activity: Map<string, ActionActivity>;
  /** Runs EN_COURS démarrés (hors file), toutes actions. */
  activeCount: number;
  now: number;
}

/** Regroupe par fournisseur en gardant l'ordre du registre. */
function byProvider(actions: ActionSummary[]): { provider: string; items: ActionSummary[] }[] {
  const groups: { provider: string; items: ActionSummary[] }[] = [];
  for (const action of actions) {
    const group = groups.find((g) => g.provider === action.provider);
    if (group) group.items.push(action);
    else groups.push({ provider: action.provider, items: [action] });
  }
  return groups;
}

/** Prochain passage d'une ligne : la date, ou l'état du Planificateur quand il n'y en a pas. */
export function NextPassage({ planned, now }: { planned: PlannedView; now: number }) {
  if (planned.state === 'Disabled') return <span className="quiet">tâche désactivée</span>;
  if (planned.state === 'Running') return <span>en cours</span>;
  if (!planned.nextRunAt) return <span className="quiet">aucun passage prévu</span>;
  return (
    <time className="num" dateTime={planned.nextRunAt} title={formatDate(planned.nextRunAt)}>
      {formatWhen(planned.nextRunAt, now)}
    </time>
  );
}

interface RowProps {
  action: ActionSummary;
  activity: ActionActivity;
  selected: boolean;
  /** La liste des runs relue couvre tout l'historique : « jamais lancée » est sûr. */
  complete: boolean;
  now: number;
}

/** Ligne du panneau : voyant du dernier résultat, nom, plaque du runner, paramètres, prochain passage. */
function CommandRow({ action, activity, selected, complete, now }: RowProps) {
  const last = lastResultOf(action, activity);
  const running = activity.running;
  const lastText = running
    ? running.queued
      ? 'en file'
      : 'en cours'
    : last
      ? `${statusLabel(last.status)} ${formatWhen(last.at, now)}`
      : complete
        ? 'jamais lancée'
        : 'aucun run récent';
  const count = action.params.length;
  return (
    <li>
      <Link to={actionPath(action.id)} className="crow" current={selected} data-live={running ? (running.queued ? 'queued' : 'running') : undefined}>
        <span className="crow__slot" title={`Dernier résultat : ${lastText}`}>
          {running ? (
            <Slot size={32} status="EN_COURS">
              <StatusGlyph status="EN_COURS" queued={running.queued} />
            </Slot>
          ) : last ? (
            <Slot size={32} status={last.status} />
          ) : (
            <Slot size={32} empty />
          )}
        </span>
        <span className="crow__name">
          {action.label}
          {running ? <span className="crow__live"> · {running.queued ? 'en file' : 'en cours'}</span> : null}
          {!running && !last ? <span className="crow__never">{lastText}</span> : null}
          <span className="visually-hidden">, dernier résultat : {lastText}</span>
        </span>
        <span className="runplate">
          <RunnerIcon runner={action.runner} />
          {action.runner === 'cloud-trigger' ? 'Cloud' : runnerLabel(action.runner)}
        </span>
        <span className="crow__params">{count === 0 ? 'sans paramètre' : plural(count, 'paramètre', 'paramètres')}</span>
        <span className="crow__next">
          {action.planned ? (
            <>
              <CalendarIcon />
              <b>
                <NextPassage planned={action.planned} now={now} />
              </b>
            </>
          ) : (
            'à la demande'
          )}
        </span>
      </Link>
    </li>
  );
}

/** Une baie par fournisseur : plaque d'en-tête, puis une ligne par action. */
function Bay({ provider, items, ctx, selectedId, complete }: { provider: string; items: ActionSummary[]; ctx: ActionsContext; selectedId: string | null; complete: boolean }) {
  const titleId = useId();
  const planned = items.filter((action) => action.planned).length;
  return (
    <section className="bay" aria-labelledby={titleId}>
      <div className="bay__head">
        <h3 className="bay__title" id={titleId}>
          {providerLabel(provider)}
        </h3>
        <span className="bay__meta">
          {plural(items.length, 'action', 'actions')}
          {planned > 0 ? ` · ${plural(planned, 'planifiée', 'planifiées')}` : ''}
        </span>
      </div>
      <ul className="crows">
        {items.map((action) => (
          <CommandRow
            key={action.id}
            action={action}
            activity={activityOf(ctx.activity, action.id)}
            selected={action.id === selectedId}
            complete={complete}
            now={ctx.now}
          />
        ))}
      </ul>
    </section>
  );
}

interface ScreenProps {
  /** Action choisie (`/actions/:id`) ; null sur `/actions`. */
  selectedId: string | null;
  /** Panneau Lancement : rendu par l'écran de l'action choisie, ou l'invite de `/actions`. */
  renderOrder: (ctx: ActionsContext) => ReactNode;
}

/**
 * Écran Actions (DESIGN.md, « Actions ») : panneau de commandes | Lancement, puis la carte des passages.
 * `/actions` et `/actions/:id` le partagent ; seul le panneau Lancement change. Les déclencheurs cloud gardent leur
 * carte sur la boîte : ils ne se lancent pas d'ici.
 */
export function ActionsScreen({ selectedId, renderOrder }: ScreenProps) {
  const { data, error, loading } = useActions();
  const screenError = useScreenError(error, 'Les actions n’ont pas pu être lues.');
  const runs = useRuns(RECENT_RUNS).data;
  const now = useMinuteClock();
  const panelTitleId = useId();

  const activity = useMemo(() => activityByAction(runs?.items ?? []), [runs]);
  const activeCount = (runs?.items ?? []).filter((run) => run.status === 'EN_COURS' && !run.queued).length;
  const complete = runs ? runs.total <= runs.items.length : false;
  // Ni déclencheur cloud ni action qui reçoit des questions (#30) : la seconde ne part que par « Envoyer à… ».
  const launchable = (data?.items ?? []).filter(isLaunchable);
  const triggers = (data?.items ?? []).filter((action) => action.runner === 'cloud-trigger').length;
  const groups = byProvider(launchable);
  const plannedActions = launchable.filter((action) => action.planned);
  const ctx: ActionsContext = { data, error, loading, activity, activeCount, now };

  return (
    <main className="page actions-page">
      <div className="pagehead">
        <h1 className="pagehead__title" ref={selectedId === null ? screenTitleRef : undefined} tabIndex={-1}>
          Actions
        </h1>
        {launchable.length > 0 ? (
          <p className="pagehead__count">
            <span className="pagehead__number num">{launchable.length}</span> {launchable.length > 1 ? 'actions' : 'action'},{' '}
            {plural(groups.length, 'fournisseur', 'fournisseurs')}, {plural(plannedActions.length, 'planifiée', 'planifiées')}
          </p>
        ) : null}
      </div>

      {screenError ? <ErrorBanner title={screenError.title} detail={screenError.detail} /> : null}

      {data ? <RegistryErrors data={data} /> : null}

      <div className="actions-grid" data-selected={selectedId === null ? undefined : ''}>
        <Panel className="cmdpanel" aria-labelledby={panelTitleId}>
          <ZoneHeader title="Panneau de commandes" id={panelTitleId} unit="case = dernier résultat" />
          {loading && !data ? (
            <p className="state" role="status">
              Chargement des actions…
            </p>
          ) : null}
          {data && launchable.length === 0 ? (
            <div className="empty">
              <p className="empty__title">Aucune action à lancer.</p>
              <p className="empty__text">
                {(data.registryErrors?.length ?? 0) > 0 ? (
                  'Le registre est en erreur : les fichiers ci-dessus sont à corriger.'
                ) : (
                  <>
                    Le registre <code>actions.yaml</code> ne déclare aucune action script ou Claude.
                  </>
                )}
              </p>
            </div>
          ) : null}
          {groups.map(({ provider, items }) => (
            <Bay key={provider} provider={provider} items={items} ctx={ctx} selectedId={selectedId} complete={complete} />
          ))}
          {triggers > 0 ? (
            <p className="cmdpanel__note">
              Les déclencheurs cloud ({triggers}) se lisent, ils ne se lancent pas d’ici : leurs cartes sont sur la{' '}
              <Link to={homePath()}>boîte</Link>.
            </p>
          ) : null}
        </Panel>
        {renderOrder(ctx)}
      </div>

      {data && (plannedActions.length > 0 || data.scheduler?.error) ? (
        <ActionsPassMap actions={plannedActions} scheduler={data.scheduler ?? null} activity={activity} now={now} />
      ) : null}

      {data ? <UndeclaredPrompts data={data} /> : null}
    </main>
  );
}

/** `/actions` : le panneau de commandes, le panneau Lancement attend une action. */
export function ActionsView() {
  return (
    <ActionsScreen
      selectedId={null}
      renderOrder={() => (
        <aside className="panel panel--raised ordre ordre--idle" data-tick="accent" aria-label="Lancement">
          <div className="ordre__plate">
            <h2 className="ordre__plate-title">Lancement</h2>
          </div>
          <p className="ordre__idle">Choisir une action dans le panneau de commandes : sa fiche, ses paramètres et le pré-vol s’affichent ici.</p>
          <p className="ordre__hint">
            Une action sans paramètre se lance aussi depuis la palette, touches{' '}
            <span className="nowrap">
              <kbd className="kbd">Ctrl</kbd> <kbd className="kbd">K</kbd>
            </span>
            .
          </p>
        </aside>
      )}
    />
  );
}
