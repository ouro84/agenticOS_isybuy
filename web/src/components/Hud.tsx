// Briques du cadre commun (« Le QG d'iZy », DESIGN.md) pour les écrans : panneau à coins coupés, en-tête de zone,
// case d'objet, jauge segmentée. Elles ne posent que des classes de styles.css ; un écran peut aussi écrire les
// classes à la main (mode d'emploi : docs/design/portage/fondations/socle.md).
import type { CSSProperties, ElementType, ReactNode } from 'react';
import type { RunStatus } from '../api.ts';
import { StatusGlyph } from './StatusGlyph.tsx';

/** Couleur d'angle d'une zone : un statut, ou la sarcelle (« accent »). */
export type Tick = RunStatus | 'accent';

interface PanelProps {
  /** Balise rendue : `section` par défaut. */
  as?: ElementType;
  /** Couleur de l'angle haut gauche (sinon `border-strong`). */
  tick?: Tick;
  /** Ombre « panneau surélevé » : En mission, barre de mission, Mission terminée, Ordre de mission. */
  raised?: boolean;
  className?: string;
  children: ReactNode;
  [attribute: string]: unknown;
}

/** Panneau à coins coupés (14 px), angle dans la couleur de la zone. Les autres attributs passent à la balise. */
export function Panel({ as: Tag = 'section', tick, raised = false, className, children, ...rest }: PanelProps) {
  const classes = ['panel', raised ? 'panel--raised' : null, className].filter(Boolean).join(' ');
  return (
    <Tag {...rest} className={classes} data-tick={tick}>
      {children}
    </Tag>
  );
}

interface ZoneHeaderProps {
  /** Titre de zone (h2 par défaut), précédé du chevron dans la couleur `--tick` du panneau. */
  title: ReactNode;
  /** Id du titre, pour `aria-labelledby` du panneau. */
  id?: string;
  level?: 2 | 3;
  /** Compteur (Oxanium 46 px). */
  count?: number | string;
  /** Unité ou méta à droite (« CR non lus », « depuis 24 h »). */
  unit?: ReactNode;
  className?: string;
}

/** En-tête de zone : titre et chevron à gauche, compteur et unité à droite, 16 px au-dessus du contenu. */
export function ZoneHeader({ title, id, level = 2, count, unit, className }: ZoneHeaderProps) {
  const Heading = level === 2 ? 'h2' : 'h3';
  return (
    <header className={['zone-head', className].filter(Boolean).join(' ')}>
      <Heading className="zone-head__title" id={id}>
        {title}
      </Heading>
      {count !== undefined || unit ? (
        <span className="zone-head__count">
          {count !== undefined ? <b className="num">{count}</b> : null}
          {unit ? <span className="zone-head__unit">{unit}</span> : null}
        </span>
      ) : null}
    </header>
  );
}

interface SlotProps {
  /** Taille du carré en px (40 par défaut ; 44 à 52 en tête, 26 à 32 en liste). */
  size?: number;
  /** Variante statut : fond `-soft`, pictogramme du statut si `children` est absent. */
  status?: RunStatus;
  /** Variante « rapport d'agent » : fond sarcelle. */
  report?: boolean;
  /** Case en pointillés (« jamais lancée »). */
  empty?: boolean;
  /** Libellé accessible ; sans lui, la case est décorative. */
  label?: string;
  className?: string;
  /** Pictogramme (une icône de `Icons.tsx`) ; à défaut, celui du statut. */
  children?: ReactNode;
}

/** Case d'objet à coins coupés (8 px) : outil, run, passage, CR. */
export function Slot({ size, status, report = false, empty = false, label, className, children }: SlotProps) {
  const classes = ['slot', report ? 'slot--report' : null, empty ? 'slot--empty' : null, className].filter(Boolean).join(' ');
  const style = size ? ({ '--slot-size': `${size}px` } as CSSProperties) : undefined;
  return (
    <span
      className={classes}
      style={style}
      data-status={status}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      {children ?? (status ? <StatusGlyph status={status} /> : null)}
    </span>
  );
}

interface GaugeProps {
  /** Nombre de cases. */
  total: number;
  /** Cases allumées (bornées à `total`). */
  filled: number;
  /** Case courante à 55 % de la couleur (la minute qui court) ; aucune si absent. */
  current?: boolean;
  /** Couleur des cases allumées : EN_COURS par défaut. */
  tone?: 'accent' | 'TIMEOUT' | 'PANNE' | 'OK';
  /** Hauteur en px (20 run, 16 accueil, 12 à 14 instruments, 8 recharge). */
  height?: number;
  className?: string;
}

/**
 * Jauge segmentée : cases égales inclinées de -18°. Toujours `aria-hidden` : l'appelant écrit à côté la valeur et
 * l'échelle (« une case par 30 s, échelle 5 min »).
 */
export function Gauge({ total, filled, current = false, tone, height, className }: GaugeProps) {
  const count = Math.max(0, Math.floor(total));
  const on = Math.max(0, Math.min(count, Math.floor(filled)));
  const style = height ? ({ '--gauge-h': `${height}px` } as CSSProperties) : undefined;
  return (
    <div className={['gauge', className].filter(Boolean).join(' ')} data-tone={tone} style={style} aria-hidden="true">
      {Array.from({ length: count }, (_, index) => (
        <i key={index} data-on={index < on ? '' : undefined} data-now={current && index === on && on < count ? '' : undefined} />
      ))}
    </div>
  );
}
