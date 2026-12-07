// Gestes d'une étape de la frise (#39, ADR-0032) : lancement direct confirmé, formulaire prérempli, Rejouer, Continuer…,
// marques. Les appels sont ceux des écrans existants (`POST /api/runs`, `POST /api/runs/:id/replay`, routes de marque) ;
// la décision de ce que dit un refus est dans `subjectModel.ts` (`describeStepFailure`), testée sans DOM.
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { ApiError, launchRun, markStep, replayRun, unmarkStep } from '../api.ts';
import type { MarkState, NextItem, SubjectDetail, TimelineStep } from '../api.ts';
import { actionPath, navigate, requestTitleFocus, runPath } from '../routes.ts';
import { describeStepFailure, launchParamLines, launchQuestion, primaryAction, rulingRunId, stepGestures } from '../subjectModel.ts';
import type { StepFailure, StepGesture } from '../subjectModel.ts';
import { Spinner } from './Icons.tsx';
import { Link } from './Link.tsx';

type Subject = SubjectDetail['subject'];

/** Ouvre le formulaire de l'action, sujet présélectionné : les paramètres arrivent préremplis, rien ne part sans « Lancer ». */
export const launchPath = (actionId: string, subjectId: string): string => `${actionPath(actionId)}?sujet=${encodeURIComponent(subjectId)}`;

/** Le CR du run, zone Continuer ouverte (`#continuer`, honoré par l'écran du run). */
export const continuePath = (runId: string): string => `${runPath(runId)}#continuer`;

// ---------- Pictogrammes (repère 24×24, trait de `.icon`) ----------

const ICONS = {
  bolt: <path d="M13 3L5 13.5h6L10 21l8-10.5h-6z" />,
  loop: <path d="M20 12a8 8 0 1 1-2.4-5.7M20 4v4.5h-4.5" />,
  replay: (
    <>
      <path d="M4 12a8 8 0 1 0 2.6-5.9" />
      <path d="M4 4v5h5" />
      <path d="M10.5 9.2l4.3 2.8-4.3 2.8z" />
    </>
  ),
  cont: (
    <>
      <path d="M4 5h16v10H10l-4 4v-4H4z" />
      <path d="M10 10h6M13.5 7.5L16 10l-2.5 2.5" />
    </>
  ),
  form: (
    <>
      <path d="M5 3h10l4 4v14H5z" />
      <path d="M8.5 11h7M8.5 15h7M8.5 7h3" />
    </>
  ),
  check: (
    <>
      <path d="M12 3l9 9-9 9-9-9z" />
      <path d="M8.6 12.2l2.4 2.4 4.4-4.8" />
    </>
  ),
  slash: (
    <>
      <path d="M12 3l9 9-9 9-9-9z" strokeDasharray="3 2.6" />
      <path d="M8.5 15.5l7-7" />
    </>
  ),
  undo: (
    <>
      <path d="M9 14L4 9l5-5" />
      <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
    </>
  ),
  more: (
    <>
      <circle cx="5.5" cy="12" r="1.3" fill="currentColor" />
      <circle cx="12" cy="12" r="1.3" fill="currentColor" />
      <circle cx="18.5" cy="12" r="1.3" fill="currentColor" />
    </>
  ),
  chevR: <path d="M9 5l7 7-7 7" />,
  chevL: <path d="M15 5l-7 7 7 7" />,
  doc: (
    <>
      <path d="M6 3h8l4 4v14H6z" />
      <path d="M9 12h6M9 16h6" />
    </>
  ),
  send: (
    <>
      <path d="M4 12l16-8-6 16-2.5-6.5z" />
      <path d="M11.5 13.5L20 4" />
    </>
  ),
  pin: (
    <>
      <path d="M12 21s-6-5.6-6-11a6 6 0 0 1 12 0c0 5.4-6 11-6 11z" />
      <circle cx="12" cy="10" r="2.2" />
    </>
  ),
  hand: <path d="M8 12V5.5a1.5 1.5 0 0 1 3 0V11M11 10V4.5a1.5 1.5 0 0 1 3 0V11M14 10.5V6a1.5 1.5 0 0 1 3 0v7c0 4-2.5 7-6 7-2.5 0-4-1.2-5.5-3.5L3.8 13a1.5 1.5 0 0 1 2.5-1.6L8 13.5" />,
  play: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M10.2 8.6l4.8 3.4-4.8 3.4z" fill="currentColor" />
    </>
  ),
} as const;

export type IconName = keyof typeof ICONS;

export function Icon({ name, className = 'icon' }: { name: IconName; className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      {ICONS[name]}
    </svg>
  );
}

