import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ApiError, fetchOutputPreview } from '../api.ts';
import type { OutputPreview, RunDocument } from '../api.ts';
import { formatDate } from '../format.ts';
import { documentKey, formatJsonPreview, outputErrorText, versionsText } from '../documentModel.ts';
import { runPath, useRoute } from '../routes.ts';
import { showsRunLink, waitingLocal } from '../skeletons/detailTemplates.ts';
import { FileIcon, MonitorIcon } from './DocumentIcons.tsx';
import { Slot } from './Hud.tsx';
import { SkeletonZone } from './Skeleton.tsx';
import { PreviewSkeleton } from './skeletons/DetailSkeletons.tsx';
import { CloseIcon } from './Icons.tsx';
import { Link } from './Link.tsx';
import { StatusBadge } from './StatusBadge.tsx';
import { FolderIcon } from './SubjectIcons.tsx';
import '../documents.css';

/** Les deux gestes d'une ligne de fichier : l'application Windows par défaut, ou la sélection dans l'explorateur. */
export type DocumentGesture = 'open' | 'reveal';

type Load = { phase: 'loading' } | { phase: 'error'; text: string } | { phase: 'ready'; preview: OutputPreview };

interface DocumentPreviewProps {
  doc: RunDocument;
  /** Libellé de l'étape de la tête, null hors parcours. */
  stepLabel: string | null;
  /** Geste en cours pour ce document (bouton occupé), sinon null. */
  busy: DocumentGesture | null;
  onClose: () => void;
  onGesture: (gesture: DocumentGesture) => void;
}

// Rendu Markdown dans son propre morceau (comme le CR de RunDetailView) : chargé à la demande, jamais dans le morceau principal.
const Markdown = lazy(() => import('./Markdown.tsx').then((module) => ({ default: module.Markdown })));

/** Contenu d'un aperçu prêt : `.md` rendu sans HTML brut ni image ; `.txt` et `.json` en nœud texte d'un `<pre>`, jamais évalués. */
function PreviewContent({ preview }: { preview: OutputPreview }) {
  if (preview.kind === 'markdown') {
    // En attendant le morceau, le texte brut s'affiche tel quel dans un `<pre>` : aucun HTML interprété.
    return (
      <Suspense fallback={<pre className="preview__pre">{preview.content}</pre>}>
        <Markdown source={preview.content} variant="document" />
      </Suspense>
    );
  }
  const text = preview.kind === 'json' ? formatJsonPreview(preview.content) : preview.content;
  return <pre className="preview__pre">{text}</pre>;
}

/**
 * Aperçu latéral d'un fichier produit (ADR-0033, D93, D117) : panneau non modal de 680 px (plein écran sous 820 px), la
 * page reste lisible et utilisable. Le focus entre sur « Fermer » ; Échap ferme (le parent rend alors le focus au nom du
 * fichier). Rendu dans `document.body` : un ancêtre à `clip-path` couperait un élément fixe. Le texte du fichier n'est
 * jamais injecté en HTML ; une erreur s'écrit en phrase, sans chemin.
 */
export function DocumentPreview({ doc, stepLabel, busy, onClose, onGesture }: DocumentPreviewProps) {
  const { runId, n } = doc.head;
  const [load, setLoad] = useState<Load>({ phase: 'loading' });
  const route = useRoute();
  const closeRef = useRef<HTMLButtonElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);

  // Le focus entre à l'ouverture et quand on passe à un autre fichier ; pas quand un nouveau run réécrit le même fichier
  // (sa tête et son id changent, la clé nom et dossier reste).
  const fileKey = documentKey(doc);
  useEffect(() => {
    closeRef.current?.focus();
  }, [fileKey]);

  useEffect(() => {
    const controller = new AbortController();
    setLoad({ phase: 'loading' });
    fetchOutputPreview(runId, n, controller.signal).then(
      (preview) => {
        if (controller.signal.aborted) return;
        setLoad({ phase: 'ready', preview });
        bodyRef.current?.scrollTo({ top: 0 });
      },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        setLoad({
          phase: 'error',
          text: error instanceof ApiError ? outputErrorText(error) : outputErrorText({ status: -1, code: null, reason: null }),
        });
      },
    );
    return () => controller.abort();
  }, [runId, n]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && !event.defaultPrevented) onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const when = formatDate(doc.head.createdAt);
  const { access } = doc;
  return createPortal(
    <aside className="preview" role="dialog" aria-modal="false" aria-labelledby="doc-preview-title">
      <header className="preview__head">
        <Slot size={40}>
          <FileIcon extension={doc.extension} />
        </Slot>
        <div className="preview__id">
          <h2 className="preview__title mono" id="doc-preview-title">
            {doc.name}
          </h2>
          <p className="preview__meta">
            <span className="doc-src" data-source="run">
              run
            </span>
            {doc.folder !== null ? <span className="mono">{doc.folder === '' ? '.\\' : `${doc.folder}\\`}</span> : null}
          </p>
          <p className="preview__meta">
            {/* Sur la page de ce run, le lien mènerait à la page courante : masqué (revue de #98). */}
            {showsRunLink(doc.head.runId, route) ? (
              <Link to={runPath(doc.head.runId)} className="doc__run" title={`Ouvrir le run du ${when}`}>
                <StatusBadge status={doc.head.status} compact />
                <span>
                  run du <b className="num">{when}</b>
                </span>
              </Link>
            ) : null}
            {stepLabel ? <span>{stepLabel}</span> : null}
            {doc.older.length > 0 ? <span>{versionsText(doc.older.length)}, celle-ci est la dernière</span> : null}
          </p>
        </div>
        <button type="button" className="btn btn--sm btn--icon preview__close" ref={closeRef} onClick={onClose} aria-label="Fermer l’aperçu" title="Fermer (Échap)">
          <CloseIcon />
        </button>
      </header>
      <div className="preview__acts">
        <button
          type="button"
          className="btn btn--sm"
          aria-disabled={access.open ? undefined : 'true'}
          aria-busy={busy === 'open' ? 'true' : undefined}
          onClick={() => {
            if (access.open) onGesture('open');
          }}
        >
          <MonitorIcon />
          Ouvrir dans l’application
        </button>
        <button
          type="button"
          className="btn btn--sm"
          aria-disabled={access.reveal ? undefined : 'true'}
          aria-busy={busy === 'reveal' ? 'true' : undefined}
          onClick={() => {
            if (access.reveal) onGesture('reveal');
          }}
        >
          <FolderIcon />
          Afficher dans l’explorateur
        </button>
      </div>
      <div className="preview__body" ref={bodyRef} role="region" aria-label="Contenu du fichier" aria-busy={load.phase === 'loading' ? 'true' : undefined} tabIndex={0}>
        <SkeletonZone waiting={waitingLocal(load.phase === 'loading')} label="de l’aperçu" skeleton={<PreviewSkeleton />}>
          {load.phase === 'error' ? (
            <p className="state" role="status">
              {load.text}
            </p>
          ) : null}
          {load.phase === 'ready' ? <PreviewContent preview={load.preview} /> : null}
        </SkeletonZone>
      </div>
      <p className="preview__foot">Aperçu en lecture seule : le fichier sur le disque fait foi.</p>
    </aside>,
    document.body,
  );
}
