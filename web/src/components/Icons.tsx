// Icônes de l'interface : traits arrondis, couleur héritée (`.icon` dans styles.css). Les premières (repère 20×20)
// viennent du lancement et de la palette ; celles du QG (repère 24×24) viennent de la maquette de DESIGN.md.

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

/** Bonnet de Noël : commande « Tenue de Noël » de la palette (#82). */
export function HatIcon({ className = 'icon' }: IconProps) {
  return (
    <svg className={className} {...base}>
      <path d="M4 14c0-5 3-9 7-9 2 0 4 1 5 3" />
      <rect x="2.5" y="13" width="15" height="4" rx="2" />
      <circle cx="16.5" cy="7.5" r="1.8" />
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

// ---------- Icônes du QG (DESIGN.md) : repère 24×24 de la maquette, trait 2, couleur héritée ----------

const hud = { viewBox: '0 0 24 24', 'aria-hidden': true, focusable: false } as const;

/** Onglet Dashboard (l'ancien accueil, #48). */
export function HomeIcon({ className = 'icon' }: IconProps) {
  return (
    <svg className={className} {...hud}>
      <path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z" />
    </svg>
  );
}

/** Agenda coché : l'onglet « Aujourd'hui » (#48). */
export function TodayIcon({ className = 'icon' }: IconProps) {
  return (
    <svg className={className} {...hud}>
      <path d="M4 6h16v14H4zM4 10h16M8 3v4M16 3v4" />
      <path d="M8.5 14.5l2.2 2.2 4.8-4.7" />
    </svg>
  );
}

/** Bac à décisions : l'onglet « Décider ». */
export function DecideIcon({ className = 'icon' }: IconProps) {
  return (
    <svg className={className} {...base}>
      <path d="M3 11.5 5.2 4.6a1 1 0 0 1 .95-.7h7.7a1 1 0 0 1 .95.7L17 11.5v3.9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1Z" />
      <path d="M3 11.5h4l.9 1.8h4.2l.9-1.8h4" />
      <path d="m7.8 7.6 1.6 1.6 3-3.2" />
    </svg>
  );
}

/** Onglet Run en direct : un tracé d'enregistreur. */
export function PulseIcon({ className = 'icon' }: IconProps) {
  return (
    <svg className={className} {...hud}>
      <path d="M3 12h4l3-7 4 14 3-7h4" />
    </svg>
  );
}

/** Onglet Actions : quatre cases à coins coupés. */
export function GridIcon({ className = 'icon' }: IconProps) {
  return (
    <svg className={className} {...hud}>
      <path d="M5 4h5l1 1v5l-1 1H5L4 10V5zM14 4h5l1 1v5l-1 1h-5l-1-1V5zM5 13h5l1 1v5l-1 1H5l-1-1v-5zM14 13h5l1 1v5l-1 1h-5l-1-1v-5z" />
    </svg>
  );
}

/** Onglet Historique. */
export function ListIcon({ className = 'icon' }: IconProps) {
  return (
    <svg className={className} {...hud}>
      <path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01" />
    </svg>
  );
}

/** Bouton « Commandes » (palette Ctrl+K). */
export function CommandIcon({ className = 'icon' }: IconProps) {
  return (
    <svg className={className} {...hud}>
      <path d="M4 6l6 6-6 6M12 18h8" />
    </svg>
  );
}

export function SoundOnIcon({ className = 'icon' }: IconProps) {
  return (
    <svg className={className} {...hud}>
      <path d="M4 9h4l5-4v14l-5-4H4zM17 8.5a5 5 0 0 1 0 7M19.5 6a8.5 8.5 0 0 1 0 12" />
    </svg>
  );
}

export function SoundOffIcon({ className = 'icon' }: IconProps) {
  return (
    <svg className={className} {...hud}>
      <path d="M4 9h4l5-4v14l-5-4H4zM17 9l5 6M22 9l-5 6" />
    </svg>
  );
}

export function SunIcon({ className = 'icon' }: IconProps) {
  return (
    <svg className={className} {...hud}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" />
    </svg>
  );
}

export function MoonIcon({ className = 'icon' }: IconProps) {
  return (
    <svg className={className} {...hud}>
      <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" />
    </svg>
  );
}

export function CloseIcon({ className = 'icon' }: IconProps) {
  return (
    <svg className={className} {...hud}>
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
}

/** Mise à jour (#225) : flèche qui descend dans un plateau, comme un paquet qui arrive. */
export function UpdateIcon({ className = 'icon' }: IconProps) {
  return (
    <svg className={className} {...hud}>
      <path d="M12 4v10M8 10l4 4 4-4M4 15v4h16v-4" />
    </svg>
  );
}

/** Logo iZy OS : plaque à coins coupés, « Z » au trait. Couleurs par `.brand__logo` (styles.css). */
export function BrandLogo({ className = 'brand__logo' }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <path className="brand__logo-plate" d="M9 2h20l1 1v20l-7 7H3l-1-1V9z" />
      <path className="brand__logo-mark" d="M10.5 10h11l-11 12h11" />
    </svg>
  );
}
