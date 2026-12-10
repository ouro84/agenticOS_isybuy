import { providerLabel } from '../provider.ts';
import * as Dialog from '@radix-ui/react-dialog';
import { Command } from 'cmdk';
import { motion } from 'motion/react';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { KeyboardEvent, MutableRefObject, PointerEvent } from 'react';
import { fetchRuns, fetchSubject, followTodo, launchRun, proposeInNotion, refreshTodo } from '../api.ts';
import type { ActionSummary, RunFilters, RunSummary, SubjectItem, TodoItemView, TodoReadyView } from '../api.ts';
import { isLaunchable } from '../actionsModel.ts';
import { formatAgo, formatDate, motionSeconds, plural } from '../format.ts';
import { useActions, useDelayedSkeleton, useRuns, useLinkState, useSubjects, useTodo } from '../hooks.ts';
import { describeLaunchError, failureRunLabel } from '../launch.ts';
import type { LaunchFailure } from '../launch.ts';
import {
  actionDescription,
  buildCommands,
  closePalette,
  decideCommand,
  liveCommand,
  historyShortcuts,
  matchActions,
  matchCommands,
  openCreateSubject,
  openPalette,
  qualityActionCommands,
  qualityCommand,
  restoreOriginFocus,
  screenCommands,
  subjectCommands,
  togglePalette,
  usePaletteOpen,
} from '../palette.ts';
import type { HistoryShortcut, PaletteCommand, PaletteSubject, SubjectCommand } from '../palette.ts';
import { useDecide } from '../decide.tsx';
import { describeNotionError } from '../notionLinkModel.ts';
import { useSeason } from '../izy/useSeason.ts';
import { getPrefs, setAvatar, setBubbles, setSeason, setSound, subscribePrefs } from '../prefs.ts';
import { actionPath, actionsPath, navigate, runsPath, requestTitleFocus, runPath, subjectPath, subjectsPath, useRoute } from '../routes.ts';
import { isAllSubjectsQuery, matchSubjects, matchesAllSubjects } from '../subjectModel.ts';
import { setTheme, useTheme } from '../theme.ts';
import { REFRESH_LABEL, matchFollowItems, matchesRefreshCommand } from '../todoModel.ts';
import { QualityIcon } from './QualityIcons.tsx';
import { ArrowIcon, DecideIcon, GridIcon, HatIcon, HomeIcon, ListIcon, MoonIcon, PlayIcon, PulseIcon, ReportIcon, SearchIcon, Spinner, SunIcon } from './Icons.tsx';
import { openAndCheck } from '../updateState.ts';
import { PALETTE_SKELETON_ROWS, PaletteSkeletonGroup } from './skeletons/ListSkeletons.tsx';
import { StatusBadge } from './StatusBadge.tsx';
import { FolderIcon, SubjectListIcon } from './SubjectIcons.tsx';
import { startTour } from '../tour/tourState.ts';

/** Pictogramme d'une ligne du groupe Écran : celui de l'onglet pour les quatre écrans, sinon celui de l'entrée. */
function ScreenIcon({ id }: { id: string }) {
  if (id === 'cmd:live') return <PulseIcon />;
  if (id.startsWith('cmd:quality')) return <QualityIcon />;
  if (id === 'cmd:screen:accueil') return <HomeIcon />;
  if (id === 'cmd:screen:lancer') return <GridIcon />;
  if (id === 'cmd:screen:runs') return <ListIcon />;
  if (id === 'cmd:screen:sujets') return <FolderIcon />;
  return <DecideIcon />;
}

/** Frappe → requête : une pause de 150 ms avant d'interroger le serveur. */
export const PALETTE_DEBOUNCE_MS = 150;
const MIN_QUERY = 2;
const RUNNING_NOW: RunFilters = { status: ['EN_COURS'] };
const RUN_LIMIT = 20;

/**
 * Lancements immédiats en vol, tenus au niveau du module. Tant qu'il y en a un, la palette ne se ferme pas
 * (Échap, clic dehors, Ctrl+K, bouton) : elle reste ouverte sur l'état « envoi » jusqu'à la réponse du serveur.
 */
const inFlight = new Set<string>();

/** Un envoi est parti d'une autre ouverture de la palette et n'a pas encore de réponse : rien ne se relance par-dessus. */
const ALREADY_SENDING: LaunchFailure = {
  status: 409,
  title: 'Un lancement est déjà en cours',
  message: 'Attendre sa réponse avant d’en lancer un autre.',
  runId: null,
};

const needsForm = (action: ActionSummary): boolean => action.params.some((param) => param.required);

interface RunResults {
  items: RunSummary[];
  loading: boolean;
  failed: boolean;
}

/**
 * « Ouvrir un CR » : les 20 plus récents sans texte, la recherche du serveur dès 2 caractères
 * (anti-rebond de 150 ms, la requête précédente est annulée à chaque frappe).
 */
