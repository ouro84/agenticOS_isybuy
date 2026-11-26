import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { ApiError, openOutput, revealOutput } from '../api.ts';
import type { DocumentGroup, DocumentVersion, LinkDocument, RunDocument, SubjectDetail, SubjectDocumentEntry, TimelineStep } from '../api.ts';
import { formatDate } from '../format.ts';
import { orderGroupsForDisplay, outputErrorText, partialText, refusalText, undeclaredText, VERSIONS_WARNING, versionsText } from '../documentModel.ts';
import { runPath } from '../routes.ts';
import { stateWord } from '../subjectModel.ts';
import { ChevronRightIcon, EyeIcon, FileIcon, LinkIcon, MonitorIcon } from './DocumentIcons.tsx';
import { DocumentPreview } from './DocumentPreview.tsx';
import type { DocumentGesture } from './DocumentPreview.tsx';
import { ZoneHeader, Panel } from './Hud.tsx';
import { Link } from './Link.tsx';
import { StatusBadge } from './StatusBadge.tsx';
import { StatusGlyph } from './StatusGlyph.tsx';
import { ExternalIcon, FolderIcon } from './SubjectIcons.tsx';
import { StepGlyph } from './SubjectTimeline.tsx';
import '../documents.css';

/** Refus pour lesquels le fichier n'existe plus ou n'est plus retrouvable : ligne barrée, case en pointillés. */
const MISSING_REASONS: ReadonlySet<string> = new Set(['unknown', 'action-absente', 'absent', 'not-file']);

/** Id du bouton « nom du fichier » : le focus lui revient quand l'aperçu se ferme. */
const nameDomId = (docId: string): string => `docs-name-${docId}`;

const isRun = (entry: SubjectDocumentEntry): entry is RunDocument => entry.source === 'run';
const isLink = (entry: SubjectDocumentEntry): entry is LinkDocument => entry.source === 'lien';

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
 * Une ligne de fichier produit. Le nom est le geste principal : aperçu pour `.md .txt .json`, application Windows sinon.
 * Deux pictogrammes à infobulle et nom accessible complet. Un fichier absent ou refusé reste visible, grisé, avec sa
 * raison écrite ; ses boutons sont `aria-disabled`, la raison liée, le lien vers le run gardé. Aucun chemin absolu.
 */
