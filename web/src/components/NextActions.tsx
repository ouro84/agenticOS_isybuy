import { useEffect, useId, useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent, ReactElement } from 'react';
import { ApiError, continueRun, replayRun } from '../api.ts';
import type { RunDetail } from '../api.ts';
import type { ReadControl } from '../hooks.ts';
import { sendAvailability } from '../questions.ts';
import { actionPath, navigate, requestTitleFocus, runPath, runsPath } from '../routes.ts';
import { answerableHere, pendingProposals, primaryGesture, replayable } from '../runDetailModel.ts';
import type { PrimaryGesture } from '../runDetailModel.ts';
import { ContinueIcon, ReplayIcon, Spinner } from './Icons.tsx';
import { Link } from './Link.tsx';
import { RunChatIcon, RunCheckIcon, RunFlagIcon } from './RunIcons.tsx';
import { SendIcon, SendPanel } from './SendQuestions.tsx';

/** Consigne d'une suite : 64 Ko UTF-8 au plus, comme le CLI (ADR-0012). */
const MAX_PROMPT_BYTES = 64 * 1024;

interface Failure {
  message: string;
  /** Run en cours qui bloque (doublon). */
  runId: string | null;
  /** Rejouer refusé sur ses paramètres : le formulaire prérempli permet de corriger. */
  formFor: string | null;
}

function describe(err: unknown, context: 'replay' | 'continue', run: RunDetail): Failure {
  if (!(err instanceof ApiError)) return { message: err instanceof Error ? err.message : String(err), runId: null, formFor: null };
  if (err.status === 409 && err.runId) {
    const message = context === 'continue' ? 'Une suite de ce run tourne déjà.' : 'Un run identique tourne déjà.';
    return { message, runId: err.runId, formFor: null };
  }
  if (err.status === 409 && err.reason) return { message: `${context === 'continue' ? 'Continuer' : 'Rejouer'} impossible : ${err.reason}.`, runId: null, formFor: null };
  if (context === 'replay' && err.status === 400) {
    return { message: `Paramètres refusés : ${err.message}`, runId: null, formFor: run.actionId };
  }
  return { message: err.message, runId: null, formFor: null };
}

/**
 * Amène le clavier et l'œil sur une zone de la page (propositions, questions) : la zone défile en haut, le focus va à son
 * titre focalisable s'il en a un, sinon à la zone elle-même.
 */
export function focusZone(id: string): void {
  const zone = document.getElementById(id);
  if (!zone) return;
  const heading = zone.matches('h2, h3, h4') ? zone : zone.querySelector<HTMLElement>('h2[tabindex], h3[tabindex], h4[tabindex]');
  zone.scrollIntoView({ block: 'start' });
  (heading ?? zone).focus({ preventScroll: true });
}

/** Libellé et pictogramme du bouton principal. */
function primaryFace(gesture: PrimaryGesture): { label: string; icon: ReactElement } {
  switch (gesture.kind) {
    case 'validate':
      return { label: `Valider les propositions (${gesture.count})`, icon: <RunCheckIcon /> };
    case 'answer':
      return { label: 'Répondre', icon: <RunChatIcon /> };
    case 'replay':
      return { label: 'Rejouer', icon: <ReplayIcon /> };
    case 'read':
      return { label: 'Marquer lu', icon: <RunCheckIcon /> };
    case 'done':
      return { label: 'Terminé', icon: <RunFlagIcon /> };
  }
}

/**
 * Barre de gestes d'un run fini (ADR-0012, épurée au #131). Le bouton principal suit le statut (`primaryGesture`) :
 * « Valider les propositions (n) » mène aux propositions, « Répondre » aux questions, « Rejouer » relance le run (même
 * action, mêmes valeurs, registre actuel), « Marquer lu » pose la lecture, « Terminé » revient à la liste des runs.
 * Rejouer reste en geste secondaire sinon, avec « Continuer » (reprend la session claude du run avec une consigne) et
 * « Envoyer à… ». Continuer déplie une zone de consigne sur place, sans modale ; indisponible, il dit pourquoi. Un 202
 * ouvre le nouveau run en direct. `defaultComposing` : zone Continuer ouverte d'emblée si Continuer est disponible (lien
 * `#continuer` de la frise d'un sujet).
 */
