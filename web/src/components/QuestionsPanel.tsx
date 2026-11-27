// Écran de réponse aux questions d'un CR A_REPONDRE (#29) : une question à la fois, comme les questions interactives de
// l'app Claude, puis un récapitulatif et l'envoi, qui lance la suite (comme Continuer). La logique est dans
// `questions.ts` (modèle pur) ; ce composant rend, enregistre le brouillon et envoie. Tout texte venu du CR (question,
// options, raison, chemin) est une donnée non fiable : texte brut, jamais interprété.

import { motion } from 'motion/react';
import { useEffect, useId, useMemo, useReducer, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode, RefObject } from 'react';
import { ApiError, cancelRefusal, openQuestionSource, refuseRun, saveAnswersDraft, sendAnswers } from '../api.ts';
import type { Answer, PreviousSend, Question, QuestionsView, RunDetail } from '../api.ts';
import { formatClock, formatDate, statusLabel } from '../format.ts';
import {
  adoptPanel, EMPTY_PANEL, earlierSends, initialState, keyAction, openCount, ranksOf, reduce, syncPanel, toDraftPayload, toPayload,
  untreatedTarget, withoutTreated,
} from '../questions.ts';
import type { Entry, PanelSync, QuestionsAction, QuestionsState } from '../questions.ts';
import { afterDecision } from '../decisionFollowUp.ts';
import { registerDraftFlush } from '../draftFlush.ts';
import { navigate, requestTitleFocus, runPath } from '../routes.ts';
import { plural } from '../text.ts';
import { Spinner } from './Icons.tsx';
import { Link } from './Link.tsx';
import { RunLockIcon } from './RunIcons.tsx';
import { ClosedQuestions, DraftRecap, LockBand, SendHistory, SendWarnings, SentMarker } from './SendQuestions.tsx';
import { StatusGlyph } from './StatusGlyph.tsx';
import '../questions.css';

/** « Autre », texte libre, commentaire : 4 000 caractères au plus, comme `validateAnswers`. */
const MAX_TEXT = 4000;
/** Le compteur d'un champ n'apparaît qu'à l'approche de la limite. */
const TEXT_COUNTER_FROM = 3500;
/** Note globale : 8 Ko UTF-8 au plus, comme la route. */
const MAX_NOTE_BYTES = 8 * 1024;
const NOTE_COUNTER_FROM = 6 * 1024;
/** Brouillon enregistré après la dernière saisie. */
const SAVE_DELAY_MS = 800;

const bytesOf = (text: string): number => new TextEncoder().encode(text).length;
/** Un NUL est refusé par le serveur : retiré à la saisie. */
const clean = (text: string): string => text.replaceAll('\u0000', '');
const sentence = (text: string): string => text.replace(/[.\s]+$/u, '');
const lowerFirst = (text: string): string => text.charAt(0).toLowerCase() + text.slice(1);
const baseName = (file: string): string => file.split(/[\\/]/u).filter(Boolean).pop() ?? file;

interface Failure {
  message: string;
  /** Suite déjà lancée (doublon) : lien vers elle. */
  runId: string | null;
}

function isChanged(err: unknown): boolean {
  return err instanceof ApiError && err.status === 409 && err.code === 'questions-changed';
}

/** Consigne générée trop longue (413 `prompt-too-long`, PUT ou POST) : la raison du serveur. */
function tooLongReason(err: unknown): string | null {
  if (!(err instanceof ApiError) || err.status !== 413 || err.code !== 'prompt-too-long') return null;
  return err.reason ?? err.message;
}

function describe(err: unknown): Failure {
  if (!(err instanceof ApiError)) return { message: err instanceof Error ? err.message : String(err), runId: null };
  if (err.status === 409 && err.runId) return { message: 'Une suite de ce run tourne déjà.', runId: err.runId };
  if (err.status === 409 && err.reason) return { message: `Envoi impossible : ${sentence(err.reason)}.`, runId: null };
  const tooLong = tooLongReason(err);
  if (tooLong !== null) return { message: `Envoi impossible : ${sentence(tooLong)}.`, runId: null };
  if (err.status === 413) return { message: 'Note trop longue : 8 Ko au plus.', runId: null };
  if (err.status === 429) return { message: `Trop de runs en cours : ${sentence(err.message)}. Réessayer dans un instant.`, runId: null };
  if (err.status === 503) return { message: `Lancement indisponible : ${sentence(err.message)}. Réessayer dans un instant.`, runId: null };
  return { message: err.message, runId: null };
}

/** Compteur d'un champ texte, visible à l'approche de la limite. */
function Counter({ id, length }: { id: string; length: number }) {
  if (length < TEXT_COUNTER_FROM) return null;
  return (
    <p className="qfield__count num" id={id} data-full={length >= MAX_TEXT ? 'true' : undefined}>
      {length} / {MAX_TEXT} caractères
    </p>
  );
}

/** Ce qui part pour une question, en une ligne : lu dans la charge utile d'envoi, jamais dans l'affichage. */
function summarize(question: Question, entry: Entry, sent: Answer): { kind: string; text: string } {
  if (!entry.touched) {
    return question.recommended.length > 0 && question.type !== 'libre'
      ? { kind: 'open', text: 'Ouverte : recommandation pas encore validée, partira « plus tard »' }
      : { kind: 'open', text: 'Ouverte : partira « plus tard »' };
  }
  const labelOf = (id: string): string => {
    const option = question.options.find((item) => item.id === id);
    return option ? `${option.id}. ${option.label}` : id;
  };
  switch (sent.state) {
    case 'reco':
      return { kind: 'reco', text: `Recommandation reprise : ${question.recommended.map(labelOf).join(' ; ')}` };
    case 'hypothese':
      return { kind: 'hypothese', text: 'L’agent avance avec une hypothèse' };
    case 'plus-tard':
      return { kind: 'later', text: 'Plus tard : l’agent la reposera' };
    case 'answered': {
      if (question.type === 'libre') return { kind: 'answered', text: sent.text ?? '' };
      const parts = (sent.choice ?? []).map(labelOf);
      if (sent.other !== undefined) parts.push(`Autre : ${sent.other}`);
      return { kind: 'answered', text: parts.join(' ; ') };
    }
  }
}

