import { useEffect, useId, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { addSubjectLink, ApiError } from '../api.ts';
import { endSentence, linkFormProblem, uploadErrorText } from '../attachmentModel.ts';
import { Spinner } from './Icons.tsx';
import { StatusGlyph } from './StatusGlyph.tsx';

interface AttachmentLinkFormProps {
  subjectId: string;
  maxBytes: number;
  /** Lien ajouté : le parent relit le sujet et le dit. */
  onAdded: (label: string) => void;
  /** Fermeture (Annuler, Échap, ou succès) : le parent rend le focus au bouton « Ajouter un lien ». */
  onClose: () => void;
}

/**
 * Formulaire d'ajout d'un lien (#76, maquette « Ajout d'un lien ») : titre facultatif, adresse. Le serveur lance
 * `agenticos sujet attach --url` ; son refus (doublon, 50 liens, adresse refusée) s'écrit sous les champs, annoncé. Le focus
 * entre sur le premier champ à l'ouverture ; Échap ferme.
 */
export function AttachmentLinkForm({ subjectId, maxBytes, onAdded, onClose }: AttachmentLinkFormProps) {
  const uid = useId();
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const titleRef = useRef<HTMLInputElement>(null);
  const urlRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    titleRef.current?.focus();
    return () => abortRef.current?.abort();
  }, []);

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (sending) return;
    const invalid = linkFormProblem(url);
    setFailure(null);
    setProblem(invalid);
    if (invalid !== null) {
      urlRef.current?.focus();
      return;
    }
    setSending(true);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const trimmed = title.trim();
      await addSubjectLink(subjectId, trimmed === '' ? { url: url.trim() } : { titre: trimmed, url: url.trim() }, controller.signal);
      onAdded(trimmed === '' ? url.trim() : trimmed);
      onClose();
    } catch (error) {
      if (controller.signal.aborted) return;
      setSending(false);
      setFailure(
        error instanceof ApiError
          ? uploadErrorText(error.status, { error: error.message, code: error.code ?? undefined, reason: error.reason ?? undefined }, maxBytes)
          : uploadErrorText(0, null, maxBytes),
      );
    }
  };

  const urlHint = `${uid}-url-hint`;
  return (
    <form
      className="pj-linkform"
      noValidate
      aria-label="Ajouter un lien"
      onSubmit={(event) => void submit(event)}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !sending) {
          event.preventDefault();
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <div className="field">
        <label className="field__label" htmlFor={`${uid}-title`}>
          Titre (facultatif)
        </label>
        <input id={`${uid}-title`} ref={titleRef} className="input" type="text" autoComplete="off" maxLength={500} value={title} onChange={(event) => setTitle(event.target.value)} />
      </div>
      <div className="field">
        <label className="field__label" htmlFor={`${uid}-url`}>
          Adresse
        </label>
        <input
          id={`${uid}-url`}
          ref={urlRef}
          className="input input--mono"
          type="url"
          inputMode="url"
          autoComplete="off"
          spellCheck={false}
          placeholder="https://…"
          value={url}
          aria-invalid={problem !== null ? true : undefined}
          aria-describedby={problem !== null ? urlHint : undefined}
          onChange={(event) => {
            setUrl(event.target.value);
            if (problem !== null) setProblem(null);
          }}
        />
        {problem !== null ? (
          <p className="field__error" id={urlHint}>
            <StatusGlyph status="PANNE" />
            <span>{problem}</span>
          </p>
        ) : null}
      </div>
      <div className="pj-linkform__btns">
        <button type="submit" className="btn btn--primary btn--sm" aria-busy={sending ? 'true' : undefined} aria-disabled={sending ? 'true' : undefined}>
          {sending ? <Spinner /> : null}
          Ajouter
        </button>
        <button
          type="button"
          className="btn btn--sm"
          aria-disabled={sending ? 'true' : undefined}
          onClick={() => {
            if (!sending) onClose();
          }}
        >
          Annuler
        </button>
      </div>
      {failure !== null ? (
        <p className="pj-err" role="alert">
          <StatusGlyph status="PANNE" />
          <span>
            <b>Lien refusé.</b> {endSentence(failure)}
          </span>
        </p>
      ) : null}
    </form>
  );
}