function useRunResults(query: string): RunResults {
  const [state, setState] = useState<RunResults>({ items: [], loading: true, failed: false });
  const trimmed = query.trim();
  const q = trimmed.length >= MIN_QUERY ? trimmed : '';

  useEffect(() => {
    const controller = new AbortController();
    setState((prev) => ({ ...prev, loading: true }));
    const timer = setTimeout(
      () => {
        fetchRuns({ q: q || undefined, limit: RUN_LIMIT }, controller.signal)
          .then((response) => {
            if (!controller.signal.aborted) setState({ items: response.items, loading: false, failed: false });
          })
          .catch(() => {
            if (!controller.signal.aborted) setState((prev) => ({ ...prev, loading: false, failed: true }));
          });
      },
      q ? PALETTE_DEBOUNCE_MS : 0,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [q]);

  return state;
}

/**
 * Sujet dont la page est ouverte, lu une fois à l'ouverture de la palette : son titre et l'état de son panneau Notion
 * décident de « Proposer dans Notion ». Lecture qui échoue : pas de commande, la palette ne se plaint pas.
 */
function usePaletteSubject(open: boolean, id: string | null): PaletteSubject | null {
  const [subject, setSubject] = useState<PaletteSubject | null>(null);
  useEffect(() => {
    if (!open || id === null) {
      setSubject(null);
      return;
    }
    const controller = new AbortController();
    fetchSubject(id, controller.signal)
      .then((detail) => {
        if (!controller.signal.aborted) setSubject({ id, title: detail.subject.title, linkKind: detail.notionLink?.kind });
      })
      .catch(() => {
        if (!controller.signal.aborted) setSubject(null);
      });
    return () => controller.abort();
  }, [open, id]);
  return subject;
}

interface BodyProps {
  actions: ActionSummary[];
  /** Les actions ne sont pas encore lues : ni « Aucune action » ni liste vide trompeuse en attendant. */
  actionsLoading: boolean;
  /** Ferme la palette et va à `path` ; le focus passe alors au titre de l'écran atteint. */
  go: (path: string) => void;
  /** Aucune action et un registre en erreur : l'état vide renvoie à l'écran des actions. */
  registryBroken?: boolean;
  /** Sujets (actifs et clos) ; vide tant qu'ils ne sont pas lus ou si leur lecture échoue : le groupe se tait. */
  subjects: SubjectItem[];
  /** Les sujets ne sont pas encore lus (palette ouverte, ni donnée ni erreur) : le groupe paraît en squelette (#78, D142). */
  subjectsLoading?: boolean;
  /** To-do Notion (#37) ; null sans action qui la fournit ou tant qu'elle n'est pas lue : ni commande ni ligne « Suivre ». */
  todo: TodoReadyView | null;
  /** Posé par le corps : « revient à la liste » depuis le choix du parcours ; rend vrai si l'Échap a été consommé (la palette reste ouverte). */
  backRef: MutableRefObject<(() => boolean) | null>;
  /** Sujet de la page ouverte (état du panneau Notion compris) ; null hors page de sujet. */
  currentSubject: PaletteSubject | null;
  /** Ferme la palette sans rendre le focus à l'élément d'origine, puis ouvre le dialogue « Nouveau sujet ». */
  onCreateSubject: () => void;
}

function PaletteBody({ actions, actionsLoading, go, registryBroken = false, subjects, subjectsLoading = false, todo, backRef, currentSubject, onCreateSubject }: BodyProps) {
  const [query, setQuery] = useState('');
  const [value, setValue] = useState('');
  const [sendingId, setSendingId] = useState<string | null>(null);
  /** Envoi d'une commande de la to-do (lecture ou suivi) : `todo:refresh` ou `todo:follow:<url>`. */
  const [todoBusy, setTodoBusy] = useState<string | null>(null);
  /** Ligne à suivre dont on choisit le parcours (plusieurs parcours déclarés). */
  const [choosing, setChoosing] = useState<TodoItemView | null>(null);
  // Ouverte pendant qu'un envoi d'une ouverture précédente court encore : on le dit, on ne l'ignore pas.
  const [failure, setFailure] = useState<LaunchFailure | null>(() => (inFlight.size > 0 ? ALREADY_SENDING : null));
  const alive = useRef(true);
  /** Maj+Entrée ouvre le formulaire au lieu de lancer ; lu par `onSelect`, posé au `keydown`. */
  const wantForm = useRef(false);
  const runs = useRunResults(query);
  // Squelette (#78, D142) : premier chargement seulement, jamais pendant une frappe. Le texte « Recherche en cours… » reste
  // pour les lecteurs d'écran ; il n'est plus visible quand les lignes en squelette paraissent.
  const runsRanOnce = useRef(false);
  useEffect(() => {
    if (!runs.loading) runsRanOnce.current = true;
  }, [runs.loading]);
  const runsFirstLoad = runs.loading && !runsRanOnce.current;
  // Hors ligne : pas de squelette, l'état hors ligne suffit (D141).
  const offline = useLinkState() === 'offline';
  const skeletonVisible = useDelayedSkeleton((actionsLoading || runsFirstLoad || subjectsLoading) && !offline);
  const slide = useMemo(() => motionSeconds('--motion-fast'), []);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const prefs = useSyncExternalStore(subscribePrefs, getPrefs, getPrefs);
  // L'action qui fournit la to-do passe par « Rafraîchir la to-do Notion » (qui ouvre le run) : pas deux entrées pour la même chose.
  const launchable = useMemo(() => (todo ? actions.filter((action) => action.id !== todo.actionId) : actions), [actions, todo]);
  const shown = useMemo(() => matchActions(launchable, query), [launchable, query]);
  const { choice, scheme } = useTheme();
  const { inSeason } = useSeason();
  const commands = useMemo(
    () => matchCommands(buildCommands(prefs, { setSound, setBubbles, setSeason, setAvatar, startTour, checkUpdates: openAndCheck }, { choice, scheme, setTheme }, inSeason), query),
    [prefs, query, choice, scheme, inSeason],
  );
  // Raccourcis « Runs » (#79) : la borne de « 7 derniers jours » est calculée à l'ouverture (ce corps est monté à l'ouverture).
  // Entrée « À décider » : une ligne, avec le compte de la file ; elle se filtre comme les commandes.
  const decideTotal = useDecide().state.data?.total ?? null;
  const liveRun = useRuns(RUNNING_NOW).data?.items.find((run) => !run.queued) ?? null;
  const liveId = liveRun?.id ?? null;
  // Groupe Écran : les quatre onglets (à la saisie seulement : la barre les montre déjà), À décider, Run en cours, Qualité,
  // et « Qualité · <action> » quand la saisie nomme une action (#42).
  const typedScreens = query.trim() !== '';
  const decideHits = useMemo(
    () => [
      ...matchCommands([...(typedScreens ? screenCommands() : []), decideCommand(decideTotal), liveCommand(liveId), qualityCommand()], query),
      ...qualityActionCommands(launchable, query),
    ],
    [typedScreens, decideTotal, liveId, launchable, query],
  );
  const allHistory = useMemo(() => historyShortcuts(new Date()), []);
  const historyHits = useMemo(() => matchCommands(allHistory, query), [allHistory, query]);
  // Sujets : sans texte les actifs, avec du texte tous (les clos ne se trouvent qu'à la recherche), plus « Tous les sujets ».
  const subjectHits = useMemo(() => matchSubjects(subjects, query), [subjects, query]);
  const showAllSubjects = subjects.length > 0 && matchesAllSubjects(query);
  const subjectCount = subjectHits.length + (showAllSubjects ? 1 : 0);
  // Commandes de sujet (#38) : « Créer un sujet », et « Proposer dans Notion : <titre> » sur la page d'un sujet proposable.
  const subjectCmdHits = useMemo(() => matchCommands(subjectCommands(currentSubject), query), [currentSubject, query]);
  // To-do Notion : sans texte, seule la commande de lecture, rangée avec les réglages ; avec du texte, un groupe à elle.
  const typed = query.trim() !== '';
  const refreshHit = todo !== null && matchesRefreshCommand(query);
  // Sans parcours au registre, « Suivre » n'a rien à créer : aucune ligne (la page /sujets en dit la raison).
  const canFollow = todo !== null && todo.journeys.length > 0;
  const followHits = useMemo(() => (todo && canFollow ? matchFollowItems(todo.items, query) : []), [todo, canFollow, query]);
  const todoCount = (refreshHit && typed ? 1 : 0) + followHits.length;
  const total = shown.length + decideHits.length + historyHits.length + todoCount + subjectCmdHits.length + subjectCount + commands.length + (refreshHit && !typed ? 1 : 0) + runs.items.length;
  const firstTodoValue = (next: string): string | null => {
    if (!todo) return null;
    const hits = canFollow ? matchFollowItems(todo.items, next) : [];
    if (next.trim() !== '' && matchesRefreshCommand(next)) return 'todo:refresh';
    return hits[0] ? `todo:follow:${hits[0].url}` : null;
  };

  const launch = async (action: ActionSummary): Promise<void> => {
    if (inFlight.size > 0) {
      // Notre propre envoi affiche déjà son spinner ; un envoi hérité d'une autre ouverture se signale.
      if (sendingId === null) setFailure(ALREADY_SENDING);
      return;
    }
    inFlight.add(action.id);
    setSendingId(action.id);
    setFailure(null);
    try {
      const { id } = await launchRun(action.id, {});
      inFlight.delete(action.id);
      if (alive.current) go(runPath(id));
    } catch (err) {
      inFlight.delete(action.id);
      if (!alive.current) return;
      setSendingId(null);
      setFailure(describeLaunchError(err));
    }
  };

  const failTodo = (err: unknown, title?: string): void => {
    const described = describeLaunchError(err);
    setFailure(title ? { ...described, title, runId: null } : described);
  };

  /** « Rafraîchir la to-do Notion » : lance la lecture (ou rejoint celle qui tourne) et ouvre son run. */
  const refreshNow = async (): Promise<void> => {
    if (inFlight.size > 0) {
      if (todoBusy === null && sendingId === null) setFailure(ALREADY_SENDING);
      return;
    }
    inFlight.add('todo:refresh');
    setTodoBusy('todo:refresh');
    setFailure(null);
    try {
      const { runId } = await refreshTodo();
      inFlight.delete('todo:refresh');
      if (alive.current) go(runPath(runId));
    } catch (err) {
      inFlight.delete('todo:refresh');
      if (!alive.current) return;
      setTodoBusy(null);
      failTodo(err);
    }
  };

  /** « Suivre : titre » : crée le sujet (ou rend celui qui existe) et ouvre sa page. */
  const followNow = async (item: TodoItemView, journeyId?: string): Promise<void> => {
    if (inFlight.size > 0) {
      if (todoBusy === null && sendingId === null) setFailure(ALREADY_SENDING);
      return;
    }
    const key = `todo:follow:${item.url}`;
    inFlight.add(key);
    setTodoBusy(key);
    setChoosing(null);
    setFailure(null);
    try {
      const { subjectId } = await followTodo(item.url, journeyId);
      inFlight.delete(key);
      if (alive.current) go(subjectPath(subjectId));
    } catch (err) {
      inFlight.delete(key);
      if (!alive.current) return;
      setTodoBusy(null);
      failTodo(err, 'Suivi impossible');
    }
  };

  /** « Proposer dans Notion : titre » : lance l'action du rôle sur ce sujet et ouvre le run. */
  const proposeNow = async (subject: PaletteSubject): Promise<void> => {
    if (inFlight.size > 0) {
      if (todoBusy === null && sendingId === null) setFailure(ALREADY_SENDING);
      return;
    }
    const key = 'subject:propose';
    inFlight.add(key);
    setTodoBusy(key);
    setFailure(null);
    try {
      const { id } = await proposeInNotion(subject.id);
      inFlight.delete(key);
      if (alive.current) go(runPath(id));
    } catch (err) {
      inFlight.delete(key);
      if (!alive.current) return;
      setTodoBusy(null);
      const view = describeNotionError(err, 'propose');
      const status = typeof err === 'object' && err !== null && 'status' in err && typeof err.status === 'number' ? err.status : 0;
      setFailure({ status, title: view.title, message: view.message, runId: view.runId });
    }
  };

  const chooseSubjectCommand = (command: SubjectCommand): void => {
    takeWantForm();
    if (command.kind === 'create') onCreateSubject();
    else if (currentSubject) void proposeNow(currentSubject);
  };

  const onRefresh = (): void => {
    takeWantForm();
    void refreshNow();
  };

  const chooseFollow = (item: TodoItemView): void => {
    takeWantForm();
    const journeys = todo?.journeys ?? [];
    if (journeys.length > 1) {
      setChoosing(item);
      setValue(`journey:${journeys[0]?.id}`);
    } else void followNow(item, journeys[0]?.id);
  };

  /** Échap ou Retour arrière dans le choix du parcours : retour à la liste, la palette reste ouverte. */
  const backToList = (): boolean => {
    if (!choosing) return false;
    setValue(`todo:follow:${choosing.url}`);
    setChoosing(null);
    return true;
  };
  backRef.current = backToList;

  /** Lit puis remet à faux : chaque sélection, d'action ou de CR, consomme le Maj+Entrée. */
  const takeWantForm = (): boolean => {
    const form = wantForm.current;
    wantForm.current = false;
    return form;
  };

  const chooseAction = (action: ActionSummary): void => {
    const form = takeWantForm();
    if (form || needsForm(action)) go(actionPath(action.id));
    else void launch(action);
  };

  /** Commande de réglage : change la préférence puis ferme la palette, sauf si un envoi la retient ouverte. */
  const chooseCommand = (command: PaletteCommand): void => {
    takeWantForm();
    command.run();
    if (inFlight.size === 0) closePalette();
  };

  const chooseSubject = (path: string): void => {
    takeWantForm();
    go(path);
  };

  /** Raccourci « Runs » : ouvre `/runs` déjà filtré (même `toSearch` que la page). */
  const chooseHistory = (shortcut: HistoryShortcut): void => {
    takeWantForm();
    go(runsPath(shortcut.search ? `?${shortcut.search}` : ''));
  };

  const chooseDecide = (path: string): void => {
    takeWantForm();
    go(path);
  };

  const chooseRun = (run: RunSummary): void => {
    takeWantForm();
    go(runPath(run.id));
  };

  // Maj+Entrée sans élément choisi n'appelle aucun `onSelect` : on relâche le drapeau avec la touche,
  // et un clic ne vient jamais d'un Maj+Entrée.
  const onKeyUpCapture = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'Shift' || event.key === 'Enter') wantForm.current = false;
  };

  /**
   * Sélection au survol, sans celle de cmdk (`disablePointerSelection`) : quand la liste se redessine sous un pointeur
   * immobile (les CR de la recherche arrivent après l'anti-rebond), le navigateur rejoue un `pointermove` au même
   * endroit et cmdk sautait sur la ligne survolée ; Entrée ouvrait alors un ancien CR. Seul un vrai déplacement
   * compte, et le premier événement ne fait que mémoriser la position.
   */
  const lastPointer = useRef<{ x: number; y: number } | null>(null);
  const onListPointerMove = (event: PointerEvent<HTMLDivElement>): void => {
    const prev = lastPointer.current;
    lastPointer.current = { x: event.screenX, y: event.screenY };
    if (!prev || (prev.x === event.screenX && prev.y === event.screenY)) return;
    const itemValue = (event.target as HTMLElement).closest('[cmdk-item]')?.getAttribute('data-value');
    if (itemValue) setValue(itemValue);
  };

  const onKeyDownCapture = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'Backspace' && choosing && todoBusy === null) {
      event.preventDefault();
      event.stopPropagation();
      backToList();
      return;
    }
    if (event.key !== 'Enter') return;
    // Entrée maintenue : un seul lancement. cmdk ne voit pas la répétition.
    if (event.repeat) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    wantForm.current = event.shiftKey;
  };

  const sendingAction = sendingId === null ? null : actions.find((action) => action.id === sendingId);
  const status = sendingAction
    ? `Lancement de ${sendingAction.label}…`
    : todoBusy !== null
      ? todoBusy === 'todo:refresh'
        ? 'Lancement de la lecture de la to-do Notion…'
        : todoBusy === 'subject:propose'
          ? 'Lancement de la proposition dans Notion…'
          : 'Création du sujet…'
      : runs.loading || actionsLoading
        ? 'Recherche en cours…'
        : choosing && todo
          ? `Choisir le parcours pour « ${choosing.title} » : ${plural(todo.journeys.length, 'parcours', 'parcours')}. Échap ou Retour arrière revient à la liste.`
          : [
              plural(shown.length, 'action', 'actions'),
              plural(historyHits.length, 'raccourci Runs', 'raccourcis Runs'),
              ...(todo ? [plural(followHits.length, 'ligne à suivre', 'lignes à suivre'), ...(refreshHit ? ['Rafraîchir la to-do Notion'] : [])] : []),
              plural(subjectCmdHits.length, 'commande de sujet', 'commandes de sujet'),
              plural(subjectHits.length, 'sujet', 'sujets'),
              plural(commands.length, 'réglage', 'réglages'),
              plural(runs.items.length, 'compte rendu', 'comptes rendus'),
            ].join(', ');

  return (
    <Command
      className="palette__cmd"
      label="Palette de commandes"
      shouldFilter={false}
      disablePointerSelection
      loop
      value={value}
      onValueChange={setValue}
      onKeyDownCapture={onKeyDownCapture}
      onKeyUpCapture={onKeyUpCapture}
      onPointerDownCapture={() => {
        wantForm.current = false;
      }}
    >
      <div className="palette__bar">
        <SearchIcon className="icon palette__bar-icon" />
        <Command.Input
          className="palette__input"
          aria-label="Lancer une action, ouvrir un sujet ou un compte rendu"
          placeholder="Lancer une action, ouvrir un sujet ou un CR…"
          value={query}
          maxLength={200}
          autoComplete="off"
          spellCheck={false}
          onValueChange={(next) => {
            setQuery(next);
            setChoosing(null);
            setFailure(null);
            // Chaque requête repart de la première ligne affichée : la première action qui correspond, sinon cmdk prend la première ligne.
            const first = matchActions(launchable, next)[0];
            const firstHistory = matchCommands(allHistory, next)[0];
            const firstCommand = matchCommands(buildCommands(prefs, { setSound, setBubbles, setSeason, setAvatar }, undefined, inSeason), next)[0];
            const firstSubject = matchSubjects(subjects, next)[0];
            const firstTodo = firstTodoValue(next);
            const firstSubjectCmd = matchCommands(subjectCommands(currentSubject), next)[0];
            if (first) setValue(`action:${first.id}`);
            else if (firstHistory && next.trim() !== '') setValue(firstHistory.id);
            else if (firstTodo) setValue(firstTodo);
            else if (firstSubjectCmd && next.trim() !== '') setValue(firstSubjectCmd.id);
            else if (subjects.length > 0 && isAllSubjectsQuery(next)) setValue('subject:all');
            else if (firstSubject) setValue(`subject:${firstSubject.id}`);
            else if (subjects.length > 0 && matchesAllSubjects(next) && next.trim() !== '') setValue('subject:all');
            else if (firstCommand) setValue(firstCommand.id);
          }}
        />
        <Dialog.Close asChild>
          <button type="button" className="kbd palette__esc" disabled={sendingId !== null || todoBusy !== null} aria-label="Fermer la palette">
            Échap
          </button>
        </Dialog.Close>
      </div>

      <Command.List className="palette__list" aria-busy={runs.loading} onPointerMove={onListPointerMove}>
        <Command.Empty className={skeletonVisible ? 'visually-hidden' : 'palette__empty'}>
          {runs.loading || actionsLoading ? 'Recherche en cours…' : query.trim() ? `Rien ne correspond à « ${query.trim()} ».` : 'Aucune action, aucun compte rendu.'}
          {registryBroken && !actionsLoading ? (
            <button type="button" className="palette__emptylink" onClick={() => go(actionsPath())}>
              Le registre est en erreur : voir l’écran des actions
            </button>
          ) : null}
        </Command.Empty>

        {choosing && todo ? (
          <Command.Group heading={<GroupHeading label={`Suivre « ${choosing.title} » avec le parcours`} count={todo.journeys.length} />} className="palette__group">
            {todo.journeys.map((journey) => {
              const itemValue = `journey:${journey.id}`;
              return (
                <Command.Item key={journey.id} value={itemValue} className="palette__item" onSelect={() => void followNow(choosing, journey.id)}>
                  <Cursor active={value === itemValue} slide={slide} />
                  <span className="palette__icon">
                    <FolderIcon />
                  </span>
                  <span className="palette__main">
                    <span className="palette__label">{journey.label}</span>
                    <span className="palette__meta">
                      Crée le sujet local, relié à cette ligne Notion · <span className="mono">{journey.id}</span>
                    </span>
                  </span>
                  <span className="palette__tag" data-kind="follow">
                    Suivre
                    <ArrowIcon />
                  </span>
                </Command.Item>
              );
            })}
          </Command.Group>
        ) : null}

        {!choosing && skeletonVisible && actionsLoading ? (
          <PaletteSkeletonGroup label="Lancer" kind="action" rows={PALETTE_SKELETON_ROWS.actions} />
        ) : null}

        {!choosing && shown.length > 0 ? (
          <Command.Group heading={<GroupHeading label="Lancer" count={shown.length} />} className="palette__group">
            {shown.map((action) => {
              const itemValue = `action:${action.id}`;
              const instant = !needsForm(action);
              const sending = sendingId === action.id;
              // Description du manifeste (#79) à la place de « fournisseur · id » ; texte brut, jamais interprété.
              const description = actionDescription(action);
              return (
                <Command.Item
                  key={action.id}
                  value={itemValue}
                  className="palette__item"
                  data-sending={sending}
                  onSelect={() => chooseAction(action)}
                >
                  <Cursor active={value === itemValue} slide={slide} />
                  <span className="palette__icon">{sending ? <Spinner /> : <PlayIcon />}</span>
                  <span className="palette__main">
                    <span className="palette__label">{action.label}</span>
                    <span className="palette__meta">
                      {description ? (
                        <span className="palette__desc" title={description}>
                          {description}
                        </span>
                      ) : (
                        <>
                          {providerLabel(action.provider)} · <span className="mono">{action.id}</span>
                        </>
                      )}
                    </span>
                  </span>
                  <span className="palette__tag" data-kind={sending ? 'sending' : instant ? 'instant' : 'form'}>
                    {sending ? 'Envoi…' : instant ? 'Lancer' : 'Formulaire'}
                    {sending ? null : instant ? <PlayIcon /> : <ArrowIcon />}
                  </span>
                </Command.Item>
              );
            })}
          </Command.Group>
        ) : null}

        {!choosing && decideHits.length > 0 ? (
          <Command.Group heading={<GroupHeading label="Écran" count={decideHits.length} />} className="palette__group">
            {decideHits.map((command) => (
              <Command.Item key={command.id} value={command.id} className="palette__item" onSelect={() => (command.path ? chooseDecide(command.path) : undefined)}>
                <Cursor active={value === command.id} slide={slide} />
                <span className="palette__icon">
                  <ScreenIcon id={command.id} />
                </span>
                <span className="palette__main">
                  <span className="palette__label">{command.label}</span>
                  <span className="palette__meta">{command.meta}</span>
                </span>
                {command.path ? (
                  <span className="palette__tag" data-kind="form">
                    Ouvrir
                    <ArrowIcon />
                  </span>
                ) : null}
              </Command.Item>
            ))}
          </Command.Group>
        ) : null}

        {!choosing && historyHits.length > 0 ? (
          <Command.Group heading={<GroupHeading label="Runs" count={historyHits.length} />} className="palette__group">
            {historyHits.map((shortcut) => (
              <Command.Item key={shortcut.id} value={shortcut.id} className="palette__item" onSelect={() => chooseHistory(shortcut)}>
                <Cursor active={value === shortcut.id} slide={slide} />
                <span className="palette__icon">
                  <ListIcon />
                </span>
                <span className="palette__main">
                  <span className="palette__label">{shortcut.label}</span>
                  <span className="palette__meta">{shortcut.meta}</span>
                </span>
                <span className="palette__tag" data-kind="form">
                  Ouvrir
                  <ArrowIcon />
                </span>
              </Command.Item>
            ))}
          </Command.Group>
        ) : null}

        {!choosing && todo && todoCount > 0 ? (
          <Command.Group heading={<GroupHeading label="To-do Notion" count={todoCount} />} className="palette__group">
            {refreshHit && typed ? (
              <RefreshItem todo={todo} value={value} slide={slide} busy={todoBusy === 'todo:refresh'} onSelect={onRefresh} />
            ) : null}
            {followHits.map((item) => {
              const itemValue = `todo:follow:${item.url}`;
              const busy = todoBusy === itemValue;
              return (
                <Command.Item key={item.url} value={itemValue} className="palette__item" data-sending={busy} onSelect={() => chooseFollow(item)}>
                  <Cursor active={value === itemValue} slide={slide} />
                  <span className="palette__icon">{busy ? <Spinner /> : <PlusIcon />}</span>
                  <span className="palette__main">
                    <span className="palette__label">Suivre : {item.title}</span>
                    <span className="palette__meta">
                      {item.horizon ?? 'Sans horizon'}
                      {item.status ? ` · ${item.status}` : ''}
                      {item.jiraKey ? (
                        <>
                          {' '}
                          · <span className="mono">{item.jiraKey}</span>
                        </>
                      ) : null}
                    </span>
                  </span>
                  <span className="palette__tag" data-kind={busy ? 'sending' : 'follow'}>
                    {busy ? 'Envoi…' : 'Suivre'}
                  </span>
                </Command.Item>
              );
            })}
          </Command.Group>
        ) : null}

        {!choosing && subjectCmdHits.length > 0 ? (
          <Command.Group heading={<GroupHeading label="Créer" count={subjectCmdHits.length} />} className="palette__group">
            {subjectCmdHits.map((command) => {
              const busy = command.kind === 'propose' && todoBusy === 'subject:propose';
              return (
                <Command.Item key={command.id} value={command.id} className="palette__item" data-sending={busy} onSelect={() => chooseSubjectCommand(command)}>
                  <Cursor active={value === command.id} slide={slide} />
                  <span className="palette__icon">{busy ? <Spinner /> : command.kind === 'create' ? <PlusIcon /> : <PlayIcon />}</span>
                  <span className="palette__main">
                    <span className="palette__label">{command.label}</span>
                    <span className="palette__meta">{command.meta}</span>
                  </span>
                  <span className="palette__tag" data-kind={busy ? 'sending' : command.kind === 'create' ? 'form' : 'instant'}>
                    {busy ? 'Envoi…' : command.kind === 'create' ? 'Ouvrir' : 'Proposer'}
                    {busy ? null : command.kind === 'create' ? <ArrowIcon /> : <PlayIcon />}
                  </span>
                </Command.Item>
              );
            })}
          </Command.Group>
        ) : null}

        {!choosing && skeletonVisible && subjectsLoading ? (
          <PaletteSkeletonGroup label="Sujets" kind="action" rows={PALETTE_SKELETON_ROWS.subjects} tag="4.5rem" />
        ) : null}

        {!choosing && subjectCount > 0 ? (
          <Command.Group heading={<GroupHeading label="Sujets" count={subjectCount} />} className="palette__group">
            {showAllSubjects ? (
              <Command.Item value="subject:all" className="palette__item" onSelect={() => chooseSubject(subjectsPath())}>
                <Cursor active={value === 'subject:all'} slide={slide} />
                <span className="palette__icon">
                  <SubjectListIcon />
                </span>
                <span className="palette__main">
                  <span className="palette__label">Tous les sujets</span>
                  <span className="palette__meta">
                    {plural(subjects.length, 'sujet', 'sujets')}, dont {plural(subjects.filter((item) => item.status === 'actif').length, 'actif', 'actifs')}
                  </span>
                </span>
                <span className="palette__tag" data-kind="current">
                  Écran
                </span>
              </Command.Item>
            ) : null}
            {subjectHits.map((subject) => {
              const itemValue = `subject:${subject.id}`;
              return (
                <Command.Item key={subject.id} value={itemValue} className="palette__item" onSelect={() => chooseSubject(subjectPath(subject.id))}>
                  <Cursor active={value === itemValue} slide={slide} />
                  <span className="palette__icon">
                    <FolderIcon />
                  </span>
                  <span className="palette__main">
                    <span className="palette__label">{subject.title}</span>
                    <span className="palette__meta">
                      {subject.journey?.label ?? subject.journeyId}
                      {subject.jira[0] ? (
                        <>
                          {' '}
                          · <span className="mono">{subject.jira[0]}</span>
                        </>
                      ) : null}{' '}
                      · {plural(subject.runs, 'run', 'runs')}
                      {subject.status === 'clos' ? ' · clos' : ''}
                    </span>
                  </span>
                  <span className="palette__tag" data-kind="form">
                    Ouvrir
                    <ArrowIcon />
                  </span>
                </Command.Item>
              );
            })}
          </Command.Group>
        ) : null}

        {!choosing && (commands.length > 0 || (refreshHit && !typed)) ? (
          <Command.Group heading={<GroupHeading label="Réglages" count={commands.length + (refreshHit && !typed ? 1 : 0)} />} className="palette__group">
            {todo && refreshHit && !typed ? (
              <RefreshItem todo={todo} value={value} slide={slide} busy={todoBusy === 'todo:refresh'} onSelect={onRefresh} />
            ) : null}
            {commands.map((command) => (
              <Command.Item key={command.id} value={command.id} className="palette__item" onSelect={() => chooseCommand(command)}>
                <Cursor active={value === command.id} slide={slide} />
                <span className="palette__icon">
                  {command.id === 'cmd:son' ? (
                    prefs.son.actif ? (
                      <SoundIcon />
                    ) : (
                      <MutedIcon />
                    )
                  ) : command.id === 'cmd:saison' ? (
                    <HatIcon />
                  ) : command.id.startsWith('cmd:avatar:') ? (
                    <AvatarIcon />
                  ) : command.id.startsWith('cmd:theme') ? (
                    scheme === 'dark' ? (
                      <SunIcon />
                    ) : (
                      <MoonIcon />
                    )
                  ) : (
                    <BubbleIcon />
                  )}
                </span>
                <span className="palette__main">
                  <span className="palette__label">{command.label}</span>
                  <span className="palette__meta">{command.meta}</span>
                </span>
                {command.current ? (
                  <span className="palette__tag" data-kind="current">
                    Actuel
                    <CheckIcon />
                  </span>
                ) : null}
              </Command.Item>
            ))}
          </Command.Group>
        ) : null}

        {!choosing && skeletonVisible && runsFirstLoad ? (
          <PaletteSkeletonGroup label="Ouvrir un CR" kind="run" rows={PALETTE_SKELETON_ROWS.runs} />
        ) : null}

        {!choosing && (runs.items.length > 0 || runs.failed) ? (
          <Command.Group
            heading={<GroupHeading label="Ouvrir un CR" count={runs.items.length} />}
            className="palette__group"
            data-stale={runs.loading}
          >
            {runs.items.map((run) => {
              const itemValue = `run:${run.id}`;
              return (
                <Command.Item key={run.id} value={itemValue} className="palette__item" onSelect={() => chooseRun(run)}>
                  <Cursor active={value === itemValue} slide={slide} />
                  <span className="palette__badge">
                    <StatusBadge status={run.status} queued={run.queued} />
                  </span>
                  <span className="palette__main">
                    <span className="palette__label">{run.label}</span>
                    <span className="palette__meta">
                      <ReportIcon className="icon palette__meta-icon" />
                      <span className="mono palette__id">{run.id}</span>
                    </span>
                  </span>
                  <time className="palette__aside num" dateTime={run.startedAt ?? run.createdAt}>
                    {formatDate(run.startedAt ?? run.createdAt)}
                  </time>
                </Command.Item>
              );
            })}
            {runs.failed ? <p className="palette__note">La recherche des comptes rendus est indisponible pour l’instant.</p> : null}
          </Command.Group>
        ) : null}
      </Command.List>

      {failure ? (
        <div className="palette__alert" role="alert" data-status={failure.status === 409 ? 'running' : 'error'}>
          <strong className="palette__alert-title">{failure.title}</strong>
          <span>{failure.message}</span>
          {failure.runId ? (
            <button type="button" className="palette__alert-link" onClick={() => go(runPath(failure.runId as string))}>
              {failureRunLabel(failure)}
            </button>
          ) : null}
        </div>
      ) : null}

      <div className="palette__foot" aria-hidden="true">
        <span>
          <kbd className="kbd">↑</kbd>
          <kbd className="kbd">↓</kbd> choisir
        </span>
        <span>
          <kbd className="kbd">Entrée</kbd> lancer ou ouvrir
        </span>
        <span>
          <kbd className="kbd">Maj</kbd>
          <kbd className="kbd">Entrée</kbd> formulaire
        </span>
      </div>

      <div className="visually-hidden" role="status" aria-live="polite" data-total={total}>
        {status}
      </div>
    </Command>
  );
}

