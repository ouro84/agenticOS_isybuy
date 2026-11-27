import { useEffect, useId, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { menuTakesEscape } from '../historyToolbar.ts';
import { normalizeText } from '../text.ts';
import type { RunsSubjectRef } from '../api.ts';
import { FolderIcon } from './SubjectIcons.tsx';

interface Props {
  /** Identifiant du sujet choisi (`subject=` de l'URL), ou chaîne vide. */
  value: string;
  /** Sujets lisibles, actifs d'abord (ordre du serveur). */
  subjects: readonly RunsSubjectRef[];
  onChange: (id: string) => void;
}

/**
 * Filtre Sujet de l'Historique (ADR-0034 §4, D84), toujours visible dans la barre : un bouton qui ouvre une liste avec
 * saisie (« Tous les sujets », les actifs, puis les clos sous un séparateur). Un sujet de l'URL absent de la liste garde
 * le filtre et s'affiche par son identifiant brut. Les titres viennent d'un `sujet.yaml` : texte brut, jamais interprété.
 * Flèche bas depuis la saisie entre dans la liste, Échap referme et rend le focus au bouton.
 */
export function SubjectFilter({ value, subjects, onChange }: Props) {
  const popId = useId();
  const labelId = useId();
  const valueId = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (event: PointerEvent): void => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open]);

  const known = subjects.find((subject) => subject.id === value);
  const current = value === '' ? 'Tous les sujets' : (known?.title ?? value);

  const needle = normalizeText(query.trim());
  const matches = (subject: RunsSubjectRef): boolean => needle === '' || normalizeText(`${subject.title} ${subject.id}`).includes(needle);
  const active = subjects.filter((subject) => subject.status === 'actif' && matches(subject));
  const closed = subjects.filter((subject) => subject.status !== 'actif' && matches(subject));
  const unknown = value !== '' && !known && (needle === '' || normalizeText(value).includes(needle));

  const close = (focusButton: boolean): void => {
    setOpen(false);
    setQuery('');
    if (focusButton) buttonRef.current?.focus();
  };
  const choose = (id: string): void => {
    onChange(id);
    close(true);
  };

  const items = (): HTMLButtonElement[] => Array.from(listRef.current?.querySelectorAll<HTMLButtonElement>('button') ?? []);
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (menuTakesEscape(event.key, open)) {
      event.preventDefault();
      close(true);
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const buttons = items();
    const index = buttons.findIndex((button) => button === document.activeElement);
    if (event.target === inputRef.current) {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        buttons[0]?.focus();
      }
      return;
    }
    event.preventDefault();
    if (event.key === 'ArrowDown') buttons[Math.min(index + 1, buttons.length - 1)]?.focus();
    else if (index <= 0) inputRef.current?.focus();
    else buttons[index - 1]?.focus();
  };

  const entry = (id: string, label: string, note?: string) => (
    <li key={id || 'tous'}>
      <button type="button" className="sfilter__item" aria-pressed={value === id} onClick={() => choose(id)}>
        <span className="sfilter__label">{label}</span>
        {note ? <span className="sfilter__note">{note}</span> : null}
      </button>
    </li>
  );

  return (
    <div
      className={`seg history-seg hsel sfilter${value ? ' hsel--on' : ''}`}
      ref={rootRef}
      onKeyDown={onKeyDown}
      onBlur={(event) => {
        if (open && !event.currentTarget.contains(event.relatedTarget)) close(false);
      }}
    >
      <FolderIcon className="icon hsel__icon" />
      <span className="seg__label" id={labelId}>
        Sujet
      </span>
      <button
        type="button"
        className="sfilter__btn"
        ref={buttonRef}
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls={open ? popId : undefined}
        aria-labelledby={`${labelId} ${valueId}`}
        onClick={() => (open ? close(false) : setOpen(true))}
      >
        <span className="sfilter__value" id={valueId} title={current}>
          {current}
        </span>
        <svg className="icon sfilter__chev" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
          <path d="m5 8 5 5 5-5" />
        </svg>
      </button>
      {open ? (
        <div className="sfilter__pop" id={popId} role="group" aria-label="Choisir un sujet">
          <input
            ref={inputRef}
            className="input sfilter__input"
            type="search"
            value={query}
            maxLength={80}
            placeholder="Chercher un sujet"
            aria-label="Chercher un sujet"
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => setQuery(event.target.value)}
          />
          <ul className="sfilter__list" ref={listRef}>
            {needle === '' ? entry('', 'Tous les sujets') : null}
            {unknown ? entry(value, value, 'sujet inconnu') : null}
            {active.map((subject) => entry(subject.id, subject.title !== '' ? subject.title : subject.id))}
            {closed.length > 0 ? (
              <li className="sfilter__sep">
                <span>Sujets clos</span>
              </li>
            ) : null}
            {closed.map((subject) => entry(subject.id, subject.title !== '' ? subject.title : subject.id, 'clos'))}
            {active.length === 0 && closed.length === 0 && !unknown ? (
              <li className="sfilter__none">{subjects.length === 0 ? 'Aucun sujet pour l’instant.' : 'Aucun sujet ne correspond.'}</li>
            ) : null}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
