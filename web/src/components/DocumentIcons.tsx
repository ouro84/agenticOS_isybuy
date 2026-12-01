// Pictogrammes du panneau Documents et de l'aperçu (ADR-0033), repris de la maquette #40 : repère 24x24, trait de `.icon`
// (styles.css), couleur héritée. `DocIcon`, `FolderIcon` et `ExternalIcon` viennent de SubjectIcons.tsx.
import { DocIcon } from './SubjectIcons.tsx';

interface IconProps {
  className?: string;
}

const hud = { viewBox: '0 0 24 24', 'aria-hidden': true, focusable: false } as const;

/** Œil : l'aperçu dans iZy OS. */
export function EyeIcon({ className = 'icon' }: IconProps) {
  return (
    <svg className={className} {...hud}>
      <path d="M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z" />
      <circle cx="12" cy="12" r="2.8" />
    </svg>
  );
}

/** Écran : l'application Windows par défaut. */
export function MonitorIcon({ className = 'icon' }: IconProps) {
  return (
    <svg className={className} {...hud}>
      <path d="M4 4h16v12H4z" />
      <path d="M4 8h16M9 20h6M12 16v4" />
    </svg>
  );
}

/** Maillons : un lien de `sujet.yaml`. */
export function LinkIcon({ className = 'icon' }: IconProps) {
  return (
    <svg className={className} {...hud}>
      <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" />
      <path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
    </svg>
  );
}

/** Flèche vers un plateau : la zone de dépôt des pièces jointes (#76). */
export function UploadIcon({ className = 'icon' }: IconProps) {
  return (
    <svg className={className} {...hud}>
      <path d="M12 16V5m0 0-4 4m4-4 4 4" />
      <path d="M5 15v3a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-3" />
    </svg>
  );
}

/** Chevron droit : le repli des versions. */
export function ChevronRightIcon({ className = 'icon' }: IconProps) {
  return (
    <svg className={className} {...hud}>
      <path d="M9 6l6 6-6 6" />
    </svg>
  );
}

/** Tableau : .xlsx, .csv. */
export function TableIcon({ className = 'icon' }: IconProps) {
  return (
    <svg className={className} {...hud}>
      <path d="M5 3h14v18H5z" />
      <path d="M5 9h14M5 15h14M11 3v18" />
    </svg>
  );
}

/** Image : .png, .jpg, .jpeg. */
export function PictureIcon({ className = 'icon' }: IconProps) {
  return (
    <svg className={className} {...hud}>
      <path d="M3.5 5h17v14h-17z" />
      <path d="M3.5 16l5-5 4 4 3-3 5 5" />
      <circle cx="15.5" cy="9" r="1.4" />
    </svg>
  );
}

/** Pictogramme d'un fichier selon son extension (en minuscules, avec le point). */
export function FileIcon({ extension, className }: { extension: string; className?: string }) {
  if (extension === '.xlsx' || extension === '.csv') return <TableIcon className={className} />;
  if (extension === '.png' || extension === '.jpg' || extension === '.jpeg') return <PictureIcon className={className} />;
  return <DocIcon className={className} />;
}
