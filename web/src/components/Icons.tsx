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

/** Carré plein aux angles arrondis : « arrêter ». */
export function StopIcon({ className = 'icon icon--solid' }: IconProps) {
  return (
    <svg className={className} {...base}>
      <rect x="5" y="5" width="10" height="10" rx="2" />
    </svg>
  );
}
