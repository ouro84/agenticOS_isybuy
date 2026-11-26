// Dialogue « Nouveau sujet » (#38, ADR-0037), variante A de la maquette : un seul écran compact (D168).
// Composant autonome : l'écran qui l'ouvre garde `open`, lui passe les parcours du registre et navigue vers le sujet créé.
// Toute la logique de saisie (validation, id d'aperçu, clés Jira, lecture des refus) est dans createSubjectModel.ts.
import * as Dialog from '@radix-ui/react-dialog';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent, KeyboardEvent, MutableRefObject } from 'react';
import { createSubject } from '../api.ts';
import type { ActionsJourney } from '../api.ts';
import {
  MAX_DOCUMENTS, MAX_JIRA_KEYS, MAX_TITLE, JIRA_KEY_PATTERN, addJiraKeys, describeCreateError, errorOrder, previewId, validateCreateSubject,
} from '../createSubjectModel.ts';
import type { CreateErrorView } from '../createSubjectModel.ts';
import { restoreCreateOpener } from '../palette.ts';
import { CloseIcon, Spinner } from './Icons.tsx';
import { StatusGlyph } from './StatusGlyph.tsx';
import '../createSubject.css';

export interface CreateSubjectProps {
  open: boolean;
  /** Fermeture demandée (Échap, Annuler, croix, clic dehors) ; jamais appelée pendant l'envoi. */
  onOpenChange: (open: boolean) => void;
  /** Parcours du registre (`useActions().data?.journeys`) ; null tant qu'ils se chargent, [] si aucun. */
  journeys: ActionsJourney[] | null;
  /** Sujet créé : l'écran ouvrant navigue vers `subjectPath(id)`. Le dialogue se ferme de lui-même avant l'appel, sans rendre le focus. */
  onCreated: (id: string) => void;
  /** Le serveur dit que le parcours a quitté le registre : relire la liste (`reload` du hook). Facultatif. */
  onJourneysStale?: () => void;
  /** Titre prérempli à l'ouverture (ex. recherche de la palette). Facultatif. */
  initialTitle?: string;
}

interface Guard {
  busy: boolean;
  dirty: boolean;
  created: boolean;
}

interface DocRow {
  key: number;
  title: string;
  url: string;
}

const lengthOf = (text: string): number => Array.from(text).length;
const iconBase = { viewBox: '0 0 20 20', 'aria-hidden': true, focusable: false } as const;

function PlusIcon() {
  return (
    <svg className="icon" {...iconBase}>
      <path d="M10 4.5v11M4.5 10h11" />
    </svg>
  );
}

function LockIcon() {
  return (
    <svg className="icon" {...iconBase}>
      <rect x="4.5" y="9" width="11" height="7.5" rx="1" />
      <path d="M7 9V6.5a3 3 0 0 1 6 0V9" />
    </svg>
  );
}

const stepsText = (journey: ActionsJourney): string => `${journey.steps.length} ${journey.steps.length > 1 ? 'étapes' : 'étape'}`;

export function CreateSubject({ open, onOpenChange, journeys, onCreated, onJourneysStale, initialTitle }: CreateSubjectProps) {
  const guard = useRef<Guard>({ busy: false, dirty: false, created: false });
  // Le composant reste monté entre deux ouvertures : « créé » d'une ouverture ne doit pas faire croire à la suivante qu'un sujet est créé.
  useEffect(() => {
    if (open) guard.current.created = false;
  }, [open]);

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next && guard.current.busy) return;
        onOpenChange(next);
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="sdlg-scrim" />
        <Dialog.Content
          className="sdlg"
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            document.getElementById('csd-title')?.focus();
          }}
          onCloseAutoFocus={(event) => {
            // Sujet créé : l'écran ouvrant déplace le focus lui-même (titre de la page du sujet). Sinon, sans déclencheur Radix
            // laisserait le focus sur le corps de la page : on le rend à l'élément qui a ouvert le dialogue.
            event.preventDefault();
            if (!guard.current.created) restoreCreateOpener();
          }}
          onInteractOutside={(event) => {
            // Un clic à côté ne doit pas perdre une saisie.
            if (guard.current.busy || guard.current.dirty) event.preventDefault();
          }}
        >
          <CreateSubjectBody
            guard={guard}
            journeys={journeys}
            initialTitle={initialTitle ?? ''}
            onCreated={(id) => {
              guard.current.created = true;
              onOpenChange(false);
              onCreated(id);
            }}
            onJourneysStale={onJourneysStale}
          />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