// ---------- Appels et refus ----------

interface Failure extends StepFailure {
  /** Étape visée, pour l'adresse du formulaire. */
  actionId: string | null;
}

/** Zone d'annonce : le bloc « Étape suivante » ou le panneau de détail, selon d'où est parti le geste. */
export type AnnounceZone = 'nx' | 'detail';

/** Ce que partagent tous les gestes d'une page de sujet : un seul geste en vol (état visible de tous), l'issue des marques. */
export interface ActsShared {
  lock: { current: boolean };
  /** Un geste est en vol : tous les gestes de la page sont désactivés. */
  busy: boolean;
  setBusy: (busy: boolean) => void;
  /** Issue de la dernière marque, avec la zone où l'afficher ; null une fois effacée. */
  message: { zone: AnnounceZone; text: string } | null;
  /** Dit l'issue d'une marque dans la zone stable du geste et rend le focus à `focusId`, que le rechargement ne démonte pas. */
  announce: (text: string, zone: AnnounceZone, focusId: string) => void;
  clear: () => void;
}

/** Verrou, état occupé et message partagés, à poser au-dessus des composants qu'un rechargement peut remonter. */
export function useActsShared(): { shared: ActsShared } {
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<ActsShared['message']>(null);
  const clear = useCallback(() => setMessage(null), []);
  const announce = useCallback((text: string, zone: AnnounceZone, focusId: string) => {
    setMessage({ zone, text });
    requestAnimationFrame(() => document.getElementById(focusId)?.focus({ preventScroll: true }));
  }, []);
  return { shared: { lock, busy, setBusy, message, announce, clear } };
}

/**
 * Les gestes qui écrivent ou lancent : un seul à la fois, refus gardé pour l'affichage. Un lancement ou un Rejouer réussi
 * ouvre le nouveau run ; une marque relit la page.
 */
function useStepActs(subject: Subject, step: TimelineStep | undefined, reload: () => void, shared: ActsShared, focusId: string) {
  const [busy, setBusy] = useState<string | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const zone: AnnounceZone = focusId === 'nx-title' ? 'nx' : 'detail';
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const guard = async (key: string, context: 'launch' | 'replay' | 'mark', work: () => Promise<void>): Promise<void> => {
    if (shared.lock.current) return;
    shared.lock.current = true;
    shared.setBusy(true);
    shared.clear();
    setBusy(key);
    setFailure(null);
    try {
      await work();
    } catch (err) {
      if (mounted.current) {
        const like = err instanceof ApiError ? err : { status: 0, message: err instanceof Error ? err.message : String(err) };
        setFailure({ ...describeStepFailure(like, context), actionId: step?.action?.id ?? null });
      }
    } finally {
      shared.lock.current = false;
      shared.setBusy(false);
      if (mounted.current) setBusy(null);
    }
  };

  const open = (runId: string): void => {
    requestTitleFocus();
    navigate(runPath(runId));
  };

  return {
    busy,
    /** Un geste est en vol sur la page (celui-ci ou un autre) : les boutons sont désactivés. */
    locked: shared.busy || busy !== null,
    failure,
    clear: () => setFailure(null),
    launch: (params: Record<string, string>) =>
      guard('launch', 'launch', async () => {
        if (!step?.action) return;
        const { id } = await launchRun({ actionId: step.action.id, params, subjectId: subject.id });
        if (mounted.current) open(id);
      }),
    replay: (runId: string) =>
      guard('replay', 'replay', async () => {
        const { id } = await replayRun(runId);
        if (mounted.current) open(id);
      }),
    mark: (state: MarkState) =>
      guard(state, 'mark', async () => {
        if (!step) return;
        await markStep(subject.id, step.id, state);
        shared.announce(state === 'fait' ? `${step.label} marquée faite.` : `${step.label} marquée sans objet.`, zone, focusId);
        reload();
      }),
    unmark: () =>
      guard('annuler', 'mark', async () => {
        if (!step) return;
        await unmarkStep(subject.id, step.id);
        shared.announce(`Marque de ${step.label} retirée.`, zone, focusId);
        reload();
      }),
  };
}

/** Refus affiché sous les gestes : le texte, le run en cours (doublon) et le formulaire prérempli (paramètres refusés). */
function FailureNote({ failure, subject }: { failure: Failure; subject: Subject }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, [failure]);
  return (
    <div className="tl-fail" role="alert" tabIndex={-1} ref={ref}>
      <p>{failure.message}</p>
      {failure.runId || (failure.form && failure.actionId) ? (
        <p className="tl-fail__links">
          {failure.runId ? <Link to={runPath(failure.runId)}>Ouvrir le run en cours</Link> : null}
          {failure.form && failure.actionId ? <Link to={launchPath(failure.actionId, subject.id)}>Ouvrir le formulaire prérempli</Link> : null}
        </p>
      ) : null}
    </div>
  );
}

