import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { ApiError, openOutput, revealOutput } from '../api.ts';
import type { DocumentAccess, RunDetail, RunDocument, RunOutput } from '../api.ts';
import { accessOfState, fileKindText, HTML_NO_OPEN_NOTE, isMissingReason, outputErrorText, refusalExplanation, refusalText } from '../documentModel.ts';
import { useActions } from '../hooks.ts';
import { outputGesture, outputGroupsOf, outputNameId, performOutputGesture, totalOutputs } from '../runOutputsModel.ts';
import type { OutputGroup } from '../runOutputsModel.ts';
import { runPath } from '../routes.ts';
import { EyeIcon, FileIcon, MonitorIcon } from './DocumentIcons.tsx';
import { DocumentPreview } from './DocumentPreview.tsx';
import type { DocumentGesture } from './DocumentPreview.tsx';
import { Slot } from './Hud.tsx';
import { Link } from './Link.tsx';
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

const extensionOf = (name: string): string => {
  const dot = name.lastIndexOf('.');
  return dot >= 0 ? name.slice(dot).toLowerCase() : '';
};

/**
 * Fichier produit sous la forme d'un `RunDocument` : ce que l'aperçu latéral attend. Pas de version ancienne ici, étape
 * inconnue. Le groupe donne le run d'origine : celui de la page pour une pièce propre, un ancêtre sinon (statut inconnu).
 */
function asDocument(run: RunDetail, group: OutputGroup, output: RunOutput, access: DocumentAccess): RunDocument {
  return {
    source: 'run',
    id: `run:${group.runId}:${output.n}`,
    name: output.name,
    extension: extensionOf(output.name),
    folder: null,
    stepId: null,
    head: { runId: group.runId, n: output.n, actionId: group.actionId, status: group.own ? run.status : null, createdAt: group.createdAt, stepId: null },
    older: [],
    access,
  };
}

interface Note {
  tone: 'ok' | 'error';
  text: string;
}

/** Une pièce est adressée par son run d'origine et sa position : `n` seul se répète d'un groupe à l'autre. */
interface OutputRef {
  runId: string;
  n: number;
}

