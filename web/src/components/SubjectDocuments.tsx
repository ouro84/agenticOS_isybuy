import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { ApiError, openOutput, postPjAction, revealOutput, revealPjFolder } from '../api.ts';
import type { DocumentGroup, DocumentVersion, LinkDocument, PjDocument, RunDocument, SubjectDetail, SubjectDocumentEntry, SubjectDocuments as SubjectDocumentsData } from '../api.ts';
import { attachmentsCountText, attachmentsOrDefault, pjFolderErrorText } from '../attachmentModel.ts';
import { formatDate } from '../format.ts';
import {
  documentKey, documentsByAction, documentsCountText, documentsUnit, findPreviewDocument, normalizeGroupKind, outputErrorText, partialText, restFolder,
  silentActionsText, VERSIONS_WARNING, versionsText,
} from '../documentModel.ts';
import type { ActionDocuments, PreviewRef } from '../documentModel.ts';
import { runPath } from '../routes.ts';
import { AttachmentLinkForm } from './AttachmentLinkForm.tsx';
import { AttachmentsDrop } from './AttachmentsDrop.tsx';
import { ChevronRightIcon, LinkIcon } from './DocumentIcons.tsx';
import { DocumentPreview } from './DocumentPreview.tsx';
import type { DocumentGesture } from './DocumentPreview.tsx';
import { Panel, Slot, ZoneHeader } from './Hud.tsx';
import { Link } from './Link.tsx';
import { OutputRow } from './OutputRow.tsx';
import { PjRow, pjNameDomId } from './PjRow.tsx';
import { StatusBadge } from './StatusBadge.tsx';
import { StatusGlyph } from './StatusGlyph.tsx';
import { CollectControl, SubjectPieces } from './SubjectPieces.tsx';
import { ExternalIcon, FolderIcon } from './SubjectIcons.tsx';
import '../documents.css';
import '../attachments.css';

/**
 * Id du bouton « nom du fichier » : le focus lui revient quand l'aperçu se ferme. Tiré de la clé du fichier (nom et
 * dossier), pas de l'id de tête, qui change à chaque nouveau run.
 */
const nameDomId = (key: string): string => `docs-name-${key}`;

const isRun = (entry: SubjectDocumentEntry): entry is RunDocument => entry.source === 'run';
const isLink = (entry: SubjectDocumentEntry): entry is LinkDocument => entry.source === 'lien';
const isPj = (entry: SubjectDocumentEntry): entry is PjDocument => entry.source === 'pj';

/** Lien vers le run qui a écrit (ou écrasé) une version : pastille de statut compacte et date. */
function RunLink({ version, className = 'doc__run' }: { version: DocumentVersion; className?: string }) {
  const when = formatDate(version.createdAt);
  return (
    <Link to={runPath(version.runId)} className={className} title={`Ouvrir le run du ${when}`}>
      {version.status !== null ? <StatusBadge status={version.status} compact /> : null}
      <span>
        run du <b className="num">{when}</b>
      </span>
    </Link>
  );
}

