// Pictogrammes de l'écran Lancer, repris de la maquette (`i-cal`, `i-bolt`, `i-x`) : repère 24×24, trait 2, couleur
// héritée (`.icon` de styles.css). À verser dans Icons.tsx au besoin.

interface IconProps {
  className?: string;
}

const hud = { viewBox: '0 0 24 24', 'aria-hidden': true, focusable: false } as const;

/** Passage planifié. */
export function CalendarIcon({ className = 'icon' }: IconProps) {
  return (
    <svg className={className} {...hud}>
      <rect x="4" y="5.5" width="16" height="14" rx="1.5" />
      <path d="M4 10h16M8.5 3.5v4M15.5 3.5v4" />
    </svg>
  );
}

/** Lancer : l'éclair du panneau Lancement. */
export function BoltIcon({ className = 'icon' }: IconProps) {
  return (
    <svg className={className} {...hud}>
      <path d="M13 3L5 13.5h6L10 21l8-10.5h-6z" />
    </svg>
  );
}

/** Vérification à reprendre. */
export function CrossIcon({ className = 'icon' }: IconProps) {
  return (
    <svg className={className} {...hud}>
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
}