const sameRef = (a: OutputRef | null, runId: string, n: number): boolean => a !== null && a.runId === runId && a.n === n;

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
 * Section « Fichiers produits » (#98, #250) : les mêmes lignes et gestes que le panneau Documents d'un sujet, sur l'état
 * que le serveur a revalidé pour chaque fichier. Les pièces du run viennent d'abord ; une suite montre ensuite celles de
 * ses ancêtres, un groupe par run d'origine, et chaque geste vise ce run-là. Le lien brut vers `outputs/:n` n'existe plus
 * dans l'IHM. Page d'un run, panneau en direct et item « À décider » : le même composant.
 */
export function RunOutputs({ run }: { run: RunDetail }) {
  const [preview, setPreview] = useState<OutputRef | null>(null);
  const [busy, setBusy] = useState<(OutputRef & { kind: DocumentGesture }) | null>(null);
  const [note, setNote] = useState<Note | null>(null);
  const busyRef = useRef(false);
  const actions = useActions().data?.items;
  const labels = useMemo(() => new Map((actions ?? []).map((action) => [action.id, action.label])), [actions]);

  // Un succès s'efface seul ; une erreur reste jusqu'au geste suivant.
  useEffect(() => {
    if (note?.tone !== 'ok') return undefined;
    const timer = window.setTimeout(() => setNote(null), 6000);
    return () => window.clearTimeout(timer);
  }, [note]);

  const groups = useMemo(() => outputGroupsOf(run, (actionId) => labels.get(actionId) ?? null), [run, labels]);
  const rows = groups.map((group) => ({
    group,
    rows: group.outputs.map((output) => {
      const access = accessOfState(output.state, extensionOf(output.name));
      return { output, access, doc: asDocument(run, group, output, access) };
    }),
  }));
  const flat = rows.flatMap((entry) => entry.rows.map((row) => ({ group: entry.group, ...row })));
  const previewRow = preview === null ? null : (flat.find((row) => sameRef(preview, row.group.runId, row.output.n) && row.access.preview) ?? null);

  // Le fichier de l'aperçu n'est plus disponible : l'aperçu se ferme et le focus va au nom de la ligne si elle existe encore,
  // sinon au titre de la section (le focus ne reste jamais sur un élément retiré).
  useEffect(() => {
    if (preview === null || previewRow !== null) return;
    // Le focus ne bouge que s'il était dans l'aperçu (ou sur rien) : un utilisateur ailleurs dans la page garde sa place.
    const active = document.activeElement;
    const inPreview = active === null || active === document.body || (active instanceof Element && active.closest('[role="dialog"]') !== null);
    setPreview(null);
    if (inPreview) (document.getElementById(outputNameId(preview.runId, preview.n)) ?? document.getElementById('outputs-title'))?.focus();
  }, [preview, previewRow]);

  const close = useCallback((): void => {
    if (preview !== null) document.getElementById(outputNameId(preview.runId, preview.n))?.focus();
    setPreview(null);
  }, [preview]);

  const gesture = useCallback(async (group: OutputGroup, output: RunOutput, kind: DocumentGesture): Promise<void> => {
    if (busyRef.current) return;
    busyRef.current = true;
    const call = outputGesture(group, output, kind);
    setBusy({ runId: call.runId, n: call.n, kind });
    try {
      await performOutputGesture(call, { open: openOutput, reveal: revealOutput });
      setNote({ tone: 'ok', text: kind === 'open' ? `Ouverture demandée : ${output.name}.` : `Explorateur demandé : ${output.name}.` });
    } catch (error) {
      setNote({ tone: 'error', text: outputErrorText(error instanceof ApiError ? error : { status: -1, code: null, reason: null }) });
    } finally {
      busyRef.current = false;
      setBusy(null);
    }
  }, []);

  const total = totalOutputs(groups);
  const unavailable = flat.filter((row) => row.access.reason !== null).length;
  const grouped = groups.length > 1 || groups.some((group) => !group.own);
  return (
    <section className="panel run-files docs" aria-labelledby="outputs-title">
      <header className="zone-head">
        <h2 id="outputs-title" className="zone-head__title" tabIndex={-1}>
          Fichiers produits
        </h2>
        <span className="zone-head__count">
          <b className="num">{total}</b>
          <span className="zone-head__unit">{unitText(total, unavailable)}</span>
        </span>
      </header>
      <p className="docs-note" role="status" data-tone={note?.tone}>
        {note?.tone === 'error' ? <StatusGlyph status="ECHEC" /> : null}
        {note?.text}
      </p>
      {rows.map(({ group, rows: groupRows }) => (
        <div className="docs-group" key={group.runId}>
          {grouped ? (
            <div className="docs-group__head docs-group__head--run">
              <h3 className="docs-group__title" id={`docs-group-${group.runId}`}>{group.own ? 'Ce run' : group.label}</h3>
              {group.own ? null : (
                <Link to={runPath(group.runId)} className="docs-group__link" aria-describedby={`docs-group-${group.runId}`}>
                  Ouvrir ce run
                </Link>
              )}
              <span className="docs-group__count">
                <b className="num">{group.outputs.length}</b> {group.outputs.length > 1 ? 'fichiers' : 'fichier'}
              </span>
            </div>
          ) : null}
          <ul className="docs-list" aria-labelledby={grouped ? `docs-group-${group.runId}` : undefined}>
            {groupRows.map(({ output, access, doc }) => (
              <OutputRow
                key={output.n}
                name={output.name}
                extension={doc.extension}
                access={access}
                nameId={outputNameId(group.runId, output.n)}
                busy={sameRef(busy, group.runId, output.n) ? (busy?.kind ?? null) : null}
                previewing={sameRef(preview, group.runId, output.n)}
                onPreview={() => {
                  setNote(null);
                  setPreview({ runId: group.runId, n: output.n });
                }}
                onGesture={(kind) => void gesture(group, output, kind)}
              />
            ))}
          </ul>
        </div>
      ))}
      <p className="docs-foot">Les fichiers s’ouvrent là où le run les a écrits, sans copie.</p>
      {previewRow ? (
        <DocumentPreview
          doc={previewRow.doc}
          stepLabel={null}
          busy={sameRef(busy, previewRow.group.runId, previewRow.output.n) ? (busy?.kind ?? null) : null}
          onClose={close}
          onGesture={(kind) => void gesture(previewRow.group, previewRow.output, kind)}
        />
      ) : null}
    </section>
  );
}
