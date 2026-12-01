import { useId } from 'react';
import type { PjDocument } from '../api.ts';
import { addedText, formatAttachmentSize, pjAccessNote } from '../attachmentModel.ts';
import { fileKindText, isMissingReason } from '../documentModel.ts';
import type { DocumentGesture } from './DocumentPreview.tsx';
import { EyeIcon, FileIcon, MonitorIcon } from './DocumentIcons.tsx';
import { Slot } from './Hud.tsx';
import { FolderIcon } from './SubjectIcons.tsx';

/** Id du bouton « nom » d'une pièce : le focus lui revient quand l'aperçu se ferme. Le nom reste lisible, sans espace. */
export const pjNameDomId = (name: string): string => `docs-pj-${encodeURIComponent(name)}`;

interface PjRowProps {
  doc: PjDocument;
  /** Geste en cours pour cette pièce (bouton occupé), sinon null. */
  busy: DocumentGesture | null;
  previewing: boolean;
  onPreview: (doc: PjDocument) => void;
  onGesture: (doc: PjDocument, gesture: DocumentGesture) => void;
}

/**
 * Une pièce de `pj/` (#76, ADR-0044, maquette validée) : le nom est le geste principal (aperçu pour .md .txt .json, sinon
 * application Windows), deux pictogrammes doublent Ouvrir et Afficher. Un type que le serveur n'ouvre pas reste listé,
 * grisé, avec sa raison : les boutons restent là, indisponibles (`aria-disabled`, jamais `disabled`), le fichier est quand
 * même dans le dossier et visible des actions. Aucun chemin absolu.
 */
export function PjRow({ doc, busy, previewing, onPreview, onGesture }: PjRowProps) {
  const uid = useId();
  const { access } = doc;
  const labelId = `${uid}-label`;
  const whyId = `${uid}-why`;
  const note = pjAccessNote(access);
  const refused = access.reason !== null;
  const missing = isMissingReason(access.reason);
  const nameId = pjNameDomId(doc.name);
  const label = <span id={labelId}>{doc.name}</span>;
  return (
    <li className="doc" data-source="pj" data-missing={missing ? '' : undefined} data-refused={refused && !missing ? '' : undefined} data-previewing={previewing ? '' : undefined}>
      <Slot size={32} empty={refused}>
        <FileIcon extension={doc.extension} />
      </Slot>
      <span className="doc__main">
        {access.preview ? (
          <button type="button" id={nameId} className="doc__name doc__name--btn mono" aria-haspopup="dialog" title={`Aperçu dans iZy OS : ${doc.name}`} onClick={() => onPreview(doc)}>
            {label}
            <EyeIcon />
            <span className="visually-hidden"> : aperçu</span>
          </button>
        ) : access.open ? (
          <button
            type="button"
            id={nameId}
            className="doc__name doc__name--btn mono"
            title={`S’ouvre dans l’application Windows : ${doc.name}`}
            aria-busy={busy === 'open' ? 'true' : undefined}
            onClick={() => onGesture(doc, 'open')}
          >
            {label}
            <MonitorIcon />
            <span className="visually-hidden"> : ouvrir dans l’application</span>
          </button>
        ) : (
          <span className="doc__name mono" id={nameId} title={doc.name} tabIndex={-1} aria-describedby={note !== null ? whyId : undefined}>
            {label}
          </span>
        )}
        <span className="doc__sub">
          <span className="doc-src" data-source="pj">
            fichier
          </span>
          <span className="doc__kind">{fileKindText(doc.extension)}</span>
          <span className="doc__size">{formatAttachmentSize(doc.size)}</span>
        </span>
      </span>
      <span className="doc__origin">
        <span className="mono">{`pj\\ · ${addedText(doc.addedAt)}`}</span>
      </span>
      <span className="doc__actions">
        <button
          type="button"
          className="btn btn--sm doc__act"
          aria-label="Ouvrir dans l’application"
          title={access.open ? 'Ouvrir dans l’application' : 'Ouverture indisponible pour cette pièce'}
          aria-describedby={`${labelId}${note !== null ? ` ${whyId}` : ''}`}
          aria-disabled={access.open ? undefined : 'true'}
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
          title={access.reveal ? 'Afficher dans l’explorateur' : 'Affichage indisponible pour cette pièce'}
          aria-describedby={`${labelId}${note !== null ? ` ${whyId}` : ''}`}
          aria-disabled={access.reveal ? undefined : 'true'}
          aria-busy={busy === 'reveal' ? 'true' : undefined}
          onClick={() => {
            if (access.reveal) onGesture(doc, 'reveal');
          }}
        >
          <FolderIcon />
        </button>
      </span>
      {note !== null ? (
        <p className="doc__why" id={whyId}>
          {note}
        </p>
      ) : null}
    </li>
  );
}