export function NextActions({ run, reload, read, defaultComposing = false }: { run: RunDetail; reload: () => void; read: ReadControl; defaultComposing?: boolean }) {
  const uid = useId();
  const [composing, setComposing] = useState(defaultComposing && run.continuable?.ok === true);
  const [sending, setSending] = useState(false);
  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState<'replay' | 'continue' | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const continueButton = useRef<HTMLButtonElement>(null);
  const sendButton = useRef<HTMLButtonElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const alertRef = useRef<HTMLDivElement>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (composing) area.current?.focus();
  }, [composing]);

  useEffect(() => {
    if (failure) alertRef.current?.focus();
  }, [failure]);

  const send = sendAvailability(run);
  const sendKind = send.kind;
  // L'envoi devenu indisponible (verrou posé, questions traitées) ferme son panneau : il ne rouvre pas tout seul au retour.
  useEffect(() => {
    if (sendKind !== 'ready') setSending(false);
  }, [sendKind]);

  if (run.status === 'EN_COURS') return null;
  // Une cible d'envoi de questions (#30) se relance par « Envoyer à… » depuis son run d'origine, pas par Rejouer.
  const isTarget = run.target != null;
  const canReplay = replayable(run);
  const continuable = run.continuable ?? null;
  const primary = primaryGesture({
    status: run.status,
    pendingProposals: pendingProposals(run),
    answerable: answerableHere(run),
    canReplay,
    unread: read.markable && read.readAt === null,
  });
  const face = primaryFace(primary);
  // Rejouer indisponible ne se dit que là où on l'attendait : bouton principal d'un run en panne, ou geste secondaire.
  const replayReason = !canReplay && primary.kind !== 'validate' && primary.kind !== 'answer';

  const interrupted = run.status === 'ARRETE' || run.status === 'TIMEOUT';
  const tooLong = new TextEncoder().encode(prompt).length > MAX_PROMPT_BYTES;
  const empty = prompt.trim() === '';

  const open = (target: string): void => {
    requestTitleFocus();
    navigate(runPath(target));
  };

  const replay = async (): Promise<void> => {
    if (busy) return;
    setBusy('replay');
    setFailure(null);
    try {
      const { id } = await replayRun(run.id);
      if (mounted.current) open(id);
    } catch (err) {
      if (!mounted.current) return;
      setBusy(null);
      setFailure(describe(err, 'replay', run));
    }
  };

  const submit = async (event?: FormEvent): Promise<void> => {
    event?.preventDefault();
    if (busy || empty || tooLong) return;
    setBusy('continue');
    setFailure(null);
    try {
      const { id } = await continueRun(run.id, prompt);
      if (mounted.current) open(id);
    } catch (err) {
      if (!mounted.current) return;
      setBusy(null);
      const next = describe(err, 'continue', run);
      setFailure(next);
      // Précondition refusée par le serveur : `continuable` se relit (session expirée entre-temps, etc.).
      if (err instanceof ApiError && err.status === 409 && !err.runId) reload();
    }
  };

  const close = (): void => {
    setComposing(false);
    setFailure(null);
    continueButton.current?.focus();
  };

  const closeSend = (): void => {
    setSending(false);
    sendButton.current?.focus();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLFormElement>): void => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !event.nativeEvent.isComposing) {
      event.preventDefault();
      if (!event.repeat) void submit();
    } else if (event.key === 'Escape' && !busy) {
      event.stopPropagation();
      close();
    }
  };

  const blocked = continuable !== null && !continuable.ok ? continuable.reason : null;
  const trimEnd = (text: string): string => text.replace(/[.\s]+$/u, '');
  const continueReason = continuable === null ? 'ce run n’a pas de session à reprendre' : blocked ? trimEnd(blocked) : null;
  const noteId = `${uid}-note`;
  const hintId = `${uid}-hint`;
  const panelId = `${uid}-panel`;
  const sendNoteId = `${uid}-send`;
  const sendPanelId = `${uid}-sendpanel`;
  const sendReady = send.kind === 'ready';

  return (
    <div className="next">
      <div className="next__bar">
        <button
          type="button"
          className="btn btn--primary btn--big next__btn"
          aria-disabled={busy !== null || (primary.kind === 'read' && read.busy) ? 'true' : undefined}
          aria-busy={primary.kind === 'replay' && busy === 'replay' ? 'true' : undefined}
          title={primary.kind === 'done' ? 'Revenir à la liste des runs' : undefined}
          onClick={() => {
            if (busy !== null) return;
            if (primary.kind === 'validate') focusZone('proposals-title');
            else if (primary.kind === 'answer') focusZone('run-ask');
            else if (primary.kind === 'replay') void replay();
            else if (primary.kind === 'read') {
              if (!read.busy) read.read();
            } else navigate(runsPath());
          }}
        >
          {primary.kind === 'replay' && busy === 'replay' ? <Spinner /> : face.icon}
          {primary.kind === 'replay' && busy === 'replay' ? 'Relance…' : face.label}
        </button>
        {primary.kind !== 'replay' && canReplay ? (
          <button
            type="button"
            className="btn btn--big next__btn"
            aria-disabled={busy !== null ? 'true' : undefined}
            aria-busy={busy === 'replay' ? 'true' : undefined}
            onClick={() => void replay()}
          >
            {busy === 'replay' ? <Spinner /> : <ReplayIcon />}
            {busy === 'replay' ? 'Relance…' : 'Rejouer'}
          </button>
        ) : null}
        <button
          ref={continueButton}
          type="button"
          className="btn btn--big next__btn"
          aria-expanded={continuable?.ok ? composing : undefined}
          aria-controls={continuable?.ok ? panelId : undefined}
          aria-describedby={continueReason ? noteId : undefined}
          aria-disabled={continueReason !== null || busy !== null ? 'true' : undefined}
          onClick={() => {
            if (continueReason !== null || busy !== null) return;
            if (composing) close();
            else {
              setSending(false);
              setComposing(true);
            }
          }}
        >
          <ContinueIcon />
          Continuer
        </button>
        {send.kind === 'hidden' ? null : (
          <button
            ref={sendButton}
            type="button"
            className="btn btn--big next__btn"
            aria-expanded={sendReady ? sending : undefined}
            aria-controls={sendReady ? sendPanelId : undefined}
            aria-describedby={send.kind === 'off' ? sendNoteId : undefined}
            aria-disabled={send.kind === 'off' || busy !== null ? 'true' : undefined}
            onClick={() => {
              if (send.kind !== 'ready' || busy !== null) return;
              if (sending) closeSend();
              else {
                setComposing(false);
                setSending(true);
              }
            }}
          >
            <SendIcon />
            {send.kind === 'ready' ? send.label : 'Envoyer à…'}
          </button>
        )}
      </div>
      {replayReason || continueReason || send.kind === 'off' ? (
        <div className="next__reasons">
          {replayReason ? (
            <p className="btn-reason">
              Rejouer est indisponible :{' '}
              {isTarget ? 'une révision se relance par « Envoyer à… » depuis son run d’origine' : 'un déclenchement cloud ne se relance pas d’ici'}.
            </p>
          ) : null}
          {continueReason ? (
            <p className="btn-reason" id={noteId}>
              Continuer est indisponible : {continueReason}.
            </p>
          ) : null}
          {send.kind === 'off' ? (
            <p className="btn-reason" id={sendNoteId}>
              « Envoyer à… » est indisponible : {send.reason}
              {send.runId ? (
                <>
                  {' '}
                  <Link to={runPath(send.runId)}>{send.runId}</Link>
                </>
              ) : null}
              .
            </p>
          ) : null}
        </div>
      ) : null}

      {sending && send.kind === 'ready' ? (
        <SendPanel run={run} availability={send} panelId={sendPanelId} onClose={closeSend} reload={reload} />
      ) : null}

      {composing && continuable?.ok ? (
        <form id={panelId} className="next__panel" noValidate onSubmit={(event) => void submit(event)} onKeyDown={onKeyDown} aria-busy={busy === 'continue'}>
          <label className="next__label" htmlFor={`${uid}-prompt`}>
            Consigne de la suite
          </label>
          {interrupted ? (
            <p className="next__warn">
              Ce run a été {run.status === 'ARRETE' ? 'arrêté' : 'coupé par son délai'} avant sa fin : son travail a pu être fait en
              partie. iZy OS le signale à l’agent en tête de consigne.
            </p>
          ) : null}
          <textarea
            ref={area}
            id={`${uid}-prompt`}
            className="input input--area"
            rows={5}
            value={prompt}
            disabled={busy === 'continue'}
            aria-invalid={tooLong ? true : undefined}
            aria-describedby={hintId}
            spellCheck
            onChange={(event) => setPrompt(event.target.value)}
          />
          <div className="next__actions">
            <p className="next__hint" id={hintId}>
              {tooLong
                ? 'Consigne trop longue : 64 Ko au plus.'
                : 'La suite reprend la session de ce run, avec les mêmes droits, sans un outil de plus. Ctrl+Entrée pour envoyer.'}
            </p>
            <button type="button" className="btn btn--ghost" disabled={busy === 'continue'} onClick={close}>
              Annuler
            </button>
            <button type="submit" className="btn btn--primary" aria-disabled={busy === 'continue' || empty || tooLong ? 'true' : undefined}>
              {busy === 'continue' ? <Spinner /> : <ContinueIcon />}
              {busy === 'continue' ? 'Envoi…' : 'Lancer la suite'}
            </button>
          </div>
        </form>
      ) : null}

      <div className="next__alert" role="alert" tabIndex={-1} ref={alertRef}>
        {failure ? (
          <>
            <span>{failure.message}</span>
            {failure.runId ? (
              <Link to={runPath(failure.runId)} className="next__alertlink">
                Voir le run en cours
              </Link>
            ) : null}
            {failure.formFor ? (
              <Link to={`${actionPath(failure.formFor)}?from=${encodeURIComponent(run.id)}`} className="next__alertlink">
                Ouvrir le formulaire
              </Link>
            ) : null}
          </>
        ) : null}
      </div>
    </div>
  );
}
