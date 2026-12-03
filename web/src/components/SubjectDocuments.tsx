import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { ApiError, openOutput, postPjAction, revealOutput, revealPjFolder } from '../api.ts';
import type { DocumentGroup, DocumentVersion, LinkDocument, PjDocument, RunDocument, SubjectDetail, SubjectDocumentEntry, SubjectDocuments as SubjectDocumentsData, TimelineStep } from '../api.ts';
import { attachmentsCountText, attachmentsOrDefault, pjFolderErrorText } from '../attachmentModel.ts';
import { formatDate } from '../format.ts';
import {
  documentKey, documentsUnit, findPreviewDocument, orderGroupsForDisplay, outputErrorText, partialText, undeclaredText, VERSIONS_WARNING, versionsText,
} from '../documentModel.ts';
import type { PreviewRef } from '../documentModel.ts';
import { runPath } from '../routes.ts';
import { stateWord } from '../subjectModel.ts';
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
import { StepGlyph } from './SubjectTimeline.tsx';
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

/** « 3 fichiers », « 1 fichier » (le nombre en gras, le mot à côté). */
function Count({ n, one, many }: { n: number; one: string; many: string }) {
  return (
    <span className="docs-group__count">
      <b className="num">{n}</b> {n > 1 ? many : one}
    </span>
  );
}

