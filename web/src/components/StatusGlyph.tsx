import type { RunStatus } from '../api.ts';

/** Forme d'un statut : les neuf statuts d'ADR-0005, plus la file (EN_COURS sans place). */
export type GlyphKind = RunStatus | 'QUEUE';

interface GlyphShapeProps {
  kind: GlyphKind;
}

/**
 * Pictogrammes de statut de DESIGN.md (« Couleurs de statut ») : repère 20×20, trait de 2,2 en `currentColor`
 * (le trait est posé par la classe `.glyph` ou par le SVG parent). C'est la forme qui sépare deux statuts d'une même
 * famille (PANNE triangle, ECHEC octogone). Exporté seul pour être posé dans un autre SVG (la pastille d'iZy) sans
 * imbriquer de balise `svg`.
 */
export function GlyphShape({ kind }: GlyphShapeProps) {
  switch (kind) {
    case 'OK':
      return (
        <>
          <circle cx="10" cy="10" r="7.5" />
          <path d="M6.5 10.2l2.4 2.4 4.6-5" />
        </>
      );
    case 'PARTIEL':
      return (
        <>
          <circle cx="10" cy="10" r="7.5" />
          <path d="M10 2.5v15A7.5 7.5 0 0 1 10 2.5z" fill="currentColor" />
        </>
      );
    case 'PANNE':
      return (
        <>
          <path d="M10 2.5l8 14.5H2z" />
          <path d="M10 8v4.2M10 14.6v.1" />
        </>
      );
    case 'ECHEC':
      return (
        <>
          <path d="M7 2.5h6L17.5 7v6L13 17.5H7L2.5 13V7z" />
          <path d="M7.5 7.5l5 5M12.5 7.5l-5 5" />
        </>
      );
    case 'A_VALIDER':
      return (
        <>
          <path d="M10 2l8 8-8 8-8-8z" />
          <path d="M8 8.2a2 2 0 1 1 2.6 1.9c-.5.2-.6.6-.6 1.1M10 13.6v.1" />
        </>
      );
    case 'A_REPONDRE':
      // Bulle de dialogue à coins coupés (haut gauche, bas droit, comme les panneaux), pointe en bas à gauche, « ? »
      // dedans : l'agent attend une réponse. La forme la sépare du losange d'A_VALIDER, même famille magenta.
      return (
        <>
          <path d="M5.2 2.8h12.3v9L15.3 14H9.4l-3.9 3.4V14h-3V5.5z" />
          <path d="M8.3 6.9a1.8 1.8 0 1 1 2.4 1.7c-.4.2-.7.5-.7 1M10 11.4v.1" />
        </>
      );
    case 'EN_COURS':
      return (
        <>
          <circle cx="10" cy="10" r="7.5" />
          <path d="M8.3 6.8l4.6 3.2-4.6 3.2z" fill="currentColor" />
        </>
      );
    case 'TIMEOUT':
      // Sablier : deux ampoules symétriques qui se rejoignent au col, sable tombé dans l'ampoule du bas.
      return (
        <>
          <path d="M5.5 2.5h9M5.5 17.5h9M6.5 2.5c0 3.5 3.5 5 3.5 7.5s-3.5 4-3.5 7.5M13.5 2.5c0 3.5-3.5 5-3.5 7.5s3.5 4 3.5 7.5" />
          <path d="M8 16.5l2-2.2 2 2.2z" fill="currentColor" />
        </>
      );
    case 'ARRETE':
      return (
        <>
          <rect x="4" y="4" width="12" height="12" rx="1.5" />
          <rect x="7.5" y="7.5" width="5" height="5" fill="currentColor" />
        </>
      );
    case 'QUEUE':
      // En file (décision de portage) : cercle en pointillés, triangle de lecture vide.
      return (
        <>
          <circle cx="10" cy="10" r="7.5" strokeDasharray="3 2.4" />
          <path d="M8.3 6.8l4.6 3.2-4.6 3.2z" />
        </>
      );
    case 'INCONNU':
    default:
      return (
        <>
          <circle cx="10" cy="10" r="7.5" strokeDasharray="3 2.4" />
          <path d="M8 8.2a2 2 0 1 1 2.6 1.9c-.5.2-.6.6-.6 1.1M10 13.6v.1" />
        </>
      );
  }
}

interface StatusGlyphProps {
  status: RunStatus;
  /** Run EN_COURS qui attend une place : cercle en pointillés, triangle vide. */
  queued?: boolean;
  /** Ancien drapeau (l'arc EN_COURS tournait) : sans effet, plus rien ne tourne (DESIGN.md, Motion). */
  still?: boolean;
  className?: string;
}

/**
 * Pictogramme de statut (DESIGN.md, « la règle de la forme ») : aucun statut ne se lit à la seule teinte.
 * Décoratif : le libellé ou l'`aria-label` du parent porte le sens. Taille par `--glyph-size` (classe `.glyph`),
 * couleur héritée. Jamais animé.
 */
export function StatusGlyph({ status, queued = false, className }: StatusGlyphProps) {
  const kind: GlyphKind = queued && status === 'EN_COURS' ? 'QUEUE' : status;
  const classes = ['glyph', className].filter(Boolean).join(' ');
  return (
    <svg className={classes} viewBox="0 0 20 20" aria-hidden="true" focusable="false" data-glyph={kind}>
      <GlyphShape kind={kind} />
    </svg>
  );
}