/** Icônes des commandes de réglage : mêmes traits que Icons.tsx (repère 20 × 20, couleur héritée). */
const iconBase = { viewBox: '0 0 20 20', 'aria-hidden': true, focusable: false } as const;

function SoundIcon() {
  return (
    <svg className="icon" {...iconBase}>
      <path d="M4 8v4h3l4 3.5v-11L7 8H4Z" />
      <path d="M14 7.5a3.5 3.5 0 0 1 0 5" />
    </svg>
  );
}

function MutedIcon() {
  return (
    <svg className="icon" {...iconBase}>
      <path d="M4 8v4h3l4 3.5v-11L7 8H4Z" />
      <path d="m14 7.5 4 5M18 7.5l-4 5" />
    </svg>
  );
}

function BubbleIcon() {
  return (
    <svg className="icon" {...iconBase}>
      <path d="M4 4.5h12a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H9.5L6 16.5v-3H4a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1Z" />
    </svg>
  );
}

/** Avatar d'iZy (#83) : une tête à coins arrondis, deux yeux et une oreille de chaque côté. */
function AvatarIcon() {
  return (
    <svg className="icon" {...iconBase}>
      <rect x="4.5" y="5" width="11" height="10" rx="3.5" />
      <path d="M8 9.5v1M12 9.5v1M2.5 9v2M17.5 9v2" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg className="icon" {...iconBase}>
      <path d="m4.5 10.5 3.5 3.5 7.5-8" />
    </svg>
  );
}