interface BodyProps {
  guard: MutableRefObject<Guard>;
  journeys: ActionsJourney[] | null;
  initialTitle: string;
  onCreated: (id: string) => void;
  onJourneysStale?: () => void;
}

function CreateSubjectBody({ guard, journeys, initialTitle, onCreated, onJourneysStale }: BodyProps) {
  const [title, setTitle] = useState(initialTitle);
  const [journeyChoice, setJourneyChoice] = useState<string | null>(null);
  const [jira, setJira] = useState<string[]>([]);
  const [jiraDraft, setJiraDraft] = useState('');
  const [jiraNote, setJiraNote] = useState<string | null>(null);
  const [docs, setDocs] = useState<DocRow[]>([]);
  const [attempted, setAttempted] = useState(false);
  const [focusTick, setFocusTick] = useState(0);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<CreateErrorView | null>(null);
  const nextKey = useRef(1);
  const summaryRef = useRef<HTMLDivElement>(null);
  const alertRef = useRef<HTMLDivElement>(null);
  const jiraInput = useRef<HTMLInputElement>(null);
  const abort = useRef<AbortController | null>(null);
  const today = useMemo(() => new Date(), []);

  useEffect(() => () => abort.current?.abort(), []);

  const journeyIds = useMemo(() => (journeys ?? []).map((journey) => journey.id), [journeys]);
  // Un parcours choisi qui a quitté la liste (relue après un refus) ne compte plus comme choisi.
  const journeyId = journeyChoice !== null && journeyIds.includes(journeyChoice) ? journeyChoice : null;

  // Les clés en cours de frappe comptent : sortir du champ ou valider les ajoute.
  const allJira = useMemo(() => addJiraKeys(jira, jiraDraft).keys, [jira, jiraDraft]);
  const form = useMemo(
    () => ({ title, journeyId, journeyIds, jira: allJira, documents: docs.map(({ title: t, url }) => ({ title: t, url })) }),
    [title, journeyId, journeyIds, allJira, docs],
  );
  const validation = useMemo(() => validateCreateSubject(form), [form]);
  const errors = validation.ok ? {} : validation.errors;
  const shown = attempted ? errors : {};
  const ordered = errorOrder(shown);
  const loading = journeys === null;

  guard.current.dirty = title !== initialTitle || jira.length > 0 || jiraDraft !== '' || docs.length > 0 || journeyChoice !== null;

  useEffect(() => {
    if (focusTick > 0) summaryRef.current?.focus();
  }, [focusTick]);
  useEffect(() => {
    if (failure) alertRef.current?.focus();
  }, [failure]);

  const idPreview = previewId(title, today);
  const count = lengthOf(title.trim());

  function commitJira(raw: string): void {
    const result = addJiraKeys(jira, raw);
    setJira(result.keys);
    setJiraNote(result.ignored > 0 ? `${MAX_JIRA_KEYS} clés au plus : ${result.ignored} ${result.ignored > 1 ? 'clés laissées' : 'clé laissée'}.` : null);
  }

  function onJiraChange(event: ChangeEvent<HTMLInputElement>): void {
    const value = event.target.value.toUpperCase();
    // Un séparateur tapé ou collé valide ce qui précède ; ce qui suit le dernier séparateur reste en cours de frappe.
    const cut = Math.max(value.lastIndexOf(' '), value.lastIndexOf(','), value.lastIndexOf(';'), value.lastIndexOf('\n'));
    if (cut < 0) {
      setJiraDraft(value);
      return;
    }
    commitJira(value.slice(0, cut + 1));
    setJiraDraft(value.slice(cut + 1));
  }

  function onJiraKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    if (event.key === 'Enter' && !event.ctrlKey && !event.metaKey && jiraDraft.trim() !== '') {
      event.preventDefault();
      commitJira(jiraDraft);
      setJiraDraft('');
    } else if (event.key === 'Backspace' && jiraDraft === '' && jira.length > 0) {
      setJira(jira.slice(0, -1));
    }
  }

  function addDoc(): void {
    if (docs.length >= MAX_DOCUMENTS) return;
    const key = nextKey.current++;
    setDocs([...docs, { key, title: '', url: '' }]);
    // Le champ naît après le rendu : le focus l'attend.
    window.setTimeout(() => document.getElementById(`csd-doc-${key}-t`)?.focus(), 0);
  }

  const patchDoc = (key: number, patch: Partial<DocRow>): void => setDocs(docs.map((row) => (row.key === key ? { ...row, ...patch } : row)));

  function fieldId(field: string): string {
    if (field === 'title') return 'csd-title';
    if (field === 'journeyId') return 'csd-journey';
    if (field === 'jira') return 'csd-jira';
    if (field === 'documents') return 'csd-add-doc';
    const [, index, kind] = field.split('.');
    const row = docs[Number(index)];
    return row ? `csd-doc-${row.key}-${kind === 'title' ? 't' : 'u'}` : 'csd-add-doc';
  }

  async function submit(): Promise<void> {
    if (guard.current.busy || loading) return;
    setAttempted(true);
    if (jiraDraft.trim() !== '') {
      setJira(allJira);
      setJiraDraft('');
    }
    if (!validation.ok) {
      setFailure(null);
      setFocusTick((tick) => tick + 1);
      return;
    }
    guard.current.busy = true;
    setBusy(true);
    setFailure(null);
    const controller = new AbortController();
    abort.current = controller;
    try {
      const { id } = await createSubject(validation.payload, controller.signal);
      guard.current.busy = false;
      onCreated(id);
    } catch (err) {
      if (controller.signal.aborted) return;
      guard.current.busy = false;
      setBusy(false);
      const view = describeCreateError(err);
      setFailure(view);
      if (view.kind === 'parcours-inconnu') {
        setJourneyChoice(null);
        onJourneysStale?.();
      }
    }
  }

  function onSubmit(event: FormEvent): void {
    event.preventDefault();
    void submit();
  }

  function onFormKeyDown(event: KeyboardEvent<HTMLFormElement>): void {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      void submit();
    }
  }

  // Résumé « trop de liens » seul : sans ligne fautive, l'erreur se pose sous le bouton d'ajout.
  const onlyDocsError = ordered.some((item) => item.field === 'documents');
  const journeyError = shown.journeyId;
  const titleError = shown.title;
  const jiraError = shown.jira;
  const submitLabel = busy ? 'Création…' : failure?.retry ? 'Réessayer' : 'Créer le sujet';

  return (
    <>
      <header className="sdlg__head">
        <Dialog.Title className="sdlg__title">Nouveau sujet</Dialog.Title>
        <Dialog.Close asChild>
          <button type="button" className="btn btn--ghost btn--sm btn--icon sdlg__close" aria-label="Fermer sans créer" aria-disabled={busy || undefined}>
            <CloseIcon />
          </button>
        </Dialog.Close>
      </header>

      <form className="sdlg__form" noValidate onSubmit={onSubmit} onKeyDown={onFormKeyDown} aria-busy={busy}>
        <div className="sdlg__body">
          {ordered.length > 0 ? (
            <div className="formalert" role="alert" tabIndex={-1} ref={summaryRef}>
              <strong className="formalert__title">
                <StatusGlyph status="PANNE" />
                {ordered.length > 1 ? `${ordered.length} points à reprendre` : '1 point à reprendre'}
              </strong>
              <ul>
                {ordered.map((item) => (
                  <li key={item.field}>
                    <a
                      href={`#${fieldId(item.field)}`}
                      onClick={(event) => {
                        event.preventDefault();
                        document.getElementById(fieldId(item.field))?.focus();
                      }}
                    >
                      {item.message}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <Dialog.Description className="sdlg__lede">
            Un sujet relie les runs d’un même travail. Il reste local : il passe dans Notion seulement si vous le proposez, depuis sa page.
          </Dialog.Description>

          <div className="field">
            <div className="fieldrow__head">
              <label className="field__label" htmlFor="csd-title">
                Titre
              </label>
              <span className="fieldrow__tags">
                <span className="sdlg__counter" data-over={count > MAX_TITLE ? '' : undefined}>
                  {count} / {MAX_TITLE}
                </span>
                <span className="fieldrow__tag" data-kind="required">
                  requis
                </span>
              </span>
            </div>
            <input
              id="csd-title"
              className="input"
              name="titre"
              type="text"
              maxLength={200}
              autoComplete="off"
              spellCheck
              placeholder="Ex. Relances fournisseurs automatiques"
              value={title}
              readOnly={busy}
              aria-invalid={titleError ? true : undefined}
              aria-describedby={`csd-slug${titleError ? ' csd-title-err' : ''}`}
              onChange={(event) => setTitle(event.target.value)}
            />
            <p className="slug" id="csd-slug">
              <span className="slug__k">
                <LockIcon />
                Identifiant
              </span>
              <span className="slug__v" data-empty={idPreview === null ? '' : undefined}>
                {idPreview ?? 'se déduit du titre'}
              </span>
              <span className="slug__why">Fixé à la création, non modifiable. Suffixé -2, -3… s’il est pris.</span>
            </p>
            {titleError ? <FieldError id="csd-title-err" text={titleError} /> : null}
          </div>

          <JourneyField
            journeys={journeys}
            value={journeyId}
            error={journeyError}
            busy={busy}
            onChange={setJourneyChoice}
          />

          <div className="field">
            <div className="fieldrow__head">
              <label className="field__label" htmlFor="csd-jira">
                Clés Jira
              </label>
              <span className="fieldrow__tags">
                <span className="fieldrow__tag">facultatif</span>
              </span>
            </div>
            {/* Le contour est un champ ; un clic dedans mène à la saisie. Le champ lui-même reçoit le clavier. */}
            <div className="tokens" data-invalid={jiraError ? '' : undefined} onClick={() => jiraInput.current?.focus()}>
              {jira.map((key, index) => (
                <span key={key} className="token" data-invalid={JIRA_KEY_PATTERN.test(key) ? undefined : ''}>
                  {key}
                  {index === 0 && jira.length > 1 ? <small>principale</small> : null}
                  <button
                    type="button"
                    className="token__x"
                    aria-label={`Retirer ${key}`}
                    disabled={busy}
                    onClick={(event) => {
                      event.stopPropagation();
                      setJira(jira.filter((k) => k !== key));
                      setJiraNote(null);
                      jiraInput.current?.focus();
                    }}
                  >
                    <CloseIcon />
                  </button>
                </span>
              ))}
              <input
                id="csd-jira"
                ref={jiraInput}
                className="tokens__input"
                type="text"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                placeholder={jira.length > 0 ? 'Autre clé' : 'IDT-1234, puis Entrée'}
                value={jiraDraft}
                readOnly={busy}
                aria-invalid={jiraError ? true : undefined}
                aria-describedby={`csd-jira-hint${jiraError ? ' csd-jira-err' : ''}`}
                onChange={onJiraChange}
                onKeyDown={onJiraKeyDown}
                onBlur={() => {
                  if (jiraDraft.trim() !== '') {
                    commitJira(jiraDraft);
                    setJiraDraft('');
                  }
                }}
              />
            </div>
            <p className="field__hint" id="csd-jira-hint">
              Entrée, virgule ou espace pour ajouter, {MAX_JIRA_KEYS} au plus. La première est la principale : elle préremplit les étapes du parcours.
              {jiraNote ? ` ${jiraNote}` : ''}
            </p>
            {jiraError ? <FieldError id="csd-jira-err" text={jiraError} /> : null}
          </div>

          <div className="field">
            <span className="field__label">
              Documents <span className="faint">(facultatif)</span>
            </span>
            {docs.length > 0 ? (
              <ul className="docrows">
                {docs.map((row, index) => {
                  const titleErr = shown[`documents.${index}.title`];
                  const urlErr = shown[`documents.${index}.url`];
                  return (
                    <li key={row.key} className="docrow">
                      <div className="field">
                        <label className="field__label" htmlFor={`csd-doc-${row.key}-t`}>
                          Titre du lien <span className="faint">(facultatif)</span>
                        </label>
                        <input
                          id={`csd-doc-${row.key}-t`}
                          className="input"
                          type="text"
                          placeholder="Note de cadrage"
                          value={row.title}
                          readOnly={busy}
                          aria-invalid={titleErr ? true : undefined}
                          aria-describedby={titleErr ? `csd-doc-${row.key}-te` : undefined}
                          onChange={(event) => patchDoc(row.key, { title: event.target.value })}
                        />
                        {titleErr ? <FieldError id={`csd-doc-${row.key}-te`} text={titleErr} /> : null}
                      </div>
                      <div className="field">
                        <label className="field__label" htmlFor={`csd-doc-${row.key}-u`}>
                          Adresse
                        </label>
                        <input
                          id={`csd-doc-${row.key}-u`}
                          className="input input--mono"
                          type="url"
                          inputMode="url"
                          placeholder="https://…"
                          value={row.url}
                          readOnly={busy}
                          aria-invalid={urlErr ? true : undefined}
                          aria-describedby={urlErr ? `csd-doc-${row.key}-ue` : undefined}
                          onChange={(event) => patchDoc(row.key, { url: event.target.value })}
                        />
                        {urlErr ? <FieldError id={`csd-doc-${row.key}-ue`} text={urlErr} /> : null}
                      </div>
                      <button
                        type="button"
                        className="btn btn--ghost btn--icon docrow__x"
                        aria-label={`Retirer le lien ${index + 1}`}
                        disabled={busy}
                        onClick={() => setDocs(docs.filter((d) => d.key !== row.key))}
                      >
                        <CloseIcon />
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : null}
            <div className="sdlg__addrow">
              <button
                id="csd-add-doc"
                type="button"
                className="btn btn--sm sdlg__add"
                disabled={busy || docs.length >= MAX_DOCUMENTS}
                aria-describedby={onlyDocsError ? 'csd-docs-err' : undefined}
                onClick={addDoc}
              >
                <PlusIcon />
                {docs.length > 0 ? 'Ajouter un autre lien' : 'Ajouter un lien'}
              </button>
              <span className="field__hint">Spec, maquette, page de cadrage : titre et adresse http ou https.</span>
            </div>
            {onlyDocsError && shown.documents ? <FieldError id="csd-docs-err" text={shown.documents} /> : null}
          </div>
        </div>

        <div className="sdlg__bar">
          {busy ? (
            <div className="formalert sdlg__alert" data-status="running" role="status">
              <strong className="formalert__title">
                <StatusGlyph status="EN_COURS" />
                Création en cours
              </strong>
              <span className="formalert__text">
                Le serveur lance <span className="mono">agenticos sujet new</span> ; la page du sujet s’ouvre dès qu’il répond.
              </span>
            </div>
          ) : null}
          {failure && !busy ? (
            <div className="formalert sdlg__alert" role="alert" tabIndex={-1} ref={alertRef}>
              <strong className="formalert__title">
                <StatusGlyph status="PANNE" />
                {failure.title}
              </strong>
              <span className="formalert__text">{failure.message}</span>
            </div>
          ) : null}
          <button type="submit" className="btn btn--primary" aria-busy={busy || undefined} aria-disabled={busy || loading || undefined}>
            {busy ? <Spinner /> : <PlusIcon />}
            {submitLabel}
          </button>
          <Dialog.Close asChild>
            <button type="button" className="btn btn--ghost" aria-disabled={busy || undefined}>
              Annuler
            </button>
          </Dialog.Close>
          <span className="sdlg__hint">
            <span className="kbd">Ctrl</span>
            <span className="kbd">Entrée</span> créer · <span className="kbd">Échap</span> fermer
          </span>
        </div>
      </form>
    </>
  );
}

function FieldError({ id, text }: { id: string; text: string }) {
  return (
    <p className="field__error" id={id}>
      <StatusGlyph status="PANNE" />
      <span>{text}</span>
    </p>
  );
}

interface JourneyFieldProps {
  journeys: ActionsJourney[] | null;
  value: string | null;
  error: string | undefined;
  busy: boolean;
  onChange: (id: string) => void;
}

function JourneyField({ journeys, value, error, busy, onChange }: JourneyFieldProps) {
  if (journeys === null) {
    return (
      <div className="field">
        <span className="field__label">Parcours</span>
        <p className="jfixed" role="status">
          <Spinner />
          Lecture des parcours du registre…
        </p>
      </div>
    );
  }
  if (journeys.length === 1) {
    const only = journeys[0] as ActionsJourney;
    // Un seul parcours : choisi d'office, écrit dans la charge, aucune case à cocher.
    return (
      <div className="field">
        <span className="field__label">Parcours</span>
        <p className="jfixed" id="csd-journey" tabIndex={-1}>
          <b>{only.label}</b>
          <span>
            {only.provider} · {stepsText(only)}
          </span>
          <span className="faint">(seul parcours au registre, choisi d’office)</span>
        </p>
      </div>
    );
  }
  return (
    <fieldset aria-invalid={error ? true : undefined} aria-describedby={error ? 'csd-journey-err' : undefined}>
      <legend className="sdlg__legend">
        <span className="sdlg__legend-l">Parcours</span>
        <span className="fieldrow__tag" data-kind="required">
          requis
        </span>
      </legend>
      {journeys.length === 0 ? (
        <p className="jfixed">Aucun parcours au registre.</p>
      ) : (
        <div className="jopts" role="radiogroup" aria-label="Parcours">
          {journeys.map((journey, index) => (
            <label key={journey.id} className="jopt">
              <input
                type="radio"
                name="parcours"
                value={journey.id}
                id={index === 0 ? 'csd-journey' : undefined}
                checked={value === journey.id}
                disabled={busy}
                onChange={() => onChange(journey.id)}
              />
              <span className="jopt__l">{journey.label}</span>
              <span className="jopt__s">
                {journey.provider} · {stepsText(journey)}
              </span>
            </label>
          ))}
        </div>
      )}
      {error ? <FieldError id="csd-journey-err" text={error} /> : null}
    </fieldset>
  );
}
