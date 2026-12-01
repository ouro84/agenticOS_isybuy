// Bloc « Pièces jointes à transmettre » du formulaire de lancement (#133, ADR-0045) : liens puis fichiers du sujet choisi,
// cases à cocher, aucune cochée par défaut. Replié par défaut sur une ligne de résumé ; déplié d'office pour la sélection
// d'origine de Rejouer. Filtre dès 8 pièces, liste à hauteur bornée. Le serveur revalide la sélection ; ce bloc ne fait que la proposer.
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { fetchSubject } from '../api.ts';
import type { SubjectDocuments } from '../api.ts';
import { Link } from './Link.tsx';
import {
  checkVisible, emptyText, expandedByDefault, filterOptions, goneText, missingText, pieceOptions, removeGone, replaySelection, showsFilter, summaryText,
  toggleSelection, uncheckAll,
} from '../launchPiecesModel.ts';
import { subjectPath } from '../routes.ts';
import '../launchPieces.css';

interface Props {
  subjectId: string;
  selected: string[];
  onChange: (next: string[]) => void;
  disabled: boolean;
  /** Sélection du run rejoué : appliquée une fois, quand le sujet affiché est celui du run d'origine et que rien n'est encore coché. */
  origin: { subjectId: string; pieces: string[] } | null;
  /** Incrémenté par le formulaire quand le serveur refuse une pièce (`code: 'pieces'`) : les pièces du sujet sont relues. */
  refreshKey: number;
}

type Load = { state: 'loading' } | { state: 'error' } | { state: 'ready'; documents: SubjectDocuments | undefined };

export function LaunchPieces({ subjectId, selected, onChange, disabled, origin, refreshKey }: Props) {
  const titleId = useId();
  const summaryId = useId();
  const bodyId = useId();
  const filterId = useId();
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const [missing, setMissing] = useState<string[]>([]);
  const [goneCount, setGoneCount] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const [query, setQuery] = useState('');
  const replayed = useRef(false);
  const latest = useRef(selected);
  latest.current = selected;
  const options = useMemo(() => (load.state === 'ready' ? pieceOptions(load.documents) : []), [load]);

  useEffect(() => {
    setLoad({ state: 'loading' });
    setMissing([]);
    setGoneCount(0);
    setQuery('');
    setExpanded(false);
    const controller = new AbortController();
    fetchSubject(subjectId, controller.signal)
      .then((detail) => {
        if (controller.signal.aborted) return;
        const documents = detail.documents;
        setLoad({ state: 'ready', documents });
        // Rejouer : la sélection d'origine est reprise une fois, pour le sujet d'origine seulement, et sans écraser des cases déjà cochées.
        if (origin && origin.subjectId === subjectId && !replayed.current) {
          replayed.current = true;
          if (latest.current.length === 0) {
            const result = replaySelection(origin.pieces, pieceOptions(documents));
            onChange(result.checked);
            setMissing(result.missing);
            setExpanded(expandedByDefault(origin.pieces));
          }
        }
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        // Le texte dit que le run partira sans pièce : la sélection doit le refléter.
        setLoad({ state: 'error' });
        onChange([]);
      });
    return () => controller.abort();
  }, [subjectId, origin]);

  // Refus du serveur sur une pièce (supprimée entre l'affichage et le clic) : relire les pièces et décocher celles qui n'existent plus.
  useEffect(() => {
    if (refreshKey === 0) return;
    const controller = new AbortController();
    fetchSubject(subjectId, controller.signal)
      .then((detail) => {
        if (controller.signal.aborted) return;
        const fresh = pieceOptions(detail.documents);
        const { kept, removed } = removeGone(latest.current, fresh);
        setLoad({ state: 'ready', documents: detail.documents });
        onChange(kept);
        setGoneCount(removed);
        setExpanded(true);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [refreshKey]);

  const chosen = new Set(selected);
  const visible = filterOptions(options, query, selected);
  const matched = filterOptions(options, query, []);
  const allVisibleChecked = matched.every((option) => chosen.has(option.key));
  const filtering = showsFilter(options.length);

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
          <div className="lp__head">
            <p className="lp__summary" id={summaryId} aria-live="polite">
              {summaryText(selected, options)}
            </p>
            <button type="button" className="btn btn--sm btn--ghost lp__toggle" aria-expanded={expanded} aria-controls={bodyId} onClick={() => setExpanded((open) => !open)}>
              {expanded ? 'Replier' : 'Choisir'}
            </button>
          </div>
          <div className="lp__body" id={bodyId} hidden={!expanded}>
            <div className="lp__bar">
              {filtering ? (
                <div className="lp__filter">
                  <label className="visually-hidden" htmlFor={filterId}>
                    Filtrer les pièces par nom ou adresse
                  </label>
                  <input
                    id={filterId}
                    className="input"
                    type="search"
                    value={query}
                    placeholder="Filtrer par nom"
                    autoComplete="off"
                    spellCheck={false}
                    maxLength={200}
                    disabled={disabled}
                    onChange={(event) => setQuery(event.target.value)}
                    onKeyDown={(event) => {
                      // Entrée dans le champ ne lance pas le run ; Échap efface le filtre.
                      if (event.key === 'Enter') event.preventDefault();
                      else if (event.key === 'Escape' && query) {
                        event.preventDefault();
                        event.stopPropagation();
                        setQuery('');
                      }
                    }}
                  />
                </div>
              ) : null}
              <div className="lp__all">
                <button type="button" className="btn btn--sm btn--ghost" disabled={disabled || matched.length === 0 || allVisibleChecked} onClick={() => onChange(checkVisible(selected, options, query))}>
                  {query.trim() === '' ? 'Tout cocher' : 'Cocher les affichées'}
                </button>
                <button type="button" className="btn btn--sm btn--ghost" disabled={disabled || selected.length === 0} onClick={() => onChange(uncheckAll())}>
                  Tout décocher
                </button>
              </div>
            </div>
            {visible.length === 0 ? (
              <p className="lp__note" role="status">
                Aucune pièce ne correspond au filtre.
              </p>
            ) : (
              <div className="lp__scroll" role="group" aria-labelledby={titleId} aria-describedby={summaryId}>
                <ul className="lp__list">{visible.map(row)}</ul>
              </div>
            )}
            <p className="field__hint">Rien n’est transmis tant que rien n’est coché. Les pièces cochées sont citées dans la consigne de l’agent.</p>
          </div>
        </>
      )}
      {missing.length > 0 ? (
        <p className="lp__gone" role="status">
          {missingText(missing)}
        </p>
      ) : null}
      {goneCount > 0 ? (
        <p className="lp__gone" role="status">
          {goneText(goneCount)}
        </p>
      ) : null}
    </section>
  );
}