/** Lien vers le run qui a écrit (ou écrasé) une version : pastille de statut compacte et date. */
function RunLink({ version, className = 'doc__run' }: { version: DocumentVersion; className?: string }) {
  const when = formatDate(version.createdAt);
  return (
    <Link to={runPath(version.runId)} className={className} title={`Ouvrir le run du ${when}`}>
      <StatusBadge status={version.status} compact />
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
  busy: DocumentGesture | null;
  previewing: boolean;
  onPreview: (doc: RunDocument) => void;
  onGesture: (doc: RunDocument, gesture: DocumentGesture) => void;
}

/**
 * Une ligne de fichier produit du panneau : adaptateur de la ligne partagée (`OutputRow`, #98) qui ajoute ce qui est propre
 * au sujet : pastille « run », dossier, lien vers le run de la tête et versions repliées.
 */
function RunRow({ doc, busy, previewing, onPreview, onGesture }: RunRowProps) {
  return (
    <OutputRow
      name={doc.name}
      extension={doc.extension}
      access={doc.access}
      folder={doc.folder}
      busy={busy}
      previewing={previewing}
      nameId={nameDomId(documentKey(doc))}
      source
      link={<RunLink version={doc.head} />}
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

/** Une ligne de lien de `sujet.yaml` : nom dans un nouvel onglet (http ou https seulement, sinon texte). */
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
      <span className="doc__origin">
        <span className="mono">sujet.yaml › documents</span>
      </span>
      <span className="doc__actions doc__actions--link" />
    </li>
  );
}

interface GroupProps {
  group: DocumentGroup;
  headingId: string;
  step: TimelineStep | undefined;
  busyKey: string | null;
  previewId: string | null;
  onPreview: (doc: RunDocument) => void;
  onGesture: (doc: RunDocument, gesture: DocumentGesture) => void;
}

/** Un groupe de fichiers produits : une étape de la frise (glyphe et état) ou « Hors parcours ». Les pièces jointes ont `PjGroup`. */
function Group({ group, headingId, step, busyKey, previewId, onPreview, onGesture }: GroupProps) {
  const documents = group.documents.filter(isRun);
  if (documents.length === 0) return null;
  return (
    <section className="docs-group" aria-labelledby={headingId}>
      <header
        className="docs-group__head"
        data-step-state={group.kind === 'etape' ? step?.state : undefined}
        data-kind={group.kind === 'etape' ? step?.kind : undefined}
      >
        {group.kind === 'etape' && step ? (
          <StepGlyph state={step.state} kind={step.kind} />
        ) : (
          <span className="docs-group__icon">
            <FolderIcon />
          </span>
        )}
        <h3 className="docs-group__title" id={headingId}>
          {group.label}
        </h3>
        {group.kind === 'etape' && step ? <span className="docs-group__state">{stateWord(step.state)}</span> : null}
        {group.kind === 'hors-parcours' ? <span className="docs-group__state">action absente du parcours</span> : null}
        <Count n={documents.length} one="fichier" many="fichiers" />
      </header>
      <ul className="docs-list">
        {documents.map((entry) => (
          <RunRow
            key={entry.id}
            doc={entry}
            previewing={previewId === entry.id}
            busy={busyKey === `${entry.id}|open` ? 'open' : busyKey === `${entry.id}|reveal` ? 'reveal' : null}
            onPreview={onPreview}
            onGesture={onGesture}
          />
        ))}
      </ul>
    </section>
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
 * Groupe « Pièces jointes » (#76, ADR-0044, maquette validée) : en tête la zone de dépôt et « Ajouter un lien » (masqués
 * quand le sujet est clos), puis les liens de `sujet.yaml` et les fichiers de `pj/`. Pied : « Afficher le dossier » et la
 * phrase sur le retrait à la main (aucune route de suppression).
 */
function PjGroup({ group, headingId, subjectId, attachments, note, busyKey, previewName, onPreview, onGesture, onRevealFolder, onChanged }: PjGroupProps) {
  const [linkOpen, setLinkOpen] = useState(false);
  const addRef = useRef<HTMLButtonElement>(null);
  const entries = group?.documents ?? [];
  const count = entries.filter((entry) => isLink(entry) || isPj(entry)).length;
  const formId = `${headingId}-link`;
  const closeLink = useCallback((): void => {
    setLinkOpen(false);
    addRef.current?.focus();
  }, []);
  return (
    <section className="docs-group" aria-labelledby={headingId} id="subj-pj">
      <header className="docs-group__head docs-group__head--links">
        <span className="docs-group__icon">
          <LinkIcon />
        </span>
        <h3 className="docs-group__title" id={headingId}>
          Pièces jointes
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
      {count === 0 ? (
        <div className="pj-empty">
          <p className="state">Aucune pièce jointe pour l’instant.</p>
          <p className="docs-empty__text">
            {attachments.writable ? (
              <>
                Dépose un cahier des charges, un export ou une adresse : les actions du sujet qui déclarent <span className="mono">contexte_sujet</span> les liront.
              </>
            ) : (
              <>Ce sujet est clos : on n’y ajoute plus de pièce.</>
            )}
          </p>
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
      <div className="pj-foot">
        {attachments.folderExists ? (
          <button type="button" className="btn btn--sm" aria-disabled={busyKey === 'pj-folder' ? 'true' : undefined} aria-busy={busyKey === 'pj-folder' ? 'true' : undefined} onClick={onRevealFolder}>
            <FolderIcon />
            Afficher le dossier
          </button>
        ) : null}
        <span className="docs-foot">
          Pour retirer une pièce : supprime le fichier du dossier, ou la ligne dans <span className="mono">sujet.yaml</span>.
        </span>
      </div>
    </section>
  );
}

interface Note {
  tone: 'ok' | 'error';
  text: string;
  /** `pj` : le message se lit dans le groupe « Pièces jointes » (il est en bas du panneau), sinon en tête du panneau. */
  scope?: 'pj';
}

/**
 * Panneau « Documents » de la page d'un sujet (ADR-0033, D113, variante A) : un groupe par étape dans l'ordre de la
 * frise, « Hors parcours », puis les pièces jointes (#76, ADR-0044 : liens de `sujet.yaml` et fichiers de `pj/`) en fin de
 * panneau. Le serveur calcule la liste ; le web la met en phrases. Le nom d'un fichier texte ouvre l'aperçu latéral, les
 * autres s'ouvrent dans l'application Windows (sauf `.html`, sans bouton Ouvrir). Un fichier indisponible perd ses boutons (D165).
 * `reload` relit le sujet après un ajout.
 */
export function SubjectDocuments({ data, documents, reload }: { data: SubjectDetail; documents: SubjectDocumentsData; reload: () => void }) {
  const steps = data.timeline?.steps ?? [];
  const baseId = useId();
  const groups = orderGroupsForDisplay(documents.groups);
  const producedGroups = groups.filter((group) => group.kind !== 'pj');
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

  const undeclared = undeclaredText(documents.undeclared);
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
              <span className="zone-head__unit">{documentsUnit(files, links, data.timeline !== null, attached)}</span>
            </span>
            <CollectControl data={data} reload={reload} />
          </span>
        </header>
      ) : (
        <ZoneHeader title="Documents" id="subj-docs-title" count={total} unit={documentsUnit(files, links, data.timeline !== null, attached)} />
      )}
      <SubjectPieces data={data} reload={reload} />
      <p className="docs-note" role="status" data-tone={panelNote?.tone}>
        {panelNote?.tone === 'error' ? <StatusGlyph status="ECHEC" /> : null}
        {panelNote?.text}
      </p>
      {total === 0 && !showPj ? (
        <>
          <p className="state">Aucun document pour l’instant.</p>
          <p className="docs-empty__text">
            Les fichiers que les actions déclarent produire (<span className="mono">outputs</span> du manifeste) et les pièces jointes du sujet apparaîtront ici.
          </p>
        </>
      ) : (
        producedGroups.map((group, index) => (
          <Group
            key={group.key}
            group={group}
            headingId={`${baseId}-g${index}`}
            step={group.stepId ? steps.find((candidate) => candidate.id === group.stepId) : undefined}
            busyKey={busyKey}
            previewId={previewDoc?.id ?? null}
            onPreview={preview}
            onGesture={gesture}
          />
        ))
      )}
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
      {documents.partial ? <p className="docs-foot">{partialText(documents.runsScanned, documents.runsTotal)}. Un fichier écrit seulement par un run plus ancien n’apparaît pas ; il reste accessible depuis la page de son run.</p> : null}
      {documents.truncated ? <p className="docs-foot">Liste tronquée : seuls les fichiers les plus récents sont affichés.</p> : null}
      {undeclared ? <p className="docs-foot">{undeclared}.</p> : null}
      {documents.warnings.map((warning, index) => (
        <p className="docs-foot" key={`${index}:${warning}`}>
          <StatusGlyph status="TIMEOUT" /> {warning}
        </p>
      ))}
      {files > 0 ? (
        <p className="docs-foot">
          Les fichiers produits s’ouvrent là où le run les a écrits, sans copie.{data.timeline !== null ? ' Les étapes sans fichier ne sont pas listées : la frise les montre.' : ''}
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
