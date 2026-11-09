// Icônes du lancement et de la palette : traits arrondis, couleur héritée (`.icon` dans screens.css).

interface IconProps {
  className?: string;
}

const base = { viewBox: '0 0 20 20', 'aria-hidden': true, focusable: false } as const;

export function SearchIcon({ className = 'icon' }: IconProps) {
  return (
    <svg className={className} {...base}>
      <circle cx="8.5" cy="8.5" r="5.5" />
      <path d="M12.8 12.8 17 17" />
    </svg>
  );
}

/** Triangle de lecture : « lancer ». */
export function PlayIcon({ className = 'icon icon--solid' }: IconProps) {
  return (
    <svg className={className} {...base}>
      <path d="M6.5 4.6v10.8a.6.6 0 0 0 .92.5l8.4-5.4a.6.6 0 0 0 0-1L7.42 4.1a.6.6 0 0 0-.92.5Z" />
    </svg>
  );
}

export function ArrowIcon({ className = 'icon icon--nudge' }: IconProps) {
  return (
    <svg className={className} {...base}>
      <path d="M4 10h11M11 5.5 15.5 10 11 14.5" />
    </svg>
  );
}

export function BackIcon({ className = 'icon' }: IconProps) {
  return (
    <svg className={className} {...base}>
      <path d="M16 10H5M9 5.5 4.5 10 9 14.5" />
    </svg>
  );
}

/** Document : ouvrir un compte rendu. */
export function ReportIcon({ className = 'icon' }: IconProps) {
  return (
    <svg className={className} {...base}>
      <path d="M5.5 2.8h6l3.2 3.2v10.2a1 1 0 0 1-1 1h-8.2a1 1 0 0 1-1-1V3.8a1 1 0 0 1 1-1Z" />
      <path d="M11.3 2.9v3.3h3.3M7.2 10h5.6M7.2 13h3.6" />
    </svg>
  );
}

export function Spinner({ className = 'icon spinner' }: IconProps) {
  return (
    <svg className={className} {...base}>
      <path d="M10 3a7 7 0 1 1-7 7" />
    </svg>
  );
}

/** Flèche qui revient sur elle-même : « rejouer » (même action, mêmes valeurs). */
export function ReplayIcon({ className = 'icon' }: IconProps) {
  return (
    <svg className={className} {...base}>
      <path d="M4.2 10a5.8 5.8 0 1 0 1.9-4.3" />
      <path d="M5.6 2.9v3.3h3.3" />
    </svg>
  );
}

/** Bulle de reprise : « continuer » la conversation d'un run. */
export function ContinueIcon({ className = 'icon' }: IconProps) {
  return (
    <svg className={className} {...base}>
      <path d="M4 4.5h12a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H9.5L6 16.5v-3H4a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1Z" />
      <path d="M8 9h4.6M10.8 7.2 12.6 9l-1.8 1.8" />
    </svg>
  );
}

/** Embranchement : un run issu d'un autre (suite, relance). */
export function LineageIcon({ className = 'icon' }: IconProps) {
  return (
    <svg className={className} {...base}>
      <circle cx="6" cy="4.5" r="1.8" />
      <circle cx="14" cy="15.5" r="1.8" />
      <path d="M6 6.3v3.2a3 3 0 0 0 3 3h3.2M10.6 10.7l1.8 1.8-1.8 1.8" />
    </svg>
  );
}

/** Carré plein aux angles arrondis : « arrêter ». */
export function StopIcon({ className = 'icon icon--solid' }: IconProps) {
  return (
    <svg className={className} {...base}>
      <rect x="5" y="5" width="10" height="10" rx="2" />
    </svg>
  );
}
