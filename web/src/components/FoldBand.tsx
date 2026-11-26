import type { ReactNode } from 'react';
import '../foldband.css';

interface Props {
  /** Identifiant du corps (`aria-controls`) : unique dans la page. */
  id: string;
  /**
   * Contenu de la ligne, entre le chevron et le mot « Ouvrir » : texte brut ou balisage qui reprend les classes
   * `foldband__title`, `foldband__spark`, `foldband__sum`, `foldband__more` de `foldband.css`.
   */
  summary: ReactNode;
  open: boolean;
  onToggle: (open: boolean) => void;
  /** Rendu seulement quand le bandeau est ouvert. */
  children: ReactNode;
}

/**
 * Bandeau replié d'une ligne (carte des passages, relevé ; ADR-0034, D81 et D120). Replié il tient une ligne ; ouvert,
 * son corps s'insère dessous et pousse la liste. Le bouton porte `aria-expanded` et `aria-controls` ; le corps n'est
 * rendu qu'ouvert (le conteneur reste, vide et masqué, pour que `aria-controls` pointe toujours quelque part).
 */
export function FoldBand({ id, summary, open, onToggle, children }: Props) {
  return (
    <section className="foldband" data-open={open ? 'true' : 'false'}>
      <button type="button" className="foldband__bar" aria-expanded={open} aria-controls={id} onClick={() => onToggle(!open)}>
        <svg className="icon foldband__chev" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
          <path d="m7.5 5 5 5-5 5" />
        </svg>
        {summary}
        <span className="foldband__act">{open ? 'Replier' : 'Ouvrir'}</span>
      </button>
      <div className="foldband__body" id={id} hidden={!open}>
        {open ? children : null}
      </div>
    </section>
  );
}
