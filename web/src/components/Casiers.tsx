// Marque de non-lu (`Lamp`), gardée du tableau des casiers (« La loge ») : la ligne d'« À relire » de l'Accueil la porte
// devant le libellé d'un CR non lu.
import { useState } from 'react';

/**
 * Marque de non-lu (losange sarcelle de 8 px, `.lamp` de styles.css). `ignite` est lu au montage seulement : une marque
 * qui s'allume sous les yeux joue « allumer » une fois (fondu, puis un losange qui s'étend et s'éteint) ; une marque
 * déjà allumée au chargement, non.
 */
export function Lamp({ ignite = false, label }: { ignite?: boolean; label?: string }) {
  const [play] = useState(ignite);
  return (
    <span
      className="lamp"
      data-ignite={play ? '' : undefined}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      title={label}
    />
  );
}
