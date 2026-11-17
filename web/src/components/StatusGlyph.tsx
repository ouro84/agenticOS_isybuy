import type { RunStatus } from '../api.ts';

/** Forme d'un statut : les neuf statuts d'ADR-0005, plus la file (EN_COURS sans place). */
export type GlyphKind = RunStatus | 'QUEUE';

interface GlyphShapeProps {
  kind: GlyphKind;
}

/**
 * Tracés d'un glyphe dans un repère 10×10, couleur héritée (`currentColor`).
 * Exporté seul pour être posé dans un autre SVG (la marque d'iZy) sans imbriquer de balise `svg`.
 */
export function GlyphShape({ kind }: GlyphShapeProps) {
  switch (kind) {
    case 'OK':
      return <path d="M1.6 5.3 4 7.7l4.4-5.2" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />;
    case 'PARTIEL':
      return (
        <>
          <circle cx="5" cy="5" r="3.9" fill="none" stroke="currentColor" strokeWidth="1.3" />
          <path d="M5 1.1a3.9 3.9 0 0 0 0 7.8Z" fill="currentColor" />
        </>
      );
    case 'PANNE':
      return <path d="M5 0.9 9.4 8.8H0.6Z" fill="currentColor" strokeLinejoin="round" />;
    case 'A_VALIDER':
      return <path d="M5 0.4 9.6 5 5 9.6 0.4 5Z" fill="currentColor" />;
    case 'INCONNU':
      return <circle cx="5" cy="5" r="3.7" fill="none" stroke="currentColor" strokeWidth="1.5" />;
    case 'EN_COURS':
      return <path d="M5 1.3a3.7 3.7 0 1 1-3.7 3.7" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />;
    case 'ECHEC':
      return <path d="M2 2l6 6M8 2 2 8" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />;
    case 'TIMEOUT':
      return <path d="M1.5 0.8h7L5.6 5l2.9 4.2h-7L4.4 5Z" fill="currentColor" strokeLinejoin="round" />;
    case 'ARRETE':
      return <rect x="1.4" y="1.4" width="7.2" height="7.2" rx="0.8" fill="currentColor" />;
    case 'QUEUE':
      return <circle cx="5" cy="5" r="3.7" fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray="1.7 1.2" />;
    default:
      return <circle cx="5" cy="5" r="3.7" fill="none" stroke="currentColor" strokeWidth="1.5" />;
  }
}

interface StatusGlyphProps {
  status: RunStatus;
  /** Run EN_COURS qui attend une place : anneau en pointillés, immobile. */
  queued?: boolean;
  /** Fige l'arc EN_COURS (sinon il tourne, sauf en mouvement réduit). */
  still?: boolean;
  className?: string;
}

/**
 * Glyphe de statut (DESIGN.md, « la règle de la forme ») : aucun statut ne se lit à la seule teinte.
 * Décoratif : le libellé ou l'`aria-label` du parent porte le sens. Taille par `--glyph-size` (classe `.glyph`).
 */
export function StatusGlyph({ status, queued = false, still = false, className }: StatusGlyphProps) {
  const kind: GlyphKind = queued && status === 'EN_COURS' ? 'QUEUE' : status;
  const spin = kind === 'EN_COURS' && !still;
  const classes = ['glyph', spin ? 'glyph--spin' : null, className].filter(Boolean).join(' ');
  return (
    <svg className={classes} viewBox="0 0 10 10" aria-hidden="true" focusable="false" data-glyph={kind}>
      <GlyphShape kind={kind} />
    </svg>
  );
}