/** Lien vers le fichier source d'une question : « Ouvrir » ; sur refus, le chemin et « Copier ». */
function SourceLink({ runId, question }: { runId: string; question: Question }) {
  const [phase, setPhase] = useState<'idle' | 'busy' | 'opened' | 'refused' | 'missing' | 'error'>('idle');
  const [copied, setCopied] = useState(false);
  const [message, setMessage] = useState('');
  const source = question.source ?? '';

  const open = async (): Promise<void> => {
    if (phase === 'busy') return;
    setPhase('busy');
    try {
      await openQuestionSource(runId, question.id);
      setPhase('opened');
    } catch (err) {
      if (err instanceof ApiError && err.status === 403) setPhase('refused');
      else if (err instanceof ApiError && err.status === 404) setPhase('missing');
      else {
        setMessage(err instanceof Error ? err.message : String(err));
        setPhase('error');
      }
    }
  };

  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(source);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  const showPath = phase === 'refused' || phase === 'missing';
  return (
    <div className="qsource">
      <span className="qsource__label">Source</span>
      <span className="qsource__name mono" title={source}>
        {baseName(source)}
      </span>
      <button type="button" className="btn btn--sm" aria-disabled={phase === 'busy' ? 'true' : undefined} onClick={() => void open()}>
        {phase === 'busy' ? <Spinner /> : null}
        Ouvrir
      </button>
      <span className="qsource__status" role="status">
        {phase === 'opened' ? 'Ouvert sur le poste.' : null}
        {phase === 'refused' ? 'Ouverture refusée : ce fichier est hors des dossiers de l’action ou d’un type non ouvrable.' : null}
        {phase === 'missing' ? 'Fichier introuvable.' : null}
        {phase === 'error' ? `Ouverture impossible : ${sentence(message)}.` : null}
      </span>
      {showPath ? (
        <span className="qsource__path">
          <code className="mono">{source}</code>
          <button type="button" className="btn btn--sm btn--ghost" onClick={() => void copy()}>
            {copied ? 'Copié' : 'Copier'}
          </button>
        </span>
      ) : null}
    </div>
  );
}

type PipState = 'answered' | 'later' | 'open';

function pipState(entry: Entry): PipState {
  if (!entry.touched) return 'open';
  return entry.state === 'plus-tard' ? 'later' : 'answered';
}

const PIP_WORDS: Record<PipState, string> = { answered: 'répondue', later: 'remise à plus tard', open: 'ouverte' };

interface TrackProps {
  questions: Question[];
  state: QuestionsState;
  /** Rang d'affichage par id dans la liste complète (#30) : « Q4 » reste « Q4 » quand une révision a fermé les trois premières. */
  ranks: Record<string, number>;
  onGo: (index: number) => void;
  onRecap: () => void;
}

/** Une case par question (répondue, plus tard, ouverte ; en cours cerclée), regroupées par thème s'il y en a ; puis le récap. */
function Track({ questions, state, ranks, onGo, onRecap }: TrackProps) {
  const themed = questions.some((question) => question.theme !== null);
  const groups: { theme: string | null; items: { question: Question; index: number }[] }[] = [];
  questions.forEach((question, index) => {
    const last = groups[groups.length - 1];
    if (themed && last && last.theme === question.theme) last.items.push({ question, index });
    else if (!themed && last) last.items.push({ question, index });
    else groups.push({ theme: question.theme, items: [{ question, index }] });
  });
  return (
    <nav className="qtrack" aria-label="Questions">
      {groups.map((group, rank) => (
        <div className="qtrack__group" key={rank}>
          {themed ? <span className="qtrack__theme">{group.theme ?? 'Sans thème'}</span> : null}
          <ol className="qtrack__pips">
            {group.items.map(({ question, index }) => {
              const entry = state.entries[question.id];
              const kind = pipState(entry);
              const current = !state.recap && state.current === index;
              return (
                <li key={question.id}>
                  <button
                    type="button"
                    className="qpip num"
                    data-state={kind}
                    aria-current={current ? 'step' : undefined}
                    aria-label={`Question ${ranks[question.id] ?? index + 1} : ${PIP_WORDS[kind]}${current ? ', affichée' : ''}`}
                    onClick={() => onGo(index)}
                  >
                    {ranks[question.id] ?? index + 1}
                  </button>
                </li>
              );
            })}
          </ol>
        </div>
      ))}
      <button type="button" className="qpip qpip--recap" aria-current={state.recap ? 'step' : undefined} onClick={onRecap}>
        Récap
      </button>
    </nav>
  );
}

interface CardProps {
  runId: string;
  question: Question;
  position: number;
  total: number;
  entry: Entry;
  /** Cible qui n'a pas traité cette question (#30) ; null sinon. */
  untreatedBy: string | null;
  dispatch: (action: QuestionsAction) => void;
  headingRef: RefObject<HTMLHeadingElement | null>;
}

/** Options affichées comme cochées : la recommandation reprise, ou le choix ; rien pour hypothèse et plus tard. */
function shownChoice(question: Question, entry: Entry): string[] {
  if (entry.state === 'reco') return question.recommended;
  if (entry.state === 'answered') return entry.choice ?? [];
  return [];
}

