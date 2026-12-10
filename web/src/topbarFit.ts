import { type RefObject, useLayoutEffect } from 'react';

/**
 * Barre haute sans débordement horizontal (#158, revu par ADR-0059). La barre se resserre par paliers cumulatifs tant que
 * ses outils dépassent son bord intérieur : des seuils fixes en largeur de fenêtre ne tenaient pas, car la barre de
 * défilement verticale retire de 10 à 17 px et le contenu varie (pastilles de l'onglet Runs, nom d'iZy, police chargée).
 *
 * Depuis la navigation à quatre onglets (ADR-0059), la barre tient en entier à 1440 px et bien en dessous : libellés des
 * onglets et « Commandes Ctrl K » restent visibles. Les paliers ne servent plus qu'aux fenêtres étroites et au zoom.
 * Du plus large au plus serré (règles `.topbar__inner--fitN` de styles.css) :
 * 1. touche « Ctrl K » du bouton Commandes masquée (le libellé reste) ;
 * 2. pictogrammes des onglets masqués (les libellés restent) ;
 * 3. nom « iZy OS » de la marque masqué (le logo reste) ;
 * 4. libellés « Commandes » et de la pastille de mise à jour masqués (pictogrammes seuls, noms accessibles gardés) ;
 * 5. onglets en pictogrammes seuls, en dernier recours (nom en infobulle et pour les lecteurs d'écran).
 */
export const TOPBAR_FIT_MAX = 5;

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
 * contenu change (pastilles de l'onglet Runs, état d'iZy) et une fois les polices chargées. Le calcul repart du palier 0
 * à chaque fois : le résultat ne dépend que de la largeur et du contenu, jamais du palier précédent, donc il ne peut pas
 * osciller. Les changements de classe sur le conteneur ne relancent pas le calcul.
 */
export function useTopbarFit(innerRef: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const inner = innerRef.current;
    if (!inner || typeof window === 'undefined') return;
    let frame = 0;
    let alive = true;

    const fit = (): void => {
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
    content.observe(inner, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['data-state', 'data-status'] });
    void document.fonts?.ready.then(schedule);

    return () => {
      alive = false;
      cancelAnimationFrame(frame);
      resize.disconnect();
      content.disconnect();
    };
  }, [innerRef]);
}
