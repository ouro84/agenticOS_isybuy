import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { ApiError, openOutput, revealOutput } from '../api.ts';
import type { DocumentAccess, RunDetail, RunDocument, RunOutput } from '../api.ts';
import { accessOfState, fileKindText, HTML_NO_OPEN_NOTE, isMissingReason, outputErrorText, refusalExplanation, refusalText } from '../documentModel.ts';
import { EyeIcon, FileIcon, MonitorIcon } from './DocumentIcons.tsx';
import { DocumentPreview } from './DocumentPreview.tsx';
import type { DocumentGesture } from './DocumentPreview.tsx';
import { Slot } from './Hud.tsx';
import { StatusGlyph } from './StatusGlyph.tsx';
import { FolderIcon } from './SubjectIcons.tsx';
import '../documents.css';

export interface OutputRowProps {
  name: string;
  /** En minuscules avec le point, chaîne vide sans extension. */
  extension: string;
  access: DocumentAccess;
  /** Dossier relatif au `cwd` de l'action : null hors racine ou inconnu (rien d'affiché). */
  folder?: string | null;
  /** Geste en cours pour ce fichier (bouton occupé), sinon null. */
  busy: DocumentGesture | null;
  previewing: boolean;
  /** Id du bouton « nom » : le focus lui revient quand l'aperçu se ferme. */
  nameId?: string;
  /** Pastille « run » dans la sous-ligne (panneau d'un sujet, où des fichiers de runs différents se mêlent). */
  source?: boolean;
  /** Colonne entre le nom et les gestes (lien vers le run, panneau d'un sujet). */
  link?: ReactNode;
  /** Sous la ligne (versions repliées, panneau d'un sujet). */
  extra?: ReactNode;
  onPreview: () => void;
  onGesture: (gesture: DocumentGesture) => void;
}

/**
 * Une ligne de fichier produit, commune à la page d'un run et au panneau Documents d'un sujet (#98, D164 à D166). Le nom
 * est le geste principal : aperçu pour `.md .txt .json`, application Windows sinon ; deux pictogrammes doublent Ouvrir et
 * Afficher dans l'explorateur. Un fichier `.html` n'a pas de bouton Ouvrir (il peut charger des ressources distantes) et le
 * dit. Un fichier non disponible reste visible, grisé, avec son motif et une phrase ; ses boutons sont retirés (D165) :
 * rien à tenter. Aucun chemin absolu.
 */
