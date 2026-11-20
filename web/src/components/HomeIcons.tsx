// Pictogrammes de l'accueil absents d'`Icons.tsx` (repère 24×24 de la maquette `v2.html`, même gabarit que les
// icônes du QG : trait 2, couleur héritée, classe `.icon`). Décoratifs : `aria-hidden`.
import type { ReactNode } from 'react';
import type { ToolFamily } from '../homeData.ts';

interface IconProps {
  className?: string;
}

const hud = { viewBox: '0 0 24 24', 'aria-hidden': true, focusable: false } as const;

function Svg({ className = 'icon', children }: IconProps & { children: ReactNode }) {
  return (
    <svg className={className} {...hud}>
      {children}
    </svg>
  );
}

/** Rapport d'agent, CR à relire (`i-chat`). */
export const ChatIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M5 5h14v10H10l-5 4z" />
  </Svg>
);

/** Prochain passage (`i-cal`). */
export const CalendarIcon = (p: IconProps) => (
  <Svg {...p}>
    <rect x="4" y="5.5" width="16" height="14" rx="1.5" />
    <path d="M4 10h16M8.5 3.5v4M15.5 3.5v4" />
  </Svg>
);

/** Coche (`i-check`). */
export const CheckIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  </Svg>
);

/** Bouclier (`i-shield`) : secteur calme, aucun agent en mission. */
export const ShieldIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 3l7.5 3v6c0 4.5-3.2 7.6-7.5 9-4.3-1.4-7.5-4.5-7.5-9V6z" />
    <path d="M8.5 12l2.5 2.5 4.5-5" />
  </Svg>
);

/** Éclair (`i-bolt`) : lancer. */
export const BoltIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M13 3L5 13.5h6L10 21l8-10.5h-6z" />
  </Svg>
);

/** Rejeu (`i-replay`). */
export const ReplayMark = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 12a8 8 0 1 0 2.4-5.7M4 4v4.5h4.5" />
  </Svg>
);

/** Suite (`i-cont`) : « n de plus ». */
export const MoreIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M5 12h12M13 7l5 5-5 5" />
  </Svg>
);

/** Nuage (`i-cloud`) : déclencheur cloud. */
export const CloudIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M7 18h10.5a4 4 0 0 0 .3-8A6 6 0 0 0 6.2 9.3 4.4 4.4 0 0 0 7 18z" />
  </Svg>
);

/** Ouvrir dans un nouvel onglet. */
export const ExternalIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M10 5H5v14h14v-5" />
    <path d="M14 4h6v6M20 4l-9 9" />
  </Svg>
);

/** Pictogramme d'une famille d'outils (Dernière action). */
export function ToolFamilyIcon({ family, className }: IconProps & { family: ToolFamily }) {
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
      return (
        <Svg className={className}>
          <path d="M6 3h8l4 4v14H6z" />
          <path d="M14 3v4h4M9 12h6M9 16h6" />
        </Svg>
      );
    case 'explo':
    case 'web':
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
    default:
      return (
        <Svg className={className}>
          <path d="M14.5 6.5a4 4 0 0 0 5 5L12 19a2.1 2.1 0 0 1-3-3z" />
        </Svg>
      );
  }
}