// ---------- Bloc « Étape suivante » : le geste principal ----------

interface NextPrimaryProps {
  subject: Subject;
  step: TimelineStep;
  item: NextItem;
  reload: () => void;
  shared: ActsShared;
  /** L'action déclare `contexte_sujet` et le sujet a des pièces : le geste de lancement ouvre le formulaire, où elles se choisissent (ADR-0045). */
  opensForm?: boolean;
  /** Propositions secondaires (autres étapes, retours) : à la suite des gestes, masquées pendant la confirmation. */
  children?: ReactNode;
}

/**
 * Geste principal de l'étape proposée (D70). Lancement direct : le bouton demande une confirmation d'une ligne
 * (« Lancer <étape> sur <clé> ? », Lancer / Annuler) avant d'appeler `POST /api/runs`, « Lancer… avec le formulaire »
 * restant à côté. Le serveur et le CLI refont tous les contrôles.
 */
export function NextPrimary({ subject, step, item, reload, shared, opensForm = false, children }: NextPrimaryProps) {
  const uid = useId();
  const acts = useStepActs(subject, step, reload, shared, 'nx-title');
  const [confirming, setConfirming] = useState(false);
  const goRef = useRef<HTMLButtonElement>(null);
  const yesRef = useRef<HTMLButtonElement>(null);
  const action = primaryAction(step, item.gesture);
  const formHref = step.action ? launchPath(step.action.id, subject.id) : null;
  const confirmId = `${uid}-confirm`;

  // Le bouton principal n'est pas monté pendant la confirmation : le focus lui revient après le rendu qui le remonte.
  const backToGo = useRef(false);
  useEffect(() => {
    if (confirming) yesRef.current?.focus();
    else if (backToGo.current) {
      backToGo.current = false;
      goRef.current?.focus();
    }
  }, [confirming]);

  const cancel = (): void => {
    backToGo.current = true;
    setConfirming(false);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'Escape' && !acts.locked) {
      event.stopPropagation();
      cancel();
    }
  };

  let primary: ReactNode = null;
  let secondary: ReactNode = null;
  let hint: ReactNode = null;
  switch (action.kind) {
    case 'launch':
      primary = (
        <button
          ref={goRef}
          type="button"
          className="btn btn--primary"
          aria-expanded={confirming}
          aria-controls={confirmId}
          aria-disabled={acts.locked ? 'true' : undefined}
          onClick={() => {
            if (acts.locked) return;
            shared.clear();
            // Pièces à proposer : rien ne part sans les avoir vues, le formulaire de lancement s'ouvre au lieu de la confirmation.
            if (opensForm && formHref) {
              navigate(formHref);
              return;
            }
            setConfirming(true);
          }}
        >
          <Icon name="bolt" />
          {opensForm ? `Lancer… ${step.label}` : `Lancer ${step.label}`}
        </button>
      );
      if (opensForm) hint = <p className="nx__hint">Ce sujet a des pièces jointes : le formulaire s’ouvre pour les choisir ; rien ne part sans « Lancer ».</p>;
      secondary = formHref && !opensForm ? (
        <Link to={formHref} className="btn btn--quiet">
          <Icon name="form" />
          Lancer… avec le formulaire
        </Link>
      ) : null;
      break;
    case 'form':
      primary = formHref ? (
        <Link to={formHref} className="btn btn--primary">
          <Icon name="form" />
          Lancer… {step.label}
        </Link>
      ) : null;
      hint =
        action.missing.length > 0 ? (
          <p className="nx__hint">
            À saisir dans le formulaire : <span className="mono">{action.missing.join(', ')}</span>.
          </p>
        ) : (
          <p className="nx__hint">Ouvre le formulaire de <span className="mono">{step.action?.id}</span>, prérempli depuis le sujet ; rien ne part sans « Lancer ».</p>
        );
      break;
    case 'resume':
      primary =
        action.replayRunId !== null ? (
          <button
            type="button"
            className="btn btn--primary"
            aria-busy={acts.busy === 'replay' ? 'true' : undefined}
            aria-disabled={acts.locked ? 'true' : undefined}
            onClick={() => void acts.replay(action.replayRunId!)}
          >
            {acts.busy === 'replay' ? <Spinner /> : <Icon name="replay" />}
            {acts.busy === 'replay' ? 'Relance…' : `Rejouer ${step.label}`}
          </button>
        ) : formHref ? (
          <Link to={formHref} className="btn btn--primary">
            <Icon name="form" />
            Lancer… {step.label}
          </Link>
        ) : null;
      secondary = action.continueRunId !== null ? (
        <Link to={continuePath(action.continueRunId)} className="btn btn--quiet">
          <Icon name="cont" />
          Continuer…
        </Link>
      ) : null;
      break;
    case 'mark':
      primary = (
        <button
          type="button"
          className="btn btn--primary"
          aria-busy={acts.busy === 'fait' ? 'true' : undefined}
          aria-disabled={acts.locked ? 'true' : undefined}
          onClick={() => void acts.mark('fait')}
        >
          {acts.busy === 'fait' ? <Spinner /> : <Icon name="check" />}
          Marquer {step.label} fait
        </button>
      );
      secondary = (
        <button
          type="button"
          className="btn btn--quiet"
          aria-busy={acts.busy === 'sans-objet' ? 'true' : undefined}
          aria-disabled={acts.locked ? 'true' : undefined}
          onClick={() => void acts.mark('sans-objet')}
        >
          {acts.busy === 'sans-objet' ? <Spinner /> : <Icon name="slash" />}
          Sans objet
        </button>
      );
      break;
    case 'origin':
      primary = (
        <Link to={runPath(action.runId)} className="btn btn--primary">
          <Icon name="send" />
          Envoyer à… depuis le run d’origine
        </Link>
      );
      hint = <p className="nx__hint">Cette étape ne se lance pas d’ici : elle part d’« Envoyer à… » sur le run qui porte les questions.</p>;
      break;
    case 'wait':
      primary = (
        <Link to={runPath(action.runId)} className="btn btn--primary">
          <Icon name="play" />
          Suivre le run
        </Link>
      );
      break;
    case 'none':
      break;
  }

  if (confirming && action.kind === 'launch') {
    return (
      <>
        <div className="nx__confirm" id={confirmId} role="group" aria-label="Confirmer le lancement" onKeyDown={onKeyDown}>
          <p className="nx__q">{launchQuestion(step.label, subject)}</p>
          <button
            ref={yesRef}
            type="button"
            className="btn btn--primary btn--sm"
            aria-busy={acts.busy === 'launch' ? 'true' : undefined}
            aria-disabled={acts.locked ? 'true' : undefined}
            onClick={() => void acts.launch(action.params)}
          >
            {acts.busy === 'launch' ? <Spinner /> : <Icon name="bolt" />}
            {acts.busy === 'launch' ? 'Lancement…' : 'Lancer'}
          </button>
          <button type="button" className="btn btn--sm" aria-disabled={acts.locked ? 'true' : undefined} onClick={() => !acts.locked && cancel()}>
            Annuler
          </button>
        </div>
        <ul className="nx__params mono" aria-label="Valeurs envoyées">
          {launchParamLines(action.params).map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        <p className="nx__hint">
          Action <span className="mono">{step.action?.id}</span>, valeurs du sujet : revalidées comme une saisie par le serveur.
        </p>
        {acts.failure ? <FailureNote failure={acts.failure} subject={subject} /> : null}
      </>
    );
  }

  return (
    <>
      <div className="nx__acts">
        {primary}
        {secondary}
        {children}
      </div>
      {hint}
      {acts.locked ? <p className="nx__hint">Un geste est en cours : les autres reprennent à sa fin.</p> : null}
      {acts.failure ? <FailureNote failure={acts.failure} subject={subject} /> : null}
    </>
  );
}

