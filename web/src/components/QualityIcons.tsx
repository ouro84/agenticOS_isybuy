// Icônes de l'écran Qualité (#42) : traits arrondis, couleur héritée (`.icon` de styles.css), reprises de la maquette.

interface IconProps {
  className?: string;
}

const square = { viewBox: '0 0 24 24', 'aria-hidden': true, focusable: false } as const;
const small = { viewBox: '0 0 20 20', 'aria-hidden': true, focusable: false } as const;

/** Trois cases de jauge en biais, l'unité visuelle du système : entrée « Qualité ». */
export function QualityIcon({ className = 'icon' }: IconProps) {
  return (
    <svg className={className} {...square}>
      <path d="M3.5 18l2.5-9h3.5l-2.5 9zM10.25 18l2.5-9h3.5l-2.5 9zM17 18l2.5-9H23" />
    </svg>
  );
}

export function CoinIcon({ className = 'icon' }: IconProps) {
  return (
    <svg className={className} {...square}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M14.6 9.3c-.6-.8-1.5-1.2-2.6-1.2-1.4 0-2.4.7-2.4 1.8 0 2.5 5.2 1.4 5.2 4.1 0 1.1-1.1 1.9-2.7 1.9-1.2 0-2.2-.5-2.8-1.3M12 6.4v1.7M12 16v1.6" />
    </svg>
  );
}

export function WatchIcon({ className = 'icon' }: IconProps) {
  return (
    <svg className={className} {...square}>
      <circle cx="12" cy="13.5" r="7.5" />
      <path d="M12 13.5V9.5M9.5 3h5M12 3v3M18.5 6.5l1.5-1.5" />
    </svg>
  );
}

export function ClockIcon({ className = 'icon' }: IconProps) {
  return (
    <svg className={className} {...square}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3.2 2" />
    </svg>
  );
}

/** Flèche de tendance : la direction de la valeur (jamais le verdict). */
export function TrendArrow({ direction }: { direction: 'up' | 'down' | 'flat' }) {
  return (
    <svg {...small}>
      {direction === 'up' ? <path d="M10 16V4.5M5 9.5l5-5 5 5" /> : null}
      {direction === 'down' ? <path d="M10 4v11.5M5 10.5l5 5 5-5" /> : null}
      {direction === 'flat' ? <path d="M4 10h12M12 6l4 4-4 4" /> : null}
    </svg>
  );
}

/** Chevron de tri et de dépli (pointe vers le bas ; tourné par le CSS). */
export function SortArrow({ className }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 10 10" aria-hidden="true" focusable="false">
      <path d="M2 3.5l3 3 3-3" />
    </svg>
  );
}

export function ChevronIcon({ className = 'icon' }: IconProps) {
  return (
    <svg className={className} {...small}>
      <path d="M8 5l5 5-5 5" />
    </svg>
  );
}

export function ArrowIcon({ className = 'icon' }: IconProps) {
  return (
    <svg className={className} {...small}>
      <path d="M4 10h11M11 5.5 15.5 10 11 14.5" />
    </svg>
  );
}