function RunRow({ doc, busy, previewing, onPreview, onGesture }: RunRowProps) {
  const uid = useId();
  const { access } = doc;
  const reason = access.reason;
  const whyId = `${uid}-why`;
  const labelId = `${uid}-label`;
  const missing = reason !== null && MISSING_REASONS.has(reason);
  const label = <span id={labelId}>{doc.name}</span>;
  const describedBy = (enabled: boolean): string => (enabled ? labelId : `${labelId} ${whyId}`);
  return (
    <li
      className="doc"
      data-source="run"
      data-missing={missing ? '' : undefined}
      data-refused={reason !== null && !missing ? '' : undefined}
      data-previewing={previewing ? '' : undefined}
    >
      <span className={reason !== null ? 'slot slot--empty' : 'slot'} aria-hidden="true" style={{ '--slot-size': '32px' } as CSSProperties}>
        <FileIcon extension={doc.extension} />
      </span>
      <span className="doc__main">
        {access.preview ? (
          <button type="button" id={nameDomId(doc.id)} className="doc__name doc__name--btn mono" aria-haspopup="dialog" title="Aperçu dans iZy OS" onClick={() => onPreview(doc)}>
            {label}
            <EyeIcon />
            <span className="visually-hidden"> : aperçu</span>
          </button>
        ) : access.open ? (
          <button
            type="button"
            id={nameDomId(doc.id)}
            className="doc__name doc__name--btn mono"
            title="S’ouvre dans l’application Windows"
            aria-busy={busy === 'open' ? 'true' : undefined}
            onClick={() => onGesture(doc, 'open')}
          >
            {label}
            <MonitorIcon />
            <span className="visually-hidden"> : ouvrir dans l’application</span>
          </button>
        ) : (
          <span className="doc__name mono">{label}</span>
        )}
        <span className="doc__sub">
          <span className="doc-src" data-source="run">
            run
          </span>
          {reason !== null ? (
            <span className="doc__missing">
              <StatusGlyph status="TIMEOUT" />
              {refusalText(reason)}
            </span>
          ) : null}
          {doc.folder !== null ? (
            <span className="doc__path mono" title={doc.folder === '' ? 'Racine du dossier de l’action' : doc.folder}>
              {doc.folder === '' ? '.\\' : `${doc.folder}\\`}
            </span>
          ) : null}
        </span>
      </span>
      <RunLink version={doc.head} />
      <span className="doc__actions">
        <button
          type="button"
          className="btn btn--sm doc__act"
          aria-label="Ouvrir dans l’application"
          title="Ouvrir dans l’application"
          aria-disabled={access.open ? undefined : 'true'}
          aria-describedby={describedBy(access.open)}
          aria-busy={busy === 'open' ? 'true' : undefined}
          onClick={() => {
            if (access.open) onGesture(doc, 'open');
          }}
        >
          <MonitorIcon />
        </button>
        <button
          type="button"
          className="btn btn--sm doc__act"
          aria-label="Afficher dans l’explorateur"
          title="Afficher dans l’explorateur"
          aria-disabled={access.reveal ? undefined : 'true'}
          aria-describedby={describedBy(access.reveal)}
          aria-busy={busy === 'reveal' ? 'true' : undefined}
          onClick={() => {
            if (access.reveal) onGesture(doc, 'reveal');
          }}
        >
          <FolderIcon />
        </button>
      </span>
      {reason !== null ? (
        <p className="doc__why" id={whyId}>
          Boutons indisponibles : {refusalText(reason)}. Le run qui l’a écrit reste lisible.
        </p>
      ) : null}
      <Versions doc={doc} />
    </li>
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
      <span className="slot" aria-hidden="true" style={{ '--slot-size': '32px' } as CSSProperties}>
        <LinkIcon />
      </span>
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

/** Un groupe : une étape de la frise (glyphe et état), « Hors parcours », ou les liens de `sujet.yaml`. */
function Group({ group, headingId, step, busyKey, previewId, onPreview, onGesture }: GroupProps) {
  // Une source inconnue (#76 ajoutera `pj`) ne rend rien, sans erreur.
  const documents = group.documents.filter((entry) => isRun(entry) || isLink(entry));
  if (documents.length === 0) return null;
  const links = group.kind === 'liens';
  return (
    <section className="docs-group" aria-labelledby={headingId}>
      <header
        className={links ? 'docs-group__head docs-group__head--links' : 'docs-group__head'}
        data-step-state={group.kind === 'etape' ? step?.state : undefined}
        data-kind={group.kind === 'etape' ? step?.kind : undefined}
      >
        {group.kind === 'etape' && step ? (
          <StepGlyph state={step.state} kind={step.kind} />
        ) : (
          <span className="docs-group__icon">{links ? <LinkIcon /> : <FolderIcon />}</span>
        )}
        <h3 className="docs-group__title" id={headingId}>
          {group.label}
        </h3>
        {group.kind === 'etape' && step ? <span className="docs-group__state">{stateWord(step.state)}</span> : null}
        {group.kind === 'hors-parcours' ? <span className="docs-group__state">action absente du parcours</span> : null}
        {links ? (
          <span className="docs-group__state">
            déclarés dans <span className="mono">sujet.yaml</span>
          </span>
        ) : null}
        {links ? <Count n={documents.length} one="lien" many="liens" /> : <Count n={documents.length} one="fichier" many="fichiers" />}
      </header>
      <ul className="docs-list">
        {documents.map((entry) =>
          isRun(entry) ? (
            <RunRow
              key={entry.id}
              doc={entry}
              previewing={previewId === entry.id}
              busy={busyKey === `${entry.id}|open` ? 'open' : busyKey === `${entry.id}|reveal` ? 'reveal' : null}
              onPreview={onPreview}
              onGesture={onGesture}
            />
          ) : isLink(entry) ? (
            <LinkRow key={entry.id} doc={entry} />
          ) : null,
        )}
      </ul>
    </section>
  );
}

interface Note {
  tone: 'ok' | 'error';
  text: string;
}

/**
 * Panneau « Documents » de la page d'un sujet (ADR-0033, D113, variante A) : un groupe par étape dans l'ordre de la
 * frise, « Hors parcours », puis les liens de `sujet.yaml` en fin de panneau. Le serveur calcule la liste ; le web la met
 * en phrases. Le nom d'un fichier texte ouvre l'aperçu latéral, les autres s'ouvrent dans l'application Windows.
 */
export function SubjectDocuments({ data }: { data: SubjectDetail }) {
  const { documents } = data;
  const steps = data.timeline?.steps ?? [];
  const baseId = useId();
  const groups = orderGroupsForDisplay(documents.groups);
  const files = documents.groups.reduce((sum, group) => sum + group.documents.filter(isRun).length, 0);
  const links = documents.groups.reduce((sum, group) => sum + group.documents.filter(isLink).length, 0);
  const total = files + links;

  const [previewId, setPreviewId] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [note, setNote] = useState<Note | null>(null);
  const busyRef = useRef(false);

  const previewDoc = previewId === null ? null : (documents.groups.flatMap((group) => group.documents).find((entry): entry is RunDocument => isRun(entry) && entry.id === previewId) ?? null);
  const previewStep = previewDoc?.stepId ? (steps.find((step) => step.id === previewDoc.stepId)?.label ?? null) : null;

  // Un succès s'efface seul ; une erreur reste jusqu'au geste suivant.
  useEffect(() => {
    if (note?.tone !== 'ok') return undefined;
    const timer = window.setTimeout(() => setNote(null), 6000);
    return () => window.clearTimeout(timer);
  }, [note]);

  const close = useCallback((): void => {
    if (previewId !== null) document.getElementById(nameDomId(previewId))?.focus();
    setPreviewId(null);
  }, [previewId]);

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

  const preview = useCallback((doc: RunDocument): void => {
    setNote(null);
    setPreviewId(doc.id);
  }, []);

  const undeclared = undeclaredText(documents.undeclared);
  return (
    <Panel tick="accent" className="docs" id="subj-docs" aria-labelledby="subj-docs-title">
      <ZoneHeader
        title="Documents"
        id="subj-docs-title"
        count={total}
        unit={
          total === 0
            ? 'aucun pour l’instant'
            : `${[files > 0 ? `${files} ${files > 1 ? 'fichiers produits' : 'fichier produit'}` : null, links > 0 ? `${links} ${links > 1 ? 'liens' : 'lien'}` : null].filter(Boolean).join(' et ')}, rangés par étape`
        }
      />
      <p className="docs-note" role="status" data-tone={note?.tone}>
        {note?.tone === 'error' ? <StatusGlyph status="ECHEC" /> : null}
        {note?.text}
      </p>
      {total === 0 ? (
        <>
          <p className="state">Aucun document pour l’instant.</p>
          <p className="docs-empty__text">
            Les fichiers que les actions déclarent produire (<span className="mono">outputs</span> du manifeste) et les liens de <span className="mono">sujet.yaml</span> apparaîtront ici.
          </p>
        </>
      ) : (
        groups.map((group, index) => (
          <Group
            key={group.key}
            group={group}
            headingId={`${baseId}-g${index}`}
            step={group.stepId ? steps.find((candidate) => candidate.id === group.stepId) : undefined}
            busyKey={busyKey}
            previewId={previewId}
            onPreview={preview}
            onGesture={gesture}
          />
        ))
      )}
      {documents.partial ? <p className="docs-foot">{partialText(documents.runsScanned, documents.runsTotal)}. Un fichier écrit seulement par un run plus ancien n’apparaît pas ; il reste accessible depuis la page de son run.</p> : null}
      {documents.truncated ? <p className="docs-foot">Liste tronquée : seuls les fichiers les plus récents sont affichés.</p> : null}
      {undeclared ? <p className="docs-foot">{undeclared}.</p> : null}
      {documents.warnings.map((warning, index) => (
        <p className="docs-foot" key={`${index}:${warning}`}>
          <StatusGlyph status="TIMEOUT" /> {warning}
        </p>
      ))}
      {total > 0 ? <p className="docs-foot">Les fichiers s’ouvrent là où le run les a écrits, sans copie. Les étapes sans fichier ne sont pas listées : la frise les montre.</p> : null}
      {previewDoc ? (
        <DocumentPreview
          doc={previewDoc}
          stepLabel={previewStep}
          busy={busyKey === `${previewDoc.id}|open` ? 'open' : busyKey === `${previewDoc.id}|reveal` ? 'reveal' : null}
          onClose={close}
          onGesture={(kind) => void gesture(previewDoc, kind)}
        />
      ) : null}
    </Panel>
  );
}