export function OutputRow({ name, extension, access, folder = null, busy, previewing, nameId, source = false, link, extra, onPreview, onGesture }: OutputRowProps) {
  const uid = useId();
  const reason = access.reason;
  const labelId = `${uid}-label`;
  const whyId = `${uid}-why`;
  const missing = isMissingReason(reason);
  const label = <span id={labelId}>{name}</span>;
  const noOpen = reason === null && !access.open;
  return (
    <li className="doc" data-source="run" data-missing={missing ? '' : undefined} data-refused={reason !== null && !missing ? '' : undefined} data-previewing={previewing ? '' : undefined}>
      <Slot size={32} empty={reason !== null}>
        <FileIcon extension={extension} />
      </Slot>
      <span className="doc__main">
        {access.preview ? (
          <button type="button" id={nameId} className="doc__name doc__name--btn mono" aria-haspopup="dialog" title={`Aperçu dans iZy OS : ${name}`} onClick={onPreview}>
            {label}
            <EyeIcon />
            <span className="visually-hidden"> : aperçu</span>
          </button>
        ) : access.open ? (
          <button
            type="button"
            id={nameId}
            className="doc__name doc__name--btn mono"
            title={`S’ouvre dans l’application Windows : ${name}`}
            aria-busy={busy === 'open' ? 'true' : undefined}
            onClick={() => onGesture('open')}
          >
            {label}
            <MonitorIcon />
            <span className="visually-hidden"> : ouvrir dans l’application</span>
          </button>
        ) : (
          // Nom non cliquable : focalisable par programme (le focus d'un aperçu fermé seul y revient) et relié à sa raison.
          <span className="doc__name mono" id={nameId} title={name} tabIndex={nameId === undefined ? undefined : -1} aria-describedby={reason !== null ? whyId : undefined}>
            {label}
          </span>
        )}
        <span className="doc__sub">
          {source ? (
            <span className="doc-src" data-source="run">
              run
            </span>
          ) : null}
          <span className="doc__kind">{fileKindText(extension)}</span>
          {reason !== null ? (
            <span className="doc__missing">
              <StatusGlyph status="TIMEOUT" />
              {refusalText(reason)}
            </span>
          ) : null}
          {noOpen ? <span className="doc__note">{HTML_NO_OPEN_NOTE}</span> : null}
          {folder !== null ? (
            <span className="doc__path mono" title={folder === '' ? 'Racine du dossier de l’action' : folder}>
              {folder === '' ? '.\\' : `${folder}\\`}
            </span>
          ) : null}
        </span>
      </span>
      {link}
      {reason === null ? (
        <span className="doc__actions">
          {access.open ? (
            <button
              type="button"
              className="btn btn--sm doc__act"
              aria-label="Ouvrir dans l’application"
              title="Ouvrir dans l’application"
              aria-describedby={labelId}
              aria-busy={busy === 'open' ? 'true' : undefined}
              onClick={() => onGesture('open')}
            >
              <MonitorIcon />
            </button>
          ) : null}
          {access.reveal ? (
            <button
              type="button"
              className="btn btn--sm doc__act"
              aria-label="Afficher dans l’explorateur"
              title="Afficher dans l’explorateur"
              aria-describedby={labelId}
              aria-busy={busy === 'reveal' ? 'true' : undefined}
              onClick={() => onGesture('reveal')}
            >
              <FolderIcon />
            </button>
          ) : null}
        </span>
      ) : (
        <p className="doc__why" id={whyId}>
          {refusalExplanation(reason)}
        </p>
      )}
      {extra}
    </li>
  );
}

/** Id du bouton « nom » d'un fichier produit de la page d'un run : le focus y revient à la fermeture de l'aperçu. */
const runOutputNameId = (n: number): string => `run-file-${n}`;

const extensionOf = (name: string): string => {
  const dot = name.lastIndexOf('.');
  return dot >= 0 ? name.slice(dot).toLowerCase() : '';
};

/**
 * Fichier produit de la page d'un run sous la forme d'un `RunDocument` : ce que l'aperçu latéral attend. Pas de version
 * ancienne ici (on est sur ce run), étape inconnue.
 */
function asDocument(run: RunDetail, output: RunOutput, access: DocumentAccess): RunDocument {
  return {
    source: 'run',
    id: `run:${run.id}:${output.n}`,
    name: output.name,
    extension: extensionOf(output.name),
    folder: null,
    stepId: null,
    head: { runId: run.id, n: output.n, actionId: run.actionId, status: run.status, createdAt: run.createdAt, stepId: null },
    older: [],
    access,
  };
}

interface Note {
  tone: 'ok' | 'error';
  text: string;
}

/** Unité de l'en-tête : « fichiers » et, s'il y en a, le nombre d'indisponibles. */
function unitText(total: number, unavailable: number): ReactNode {
  const word = total > 1 ? 'fichiers' : 'fichier';
  if (unavailable === 0) return word;
  return (
    <>
      {word}, <b className="num">{unavailable}</b> indisponible{unavailable > 1 ? 's' : ''}
    </>
  );
}

/**
 * Section « Fichiers produits » de la page d'un run (#98) : les mêmes lignes et gestes que le panneau Documents d'un sujet,
 * sur l'état que le serveur a revalidé pour chaque fichier. Le lien brut vers `outputs/:n` n'existe plus dans l'IHM.
 */
