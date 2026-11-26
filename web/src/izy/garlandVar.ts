// Variable CSS de la racine par laquelle la guirlande de Noël publie sa hauteur (#82, ADR-0035 §5) : les écrans à éléments
// collants sous la barre haute l'ajoutent à leur décalage. Valeur par défaut `0px` dans tokens.css (hors saison).

export const GARLAND_VAR = '--garland-h';

export function garlandVarValue(height: number): string {
  return `${height}px`;
}
