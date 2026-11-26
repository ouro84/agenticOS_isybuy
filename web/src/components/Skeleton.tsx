// Squelettes de chargement (#78, ADR-0036) : primitives et zone. Les classes sont dans skeleton.css.
// Un gabarit d'écran pose ces primitives dans les vraies classes de mise en page de l'écran ; la zone décide quand
// le squelette paraît (150 ms), combien de temps il reste (300 ms) et le fondu croisé à l'arrivée des données.

import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { useDelayedSkeleton } from '../hooks.ts';
import { wrapText } from '../skeletons/wrapText.ts';

const cls = (...parts: Array<string | undefined | false>): string => parts.filter(Boolean).join(' ');
const vars = (values: Record<string, string | undefined>): CSSProperties => {
  const style: Record<string, string> = {};
  for (const [key, value] of Object.entries(values)) if (value !== undefined) style[key] = value;
  return style as CSSProperties;
};

/** Ligne de texte pleine largeur : prend la boîte de ligne de l'élément hôte (police, interligne). */
export function SkeletonLine({ width, inline, className }: { width?: string; inline?: boolean; className?: string }) {
  return <span className={cls('skeleton', 'skeleton-line', inline && 'skeleton-line--in', className)} style={vars({ '--w': width })} aria-hidden="true" />;
}

/** Ligne qui passe à la ligne comme le vrai texte : `chars` caractères transparents en mots de longueurs variées, une barre par ligne. */
export function SkeletonWrap({ chars = 60, className }: { chars?: number; className?: string }) {
  return (
    <span className={cls('skeleton', 'skeleton-line--wrap', className)} aria-hidden="true">
      {wrapText(chars)}
    </span>
  );
}

/** Case d'objet, jauge, graphe, zone de texte longue. `cut` : coupe d'angle (jeton, ex. `var(--cut-s)`). */
export function SkeletonBlock({ width, height, cut, className }: { width?: string; height?: string; cut?: string; className?: string }) {
  return <span className={cls('skeleton', 'skeleton-block', className)} style={vars({ '--w': width, '--h': height, '--cut': cut })} aria-hidden="true" />;
}

/** Pastille de statut sans libellé, alignée sur la ligne de base de `.badge`. */
export function SkeletonPill({ width, className }: { width?: string; className?: string }) {
  return <span className={cls('skeleton', 'skeleton-pill', className)} style={vars({ '--w': width })} aria-hidden="true" />;
}

/** Cercle (avatar) : seul arrondi permis. */
export function SkeletonCircle({ size, className }: { size?: string; className?: string }) {
  return <span className={cls('skeleton', 'skeleton-circle', className)} style={vars({ '--d': size })} aria-hidden="true" />;
}

const reducedMotion = (): boolean =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export interface SkeletonZoneProps {
  /** Vrai au premier chargement sans donnée ni erreur (`isWaiting`). */
  waiting: boolean;
  /** Complète « Chargement … » (le libellé porte son « de », « du », « des ») pour les lecteurs d'écran. */
  label: string;
  /** Gabarit : les vraies classes de mise en page, avec des primitives. Rendu `aria-hidden`. */
  skeleton: ReactNode;
  /** Contenu réel (données, ou message d'erreur de l'écran). */
  children: ReactNode;
  className?: string;
}

/**
 * Rien pendant les 150 premières ms d'attente, le gabarit ensuite, puis le contenu avec un fondu croisé de 200 ms
 * à la place exacte du squelette (sec en mouvement réduit). Une zone qui n'a jamais montré de squelette (réponse
 * rapide, erreur, hors ligne) affiche le contenu sans fondu.
 */
export function SkeletonZone({ waiting, label, skeleton, children, className }: SkeletonZoneProps) {
  const visible = useDelayedSkeleton(waiting);
  const [leaving, setLeaving] = useState<ReactNode>(null);
  const [faded, setFaded] = useState(false);
  const last = useRef<ReactNode>(skeleton);
  const wasVisible = useRef(false);
  if (visible) last.current = skeleton;

  useEffect(() => {
    if (wasVisible.current && !visible && !reducedMotion()) {
      setLeaving(last.current);
      setFaded(true);
    }
    wasVisible.current = visible;
  }, [visible]);

  // Le fondu dure `--motion-base` (200 ms) ; le minuteur retire le calque même si l'onglet est masqué.
  useEffect(() => {
    if (leaving === null) return undefined;
    const timer = setTimeout(() => setLeaving(null), 260);
    return () => clearTimeout(timer);
  }, [leaving]);

  let body: ReactNode = null;
  if (visible) body = <div aria-hidden="true">{skeleton}</div>;
  else if (!waiting) body = faded ? <div className="skeleton-fade">{children}</div> : children;

  return (
    <div className={cls('skeleton-zone', className)} aria-busy={waiting || visible ? 'true' : undefined}>
      {waiting || visible ? <span className="visually-hidden">Chargement {label}</span> : null}
      {body}
      {leaving !== null ? (
        <div className="skeleton-zone__leaving" aria-hidden="true" onAnimationEnd={() => setLeaving(null)}>
          {leaving}
        </div>
      ) : null}
    </div>
  );
}
