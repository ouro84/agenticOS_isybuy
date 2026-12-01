// Bloc « Pièces jointes à transmettre » du formulaire de lancement (#133, ADR-0045) : liens puis fichiers du sujet choisi,
// cases à cocher, aucune cochée par défaut. Le serveur revalide la sélection ; ce bloc ne fait que la proposer.
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { fetchSubject } from '../api.ts';
import type { SubjectDocuments } from '../api.ts';
import { Link } from './Link.tsx';
import { checkAll, counterText, emptyText, missingText, pieceOptions, replaySelection, toggleSelection, uncheckAll } from '../launchPiecesModel.ts';
import { subjectPath } from '../routes.ts';
import '../launchPieces.css';

interface Props {
  subjectId: string;
  selected: string[];
  onChange: (next: string[]) => void;
  disabled: boolean;
  /** Sélection du run rejoué : appliquée une fois, quand le sujet affiché est celui du run d'origine. */
  origin: { subjectId: string; pieces: string[] } | null;
}

type Load = { state: 'loading' } | { state: 'error' } | { state: 'ready'; documents: SubjectDocuments | undefined };

export function LaunchPieces({ subjectId, selected, onChange, disabled, origin }: Props) {
  const titleId = useId();
  const counterId = useId();
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const [missing, setMissing] = useState<string[]>([]);
  const replayed = useRef(false);
  const options = useMemo(() => (load.state === 'ready' ? pieceOptions(load.documents) : []), [load]);

  useEffect(() => {
    setLoad({ state: 'loading' });
    setMissing([]);
    const controller = new AbortController();
    fetchSubject(subjectId, controller.signal)
      .then((detail) => {
        if (controller.signal.aborted) return;
        const documents = detail.documents;
        setLoad({ state: 'ready', documents });
        // Rejouer : la sélection d'origine est reprise une fois, pour le sujet d'origine seulement.
        if (origin && origin.subjectId === subjectId && !replayed.current) {
          replayed.current = true;
          const result = replaySelection(origin.pieces, pieceOptions(documents));
          onChange(result.checked);
          setMissing(result.missing);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoad({ state: 'error' });
      });
    return () => controller.abort();
  }, [subjectId, origin]);

  const chosen = new Set(selected);
  const links = options.filter((option) => option.kind === 'lien');
  const files = options.filter((option) => option.kind === 'pj');

  const row = (option: (typeof options)[number]) => (
    <li key={option.key}>
      <label className="lp-row">
        <input type="checkbox" className="lp-row__box" checked={chosen.has(option.key)} disabled={disabled} onChange={() => onChange(toggleSelection(selected, option.key, options))} />
        <span className="lp-row__name">{option.name}</span>
        <span className="lp-row__meta">{option.kind === 'lien' ? 'Lien' : option.sizeText}</span>
      </label>
    </li>
  );

  return (
    <section className="ordre__section lp" aria-labelledby={titleId}>
      <h4 className="ordre__sub" id={titleId}>
        Pièces jointes à transmettre
      </h4>
      {load.state === 'loading' ? (
        <p className="lp__note" role="status">
          Lecture des pièces du sujet…
        </p>
      ) : load.state === 'error' ? (
        <p className="lp__note" role="status">
          Les pièces du sujet n’ont pas pu être lues : le run partira sans pièce. <Link to={subjectPath(subjectId)}>Ouvrir le sujet</Link>
        </p>
      ) : options.length === 0 ? (
        <p className="lp__note">
          {emptyText()} <Link to={subjectPath(subjectId)}>Ouvrir le sujet</Link>
        </p>
      ) : (
        <>
          <div className="lp__bar">
            <p className="lp__count" id={counterId} aria-live="polite">
              {counterText(selected.length, options.length)}
            </p>
            <div className="lp__all">
              <button type="button" className="btn btn--sm btn--ghost" disabled={disabled || selected.length === options.length} onClick={() => onChange(checkAll(options))}>
                Tout cocher
              </button>
              <button type="button" className="btn btn--sm btn--ghost" disabled={disabled || selected.length === 0} onClick={() => onChange(uncheckAll())}>
                Tout décocher
              </button>
            </div>
          </div>
          <ul className="lp__list" role="group" aria-labelledby={titleId} aria-describedby={counterId}>
            {links.map(row)}
            {files.map(row)}
          </ul>
          <p className="field__hint">Rien n’est transmis tant que rien n’est coché. Les pièces cochées sont citées dans la consigne de l’agent.</p>
        </>
      )}
      {missing.length > 0 ? (
        <p className="lp__gone" role="status">
          {missingText(missing)}
        </p>
      ) : null}
    </section>
  );
}
