// Envoi des questions d'un run à une autre action (#30, ADR-0031) : le panneau « Envoyer à… » (déplié sur place sous les
// gestes du CR, comme la consigne de Continuer), le verrou de l'origine, les questions traitées de la cible avec « Valider la
// révision » / « Classer », et les pièces du retour après validation (questions fermées, repère « non traitée », envois
// précédents). La logique est dans `questions.ts` (modèle pur). Tout texte venu d'un autre run (question, résumé de
// livrable) est une donnée non fiable : texte brut, jamais interprété.

import { useEffect, useId, useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent } from 'react';
import { ApiError, acceptRevision, cancelRefusal, refuseRun, sendQuestions } from '../api.ts';
import type { Answer, Question, RunDetail, RunStatus, TargetView } from '../api.ts';
import { flushDraft, flushThenReload } from '../draftFlush.ts';
import { formatDate } from '../format.ts';
import { useRun } from '../hooks.ts';
import { paramsOf } from '../runLive.ts';
import {
  cancelAcceptanceWarning, closedQuestions, decisionButtons, describeDecisionError, describeSendError, draftLine, dropQuestionsParam, openIdsToSend, ranksOf, sendHistory,
  sentIdsOf, targetDecision,
} from '../questions.ts';
import type { SendFailure } from '../questions.ts';
import type { SendAvailability } from '../questions.ts';
import { navigate, requestTitleFocus, runPath } from '../routes.ts';
import { plural } from '../text.ts';
import { LineageIcon, Spinner } from './Icons.tsx';
import { Link } from './Link.tsx';
import { RunLockIcon } from './RunIcons.tsx';
import { StatusBadge } from './StatusBadge.tsx';
import { StatusGlyph } from './StatusGlyph.tsx';
import { SubjectBadge } from './SubjectBadge.tsx';
import '../send.css';

const sentence = (text: string): string => text.replace(/[.\s]+$/u, '');
const clip = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** Libellé de l'action d'un run lié, lu sur le run ; son id en repli tant qu'il charge ou s'il est introuvable. */
export function RunLabel({ id }: { id: string }) {
  const { data } = useRun(id);
  return <>{data?.label ?? id}</>;
}

/** Flèche qui entre dans un dossier ouvert : « Envoyer à… » (repère 24×24, trait de `Icons.tsx`). */
export function SendIcon({ className = 'icon' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M3 12h10M9.5 8 13.5 12 9.5 16" />
      <path d="M16 4.5h3.5l1 1v13l-1 1H16" />
    </svg>
  );
}

