import { useEffect, useId, useRef, useState } from 'react';
import type { CSSProperties, FocusEvent, KeyboardEvent } from 'react';
import { ApiError, followTodo } from '../api.ts';
import type { TodoItemView, TodoReadyView } from '../api.ts';
import { formatClock, plural } from '../format.ts';
import { useNow } from '../homeData.ts';
import { useActions, useLinkState, useTodo } from '../hooks.ts';
import { isWaiting } from '../skeletonGate.ts';
import { hasTodoProvider } from '../skeletons/homeTemplates.ts';
import { subjectPath, runPath } from '../routes.ts';
import { notionFoldSummary } from '../subjectModel.ts';
import { COLLAPSED_LANE_SHOWN, REFRESH_WHY, bandState, groupTodo, hasList, journeySummary, readoutOf, refreshIsPrimary, safeHref, BAND_TONES } from '../todoModel.ts';
import type { TodoLane } from '../todoModel.ts';
import { Panel, ZoneHeader } from './Hud.tsx';
import { ChevronRightIcon } from './DocumentIcons.tsx';
import { Link } from './Link.tsx';
import { SkeletonZone } from './Skeleton.tsx';
import { TodoBandSkeleton } from './skeletons/HomeSkeletons.tsx';
import { StatusGlyph } from './StatusGlyph.tsx';
import { DocIcon, ExternalIcon, FolderIcon } from './SubjectIcons.tsx';
import { NOW_TICK_MS, RefreshIcon, TodoProblem, errorText, useTodoRefresh } from './TodoShared.tsx';
import '../todo.css';

/** Pictogrammes du bloc (repère 24 × 24 de la maquette, trait de `.icon`). */
const hud = { viewBox: '0 0 24 24', 'aria-hidden': true, focusable: false } as const;
const PlusIcon = () => (
  <svg className="icon" {...hud}>
    <path d="M12 5v14M5 12h14" />
  </svg>
);
const ChevronIcon = ({ className = 'icon' }: { className?: string }) => (
  <svg className={className} {...hud}>
    <path d="M6 9l6 6 6-6" />
  </svg>
);

const hhmm = (iso: string | null): string => formatClock(iso).slice(0, 5);

/**
 * Menu de choix du parcours : flèches, Début, Fin, Échap (le focus revient au bouton), Tab et clic dehors (il se ferme,
 * le focus suit son chemin). Le texte de tête et le pied sont hors du `role="menu"`, qui ne porte que les choix.
 */
