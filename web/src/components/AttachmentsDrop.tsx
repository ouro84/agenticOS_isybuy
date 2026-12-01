import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { DragEvent, ReactNode } from 'react';
import { ApiError, uploadAttachment } from '../api.ts';
import { clientRefusal, directoryRefusal, endSentence, formatAttachmentSize, maxSizeText, uploadErrorText, uploadPercent } from '../attachmentModel.ts';
import { UploadIcon } from './DocumentIcons.tsx';
import { StatusGlyph } from './StatusGlyph.tsx';

/** Un fichier non déposé : son nom et la phrase qui dit pourquoi. */
interface Refusal {
  name: string;
  text: string;
}

interface Progress {
  name: string;
  loaded: number;
  total: number;
  /** Rang du fichier dans le lot (à partir de 1) et taille du lot. */
  index: number;
  count: number;
}

interface AttachmentsDropProps {
  subjectId: string;
  maxBytes: number;
  /** Au moins une pièce déposée : le parent relit le sujet et écrit `text` dans sa ligne d'état. */
  onUploaded: (text: string) => void;
  /** Voisin de la zone sur la même rangée (le bouton « Ajouter un lien ») ; progression et refus se rangent dessous. */
  aside?: ReactNode;
}

/** Les entrées du glisser-déposer qui sont des dossiers (le navigateur ne sait pas les envoyer) : leurs noms. */
function droppedDirectories(transfer: DataTransfer): Set<string> {
  const folders = new Set<string>();
  for (const item of Array.from(transfer.items)) {
    if (item.kind !== 'file') continue;
    const entry = typeof item.webkitGetAsEntry === 'function' ? item.webkitGetAsEntry() : null;
    if (entry?.isDirectory) folders.add(entry.name);
  }
  return folders;
}

const carriesFiles = (event: DragEvent): boolean => Array.from(event.dataTransfer.types).includes('Files');

/**
 * Zone de dépôt des pièces jointes (#76, maquette) : glisser-déposer, ou le bouton « choisis-le » qui ouvre le sélecteur
 * (le chemin du clavier). Plusieurs fichiers déposés à la fois partent l'un après l'autre ; un fichier refusé n'arrête pas
 * les suivants. Le plafond est vérifié avant l'envoi ; le reste (type, doublon, sujet clos) est jugé par le serveur et son
 * motif écrit sous la zone, annoncé. La progression est une vraie barre (`role="progressbar"`) doublée du texte.
 */
