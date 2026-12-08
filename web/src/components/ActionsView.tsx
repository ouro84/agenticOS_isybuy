import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import type { ActionsJourney, ActionsResponse, ActionSummary, RetrievalView, RunFilters, SchedulerState } from '../api.ts';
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
  scheduledSummary,
  toActionSearch,
} from '../actionsModel.ts';
import type { ActionActivity, ActionBlock, ActionFilters } from '../actionsModel.ts';
import { retrievalState, whenChecked } from '../cloudModel.ts';
import { plural } from '../format.ts';
import { useActions, useDelayedSkeleton, useLinkState, useRuns } from '../hooks.ts';
import { isWaiting } from '../skeletonGate.ts';
import { providerLabel } from '../provider.ts';
import { ACTIONS_PATH, historyPath, qualityPath, screenTitleRef } from '../routes.ts';
import { useViewPref } from '../viewPrefs.ts';
import '../actions.css';
import { ActionRow, LookBand } from './ActionRow.tsx';
import { ActionsFilters } from './ActionsFilters.tsx';
import { ActionsPassMap } from './ActionsPassMap.tsx';
import { Rapatrier } from './CloudBits.tsx';
import { useScreenError } from '../healthState.ts';
import { ErrorBanner } from './ErrorBanner.tsx';
import { FoldBand } from './FoldBand.tsx';
import { Panel, ZoneHeader } from './Hud.tsx';
import { Link } from './Link.tsx';
import { QualityIcon } from './QualityIcons.tsx';
import { SkeletonZone } from './Skeleton.tsx';
import { ActionsBarSkeleton, ActionsSkeleton, ActionsSubtitleSkeleton } from './skeletons/ListSkeletons.tsx';
import { RegistryErrors, UndeclaredPrompts } from './RegistryIssues.tsx';
import { ProvidersPending, ProviderUnload } from './ProvidersPending.tsx';
import { providerGroups } from '../providersApi.ts';
import { RoutineCard } from './RoutineCard.tsx';
import { TriggerCards } from './TriggerCards.tsx';

/** Runs relus pour le dernier résultat et les runs en cours de chaque action (du plus récent au plus ancien). */
const RECENT_RUNS: RunFilters = { limit: 500 };

const OPEN_OR_FOLDED = ['ouvert', 'replie'] as const;
const NO_ITEMS: ActionSummary[] = [];
const NO_JOURNEYS: ActionsJourney[] = [];

/**
 * Query string de l'URL, relue à chaque navigation interne (`agenticos:navigate`, événement de `navigate` dans routes.ts) et à
 * précédent/suivant. `useLocationKey` ne porte la query string que sur l'Historique : sur `/actions`, un clic sur
 * « Lancer » depuis `/actions?q=audit` ne change donc pas sa clé.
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

/** Ce que les blocs ont en commun : données lues, sélection, query string des filtres. */
interface BlockContext {
  journeys: readonly ActionsJourney[];
  activity: Map<string, ActionActivity>;
  selectedId: string | null;
  /** Clé `<bloc>:<étape>` de la première place de l'action choisie : seule à porter `aria-current`. */
  currentAt: string | null;
  complete: boolean;
  now: number;
  search: string;
}

const placeKey = (block: ActionBlock, stepId: string | null | undefined): string => `${block.key}:${stepId ?? ''}`;