/** Icône « + » du suivi (repère 20 × 20 de la palette). */
function PlusIcon() {
  return (
    <svg className="icon" {...iconBase}>
      <path d="M10 4.5v11M4.5 10h11" />
    </svg>
  );
}

function RefreshIcon() {
  return (
    <svg className="icon" {...iconBase}>
      <path d="M16 10a6 6 0 1 1-1.8-4.3M16 3.5v3.7h-3.7" />
    </svg>
  );
}

/** Commande « Rafraîchir la to-do Notion » : rangée avec les réglages sans texte, dans le groupe de la to-do avec du texte. */
function RefreshItem({ todo, value, slide, busy, onSelect }: { todo: TodoReadyView; value: string; slide: number; busy: boolean; onSelect: () => void }) {
  const reading = todo.runningRunId !== null;
  const meta = reading
    ? 'Une lecture tourne déjà · ouvre son run'
    : `${todo.readAt ? `Lu ${formatAgo(todo.readAt)}` : 'Jamais lue'} · lance une lecture de la roadmap`;
  return (
    <Command.Item value="todo:refresh" className="palette__item" data-sending={busy} onSelect={onSelect}>
      <Cursor active={value === 'todo:refresh'} slide={slide} />
      <span className="palette__icon">{busy ? <Spinner /> : <RefreshIcon />}</span>
      <span className="palette__main">
        <span className="palette__label">{REFRESH_LABEL}</span>
        <span className="palette__meta">{meta}</span>
      </span>
      <span className="palette__tag" data-kind={busy ? 'sending' : 'instant'}>
        {busy ? 'Envoi…' : reading ? 'Ouvrir' : 'Lancer'}
        {busy ? null : reading ? <ArrowIcon /> : <PlayIcon />}
      </span>
    </Command.Item>
  );
}

