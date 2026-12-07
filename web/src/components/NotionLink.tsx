// Bloc Notion d'un sujet (#38, ADR-0037), placement « dans l'en-tête » (D169) : il change avec l'état calculé par le serveur
// (`notionLink`). Toute la logique (libellés, états, lecture des refus) est dans notionLinkModel.ts. Sujet simplement local
// (#131) : une pastille « sans Notion · Proposer dans Notion » parmi les liens. Proposition en cours, à valider, refusée,
// en échec, item à rattacher : une ligne sous les liens. Une fois rattaché, rien ici : la pastille Notion porte le statut.
import { useEffect, useId, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { linkNotion, proposeInNotion } from '../api.ts';
import type { SubjectDetail } from '../api.ts';
import { formatDate } from '../format.ts';
import { PROPOSE_LABEL, attachLabel, attachUrlProblem, describeNotionError, notionLineView } from '../notionLinkModel.ts';
import type { NotionErrorView } from '../notionLinkModel.ts';
import { runPath } from '../routes.ts';
import { ArrowIcon, Spinner } from './Icons.tsx';
import { Link } from './Link.tsx';
import { StatusGlyph } from './StatusGlyph.tsx';
import { DocIcon } from './SubjectIcons.tsx';
import '../notionLink.css';

const iconBase = { viewBox: '0 0 20 20', 'aria-hidden': true, focusable: false } as const;

function SendIcon() {
  return (
    <svg className="icon" {...iconBase}>
      <path d="M3 10 17 3l-4 14-3.5-5.5z" />
      <path d="m9.5 11.5 3.5-4" />
    </svg>
  );
}

function ChainIcon() {
  return (
    <svg className="icon" {...iconBase}>
      <path d="M8.5 11.5a3 3 0 0 0 4.2 0l2.6-2.6a3 3 0 0 0-4.2-4.2L10 5.8" />
      <path d="M11.5 8.5a3 3 0 0 0-4.2 0L4.7 11.1a3 3 0 0 0 4.2 4.2L10 14.2" />
    </svg>
  );
}

type Busy = 'propose' | 'link' | null;

export function NotionLink({ data, reload }: { data: SubjectDetail; reload: () => void }) {
  const { subject } = data;
  const link = data.notionLink;
  const uid = useId();
  const lineRef = useRef<HTMLElement | null>(null);
  const setLine = (element: HTMLElement | null): void => {
    lineRef.current = element;
  };
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<NotionErrorView | null>(null);
  const [url, setUrl] = useState('');
  const [urlError, setUrlError] = useState<string | null>(null);
  // Rattachement fait ici : la ligne s'efface au rechargement, le focus passe à la plaque Notion des liens (ou, à défaut, au titre).
  const attachedHere = useRef(false);
  const isLinked = link?.kind === 'lie';
  useEffect(() => {
    if (!isLinked || !attachedHere.current) return;
    attachedHere.current = false;
    const target = document.querySelector<HTMLElement>('[data-notion-chip]') ?? document.getElementById('subj-title');
    target?.focus({ preventScroll: true });
  }, [isLinked]);

  // Rattaché : la pastille Notion de l'en-tête porte statut et titre (infobulle), rien de plus ici.
  if (link?.kind === 'lie') return null;

  const line = notionLineView(link, { formatDate });
  if (!line) return null;

  const done = (): void => {
    setError(null);
    reload();
    lineRef.current?.focus({ preventScroll: true });
  };
  const fail = (err: unknown, action: 'propose' | 'link'): void => {
    const view = describeNotionError(err, action);
    setError(view);
    if (view.stale) reload();
  };

  const propose = async (): Promise<void> => {
    if (busy) return;
    setBusy('propose');
    setError(null);
    try {
      await proposeInNotion(subject.id);
      done();
    } catch (err) {
      fail(err, 'propose');
    } finally {
      setBusy(null);
    }
  };

  const attach = async (target: string): Promise<void> => {
    if (busy) return;
    setBusy('link');
    setError(null);
    try {
      await linkNotion(subject.id, target.trim());
      setUrl('');
      attachedHere.current = true;
      done();
    } catch (err) {
      fail(err, 'link');
    } finally {
      setBusy(null);
    }
  };

  const submitUrl = (event: FormEvent): void => {
    event.preventDefault();
    const problem = attachUrlProblem(url);
    setUrlError(problem);
    if (problem === null) void attach(url);
  };

  const sending = busy !== null;
  const urlId = `${uid}-url`;
  const hintId = `${uid}-hint`;
  const errorBlock = error ? (
    <div className="nt-line__error formalert" data-status={error.kind === 'etat' || error.kind === 'occupe' ? 'warn' : 'error'} role="alert">
      <strong className="formalert__title">{error.title}</strong>
      <span>{error.message}</span>
      {error.runId ? (
        <Link to={error.runTo ?? runPath(error.runId)} className="nt-line__run">
          {error.runLabel ?? 'Ouvrir le run en cours'}
          <ArrowIcon />
        </Link>
      ) : null}
    </div>
  ) : null;

  // Sujet simplement local : la pastille pointillée, son explication en infobulle et pour le lecteur d'écran.
  if (line.compact) {
    return (
      <>
        <span className="subj-pill subj-pill--lg" data-kind="local" ref={setLine} tabIndex={-1} title={`Sujet local : pas encore dans Notion. ${line.text ?? ''}`.trim()}>
          sans Notion
          <span aria-hidden="true">·</span>
          <button type="button" className="subj-pill__act" aria-disabled={sending || undefined} aria-busy={busy === 'propose' || undefined} aria-describedby={`${uid}-why`} onClick={() => void propose()}>
            {busy === 'propose' ? <Spinner /> : null}
            {PROPOSE_LABEL}
          </button>
          <span className="visually-hidden" id={`${uid}-why`}>
            Sujet local, pas encore dans Notion. {line.text}
          </span>
        </span>
        {errorBlock}
      </>
    );
  }

  return (
    <div className="nt-line" data-status={line.status ?? undefined} data-kind={line.kind} ref={setLine} tabIndex={-1} aria-label="Notion">
      <span className={line.status ? 'slot' : 'slot slot--empty'} data-status={line.status ?? undefined} aria-hidden="true">
        {line.status ? <StatusGlyph status={line.status} /> : <DocIcon />}
      </span>
      <div className="nt-line__text">
        <span className="nt-line__k">
          <span className="nt-line__label">Notion</span>
          <span>{line.title}</span>
        </span>
        {line.text ? <span className="nt-line__s">{line.text}</span> : null}
        {line.warning ? (
          <span className="nt-line__warn" role="status">
            <StatusGlyph status="PANNE" />
            <span>{line.warning}</span>
          </span>
        ) : null}
      </div>
      <div className="nt-line__acts">
        {line.propose ? (
          <button type="button" className="btn btn-soft btn--sm" disabled={sending} aria-busy={busy === 'propose'} onClick={() => void propose()}>
            {busy === 'propose' ? <Spinner /> : <SendIcon />}
            {PROPOSE_LABEL}
          </button>
        ) : null}
        {line.candidateUrl ? (
          <button
            type="button"
            className="btn btn--primary btn--sm btn--wrap"
            disabled={sending}
            aria-busy={busy === 'link'}
            title={line.candidateUrl}
            onClick={() => void attach(line.candidateUrl as string)}
          >
            {busy === 'link' ? <Spinner /> : <ChainIcon />}
            {attachLabel(subject.title)}
          </button>
        ) : null}
        {line.runId && line.runLabel ? (
          <Link to={line.runTo ?? runPath(line.runId)} className="nt-line__run">
            {line.runLabel}
            <ArrowIcon />
          </Link>
        ) : null}
      </div>
      {line.candidateUrl ? <p className="nt-line__url mono">{line.candidateUrl}</p> : null}
      {line.askUrl ? (
        <form className="nt-attach" noValidate onSubmit={submitUrl}>
          <div className="field">
            <label className="field__label" htmlFor={urlId}>
              Adresse de l’item Notion
            </label>
            <input
              id={urlId}
              className="input input--mono"
              type="url"
              inputMode="url"
              placeholder="https://www.notion.so/…"
              autoComplete="off"
              spellCheck={false}
              value={url}
              aria-invalid={urlError ? true : undefined}
              aria-describedby={hintId}
              onChange={(event) => {
                setUrl(event.target.value);
                if (urlError) setUrlError(null);
              }}
            />
          </div>
          <button type="submit" className="btn btn--primary btn--sm" disabled={sending} aria-busy={busy === 'link'}>
            {busy === 'link' ? <Spinner /> : <ChainIcon />}
            Rattacher
          </button>
          {urlError ? (
            <p className="field__error" id={hintId}>
              <StatusGlyph status="PANNE" />
              <span>{urlError}</span>
            </p>
          ) : (
            <p className="field__hint" id={hintId}>
              Dans Notion : ⋯ de la page, puis « Copier le lien ».
            </p>
          )}
        </form>
      ) : null}
      {errorBlock}
    </div>
  );
}
