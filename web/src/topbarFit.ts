import { type RefObject, useLayoutEffect } from 'react';

/**
 * Barre haute sans débordement horizontal (#158). Au-dessus de 880 px, la barre se resserre par paliers cumulatifs tant que
 * ses outils dépassent son bord intérieur : des seuils fixes en largeur de fenêtre ne tenaient pas, car la barre de
 * défilement verticale retire de 10 à 17 px et la pastille d'autonomie passe de 75 px (« Auto ») à 201 px
 * (« Pause autonome ») selon l'état (mesuré le 3 décembre 2026 : débordement de 29 px à 1440, 71 à 1600, 60 à 1680, 65 à 1940).
 *
 * Paliers, du plus large au plus serré (règles `.topbar__inner--fitN` de styles.css et autonomy.css) :
 * 1. libellés des compteurs masqués ;
 * 2. « en direct » de l'onglet Run masqué ;
 * 3. « Commandes » et sa touche masqués, libellé « Auto » de la pastille masqué (le compte reste) ;
 * 4. onglets en pictogrammes seuls (nom en infobulle et pour les lecteurs d'écran) ;
 * 5. libellé de la pastille masqué dans tous les états (glyphe et couleur portent l'état, comme sous 880 px) ;
 * 6. compteurs masqués, en dernier : à 1024 px en pause, les compteurs tiennent dès que « Pause autonome » cède (mesuré le
 *    3 décembre 2026, débord de 13 px au palier 4).
 * Sous 881 px, les règles de la feuille pour le téléphone et la tablette s'appliquent seules (palier 0).
 */
export const TOPBAR_FIT_MAX = 6;

/** Premier palier, de 0 à `max`, pour lequel `overflowsAt` dit que rien ne dépasse ; `max` si aucun ne tient. */
export function chooseFitLevel(overflowsAt: (level: number) => boolean, max = TOPBAR_FIT_MAX): number {
  for (let level = 0; level < max; level++) {
    if (!overflowsAt(level)) return level;
  }
  return max;
}

/** Classes du palier `level` : cumulatives, le palier N porte aussi les paliers 1 à N − 1. */
export function fitClassNames(level: number): string[] {
  const names: string[] = [];
  for (let n = 1; n <= Math.min(level, TOPBAR_FIT_MAX); n++) names.push(`topbar__inner--fit${n}`);
  return names;
}

const ALL_FIT_CLASSES = fitClassNames(TOPBAR_FIT_MAX);
// Complément exact de `max-width: 880px` : à 880,5 px CSS (Windows à 125 %, zoom), ni `min-width: 881px` ni
// `max-width: 880px` ne s'appliquaient, et la barre débordait (revue du 3 décembre 2026).
const WIDE = '(width > 880px)';

function applyLevel(inner: HTMLElement, level: number): void {
  inner.classList.remove(...ALL_FIT_CLASSES);
  const names = fitClassNames(level);
  if (names.length > 0) inner.classList.add(...names);
}

/** Les outils (dernier bloc de la barre) dépassent-ils le bord intérieur, padding compris ? */
function toolsOverflow(inner: HTMLElement): boolean {
  const tools = inner.querySelector<HTMLElement>('.topbar__tools');
  if (!tools) return false;
  const padRight = Number.parseFloat(getComputedStyle(inner).paddingRight) || 0;
  return tools.getBoundingClientRect().right > inner.getBoundingClientRect().right - padRight + 0.5;
}

/**
 * Pose le palier de la barre haute sur `innerRef` : au montage, à chaque changement de largeur de la barre, quand son
 * contenu change (compteurs, état de la pastille, iZy), au passage du seuil de 881 px et une fois les polices chargées.
 * Le calcul repart du palier 0 à chaque fois : le résultat ne dépend que de la largeur et du contenu, jamais du palier
 * précédent, donc il ne peut pas osciller. Les changements de classe sur le conteneur ne relancent pas le calcul.
 */
export function useTopbarFit(innerRef: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const inner = innerRef.current;
    if (!inner || typeof window === 'undefined') return;
    const wide = window.matchMedia(WIDE);
    let frame = 0;
    let alive = true;

    const fit = (): void => {
      if (!wide.matches) {
        applyLevel(inner, 0);
        return;
      }
      applyLevel(inner, chooseFitLevel((level) => {
        applyLevel(inner, level);
        return toolsOverflow(inner);
      }));
    };
    const schedule = (): void => {
      if (!alive) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(fit);
    };

    fit();
    let lastWidth = inner.clientWidth;
    const resize = new ResizeObserver(() => {
      // Seule la largeur de la barre compte : la hauteur et nos propres classes ne changent pas le calcul.
      if (inner.clientWidth === lastWidth) return;
      lastWidth = inner.clientWidth;
      schedule();
    });
    resize.observe(inner);
    const content = new MutationObserver(schedule);
    content.observe(inner, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['data-state', 'data-alarm'] });
    wide.addEventListener('change', schedule);
    void document.fonts?.ready.then(schedule);

    return () => {
      alive = false;
      cancelAnimationFrame(frame);
      resize.disconnect();
      content.disconnect();
      wide.removeEventListener('change', schedule);
    };
  }, [innerRef]);
}
