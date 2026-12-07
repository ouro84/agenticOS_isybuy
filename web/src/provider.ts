// Libellé d'affichage d'un fournisseur. La valeur stockée (meta.json, API, filtre d'URL) ne change jamais :
// `AgenticOS` désigne les actions de l'OS lui-même, que l'interface montre sous son nom de produit.

/** Valeur du champ `provider` des actions de l'OS lui-même (jamais modifiée : meta.json, API, filtres d'URL). */
export const OS_PROVIDER = 'AgenticOS';

/** Nom du produit tel que l'affiche l'interface. */
const OS_LABEL = 'iZy OS';

/** Libellé d'un fournisseur pour l'écran ; tout autre fournisseur (AgentPO, dossier du projet) passe tel quel. */
export function providerLabel(provider: string): string {
  return provider === OS_PROVIDER ? OS_LABEL : provider;
}