function rowProps(block: ActionBlock, entry: ActionBlock['entries'][number], ctx: BlockContext) {
  return {
    entry,
    activity: ctx.activity.get(entry.action.id) ?? { last: null, running: null },
    selected: entry.action.id === ctx.selectedId,
    current: entry.action.id === ctx.selectedId && placeKey(block, entry.step?.id) === ctx.currentAt,
    complete: ctx.complete,
    now: ctx.now,
    search: ctx.search,
  };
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

/** Lignes d'un bloc à plat (À la demande, Maintenance). */
function Rows({ block, ctx }: { block: ActionBlock; ctx: BlockContext }) {
  return (
    <ul className="crows">
      {block.entries.map((entry) => (
        <ActionRow key={entry.action.id} {...rowProps(block, entry, ctx)} journeys={ctx.journeys} />
      ))}
    </ul>
  );
}

/** Parcours : une étape par action lançable, reliées par la route verticale ; les jalons n'y sont plus (#131). */
function JourneyBay({ block, ctx, ids }: { block: ActionBlock; ctx: BlockContext; ids: string }) {
  const titleId = `${ids}-title`;
  return (
    <section className="bay" aria-labelledby={titleId}>
      <BayHead id={titleId} title={block.label} meta={plural(block.entries.length, 'action', 'actions')} />
      <ol className="stages">
        {block.entries.map((entry) => (
          <li className="stage" key={`${entry.step?.id ?? ''}:${entry.action.id}`}>
            <span className="stage__head">
              <span className="stage__mark" aria-hidden="true" />
              <span className="stage__label">{entry.step?.label ?? entry.action.label}</span>
            </span>
            <ul className="crows stage__rows">
              <ActionRow {...rowProps(block, entry, ctx)} journeys={ctx.journeys} />
            </ul>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** Cartes des actions planifiées, la plus proche en tête et mise en avant. */
function ScheduledCards({ block, ctx }: { block: ActionBlock; ctx: BlockContext }) {
  const soonId = block.entries.find(({ action }) => {
    const planned = action.planned;
    return planned !== null && planned !== undefined && planned.state !== 'Disabled' && Number.isFinite(Date.parse(planned.nextRunAt ?? ''));
  })?.action.id;
  return (
    <ol className="sched">
      {block.entries.map((entry) => (
        <RoutineCard key={entry.action.id} {...rowProps(block, entry, ctx)} soon={entry.action.id === soonId} />
      ))}
    </ol>
  );
}

interface FoldProps {
  id: string;
  title: string;
  sum: string;
  /** Sous filtre, le bloc se montre ouvert, sans bandeau : un résultat ne se cache pas. */
  filtering: boolean;
  open: boolean;
  onToggle: (open: boolean) => void;
  children: ReactNode;
}

/** Bloc replié en bandeau d'une ligne (Planifiées, Maintenance) ; ouvert d'office sous filtre. */
function Fold({ id, title, sum, filtering, open, onToggle, children }: FoldProps) {
  if (filtering) {
    return (
      <section className="bay" aria-labelledby={`${id}-title`}>
        <BayHead id={`${id}-title`} title={title} meta={sum} />
        {children}
      </section>
    );
  }
  return (
    <div className="cmdfold">
      <FoldBand
        id={id}
        open={open}
        onToggle={onToggle}
        summary={
          <>
            <span className="foldband__title">{title}</span>
            <span className="foldband__sum">{sum}</span>
          </>
        }
      >
        {children}
      </FoldBand>
    </div>
  );
}

/** Résumé replié de la Maintenance : le nombre d'actions et, quand le déport cloud est actif, sa dernière vérification. */
function maintenanceSum(count: number, cloud: RetrievalView | null | undefined, now: number): string {
  const head = plural(count, 'action', 'actions');
  if (!cloud) return head;
  const state = retrievalState(cloud);
  if (state.kind === 'checked') return `${head} · cloud vérifié ${whenChecked(state.at, now)}`;
  if (state.kind === 'failed') return `${head} · dernière vérification du cloud en échec`;
  if (state.kind === 'running') return `${head} · vérification du cloud en cours`;
  return `${head} · cloud jamais vérifié`;
}

interface ScreenProps {
  /** Action choisie (`/actions/:id`) ; null sur `/actions`. */
  selectedId: string | null;
  /** Panneau Lancement : rendu par l'écran de l'action choisie, ou l'invite de `/actions`. */
  renderOrder: (ctx: ActionsContext) => ReactNode;
}

/**
 * Écran Lancer (ancien écran Actions, DESIGN.md « Actions », ADR-0034, épuré par #131) : filtre, puis la liste « Que
 * voulez-vous faire ? » | panneau Lancement. La liste se lit dans cet ordre : À regarder, le parcours (étapes qui ont une
 * action), À la demande, puis Planifiées (cartes, carte des passages, déclencheurs cloud) et Maintenance, repliées ; le lien
 * vers la Qualité ferme la liste. `/actions` et `/actions/:id` le partagent ; seul le panneau Lancement change.
 */
export function ActionsScreen({ selectedId, renderOrder }: ScreenProps) {
  const { data, error, loading, reload } = useActions();
  const screenError = useScreenError(error, 'Les actions n’ont pas pu être lues.');
  // Premier chargement : le squelette (#78) couvre le sous-titre, les filtres et le panneau.
  const waiting = isWaiting(loading, data, error, useLinkState());
  const skeleton = useDelayedSkeleton(waiting);
  const runs = useRuns(RECENT_RUNS).data;
  const now = useMinuteClock();
  const panelTitleId = useId();
  const blocksId = useId();
  const searchRef = useRef<HTMLInputElement | null>(null);
  const [mapPref, setMapPref] = useViewPref('agenticos:actions:carte:v1', OPEN_OR_FOLDED, 'replie');
  const [lookPref, setLookPref] = useViewPref('agenticos:actions:regarder:v1', OPEN_OR_FOLDED, 'ouvert');
  // Planifiées et Maintenance : repliées par défaut (#131), l'ouverture est gardée sur ce poste. Une action choisie qui
  // y est rangée (lien direct, palette) force l'ouverture sans l'écrire : le choix gardé reste celui d'Arnaud.
  const [schedPref, setSchedPref] = useViewPref('agenticos:actions:planifiees:v1', OPEN_OR_FOLDED, 'replie');
  const [upkeepPref, setUpkeepPref] = useViewPref('agenticos:actions:maintenance:v1', OPEN_OR_FOLDED, 'replie');
  const [schedForced, setSchedForced] = useState(false);
  const [upkeepForced, setUpkeepForced] = useState(false);
  const schedOpen = schedPref === 'ouvert' || schedForced;
  const upkeepOpen = upkeepPref === 'ouvert' || upkeepForced;
  const toggleSched = (open: boolean): void => {
    setSchedForced(false);
    setSchedPref(open ? 'ouvert' : 'replie');
  };
  const toggleUpkeep = (open: boolean): void => {
    setUpkeepForced(false);
    setUpkeepPref(open ? 'ouvert' : 'replie');
  };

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
  const plannedActions = launchable.filter((action) => action.planned);
  const providers = useMemo(() => {
    const list = [...new Set(launchable.map((action) => action.provider))];
    return effective.provider !== '' && !list.includes(effective.provider) ? [...list, effective.provider] : list;
  }, [launchable, effective.provider]);

  const filtered = useMemo(() => items.filter((action) => matchesActionFilters(action, effective)), [items, effective]);
  // Filtre posé sur un fournisseur découvert accepté : la liste est son groupe d'actions, sa tête porte « Ne plus charger » (D401).
  const unloadable = useMemo(() => {
    if (effective.provider === '') return null;
    return providerGroups(view?.providers).accepted.find((provider) =>
      provider.name === effective.provider
      || items.some((action) => action.provider === effective.provider && provider.actions.some((declared) => declared.id === action.id))) ?? null;
  }, [view, items, effective.provider]);
  const shown = filtered.filter(isLaunchable).length;
  const blocks = useMemo(
    () => actionBlocks({ actions: filtered, journeys, activity, now, filtering }),
    [filtered, journeys, activity, now, filtering],
  );
  /** Bloc qui porte la première place de l'action choisie (« À regarder » n'en est jamais une). */
  const home = useMemo(() => {
    if (selectedId === null) return null;
    for (const block of blocks) {
      if (block.kind === 'a-regarder') continue;
      const hit = block.entries.find((entry) => entry.action.id === selectedId);
      if (hit) return { block, at: placeKey(block, hit.step?.id) };
    }
    return null;
  }, [blocks, selectedId]);
  // Action choisie rangée seulement dans un bloc replié (lien direct, palette) : le bloc s'ouvre pour la montrer.
  const homeKind = home?.block.kind ?? null;
  useEffect(() => {
    if (homeKind === 'planifiees') setSchedForced(true);
    if (homeKind === 'maintenance') setUpkeepForced(true);
  }, [selectedId, homeKind]);

  const ctx: ActionsContext = { data: view, error, loading, activity, activeCount, now };
  const blockCtx: BlockContext = { journeys, activity, selectedId, currentAt: home?.at ?? null, complete, now, search: query };
  const change = (patch: Partial<ActionFilters>): void => setFilters((current) => ({ ...current, ...patch }));
  const reset = (): void => setFilters(EMPTY_ACTION_FILTERS);
  const scheduler: SchedulerState | null = view?.scheduler ?? null;
  const scheduledBlock = blocks.find((block) => block.kind === 'planifiees');
  const schedulerFailed = Boolean(scheduler?.error);

  const renderBlock = (block: ActionBlock, index: number): ReactNode => {
    const ids = `${blocksId}-${index}`;
    if (block.kind === 'a-regarder') {
      return (
        <LookBand
          key={block.key}
          id={ids}
          entries={block.entries}
          activity={activity}
          open={lookPref === 'ouvert'}
          onToggle={(open) => setLookPref(open ? 'ouvert' : 'replie')}
          now={now}
          search={query}
        />
      );
    }
    if (block.kind === 'parcours') return <JourneyBay key={block.key} block={block} ctx={blockCtx} ids={ids} />;
    if (block.kind === 'a-la-demande') {
      return (
        <section className="bay" aria-labelledby={`${ids}-title`} key={block.key}>
          <BayHead id={`${ids}-title`} title={block.label} meta={plural(block.entries.length, 'action', 'actions')} />
          <Rows block={block} ctx={blockCtx} />
        </section>
      );
    }
    return (
      <Fold
        key={block.key}
        id={`${ids}-body`}
        title={block.label}
        sum={maintenanceSum(block.entries.length, runs?.cloud, now)}
        filtering={filtering}
        open={upkeepOpen}
        onToggle={toggleUpkeep}
      >
        <Rows block={block} ctx={blockCtx} />
        {runs?.cloud && !filtering ? <Rapatrier view={runs.cloud} where="history" now={now} /> : null}
      </Fold>
    );
  };

  // Planifiées : cartes, puis la carte des passages (repliée, état gardé sur ce poste) et les déclencheurs cloud. Sans
  // action planifiée, le bloc reste quand la lecture du Planificateur échoue : c'est là que l'échec se lit.
  const scheduledFold =
    view && (scheduledBlock || schedulerFailed) ? (
      <Fold
        id={`${blocksId}-sched`}
        title="Planifiées"
        sum={`${scheduledSummary(scheduledBlock?.entries.map((entry) => entry.action) ?? [], now)}${schedulerFailed ? ' · lecture du Planificateur en échec' : ''}`}
        filtering={filtering && scheduledBlock !== undefined}
        open={schedOpen}
        onToggle={toggleSched}
      >
        {scheduledBlock ? <ScheduledCards block={scheduledBlock} ctx={blockCtx} /> : null}
        {filtering ? null : (
          <>
            <div className="cmdfold__inner">
              <FoldBand
                id={`${blocksId}-passmap`}
                open={mapPref === 'ouvert'}
                onToggle={(open) => setMapPref(open ? 'ouvert' : 'replie')}
                summary={
                  <>
                    <span className="foldband__title">Carte des passages</span>
                    <span className="foldband__sum">{passMapSummary(plannedActions, now).replace(/^Carte des passages · /, '')}</span>
                  </>
                }
              >
                <ActionsPassMap actions={plannedActions} scheduler={scheduler} activity={activity} now={now} search={query} />
              </FoldBand>
            </div>
            <TriggerCards embedded />
          </>
        )}
      </Fold>
    ) : null;

  return (
    <main className="page actions-page">
      {/* Même tête que l'Historique et les Sujets : titre puis sous-titre à gauche, en texte. */}
      <div className="pagehead history-head">
        <h1 className="pagehead__title" ref={selectedId === null ? screenTitleRef : undefined} tabIndex={-1}>
          Lancer
        </h1>
        {launchable.length > 0 ? (
          <p className="history-head__sub">{plural(launchable.length, 'action', 'actions')}</p>
        ) : skeleton ? (
          <ActionsSubtitleSkeleton />
        ) : null}
      </div>

      {screenError ? <ErrorBanner title={screenError.title} detail={screenError.detail} /> : null}

      {view ? <ProvidersPending providers={view.providers} onChanged={reload} /> : null}

      {view ? <RegistryErrors data={view} /> : null}

      {skeleton && !view ? <ActionsBarSkeleton /> : null}

      {view && launchable.length > 0 ? (
        <ActionsFilters filters={filters} providers={providers} shown={shown} total={launchable.length} inputRef={searchRef} onChange={change} onReset={reset} />
      ) : null}

      <div className="actions-grid" data-selected={selectedId === null ? undefined : ''}>
        <Panel className="cmdpanel" aria-labelledby={panelTitleId}>
          <ZoneHeader title="Que voulez-vous faire ?" id={panelTitleId} unit="par étape du sujet, puis à la demande" />
          {unloadable ? <ProviderUnload provider={unloadable} count={unloadable.actions.length} onChanged={reload} /> : null}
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
                    Chercher dans les runs
                  </Link>
                ) : null}
              </div>
            </div>
          ) : null}
          {blocks.map((block, index) => (block.kind === 'planifiees' || block.kind === 'maintenance' ? null : renderBlock(block, index)))}
          {scheduledFold}
          {blocks.map((block, index) => (block.kind === 'maintenance' ? renderBlock(block, index) : null))}
          {view && launchable.length > 0 ? (
            <p className="cmdpanel__foot">
              <Link to={qualityPath()} className="btn btn--sm cmdpanel__quality">
                <QualityIcon />
                Qualité des actions
              </Link>
              <span>taux de validation et motifs de refus, sur 30 jours</span>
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

/** `/actions` : la liste, le panneau Lancement (réduit) attend une action. */
export function ActionsView() {
  return (
    <ActionsScreen
      selectedId={null}
      renderOrder={() => (
        <aside className="panel panel--raised ordre ordre--idle" data-tick="accent" aria-label="Lancement">
          <div className="ordre__plate">
            <h2 className="ordre__plate-title">Lancement</h2>
          </div>
          <p className="ordre__idle">Choisir une action : ce qu’elle fait, ses paramètres et ce qu’il faut savoir avant de la lancer s’affichent ici.</p>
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