function stateLine(question: Question, entry: Entry): ReactNode {
  if (!entry.touched) {
    return question.recommended.length > 0 && question.type !== 'libre' ? (
      <>
        Recommandation présélectionnée : elle est validée en passant à la suivante (<kbd className="kbd">Entrée</kbd>, « Suivante » ou{' '}
        <kbd className="kbd">→</kbd>).
      </>
    ) : (
      'Sans réponse, elle partira « plus tard ».'
    );
  }
  if (entry.state === 'reco') return 'Recommandation de l’agent reprise.';
  if (entry.state === 'hypothese') return 'L’agent avancera avec une hypothèse, marquée comme telle dans son livrable.';
  if (entry.state === 'plus-tard') return 'Gardée ouverte : l’agent la reposera avec le même id.';
  return null;
}

function QuestionCard({ runId, question, position, total, entry, untreatedBy, dispatch, headingRef }: CardProps) {
  const uid = useId();
  const headingId = `${uid}-q`;
  const textId = `${uid}-text`;
  const otherId = `${uid}-other`;
  const commentId = `${uid}-comment`;
  // Dépliés à l'ouverture de la question s'ils portent déjà un texte ; ensuite, Arnaud les plie et déplie.
  const [otherOpen] = useState(() => entry.other !== undefined && entry.other !== '');
  const [commentOpen] = useState(() => entry.comment !== undefined && entry.comment !== '');
  const chosen = shownChoice(question, entry);
  const multiple = question.type === 'multiple';
  const line = stateLine(question, entry);
  const other = entry.other ?? '';
  const comment = entry.comment ?? '';
  const text = entry.text ?? '';

  return (
    <article className="qcard" aria-labelledby={headingId}>
      <div className="qcard__meta">
        <span className="qcard__num num">
          Q{position}
          <span className="visually-hidden"> sur {total}</span>
        </span>
        {question.theme ? <span className="qcard__tag">{question.theme}</span> : null}
        {question.blocking ? null : <span className="qcard__tag">non bloquante</span>}
        {multiple ? <span className="qcard__hint">plusieurs choix possibles</span> : null}
        {untreatedBy !== null ? <SentMarker targetId={untreatedBy} /> : null}
      </div>
      <h4 className="qcard__text" id={headingId} ref={headingRef} tabIndex={-1}>
        {question.text}
      </h4>
      {entry.inherited ? (
        <p className="qcard__inherited">
          Déjà répondu dans{' '}
          <Link to={runPath(entry.inherited.from)} className="qcard__link mono">
            {entry.inherited.from}
          </Link>
          , le <span className="num">{formatDate(entry.inherited.at)}</span>.
        </p>
      ) : null}

      {question.type === 'libre' ? (
        <div className="qfield">
          <label className="visually-hidden" htmlFor={textId}>
            Réponse
          </label>
          <textarea
            id={textId}
            className="input input--area qfield__area"
            rows={4}
            maxLength={MAX_TEXT}
            value={text}
            aria-describedby={`${textId}-count`}
            spellCheck
            onChange={(event) => dispatch({ type: 'text', id: question.id, text: clean(event.target.value) })}
          />
          <Counter id={`${textId}-count`} length={text.length} />
        </div>
      ) : (
        <div className="qopts" role={multiple ? 'group' : 'radiogroup'} aria-labelledby={headingId}>
          {question.options.map((option, rank) => {
            const checked = chosen.includes(option.id);
            const recommended = question.recommended.includes(option.id);
            return (
              <label className="qopt" key={option.id} data-checked={checked ? 'true' : undefined}>
                <input
                  type={multiple ? 'checkbox' : 'radio'}
                  className="qopt__input"
                  name={`${uid}-options`}
                  checked={checked}
                  onChange={() => dispatch({ type: 'choose', id: question.id, option: option.id })}
                  onClick={() => {
                    // Radio déjà cochée par la recommandation : la recliquer la valide (onChange ne part pas).
                    if (!multiple && checked && !entry.touched) dispatch({ type: 'choose', id: question.id, option: option.id });
                  }}
                />
                <span className="qopt__mark" aria-hidden="true" />
                <span className="qopt__id num">{option.id}</span>
                <span className="qopt__label">{option.label}</span>
                {recommended ? <span className="qopt__reco">recommandée</span> : null}
                {rank < 9 ? (
                  <kbd className="kbd qopt__key" aria-hidden="true">
                    {rank + 1}
                  </kbd>
                ) : null}
              </label>
            );
          })}
        </div>
      )}

      {line ? <p className="qcard__state">{line}</p> : null}

      {question.reason || question.missingSource ? (
        <dl className="qcard__facts">
          {question.reason ? (
            <div>
              <dt>Pourquoi cette recommandation</dt>
              <dd>{question.reason}</dd>
            </div>
          ) : null}
          {question.missingSource ? (
            <div>
              <dt>Ce qui manque à l’agent</dt>
              <dd>{question.missingSource}</dd>
            </div>
          ) : null}
        </dl>
      ) : null}
      {question.source ? <SourceLink runId={runId} question={question} /> : null}

      <div className="qcard__more">
        {question.type === 'libre' ? null : (
          <details className="qfold" open={otherOpen}>
            <summary>Autre réponse</summary>
            <label className="visually-hidden" htmlFor={otherId}>
              Autre réponse
            </label>
            <textarea
              id={otherId}
              className="input input--area qfield__area"
              rows={2}
              maxLength={MAX_TEXT}
              value={other}
              aria-describedby={`${otherId}-count`}
              spellCheck
              onChange={(event) => dispatch({ type: 'other', id: question.id, text: clean(event.target.value) })}
            />
            <Counter id={`${otherId}-count`} length={other.length} />
          </details>
        )}
        <details className="qfold" open={commentOpen}>
          <summary>Commentaire pour l’agent</summary>
          <label className="visually-hidden" htmlFor={commentId}>
            Commentaire pour l’agent
          </label>
          <textarea
            id={commentId}
            className="input input--area qfield__area"
            rows={2}
            maxLength={MAX_TEXT}
            value={comment}
            aria-describedby={`${commentId}-count`}
            spellCheck
            onChange={(event) => dispatch({ type: 'comment', id: question.id, text: clean(event.target.value) })}
          />
          <Counter id={`${commentId}-count`} length={comment.length} />
        </details>
        <button
          type="button"
          className="btn btn--sm btn--toggle"
          aria-pressed={entry.touched && entry.state === 'hypothese'}
          onClick={() => dispatch({ type: 'state', id: question.id, state: 'hypothese' })}
        >
          Laisser l’agent poser une hypothèse
        </button>
      </div>
    </article>
  );
}