function CheckIcon({ className = 'icon' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M4.5 12.5l4.5 4.5 10.5-10.5" />
    </svg>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Récapitulatif en lecture seule : ce qui part pour chaque question

interface DraftRecapProps {
  questions: Question[];
  /** Brouillon enregistré (réponses par id) ; null sans brouillon. */
  answers: Record<string, Answer> | null;
  /** Rang d'affichage par id (liste complète) ; la position sinon. */
  ranks?: Record<string, number>;
}

/** Récapitulatif sans clic : « Brouillon : … » ou « Sans réponse : l'agent proposera une réponse sourcée », une ligne par question. */
export function DraftRecap({ questions, answers, ranks }: DraftRecapProps) {
  return (
    <ol className="qrecap">
      {questions.map((question, index) => {
        const answer = answers !== null && Object.hasOwn(answers, question.id) ? answers[question.id] : null;
        const line = draftLine(question, answer);
        return (
          <li key={question.id} data-kind={line.kind}>
            <div className="qrecap__line">
              <span className="qrecap__num num">Q{ranks?.[question.id] ?? index + 1}</span>
              <span className="qrecap__main">
                <span className="qrecap__question">{question.text}</span>
                <span className="qrecap__answer" data-kind={line.kind}>
                  {line.text}
                </span>
                {line.comment ? <span className="qrecap__comment">Commentaire : {line.comment}</span> : null}
              </span>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// « Envoyer à… » : panneau déplié

interface SendPanelProps {
  run: RunDetail;
  availability: Extract<SendAvailability, { kind: 'ready' }>;
  panelId: string;
  onClose: () => void;
  reload: () => void;
}

/**
 * Envoi des questions ouvertes du run à une action compatible (D57, variante B) : l'action (une case par choix), ce qui part
 * (trois compteurs et la liste repliée, jamais le texte brut), l'avertissement du verrou, puis « Envoyer ». Un 202 ouvre le
 * run lancé en direct. Seuls l'action et l'empreinte des questions partent : le serveur lit les questions lui-même.
 */
export function SendPanel({ run, availability, panelId, onClose, reload }: SendPanelProps) {
  const uid = useId();
  const [target, setTarget] = useState(availability.compatible[0]?.id ?? '');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<SendFailure | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const alertRef = useRef<HTMLDivElement>(null);
  const mounted = useRef(true);
  const view = run.questions;

  useEffect(() => {
    mounted.current = true;
    formRef.current?.querySelector<HTMLInputElement>('input[type="radio"]:checked')?.focus();
    // Le brouillon s'écrit 800 ms après la frappe et n'émet aucun événement : à l'ouverture on l'écrit et on relit le run,
    // pour que les compteurs et le récapitulatif montrent les réponses saisies (sinon il fallait recharger la page).
    void flushThenReload(run.id, reload);
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (failure) alertRef.current?.focus();
  }, [failure]);

  // Le choix tient tant que l'action existe encore dans la liste relue ; sinon la première.
  const chosen = availability.compatible.some((action) => action.id === target) ? target : (availability.compatible[0]?.id ?? '');
  const ids = new Set(openIdsToSend(run));
  const questions = (view?.items ?? []).filter((item) => ids.has(item.id));
  const { ranks } = view ? ranksOf(view) : { ranks: {} };
  // Le paramètre de type `questions` de l'origine ne part pas (le serveur le retire) : jamais listé.
  const params = dropQuestionsParam(run.meta, paramsOf(run.meta));
  const all = availability.count === availability.total;
  const drafts = availability.withDraft;

  const submit = async (event?: FormEvent): Promise<void> => {
    event?.preventDefault();
    if (busy || chosen === '' || !view) return;
    setBusy(true);
    setFailure(null);
    try {
      // L'envoi part avec le brouillon réellement enregistré : on l'écrit d'abord, sinon l'envoi est suspendu.
      if (!(await flushDraft(run.id))) {
        if (!mounted.current) return;
        setBusy(false);
        setFailure({ message: 'Le brouillon n’a pas pu être enregistré : l’envoi est suspendu.', runId: null });
        reload();
        return;
      }
      const { id } = await sendQuestions(run.id, chosen, view.fingerprint);
      if (!mounted.current) return;
      requestTitleFocus();
      navigate(runPath(id));
    } catch (err) {
      if (!mounted.current) return;
      setBusy(false);
      setFailure(describeSendError(err));
      // Précondition refusée (verrou, questions changées, déjà envoyé…) : le détail se relit.
      if (err instanceof ApiError && err.status === 409 && !err.runId) reload();
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLFormElement>): void => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !event.nativeEvent.isComposing) {
      event.preventDefault();
      if (!event.repeat) void submit();
    } else if (event.key === 'Escape' && !busy) {
      event.stopPropagation();
      onClose();
    }
  };

  const actionsId = `${uid}-act`;
  const whatId = `${uid}-what`;
  const titleId = `${uid}-title`;

  return (
    <form
      id={panelId}
      ref={formRef}
      className="next__panel sendform"
      noValidate
      aria-labelledby={titleId}
      aria-busy={busy}
      onSubmit={(event) => void submit(event)}
      onKeyDown={onKeyDown}
    >
      <p className="next__label" id={titleId}>
        Envoyer à une autre action
      </p>

      <section className="sendsec" aria-labelledby={actionsId}>
        <h3 className="sendsec__k" id={actionsId}>
          Action qui reçoit les questions
        </h3>
        <fieldset className="sendopts" disabled={busy}>
          <legend className="visually-hidden">Action qui reçoit les questions</legend>
          {availability.compatible.map((action) => (
            <label className="sendopt" key={action.id}>
              <input type="radio" name={`${uid}-target`} value={action.id} checked={chosen === action.id} onChange={() => setTarget(action.id)} />
              <span className="sendopt__mark" aria-hidden="true" />
              <span className="sendopt__main">
                <span className="sendopt__title">{action.label}</span>
                <span className="sendopt__meta">
                  <span className="mono">{action.id}</span>
                </span>
              </span>
            </label>
          ))}
        </fieldset>
      </section>

      <section className="sendsec" aria-labelledby={whatId}>
        <h3 className="sendsec__k" id={whatId}>
          Ce qui part
        </h3>
        <ul className="sendsum">
          <li>
            <span className="sendsum__v num">{availability.count}</span>
            <span className="sendsum__k">{all ? `${availability.count > 1 ? 'questions' : 'question'}, toutes, sans tri` : `${availability.count > 1 ? 'questions encore ouvertes' : 'question encore ouverte'}`}</span>
          </li>
          <li>
            <span className="sendsum__v num">{drafts}</span>
            <span className="sendsum__k">{drafts > 1 ? 'avec vos réponses en brouillon' : drafts === 1 ? 'avec votre réponse en brouillon' : 'sans brouillon'}</span>
          </li>
          <li>
            <span className="sendsum__subj">{run.subject ? <SubjectBadge attachment={run.subject} /> : <span className="sendsum__v num">—</span>}</span>
            <span className="sendsum__k">{run.subject ? 'sujet hérité, comme une suite' : 'aucun sujet à hériter'}</span>
          </li>
        </ul>
        <p className="sendfacts">
          {params.length === 0 ? 'L’action reçoit aussi l’action de ce run : ' : `L’action reçoit aussi l’action et ${params.length > 1 ? 'les paramètres' : 'le paramètre'} de ce run : `}
          <span className="mono">{run.actionId}</span>
          {params.slice(0, 3).map((param) => (
            <span key={param.name}>
              {', '}
              <span className="mono">
                {param.name} = {clip(param.value, 60)}
              </span>
            </span>
          ))}
          {params.length > 3 ? ` et ${plural(params.length - 3, 'autre', 'autres')}` : null}.
        </p>
        {questions.length > 0 ? (
          <details className="qfold">
            <summary>{questions.length > 1 ? `Voir les ${questions.length} questions` : 'Voir la question'}</summary>
            <DraftRecap questions={questions} answers={view?.draft?.answers ?? null} ranks={ranks} />
          </details>
        ) : null}
      </section>

      <p className="sendlock">
        <RunLockIcon />
        <span>
          <b>Ce run se fige pendant la révision.</b> Plus de réponse ni de nouvel envoi d’ici jusqu’à « Valider la révision » ou « Classer » sur le
          run lancé. Continuer reste disponible.
        </span>
      </p>

      <div className="sendform__actions">
        <p className="next__hint">Le run lancé s’ouvre en direct. Ctrl+Entrée pour envoyer.</p>
        <button type="button" className="btn btn--ghost" disabled={busy} onClick={onClose}>
          Annuler
        </button>
        <button type="submit" className="btn btn--primary" aria-disabled={busy || chosen === '' ? 'true' : undefined}>
          {busy ? <Spinner /> : <SendIcon />}
          {busy ? 'Envoi…' : `Envoyer ${availability.count > 1 ? `les ${availability.count} questions` : 'la question'}`}
        </button>
      </div>

      <div className="next__alert" role="alert" tabIndex={-1} ref={alertRef}>
        {failure ? (
          <>
            <span>{failure.message}</span>
            {failure.runId ? (
              <Link to={runPath(failure.runId)} className="next__alertlink">
                Voir le run en cours
              </Link>
            ) : null}
          </>
        ) : null}
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Origine : verrou, repères, questions fermées, envois précédents

/**
 * Bandeau du verrou (D56) : où sont les questions et ce qui lève le verrou. Bleu pendant la révision, magenta quand elle
 * attend sa validation. Libellé, statut et nombre de questions traitées viennent du run cible, relu en direct.
 */
export function LockBand({ run, targetId }: { run: RunDetail; targetId: string }) {
  const { data: target } = useRun(targetId);
  const running = run.send?.lock.state === 'running';
  const sent = run.sends?.find((send) => send.rootId === targetId) ?? null;
  const answers = run.questions?.draft?.answers ?? null;
  const drafts = sent === null || answers === null ? 0 : sent.sentIds.filter((id) => Object.hasOwn(answers, id)).length;
  const status: RunStatus = target?.status ?? (running ? 'EN_COURS' : 'OK');
  const treated = target?.target?.treated.length ?? null;
  const counts =
    sent === null ? null : `${plural(sent.sentIds.length, 'question', 'questions')}${drafts > 0 ? `, ${plural(drafts, 'brouillon', 'brouillons')}` : ''}`;
  return (
    <div className="qlock" data-state={running ? 'run' : 'wait'}>
      <span className="slot" aria-hidden="true">
        <RunLockIcon />
      </span>
      <div className="qlock__text">
        <p className="qlock__title" role="status">{running ? 'Questions en révision' : 'Révision finie, à valider'}</p>
        <p className="qlock__line">
          <Link to={runPath(targetId)} className="qlock__link">
            {target?.label ?? targetId}
          </Link>
          <StatusBadge status={status} />
          <span>
            {sent ? (
              <>
                envoyées le <span className="num">{formatDate(sent.createdAt)}</span>
              </>
            ) : null}
            {counts ? ` · ${counts}` : null}
          </span>
        </p>
        <p className="qlock__why">
          {running ? 'Réponses et nouvel envoi reprennent quand la révision est validée ou classée. Continuer reste disponible ici.' : waitingText(treated, sent?.sentIds.length ?? null)}
        </p>
      </div>
      <Link to={runPath(targetId)} className={running ? 'btn btn--sm' : 'btn btn--primary btn--sm'}>
        {running ? 'Suivre le run' : 'Ouvrir pour valider'}
      </Link>
    </div>
  );
}

/** Phrase du bandeau « à valider » : combien de questions la révision déclare traitées, quand le run cible est lu. */
function waitingText(treated: number | null, sent: number | null): string {
  const closing = '« Classer » rouvrira l’envoi sans rien fermer.';
  if (treated === null || sent === null) return `« Valider la révision » fermera ici les questions déclarées traitées ; ${closing}`;
  if (treated === 0) return `Aucune question sur ${sent} n’est déclarée traitée. « Valider la révision » ne fermera rien ici ; ${closing}`;
  const done = `${treated} ${treated > 1 ? 'questions' : 'question'} sur ${sent} ${treated > 1 ? 'déclarées traitées' : 'déclarée traitée'}`;
  return `${done}. « Valider la révision » ${treated > 1 ? 'les fermera' : 'la fermera'} ici ; ${closing}`;
}

/** Repère d'une question que la révision n'a pas traitée (D60) : « Envoyée à <run>, non traitée ». */
export function SentMarker({ targetId }: { targetId: string }) {
  return (
    <span className="qcard__sent">
      <LineageIcon />
      <span>
        Envoyée à{' '}
        <Link to={runPath(targetId)}>
          <RunLabel id={targetId} />
        </Link>
        , non traitée
      </span>
    </span>
  );
}

/** Questions fermées par une révision validée, hors de la piste : résumé du livrable et lien vers la révision (D60, variante A). */
export function ClosedQuestions({ run }: { run: RunDetail }) {
  const items = closedQuestions(run);
  if (items.length === 0) return null;
  return (
    <details className="qfold qclosed" open>
      <summary>{plural(items.length, 'question fermée', 'questions fermées')} par la révision</summary>
      <ol className="qrecap">
        {items.map((item) => (
          <li key={item.id} data-kind="closed">
            <div className="qrecap__line">
              <span className="qrecap__num num">Q{item.rank}</span>
              <span className="qrecap__main">
                <span className="qrecap__question">{item.text}</span>
                <span className="qrecap__answer" data-kind="closed">
                  {item.summary !== '' ? item.summary : 'Traitée par la révision.'}
                </span>
              </span>
              {item.targetRunId ? (
                <Link to={runPath(item.targetRunId)} className="qrecap__edit">
                  Voir la révision
                </Link>
              ) : null}
            </div>
          </li>
        ))}
      </ol>
    </details>
  );
}

/** Envois finis à d'autres actions, une ligne chacun (motif des envois précédents de #29) : combien fermées, combien de retour. */
export function SendHistory({ run }: { run: RunDetail }) {
  const lines = sendHistory(run);
  if (lines.length === 0) return null;
  return (
    <ul className="qpanel__previous" aria-label="Envois à d’autres actions">
      {lines.map((line) => (
        <li key={line.rootId}>
          Envoyée le <span className="num">{formatDate(line.createdAt)}</span> à{' '}
          <Link to={runPath(line.rootId)} className="qcard__link">
            <RunLabel id={line.rootId} />
          </Link>{' '}
          {line.state === 'validated' ? (
            <>
              (révision validée) : {plural(line.closed, 'question fermée', 'questions fermées')}
              {line.back > 0 ? `, ${line.back} de nouveau à répondre` : ''}.
            </>
          ) : (
            <>(envoi rouvert) : aucune question fermée.</>
          )}
        </li>
      ))}
    </ul>
  );
}

/** Avertissements du serveur sur les envois (empreinte qui ne colle plus, origine introuvable) : texte brut. */
export function SendWarnings({ warnings }: { warnings: string[] }) {
  if (warnings.length === 0) return null;
  return (
    <>
      {warnings.map((warning) => (
        <p className="qpanel__warn" role="status" key={warning}>
          Envoi de questions : {sentence(warning)}.
        </p>
      ))}
    </>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Cible : questions traitées, « Valider la révision » / « Classer »

type Busy = 'accept' | 'classify' | 'cancel' | null;

/**
 * Zone « Questions traitées » d'un run de chaîne cible (D60), à la place de l'écran de réponse : ce que le compte rendu
 * déclare traité, ce qui reviendra à répondre, puis la décision. Valider et Classer visent la racine de la chaîne ; une fois
 * posée, la décision se lit avec sa date et « Annuler ». Un geste grisé écrit sa raison.
 */
export function TargetPanel({ run, target, reload }: { run: RunDetail; target: TargetView; reload: () => void }) {
  const uid = useId();
  const origin = useRun(target.originRunId).data;
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);
  const [announce, setAnnounce] = useState('');
  // Confirmation en ligne (pas de modale) avant d'annuler la validation d'une révision dépassée.
  const [confirming, setConfirming] = useState(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const originView = origin?.questions ?? null;
  const originRanks = originView ? ranksOf(originView).ranks : {};
  const texts = new Map((originView?.items ?? []).map((item) => [item.id, item.text]));
  const isRoot = target.rootRunId === run.id;
  // Sur une suite de la chaîne, la date de décision et les questions envoyées se lisent sur la racine.
  const rootPoll = useRun(target.rootRunId).data;
  const source = isRoot ? run : rootPoll;
  const sentIds = source ? sentIdsOf(source.meta) : null;
  const treatedIds = new Set(target.treated.map((item) => item.id));
  const treated = [...target.treated].sort((a, b) => (originRanks[a.id] ?? Number.MAX_SAFE_INTEGER) - (originRanks[b.id] ?? Number.MAX_SAFE_INTEGER));
  const untreated = sentIds === null ? [] : sentIds.filter((id) => !treatedIds.has(id));
  const decision = targetDecision(source ?? run);
  const buttons = decisionButtons(target);
  const cancelWarning = cancelAcceptanceWarning(target, decision);
  const originLabel = origin?.label ?? target.originRunId;
  const originLink = (
    <Link to={runPath(target.originRunId)} className="qcard__link">
      le run d’origine
    </Link>
  );

  const act = async (kind: Exclude<Busy, null>): Promise<void> => {
    if (busy) return;
    setBusy(kind);
    setError(null);
    setConfirming(false);
    try {
      if (kind === 'accept') await acceptRevision(target.rootRunId);
      else if (kind === 'classify') await refuseRun(target.rootRunId);
      else await cancelRefusal(target.rootRunId);
      if (!mounted.current) return;
      setAnnounce(
        kind === 'accept'
          ? 'Révision validée. Les questions traitées sont fermées sur le run d’origine.'
          : kind === 'classify'
            ? 'Révision classée. Aucune question fermée, l’envoi est rouvert. La décision peut être annulée.'
            : 'Décision annulée.',
      );
      reload();
    } catch (err) {
      if (!mounted.current) return;
      setError(describeDecisionError(err, kind));
      if (err instanceof ApiError && err.status === 409) reload();
    } finally {
      if (mounted.current) setBusy(null);
    }
  };

  const titleId = `${uid}-title`;
  const rest = untreated.length;
  const closedWord = plural(treated.length, 'question', 'questions');
  const hint =
    treated.length === 0 ? (
      <>Aucune question n’est déclarée traitée : valider ne fermerait rien. Classer rouvre l’envoi sans rien fermer.</>
    ) : (
      <>
        Valider ferme <b>{closedWord}</b> sur le run d’origine
        {rest > 1 ? (
          <>
            {' ; '}les <b>{rest} autres</b> y redeviennent à répondre, brouillons gardés
          </>
        ) : rest === 1 ? (
          <>
            {' ; '}l’<b>autre</b> y redevient à répondre, brouillon gardé
          </>
        ) : null}
        . Classer rouvre l’envoi sans rien fermer.
      </>
    );

  return (
    <section className="qpanel qrevise" data-tick="A_REPONDRE" aria-labelledby={titleId}>
      <header className="zone-head qpanel__head">
        <h3 className="zone-head__title" id={titleId}>
          Questions traitées
        </h3>
        <span className="zone-head__count">
          <b className="num">{treated.length}</b>
          <span className="zone-head__unit">{sentIds === null ? (treated.length > 1 ? 'traitées' : 'traitée') : `sur ${sentIds.length} envoyées`}</span>
        </span>
      </header>
      <p className="qrevise__from">
        Reçues de{' '}
        <Link to={runPath(target.originRunId)} className="qcard__link">
          {originLabel}
        </Link>
        {source ? (
          <>
            {' '}
            le <span className="num">{formatDate((source ?? run).createdAt)}</span>
          </>
        ) : null}
        , lues dans le bloc <span className="mono">traitees</span> du compte rendu.
        {isRoot ? null : (
          <>
            {' '}
            Ce run prolonge la révision{' '}
            <Link to={runPath(target.rootRunId)} className="qcard__link">
              {target.rootRunId}
            </Link>
            , où se prend la décision.
          </>
        )}
      </p>

      {target.warnings.length > 0 ? <SendWarnings warnings={target.warnings} /> : null}

      {treated.length > 0 ? (
        <ol className="qrecap">
          {treated.map((item) => {
            const text = texts.get(item.id);
            const rank = originRanks[item.id];
            return (
              <li key={item.id} data-kind="treated">
                <div className="qrecap__line">
                  <span className="qrecap__num num">{rank === undefined ? '' : `Q${rank}`}</span>
                  <span className="qrecap__main">
                    <span className="qrecap__question">{text ?? item.id}</span>
                    {text === undefined ? null : <span className="qrecap__id">{item.id}</span>}
                    <span className="qrecap__answer" data-kind="treated">
                      {item.summary}
                    </span>
                  </span>
                </div>
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="qpanel__readonly">Ce compte rendu ne déclare aucune question traitée.</p>
      )}

      {untreated.length > 0 ? (
        <>
          <p className="qrevise__sub">Non traitées : elles reviendront à répondre sur le run d’origine</p>
          <ol className="qrecap">
            {untreated.map((id) => {
              const text = texts.get(id);
              const rank = originRanks[id];
              return (
                <li key={id} data-kind="untreated">
                  <div className="qrecap__line">
                    <span className="qrecap__num num">{rank === undefined ? '' : `Q${rank}`}</span>
                    <span className="qrecap__main">
                      <span className="qrecap__question">{text ?? id}</span>
                      {text === undefined ? null : <span className="qrecap__id">{id}</span>}
                      <span className="qrecap__answer" data-kind="untreated">
                        Pas déclarée traitée dans ce compte rendu.
                      </span>
                    </span>
                  </div>
                </li>
              );
            })}
          </ol>
        </>
      ) : null}

      <div className="qpanel__bar" aria-busy={busy !== null}>
        {decision.kind === 'todo' ? (
          <>
            <p className="qdecide__hint">{hint}</p>
            <div className="qpanel__actions">
              <button
                type="button"
                className="btn btn--ghost"
                title="Refuser la révision : aucune question fermée, l’envoi se rouvre sur le run d’origine ; réversible"
                aria-disabled={busy !== null || buttons.classifyReason !== null ? 'true' : undefined}
                aria-describedby={buttons.classifyReason !== null ? `${uid}-classify-why` : undefined}
                onClick={() => {
                  if (buttons.classifyReason === null) void act('classify');
                }}
              >
                {busy === 'classify' ? <Spinner /> : null}
                Classer
              </button>
              <button
                type="button"
                className="btn btn--primary"
                aria-disabled={busy !== null || buttons.validateReason !== null ? 'true' : undefined}
                aria-describedby={buttons.validateReason !== null ? `${uid}-validate-why` : undefined}
                onClick={() => {
                  if (buttons.validateReason === null) void act('accept');
                }}
              >
                {busy === 'accept' ? <Spinner /> : <CheckIcon />}
                Valider la révision
              </button>
            </div>
          </>
        ) : decision.kind === 'accepted' ? (
          <p className="qdecided" data-tone="ok">
            <StatusGlyph status="OK" />
            <span>
              Révision validée{decision.at ? <> le <span className="num">{formatDate(decision.at)}</span></> : null} : {closedWord}{' '}
              {treated.length > 1 ? 'fermées' : 'fermée'} sur {originLink}.
            </span>
            {confirming ? null : (
              <button
                type="button"
                className="btn btn--sm btn--ghost"
                aria-disabled={busy !== null ? 'true' : undefined}
                onClick={() => {
                  if (cancelWarning !== null) setConfirming(true);
                  else void act('cancel');
                }}
              >
                {busy === 'cancel' ? <Spinner /> : null}
                Annuler
              </button>
            )}
          </p>
        ) : (
          <p className="qdecided" data-tone="refused">
            <StatusGlyph status="ARRETE" />
            <span>
              Classée{decision.at ? <> le <span className="num">{formatDate(decision.at)}</span></> : null} : aucune question fermée, l’envoi est
              rouvert sur {originLink}.
            </span>
            <button type="button" className="btn btn--sm btn--ghost" aria-disabled={busy !== null ? 'true' : undefined} onClick={() => void act('cancel')}>
              {busy === 'cancel' ? <Spinner /> : null}
              Annuler
            </button>
          </p>
        )}
      </div>

      {confirming && cancelWarning !== null ? (
        <div className="qdecide__reasons" role="alert">
          <p className="btn-reason">{cancelWarning}</p>
          <div className="qpanel__actions">
            <button type="button" className="btn btn--sm btn--ghost" onClick={() => setConfirming(false)}>
              Garder la validation
            </button>
            <button type="button" className="btn btn--sm" aria-disabled={busy !== null ? 'true' : undefined} onClick={() => void act('cancel')}>
              {busy === 'cancel' ? <Spinner /> : null}
              Annuler quand même
            </button>
          </div>
        </div>
      ) : null}

      {decision.kind === 'todo' && (buttons.validateReason !== null || buttons.classifyReason !== null) ? (
        <div className="qdecide__reasons">
          {buttons.validateReason !== null ? (
            <p className="btn-reason" id={`${uid}-validate-why`}>
              « Valider la révision » est indisponible : {buttons.validateReason}.
            </p>
          ) : null}
          {buttons.classifyReason !== null ? (
            <p className="btn-reason" id={`${uid}-classify-why`}>
              « Classer » est indisponible : {buttons.classifyReason}.
            </p>
          ) : null}
        </div>
      ) : null}

      <span className="visually-hidden" role="status" aria-live="polite">
        {announce}
      </span>
      {error ? (
        <p className="qpanel__alert" role="alert">
          {error}
        </p>
      ) : null}
    </section>
  );
}
