// Pictogrammes des sujets (ADR-0029), repris de la maquette #36 : repère 24×24, trait de `.icon` (styles.css),
// couleur héritée. À verser dans Icons.tsx quand un autre écran les utilisera.

interface IconProps {
  className?: string;
}

const hud = { viewBox: '0 0 24 24', 'aria-hidden': true, focusable: false } as const;

/** Dossier : le sujet. */
export function FolderIcon({ className = 'icon' }: IconProps) {
  return (
    <svg className={className} {...hud}>
      <path d="M3.5 7.5 6 5h5l2 2.5h7.5v11.5L18 21.5H3.5z" />
      <path d="M3.5 11h17" />
    </svg>
  );
}

/** Billet : une clé Jira. */
export function TicketIcon({ className = 'icon' }: IconProps) {
  return (
    <svg className={className} {...hud}>
      <path d="M3.5 7h17v3a2 2 0 0 0 0 4v3h-17v-3a2 2 0 0 0 0-4z" />
      <path d="M14 7v10" strokeDasharray="2 2" />
    </svg>
  );
}

/** Page : une page Notion, un document. */
export function DocIcon({ className = 'icon' }: IconProps) {
  return (
    <svg className={className} {...hud}>
      <path d="M6 3h8l4 4v14H6z" />
      <path d="M14 3v4h4M9 12h6M9 16h6" />
    </svg>
  );
}

/** Flèche sortante : le lien s'ouvre dans un autre onglet. */
export function ExternalIcon({ className = 'icon' }: IconProps) {
  return (
    <svg className={className} {...hud}>
      <path d="M14 4h6v6M20 4l-8.5 8.5M18 14v6H4V6h6" />
    </svg>
  );
}

/** Flèche qui revient : le parcours peut repasser par cette étape. */
export function LoopIcon({ className = 'icon' }: IconProps) {
  return (
    <svg className={className} {...hud}>
      <path d="M20 12a8 8 0 1 1-2.4-5.7M20 4v4.5h-4.5" />
    </svg>
  );
}

/** Chevron gauche : le fil d'Ariane. */
export function ChevronLeftIcon({ className = 'icon' }: IconProps) {
  return (
    <svg className={className} {...hud}>
      <path d="M15 5l-7 7 7 7" />
    </svg>
  );
}

/** Drapeau : un jalon. */
export function FlagIcon({ className = 'icon' }: IconProps) {
  return (
    <svg className={className} {...hud}>
      <path d="M6 21V4M6 5h11l-2.5 4 2.5 4H6" />
    </svg>
  );
}

/** Liste : tous les sujets. */
export function SubjectListIcon({ className = 'icon' }: IconProps) {
  return (
    <svg className={className} {...hud}>
      <path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01" />
    </svg>
  );
}

/** Flèche qui revient en arrière : reprendre la valeur du sujet. */
export function UndoIcon({ className = 'icon' }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 20 20" aria-hidden focusable={false}>
      <path d="M7 5 3.5 8.5 7 12" />
      <path d="M3.8 8.5H12a4.5 4.5 0 0 1 0 9H8" />
    </svg>
  );
}