export function AttachmentsDrop({ subjectId, maxBytes, onUploaded, aside }: AttachmentsDropProps) {
  const uid = useId();
  const [over, setOver] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [refusals, setRefusals] = useState<Refusal[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const busyRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
    };
  }, []);

  // Un fichier lâché hors de la zone ne doit pas faire quitter le cockpit : le navigateur l'ouvrirait en remplaçant la page.
  useEffect(() => {
    const hasFiles = (event: globalThis.DragEvent): boolean => Array.from(event.dataTransfer?.types ?? []).includes('Files');
    const guard = (event: globalThis.DragEvent): void => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      if (event.type === 'dragover' && event.dataTransfer && !(event.target instanceof Element && event.target.closest('.pj-drop'))) {
        event.dataTransfer.dropEffect = 'none';
      }
    };
    document.addEventListener('dragover', guard);
    document.addEventListener('drop', guard);
    return () => {
      document.removeEventListener('dragover', guard);
      document.removeEventListener('drop', guard);
    };
  }, []);

  const send = useCallback(
    async (files: File[], folders: Set<string>): Promise<void> => {
      if (busyRef.current) return;
      busyRef.current = true;
      const controller = new AbortController();
      abortRef.current = controller;
      const failed: Refusal[] = [...folders].map((name) => ({ name, text: directoryRefusal(name) }));
      const added: string[] = [];
      setRefusals(failed);
      try {
        for (const [position, file] of files.entries()) {
          const tooBig = clientRefusal(file, maxBytes);
          if (tooBig !== null) {
            failed.push({ name: file.name, text: tooBig });
            continue;
          }
          setProgress({ name: file.name, loaded: 0, total: file.size, index: position + 1, count: files.length });
          try {
            const { name } = await uploadAttachment(
              subjectId,
              file,
              (loaded, total) => {
                if (mountedRef.current) setProgress({ name: file.name, loaded, total, index: position + 1, count: files.length });
              },
              controller.signal,
            );
            added.push(name);
          } catch (error) {
            if (controller.signal.aborted) return;
            failed.push({
              name: file.name,
              text: error instanceof ApiError
                ? uploadErrorText(error.status, { error: error.message, code: error.code ?? undefined, reason: error.reason ?? undefined }, maxBytes)
                : uploadErrorText(0, null, maxBytes),
            });
          }
        }
      } finally {
        busyRef.current = false;
        if (mountedRef.current) {
          setProgress(null);
          setRefusals([...failed]);
        }
      }
      if (added.length > 0 && mountedRef.current) {
        onUploaded(added.length === 1 ? `Pièce jointe ajoutée : ${added[0]}.` : `${added.length} pièces jointes ajoutées.`);
      }
    },
    [subjectId, maxBytes, onUploaded],
  );

  const onDrop = (event: DragEvent): void => {
    event.preventDefault();
    setOver(false);
    if (busyRef.current) return;
    const folders = droppedDirectories(event.dataTransfer);
    const files = Array.from(event.dataTransfer.files).filter((file) => !folders.has(file.name));
    if (files.length > 0 || folders.size > 0) void send(files, folders);
  };

  const busy = progress !== null;
  const errorsId = `${uid}-errors`;
  return (
    <>
      <div className="pj-tools">
        <div
          className="pj-drop"
          role="group"
          aria-label="Déposer des pièces jointes"
          data-over={over ? '' : undefined}
          data-busy={busy ? '' : undefined}
          onDragEnter={(event) => {
            if (carriesFiles(event)) {
              event.preventDefault();
              setOver(true);
            }
          }}
          onDragOver={(event) => {
            if (!carriesFiles(event)) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = busy ? 'none' : 'copy';
            setOver(true);
          }}
          onDragLeave={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false);
          }}
          onDrop={onDrop}
        >
          <UploadIcon className="icon pj-drop__icon" />
          <span className="pj-drop__main">
            Glisse un fichier ici ou{' '}
            <button type="button" className="pj-drop__pick" aria-disabled={busy ? 'true' : undefined} aria-describedby={`${uid}-hint`} onClick={() => !busy && inputRef.current?.click()}>
              choisis-le
            </button>
          </span>
          <span className="pj-drop__sub" id={`${uid}-hint`}>
            {maxSizeText(maxBytes)} au plus par fichier · pas d’exécutable ni de script
          </span>
          <input
            ref={inputRef}
            className="visually-hidden"
            type="file"
            multiple
            tabIndex={-1}
            aria-hidden="true"
            onChange={(event) => {
              const files = Array.from(event.target.files ?? []);
              event.target.value = '';
              if (files.length > 0) void send(files, new Set());
            }}
          />
        </div>
        {aside}
      </div>
      {progress !== null ? (
        <>
          <div
            className="pj-progress"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={uploadPercent(progress.loaded, progress.total)}
            aria-label={`Dépôt de ${progress.name}`}
          >
            <i style={{ width: `${uploadPercent(progress.loaded, progress.total)}%` }} />
          </div>
          <p className="docs-foot pj-progress__txt">
            Dépôt de <span className="mono">{progress.name}</span> · {formatAttachmentSize(progress.loaded)} sur {formatAttachmentSize(progress.total)}
            {progress.count > 1 ? ` · fichier ${progress.index} sur ${progress.count}` : ''}
          </p>
        </>
      ) : null}
      {refusals.length > 0 ? (
        <div className="pj-errs" id={errorsId} role="alert">
          {refusals.map((refusal, index) => (
            <p className="pj-err" key={`${index}:${refusal.name}`}>
              <StatusGlyph status="PANNE" />
              <span>
                <b>Dépôt refusé.</b> <span className="mono">{refusal.name}</span> : {endSentence(refusal.text)} Rien n’a été copié.
              </span>
            </p>
          ))}
          <button type="button" className="btn btn--sm pj-errs__close" onClick={() => setRefusals([])}>
            Fermer
          </button>
        </div>
      ) : null}
    </>
  );
}