// ---------- Détail d'une étape : deux gestes visibles, le reste dans « Autres gestes » ----------

const GESTURE_TEXT: Record<StepGesture, { label: string; icon: IconName; hint: string }> = {
  rejouer: { label: 'Rejouer', icon: 'replay', hint: 'relance tout de suite, mêmes valeurs, sujet hérité' },
  continuer: { label: 'Continuer…', icon: 'cont', hint: 'ouvre le CR du dernier run, zone Continuer ouverte' },
  lancer: { label: 'Lancer…', icon: 'form', hint: 'formulaire prérempli depuis le sujet' },
  fait: { label: 'Marquer fait', icon: 'check', hint: 'travail fait hors d’iZy OS ; marque datée' },
  'sans-objet': { label: 'Sans objet', icon: 'slash', hint: 'étape inutile pour ce sujet ; marque datée' },
  annuler: { label: 'Annuler la marque', icon: 'undo', hint: 'retire la marque ; l’état revient aux runs' },
  suivre: { label: 'Suivre le run', icon: 'play', hint: 'écran du run en direct' },
};

interface GestureBarProps {
  subject: Subject;
  step: TimelineStep;
  closed: boolean;
  reload: () => void;
  shared: ActsShared;
  /** Le premier geste visible prend l'accent (l'étape est la suivante). */
  emphasize?: boolean;
}