interface RecapListProps {
  questions: Question[];
  state: QuestionsState;
  /** null : lecture seule, lignes non cliquables. */
  onGo: ((index: number) => void) | null;
  /** Rang d'affichage par id dans la liste complète (#30) ; la position sinon. */
  ranks?: Record<string, number>;
  /** Cible qui n'a pas traité la question (#30) : repère « Envoyée à …, non traitée » ; null sinon. */
  untreatedBy?: (id: string) => string | null;
}

/** Une ligne par question : son rang, son texte, ce qui part. */
function RecapList({ questions, state, onGo, ranks, untreatedBy }: RecapListProps) {
  const sent = toPayload(state).answers;
  return (
    <ol className="qrecap">
      {questions.map((question, index) => {
        const entry = state.entries[question.id];
        const summary = summarize(question, entry, sent[question.id]);
        const comment = sent[question.id].comment;
        const body = (
          <>
            <span className="qrecap__num num">Q{ranks?.[question.id] ?? index + 1}</span>
            <span className="qrecap__main">
              <span className="qrecap__question">{question.text}</span>
              <span className="qrecap__answer" data-kind={summary.kind}>
                {summary.text}
              </span>
              {comment ? <span className="qrecap__comment">Commentaire : {comment}</span> : null}
              {untreatedBy?.(question.id) ? <SentMarker targetId={untreatedBy(question.id) as string} /> : null}
            </span>
          </>
        );
        return (
          <li key={question.id} data-kind={summary.kind}>
            {onGo ? (
              <button type="button" className="qrecap__line" onClick={() => onGo(index)} aria-label={`Modifier la question ${ranks?.[question.id] ?? index + 1}`}>
                {body}
                <span className="qrecap__edit" aria-hidden="true">
                  Modifier
                </span>
              </button>
            ) : (
              <div className="qrecap__line">{body}</div>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/**
 * « Classer sans répondre » (#29) : la marque `decision` du run, comme « Tout refuser » d'un A_VALIDER ; le run sort de la
 * boîte CR une fois lu et l'envoi est refusé tant que le classement tient. Classé : la date et « Annuler ».
 */
function Classify({ run, reload, onClassified }: { run: RunDetail; reload: () => void; onClassified?: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [announce, setAnnounce] = useState('');
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const decision = run.decision ?? null;
  const classed = decision?.outcome === 'refused' ? decision : null;

  const act = async (classify: boolean): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await (classify ? refuseRun(run.id) : cancelRefusal(run.id));
      if (!mounted.current) return;
      setAnnounce(classify ? 'Questions classées sans réponse. Le classement peut être annulé.' : 'Classement annulé : les questions sont de nouveau à répondre.');
      if (classify) onClassified?.();
      // Classement avec rappel du parent : c'est lui qui décide de la suite. Annulation : toujours relue.
      if (!classify || afterDecision(onClassified !== undefined, 'reload') === 'reload') reload();
    } catch (err) {
      if (!mounted.current) return;
      const reason = err instanceof ApiError && err.reason ? err.reason : err instanceof Error ? err.message : String(err);
      setError(`${classify ? 'Classement' : 'Annulation'} impossible : ${sentence(reason)}.`);
      if (err instanceof ApiError && err.status === 409) reload();
    } finally {
      if (mounted.current) setBusy(false);
    }
  };

  return (
    <div className="qclassify">
      {classed ? (
        <p className="qclassify__line">
          <span>
            Classé sans réponse le <span className="num">{formatDate(classed.at)}</span>
          </span>
          <span aria-hidden="true"> · </span>
          <button type="button" className="btn btn--sm btn--ghost" aria-disabled={busy ? 'true' : undefined} onClick={() => void act(false)}>
            {busy ? <Spinner /> : null}
            Annuler
          </button>
        </p>
      ) : decision === null ? (
        <button
          type="button"
          className="btn btn--ghost"
          title="Sortir ce compte rendu de la boîte sans répondre ; réversible"
          aria-disabled={busy ? 'true' : undefined}
          onClick={() => void act(true)}
        >
          {busy ? <Spinner /> : null}
          Classer sans répondre
        </button>
      ) : null}
      <span className="visually-hidden" role="status" aria-live="polite">
        {announce}
      </span>
      {error ? (
        <span className="qclassify__error" role="alert">
          {error}
        </span>
      ) : null}
    </div>
  );
}

type SaveState = { phase: 'idle' } | { phase: 'saving' } | { phase: 'saved'; at: string } | { phase: 'error'; message: string };

interface FormProps {
  run: RunDetail;
  /** Vue figée à l'ouverture (ou au rechargement demandé) : les questions et l'état initial en viennent. */
  view: QuestionsView;
  /** L'empreinte servie a changé (relue, ou refus 409 `questions-changed`) : envoi coupé jusqu'au rechargement. */
  stale: boolean;
  onStale: () => void;
  onReload: () => void;
  reload: () => void;
  /** Envois antérieurs, lus dans la vue fraîche (pas la vue figée) : le plus récent d'abord. */
  sends: PreviousSend[];
  /** Rang d'affichage de chaque question dans la liste complète, et son effectif (#30) : les questions fermées gardent leur rang. */
  ranks: Record<string, number>;
  totalQuestions: number;
  /** Appelé après l'envoi des réponses, avant la navigation vers la suite (file « À décider », #41). */
  onSent?: () => void;
  /** Appelé après « Classer sans répondre » : un geste qui s'annule et ne lance pas de suite, donc pas un envoi. */
  onClassified?: () => void;
}

/** Saisie : une question à la fois, récap, brouillon enregistré, envoi. */
function AnswerForm({ run, view, stale, onStale, onReload, reload, sends, ranks, totalQuestions, onSent, onClassified }: FormProps) {
  const uid = useId();
  const [state, dispatch] = useReducer(reduce, view, (shown) => initialState(shown, shown.draft, shown.inherited));
  const [save, setSave] = useState<SaveState>(() => (view.draft ? { phase: 'saved', at: view.draft.updatedAt } : { phase: 'idle' }));
  const [prompt, setPrompt] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  /** Consigne générée trop longue (413 du brouillon ou de l'envoi) : la raison, envoi coupé jusqu'au prochain brouillon accepté. */
  const [tooLong, setTooLong] = useState<string | null>(null);
  const panelRef = useRef<HTMLElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const alertRef = useRef<HTMLDivElement>(null);
  const mounted = useRef(true);
  const pending = useRef<AbortController | null>(null);
  const lastIndex = useRef(state.current);
  const wasRecap = useRef(state.recap);
  const latest = useRef(state);
  latest.current = state;

  const questions = state.order.map((id) => view.items.find((item) => item.id === id) as Question);
  const draftKey = JSON.stringify(toDraftPayload(state));
  // Dernière charge utile écrite : celle de l'ouverture (rien ne s'écrit tant qu'Arnaud ne change rien).
  const saved = useRef(draftKey);
  const noteBytes = bytesOf(state.note);
  const noteTooLong = noteBytes > MAX_NOTE_BYTES;
  const open = openCount(state);

  /** PUT du brouillon (entrées touchées seulement) ; rend l'aperçu de la consigne. Vrai si le brouillon est enregistré. */
  const flush = async (): Promise<boolean> => {
    const body = toDraftPayload(latest.current);
    if (bytesOf(body.note) > MAX_NOTE_BYTES) return false;
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    const key = JSON.stringify(body);
    setSave({ phase: 'saving' });
    try {
      const reply = await saveAnswersDraft(run.id, { expect: view.fingerprint, ...body }, controller.signal);
      if (!mounted.current || controller.signal.aborted) return false;
      saved.current = key;
      setPrompt(reply.prompt);
      setTooLong(null);
      setSave({ phase: 'saved', at: reply.draft.updatedAt });
      return true;
    } catch (err) {
      if (!mounted.current || controller.signal.aborted) return false;
      const reason = tooLongReason(err);
      if (reason !== null) {
        // Rien n'est écrit : la saisie reste à l'écran, l'aperçu disparaît et l'envoi se coupe.
        setTooLong(reason);
        setPrompt(null);
        setSave({ phase: 'error', message: 'consigne trop longue' });
        return false;
      }
      if (isChanged(err)) onStale();
      else if (err instanceof ApiError && err.status === 409) reload();
      setSave({ phase: 'error', message: err instanceof ApiError && err.reason ? err.reason : err instanceof Error ? err.message : String(err) });
      return false;
    } finally {
      if (pending.current === controller) pending.current = null;
    }
  };
  const flushRef = useRef(flush);
  flushRef.current = flush;
  const staleRef = useRef(stale);
  staleRef.current = stale;

  // « Envoyer à… » (#30) part avec le brouillon enregistré : vrai s'il l'est déjà ; sinon on écrit tout de suite (le PUT en vol
  // est remplacé par celui-ci) et on rend faux sur questions changées, consigne trop longue ou erreur.
  useEffect(
    () =>
      registerDraftFlush(run.id, async () => {
        if (JSON.stringify(toDraftPayload(latest.current)) === saved.current && pending.current === null) return true;
        if (staleRef.current) return false;
        return flushRef.current();
      }),
    [run.id],
  );

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      // Saisie de moins de 800 ms à la fermeture de l'écran : partie quand même (réponse ignorée).
      const body = toDraftPayload(latest.current);
      if (JSON.stringify(body) !== saved.current && bytesOf(body.note) <= MAX_NOTE_BYTES) {
        saveAnswersDraft(run.id, { expect: view.fingerprint, ...body }).catch(() => undefined);
      }
    };
  }, [run.id, view.fingerprint]);

  // Brouillon : 800 ms après la dernière saisie (la navigation seule n'écrit rien).
  useEffect(() => {
    if (stale || busy || draftKey === saved.current) return;
    const timer = window.setTimeout(() => {
      // Déjà écrit entre-temps (envoi, récap) : rien à refaire.
      if (JSON.stringify(toDraftPayload(latest.current)) !== saved.current) void flushRef.current();
    }, SAVE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [draftKey, stale, busy]);

  // Récap : l'aperçu de la consigne vient du PUT ; sans aperçu ou avec une saisie en attente, on enregistre tout de suite.
  useEffect(() => {
    if (!state.recap || stale || busy) return;
    if (prompt === null || draftKey !== saved.current) void flushRef.current();
  }, [state.recap]);

  // La question affichée change et le focus est tombé avec l'ancienne : il va au texte de la nouvelle.
  useEffect(() => {
    const focused = document.activeElement;
    const leftRecap = wasRecap.current && !state.recap;
    if (leftRecap) {
      // Retour du récap (bouton, ligne de la question courante) : le focus va toujours au texte de la question.
      headingRef.current?.focus({ preventScroll: true });
    } else if (focused === null || focused === document.body) {
      if (state.recap) titleRef.current?.focus({ preventScroll: true });
      else if (lastIndex.current !== state.current) headingRef.current?.focus({ preventScroll: true });
    }
    lastIndex.current = state.current;
    wasRecap.current = state.recap;
  }, [state.current, state.recap]);

  useEffect(() => {
    if (failure) alertRef.current?.focus();
  }, [failure]);

  const send = async (): Promise<void> => {
    if (busy || stale || noteTooLong || tooLong !== null) return;
    setBusy(true);
    setFailure(null);
    pending.current?.abort();
    try {
      const { id } = await sendAnswers(run.id, { expect: view.fingerprint, ...toPayload(latest.current) });
      if (!mounted.current) return;
      saved.current = JSON.stringify(toDraftPayload(latest.current));
      onSent?.();
      if (afterDecision(onSent !== undefined, 'navigate') === 'navigate') {
        requestTitleFocus();
        navigate(runPath(id));
      }
    } catch (err) {
      if (!mounted.current) return;
      setBusy(false);
      const reason = tooLongReason(err);
      if (reason !== null) setTooLong(reason);
      if (isChanged(err)) onStale();
      else setFailure(describe(err));
      if (err instanceof ApiError && err.status === 409) reload();
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLElement>): void => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.nativeEvent.isComposing) return;
    const target = event.target as HTMLElement;
    // Entrée maintenue : une seule validation, jamais une chaîne de recommandations validées jusqu'au récap.
    if (event.key === 'Enter' && event.repeat) {
      if (!target.closest('textarea')) event.preventDefault();
      return;
    }
    if (target.closest('textarea, input:not([type="radio"]):not([type="checkbox"]), select, [contenteditable="true"]')) return;
    // Entrée sur un bouton, un lien ou un repli : le geste de l'élément, pas la validation de la question.
    if (event.key === 'Enter' && target.closest('button, a, summary')) return;
    const action = keyAction(event.key, state, view);
    if (action === null) return;
    event.preventDefault();
    dispatch(action);
  };

  const index = state.current;
  const question = questions[index];
  const direction = index >= lastIndex.current ? 1 : -1;
  const nextLabel = index === questions.length - 1 ? 'Récapitulatif' : 'Suivante';

  // La pastille « Récap » ouvre le récapitulatif sans rien valider (contrairement à « Suivante » sur la dernière question).
  const openRecap = (): void => dispatch({ type: 'recap' });
  const noteId = `${uid}-note`;
  const noteHintId = `${uid}-notehint`;
  const titleId = `${uid}-title`;

  return (
    <section className="qpanel" data-tick="A_REPONDRE" aria-labelledby={titleId} ref={panelRef} onKeyDown={onKeyDown}>
      <header className="zone-head qpanel__head">
        <h3 className="zone-head__title qpanel__title" id={titleId} ref={titleRef} tabIndex={-1}>
          {state.recap ? 'Récapitulatif des réponses' : 'Questions de l’agent'}
        </h3>
        <span className="zone-head__count qpanel__pos" aria-live="polite">
          {state.recap ? (
            <>
              <b className="num">{open}</b>
              <span className="zone-head__unit">
                {open > 1 ? 'ouvertes' : 'ouverte'} sur {questions.length}
              </span>
            </>
          ) : totalQuestions > questions.length ? (
            <>
              <b className="num">{questions.length}</b>
              <span className="zone-head__unit">à répondre sur {totalQuestions}</span>
            </>
          ) : (
            <>
              <b className="num">Q{index + 1}</b>
              <span className="zone-head__unit">/ {questions.length}</span>
            </>
          )}
        </span>
      </header>

      {stale ? (
        <div className="qpanel__stale" role="alert">
          <StatusGlyph status="TIMEOUT" />
          <span>Les questions ont changé depuis leur affichage : l’envoi est coupé.</span>
          <button type="button" className="btn btn--sm" onClick={onReload}>
            Recharger
          </button>
        </div>
      ) : null}

      <SendWarnings warnings={run.send?.warnings ?? []} />
      <PreviousSends run={run} sends={sends} />
      <SendHistory run={run} />

      <Track questions={questions} state={state} ranks={ranks} onGo={(at) => dispatch({ type: 'go', index: at })} onRecap={openRecap} />

      {state.recap ? (
        <div className="qpanel__recap">
          <RecapList questions={questions} state={state} ranks={ranks} untreatedBy={(id) => untreatedTarget(run, id)} onGo={(at) => dispatch({ type: 'go', index: at })} />
          <div className="field qpanel__note">
            <label className="field__label" htmlFor={noteId}>
              Note pour l’agent (facultative)
            </label>
            <textarea
              id={noteId}
              className="input input--area"
              rows={3}
              value={state.note}
              aria-invalid={noteTooLong ? true : undefined}
              aria-describedby={noteHintId}
              spellCheck
              onChange={(event) => dispatch({ type: 'note', text: clean(event.target.value) })}
            />
            <p className="field__hint" id={noteHintId} data-invalid={noteTooLong ? 'true' : undefined}>
              {noteTooLong
                ? `Note trop longue : 8 Ko au plus (${Math.ceil(noteBytes / 1024)} Ko).`
                : noteBytes >= NOTE_COUNTER_FROM
                  ? `${(noteBytes / 1024).toFixed(1)} Ko sur 8 Ko.`
                  : 'Ajoutée après les réponses, dans la consigne qu’iZy OS génère. 8 Ko au plus.'}
            </p>
          </div>
          <details className="qfold qpanel__preview">
            <summary>Aperçu de la consigne envoyée</summary>
            {prompt === null ? (
              <p className="qpanel__muted">{save.phase === 'saving' ? 'Préparation de l’aperçu…' : 'L’aperçu suit le premier enregistrement du brouillon.'}</p>
            ) : (
              <pre className="qpanel__prompt">{prompt}</pre>
            )}
          </details>
        </div>
      ) : question ? (
        <motion.div
          key={question.id}
          className="qpanel__stage"
          initial={{ opacity: 0, x: direction * 14 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.2, ease: [0.2, 0.8, 0.2, 1] }}
        >
          <QuestionCard
            runId={run.id}
            question={question}
            position={ranks[question.id] ?? index + 1}
            total={totalQuestions}
            entry={state.entries[question.id]}
            untreatedBy={untreatedTarget(run, question.id)}
            dispatch={dispatch}
            headingRef={headingRef}
          />
          <p className="qpanel__keys" aria-hidden="true">
            <kbd className="kbd">1</kbd>…<kbd className="kbd">9</kbd> choisir · <kbd className="kbd">Entrée</kbd> valider ·{' '}
            <kbd className="kbd">←</kbd>
            <kbd className="kbd">→</kbd> naviguer
          </p>
        </motion.div>
      ) : null}

      <ClosedQuestions run={run} />

      <Ignored items={view.items.filter((item) => item.issue !== null)} />

      <div className="qpanel__bar" aria-busy={busy}>
        <p className="qpanel__save" role="status" data-phase={save.phase}>
          {save.phase === 'saving' ? 'Enregistrement du brouillon…' : null}
          {save.phase === 'saved' ? (
            <>
              Brouillon enregistré à <span className="num">{formatClock(save.at)}</span>
            </>
          ) : null}
          {save.phase === 'error' ? `Brouillon non enregistré : ${sentence(save.message)}.` : null}
          {save.phase === 'idle' ? 'Brouillon enregistré à chaque saisie.' : null}
        </p>
        {tooLong !== null ? (
          <p className="qpanel__toolong" role="alert">
            Envoi coupé : {sentence(tooLong)}.
          </p>
        ) : null}
        <div className="qpanel__actions">
          {/* Classer ne vaut que pour un A_REPONDRE : sur un A_VALIDER, la même marque refuserait les propositions. */}
          {run.status === 'A_REPONDRE' ? <Classify run={run} reload={reload} onClassified={onClassified} /> : null}
          <button
            type="button"
            className="btn btn-soft"
            title="Reprendre la recommandation de l’agent pour chaque question sans réponse"
            onClick={() => dispatch({ type: 'acceptAll' })}
          >
            Tout accepter
          </button>
          {state.recap ? (
            <>
              <button type="button" className="btn" onClick={() => dispatch({ type: 'prev' })}>
                Retour aux questions
              </button>
              <button
                type="button"
                className="btn btn--primary qpanel__send"
                aria-disabled={busy || stale || noteTooLong || tooLong !== null ? 'true' : undefined}
                onClick={() => void send()}
              >
                {busy ? <Spinner /> : null}
                {busy ? 'Envoi…' : open > 0 ? `Envoyer (${plural(open, 'ouverte', 'ouvertes')})` : 'Envoyer les réponses'}
              </button>
            </>
          ) : question ? (
            <>
              <button type="button" className="btn" aria-disabled={index === 0 ? 'true' : undefined} onClick={() => dispatch({ type: 'prev' })}>
                Précédente
              </button>
              <button type="button" className="btn" onClick={() => dispatch({ type: 'state', id: question.id, state: 'plus-tard' })}>
                Plus tard
              </button>
              <button type="button" className="btn btn--primary" onClick={() => dispatch({ type: 'next' })}>
                {nextLabel}
              </button>
            </>
          ) : null}
        </div>
      </div>

      <div className="qpanel__alert" role="alert" tabIndex={-1} ref={alertRef}>
        {failure ? (
          <>
            <span>{failure.message}</span>
            {failure.runId ? (
              <Link to={runPath(failure.runId)} className="qpanel__alertlink">
                Voir le run en cours
              </Link>
            ) : null}
          </>
        ) : null}
      </div>
    </section>
  );
}

/**
 * Envois antérieurs (suite finie en ECHEC, TIMEOUT ou ARRETE), le plus récent d'abord : date, lien vers la suite et son
 * statut quand le détail le connaît (`children`), sans statut sinon.
 */
function PreviousSends({ run, sends }: { run: RunDetail; sends: PreviousSend[] }) {
  if (sends.length === 0) return null;
  return (
    <ul className="qpanel__previous" aria-label="Envois précédents">
      {sends.map((send) => {
        const child = send.childRunId === null ? undefined : run.children?.find((ref) => ref.id === send.childRunId);
        return (
          <li key={`${send.sentAt}-${send.childRunId ?? ''}`}>
            Envoi précédent le <span className="num">{formatDate(send.sentAt)}</span>
            {send.childRunId ? (
              <>
                {' '}
                :{' '}
                <Link to={runPath(send.childRunId)} className="qcard__link">
                  voir la suite
                </Link>
                {child ? ` (${statusLabel(child.status)})` : null}
              </>
            ) : null}
            .
          </li>
        );
      })}
    </ul>
  );
}

/** Questions écartées par l'analyse (`issue`) : listées, jamais répondables. */
function Ignored({ items }: { items: Question[] }) {
  if (items.length === 0) return null;
  return (
    <details className="qignored">
      <summary>{plural(items.length, 'question ignorée', 'questions ignorées')} : mal formée{items.length > 1 ? 's' : ''} dans le compte rendu</summary>
      <ul>
        {items.map((question) => (
          <li key={`${question.n}-${question.id}`}>
            <span className="num">n° {question.n}</span> {question.text || '(texte absent)'} : {lowerFirst(sentence(question.issue ?? ''))}.
          </li>
        ))}
      </ul>
    </details>
  );
}

/**
 * Lecture seule : réponses déjà envoyées, classées sans réponse, ou envoi impossible (raison écrite). Hors réponses
 * envoyées, un A_REPONDRE avec questions exploitables garde « Classer sans répondre » (session expirée, autre poste…).
 * Origine verrouillée par un envoi à une autre action (#30) : le récapitulatif des brouillons, grisé, sans rien de cliquable.
 */
function ReadOnly({ run, view, reload, ranks, onClassified }: { run: RunDetail; view: QuestionsView; reload: () => void; ranks: Record<string, number>; onClassified?: () => void }) {
  const state = initialState(view, view.draft, view.inherited);
  const questions = state.order.map((id) => view.items.find((item) => item.id === id) as Question);
  const sent = view.draft?.sentAt ? view.draft : null;
  const answerable = view.answerable;
  // Sur un A_VALIDER, la marque `refused` est le refus des propositions, pas un classement des questions.
  const classed = run.status === 'A_REPONDRE' && run.decision?.outcome === 'refused';
  const locked = run.send?.lock.locked === true;
  const reason = classed || locked ? null : answerable === null ? 'ce run n’a pas de session à reprendre' : answerable.ok ? null : answerable.reason;
  const classifiable = !sent && !locked && run.status === 'A_REPONDRE' && questions.length > 0 && !(run.childrenCount ?? 0);
  return (
    <section className="qpanel" data-tick="A_REPONDRE" data-locked={locked ? 'true' : undefined} aria-labelledby="questions-title">
      <header className="zone-head qpanel__head">
        <h3 className="zone-head__title" id="questions-title">
          Questions de l’agent
        </h3>
        <span className="zone-head__count">
          <b className="num">{questions.length}</b>
          <span className="zone-head__unit">{questions.length > 1 ? 'questions' : 'question'}</span>
        </span>
      </header>
      {locked ? (
        <p className="qpanel__locked">
          <RunLockIcon />
          <span>
            Lecture seule : {run.send?.lock.state === 'running' ? 'les questions sont en révision' : 'la révision attend sa validation'}. Brouillons
            gardés tels qu’envoyés.
          </span>
        </p>
      ) : sent ? (
        <p className="qpanel__done">
          <StatusGlyph status="OK" />
          <span>
            Réponses envoyées le <span className="num">{formatDate(sent.sentAt)}</span>
            {sent.childRunId ? (
              <>
                {' '}
                :{' '}
                <Link to={runPath(sent.childRunId)} className="qcard__link">
                  voir la suite
                </Link>
              </>
            ) : null}
            .
          </span>
        </p>
      ) : reason ? (
        <p className="qpanel__readonly">Lecture seule : {sentence(reason)}.</p>
      ) : null}
      <SendWarnings warnings={run.send?.warnings ?? []} />
      <PreviousSends run={run} sends={earlierSends(view.draft, false)} />
      <SendHistory run={run} />
      {classifiable || classed ? <Classify run={run} reload={reload} onClassified={onClassified} /> : null}
      {questions.length > 0 ? (
        locked ? (
          <DraftRecap questions={questions} answers={view.draft?.answers ?? null} ranks={ranks} />
        ) : (
          <RecapList questions={questions} state={state} onGo={null} ranks={ranks} untreatedBy={(id) => untreatedTarget(run, id)} />
        )
      ) : null}
      <ClosedQuestions run={run} />
      <Ignored items={view.items.filter((item) => item.issue !== null)} />
    </section>
  );
}

/**
 * Panneau des questions d'un run A_REPONDRE (#29), sous le compte rendu, au-dessus de ses gestes. Saisie quand l'envoi
 * est possible (`answerable.ok`), lecture seule sinon. Les questions affichées sont figées à l'ouverture : si celles du
 * serveur changent (empreinte), l'envoi se coupe et « Recharger » repart de la nouvelle version. Une saisie fermée puis
 * rouverte (classement posé puis annulé) repart de la vue fraîche, donc du brouillon réellement enregistré (`syncPanel`).
 */
export function QuestionsPanel({ run, reload, onSent, onClassified }: { run: RunDetail; reload: () => void; onSent?: () => void; onClassified?: () => void }) {
  const full = run.questions ?? null;
  // Questions qu'une révision validée a fermées (#30) : hors de la saisie, du récapitulatif et de la charge utile ; l'empreinte reste celle servie.
  const live = useMemo(() => (full === null ? null : withoutTreated(full, run.questionStates)), [full, run.questionStates]);
  const { ranks, total } = useMemo(() => (full === null ? { ranks: {}, total: 0 } : ranksOf(full)), [full]);
  const lockTarget = run.send?.lock.locked ? (run.send.lock.targetRunId ?? null) : null;
  const [sync, setSync] = useState<PanelSync>(() => syncPanel(EMPTY_PANEL, live));
  const [refused, setRefused] = useState(false);
  // Ajustement pendant le rendu (pas dans un effet) : la saisie rouverte ne se monte jamais sur la vue figée périmée.
  const next = syncPanel(sync, live);
  if (next !== sync) {
    setSync(next);
    if (next.generation !== sync.generation) setRefused(false);
  }
  const { shown, generation } = next;
  if (live === null || shown === null) return null;

  const stale = refused || live.fingerprint !== shown.fingerprint;
  const adopt = (): void => {
    setSync((prev) => adoptPanel(prev, live));
    setRefused(false);
    reload();
  };

  const error = live.error ? (
    <p className="qpanel__warn" role="alert">
      Le bloc des questions de ce compte rendu est illisible : {lowerFirst(sentence(live.error))}. Le compte rendu reste lisible
      {run.continuable?.ok ? ', et « Continuer » reste disponible pour répondre à la main' : ''}.
    </p>
  ) : null;
  return (
    <>
      {error}
      {lockTarget !== null ? <LockBand run={run} targetId={lockTarget} /> : null}
      {next.formOpen ? (
        <AnswerForm
          key={generation}
          run={run}
          view={shown}
          stale={stale}
          onStale={() => setRefused(true)}
          onReload={adopt}
          reload={reload}
          sends={earlierSends(live.draft, true)}
          ranks={ranks}
          totalQuestions={total}
          onSent={onSent}
          onClassified={onClassified}
        />
      ) : live.items.length > 0 || (full !== null && full.items.length > 0) ? (
        <ReadOnly run={run} view={live} reload={reload} ranks={ranks} onClassified={onClassified} />
      ) : null}
    </>
  );
}