export function RunOutputs({ run }: { run: RunDetail }) {
  const [previewN, setPreviewN] = useState<number | null>(null);
  const [busy, setBusy] = useState<{ n: number; kind: DocumentGesture } | null>(null);
  const [note, setNote] = useState<Note | null>(null);
  const busyRef = useRef(false);

  // Un succès s'efface seul ; une erreur reste jusqu'au geste suivant.
  useEffect(() => {
    if (note?.tone !== 'ok') return undefined;
    const timer = window.setTimeout(() => setNote(null), 6000);
    return () => window.clearTimeout(timer);
  }, [note]);

  const rows = run.outputs.map((output) => {
    const access = accessOfState(output.state, extensionOf(output.name));
    return { output, access, doc: asDocument(run, output, access) };
  });
  const previewRow = previewN === null ? null : (rows.find((row) => row.output.n === previewN && row.access.preview) ?? null);

  // Le fichier de l'aperçu n'est plus disponible : l'aperçu se ferme et le focus va au nom de la ligne si elle existe encore,
  // sinon au titre de la section (le focus ne reste jamais sur un élément retiré).
  useEffect(() => {
    if (previewN === null || previewRow !== null) return;
    // Le focus ne bouge que s'il était dans l'aperçu (ou sur rien) : un utilisateur ailleurs dans la page garde sa place.
    const active = document.activeElement;
    const inPreview = active === null || active === document.body || (active instanceof Element && active.closest('[role="dialog"]') !== null);
    setPreviewN(null);
    if (inPreview) (document.getElementById(runOutputNameId(previewN)) ?? document.getElementById('outputs-title'))?.focus();
  }, [previewN, previewRow]);

  const close = useCallback((): void => {
    if (previewN !== null) document.getElementById(runOutputNameId(previewN))?.focus();
    setPreviewN(null);
  }, [previewN]);

  const gesture = useCallback(
    async (output: RunOutput, kind: DocumentGesture): Promise<void> => {
      if (busyRef.current) return;
      busyRef.current = true;
      setBusy({ n: output.n, kind });
      try {
        await (kind === 'open' ? openOutput : revealOutput)(run.id, output.n);
        setNote({ tone: 'ok', text: kind === 'open' ? `Ouverture demandée : ${output.name}.` : `Explorateur demandé : ${output.name}.` });
      } catch (error) {
        setNote({ tone: 'error', text: outputErrorText(error instanceof ApiError ? error : { status: -1, code: null, reason: null }) });
      } finally {
        busyRef.current = false;
        setBusy(null);
      }
    },
    [run.id],
  );

  const unavailable = rows.filter((row) => row.access.reason !== null).length;
  return (
    <section className="panel run-files docs" aria-labelledby="outputs-title">
      <header className="zone-head">
        <h2 id="outputs-title" className="zone-head__title" tabIndex={-1}>
          Fichiers produits
        </h2>
        <span className="zone-head__count">
          <b className="num">{rows.length}</b>
          <span className="zone-head__unit">{unitText(rows.length, unavailable)}</span>
        </span>
      </header>
      <p className="docs-note" role="status" data-tone={note?.tone}>
        {note?.tone === 'error' ? <StatusGlyph status="ECHEC" /> : null}
        {note?.text}
      </p>
      <ul className="docs-list">
        {rows.map(({ output, access, doc }) => (
          <OutputRow
            key={output.n}
            name={output.name}
            extension={doc.extension}
            access={access}
            nameId={runOutputNameId(output.n)}
            busy={busy?.n === output.n ? busy.kind : null}
            previewing={previewN === output.n}
            onPreview={() => {
              setNote(null);
              setPreviewN(output.n);
            }}
            onGesture={(kind) => void gesture(output, kind)}
          />
        ))}
      </ul>
      <p className="docs-foot">Les fichiers s’ouvrent là où le run les a écrits, sans copie.</p>
      {previewRow ? (
        <DocumentPreview
          doc={previewRow.doc}
          stepLabel={null}
          busy={busy?.n === previewRow.output.n ? busy.kind : null}
          onClose={close}
          onGesture={(kind) => void gesture(previewRow.output, kind)}
        />
      ) : null}
    </section>
  );
}