function JourneyMenu({ journeys, onPick, onClose }: { journeys: TodoReadyView['journeys']; onPick: (id: string) => void; onClose: (restoreFocus: boolean) => void }) {
  const root = useRef<HTMLDivElement>(null);
  const headId = useId();
  // Le rendu toutes les 30 s change l'identité de `onClose` : par ref, l'effet de montage ne rejoue pas et le focus reste où il est.
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    root.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const away = (event: PointerEvent): void => {
      if (root.current && !root.current.parentElement?.contains(event.target as Node)) closeRef.current(false);
    };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, []);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onClose(true);
      return;
    }
    if (event.key === 'Tab') {
      // Le focus revient au bouton et la touche l'emmène plus loin : le menu ne garde pas le focus prisonnier.
      onClose(true);
      return;
    }
    const all = [...(root.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      (event.key === 'Home' ? all[0] : all[all.length - 1])?.focus();
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const at = all.indexOf(document.activeElement as HTMLElement);
    const next = (at + (event.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length;
    all[next]?.focus();
  };

  // Le focus part hors du bloc (et hors du bouton qui l'a ouvert, qui gère son propre clic) : on ferme sans le reprendre.
  const onBlur = (event: FocusEvent<HTMLDivElement>): void => {
    const next = event.relatedTarget as Node | null;
    if (next && root.current && !root.current.parentElement?.contains(next)) onClose(false);
  };

  return (
    <div className="td-menu" ref={root} onKeyDown={onKeyDown} onBlur={onBlur}>
      <p className="td-menu__head" id={headId}>
        Suivre avec le parcours
      </p>
      <div role="menu" aria-labelledby={headId}>
        {journeys.map((journey) => (
          <button key={journey.id} type="button" className="td-menu__item" role="menuitem" onClick={() => onPick(journey.id)}>
            <b>{journey.label}</b>
            <span>{journeySummary(journey)}</span>
          </button>
        ))}
      </div>
      <p className="td-menu__foot">Crée le sujet local, relié à cette ligne Notion et à sa clé Jira.</p>
    </div>
  );
}

interface FollowProps {
  item: TodoItemView;
  journeys: TodoReadyView['journeys'];
  open: boolean;
  busy: boolean;
  /** Id du texte qui dit pourquoi « Suivre » est indisponible (aucun parcours au registre) ; undefined sinon. */
  unavailableId: string | undefined;
  onOpen: (url: string | null) => void;
  onFollow: (item: TodoItemView, journeyId?: string) => void;
}

/**
 * « Suivre » direct avec un seul parcours, menu des parcours sinon ; une ligne suivie renvoie à la page de son sujet.
 * `data-focus-key` repère l'élément de la ligne : après « Suivre », le focus va au badge créé ou au bouton en cas d'erreur.
 */
function FollowControl({ item, journeys, open, busy, unavailableId, onOpen, onFollow }: FollowProps) {
  const button = useRef<HTMLButtonElement>(null);
  if (item.subjectId !== null) {
    return (
      <Link
        to={subjectPath(item.subjectId)}
        className="subj-badge td-followed"
        title={`Ouvrir le sujet ${item.subjectId}`}
        aria-label={`suivi ouvrir le sujet ${item.subjectId}`}
        data-focus-key={item.url}
        data-focus-kind="badge"
      >
        <FolderIcon />
        <span className="subj-badge__title">suivi</span>
        <span className="subj-badge__mode">ouvrir</span>
      </Link>
    );
  }
  const several = journeys.length > 1;
  const unavailable = unavailableId !== undefined;
  const close = (restoreFocus: boolean): void => {
    onOpen(null);
    if (restoreFocus) button.current?.focus();
  };
  return (
    <span className="td-follow-wrap">
      <button
        ref={button}
        type="button"
        className="btn btn--sm td-follow"
        aria-label={`${busy ? 'Création…' : 'Suivre'} « ${item.title} »`}
        aria-busy={busy || undefined}
        aria-disabled={busy || unavailable || undefined}
        aria-describedby={unavailableId}
        data-focus-key={item.url}
        data-focus-kind="button"
        {...(several ? { 'aria-haspopup': 'menu' as const, 'aria-expanded': open } : {})}
        onClick={() => {
          if (busy || unavailable) return;
          if (several) onOpen(open ? null : item.url);
          else onFollow(item, journeys[0]?.id);
        }}
      >
        <PlusIcon />
        {busy ? 'Création…' : 'Suivre'}
        {several ? <ChevronIcon className="icon td-chev" /> : null}
      </button>
      {open ? <JourneyMenu journeys={journeys} onPick={(id) => onFollow(item, id)} onClose={close} /> : null}
    </span>
  );
}

/** Clé Jira : un lien vers le ticket quand l'adresse est sûre (http ou https), le texte seul sinon. */
function JiraKey({ item }: { item: TodoItemView }) {
  const href = item.jiraUrl === null ? null : safeHref(item.jiraUrl);
  if (!href) return <span className="history-tag">{item.jiraKey}</span>;
  return (
    <a className="history-tag td-jira" href={href} target="_blank" rel="noreferrer noopener" aria-label={`${item.jiraKey}, ouvrir dans Jira`}>
      {item.jiraKey}
    </a>
  );
}

function TodoCard(props: FollowProps) {
  const { item } = props;
  const href = safeHref(item.url);
  return (
    <li className="td-b__card" data-followed={item.subjectId !== null ? '' : undefined}>
      <p className="td-b__ctitle" title={item.title}>
        {item.title}
      </p>
      {item.status !== null || item.jiraKey !== null ? (
        <div className="td-b__cmeta">
          {item.status !== null ? (
            <span className="td-nstat" data-s={item.status === 'En attente' ? 'attente' : undefined}>
              <span className="visually-hidden">Statut Notion : </span>
              {item.status}
            </span>
          ) : null}
          {item.jiraKey !== null ? <JiraKey item={item} /> : null}
        </div>
      ) : null}
      <div className="td-b__cfoot">
        {href ? (
          <a className="td-nlink" href={href} target="_blank" rel="noreferrer noopener" aria-label={`Ouvrir « ${item.title} » dans Notion`}>
            <DocIcon />
            <span>Notion</span>
            <ExternalIcon className="icon td-ext" />
          </a>
        ) : (
          <span />
        )}
        <FollowControl {...props} />
      </div>
    </li>
  );
}

interface LaneProps extends Omit<FollowProps, 'item' | 'open' | 'busy'> {
  lane: TodoLane;
  expanded: boolean;
  onToggle: () => void;
  openUrl: string | null;
  busyUrls: ReadonlySet<string>;
}

/** Un couloir : titre et compte, cartes ; Later et Sans horizon se replient après deux lignes. */
function Lane({ lane, expanded, onToggle, openUrl, busyUrls, ...shared }: LaneProps) {
  const id = useId();
  const collapsible = lane.id === 'later' || lane.id === 'none';
  const shown = collapsible && !expanded ? lane.items.slice(0, COLLAPSED_LANE_SHOWN) : lane.items;
  const rest = lane.items.length - shown.length;
  return (
    <Panel tick={lane.id === 'now' ? 'accent' : undefined} className="td-b__lane" data-lane={lane.id} aria-labelledby={id}>
      <ZoneHeader level={3} id={id} title={lane.label} count={lane.items.length} unit={lane.items.length > 1 ? 'lignes' : 'ligne'} />
      {lane.items.length === 0 ? (
        <p className="td-kept">Aucune ligne.</p>
      ) : (
        <ul className="td-b__cards">
          {shown.map((item) => (
            <TodoCard key={item.url} item={item} open={openUrl === item.url} busy={busyUrls.has(item.url)} {...shared} />
          ))}
        </ul>
      )}
      {collapsible && lane.items.length > COLLAPSED_LANE_SHOWN ? (
        <div className="td-b__lanefoot">
          <button type="button" className="btn btn--sm btn--ghost" aria-expanded={expanded} onClick={onToggle}>
            {expanded ? 'Replier' : (rest > 1 ? `Voir les ${rest} autres` : 'Voir l’autre')}
          </button>
        </div>
      ) : null}
    </Panel>
  );
}

/** Où remettre le focus quand la vue sera à jour : le badge du sujet créé, ou le bouton d'une ligne dont le suivi a échoué. */
interface PendingFocus {
  url: string;
  kind: 'badge' | 'button';
}

function TodoReady({ view, reload, onFollowed }: { view: TodoReadyView; reload: () => void; onFollowed?: () => void }) {
  const now = useNow(NOW_TICK_MS);
  const titleId = useId();
  const whyId = useId();
  const noJourneyId = useId();
  const root = useRef<HTMLDivElement>(null);
  const pendingFocus = useRef<PendingFocus | null>(null);

  const state = bandState(view, now);
  const reading = state === 'reading';
  const { refreshing, problem, setProblem, refresh } = useTodoRefresh(reload, reading);
  const [openUrl, setOpenUrl] = useState<string | null>(null);
  const [busyUrls, setBusyUrls] = useState<ReadonlySet<string>>(new Set());
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [announce, setAnnounce] = useState('');

  const tone = BAND_TONES[state];
  const readout = readoutOf(view, state, now);
  const lanes = groupTodo(view.items);
  const total = `${view.items.length}${view.truncated ? '+' : ''}`;
  const noJourney = view.journeys.length === 0;

  // Focus après « Suivre » : dès que l'élément attendu existe (le badge arrive avec la liste relue), une seule fois.
  useEffect(() => {
    const wanted = pendingFocus.current;
    if (!wanted || busyUrls.has(wanted.url)) return;
    const target = [...(root.current?.querySelectorAll<HTMLElement>('[data-focus-key]') ?? [])].find(
      (element) => element.dataset.focusKey === wanted.url && element.dataset.focusKind === wanted.kind,
    );
    if (!target) return;
    pendingFocus.current = null;
    target.focus();
  }, [view, busyUrls]);

  const setBusy = (url: string, on: boolean): void =>
    setBusyUrls((prev) => {
      const next = new Set(prev);
      if (on) next.add(url);
      else next.delete(url);
      return next;
    });

  const follow = async (item: TodoItemView, journeyId?: string): Promise<void> => {
    setOpenUrl(null);
    setBusy(item.url, true);
    setProblem(null);
    pendingFocus.current = null;
    try {
      const result = await followTodo(item.url, journeyId);
      setAnnounce(result.existing ? `« ${item.title} » est déjà suivi.` : `Sujet créé : ${item.title}.`);
      pendingFocus.current = { url: item.url, kind: 'badge' };
      reload();
      onFollowed?.();
    } catch (err) {
      setProblem(errorText(err));
      pendingFocus.current = { url: item.url, kind: 'button' };
      // Ligne absente du cache courant : la liste a changé sous nos yeux, on la relit.
      if (err instanceof ApiError && err.status === 404) reload();
    } finally {
      setBusy(item.url, false);
    }
  };

  const toggle = (id: string): void =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const readText = `${readout.label.charAt(0).toLowerCase()}${readout.label.slice(1)} ${readout.value}`;
  return (
    <details className="zfold td-fold" aria-labelledby={titleId}>
      <summary className="zfold__summary">
        <ChevronRightIcon className="icon zfold__chev" />
        <h2 className="zfold__title" id={titleId}>
          Proposer depuis Notion
        </h2>
        <small>
          {hasList(view) ? notionFoldSummary(lanes, view.truncated) : 'roadmap Notion, lignes dont vous êtes Owner'}
          {' · '}
          {readout.glyph ? <StatusGlyph status={readout.glyph} /> : null}
          {readText}
        </small>
      </summary>
    <div className="td-b" data-journeys={view.journeys.length} ref={root}>
      <div className="td-b__band" data-tone={tone}>
        <div className="td-b__split" role={hasList(view) ? 'group' : undefined} aria-label={hasList(view) ? `Répartition : ${lanes.map((lane) => `${lane.items.length} ${lane.label}`).join(', ')}` : undefined}>
          {hasList(view) ? (
            <>
              <div className="td-b__splitbar" aria-hidden="true">
                {lanes.map((lane) => (
                  <i key={lane.id} data-lane={lane.id} style={{ '--n': lane.items.length } as CSSProperties} />
                ))}
              </div>
              <div className="td-b__splitlegend">
                {lanes.map((lane) => (
                  <span key={lane.id}>
                    <b className="num">{lane.items.length}</b> {lane.label}
                  </span>
                ))}
                <span>· {total} lignes</span>
              </div>
            </>
          ) : null}
        </div>
        {/* Annoncé seulement pour une lecture en cours ou un échec : l'âge qui change chaque minute n'est pas une annonce. */}
        <div className="td-b__read" role={reading || state === 'failed' ? 'status' : undefined}>
          <span className="td-b__read-k">
            {readout.glyph ? <StatusGlyph status={readout.glyph} /> : null}
            {readout.label}
          </span>
          <span className="td-b__read-v num">{readout.value}</span>
          <span className="td-b__read-s">
            {readout.detail}
            {readout.link ? (
              <>
                {' '}
                <Link to={runPath(readout.link.runId)}>{readout.link.label}</Link>
              </>
            ) : null}
          </span>
        </div>
        <div className="td-b__go">
          <button
            type="button"
            className={`btn${refreshIsPrimary(view, now) && !reading ? ' btn--primary' : ''}`}
            aria-disabled={reading || refreshing || undefined}
            aria-busy={refreshing || undefined}
            aria-describedby={reading ? whyId : undefined}
            onClick={() => void refresh()}
          >
            <RefreshIcon />
            Rafraîchir
          </button>
          {reading ? (
            <span className="td-why" id={whyId}>
              {REFRESH_WHY}
            </span>
          ) : null}
        </div>
      </div>

      <TodoProblem problem={problem} />

      {noJourney && hasList(view) ? (
        <p className="td-kept" id={noJourneyId}>
          « Suivre » est indisponible : aucun parcours n’est déclaré au registre.
        </p>
      ) : null}

      {hasList(view) ? (
        <>
          {state === 'reading' && view.readAt ? <p className="td-kept">Liste de la lecture de {hhmm(view.readAt)}, gardée jusqu’à la fin de celle-ci.</p> : null}
          {state === 'failed' && view.readAt ? <p className="td-kept">Liste de la lecture réussie de {hhmm(view.readAt)}.</p> : null}
          {view.truncated ? (
            <p className="td-trunc">
              <StatusGlyph status="TIMEOUT" />
              <span>
                La roadmap compte plus de {plural(view.items.length, 'ligne', 'lignes')} dont vous êtes Owner : seules les {view.items.length} premières sont lues. Resserrez la vue dans Notion pour tout voir.
              </span>
            </p>
          ) : null}
          <div className="td-b__lanes">
            {lanes.map((lane) => (
              <Lane
                key={lane.id}
                lane={lane}
                expanded={expanded.has(lane.id)}
                onToggle={() => toggle(lane.id)}
                journeys={view.journeys}
                unavailableId={noJourney ? noJourneyId : undefined}
                openUrl={openUrl}
                busyUrls={busyUrls}
                onOpen={setOpenUrl}
                onFollow={(item, journeyId) => void follow(item, journeyId)}
              />
            ))}
          </div>
        </>
      ) : state === 'never' || view.readAt === null ? (
        <div className="td-void">
          <p className="td-void__title">La to-do Notion n’a pas encore été lue.</p>
          <p>Rafraîchir lance un run qui lit la roadmap Notion et garde les lignes dont vous êtes Owner, groupées Now, Next et Later.</p>
        </div>
      ) : (
        <div className="td-void" data-kind="empty">
          <p className="td-void__title">Rien à faire dans Notion.</p>
          <p>Aucune ligne de la roadmap ne vous a pour Owner à la lecture de {hhmm(view.readAt)}.</p>
        </div>
      )}

      <div className="visually-hidden" role="status" aria-live="polite">
        {announce}
      </div>
    </div>
    </details>
  );
}

/**
 * « Proposer depuis Notion », en bas de `/sujets` (#37, ADR-0030 ; replié depuis #131) : la ligne repliée dit le nombre de
 * lignes, leur répartition et l'heure de lecture ; dépliée, l'état de la lecture, Rafraîchir, puis Now / Next / Later. Rien sans une action qui fournit la to-do (`available: false`) ni avant la première lecture
 * de l'API. La liste reste affichée pendant une lecture et après un échec. `onFollowed` : un sujet vient d'être créé.
 */
export function TodoSection({ onFollowed }: { onFollowed?: () => void }) {
  const { data, error, loading, reload } = useTodo();
  const link = useLinkState();
  // Zone facultative (D174) : squelette seulement si une action du registre fournit la to-do. Le registre n'est lu
  // que pendant l'attente de la to-do (aucune requête de plus une fois la liste arrivée).
  const firstLoad = isWaiting(loading, data, error, link);
  const actions = useActions(firstLoad);
  const waiting = firstLoad && hasTodoProvider(actions.data?.items);
  // Rien sans attente ni to-do disponible : ni boîte vide, ni case de grille de plus sous la tête de la page.
  if (!waiting && !(data && data.available)) return null;
  return (
    <SkeletonZone waiting={waiting} label="de la to-do Notion" skeleton={<TodoBandSkeleton />}>
      {data && data.available ? <TodoReady view={data} reload={reload} onFollowed={onFollowed} /> : null}
    </SkeletonZone>
  );
}