export function StepGestureBar({ subject, step, closed, reload, shared, emphasize = false }: GestureBarProps) {
  const uid = useId();
  const acts = useStepActs(subject, step, reload, shared, 'subj-detail');
  const { shown, menu } = stepGestures(step, closed);
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = `${uid}-menu`;

  useEffect(() => {
    if (!open) return undefined;
    menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const onDown = (event: MouseEvent): void => {
      if (wrap.current && event.target instanceof Node && !wrap.current.contains(event.target)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  if (shown.length === 0 && menu.length === 0) return null;

  const rulingId = rulingRunId(step);
  const href = (gesture: StepGesture): string | null => {
    if (gesture === 'lancer') return step.action ? launchPath(step.action.id, subject.id) : null;
    if (gesture === 'continuer') {
      const runId = rulingId ?? step.replay?.runId ?? null;
      return runId ? continuePath(runId) : null;
    }
    if (gesture === 'suivre') return rulingId ? runPath(rulingId) : null;
    return null;
  };
  const press = (gesture: StepGesture): void => {
    setOpen(false);
    toggle.current?.focus({ preventScroll: true });
    if (gesture === 'rejouer' && step.replay) void acts.replay(step.replay.runId);
    else if (gesture === 'fait' || gesture === 'sans-objet') void acts.mark(gesture);
    else if (gesture === 'annuler') void acts.unmark();
  };
  const disabled = acts.locked ? 'true' : undefined;

  const button = (gesture: StepGesture, index: number): ReactNode => {
    const text = GESTURE_TEXT[gesture];
    const className = index === 0 && emphasize ? 'btn btn--sm btn-soft' : 'btn btn--sm';
    const target = href(gesture);
    if (target) {
      return (
        <Link key={gesture} to={target} className={className}>
          <Icon name={text.icon} />
          {text.label}
        </Link>
      );
    }
    const busyHere = acts.busy === gesture || (gesture === 'rejouer' && acts.busy === 'replay');
    return (
      <button key={gesture} type="button" className={className} aria-disabled={disabled} aria-busy={busyHere ? 'true' : undefined} onClick={() => !acts.locked && press(gesture)}>
        {busyHere ? <Spinner /> : <Icon name={text.icon} />}
        {text.label}
      </button>
    );
  };

  const onMenuKey = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      setOpen(false);
      toggle.current?.focus();
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp' && event.key !== 'Home' && event.key !== 'End') return;
    event.preventDefault();
    const items = [...(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    const current = items.indexOf(document.activeElement as HTMLElement);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (current + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
    items[next]?.focus();
  };

  return (
    <div
      className="tl-ge"
      ref={wrap}
      onBlur={(event) => {
        if (open && !(event.relatedTarget instanceof Node && wrap.current?.contains(event.relatedTarget))) setOpen(false);
      }}
    >
      {shown.map(button)}
      {menu.length > 0 ? (
        <>
          <button
            ref={toggle}
            type="button"
            className="btn btn--sm btn--icon"
            aria-haspopup="menu"
            aria-expanded={open}
            aria-controls={menuId}
            aria-label={`Autres gestes pour ${step.label}`}
            title="Autres gestes"
            onClick={() => setOpen((value) => !value)}
          >
            <Icon name="more" />
          </button>
          <div className="tl-menu" id={menuId} role="menu" hidden={!open} ref={menuRef} onKeyDown={onMenuKey}>
            {menu.map((gesture) => {
              const text = GESTURE_TEXT[gesture];
              const target = href(gesture);
              const inner = (
                <>
                  <Icon name={text.icon} />
                  <span>{text.label}</span>
                  <small>{text.hint}</small>
                </>
              );
              return target ? (
                <Link key={gesture} to={target} className="tl-menu__item" role="menuitem" tabIndex={-1}>
                  {inner}
                </Link>
              ) : (
                <button key={gesture} type="button" className="tl-menu__item" role="menuitem" tabIndex={-1} aria-disabled={acts.locked ? 'true' : undefined} onClick={() => !acts.locked && press(gesture)}>
                  {inner}
                </button>
              );
            })}
          </div>
        </>
      ) : null}
      {acts.locked ? <p className="tl-ge__note">Un geste est en cours : les autres reprennent à sa fin.</p> : null}
      {acts.failure ? <FailureNote failure={acts.failure} subject={subject} /> : null}
    </div>
  );
}
