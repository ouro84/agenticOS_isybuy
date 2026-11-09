import { useEffect, useId, useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent } from 'react';
import { ApiError, continueRun, replayRun } from '../api.ts';
import type { RunDetail } from '../api.ts';
import { actionPath, navigate, requestTitleFocus, runPath } from '../routes.ts';
import { ContinueIcon, ReplayIcon, Spinner } from './Icons.tsx';
import { Link } from './Link.tsx';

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
  if (err.status === 409 && err.reason) return { message: `Continuer impossible : ${err.reason}.`, runId: null, formFor: null };
  if (context === 'replay' && err.status === 400 && !run.legacy) {
    return { message: `Paramètres refusés : ${err.message}`, runId: null, formFor: run.actionId };
  }
  return { message: err.message, runId: null, formFor: null };
}

/**
 * Gestes d'un run fini (ADR-0012) : « Rejouer » (même action, mêmes valeurs, registre actuel) et « Continuer »
 * (reprend la session claude du run avec une consigne). Continuer déplie une zone de consigne sur place, sans modale ;
 * grisé, il dit pourquoi. Un 202 ouvre le nouveau run en direct.
 */
export function NextActions({ run, reload }: { run: RunDetail; reload: () => void }) {
  const uid = useId();
  const [composing, setComposing] = useState(false);
  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState<'replay' | 'continue' | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const continueButton = useRef<HTMLButtonElement>(null);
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

  if (run.status === 'EN_COURS') return null;
  const canReplay = run.runner !== 'cloud-trigger';
  const continuable = run.continuable ?? null;
  if (!canReplay && continuable === null) return null;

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
  const noteId = `${uid}-note`;
  const hintId = `${uid}-hint`;
  const panelId = `${uid}-panel`;

  return (
    <div className="next">
      <div className="next__bar">
        {continuable !== null ? (
          <button
            ref={continueButton}
            type="button"
            className="btn-soft next__btn"
            aria-expanded={composing}
            aria-controls={panelId}
            aria-describedby={blocked ? noteId : undefined}
            disabled={blocked !== null || busy !== null}
            onClick={() => (composing ? close() : setComposing(true))}
          >
            <ContinueIcon />
            Continuer
          </button>
        ) : null}
        {canReplay ? (
          <button type="button" className="btn next__btn" disabled={busy !== null} onClick={() => void replay()}>
            {busy === 'replay' ? <Spinner /> : <ReplayIcon />}
            {busy === 'replay' ? 'Relance…' : 'Rejouer'}
          </button>
        ) : null}
        {blocked ? (
          <p className="next__note" id={noteId}>
            Continuer indisponible : {blocked}.
          </p>
        ) : null}
      </div>

      {composing && continuable?.ok ? (
        <form id={panelId} className="next__panel" noValidate onSubmit={(event) => void submit(event)} onKeyDown={onKeyDown} aria-busy={busy === 'continue'}>
          <label className="next__label" htmlFor={`${uid}-prompt`}>
            Consigne de la suite
          </label>
          {interrupted ? (
            <p className="next__warn">
              Ce run a été {run.status === 'ARRETE' ? 'arrêté' : 'coupé par son délai'} avant sa fin : son travail a pu être fait en
              partie. AgenticOS le signale à l’agent en tête de consigne.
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
            <button type="button" className="btn btn--quiet" disabled={busy === 'continue'} onClick={close}>
              Annuler
            </button>
            <button type="submit" className="btn-primary" disabled={busy === 'continue' || empty || tooLong}>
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
