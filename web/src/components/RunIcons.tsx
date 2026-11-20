// Pictogrammes de l'écran Run (repère 24×24, tracés de la maquette `docs/design/concours-ihm/synthese/v2.html`) :
// familles d'outils, instruments, bilan. Même trait que `Icons.tsx` (`.icon`, couleur héritée).
import type { ReactNode } from 'react';
import type { FamilyKey } from '../runLive.ts';

interface IconProps {
  className?: string;
}

function Svg({ className = 'icon', children }: IconProps & { children: ReactNode }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      {children}
    </svg>
  );
}

export const RunListIcon = ({ className }: IconProps) => (
  <Svg className={className}>
    <path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01" />
  </Svg>
);
export const RunClockIcon = ({ className }: IconProps) => (
  <Svg className={className}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 7.5V12l3 2" />
  </Svg>
);
export const RunToolIcon = ({ className }: IconProps) => (
  <Svg className={className}>
    <path d="M14.5 6.5a4 4 0 0 0 5 5L12 19a2.1 2.1 0 0 1-3-3z" />
  </Svg>
);
export const RunCoinIcon = ({ className }: IconProps) => (
  <Svg className={className}>
    <ellipse cx="12" cy="12" rx="8" ry="8.5" />
    <path d="M12 7.5v9M14.5 9.5c-.5-1-1.4-1.5-2.5-1.5-1.5 0-2.5.8-2.5 2s1 1.6 2.5 2 2.5.9 2.5 2.1-1 2-2.5 2c-1.2 0-2.1-.5-2.6-1.6" />
  </Svg>
);
export const RunLockIcon = ({ className }: IconProps) => (
  <Svg className={className}>
    <rect x="5" y="11" width="14" height="9" rx="1.5" />
    <path d="M8 11V8a4 4 0 0 1 8 0v3" />
  </Svg>
);
export const RunChatIcon = ({ className }: IconProps) => (
  <Svg className={className}>
    <path d="M5 5h14v10H10l-5 4z" />
  </Svg>
);
export const RunArrowIcon = ({ className }: IconProps) => (
  <Svg className={className}>
    <path d="M4 12h15M14 6l6 6-6 6" />
  </Svg>
);
export const RunPlayIcon = ({ className }: IconProps) => (
  <Svg className={className}>
    <path d="M8 5.5v13l10-6.5z" />
  </Svg>
);
export const RunFlagIcon = ({ className }: IconProps) => (
  <Svg className={className}>
    <path d="M6 21V4M6 5h11l-2.5 4 2.5 4H6" />
  </Svg>
);
export const RunDeniedIcon = ({ className }: IconProps) => (
  <Svg className={className}>
    <circle cx="12" cy="12" r="8" />
    <path d="M6.5 17.5l11-11" />
  </Svg>
);
export const RunOutputIcon = ({ className }: IconProps) => (
  <Svg className={className}>
    <path d="M4 6h16M4 12h10M4 18h13" />
  </Svg>
);
export const RunReplayIcon = ({ className }: IconProps) => (
  <Svg className={className}>
    <path d="M4 12a8 8 0 1 0 2.4-5.7M4 4v4.5h4.5" />
  </Svg>
);
export const RunContinueIcon = ({ className }: IconProps) => (
  <Svg className={className}>
    <path d="M5 12h12M13 7l5 5-5 5" />
  </Svg>
);
export const RunFileIcon = ({ className }: IconProps) => (
  <Svg className={className}>
    <path d="M6 3h8l4 4v14H6z" />
    <path d="M14 3v4h4M9 12h6M9 16h6" />
  </Svg>
);

/** Pictogramme d'une famille d'outil. */
export function FamilyIcon({ family, className }: IconProps & { family: FamilyKey }) {
  switch (family) {
    case 'jira':
      return (
        <Svg className={className}>
          <path d="M4 7h16v3a2 2 0 0 0 0 4v3H4v-3a2 2 0 0 0 0-4z" />
          <path d="M14 7v10" strokeDasharray="2 2" />
        </Svg>
      );
    case 'equip':
      return (
        <Svg className={className}>
          <circle cx="12" cy="12" r="3" />
          <path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1" />
        </Svg>
      );
    case 'cmd':
      return (
        <Svg className={className}>
          <path d="M4 6l6 6-6 6M12 18h8" />
        </Svg>
      );
    case 'read':
      return <RunFileIcon className={className} />;
    case 'explo':
      return (
        <Svg className={className}>
          <circle cx="11" cy="11" r="6.5" />
          <path d="M16 16l4.5 4.5" />
        </Svg>
      );
    case 'write':
      return (
        <Svg className={className}>
          <path d="M4 20l1-5L15.5 4.5l4 4L9 19z" />
          <path d="M13 7l4 4" />
        </Svg>
      );
    case 'agent':
      return (
        <Svg className={className}>
          <circle cx="9" cy="8" r="3.5" />
          <path d="M2.5 20c.5-4 3-6 6.5-6s6 2 6.5 6" />
          <circle cx="17" cy="9" r="2.5" />
          <path d="M16 14c3 0 5 1.6 5.5 5" />
        </Svg>
      );
    case 'web':
      return (
        <Svg className={className}>
          <circle cx="12" cy="12" r="8.5" />
          <path d="M3.5 12h17M12 3.5c2.5 2.6 3.5 5.4 3.5 8.5s-1 5.9-3.5 8.5c-2.5-2.6-3.5-5.4-3.5-8.5s1-5.9 3.5-8.5z" />
        </Svg>
      );
    case 'artifact':
      return (
        <Svg className={className}>
          <rect x="4" y="4.5" width="16" height="15" rx="1.5" />
          <path d="M4 9h16M8 13h8M8 16h5" />
        </Svg>
      );
    default:
      return <RunToolIcon className={className} />;
  }
}