/** Versions repliées (D92) : « 3 versions », l'avertissement du disque, puis les runs plus anciens (ils ne s'ouvrent pas). */
function Versions({ doc }: { doc: RunDocument }) {
  if (doc.older.length === 0) return null;
  return (
    <details className="doc__versions">
      <summary>
        <ChevronRightIcon />
        {versionsText(doc.older.length)}
      </summary>
      <p className="doc__versions-warn">
        <StatusGlyph status="TIMEOUT" />
        <span>{VERSIONS_WARNING}</span>
      </p>
      <ul>
        {doc.older.map((version) => (
          <li key={`${version.runId}:${version.n}`}>
            <RunLink version={version} />
            <span className="doc__versions-k">écrasée</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

interface RunRowProps {
  doc: RunDocument;
  /** Dossier propre à la ligne, sous le dossier commun du repli ; null s'il n'y a rien de plus. */
  folder: string | null;
  /** Le run est dit une fois en tête du repli : la ligne garde sa colonne vide. */
  runOnce: boolean;
  busy: DocumentGesture | null;
  previewing: boolean;
  onPreview: (doc: RunDocument) => void;
  onGesture: (doc: RunDocument, gesture: DocumentGesture) => void;
}

/**
 * Une ligne de fichier produit du panneau : adaptateur de la ligne partagée (`OutputRow`, #98) qui ajoute ce qui est propre
 * au sujet : dossier qui distingue la ligne, lien vers le run de la tête et versions repliées (« 2 versions »).
 */
function RunRow({ doc, folder, runOnce, busy, previewing, onPreview, onGesture }: RunRowProps) {
  return (
    <OutputRow
      name={doc.name}
      extension={doc.extension}
      access={doc.access}
      folder={folder}
      busy={busy}
      previewing={previewing}
      nameId={nameDomId(documentKey(doc))}
      link={runOnce ? <span className="doc__origin" aria-hidden="true" /> : <RunLink version={doc.head} />}
      extra={<Versions doc={doc} />}
      onPreview={() => onPreview(doc)}
      onGesture={(gesture) => onGesture(doc, gesture)}
    />
  );
}

/** Hôte d'un lien pour la sous-ligne ; chaîne vide si l'URL ne se lit pas. */
function hostOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

/** Une ligne de lien du sujet : nom dans un nouvel onglet (http ou https seulement, sinon texte). */
function LinkRow({ doc }: { doc: LinkDocument }) {
  const safe = /^https?:\/\//i.test(doc.url);
  const host = safe ? hostOf(doc.url) : '';
  return (
    <li className="doc" data-source="lien">
      <Slot size={32}>
        <LinkIcon />
      </Slot>
      <span className="doc__main">
        {safe ? (
          <a className="doc__name doc__name--link" href={doc.url} target="_blank" rel="noopener noreferrer">
            {doc.name}
            <ExternalIcon />
            <span className="visually-hidden"> (nouvel onglet)</span>
          </a>
        ) : (
          <span className="doc__name">{doc.name}</span>
        )}
        <span className="doc__sub">
          <span className="doc-src" data-source="lien">
            lien
          </span>
          {host ? <span className="doc__host mono">{host}</span> : null}
        </span>
      </span>
      <span className="doc__origin" aria-hidden="true" />
      <span className="doc__actions doc__actions--link" />
    </li>
  );
}

interface ActionFoldProps {
  group: ActionDocuments;
  busyKey: string | null;
  previewId: string | null;
  onPreview: (doc: RunDocument) => void;
  onGesture: (doc: RunDocument, gesture: DocumentGesture) => void;
}

/**
 * Un repli par action (#131), fermé par défaut. Ligne repliée : le nom de l'action, le nombre de documents et la date du
 * plus récent. Dépliée : le dossier commun une fois en tête (et le run, s'il est le seul), puis chaque fichier avec ce qui
 * le distingue (sous-dossier, run qui l'a écrit, versions).
 */
function ActionFold({ group, busyKey, previewId, onPreview, onGesture }: ActionFoldProps) {
  const runOnce = group.singleRun !== null;
  return (
    <details className="zfold docs-act">
      <summary className="zfold__summary">
        <ChevronRightIcon className="icon zfold__chev" />
        <span className="zfold__title">{group.label}</span>
        <small>
          <span>
            <b className="num">{group.documents.length}</b> {documentsCountText(group.documents.length)}
          </span>
          <span aria-hidden="true">·</span>
          <span>dernier le {formatDate(group.latestAt)}</span>
        </small>
      </summary>
      <div className="docs-act__body">
        {group.common.length > 0 || group.singleRun ? (
          <p className="docs-act__where">
            {group.common.length > 0 ? <span className="mono">{group.common.join(' › ')}</span> : null}
            {group.singleRun ? (
              <>
                {group.common.length > 0 ? <span aria-hidden="true">·</span> : null}
                <span>{group.documents.length > 1 ? 'un seul run :' : 'écrit par le'}</span>
                <RunLink version={group.singleRun} />
              </>
            ) : null}
          </p>
        ) : null}
        <ul className="docs-list">
          {group.documents.map((entry) => (
            <RunRow
              key={entry.id}
              doc={entry}
              folder={restFolder(entry.folder, group.common)}
              runOnce={runOnce}
              previewing={previewId === entry.id}
              busy={busyKey === `${entry.id}|open` ? 'open' : busyKey === `${entry.id}|reveal` ? 'reveal' : null}
              onPreview={onPreview}
              onGesture={onGesture}
            />
          ))}
        </ul>
      </div>
    </details>
  );
}

interface PjGroupProps {
  /** Groupe `pj` du serveur ; null quand le sujet n'a ni lien ni fichier joint. */
  group: DocumentGroup | null;
  headingId: string;
  subjectId: string;
  attachments: SubjectDocumentsData['attachments'];
  /** Dernier message d'un geste ou d'un ajout sur une pièce ; null sinon. */
  note: Note | null;
  busyKey: string | null;
  previewName: string | null;
  onPreview: (doc: PjDocument) => void;
  onGesture: (doc: PjDocument, gesture: DocumentGesture) => void;
  onRevealFolder: () => void;
  /** Une pièce ou un lien vient d'être ajouté : relire le sujet et le dire. */
  onChanged: (text: string) => void;
}

/**
 * Groupe « Déposés et liens » (#76, ADR-0044 ; en tête du panneau depuis #131) : les liens et les fichiers déposés, puis
 * la zone de dépôt et « Ajouter un lien » (masqués quand le sujet est clos). Pied : « Afficher le dossier » et la phrase
 * sur le retrait à la main (aucune route de suppression).
 */
function PjGroup({ group, headingId, subjectId, attachments, note, busyKey, previewName, onPreview, onGesture, onRevealFolder, onChanged }: PjGroupProps) {
  const [linkOpen, setLinkOpen] = useState(false);
  const addRef = useRef<HTMLButtonElement>(null);
  const entries = group?.documents ?? [];
  const count = entries.filter((entry) => isLink(entry) || isPj(entry)).length;
  const attached = entries.filter(isPj).length;
  const formId = `${headingId}-link`;
  const closeLink = useCallback((): void => {
    setLinkOpen(false);
    addRef.current?.focus();
  }, []);
  return (
    <section className="docs-group" aria-labelledby={headingId} id="subj-pj">
      <header className="docs-group__head">
        <span className="docs-group__icon">
          <LinkIcon />
        </span>
        <h3 className="docs-group__title" id={headingId}>
          Déposés et liens
        </h3>
        <span className="docs-group__state">ajoutées à la main, lues par les actions qui le demandent</span>
        <span className="docs-group__count">
          <b className="num">{count}</b> {attachmentsCountText(count)}
        </span>
      </header>
      <p className="docs-note" role="status" data-tone={note?.tone}>
        {note?.tone === 'error' ? <StatusGlyph status="ECHEC" /> : null}
        {note?.text}
      </p>
      {count === 0 ? (
        <div className="pj-empty">
          <p className="state">{attachments.writable ? 'Aucun document déposé ni lien pour l’instant.' : 'Aucun document déposé ni lien.'}</p>
          {attachments.writable ? null : <p className="docs-empty__text">Ce sujet est clos : on n’y ajoute plus rien.</p>}
        </div>
      ) : (
        <ul className="docs-list">
          {entries.map((entry) =>
            isPj(entry) ? (
              <PjRow
                key={entry.id}
                doc={entry}
                previewing={previewName === entry.name}
                busy={busyKey === `${entry.id}|open` ? 'open' : busyKey === `${entry.id}|reveal` ? 'reveal' : null}
                onPreview={onPreview}
                onGesture={onGesture}
              />
            ) : isLink(entry) ? (
              <LinkRow key={entry.id} doc={entry} />
            ) : null,
          )}
        </ul>
      )}
      {attachments.writable ? (
        <>
          <AttachmentsDrop
            subjectId={subjectId}
            maxBytes={attachments.maxBytes}
            onUploaded={onChanged}
            aside={
              <button
                type="button"
                ref={addRef}
                className="pj-add btn"
                aria-expanded={linkOpen}
                aria-controls={linkOpen ? formId : undefined}
                onClick={() => setLinkOpen((open) => !open)}
              >
                <LinkIcon />
                Ajouter un lien
              </button>
            }
          />
          {linkOpen ? (
            <div id={formId}>
              <AttachmentLinkForm subjectId={subjectId} onAdded={(label) => onChanged(`Lien ajouté : ${label}.`)} onClose={closeLink} />
            </div>
          ) : null}
        </>
      ) : null}
      <div className="pj-foot">
        {attachments.folderExists ? (
          <button type="button" className="btn btn--sm" aria-disabled={busyKey === 'pj-folder' ? 'true' : undefined} aria-busy={busyKey === 'pj-folder' ? 'true' : undefined} onClick={onRevealFolder}>
            <FolderIcon />
            Afficher le dossier
          </button>
        ) : null}
        {attached > 0 ? <span className="docs-foot">Pour retirer un fichier déposé : le supprimer du dossier.</span> : null}
      </div>
    </section>
  );
}

interface Note {
  tone: 'ok' | 'error';
  text: string;
  /** `pj` : le message se lit dans le groupe « Déposés et liens », sinon en tête du panneau. */
  scope?: 'pj';
}

/**
 * Panneau « Documents » de la page d'un sujet (ADR-0033, #131) : « Déposés et liens » en tête (#76, ADR-0044), puis les
 * fichiers produits, un repli par action, le plus récent d'abord. Le serveur calcule la liste (groupée par étape) ; le web
 * la regroupe par action et la met en phrases. Le nom d'un fichier texte ouvre l'aperçu latéral, les autres s'ouvrent dans
 * l'application Windows (sauf `.html`, sans bouton Ouvrir). Un fichier indisponible perd ses boutons (D165). `reload`
 * relit le sujet après un ajout.
 */
export function SubjectDocuments({ data, documents, reload }: { data: SubjectDetail; documents: SubjectDocumentsData; reload: () => void }) {
  const steps = data.timeline?.steps ?? [];
  const baseId = useId();
  const groups = documents.groups.map(normalizeGroupKind);
  // Nom d'une action : celui de ses runs rattachés (même plafond de lecture que les documents), sinon celui de la frise.
  const labelOf = (actionId: string): string | null =>
    data.runs.find((run) => run.actionId === actionId)?.label ?? steps.find((step) => step.action?.id === actionId)?.action?.label ?? null;
  const byAction = documentsByAction(groups, labelOf);
  const pjGroup = groups.find((group) => group.kind === 'pj') ?? null;
  const attachments = attachmentsOrDefault(documents.attachments);
  const files = documents.groups.reduce((sum, group) => sum + group.documents.filter(isRun).length, 0);
  const links = documents.groups.reduce((sum, group) => sum + group.documents.filter(isLink).length, 0);
  const attached = documents.groups.reduce((sum, group) => sum + group.documents.filter(isPj).length, 0);
  const total = files + links + attached;
  // Le groupe des pièces jointes se rend dès qu'on peut y déposer, ou qu'il a de quoi montrer.
  const showPj = attachments.writable || pjGroup !== null;

  const [previewRef, setPreviewRef] = useState<PreviewRef | null>(null);
  const [pjPreviewName, setPjPreviewName] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [note, setNote] = useState<Note | null>(null);
  const busyRef = useRef(false);

  // Un nouveau run qui réécrit le fichier change l'id de sa tête : l'aperçu suit alors le fichier par nom et dossier.
  const previewDoc = findPreviewDocument(documents.groups, previewRef);
  const previewStep = previewDoc?.stepId ? (steps.find((step) => step.id === previewDoc.stepId)?.label ?? null) : null;
  const previewKey = previewRef?.key ?? null;
  // Une pièce s'aperçoit par son nom, tant qu'elle est listée avec un aperçu permis.
  const pjPreviewDoc =
    pjPreviewName === null
      ? null
      : (pjGroup?.documents.find((entry): entry is PjDocument => isPj(entry) && entry.name === pjPreviewName && entry.access.preview) ?? null);

  // Un succès s'efface seul ; une erreur reste jusqu'au geste suivant.
  useEffect(() => {
    if (note?.tone !== 'ok') return undefined;
    const timer = window.setTimeout(() => setNote(null), 6000);
    return () => window.clearTimeout(timer);
  }, [note]);

  // Le fichier de l'aperçu n'est plus listé : l'aperçu se ferme. Le nom du fichier n'existe plus, le focus revient au panneau.
  useEffect(() => {
    if (previewKey === null || previewDoc !== null) return;
    setPreviewRef(null);
    setNote({ tone: 'ok', text: 'Aperçu fermé : ce fichier n’est plus dans la liste.' });
    (document.getElementById(nameDomId(previewKey)) ?? document.getElementById('subj-docs'))?.focus();
  }, [previewKey, previewDoc]);

  // Même règle pour une pièce retirée à la main pendant l'aperçu.
  useEffect(() => {
    if (pjPreviewName === null || pjPreviewDoc !== null) return;
    const name = pjPreviewName;
    setPjPreviewName(null);
    setNote({ tone: 'ok', text: 'Aperçu fermé : cette pièce n’est plus dans la liste.', scope: 'pj' });
    (document.getElementById(pjNameDomId(name)) ?? document.getElementById('subj-pj'))?.focus();
  }, [pjPreviewName, pjPreviewDoc]);

  const close = useCallback((): void => {
    if (previewKey !== null) document.getElementById(nameDomId(previewKey))?.focus();
    setPreviewRef(null);
  }, [previewKey]);

  const closePj = useCallback((): void => {
    if (pjPreviewName !== null) document.getElementById(pjNameDomId(pjPreviewName))?.focus();
    setPjPreviewName(null);
  }, [pjPreviewName]);

  const gesture = useCallback(async (doc: RunDocument, kind: DocumentGesture): Promise<void> => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusyKey(`${doc.id}|${kind}`);
    try {
      await (kind === 'open' ? openOutput : revealOutput)(doc.head.runId, doc.head.n);
      setNote({ tone: 'ok', text: kind === 'open' ? `Ouverture demandée : ${doc.name}.` : `Explorateur demandé : ${doc.name}.` });
    } catch (error) {
      setNote({ tone: 'error', text: outputErrorText(error instanceof ApiError ? error : { status: -1, code: null, reason: null }) });
    } finally {
      busyRef.current = false;
      setBusyKey(null);
    }
  }, []);

  const subjectId = data.subject.id;

  const pjGesture = useCallback(
    async (doc: PjDocument, kind: DocumentGesture): Promise<void> => {
      if (busyRef.current) return;
      busyRef.current = true;
      setBusyKey(`${doc.id}|${kind}`);
      try {
        await postPjAction(subjectId, doc.name, kind);
        setNote({ tone: 'ok', scope: 'pj', text: kind === 'open' ? `Ouverture demandée : ${doc.name}.` : `Explorateur demandé : ${doc.name}.` });
      } catch (error) {
        setNote({ tone: 'error', scope: 'pj', text: outputErrorText(error instanceof ApiError ? error : { status: -1, code: null, reason: null }) });
      } finally {
        busyRef.current = false;
        setBusyKey(null);
      }
    },
    [subjectId],
  );

  const revealFolder = useCallback(async (): Promise<void> => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusyKey('pj-folder');
    try {
      await revealPjFolder(subjectId);
      setNote({ tone: 'ok', scope: 'pj', text: 'Explorateur demandé : dossier des pièces jointes.' });
    } catch (error) {
      setNote({ tone: 'error', scope: 'pj', text: pjFolderErrorText(error instanceof ApiError ? error.status : -1) });
    } finally {
      busyRef.current = false;
      setBusyKey(null);
    }
  }, [subjectId]);

  const preview = useCallback((doc: RunDocument): void => {
    setNote(null);
    setPjPreviewName(null);
    setPreviewRef({ id: doc.id, key: documentKey(doc) });
  }, []);

  const previewPj = useCallback((doc: PjDocument): void => {
    setNote(null);
    setPreviewRef(null);
    setPjPreviewName(doc.name);
  }, []);

  // Pièce ou lien ajouté : le message se lit dans le groupe, la liste se relit.
  const changed = useCallback(
    (text: string): void => {
      setNote({ tone: 'ok', scope: 'pj', text });
      reload();
    },
    [reload],
  );

  const silent = silentActionsText(data.runs, new Set(byAction.map((group) => group.actionId)));
  const pjNote = note?.scope === 'pj' ? note : null;
  const panelNote = note?.scope === 'pj' ? null : note;
  return (
    <Panel tick="accent" className="docs" id="subj-docs" aria-labelledby="subj-docs-title" tabIndex={-1}>
      {data.collect && data.subject.status === 'actif' ? (
        // Collecte du contexte (#77) : le bouton vit dans l'en-tête, à côté du compteur.
        <header className="zone-head">
          <h2 className="zone-head__title" id="subj-docs-title">
            Documents
          </h2>
          <span className="pc-collect">
            <span className="zone-head__count">
              <b className="num">{total}</b>
              <span className="zone-head__unit">{documentsUnit(files, links, attached)}</span>
            </span>
            <CollectControl data={data} reload={reload} />
          </span>
        </header>
      ) : (
        <ZoneHeader title="Documents" id="subj-docs-title" count={total} unit={documentsUnit(files, links, attached)} />
      )}
      <SubjectPieces data={data} reload={reload} />
      <p className="docs-note" role="status" data-tone={panelNote?.tone}>
        {panelNote?.tone === 'error' ? <StatusGlyph status="ECHEC" /> : null}
        {panelNote?.text}
      </p>
      {showPj ? (
        <PjGroup
          group={pjGroup}
          headingId={`${baseId}-pj`}
          subjectId={subjectId}
          attachments={attachments}
          note={pjNote}
          busyKey={busyKey}
          previewName={pjPreviewDoc?.name ?? null}
          onPreview={previewPj}
          onGesture={pjGesture}
          onRevealFolder={() => void revealFolder()}
          onChanged={changed}
        />
      ) : null}
      <section className="docs-group" aria-labelledby={`${baseId}-made`}>
        <header className="docs-group__head">
          <span className="docs-group__icon">
            <FolderIcon />
          </span>
          <h3 className="docs-group__title" id={`${baseId}-made`}>
            Produits par les actions
          </h3>
          {byAction.length > 0 ? <span className="docs-group__state">un repli par action, le plus récent d’abord</span> : null}
          <span className="docs-group__count">
            <b className="num">{files}</b> {files > 1 ? 'fichiers' : 'fichier'}
          </span>
        </header>
        {byAction.length === 0 ? (
          <p className="state">Aucun fichier produit pour l’instant.</p>
        ) : (
          <div className="docs-acts">
            {byAction.map((group) => (
              <ActionFold key={group.actionId} group={group} busyKey={busyKey} previewId={previewDoc?.id ?? null} onPreview={preview} onGesture={gesture} />
            ))}
          </div>
        )}
      </section>
      {documents.partial ? <p className="docs-foot">{partialText(documents.runsScanned, documents.runsTotal)}. Un fichier écrit seulement par un run plus ancien n’apparaît pas ; il reste accessible depuis la page de son run.</p> : null}
      {documents.truncated ? <p className="docs-foot">Liste tronquée : seuls les fichiers les plus récents sont affichés.</p> : null}
      {silent ? <p className="docs-foot">{silent}.</p> : null}
      {documents.warnings.map((warning, index) => (
        <p className="docs-foot" key={`${index}:${warning}`}>
          <StatusGlyph status="TIMEOUT" /> {warning}
        </p>
      ))}
      {files > 0 ? (
        <p className="docs-foot">
          Les fichiers produits s’ouvrent là où le run les a écrits, sans copie.
        </p>
      ) : null}
      {previewDoc ? (
        <DocumentPreview
          doc={previewDoc}
          stepLabel={previewStep}
          busy={busyKey === `${previewDoc.id}|open` ? 'open' : busyKey === `${previewDoc.id}|reveal` ? 'reveal' : null}
          onClose={close}
          onGesture={(kind) => void gesture(previewDoc, kind)}
        />
      ) : null}
      {pjPreviewDoc ? (
        <DocumentPreview
          doc={pjPreviewDoc}
          subjectId={subjectId}
          stepLabel={null}
          busy={busyKey === `${pjPreviewDoc.id}|open` ? 'open' : busyKey === `${pjPreviewDoc.id}|reveal` ? 'reveal' : null}
          onClose={closePj}
          onGesture={(kind) => void pjGesture(pjPreviewDoc, kind)}
        />
      ) : null}
    </Panel>
  );
}
