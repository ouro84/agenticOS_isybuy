import { Fragment, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import type { ActionsJourney, ActionsResponse, ActionSummary, PlannedView, RunFilters } from '../api.ts';
import {
  actionBlocks,
  actionFiltersFromUrl,
  activityByAction,
  EMPTY_ACTION_FILTERS,
  isLaunchable,
  matchesActionFilters,
  nextActionUrlSearch,
  parseActionFilters,
  passMapSummary,
  toActionSearch,
} from '../actionsModel.ts';
import type { ActionActivity, ActionBlock, ActionFilters, ActionRouteStop } from '../actionsModel.ts';
import { formatDate, formatWhen, plural } from '../format.ts';
import { useActions, useDelayedSkeleton, useLinkState, useRuns } from '../hooks.ts';
import { isWaiting } from '../skeletonGate.ts';
import { providerLabel } from '../provider.ts';
import { ACTIONS_PATH, dashboardPath, historyPath, screenTitleRef } from '../routes.ts';
import { useViewPref } from '../viewPrefs.ts';
import '../actions.css';
import { ActionRow, LookBand } from './ActionRow.tsx';
import { ActionsFilters } from './ActionsFilters.tsx';
import { ActionsPassMap } from './ActionsPassMap.tsx';
import { useScreenError } from '../healthState.ts';
import { ErrorBanner } from './ErrorBanner.tsx';
import { FoldBand } from './FoldBand.tsx';
import { Panel, ZoneHeader } from './Hud.tsx';
import { Link } from './Link.tsx';
import { SkeletonZone } from './Skeleton.tsx';
import { ActionsBarSkeleton, ActionsSkeleton, ActionsSubtitleSkeleton } from './skeletons/ListSkeletons.tsx';
import { RegistryErrors, UndeclaredPrompts } from './RegistryIssues.tsx';
import { RoutineCard } from './RoutineCard.tsx';

/** Runs relus pour le dernier résultat et les runs en cours de chaque action (du plus récent au plus ancien). */
const RECENT_RUNS: RunFilters = { limit: 500 };

const OPEN_OR_FOLDED = ['ouvert', 'replie'] as const;
const NO_ITEMS: ActionSummary[] = [];
const NO_JOURNEYS: ActionsJourney[] = [];

/**
 * Query string de l'URL, relue à chaque navigation interne (`agenticos:navigate`, événement de `navigate` dans routes.ts) et à
 * précédent/suivant. `useLocationKey` ne porte la query string que sur l'Historique : sur `/actions`, un clic sur
 * « Actions » depuis `/actions?q=audit` ne change donc pas sa clé.
 */
function useUrlSearch(): string {
  return useSyncExternalStore(
    (onChange) => {
      window.addEventListener('popstate', onChange);
      window.addEventListener('agenticos:navigate', onChange);
      return () => {
        window.removeEventListener('popstate', onChange);
        window.removeEventListener('agenticos:navigate', onChange);
      };
    },
    () => location.search,
    () => '',
  );
}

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

/** Ce que les blocs ont en commun : données lues, sélection, query string des filtres. */
interface BlockContext {
  items: readonly ActionSummary[];
  journeys: readonly ActionsJourney[];
  activity: Map<string, ActionActivity>;
  selectedId: string | null;
  /** `<bloc>:<étape>` de la première place de l'action choisie : seule à porter `aria-current`. */
  currentAt: string | null;
  complete: boolean;
  now: number;
  search: string;
}

const placeKey = (block: ActionBlock, stepId: string | null | undefined): string => `${block.key}:${stepId ?? ''}`;

/** Pourquoi une étape ne donne pas de ligne : à écrire en filigrane sur la route. */
function offRouteText(action: ActionSummary | undefined): string {
  if (!action) return 'étape marquée sur le sujet, sans action';
  if (action.questionsOnly === true) return 'se lance depuis un CR (« Envoyer à… »)';
  return 'déclencheur cloud : se lit sur la boîte';
}

/** Étape de parcours : repère sur la route, puis la ou les lignes d'action ; un jalon se réduit à un filigrane. */
function Stage({ block, stop, ctx, action }: { block: ActionBlock; stop: ActionRouteStop; ctx: BlockContext; action: ActionSummary | undefined }) {
  if (stop.kind !== 'action') {
    return (
      <li className="stage stage--mile">
        <span className="stage__head">
          <span className="stage__mark" aria-hidden="true" />
          <span className="stage__label">{stop.step.label}</span>
          <span className="stage__why">{offRouteText(stop.kind === 'jalon' ? undefined : action)}</span>
        </span>
      </li>
    );
  }
  return (
    <li className="stage">
      <span className="stage__head">
        <span className="stage__mark" aria-hidden="true" />
        <span className="stage__label">{stop.step.label}</span>
      </span>
      <ul className="crows stage__rows">
        {stop.entries.map((entry) => (
          <ActionRow
            key={entry.action.id}
            entry={entry}
            activity={ctx.activity.get(entry.action.id) ?? { last: null, running: null }}
            selected={entry.action.id === ctx.selectedId}
            current={placeKey(block, entry.step?.id) === ctx.currentAt && entry.action.id === ctx.selectedId}
            complete={ctx.complete}
            now={ctx.now}
            search={ctx.search}
            journeys={ctx.journeys}
          />
        ))}
      </ul>
    </li>
  );
}

function BayHead({ id, title, meta }: { id: string; title: string; meta: string }) {
  return (
    <div className="bay__head">
      <h3 className="bay__title" id={id}>
        {title}
      </h3>
      <span className="bay__meta">{meta}</span>
    </div>
  );
}

/** Un bloc de l'écran, selon son genre : routines en cartes, parcours sur une route, autres en lignes. */
function BlockView({ block, ctx, ids, lookOpen, onLookToggle }: { block: ActionBlock; ctx: BlockContext; ids: string; lookOpen: boolean; onLookToggle: (open: boolean) => void }) {
  const titleId = `${ids}-title`;
  const rowProps = (entry: ActionBlock['entries'][number]) => ({
    entry,
    activity: ctx.activity.get(entry.action.id) ?? { last: null, running: null },
    selected: entry.action.id === ctx.selectedId,
    current: entry.action.id === ctx.selectedId && placeKey(block, entry.step?.id) === ctx.currentAt,
    complete: ctx.complete,
    now: ctx.now,
    search: ctx.search,
  });

  if (block.kind === 'a-regarder') {
    return <LookBand id={ids} entries={block.entries} activity={ctx.activity} open={lookOpen} onToggle={onLookToggle} now={ctx.now} search={ctx.search} />;
  }

  if (block.kind === 'planifiees') {
    // Le plus proche en tête : le premier passage daté d'une tâche qui n'est pas désactivée.
    const soonId = block.entries.find(({ action }) => {
      const planned = action.planned;
      return planned !== null && planned !== undefined && planned.state !== 'Disabled' && Number.isFinite(Date.parse(planned.nextRunAt ?? ''));
    })?.action.id;
    return (
      <section className="bay bay--sched" aria-labelledby={titleId}>
        <BayHead id={titleId} title={block.label} meta={`${plural(block.entries.length, 'action', 'actions')} · la plus proche en tête`} />
        <ol className="sched">
          {block.entries.map((entry) => (
            <RoutineCard key={entry.action.id} {...rowProps(entry)} soon={entry.action.id === soonId} />
          ))}
        </ol>
      </section>
    );
  }

  if (block.kind === 'parcours') {
    const journey = ctx.journeys.find((candidate) => `parcours:${candidate.id}` === block.key);
    const routed = block.route !== undefined && block.route.length > 0;
    // Sous filtre, la route est vide : une étape par entrée, sans jalon.
    const stops: ActionRouteStop[] = routed
      ? (block.route as ActionRouteStop[])
      : block.entries.map((entry) => ({ step: entry.step ?? { id: entry.action.id, label: entry.action.label }, kind: 'action', entries: [entry] }));
    const meta = [
      journey ? providerLabel(journey.provider) : null,
      `${plural(block.entries.length, 'action', 'actions')} ${routed ? `sur ${plural(stops.length, 'étape', 'étapes')}` : 'sur les étapes filtrées'}`,
    ]
      .filter(Boolean)
      .join(' · ');
    return (
      <section className="bay" aria-labelledby={titleId}>
        <BayHead id={titleId} title={block.label} meta={meta} />
        <ol className="stages">
          {stops.map((stop) => {
            const stepActionId = journey?.steps.find((step) => step.id === stop.step.id)?.actionId ?? null;
            const action = stepActionId ? ctx.items.find((item) => item.id === stepActionId) : undefined;
            return <Stage key={stop.step.id} block={block} stop={stop} ctx={ctx} action={action} />;
          })}
        </ol>
      </section>
    );
  }

  return (
    <section className="bay" aria-labelledby={titleId}>
      <BayHead id={titleId} title={block.label} meta={plural(block.entries.length, 'action', 'actions')} />
      <ul className="crows">
        {block.entries.map((entry) => (
          <ActionRow key={entry.action.id} {...rowProps(entry)} journeys={ctx.journeys} />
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
 * Écran Actions (DESIGN.md, « Actions ; ADR-0034 ») : filtres, carte des passages repliée, puis panneau de commandes |
 * Lancement. `/actions` et `/actions/:id` le partagent ; seul le panneau Lancement change. Les déclencheurs cloud
 * gardent leur carte sur la boîte : ils ne se lancent pas d'ici.
 */
export function ActionsScreen({ selectedId, renderOrder }: ScreenProps) {
  const { data, error, loading } = useActions();
  const screenError = useScreenError(error, 'Les actions n’ont pas pu être lues.');
  // Premier chargement : le squelette (#78) couvre le sous-titre, les filtres, la carte des passages et le panneau.
  const waiting = isWaiting(loading, data, error, useLinkState());
  const skeleton = useDelayedSkeleton(waiting);
  const runs = useRuns(RECENT_RUNS).data;
  const now = useMinuteClock();
  const panelTitleId = useId();
  const blocksId = useId();
  const searchRef = useRef<HTMLInputElement | null>(null);
  const [mapPref, setMapPref] = useViewPref('agenticos:actions:carte:v1', OPEN_OR_FOLDED, 'replie');
  const [lookPref, setLookPref] = useViewPref('agenticos:actions:regarder:v1', OPEN_OR_FOLDED, 'ouvert');

  // Filtres : lus de l'URL au montage (le lien vers une action garde la query string), réécrits par replaceState. Seules
  // les clés `q`, `provider` et `planned` sont à nous : `?sujet=` et `?from=` passent au formulaire de lancement.
  const [filters, setFilters] = useState<ActionFilters>(() => parseActionFilters(location.search));
  const effective = useMemo<ActionFilters>(() => ({ ...filters, q: filters.q.trim() }), [filters]);
  const search = toActionSearch(effective);
  useEffect(() => {
    if (!location.pathname.startsWith(ACTIONS_PATH)) return;
    const next = nextActionUrlSearch(location.search, effective);
    if (next !== null) history.replaceState(null, '', `${location.pathname}${next}`);
  }, [effective]);
  // URL → filtres : lien interne vers /actions (non filtré), précédent/suivant ; sans effet quand l'URL dit déjà l'écran.
  const urlSearch = useUrlSearch();
  useEffect(() => {
    if (!location.pathname.startsWith(ACTIONS_PATH)) return;
    const next = actionFiltersFromUrl(location.search, filters);
    if (next !== null) setFilters(next);
  }, [urlSearch]);
  const filtering = effective.q !== '' || effective.provider !== '' || effective.planned;
  const query = search ? `?${search}` : '';

  // « / » hors champ de saisie : le focus va au filtre.
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== '/' || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
      if (!searchRef.current) return;
      event.preventDefault();
      searchRef.current.focus();
      searchRef.current.select();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const view: ActionsResponse | null = data;
  const items = view?.items ?? NO_ITEMS;
  const journeys = view?.journeys ?? NO_JOURNEYS;
  const activity = useMemo(() => activityByAction(runs?.items ?? []), [runs]);
  const activeCount = (runs?.items ?? []).filter((run) => run.status === 'EN_COURS' && !run.queued).length;
  const complete = runs ? runs.total <= runs.items.length : false;
  // Ni déclencheur cloud ni action qui reçoit des questions (#30) : la seconde ne part que par « Envoyer à… ».
  const launchable = useMemo(() => items.filter(isLaunchable), [items]);
  const triggers = items.filter((action) => action.runner === 'cloud-trigger').length;
  const plannedActions = launchable.filter((action) => action.planned);
  const providers = useMemo(() => {
    const list = [...new Set(launchable.map((action) => action.provider))];
    return effective.provider !== '' && !list.includes(effective.provider) ? [...list, effective.provider] : list;
  }, [launchable, effective.provider]);

  const filtered = useMemo(() => items.filter((action) => matchesActionFilters(action, effective)), [items, effective]);
  const shown = filtered.filter(isLaunchable).length;
  const blocks = useMemo(
    () => actionBlocks({ actions: filtered, journeys, activity, now, filtering }),
    [filtered, journeys, activity, now, filtering],
  );
  const currentAt = useMemo(() => {
    if (selectedId === null) return null;
    for (const block of blocks) {
      if (block.kind === 'a-regarder') continue;
      const hit = block.entries.find((entry) => entry.action.id === selectedId);
      if (hit) return placeKey(block, hit.step?.id);
    }
    return null;
  }, [blocks, selectedId]);

  const ctx: ActionsContext = { data: view, error, loading, activity, activeCount, now };
  const blockCtx: BlockContext = { items, journeys, activity, selectedId, currentAt, complete, now, search: query };
  const change = (patch: Partial<ActionFilters>): void => setFilters((current) => ({ ...current, ...patch }));
  const reset = (): void => setFilters(EMPTY_ACTION_FILTERS);
  const firstLineBlock = blocks.find((block) => block.kind === 'parcours' || block.kind === 'a-la-demande')?.key;

  return (
    <main className="page actions-page">
      {/* Même tête que l'Historique et les Sujets : titre puis sous-titre à gauche, en texte. */}
      <div className="pagehead history-head">
        <h1 className="pagehead__title" ref={selectedId === null ? screenTitleRef : undefined} tabIndex={-1}>
          Actions
        </h1>
        {launchable.length > 0 ? (
          <p className="history-head__sub">
            {plural(launchable.length, 'action', 'actions')}, {plural(new Set(launchable.map((action) => action.provider)).size, 'fournisseur', 'fournisseurs')},{' '}
            {plural(plannedActions.length, 'planifiée', 'planifiées')}
          </p>
        ) : skeleton ? (
          <ActionsSubtitleSkeleton />
        ) : null}
      </div>

      {screenError ? <ErrorBanner title={screenError.title} detail={screenError.detail} /> : null}

      {view ? <RegistryErrors data={view} /> : null}

      {/* Pas de squelette de la carte des passages : on ne sait pas, avant la réponse, si une action est planifiée (D173 : pas de zone qui paraît puis disparaît). */}
      {skeleton && !view ? <ActionsBarSkeleton /> : null}

      {view && launchable.length > 0 ? (
        <ActionsFilters filters={filters} providers={providers} shown={shown} total={launchable.length} inputRef={searchRef} onChange={change} onReset={reset} />
      ) : null}

      {view && (plannedActions.length > 0 || view.scheduler?.error) ? (
        <FoldBand
          id="actions-passmap"
          open={mapPref === 'ouvert'}
          onToggle={(open) => setMapPref(open ? 'ouvert' : 'replie')}
          summary={
            <>
              <span className="foldband__title">Carte des passages</span>
              <span className="foldband__spark foldband__spark--lanes" aria-hidden="true">
                {plannedActions.map((action) => (
                  <i key={action.id} data-status={activity.get(action.id)?.last?.status ?? action.planned?.lastRun?.status ?? 'INCONNU'} title={action.label} />
                ))}
              </span>
              <span className="foldband__sum">
                {passMapSummary(plannedActions, now).replace(/^Carte des passages · /, '')}
                {view.scheduler?.error ? ' · lecture du Planificateur en échec' : ''}
              </span>
            </>
          }
        >
          <ActionsPassMap actions={plannedActions} scheduler={view.scheduler ?? null} activity={activity} now={now} search={query} />
        </FoldBand>
      ) : null}

      <div className="actions-grid" data-selected={selectedId === null ? undefined : ''}>
        <Panel className="cmdpanel" aria-labelledby={panelTitleId}>
          <ZoneHeader title="Panneau de commandes" id={panelTitleId} unit="par étape de parcours, fournisseur en puce" />
          <SkeletonZone waiting={waiting} label="des actions" skeleton={<ActionsSkeleton />}>
          {view && launchable.length === 0 ? (
            <div className="empty">
              <p className="empty__title">Aucune action à lancer.</p>
              <p className="empty__text">
                {(view.registryErrors?.length ?? 0) > 0 ? (
                  'Le registre est en erreur : les fichiers ci-dessus sont à corriger.'
                ) : (
                  <>
                    Le registre <code>actions.yaml</code> ne déclare aucune action script ou Claude.
                  </>
                )}
              </p>
            </div>
          ) : null}
          {view && launchable.length > 0 && blocks.length === 0 ? (
            <div className="empty anores" role="status">
              <p className="empty__title">Aucune action ne correspond au filtre.</p>
              <p className="empty__text">
                {effective.q !== '' ? `Recherche : « ${effective.q} ». ` : ''}
                {effective.provider !== '' ? `Fournisseur : ${providerLabel(effective.provider)}. ` : ''}
                {effective.planned ? 'Planifiées seulement. ' : ''}
                Le filtre cherche dans le nom, la description, l’identifiant et le fournisseur.
              </p>
              <div className="anores__btns">
                <button type="button" className="btn btn--sm" onClick={reset}>
                  Réinitialiser
                </button>
                {effective.q !== '' ? (
                  <Link to={historyPath(`?${new URLSearchParams({ q: effective.q }).toString()}`)} className="btn btn--sm btn--ghost">
                    Chercher dans l’Historique
                  </Link>
                ) : null}
              </div>
            </div>
          ) : null}
          {blocks.map((block, index) => (
            <Fragment key={block.key}>
              {block.key === firstLineBlock ? (
                <div className="arows__head" aria-hidden="true">
                  <span />
                  <span>Action</span>
                  <span>Fournisseur</span>
                  <span>Dernier passage</span>
                  <span>Prochain passage</span>
                </div>
              ) : null}
              <BlockView
                block={block}
                ctx={blockCtx}
                ids={`${blocksId}-${index}`}
                lookOpen={lookPref === 'ouvert'}
                onLookToggle={(open) => setLookPref(open ? 'ouvert' : 'replie')}
              />
            </Fragment>
          ))}
          {triggers > 0 ? (
            <p className="cmdpanel__note">
              Les déclencheurs cloud ({triggers}) se lisent, ils ne se lancent pas d’ici : leurs cartes sont sur le{' '}
              <Link to={dashboardPath()}>Dashboard</Link>.
            </p>
          ) : null}
          </SkeletonZone>
        </Panel>
        {renderOrder(ctx)}
      </div>

      {view ? <UndeclaredPrompts data={view} /> : null}
    </main>
  );
}

/** `/actions` : le panneau de commandes, le panneau Lancement (réduit) attend une action. */
export function ActionsView() {
  return (
    <ActionsScreen
      selectedId={null}
      renderOrder={() => (
        <aside className="panel panel--raised ordre ordre--idle" data-tick="accent" aria-label="Lancement">
          <div className="ordre__plate">
            <h2 className="ordre__plate-title">Lancement</h2>
          </div>
          <p className="ordre__idle">Choisir une action : sa fiche, ses paramètres et le pré-vol s’affichent ici.</p>
          <p className="ordre__hint">
            Filtrer la liste : touche <kbd className="kbd">/</kbd>. Lancer sans quitter le clavier :{' '}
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

