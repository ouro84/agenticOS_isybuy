// Pictogrammes de l'écran Actions, repris de la maquette (`i-claude`, `i-script`, `i-cloud`, `i-cal`, `i-bolt`,
// `i-x`) : repère 24×24, trait 2, couleur héritée (`.icon` de styles.css). À verser dans Icons.tsx au besoin.

interface IconProps {
  className?: string;
}

const hud = { viewBox: '0 0 24 24', 'aria-hidden': true, focusable: false } as const;

/** Runner Claude : l'étoile à huit branches. */
export function ClaudeIcon({ className = 'icon' }: IconProps) {
  return (
    <svg className={className} {...hud}>
      <path d="M12 3v18M3 12h18M5.6 5.6l12.8 12.8M18.4 5.6L5.6 18.4" />
    </svg>
  );
}

/** Runner Script : chevrons de code. */
export function ScriptIcon({ className = 'icon' }: IconProps) {
  return (
    <svg className={className} {...hud}>
      <path d="M8 8l-4 4 4 4M16 8l4 4-4 4M13.5 6l-3 12" />
    </svg>
  );
}

/** Déclencheur cloud. */
export function CloudIcon({ className = 'icon' }: IconProps) {
  return (
    <svg className={className} {...hud}>
      <path d="M7 18h10.5a4 4 0 0 0 .3-8A6 6 0 0 0 6.2 9.3 4.4 4.4 0 0 0 7 18z" />
    </svg>
  );
}

/** Passage planifié. */
export function CalendarIcon({ className = 'icon' }: IconProps) {
  return (
    <svg className={className} {...hud}>
      <rect x="4" y="5.5" width="16" height="14" rx="1.5" />
      <path d="M4 10h16M8.5 3.5v4M15.5 3.5v4" />
    </svg>
  );
}

/** Lancer : l'éclair de l'Ordre de mission. */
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

/** Pictogramme du runner d'une action. */
export function RunnerIcon({ runner, className }: { runner: string; className?: string }) {
  if (runner === 'script') return <ScriptIcon className={className} />;
  if (runner === 'cloud-trigger') return <CloudIcon className={className} />;
  return <ClaudeIcon className={className} />;
}
