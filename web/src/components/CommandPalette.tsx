import * as Dialog from '@radix-ui/react-dialog';
import { Command } from 'cmdk';
import { motion } from 'motion/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import { fetchRuns, launchRun } from '../api.ts';
import type { ActionSummary, RunSummary } from '../api.ts';
import { formatDate, motionSeconds, plural } from '../format.ts';
import { useActions } from '../hooks.ts';
import { describeLaunchError, failureRunLabel } from '../launch.ts';
import type { LaunchFailure } from '../launch.ts';
import { closePalette, openPalette, restoreOriginFocus, shortcutHint, togglePalette, usePaletteOpen } from '../palette.ts';
import { actionPath, actionsPath, navigate, requestTitleFocus, runPath } from '../routes.ts';
import { normalizeText } from '../text.ts';
import { ArrowIcon, PlayIcon, ReportIcon, SearchIcon, Spinner } from './Icons.tsx';
import { StatusBadge } from './StatusBadge.tsx';

/** Frappe → requête : une pause de 150 ms avant d'interroger le serveur. */
export const PALETTE_DEBOUNCE_MS = 150;
const MIN_QUERY = 2;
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
  message: 'Attends sa réponse avant d’en lancer un autre.',
  runId: null,
};

const needsForm = (action: ActionSummary): boolean => action.params.some((param) => param.required);

/** Le groupe « Lancer » se filtre ici : chaque mot tapé doit se trouver dans le libellé, l'id ou le fournisseur, sans accents ni casse. */
function matchActions(actions: ActionSummary[], query: string): ActionSummary[] {
  const terms = normalizeText(query).split(/\s+/).filter(Boolean);
  if (terms.length === 0) return actions;
  return actions.filter((action) => {
    const haystack = normalizeText(`${action.label} ${action.id} ${action.provider}`);
    return terms.every((term) => haystack.includes(term));
  });
}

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

interface BodyProps {
  actions: ActionSummary[];
  /** Les actions ne sont pas encore lues : ni « Aucune action » ni liste vide trompeuse en attendant. */
  actionsLoading: boolean;
  /** Ferme la palette et va à `path` ; le focus passe alors au titre de l'écran atteint. */
  go: (path: string) => void;
  /** Aucune action et un registre en erreur : l'état vide renvoie à l'écran des actions. */
  registryBroken?: boolean;
}

function PaletteBody({ actions, actionsLoading, go, registryBroken = false }: BodyProps) {
  const [query, setQuery] = useState('');
  const [value, setValue] = useState('');
  const [sendingId, setSendingId] = useState<string | null>(null);
  // Ouverte pendant qu'un envoi d'une ouverture précédente court encore : on le dit, on ne l'ignore pas.
  const [failure, setFailure] = useState<LaunchFailure | null>(() => (inFlight.size > 0 ? ALREADY_SENDING : null));
  const alive = useRef(true);
  /** Maj+Entrée ouvre le formulaire au lieu de lancer ; lu par `onSelect`, posé au `keydown`. */
  const wantForm = useRef(false);
  const runs = useRunResults(query);
  const slide = useMemo(() => motionSeconds('--motion-fast'), []);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const shown = useMemo(() => matchActions(actions, query), [actions, query]);
  const total = shown.length + runs.items.length;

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
    : runs.loading || actionsLoading
      ? 'Recherche en cours…'
      : `${plural(shown.length, 'action', 'actions')}, ${plural(runs.items.length, 'compte rendu', 'comptes rendus')}`;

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
          aria-label="Lancer une action ou ouvrir un compte rendu"
          placeholder="Lancer une action, ouvrir un CR…"
          value={query}
          maxLength={200}
          autoComplete="off"
          spellCheck={false}
          onValueChange={(next) => {
            setQuery(next);
            setFailure(null);
            // Chaque requête repart de la première ligne affichée : la première action qui correspond, sinon cmdk prend la première ligne.
            const first = matchActions(actions, next)[0];
            if (first) setValue(`action:${first.id}`);
          }}
        />
        <Dialog.Close asChild>
          <button type="button" className="kbd palette__esc" disabled={sendingId !== null} aria-label="Fermer la palette">
            Échap
          </button>
        </Dialog.Close>
      </div>

      <Command.List className="palette__list" aria-busy={runs.loading} onPointerMove={onListPointerMove}>
        <Command.Empty className="palette__empty">
          {runs.loading || actionsLoading ? 'Recherche en cours…' : query.trim() ? `Rien ne correspond à « ${query.trim()} ».` : 'Aucune action, aucun compte rendu.'}
          {registryBroken && !actionsLoading ? (
            <button type="button" className="palette__emptylink" onClick={() => go(actionsPath())}>
              Le registre est en erreur : voir l’écran des actions
            </button>
          ) : null}
        </Command.Empty>

        {shown.length > 0 ? (
          <Command.Group heading={<GroupHeading label="Lancer" count={shown.length} />} className="palette__group">
            {shown.map((action) => {
              const itemValue = `action:${action.id}`;
              const instant = !needsForm(action);
              const sending = sendingId === action.id;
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
                      {action.provider} · <span className="mono">{action.id}</span>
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

        {runs.items.length > 0 || runs.failed ? (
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
  const actionsLoading = open && data === null && !error;
  const actions = useMemo(() => (data?.items ?? []).filter((action) => action.runner !== 'cloud-trigger'), [data]);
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
            if (inFlight.size > 0) event.preventDefault();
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
            Tape pour lancer une action ou ouvrir un compte rendu par son titre ou son identifiant. Flèches pour choisir, Entrée pour valider,
            Échap pour fermer.
          </Dialog.Description>
          <PaletteBody
            actions={actions}
            actionsLoading={actionsLoading}
            go={go}
            registryBroken={actions.length === 0 && (data?.registryErrors?.length ?? 0) > 0}
          />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** Bouton de l'en-tête : ouvre la même palette que le raccourci, et l'annonce. */
export function PaletteButton() {
  const hint = shortcutHint();
  return (
    <button type="button" className="palette-trigger" onClick={openPalette} aria-haspopup="dialog" aria-keyshortcuts="Control+K Meta+K">
      <SearchIcon />
      <span className="palette-trigger__text">Lancer ou chercher</span>
      <span className="palette-trigger__keys" aria-hidden="true">
        {hint.keys.map((key) => (
          <kbd className="kbd" key={key}>
            {key}
          </kbd>
        ))}
      </span>
      <span className="visually-hidden">({hint.label})</span>
    </button>
  );
}