function GroupHeading({ label, count }: { label: string; count: number }) {
  return (
    <span className="palette__heading">
      {label}
      <span className="palette__count num">{count}</span>
    </span>
  );
}

/** Surbrillance de l'élément choisi : un seul bloc qui glisse d'un élément à l'autre (instantané sous mouvement réduit). */
function Cursor({ active, slide }: { active: boolean; slide: number }) {
  if (!active) return null;
  return (
    <motion.span
      layoutId="palette-cursor"
      className="palette__cursor"
      aria-hidden="true"
      transition={{ duration: slide, ease: [0.16, 1, 0.3, 1] }}
    />
  );
}

/**
 * Palette Ctrl+K / Cmd+K, sur n'importe quel écran. Toujours montée, et les actions restent chargées : une
 * Entrée tapée aussitôt après l'ouverture doit trouver la liste prête (une lecture à l'ouverture l'avalait).
 * Son contenu n'est monté que pendant l'ouverture, il repart donc de zéro à chaque ouverture.
 */
export function CommandPalette() {
  const open = usePaletteOpen();
  const { data, error } = useActions();
  // Les sujets ne se lisent que palette ouverte : rien ne les attend à l'ouverture, le groupe arrive avec la liste.
  const subjectsPoll = useSubjects(open);
  const subjects = useMemo(() => subjectsPoll.data?.items ?? [], [subjectsPoll.data]);
  // Comme les sujets : lue palette ouverte seulement ; `available: false` ou pas encore lue = ni commande ni ligne.
  const todoPoll = useTodo(open);
  const todo = todoPoll.data?.available ? todoPoll.data : null;
  const backRef = useRef<(() => boolean) | null>(null);
  const route = useRoute();
  const currentSubject = usePaletteSubject(open, route.name === 'subject' ? route.id : null);
  const actionsLoading = open && data === null && !error;
  // Ni déclencheur cloud ni action qui reçoit des questions (#30) : celle-ci ne part que par « Envoyer à… ».
  const actions = useMemo(() => (data?.items ?? []).filter(isLaunchable), [data]);
  /** Faux après une navigation : le focus va alors au titre de l'écran atteint, pas à l'élément d'origine. */
  const restoreFocus = useRef(true);

  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent): void => {
      if (event.isComposing) return;
      if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'k') {
        // Edge et Chrome y placent la barre d'adresse.
        event.preventDefault();
        // Un envoi en cours garde la palette ouverte : Ctrl+K ne la ferme pas avant la réponse.
        if (!event.repeat && inFlight.size === 0) togglePalette();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (open) restoreFocus.current = true;
  }, [open]);

  const go = (path: string): void => {
    if (path !== location.pathname + location.search) {
      restoreFocus.current = false;
      requestTitleFocus();
    }
    closePalette();
    navigate(path);
  };

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (next) openPalette();
        else if (inFlight.size === 0) closePalette();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="palette__scrim" />
        <Dialog.Content
          className="palette"
          onEscapeKeyDown={(event) => {
            // Échap dans le choix du parcours revient à la liste ; la palette ne se ferme qu'à l'Échap suivant.
            if (inFlight.size > 0 || backRef.current?.()) event.preventDefault();
          }}
          onInteractOutside={(event) => {
            if (inFlight.size > 0) event.preventDefault();
          }}
          onCloseAutoFocus={(event) => {
            // Sans déclencheur, Radix ne rend le focus à personne : on le fait ici, sauf après une navigation.
            event.preventDefault();
            if (restoreFocus.current) restoreOriginFocus();
          }}
        >
          <Dialog.Title className="visually-hidden">Palette de commandes</Dialog.Title>
          <Dialog.Description className="visually-hidden">
            Saisir pour lancer une action, ouvrir un sujet, régler le son ou les bulles, ou ouvrir un compte rendu par son titre ou son identifiant. Flèches pour
            choisir, Entrée pour valider, Échap pour fermer.
          </Dialog.Description>
          <PaletteBody
            actions={actions}
            actionsLoading={actionsLoading}
            go={go}
            registryBroken={actions.length === 0 && (data?.registryErrors?.length ?? 0) > 0}
            subjects={subjects}
            subjectsLoading={open && subjectsPoll.data === null && !subjectsPoll.error}
            todo={todo}
            backRef={backRef}
            currentSubject={currentSubject}
            onCreateSubject={() => {
              // Le dialogue prend le focus à son ouverture : la palette ne le rend pas à l'élément d'origine.
              restoreFocus.current = false;
              closePalette();
              openCreateSubject();
            }}
          />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
